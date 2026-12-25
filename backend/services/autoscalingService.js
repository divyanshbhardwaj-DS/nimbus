const mongoose = require('mongoose');
const AutoScalingGroup = require('../models/AutoScalingGroup');
const VirtualMachine = require('../models/VirtualMachine');
const Host = require('../models/Host');
const User = require('../models/User');
const systemConfig = require('../config/systemConfig');
const { AppError, AllocationError } = require('../utils/errors');
const { round2 } = require('../utils/money');
const { logEvent } = require('./eventService');
const { createVm } = require('./vmService');
const { serializeVm } = require('../utils/serializers');

const OS_IDS = systemConfig.osImages.map((image) => image.id);

function serializeGroup(group, activeVms = 0) {
  return {
    id: String(group._id),
    _id: String(group._id),
    name: group.name,
    tenant: group.tenant && group.tenant.name
      ? { id: String(group.tenant._id), name: group.tenant.name, email: group.tenant.email }
      : { id: String(group.tenant) },
    template: {
      osImage: group.template.osImage,
      vcpu: group.template.vcpu,
      ramGB: group.template.ramGB,
      namePrefix: group.template.namePrefix,
    },
    thresholdPercent: group.thresholdPercent,
    cooldownSeconds: group.cooldownSeconds,
    maxVms: group.maxVms,
    enabled: group.enabled,
    lastScaledAt: group.lastScaledAt,
    lastAttemptAt: group.lastAttemptAt,
    activeVms,
    createdAt: group.createdAt,
    updatedAt: group.updatedAt,
  };
}

async function getClusterCpuUtilization() {
  const hosts = await Host.find({ status: 'online' }).lean();
  const total = hosts.reduce((sum, h) => sum + h.vcpuCapacity, 0);
  if (!total) return 0;
  const used = hosts.reduce((sum, h) => sum + h.usedVcpu, 0);
  return round2((used / total) * 100);
}

async function countActiveVmsByGroup(groupIds) {
  if (!groupIds.length) return new Map();
  const rows = await VirtualMachine.aggregate([
    { $match: { autoScalingGroup: { $in: groupIds }, status: { $in: ['running', 'stopped'] } } },
    { $group: { _id: '$autoScalingGroup', count: { $sum: 1 } } },
  ]);
  return new Map(rows.map((r) => [String(r._id), r.count]));
}

async function listGroups(user) {
  const filter = {};
  if (user.role !== 'admin') filter.tenant = user.tenant._id;
  const groups = await AutoScalingGroup.find(filter)
    .sort({ createdAt: -1 })
    .populate('tenant', 'name email');
  const counts = await countActiveVmsByGroup(groups.map((g) => g._id));
  return {
    items: groups.map((g) => serializeGroup(g, counts.get(String(g._id)) || 0)),
    clusterCpuUtilizationPercent: await getClusterCpuUtilization(),
    thresholdMetric: 'Average CPU utilization across online hosts',
  };
}

function validateTemplate(template = {}) {
  const limits = systemConfig.vmLimits;
  if (!OS_IDS.includes(template.osImage)) throw new AppError('Unsupported OS image.', 422, 'VALIDATION_ERROR');
  if (!Number.isInteger(Number(template.vcpu)) || Number(template.vcpu) < limits.minVcpu || Number(template.vcpu) > limits.maxVcpu) {
    throw new AppError(`Template vCPU must be an integer between ${limits.minVcpu} and ${limits.maxVcpu}.`, 422, 'VALIDATION_ERROR');
  }
  if (!Number.isFinite(Number(template.ramGB)) || Number(template.ramGB) < limits.minRamGB || Number(template.ramGB) > limits.maxRamGB) {
    throw new AppError(`Template RAM must be between ${limits.minRamGB} and ${limits.maxRamGB} GB.`, 422, 'VALIDATION_ERROR');
  }
  const prefix = String(template.namePrefix || '').trim();
  if (!prefix || prefix.length > 40) throw new AppError('Template name prefix must be 1-40 characters.', 422, 'VALIDATION_ERROR');
  return {
    osImage: template.osImage,
    vcpu: Number(template.vcpu),
    ramGB: Number(template.ramGB),
    namePrefix: prefix,
  };
}

function validateScalingOptions({ thresholdPercent, cooldownSeconds, maxVms }) {
  if (thresholdPercent !== undefined) {
    const n = Number(thresholdPercent);
    if (!Number.isFinite(n) || n < 1 || n > 100) throw new AppError('Threshold must be between 1 and 100 percent.', 422, 'VALIDATION_ERROR');
  }
  if (cooldownSeconds !== undefined) {
    const n = Number(cooldownSeconds);
    if (!Number.isInteger(n) || n < 0 || n > 86400) throw new AppError('Cooldown must be an integer between 0 and 86400 seconds.', 422, 'VALIDATION_ERROR');
  }
  if (maxVms !== undefined) {
    const n = Number(maxVms);
    if (!Number.isInteger(n) || n < 1 || n > 50) throw new AppError('Max VMs must be an integer between 1 and 50.', 422, 'VALIDATION_ERROR');
  }
}

