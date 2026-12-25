const {
  setupTestApp,
  resetTestState,
  teardownTestApp,
  getApp,
  adminLogin,
  registerTenant,
  createVm,
  request,
} = require('./testUtils');

function auth(token) {
  return { Authorization: `Bearer ${token}` };
}

let app;
let adminToken;

describe('Bonus features', () => {
  beforeAll(async () => {
    await setupTestApp();
    app = getApp();
  });

  beforeEach(async () => {
    await resetTestState();
    adminToken = (await adminLogin()).token;
  });

  afterAll(async () => {
    await teardownTestApp();
  });

  test('consolidation packs VMs, powers off emptied hosts, estimates energy and logs events', async () => {
    const Host = require('../models/Host');
    const EventLog = require('../models/EventLog');
    const tenant = await registerTenant();

    const vm1 = await createVm(adminToken, {
      name: 'pack-a',
      tenantId: tenant.tenant.id,
      vcpu: 8,
      ramGB: 8,
      osImage: 'ubuntu-24.04',
    });
    const vm2 = await createVm(adminToken, {
      name: 'pack-b',
      tenantId: tenant.tenant.id,
      vcpu: 8,
      ramGB: 8,
      osImage: 'ubuntu-24.04',
    });
    expect(vm1.body.vm.host.id).toBe('host-1');
    expect(vm2.body.vm.host.id).toBe('host-1'); // Best-Fit packs both on host-1

    // Move one VM to host-2 so consolidation has real work to do.
    const migrated = await request(app)
      .post(`/api/vms/${vm1.body.vm.id}/migrate`)
      .set(auth(adminToken))
      .send({ destinationHostId: 'host-2' });
    expect(migrated.status).toBe(200);

    const result = await request(app)
      .post('/api/hosts/consolidate')
      .set(auth(adminToken))
      .send({});
    expect(result.status).toBe(200);
    expect(result.body.poweredOffHosts.sort()).toEqual(['host-2', 'host-3', 'host-4']);
    expect(result.body.movedVms).toHaveLength(1);
    expect(result.body.movedVms[0]).toMatchObject({
      vmId: vm1.body.vm.id,
      fromHost: 'host-2',
      toHost: 'host-1',
    });
    // 3 hosts * 150W * 730h / 1000 = 328.5 kWh; * ₹8 = ₹2628
    expect(result.body.estimatedEnergySavings).toMatchObject({
      hostsPoweredOff: 3,
      wattsPerHost: 150,
      hoursPerMonth: 730,
      kwhPerMonth: 328.5,
      costPerKwhINR: 8,
      inrPerMonth: 2628,
    });
    expect(result.body.skipped.some((s) => s.hostId === 'host-1')).toBe(true);

    const hosts = await Host.find().sort({ order: 1 });
    expect(hosts.map((h) => [h.hostId, h.status])).toEqual([
      ['host-1', 'online'],
      ['host-2', 'powered_off'],
      ['host-3', 'powered_off'],
      ['host-4', 'powered_off'],
    ]);
    const host1 = hosts[0];
    expect(host1.usedVcpu).toBe(16);
    expect(host1.usedRamGB).toBe(16);

    const migratedEvents = await EventLog.find({ type: 'VM_MIGRATED', 'metadata.reason': 'consolidation' });
    expect(migratedEvents).toHaveLength(1);
    expect(migratedEvents[0].metadata.fromHostId).toBe('host-2');
    expect(migratedEvents[0].metadata.toHostId).toBe('host-1');
    expect(await EventLog.countDocuments({ type: 'HOST_POWERED_OFF' })).toBe(3);

    // New allocations ignore powered-off hosts.
    const postConsolidation = await createVm(adminToken, {
      name: 'after-pack',
      tenantId: tenant.tenant.id,
      vcpu: 4,
      ramGB: 8,
      osImage: 'ubuntu-24.04',
    });
    expect(postConsolidation.status).toBe(201);
    expect(postConsolidation.body.vm.host.id).toBe('host-1');

    // Admin can bring a host back online.
    const online = await request(app)
      .patch('/api/hosts/host-2/status')
      .set(auth(adminToken))
      .send({ status: 'online' });
    expect(online.status).toBe(200);
    expect(online.body.host.status).toBe('online');

    // Cannot power off a host that still has VMs.
    const blockedOff = await request(app)
      .patch('/api/hosts/host-1/status')
      .set(auth(adminToken))
      .send({ status: 'powered_off' });
    expect(blockedOff.status).toBe(409);
    expect(blockedOff.body.error.code).toBe('HOST_NOT_EMPTY');

    // Heatmap exposes persisted samples including powered-off status and post-move usage.
    const heatmap = await request(app)
      .get('/api/hosts/heatmap?hours=24')
      .set(auth(adminToken));
    expect(heatmap.status).toBe(200);
    expect(heatmap.body.hosts).toHaveLength(4);
    const h1 = heatmap.body.hosts.find((h) => h.id === 'host-1');
    const h2 = heatmap.body.hosts.find((h) => h.id === 'host-2');
    expect(h1.samples.length).toBeGreaterThanOrEqual(2);
    expect(h2.samples.length).toBeGreaterThanOrEqual(2);
    expect(h1.samples[h1.samples.length - 1].usedVcpu).toBeGreaterThanOrEqual(16);
    expect(h2.samples.some((s) => s.cpuUtilizationPercent === 0)).toBe(true);
  });

  test('consolidation leaves at least one host online when cluster is empty', async () => {
    const result = await request(app)
      .post('/api/hosts/consolidate')
      .set(auth(adminToken))
      .send({});
    expect(result.status).toBe(200);
    expect(result.body.poweredOffHosts.sort()).toEqual(['host-2', 'host-3', 'host-4']);
    const Host = require('../models/Host');
    expect(await Host.countDocuments({ status: 'online' })).toBe(1);
    expect(await Host.countDocuments({ hostId: 'host-1', status: 'online' })).toBe(1);
  });

  test('auto-scaling creates VMs within threshold/cooldown/max limits and respects ownership', async () => {
    const EventLog = require('../models/EventLog');
    const tenantA = await registerTenant({ tenantName: 'Scale A' });
    const tenantB = await registerTenant({ tenantName: 'Scale B' });

    const created = await request(app)
      .post('/api/autoscaling')
      .set(auth(adminToken))
      .send({
        name: 'Web Tier',
        tenantId: tenantA.tenant.id,
        osImage: 'ubuntu-24.04',
        vcpu: 2,
        ramGB: 4,
        namePrefix: 'web-as',
        thresholdPercent: 5,
        cooldownSeconds: 60,
        maxVms: 2,
      });
    expect(created.status).toBe(201);
    const group = created.body.group;
    expect(group.tenant.id).toBe(tenantA.tenant.id);
    expect(group.thresholdPercent).toBe(5);
    expect(group.enabled).toBe(true);

    // Average CPU = 8/96 = 8.33% >= 5% threshold.
    const seedVm = await createVm(adminToken, {
      name: 'manual-load',
      tenantId: tenantA.tenant.id,
      vcpu: 8,
      ramGB: 4,
      osImage: 'ubuntu-24.04',
    });
    expect(seedVm.status).toBe(201);

    const first = await request(app)
      .post('/api/autoscaling/evaluate')
      .set(auth(adminToken))
      .send({});
    expect(first.status).toBe(200);
    // 8.33% before scaling; 10/96 = 10.42% after the 2 vCPU VM is added.
    expect(first.body.clusterCpuUtilizationPercent).toBeCloseTo(10.42, 1);
    expect(first.body.results).toHaveLength(1);
    expect(first.body.results[0].scaled).toBe(true);
    expect(first.body.results[0].vm.name).toBe('web-as-1');
    expect(first.body.results[0].vm.autoScalingGroup).toBe(group.id);

    // Immediate re-evaluation is blocked by cooldown (prevents uncontrolled scaling).
    const second = await request(app)
      .post('/api/autoscaling/evaluate')
      .set(auth(adminToken))
      .send({});
    expect(second.status).toBe(200);
    expect(second.body.results[0].scaled).toBe(false);
    expect(second.body.results[0].reason).toBe('Cooldown active');

    // maxVms cap blocks scaling.
    const capUpdate = await request(app)
      .patch(`/api/autoscaling/${group.id}`)
      .set(auth(adminToken))
      .send({ maxVms: 1, cooldownSeconds: 0 });
    expect(capUpdate.status).toBe(200);
    const capped = await request(app)
      .post('/api/autoscaling/evaluate')
      .set(auth(adminToken))
      .send({});
    expect(capped.body.results[0].scaled).toBe(false);
    expect(capped.body.results[0].reason).toBe('Max VM count reached');

    // Raise cap and zero cooldown -> next VM is created.
    await request(app)
      .patch(`/api/autoscaling/${group.id}`)
      .set(auth(adminToken))
      .send({ maxVms: 3, cooldownSeconds: 0 })
      .expect(200);
    const third = await request(app)
      .post('/api/autoscaling/evaluate')
      .set(auth(adminToken))
      .send({});
    expect(third.body.results[0].scaled).toBe(true);
    expect(third.body.results[0].vm.name).toBe('web-as-2');

    expect(await EventLog.countDocuments({ type: 'AUTOSCALE_TRIGGERED' })).toBe(2);
    const autoVms = await require('../models/VirtualMachine').find({ autoScalingGroup: group.id });
    expect(autoVms).toHaveLength(2);
    expect(autoVms.every((vm) => vm.tenant.toString() === tenantA.tenant.id)).toBe(true);

    // Listing: tenant A sees own group, tenant B sees none and cannot modify.
    const listA = await request(app).get('/api/autoscaling').set(auth(tenantA.token));
    expect(listA.body.items).toHaveLength(1);
    expect(listA.body.items[0].activeVms).toBe(2);
    const listB = await request(app).get('/api/autoscaling').set(auth(tenantB.token));
    expect(listB.body.items).toHaveLength(0);
    const denyUpdate = await request(app)
      .patch(`/api/autoscaling/${group.id}`)
      .set(auth(tenantB.token))
      .send({ enabled: false });
    expect(denyUpdate.status).toBe(403);
    const denyDelete = await request(app).delete(`/api/autoscaling/${group.id}`).set(auth(tenantB.token));
    expect(denyDelete.status).toBe(403);

    // Tenant can create/update own group but not one for another tenant.
    const ownGroup = await request(app)
      .post('/api/autoscaling')
      .set(auth(tenantA.token))
      .send({
        name: 'Tenant Owned',
        osImage: 'ubuntu-22.04',
        vcpu: 1,
        ramGB: 2,
        thresholdPercent: 90,
        maxVms: 2,
      });
    expect(ownGroup.status).toBe(201);
    expect(ownGroup.body.group.tenant.id).toBe(tenantA.tenant.id);
    const spoofGroup = await request(app)
      .post('/api/autoscaling')
      .set(auth(tenantA.token))
      .send({
        name: 'Spoof',
        tenantId: tenantB.tenant.id,
        osImage: 'ubuntu-22.04',
        vcpu: 1,
        ramGB: 2,
        thresholdPercent: 90,
      });
    expect(spoofGroup.status).toBe(403);

    // Delete group unlinks VMs (VMs remain).
    const deleted = await request(app).delete(`/api/autoscaling/${group.id}`).set(auth(adminToken));
    expect(deleted.status).toBe(200);
    const afterDelete = await require('../models/VirtualMachine').findById(autoVms[0]._id);
    expect(afterDelete.autoScalingGroup).toBeNull();
  });

  test('auto-scaling logs blocked attempt when no host capacity remains', async () => {
    const EventLog = require('../models/EventLog');
    const tenant = await registerTenant();
    const groupRes = await request(app)
      .post('/api/autoscaling')
      .set(auth(adminToken))
      .send({
        name: 'Big Nodes',
        tenantId: tenant.tenant.id,
        osImage: 'ubuntu-24.04',
        vcpu: 24,
        ramGB: 32,
        namePrefix: 'big',
        thresholdPercent: 1,
        cooldownSeconds: 0,
        maxVms: 5,
      });
    expect(groupRes.status).toBe(201);
    // Small VM creates >1% cluster CPU utilization on host-1 without blocking big hosts.
    await createVm(adminToken, {
      name: 'cpu-seed',
      tenantId: tenant.tenant.id,
      vcpu: 4,
      ramGB: 4,
      osImage: 'ubuntu-24.04',
    });

    const results = [];
    for (let i = 0; i < 4; i += 1) {
      // eslint-disable-next-line no-await-in-loop
      const res = await request(app).post('/api/autoscaling/evaluate').set(auth(adminToken)).send({});
      expect(res.status).toBe(200);
      results.push(res.body.results[0]);
    }
    expect(results.slice(0, 3).every((r) => r.scaled)).toBe(true);
    expect(results[3].scaled).toBe(false);
    expect(results[3].reason).toMatch(/No host has 32 GB free RAM/);
    expect(await EventLog.countDocuments({ type: 'AUTOSCALE_BLOCKED' })).toBe(1);
    expect(
      await EventLog.countDocuments({ type: 'ALLOCATION_REJECTED', 'metadata.operation': 'create' })
    ).toBeGreaterThanOrEqual(1);
  });

  test('assistant suggests specs via rule-based parser and requires confirmation before creation', async () => {
    const VirtualMachine = require('../models/VirtualMachine');
    const tenant = await registerTenant();

    const res = await request(app)
      .post('/api/assistant/suggest')
      .set(auth(tenant.token))
      .send({ prompt: 'Create a Linux machine for a Python lab of 40 students' });
    expect(res.status).toBe(200);
    expect(res.body.requiresConfirmation).toBe(true);
    expect(res.body.suggestion).toMatchObject({
      name: 'python-lab-vm',
      vcpu: 4,
      ramGB: 8,
      osImage: 'ubuntu-24.04',
      osImageName: 'Ubuntu 24.04',
      quantity: 1,
      parser: 'rule-based',
    });
    expect(res.body.suggestion.rationale).toContain('40 students');
    expect(res.body.availability).toHaveProperty('availableVcpu');
    // Suggestion alone must never create a VM.
    expect(await VirtualMachine.countDocuments()).toBe(0);

    // Second phrasing with explicit values and Windows.
    const win = await request(app)
      .post('/api/assistant/suggest')
      .set(auth(adminToken))
      .send({ prompt: 'Give me 2 Windows machines with 8 vCPU and 16 GB RAM for a database lab' });
    expect(win.status).toBe(200);
    expect(win.body.suggestion).toMatchObject({
      osImage: 'windows-server-2022',
      vcpu: 8,
      ramGB: 16,
      quantity: 2,
    });
    expect(win.body.suggestion.parser).toBe('rule-based');

    // User confirms by calling the normal VM API with the reviewed spec.
    const suggestion = res.body.suggestion;
    const confirm = await createVm(tenant.token, {
      name: suggestion.name,
      vcpu: suggestion.vcpu,
      ramGB: suggestion.ramGB,
      osImage: suggestion.osImage,
    });
    expect(confirm.status).toBe(201);
    expect(confirm.body.vm.tenant.id).toBe(tenant.tenant.id);
    expect(confirm.body.vm.vcpu).toBe(4);
    expect(confirm.body.vm.ramGB).toBe(8);

    const invalid = await request(app)
      .post('/api/assistant/suggest')
      .set(auth(tenant.token))
      .send({ prompt: 'x' });
    expect(invalid.status).toBe(422);
  });
});
