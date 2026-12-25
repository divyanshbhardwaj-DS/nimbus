const systemConfig = require('../config/systemConfig');
const { round2 } = require('./money');

const OS_NAME_BY_ID = Object.fromEntries(systemConfig.osImages.map((img) => [img.id, img.name]));

function osImageName(id) {
  return OS_NAME_BY_ID[id] || id;
}

function hostCountsFromAggregation(rows = []) {
  const map = new Map();
  for (const row of rows) {
    map.set(String(row._id), { runningVms: row.runningVms || 0, stoppedVms: row.stoppedVms || 0 });
  }
  return map;
}

function serializeHost(host, counts = {}) {
  if (!host) return null;
  const vcpuCapacity = Number(host.vcpuCapacity ?? systemConfig.virtualCpuCapacityPerHost);
  const ramCapacityGB = Number(host.ramCapacityGB ?? systemConfig.physicalRamGBPerHost);
  const usedVcpu = Number(host.usedVcpu || 0);
  const usedRamGB = Number(host.usedRamGB || 0);
  return {
    id: host.hostId || String(host._id),
    _id: String(host._id),
    name: host.name,
    order: host.order ?? 0,
    status: host.status,
    cpuCapacityCores: host.cpuCapacityCores ?? systemConfig.physicalCpuCoresPerHost,
    ramCapacityGB,
    vcpuCapacity,
    usedVcpu,
    freeVcpu: Math.max(0, vcpuCapacity - usedVcpu),
    usedRamGB,
    freeRamGB: Math.max(0, ramCapacityGB - usedRamGB),
    cpuUtilizationPercent: vcpuCapacity ? round2((usedVcpu / vcpuCapacity) * 100) : 0,
    ramUtilizationPercent: ramCapacityGB ? round2((usedRamGB / ramCapacityGB) * 100) : 0,
    runningVms: counts.runningVms || 0,
    stoppedVms: counts.stoppedVms || 0,
    createdAt: host.createdAt,
    updatedAt: host.updatedAt,
  };
}

function serializePopulationRef(ref, type) {
  if (!ref) return null;
  if (typeof ref === 'string') return { id: ref, name: null };
  if (ref._id) {
    if (type === 'tenant') {
      return { id: String(ref._id), name: ref.name || null, email: ref.email || null };
    }
    if (type === 'host') {
      return {
        id: ref.hostId || String(ref._id),
        _id: String(ref._id),
        name: ref.name || null,
        status: ref.status || null,
      };
    }
    return { id: String(ref._id), name: ref.name || null };
  }
  return null;
}

function serializeVm(vm) {
  if (!vm) return null;
  const vmIdOf = (ref) => (ref && ref.vmId ? ref.vmId : null);
  return {
    id: vm.vmId,
    _id: String(vm._id),
    name: vm.name,
    tenant: serializePopulationRef(vm.tenant, 'tenant'),
    host: serializePopulationRef(vm.host, 'host'),
    vcpu: vm.vcpu,
    ramGB: vm.ramGB,
    osImage: vm.osImage,
    osImageName: osImageName(vm.osImage),
    status: vm.status,
    autoScalingGroup: vm.autoScalingGroup ? String(vm.autoScalingGroup._id || vm.autoScalingGroup) : null,
    createdAt: vm.createdAt,
    updatedAt: vm.updatedAt,
    terminatedAt: vm.terminatedAt || null,
    _vmId: vmIdOf(vm),
  };
}

function serializeTenant(tenant) {
  if (!tenant) return null;
  return {
    id: String(tenant._id),
    _id: String(tenant._id),
    name: tenant.name,
    email: tenant.email,
    createdAt: tenant.createdAt,
    updatedAt: tenant.updatedAt,
  };
}

function serializeUser(user) {
  if (!user) return null;
  const tenant = user.tenant && user.tenant._id ? user.tenant : null;
  return {
    id: String(user._id),
    name: user.name,
    email: user.email,
    role: user.role,
    tenant: tenant
      ? { id: String(tenant._id), name: tenant.name, email: tenant.email }
      : user.tenant
        ? { id: String(user.tenant), name: null, email: null }
        : null,
    createdAt: user.createdAt,
  };
}

module.exports = {
  osImageName,
  hostCountsFromAggregation,
  serializeHost,
  serializeVm,
  serializeTenant,
  serializeUser,
};