async function createGroup(data, actor) {
  if (!actor) throw new AppError('Authentication required', 401, 'UNAUTHENTICATED');
  let tenantId = data.tenantId;
  if (actor.role === 'tenant') {
    tenantId = userTenantId(actor);
    if (data.tenantId && String(data.tenantId) !== tenantId) {
      throw new AppError('Tenants can only create auto-scaling groups for their own tenant.', 403, 'FORBIDDEN');
    }
  }
  if (!tenantId || !mongoose.isValidObjectId(String(tenantId))) {
    throw new AppError('A valid tenant is required.', 422, 'VALIDATION_ERROR');
  }

  const name = String(data.name || '').trim();
  if (name.length < 2 || name.length > 80) throw new AppError('Group name must be 2-80 characters.', 422, 'VALIDATION_ERROR');

  const existing = await AutoScalingGroup.findOne({ tenant: tenantId, name });
  if (existing) throw new AppError('An auto-scaling group with this name already exists for the tenant.', 409, 'DUPLICATE_RESOURCE');

  const template = validateTemplate({
    osImage: data.osImage || data.template?.osImage,
    vcpu: data.vcpu ?? data.template?.vcpu,
    ramGB: data.ramGB ?? data.template?.ramGB,
    namePrefix: data.namePrefix || data.template?.namePrefix || name.toLowerCase().replace(/[^a-z0-9]+/g, '-').slice(0, 30),
  });
  validateScalingOptions({
    thresholdPercent: data.thresholdPercent,
    cooldownSeconds: data.cooldownSeconds,
    maxVms: data.maxVms,
  });

  const group = await AutoScalingGroup.create({
    name,
    tenant: tenantId,
    template,
    thresholdPercent: Number(data.thresholdPercent ?? systemConfig.autoscaling.defaultThresholdPercent),
    cooldownSeconds: Number(data.cooldownSeconds ?? systemConfig.autoscaling.defaultCooldownSeconds),
    maxVms: Number(data.maxVms ?? systemConfig.autoscaling.defaultMaxVms),
    enabled: data.enabled !== undefined ? Boolean(data.enabled) : true,
    createdBy: actor._id,
  });
  return serializeGroup(await group.populate('tenant', 'name email'));
}

function userTenantId(user) {
  return user && user.tenant ? String(user.tenant._id || user.tenant) : null;
}

async function findGroupForActor(id, actor) {
  if (!mongoose.isValidObjectId(String(id))) throw new AppError('Auto-scaling group not found', 404, 'GROUP_NOT_FOUND');
  const group = await AutoScalingGroup.findById(id).populate('tenant', 'name email');
  if (!group) throw new AppError('Auto-scaling group not found', 404, 'GROUP_NOT_FOUND');
  if (actor.role !== 'admin') {
    const groupTenantId = String(group.tenant._id || group.tenant);
    if (userTenantId(actor) !== groupTenantId) {
      throw new AppError('You do not have access to this auto-scaling group.', 403, 'FORBIDDEN');
    }
  }
  return group;
}

async function updateGroup(id, data, actor) {
  if (!actor) throw new AppError('Authentication required', 401, 'UNAUTHENTICATED');
  const group = await AutoScalingGroup.findById(id);
  if (!group) throw new AppError('Auto-scaling group not found', 404, 'GROUP_NOT_FOUND');
  if (actor.role !== 'admin' && userTenantId(actor) !== String(group.tenant)) {
    throw new AppError('You do not have access to this auto-scaling group.', 403, 'FORBIDDEN');
  }

  validateScalingOptions({
    thresholdPercent: data.thresholdPercent,
    cooldownSeconds: data.cooldownSeconds,
    maxVms: data.maxVms,
  });

  if (data.name !== undefined) {
    const name = String(data.name).trim();
    if (name.length < 2 || name.length > 80) throw new AppError('Group name must be 2-80 characters.', 422, 'VALIDATION_ERROR');
    group.name = name;
  }
  if (data.enabled !== undefined) group.enabled = Boolean(data.enabled);
  if (data.thresholdPercent !== undefined) group.thresholdPercent = Number(data.thresholdPercent);
  if (data.cooldownSeconds !== undefined) group.cooldownSeconds = Number(data.cooldownSeconds);
  if (data.maxVms !== undefined) group.maxVms = Number(data.maxVms);
  if (data.template || data.osImage || data.vcpu !== undefined || data.ramGB !== undefined || data.namePrefix !== undefined) {
    const t = data.template || {};
    group.template = validateTemplate({
      osImage: t.osImage ?? data.osImage ?? group.template.osImage,
      vcpu: t.vcpu ?? data.vcpu ?? group.template.vcpu,
      ramGB: t.ramGB ?? data.ramGB ?? group.template.ramGB,
      namePrefix: t.namePrefix ?? data.namePrefix ?? group.template.namePrefix,
    });
  }
  await group.save();
  const populated = await group.populate('tenant', 'name email');
  const count = await VirtualMachine.countDocuments({
    autoScalingGroup: group._id,
    status: { $in: ['running', 'stopped'] },
  });
  return serializeGroup(populated, count);
}

