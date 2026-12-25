const Host = require('../models/Host');
const VirtualMachine = require('../models/VirtualMachine');
const EventLog = require('../models/EventLog');
const UtilizationSample = require('../models/UtilizationSample');
const systemConfig = require('../config/systemConfig');
const { serializeHost, serializeVm, hostCountsFromAggregation } = require('../utils/serializers');
const { logEvent } = require('./eventService');
const { AppError } = require('../utils/errors');
const { round2 } = require('../utils/money');

/**
 * Idempotently bootstrap exactly the four physical hosts from centralized
 * config. Uses upsert + unique hostId so restarts never create duplicates.
 */
async function initializeHosts() {
  const operations = systemConfig.hostOrder.map((hostId, index) =>
    ({
      updateOne: {
        filter: { hostId },
        update: {
          $setOnInsert: {
            hostId,
            name: systemConfig.hostNames[hostId] || hostId,
            order: index + 1,
            status: 'online',
            cpuCapacityCores: systemConfig.physicalCpuCoresPerHost,
            ramCapacityGB: systemConfig.physicalRamGBPerHost,
            vcpuCapacity: systemConfig.virtualCpuCapacityPerHost,
            usedVcpu: 0,
            usedRamGB: 0,
          },
        },
        upsert: true,
      },
    })
  );

  if (operations.length) await Host.bulkWrite(operations, { ordered: false });
  const hosts = await Host.find().sort({ order: 1, hostId: 1 });

  // Persist an initial utilization sample history for the heatmap bonus.
  const sampleCount = await UtilizationSample.estimatedDocumentCount();
  if (sampleCount === 0) {
    await recordUtilizationSnapshot(hosts);
  }
  return hosts;
}

async function getVmCountsByHost() {
  const rows = await VirtualMachine.aggregate([
    { $match: { status: { $in: ['running', 'stopped'] } } },
    {
      $group: {
        _id: '$host',
        runningVms: { $sum: { $cond: [{ $eq: ['$status', 'running'] }, 1, 0] } },
        stoppedVms: { $sum: { $cond: [{ $eq: ['$status', 'stopped'] }, 1, 0] } },
      },
    },
  ]);
  return hostCountsFromAggregation(rows);
}

async function listHostsWithCounts() {
  const [hosts, counts] = await Promise.all([
    Host.find().sort({ order: 1, hostId: 1 }),
    getVmCountsByHost(),
  ]);
  return hosts.map((host) => serializeHost(host, counts.get(String(host._id)) || {}));
}

async function findHostByIdentifier(identifier) {
  if (!identifier) return null;
  const host = await Host.findOne({ hostId: String(identifier) });
  if (host) return host;
  if (/^[a-fA-F0-9]{24}$/.test(String(identifier))) {
    return Host.findById(identifier);
  }
  return null;
}

async function getHostDetail(identifier) {
  const host = await findHostByIdentifier(identifier);
  if (!host) throw new AppError('Host not found', 404, 'HOST_NOT_FOUND');

  const [vms, counts, samples] = await Promise.all([
    VirtualMachine.find({ host: host._id })
      .sort({ createdAt: -1 })
      .populate('tenant', 'name email')
      .populate('host', 'hostId name status'),
    getVmCountsByHost(),
    UtilizationSample.find({ host: host._id }).sort({ timestamp: -1 }).limit(72).lean(),
  ]);

  return {
    host: serializeHost(host, counts.get(String(host._id)) || {}),
    vms: vms.map(serializeVm),
    utilizationHistory: samples
      .reverse()
      .map((s) => ({
        timestamp: s.timestamp,
        cpuUtilizationPercent: s.cpuUtilizationPercent,
        ramUtilizationPercent: s.ramUtilizationPercent,
        usedVcpu: s.usedVcpu,
        usedRamGB: s.usedRamGB,
        runningVms: s.runningVms,
      })),
  };
}

async function getAvailability() {
  const hosts = await Host.find({ status: 'online' }).sort({ order: 1 });
  const totalVcpuCapacity = hosts.reduce((sum, h) => sum + h.vcpuCapacity, 0);
  const usedVcpu = hosts.reduce((sum, h) => sum + h.usedVcpu, 0);
  const totalRamGB = hosts.reduce((sum, h) => sum + h.ramCapacityGB, 0);
  const usedRamGB = hosts.reduce((sum, h) => sum + h.usedRamGB, 0);
  const largestFreeVcpu = hosts.reduce((max, h) => Math.max(max, h.vcpuCapacity - h.usedVcpu), 0);
  const largestFreeRamGB = hosts.reduce((max, h) => Math.max(max, h.ramCapacityGB - h.usedRamGB), 0);

  return {
    totalHosts: await Host.countDocuments(),
    onlineHosts: hosts.length,
    totalVcpuCapacity,
    usedVcpu,
    availableVcpu: Math.max(0, totalVcpuCapacity - usedVcpu),
    totalRamGB,
    usedRamGB: round2(usedRamGB),
    availableRamGB: round2(Math.max(0, totalRamGB - usedRamGB)),
    largestFreeVcpu,
    largestFreeRamGB: round2(largestFreeRamGB),
    cpuUtilizationPercent: totalVcpuCapacity ? round2((usedVcpu / totalVcpuCapacity) * 100) : 0,
    ramUtilizationPercent: totalRamGB ? round2((usedRamGB / totalRamGB) * 100) : 0,
    physicalHosts: systemConfig.physicalHosts,
    physicalCpuCoresPerHost: systemConfig.physicalCpuCoresPerHost,
    physicalRamGBPerHost: systemConfig.physicalRamGBPerHost,
    cpuOvercommitRatio: systemConfig.cpuOvercommitRatio,
    virtualCpuCapacityPerHost: systemConfig.virtualCpuCapacityPerHost,
    ramOvercommitAllowed: systemConfig.ramOvercommitAllowed,
  };
}

