/**
 * NimbusLab centralized system configuration.
 * Every physical/logical capacity, policy, billing rate and catalogue entry
 * lives here. Backend services and API responses read from this single source.
 */
const physicalCpuCoresPerHost = 16;
const cpuOvercommitRatio = 1.5;
const virtualCpuCapacityPerHost = 24;

// Guard against accidental drift in the centralized values.
if (Math.round(physicalCpuCoresPerHost * cpuOvercommitRatio) !== virtualCpuCapacityPerHost) {
  throw new Error('Invalid NimbusLab config: vCPU capacity must equal physical cores * overcommit ratio');
}

const systemConfig = Object.freeze({
  physicalHosts: 4,
  physicalCpuCoresPerHost,
  physicalRamGBPerHost: 32,
  cpuOvercommitRatio,
  virtualCpuCapacityPerHost,
  ramOvercommitAllowed: false,

  allocationPolicies: Object.freeze({
    default: 'best-fit',
    alternative: 'first-fit',
    available: Object.freeze(['best-fit', 'first-fit']),
    labels: Object.freeze({
      'best-fit': 'Best-Fit',
      'first-fit': 'First-Fit',
    }),
  }),

  billing: Object.freeze({
    currency: 'INR',
    cpuRatePerVcpuHour: 3,
    ramRatePerGBHour: 0.5,
  }),

  osImages: Object.freeze([
    Object.freeze({ id: 'ubuntu-24.04', name: 'Ubuntu 24.04', family: 'linux' }),
    Object.freeze({ id: 'ubuntu-22.04', name: 'Ubuntu 22.04', family: 'linux' }),
    Object.freeze({ id: 'debian-12', name: 'Debian 12', family: 'linux' }),
    Object.freeze({ id: 'windows-server-2022', name: 'Windows Server 2022', family: 'windows' }),
  ]),

  // Deterministic default order used by First-Fit and initial host bootstrap.
  hostOrder: Object.freeze(['host-1', 'host-2', 'host-3', 'host-4']),
  hostNames: Object.freeze({
    'host-1': 'Nimbus Node 1',
    'host-2': 'Nimbus Node 2',
    'host-3': 'Nimbus Node 3',
    'host-4': 'Nimbus Node 4',
  }),

  // Bonus: conservative energy estimate used by the consolidation report.
  energy: Object.freeze({
    wattsPerHost: 150,
    hoursPerMonth: 730,
    costPerKwhINR: 8,
  }),

  autoscaling: Object.freeze({
    defaultThresholdPercent: 80,
    defaultCooldownSeconds: 300,
    defaultMaxVms: 5,
    pollIntervalMs: 30000,
  }),

  vmLimits: Object.freeze({
    minVcpu: 1,
    maxVcpu: 24,
    minRamGB: 1,
    maxRamGB: 32,
  }),
});

module.exports = systemConfig;