async function deleteGroup(id, actor) {
  if (!actor) throw new AppError('Authentication required', 401, 'UNAUTHENTICATED');
  const group = await AutoScalingGroup.findById(id);
  if (!group) throw new AppError('Auto-scaling group not found', 404, 'GROUP_NOT_FOUND');
  if (actor.role !== 'admin' && userTenantId(actor) !== String(group.tenant)) {
    throw new AppError('You do not have access to this auto-scaling group.', 403, 'FORBIDDEN');
  }
  await VirtualMachine.updateMany({ autoScalingGroup: group._id }, { $set: { autoScalingGroup: null } });
  await AutoScalingGroup.deleteOne({ _id: group._id });
  return { deleted: true, id: String(group._id) };
}

async function evaluateGroup(group, actor = null) {
  const now = new Date();
  const activeCount = await VirtualMachine.countDocuments({
    autoScalingGroup: group._id,
    status: { $in: ['running', 'stopped'] },
  });
  if (activeCount >= group.maxVms) {
    return { groupId: String(group._id), name: group.name, scaled: false, reason: 'Max VM count reached' };
  }

  const cpuUtilization = await getClusterCpuUtilization();
  if (cpuUtilization < group.thresholdPercent) {
    return {
      groupId: String(group._id),
      name: group.name,
      scaled: false,
      reason: `Cluster CPU ${cpuUtilization}% below threshold ${group.thresholdPercent}%`,
    };
  }

  // Atomically claim the cooldown window so concurrent evaluations cannot spam VMs.
  const cutoff = new Date(now.getTime() - group.cooldownSeconds * 1000);
  const claimed = await AutoScalingGroup.findOneAndUpdate(
    {
      _id: group._id,
      enabled: true,
      $or: [{ lastAttemptAt: null }, { lastAttemptAt: { $lte: cutoff } }],
    },
    { $set: { lastAttemptAt: now } },
    { new: true }
  );
  if (!claimed) {
    return { groupId: String(group._id), name: group.name, scaled: false, reason: 'Cooldown active' };
  }

  let effectiveActor = actor;
  if (!effectiveActor) {
    effectiveActor = (await User.findById(group.createdBy)) || {
      _id: group.createdBy || null,
      role: 'admin',
      tenant: null,
    };
  }

  const tenantId = group.tenant._id || group.tenant;
  const vmName = `${group.template.namePrefix}-${activeCount + 1}`;
  try {
    const vm = await createVm({
      name: vmName,
      tenantId,
      vcpu: group.template.vcpu,
      ramGB: group.template.ramGB,
      osImage: group.template.osImage,
      actor: effectiveActor,
      autoScalingGroup: group._id,
    });
    await AutoScalingGroup.updateOne({ _id: group._id }, { $set: { lastScaledAt: new Date() } });
    await logEvent({
      type: 'AUTOSCALE_TRIGGERED',
      vm: vm._id,
      tenant: tenantId,
      actor: effectiveActor._id || null,
      sourceHost: vm.host?._id || null,
      message: `Auto-scaling group "${group.name}" created VM ${vm.name}`,
      metadata: {
        groupId: String(group._id),
        groupName: group.name,
        clusterCpuUtilizationPercent: cpuUtilization,
        thresholdPercent: group.thresholdPercent,
        template: group.template,
      },
    });
    return {
      groupId: String(group._id),
      name: group.name,
      scaled: true,
      reason: `Cluster CPU ${cpuUtilization}% reached threshold ${group.thresholdPercent}%`,
      vm: serializeVm(vm),
    };
  } catch (err) {
    if (err instanceof AllocationError || err.code === 'ALLOCATION_REJECTED') {
      await logEvent({
        type: 'AUTOSCALE_BLOCKED',
        tenant: tenantId,
        actor: effectiveActor._id || null,
        message: `Auto-scaling group "${group.name}" blocked: ${err.message}`,
        metadata: {
          groupId: String(group._id),
          groupName: group.name,
          reason: err.message,
          clusterCpuUtilizationPercent: cpuUtilization,
          thresholdPercent: group.thresholdPercent,
        },
      });
      return { groupId: String(group._id), name: group.name, scaled: false, reason: err.message };
    }
    throw err;
  }
}

async function evaluateAllGroups({ actor = null, tenantId = null } = {}) {
  const filter = { enabled: true };
  if (tenantId) filter.tenant = tenantId;
  const groups = await AutoScalingGroup.find(filter).sort({ createdAt: 1 });
  const results = [];
  for (const group of groups) {
    // eslint-disable-next-line no-await-in-loop
    results.push(await evaluateGroup(group, actor));
  }
  return {
    clusterCpuUtilizationPercent: await getClusterCpuUtilization(),
    evaluatedAt: new Date(),
    results,
  };
}

module.exports = {
  listGroups,
  createGroup,
  updateGroup,
  deleteGroup,
  evaluateAllGroups,
  getClusterCpuUtilization,
};
