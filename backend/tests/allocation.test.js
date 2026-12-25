const systemConfig = require('../config/systemConfig');
const {
  findBestFit,
  findFirstFit,
  selectHost,
  hostFits,
  getRejectionReason,
} = require('../services/allocationService');

function makeHost(overrides = {}) {
  return {
    hostId: 'host-1',
    order: 1,
    status: 'online',
    vcpuCapacity: 24,
    ramCapacityGB: 32,
    usedVcpu: 0,
    usedRamGB: 0,
    ...overrides,
  };
}

function makeHosts() {
  return [
    makeHost({ hostId: 'host-1', order: 1 }),
    makeHost({ hostId: 'host-2', order: 2 }),
    makeHost({ hostId: 'host-3', order: 3 }),
    makeHost({ hostId: 'host-4', order: 4 }),
  ];
}

describe('Centralized system configuration', () => {
  test('contains every mandated hackathon parameter', () => {
    expect(systemConfig.physicalHosts).toBe(4);
    expect(systemConfig.physicalCpuCoresPerHost).toBe(16);
    expect(systemConfig.physicalRamGBPerHost).toBe(32);
    expect(systemConfig.cpuOvercommitRatio).toBe(1.5);
    expect(systemConfig.virtualCpuCapacityPerHost).toBe(24);
    expect(systemConfig.ramOvercommitAllowed).toBe(false);
    expect(systemConfig.allocationPolicies.default).toBe('best-fit');
    expect(systemConfig.allocationPolicies.alternative).toBe('first-fit');
    expect(systemConfig.billing.cpuRatePerVcpuHour).toBe(3);
    expect(systemConfig.billing.ramRatePerGBHour).toBe(0.5);
    expect(systemConfig.hostOrder).toHaveLength(4);
    expect(systemConfig.osImages.map((i) => i.name)).toEqual([
      'Ubuntu 24.04',
      'Ubuntu 22.04',
      'Debian 12',
      'Windows Server 2022',
    ]);
  });

  test('config object is immutable', () => {
    expect(Object.isFrozen(systemConfig)).toBe(true);
    expect(Object.isFrozen(systemConfig.billing)).toBe(true);
  });
});

describe('Pure allocation algorithms', () => {
  test('Best-Fit chooses the host with the least remaining normalized capacity', () => {
    const hosts = [
      makeHost({ hostId: 'host-1', order: 1, usedVcpu: 4, usedRamGB: 4 }), // free 20 vCPU / 28 GB
      makeHost({ hostId: 'host-2', order: 2, usedVcpu: 16, usedRamGB: 20 }), // free 8 vCPU / 12 GB
      makeHost({ hostId: 'host-3', order: 3, usedVcpu: 20, usedRamGB: 30 }), // free 4 vCPU / 2 GB (cannot fit)
    ];
    const request = { vcpu: 4, ramGB: 8 };
    const selected = findBestFit(hosts, request);
    expect(selected.hostId).toBe('host-2');
    // host-2 leftover: 4/24 + 4/32 = 0.2917 vs host-1 leftover 16/24 + 20/32 = 1.2917
  });

  test('First-Fit chooses the first host in configured order that fits', () => {
    const hosts = makeHosts();
    hosts[0] = makeHost({ hostId: 'host-1', order: 1, usedVcpu: 22 }); // only 2 vCPU free
    const request = { vcpu: 4, ramGB: 8 };
    const selected = findFirstFit(hosts, request);
    expect(selected.hostId).toBe('host-2');
  });

  test('Best-Fit and First-Fit can pick different hosts for the same request', () => {
    const hosts = [
      makeHost({ hostId: 'host-1', order: 1, usedVcpu: 4, usedRamGB: 4 }),
      makeHost({ hostId: 'host-2', order: 2, usedVcpu: 16, usedRamGB: 20 }),
    ];
    const request = { vcpu: 4, ramGB: 8 };
    expect(findBestFit(hosts, request).hostId).toBe('host-2');
    expect(findFirstFit(hosts, request).hostId).toBe('host-1');
    expect(selectHost(hosts, request, 'best-fit').hostId).toBe('host-2');
    expect(selectHost(hosts, request, 'first-fit').hostId).toBe('host-1');
  });

  test('algorithms skip hosts that are not online', () => {
    const hosts = [
      makeHost({ hostId: 'host-1', order: 1, status: 'powered_off' }),
      makeHost({ hostId: 'host-2', order: 2, usedVcpu: 20 }),
    ];
    const request = { vcpu: 4, ramGB: 8 };
    expect(findFirstFit(hosts, request).hostId).toBe('host-2');
    expect(findBestFit(hosts, request).hostId).toBe('host-2');
  });

  test('no host fits -> both algorithms return null', () => {
    const hosts = [makeHost({ hostId: 'host-1', usedVcpu: 24, usedRamGB: 32 })];
    expect(findBestFit(hosts, { vcpu: 1, ramGB: 1 })).toBeNull();
    expect(findFirstFit(hosts, { vcpu: 1, ramGB: 1 })).toBeNull();
  });

  test('CPU capacity limit: host with 24 used vCPU cannot host another VM', () => {
    const host = makeHost({ usedVcpu: 24, usedRamGB: 0 });
    expect(hostFits(host, { vcpu: 1, ramGB: 1 })).toBe(false);
    expect(hostFits(host, { vcpu: 0.5, ramGB: 1 })).toBe(false);
  });

  test('RAM capacity limit: overcommit is not allowed', () => {
    const host = makeHost({ usedVcpu: 0, usedRamGB: 32 });
    expect(hostFits(host, { vcpu: 1, ramGB: 1 })).toBe(false);
    const almostFull = makeHost({ usedVcpu: 0, usedRamGB: 30 });
    expect(hostFits(almostFull, { vcpu: 1, ramGB: 2 })).toBe(true);
    expect(hostFits(almostFull, { vcpu: 1, ramGB: 2.5 })).toBe(false);
  });

  test('exact-fit request is allowed on both CPU and RAM', () => {
    const host = makeHost({ usedVcpu: 20, usedRamGB: 30 });
    expect(hostFits(host, { vcpu: 4, ramGB: 2 })).toBe(true);
    expect(hostFits(host, { vcpu: 4.1, ramGB: 2 })).toBe(false);
    expect(hostFits(host, { vcpu: 4, ramGB: 2.1 })).toBe(false);
  });

  test('Best-Fit guards RAM dimension, not just CPU', () => {
    const hosts = [
      makeHost({ hostId: 'host-1', order: 1, usedVcpu: 0, usedRamGB: 28 }), // 4 GB free
      makeHost({ hostId: 'host-2', order: 2, usedVcpu: 16, usedRamGB: 4 }), // 12 GB free
    ];
    // Request 2 vCPU / 8 GB: host-1 excluded by RAM, even though it has more CPU.
    expect(findBestFit(hosts, { vcpu: 2, ramGB: 8 }).hostId).toBe('host-2');
  });
});