/**
 * Persist a point-in-time utilization sample for every host. Called after each
 * resource-changing operation, giving the heatmap real historical data.
 */
async function recordUtilizationSnapshot(hostsInput = null, timestamp = new Date()) {
  const hosts = hostsInput || (await Host.find().sort({ order: 1 }));
  if (!hosts.length) return;

  const runningRows = await VirtualMachine.aggregate([
    { $match: { status: 'running' } },
    { $group: { _id: '$host', count: { $sum: 1 } } },
  ]);
  const runningByHost = new Map(runningRows.map((row) => [String(row._id), row.count]));

  const samples = hosts.map((host) => {
    const vcpuCapacity = host.vcpuCapacity || systemConfig.virtualCpuCapacityPerHost;
    const ramCapacityGB = host.ramCapacityGB || systemConfig.physicalRamGBPerHost;
    return {
      host: host._id,
      hostId: host.hostId,
      usedVcpu: host.usedVcpu,
      usedRamGB: host.usedRamGB,
      cpuUtilizationPercent: vcpuCapacity ? round2((host.usedVcpu / vcpuCapacity) * 100) : 0,
      ramUtilizationPercent: ramCapacityGB ? round2((host.usedRamGB / ramCapacityGB) * 100) : 0,
      runningVms: runningByHost.get(String(host._id)) || 0,
      hostStatus: host.status,
      timestamp,
    };
  });
  await UtilizationSample.insertMany(samples);
}

async function getHeatmap(hours = 24) {
  const safeHours = Math.min(Math.max(Number(hours) || 24, 1), 168);
  const to = new Date();
  const from = new Date(to.getTime() - safeHours * 60 * 60 * 1000);
  const [hosts, samples] = await Promise.all([
    Host.find().sort({ order: 1, hostId: 1 }),
    UtilizationSample.find({ timestamp: { $gte: from, $lte: to } }).sort({ timestamp: 1 }).lean(),
  ]);
  const byHost = new Map();
  for (const sample of samples) {
    const key = String(sample.host);
    if (!byHost.has(key)) byHost.set(key, []);
    byHost.get(key).push({
      timestamp: sample.timestamp,
      cpuUtilizationPercent: sample.cpuUtilizationPercent,
      ramUtilizationPercent: sample.ramUtilizationPercent,
      usedVcpu: sample.usedVcpu,
      usedRamGB: sample.usedRamGB,
      runningVms: sample.runningVms,
    });
  }
  return {
    hours: safeHours,
    from,
    to,
    hosts: hosts.map((host) => ({
      id: host.hostId,
      name: host.name,
      status: host.status,
      cpuUtilizationPercent: host.vcpuCapacity
        ? round2((host.usedVcpu / host.vcpuCapacity) * 100)
        : 0,
      ramUtilizationPercent: host.ramCapacityGB
        ? round2((host.usedRamGB / host.ramCapacityGB) * 100)
        : 0,
      samples: byHost.get(String(host._id)) || [],
    })),
  };
}

async function updateHostStatus(identifier, status, actor) {
  const host = await findHostByIdentifier(identifier);
  if (!host) throw new AppError('Host not found', 404, 'HOST_NOT_FOUND');
  if (!['online', 'powered_off'].includes(status)) {
    throw new AppError('Invalid host status', 422, 'VALIDATION_ERROR');
  }
  if (host.status === status) {
    const counts = await getVmCountsByHost();
    return serializeHost(host, counts.get(String(host._id)) || {});
  }

  if (status === 'powered_off') {
    const activeVms = await VirtualMachine.countDocuments({
      host: host._id,
      status: { $in: ['running', 'stopped'] },
    });
    if (activeVms > 0) {
      throw new AppError(
        `Host ${host.hostId} still has ${activeVms} active VM(s) assigned and cannot be powered off.`,
        409,
        'HOST_NOT_EMPTY'
      );
    }
  }

  host.status = status;
  await host.save();

  await logEvent({
    type: status === 'powered_off' ? 'HOST_POWERED_OFF' : 'HOST_POWERED_ON',
    actor: actor ? actor._id : null,
    sourceHost: host._id,
    message: `Host ${host.hostId} (${host.name}) marked ${status}`,
    metadata: { hostId: host.hostId, status },
  });
  await recordUtilizationSnapshot();

  const counts = await getVmCountsByHost();
  return serializeHost(host, counts.get(String(host._id)) || {});
}

module.exports = {
  initializeHosts,
  getVmCountsByHost,
  listHostsWithCounts,
  findHostByIdentifier,
  getHostDetail,
  getAvailability,
  recordUtilizationSnapshot,
  getHeatmap,
  updateHostStatus,
};
