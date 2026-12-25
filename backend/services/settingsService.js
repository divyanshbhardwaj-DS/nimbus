const Settings = require('../models/Settings');
const systemConfig = require('../config/systemConfig');
const { logEvent } = require('./eventService');
const { AppError } = require('../utils/errors');

const SETTINGS_KEY = 'global';

async function getSettingsDocument() {
  let settings = await Settings.findOne({ key: SETTINGS_KEY });
  if (!settings) {
    try {
      settings = await Settings.create({
        key: SETTINGS_KEY,
        allocationPolicy: systemConfig.allocationPolicies.default,
      });
    } catch (err) {
      if (err.code !== 11000) throw err;
      settings = await Settings.findOne({ key: SETTINGS_KEY });
    }
  }
  return settings;
}

async function getActivePolicy() {
  const settings = await getSettingsDocument();
  return settings.allocationPolicy;
}

function serializeSettings(settings) {
  return {
    allocationPolicy: settings.allocationPolicy,
    updatedAt: settings.updatedAt,
    availablePolicies: systemConfig.allocationPolicies.available.map((id) => ({
      id,
      label: systemConfig.allocationPolicies.labels[id],
      description:
        id === 'best-fit'
          ? 'Places the VM on the host that leaves the least remaining normalized capacity after allocation.'
          : 'Places the VM on the first host in configured order that has enough free vCPU and RAM.',
    })),
    system: {
      physicalHosts: systemConfig.physicalHosts,
      physicalCpuCoresPerHost: systemConfig.physicalCpuCoresPerHost,
      physicalRamGBPerHost: systemConfig.physicalRamGBPerHost,
      cpuOvercommitRatio: systemConfig.cpuOvercommitRatio,
      virtualCpuCapacityPerHost: systemConfig.virtualCpuCapacityPerHost,
      ramOvercommitAllowed: systemConfig.ramOvercommitAllowed,
      defaultAllocationPolicy: systemConfig.allocationPolicies.default,
      alternativeAllocationPolicy: systemConfig.allocationPolicies.alternative,
      billing: systemConfig.billing,
      osImages: systemConfig.osImages,
      vmLimits: systemConfig.vmLimits,
      energy: systemConfig.energy,
      autoscaling: systemConfig.autoscaling,
    },
  };
}

async function updateAllocationPolicy(policy, actor) {
  if (!systemConfig.allocationPolicies.available.includes(policy)) {
    throw new AppError('Invalid allocation policy', 422, 'VALIDATION_ERROR');
  }
  const settings = await getSettingsDocument();
  const previous = settings.allocationPolicy;
  settings.allocationPolicy = policy;
  settings.updatedBy = actor ? actor._id : null;
  await settings.save();

  await logEvent({
    type: 'SETTINGS_POLICY_CHANGED',
    actor: actor ? actor._id : null,
    message: `Allocation policy changed from ${previous} to ${policy}`,
    metadata: { from: previous, to: policy },
  });
  return settings;
}

module.exports = {
  getSettingsDocument,
  getActivePolicy,
  serializeSettings,
  updateAllocationPolicy,
};