describe('Allocation rejection messages', () => {
  test('reports free RAM shortage clearly', () => {
    const hosts = [makeHost({ hostId: 'host-1', usedVcpu: 0, usedRamGB: 20 })]; // 12 GB free
    expect(getRejectionReason(hosts, { vcpu: 2, ramGB: 16 })).toBe('No host has 16 GB free RAM.');
  });

  test('reports RAM shortage when every host has 12 GB free but 16 GB requested', () => {
    const hosts = makeHosts().map((h) => ({ ...h, usedRamGB: 20 })); // 12 GB free on each
    expect(getRejectionReason(hosts, { vcpu: 2, ramGB: 16 })).toBe('No host has 16 GB free RAM.');
  });

  test('matches the spec example: "No host has 12 GB free RAM."', () => {
    const hosts = makeHosts().map((h) => ({ ...h, usedRamGB: 21 })); // 11 GB free on each
    expect(getRejectionReason(hosts, { vcpu: 2, ramGB: 12 })).toBe('No host has 12 GB free RAM.');
  });

  test('reports free vCPU shortage clearly', () => {
    const hosts = [makeHost({ hostId: 'host-1', usedVcpu: 20, usedRamGB: 0 })]; // 4 vCPU free
    expect(getRejectionReason(hosts, { vcpu: 8, ramGB: 2 })).toBe('No host has 8 vCPU free.');
  });

  test('reports when no single host has both resources', () => {
    const hosts = [
      makeHost({ hostId: 'host-1', order: 1, usedVcpu: 16, usedRamGB: 30 }), // 8 vCPU / 2 GB free
      makeHost({ hostId: 'host-2', order: 2, usedVcpu: 22, usedRamGB: 12 }), // 2 vCPU / 20 GB free
    ];
    expect(getRejectionReason(hosts, { vcpu: 8, ramGB: 8 })).toBe(
      'No single host has 8 vCPU and 8 GB RAM available.'
    );
  });

  test('reports when no online host exists', () => {
    const hosts = [makeHost({ status: 'powered_off' })];
    expect(getRejectionReason(hosts, { vcpu: 2, ramGB: 4 })).toBe('No online host is available.');
  });
});
