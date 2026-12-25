const Host = require('../models/Host');
const systemConfig = require('../config/systemConfig');
const { AllocationError, AppError } = require('../utils/errors');

/**
 * Resource Allocation Engine
 * --------------------------
 * Pure selection algorithms plus atomic MongoDB reservations.
 *
 * Placement rules:
 *  - Only online hosts are eligible.
 *  - CPU capacity is per-host vCPU capacity (24 vCPU after 1.5x overcommit).
 *  - RAM is never overcommitted (32 GB per host).
 *  - A host fits only if it has enough FREE vCPU and FREE RAM.
 *
 * Best-Fit: choose the fitting host with the least remaining normalized
 * resource fraction after allocation:
 *      score = (freeVcpu - requestedVcpu) / vcpuCapacity
 *            + (freeRam  - requestedRam)  / ramCapacity
 *   Lowest score wins; ties resolve by configured order then hostId.
 *
 * First-Fit: first fitting host in configured order (order, hostId).
 */

function freeResources(host) {
  return {
    freeVcpu: Math.max(0, Number(host.vcpuCapacity ?? systemConfig.virtualCpuCapacityPerHost) - Number(host.usedVcpu || 0)),
    freeRamGB: Math.max(
      0,
      Number(host.ramCapacityGB ?? systemConfig.physicalRamGBPerHost) - Number(host.usedRamGB || 0)
    ),
  };
}

function hostFits(host, request) {
  if (!host || host.status !== 'online') return false;
  const { freeVcpu, freeRamGB } = freeResources(host);
  return freeVcpu >= request.vcpu && freeRamGB >= request.ramGB;
}

function compareHostOrder(a, b) {
  const orderDiff = (a.order ?? 0) - (b.order ?? 0);
  if (orderDiff !== 0) return orderDiff;
  return String(a.hostId || '').localeCompare(String(b.hostId || ''));
}

function bestFitResidualScore(host, request) {
  const { freeVcpu, freeRamGB } = freeResources(host);
  const vcpuCapacity = Number(host.vcpuCapacity ?? systemConfig.virtualCpuCapacityPerHost) || 1;
  const ramCapacityGB = Number(host.ramCapacityGB ?? systemConfig.physicalRamGBPerHost) || 1;
  return (freeVcpu - request.vcpu) / vcpuCapacity + (freeRamGB - request.ramGB) / ramCapacityGB;
}

/**
 * Pure Best-Fit selection. Returns the chosen host object or null.
 */
function findBestFit(hosts, request) {
  const candidates = (hosts || []).filter((host) => hostFits(host, request));
  if (!candidates.length) return null;
  candidates.sort((a, b) => {
    const scoreDiff = bestFitResidualScore(a, request) - bestFitResidualScore(b, request);
    if (Math.abs(scoreDiff) > 1e-12) return scoreDiff;
    return compareHostOrder(a, b);
  });
  return candidates[0];
}

/**
 * Pure First-Fit selection. Returns the chosen host object or null.
 */
function findFirstFit(hosts, request) {
  const candidates = (hosts || []).filter((host) => hostFits(host, request));
  if (!candidates.length) return null;
  candidates.sort(compareHostOrder);
  return candidates[0];
}

function selectHost(hosts, request, policy) {
  if (!systemConfig.allocationPolicies.available.includes(policy)) {
    throw new AppError(`Unknown allocation policy: ${policy}`, 422, 'INVALID_POLICY');
  }
  return policy === 'first-fit' ? findFirstFit(hosts, request) : findBestFit(hosts, request);
}

/**
 * Meaningful rejection reason based on what is actually missing.
 */
function getRejectionReason(hosts, request) {
  const online = (hosts || []).filter((host) => host.status === 'online');
  const vcpu = Number(request.vcpu);
  const ramGB = Number(request.ramGB);

  if (!online.length) return 'No online host is available.';

  const anyRam = online.some((host) => freeResources(host).freeRamGB >= ramGB);
  const anyCpu = online.some((host) => freeResources(host).freeVcpu >= vcpu);

  if (!anyRam && !anyCpu) {
    // If neither resource can fit anywhere, report the tighter/most relevant one.
    const maxFreeRam = Math.max(...online.map((h) => freeResources(h).freeRamGB));
    const maxFreeCpu = Math.max(...online.map((h) => freeResources(h).freeVcpu));
    if (maxFreeRam < ramGB && maxFreeCpu >= vcpu) return `No host has ${ramGB} GB free RAM.`;
    if (maxFreeCpu < vcpu && maxFreeRam >= ramGB) return `No host has ${vcpu} vCPU free.`;
    return `No host has ${ramGB} GB free RAM and ${vcpu} vCPU available.`;
  }
  if (!anyRam) return `No host has ${ramGB} GB free RAM.`;
  if (!anyCpu) return `No host has ${vcpu} vCPU free.`;
  return `No single host has ${vcpu} vCPU and ${ramGB} GB RAM available.`;
}

