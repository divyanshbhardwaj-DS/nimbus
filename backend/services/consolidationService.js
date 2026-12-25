const Host = require('../models/Host');
const VirtualMachine = require('../models/VirtualMachine');
const systemConfig = require('../config/systemConfig');
const { AppError, AllocationError } = require('../utils/errors');
const { round2 } = require('../utils/money');
const {
  allocateHost,
  releaseHostResources,
  tryReserveOnHost,
} = require('./allocationService');
const { getActivePolicy } = require('./settingsService');
const { logEvent } = require('./eventService');
const { recordUtilizationSnapshot } = require('./hostService');

function energyEstimate(hostCount) {
  const { wattsPerHost, hoursPerMonth, costPerKwhINR } = systemConfig.energy;
  const kwhPerMonth = round2((hostCount * wattsPerHost * hoursPerMonth) / 1000);
  return {
    hostsPoweredOff: hostCount,
    wattsPerHost,
    hoursPerMonth,
    kwhPerMonth,
    costPerKwhINR,
    inrPerMonth: round2(kwhPerMonth * costPerKwhInrValue(costPerKwhINR)),
  };
}

function costPerKwhInrValue(value) {
  return value;
}

async function rollbackMovedVm(moved, source, actor) {
  const request = { vcpu: moved.vm.vcpu, ramGB: moved.vm.ramGB };
  const sourceReserved = await tryReserveOnHost(source, request);
  if (!sourceReserved) return false;
  const restored = await VirtualMachine.findOneAndUpdate(
    { _id: moved.vm._id, status: 'running', host: moved.destination._id },
    { $set: { host: source._id } },
    { new: true }
  );
  if (!restored) {
    await releaseHostResources(source._id, request).catch(() => {});
    return false;
  }
  await releaseHostResources(moved.destination._id, request);
  await logEvent({
    type: 'VM_MIGRATED',
    vm: moved.vm._id,
    tenant: moved.vm.tenant,
    actor: actor._id,
    sourceHost: moved.destination._id,
    destinationHost: source._id,
    message: `Consolidation rollback: VM ${moved.vm.name} moved back to ${source.hostId}`,
    metadata: {
      reason: 'consolidation-rollback',
      fromHostId: moved.destination.hostId,
      toHostId: source.hostId,
    },
  });
  return true;
}

/**
 * Bonus: VM consolidation. Packs running VMs onto fewer online hosts using the
 * active allocation policy, then marks emptied hosts as powered_off. Keeps at
 * least one host online so the cluster stays usable.
 */
async function consolidate({ actor }) {
  if (!actor || actor.role !== 'admin') {
    throw new AppError('Administrator access required', 403, 'FORBIDDEN');
  }
  const policy = await getActivePolicy();
  const initialHosts = await Host.find({ status: 'online' }).sort({ order: 1 });
  if (!initialHosts.length) {
    return {
      policy,
      movedVms: [],
      poweredOffHosts: [],
      skipped: [],
      estimatedEnergySavings: energyEstimate(0),
    };
  }

  const activeVms = await VirtualMachine.find({ status: { $in: ['running', 'stopped'] } }).lean();
  const countsByHost = new Map();
  for (const vm of activeVms) {
    const key = String(vm.host);
    countsByHost.set(key, (countsByHost.get(key) || 0) + 1);
  }

  // Try the lightest hosts first (fewest active VMs, then lowest usage).
  const candidates = [...initialHosts].sort((a, b) => {
    const countDiff = (countsByHost.get(String(a._id)) || 0) - (countsByHost.get(String(b._id)) || 0);
    if (countDiff !== 0) return countDiff;
    const usageA = a.usedVcpu / (a.vcpuCapacity || 1) + a.usedRamGB / (a.ramCapacityGB || 1);
    const usageB = b.usedVcpu / (b.vcpuCapacity || 1) + b.usedRamGB / (b.ramCapacityGB || 1);
    if (Math.abs(usageA - usageB) > 1e-9) return usageA - usageB;
    // On equal usage prefer draining higher-order hosts so host-1 stays online.
    return b.order - a.order;
  });

  const movedVms = [];
  const poweredOffHosts = [];
  const skipped = [];

  for (const candidate of candidates) {
    // eslint-disable-next-line no-await-in-loop
    const source = await Host.findById(candidate._id);
    if (!source || source.status !== 'online') continue;

    // eslint-disable-next-line no-await-in-loop
    const onlineCount = await Host.countDocuments({ status: 'online' });
    if (onlineCount <= 1) {
      skipped.push({ hostId: source.hostId, reason: 'At least one online host must remain available.' });
      continue;
    }

    // eslint-disable-next-line no-await-in-loop
    const runningVms = await VirtualMachine.find({ host: source._id, status: 'running' });
    // eslint-disable-next-line no-await-in-loop
    const stoppedCount = await VirtualMachine.countDocuments({ host: source._id, status: 'stopped' });

    if (runningVms.length === 0 && stoppedCount === 0) {
      source.status = 'powered_off';
      // eslint-disable-next-line no-await-in-loop
      await source.save();
      // eslint-disable-next-line no-await-in-loop
      await logEvent({
        type: 'HOST_POWERED_OFF',
        actor: actor._id,
        sourceHost: source._id,
        message: `Host ${source.hostId} powered off during consolidation (empty)`,
        metadata: { hostId: source.hostId, reason: 'consolidation', empty: true },
      });
      poweredOffHosts.push(source.hostId);
      continue;
    }

    if (stoppedCount > 0) {
      skipped.push({
        hostId: source.hostId,
        reason: 'Host has stopped VMs assigned; stopped VMs retain their host and cannot be migrated.',
      });
      continue;
    }

    const moved = [];
    let failure = null;
    for (const vm of runningVms) {
      const request = { vcpu: vm.vcpu, ramGB: vm.ramGB };
      let destination;
      try {
        // eslint-disable-next-line no-await-in-loop
        destination = await allocateHost(request, policy, { excludeHostIds: [source._id] });
      } catch (err) {
        failure = err instanceof AllocationError ? err.message : 'Allocation failed';
        break;
      }

      // eslint-disable-next-line no-await-in-loop
      const updated = await VirtualMachine.findOneAndUpdate(
        { _id: vm._id, status: 'running', host: source._id },
        { $set: { host: destination._id } },
        { new: true }
      );
      if (!updated) {
        // eslint-disable-next-line no-await-in-loop
        await releaseHostResources(destination._id, request).catch(() => {});
        failure = 'VM state changed concurrently during consolidation.';
        break;
      }

      try {
        // eslint-disable-next-line no-await-in-loop
        await releaseHostResources(source._id, request);
      } catch (err) {
        // Revert this move if source release failed.
        // eslint-disable-next-line no-await-in-loop
        const back = await Host.findOneAndUpdate(
          { _id: source._id },
          { $inc: { usedVcpu: request.vcpu, usedRamGB: request.ramGB } },
          { new: true }
        ).catch(() => null);
        if (back) {
          // eslint-disable-next-line no-await-in-loop
          await VirtualMachine.updateOne(
            { _id: vm._id, host: destination._id },
            { $set: { host: source._id } }
          ).catch(() => {});
        }
        // eslint-disable-next-line no-await-in-loop
        await releaseHostResources(destination._id, request).catch(() => {});
        failure = err.message;
        break;
      }

      // eslint-disable-next-line no-await-in-loop
      await logEvent({
        type: 'VM_MIGRATED',
        vm: vm._id,
        tenant: vm.tenant,
        actor: actor._id,
        sourceHost: source._id,
        destinationHost: destination._id,
        message: `VM ${vm.name} consolidated onto ${destination.hostId}`,
        metadata: {
          reason: 'consolidation',
          fromHostId: source.hostId,
          toHostId: destination.hostId,
          vcpu: vm.vcpu,
          ramGB: vm.ramGB,
        },
      });
      moved.push({ vm, destination });
    }

    if (failure) {
      // Roll back all moves from this source so accounting stays consistent.
      for (let i = moved.length - 1; i >= 0; i -= 1) {
        // eslint-disable-next-line no-await-in-loop
        const rolledBack = await rollbackMovedVm(moved[i], source, actor).catch(() => false);
        if (!rolledBack) {
          // Could not roll back; keep the VM where it landed and report it.
          movedVms.push({
            vmId: moved[i].vm.vmId,
            name: moved[i].vm.name,
            fromHost: source.hostId,
            toHost: moved[i].destination.hostId,
          });
        }
      }
      skipped.push({ hostId: source.hostId, reason: failure });
      continue;
    }

    if (moved.length === runningVms.length && stoppedCount === 0) {
      source.status = 'powered_off';
      // eslint-disable-next-line no-await-in-loop
      await source.save();
      // eslint-disable-next-line no-await-in-loop
      await logEvent({
        type: 'HOST_POWERED_OFF',
        actor: actor._id,
        sourceHost: source._id,
        message: `Host ${source.hostId} drained and powered off during consolidation`,
        metadata: {
          hostId: source.hostId,
          reason: 'consolidation',
          migratedVms: moved.map((m) => m.vm.vmId),
        },
      });
      poweredOffHosts.push(source.hostId);
      for (const m of moved) {
        movedVms.push({
          vmId: m.vm.vmId,
          name: m.vm.name,
          fromHost: source.hostId,
          toHost: m.destination.hostId,
        });
      }
    }
  }

  if (movedVms.length || poweredOffHosts.length) {
    await recordUtilizationSnapshot().catch(() => {});
  }

  return {
    policy,
    movedVms,
    poweredOffHosts,
    skipped,
    estimatedEnergySavings: energyEstimate(poweredOffHosts.length),
  };
}

module.exports = { consolidate, energyEstimate };