function normalizeRequest(request) {
  const vcpu = Number(request.vcpu);
  const ramGB = Number(request.ramGB);
  if (!Number.isFinite(vcpu) || !Number.isFinite(ramGB) || vcpu <= 0 || ramGB <= 0) {
    throw new AppError('vCPU and RAM must be positive numbers', 422, 'VALIDATION_ERROR');
  }
  return { vcpu, ramGB };
}

/**
 * Atomic conditional reservation on a specific host document. The filter
 * re-checks free capacity inside MongoDB so two concurrent requests can never
 * over-allocate the same host.
 */
async function tryReserveOnHost(host, request) {
  return Host.findOneAndUpdate(
    {
      _id: host._id,
      status: 'online',
      $expr: {
        $and: [
          { $lte: [{ $add: ['$usedVcpu', request.vcpu] }, '$vcpuCapacity'] },
          { $lte: [{ $add: ['$usedRamGB', request.ramGB] }, '$ramCapacityGB'] },
        ],
      },
    },
    { $inc: { usedVcpu: request.vcpu, usedRamGB: request.ramGB } },
    { new: true }
  );
}

/**
 * Allocate and atomically reserve resources on the best candidate host.
 * Retries if a concurrent request wins the race and invalidates a candidate.
 * Throws AllocationError with a meaningful message if nothing fits.
 */
async function allocateHost(requestInput, policy, options = {}) {
  const request = normalizeRequest(requestInput);
  const excludeIds = (options.excludeHostIds || []).map((id) => String(id));
  let lastHosts = [];

  for (let attempt = 0; attempt < 5; attempt += 1) {
    const hosts = await Host.find({ status: 'online' }).sort({ order: 1, hostId: 1 }).lean();
    const eligibleHosts = excludeIds.length
      ? hosts.filter((h) => !excludeIds.includes(String(h._id)) && !excludeIds.includes(String(h.hostId)))
      : hosts;
    lastHosts = eligibleHosts;

    // Build candidate order according to the active policy.
    let ordered = [...eligibleHosts].filter((h) => hostFits(h, request));
    if (policy === 'first-fit') {
      ordered.sort(compareHostOrder);
    } else if (policy === 'best-fit') {
      ordered.sort((a, b) => {
        const diff = bestFitResidualScore(a, request) - bestFitResidualScore(b, request);
        if (Math.abs(diff) > 1e-12) return diff;
        return compareHostOrder(a, b);
      });
    } else {
      throw new AppError(`Unknown allocation policy: ${policy}`, 422, 'INVALID_POLICY');
    }

    for (const candidate of ordered) {
      try {
        // eslint-disable-next-line no-await-in-loop
        const reserved = await tryReserveOnHost(candidate, request);
        if (reserved) return reserved;
      } catch (err) {
        // A concurrent update may have removed the candidate; retry the loop.
        if (err && err.name === 'CastError') throw err;
      }
    }
    // No candidate could be atomically reserved; reload and retry on fresh state.
  }

  // Reload fresh online hosts for an accurate rejection message.
  const freshHosts = await Host.find({ status: 'online' }).lean();
  const considered = excludeIds.length
    ? freshHosts.filter((h) => !excludeIds.includes(String(h._id)) && !excludeIds.includes(String(h.hostId)))
    : freshHosts;
  throw new AllocationError(getRejectionReason(considered.length ? considered : lastHosts, request));
}

/**
 * Atomically reserve on one exact target host (used by migration). Throws a
 * meaningful AllocationError if the host does not have capacity.
 */
async function reserveSpecificHost(host, requestInput) {
  const request = normalizeRequest(requestInput);
  if (!host) throw new AllocationError('Destination host not found.');
  if (host.status !== 'online') throw new AllocationError(`Host ${host.hostId} is powered off.`);

  const reserved = await tryReserveOnHost(host, request);
  if (!reserved) {
    const reason = getRejectionReason([host], request);
    throw new AllocationError(`Destination host ${host.hostId}: ${reason}`);
  }
  return reserved;
}

/**
 * Release resources from a host after a stop/termination/migration. The filter
 * guards against corrupting accounting if resources were already released.
 */
async function releaseHostResources(hostId, requestInput) {
  const request = normalizeRequest(requestInput);
  const updated = await Host.findOneAndUpdate(
    {
      _id: hostId,
      usedVcpu: { $gte: request.vcpu },
      usedRamGB: { $gte: request.ramGB },
    },
    { $inc: { usedVcpu: -request.vcpu, usedRamGB: -request.ramGB } },
    { new: true }
  );
  if (!updated) {
    throw new AppError('Resource accounting inconsistency detected while releasing host capacity', 500, 'ACCOUNTING_ERROR');
  }
  return updated;
}

module.exports = {
  freeResources,
  hostFits,
  bestFitResidualScore,
  findBestFit,
  findFirstFit,
  selectHost,
  getRejectionReason,
  allocateHost,
  reserveSpecificHost,
  releaseHostResources,
  tryReserveOnHost,
};
