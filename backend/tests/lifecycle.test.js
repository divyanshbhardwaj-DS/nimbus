const mongoose = require('mongoose');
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

let app;
let adminToken;
let adminUser;

async function getHost(hostId) {
  const Host = require('../models/Host');
  return Host.findOne({ hostId });
}

describe('Hosts, lifecycle, migration and audit logging', () => {
  beforeAll(async () => {
    await setupTestApp();
    app = getApp();
  });

  beforeEach(async () => {
    await resetTestState();
    const login = await adminLogin();
    adminToken = login.token;
    adminUser = login.user;
  });

  afterAll(async () => {
    await teardownTestApp();
  });

  test('GET /health returns the required contract from environment variables', async () => {
    const res = await request(app).get('/health');
    expect(res.status).toBe(200);
    expect(res.body).toEqual({ roll_no: 'TEST-ROLL-001', problem: 1, commit: 'testcommit123' });
  });

  test('host initialization creates exactly four hosts and is idempotent', async () => {
    const { initializeHosts } = require('../services/hostService');
    const Host = require('../models/Host');
    await initializeHosts();
    await initializeHosts();
    expect(await Host.countDocuments()).toBe(4);

    const res = await request(app).get('/api/hosts').set('Authorization', `Bearer ${adminToken}`);
    expect(res.status).toBe(200);
    expect(res.body.items).toHaveLength(4);
    expect(res.body.allocationPolicy).toBe('best-fit');
    const ids = res.body.items.map((h) => h.id).sort();
    expect(ids).toEqual(['host-1', 'host-2', 'host-3', 'host-4']);
    for (const host of res.body.items) {
      expect(host.cpuCapacityCores).toBe(16);
      expect(host.ramCapacityGB).toBe(32);
      expect(host.vcpuCapacity).toBe(24);
      expect(host.usedVcpu).toBe(0);
      expect(host.usedRamGB).toBe(0);
      expect(host.status).toBe('online');
    }

    const availability = await request(app)
      .get('/api/hosts/availability')
      .set('Authorization', `Bearer ${adminToken}`);
    expect(availability.status).toBe(200);
    expect(availability.body.totalHosts).toBe(4);
    expect(availability.body.totalVcpuCapacity).toBe(96);
    expect(availability.body.totalRamGB).toBe(128);
    expect(availability.body.cpuOvercommitRatio).toBe(1.5);
    expect(availability.body.ramOvercommitAllowed).toBe(false);
  });

  test('admin creates a VM in Running state and resources/events/billing are persisted', async () => {
    const EventLog = require('../models/EventLog');
    const BillingRecord = require('../models/BillingRecord');
    const tenant = await registerTenant();

    const res = await createVm(adminToken, {
      name: 'web-1',
      tenantId: tenant.tenant.id,
      vcpu: 4,
      ramGB: 8,
      osImage: 'ubuntu-24.04',
    });
    expect(res.status).toBe(201);
    const vm = res.body.vm;
    expect(vm.id).toMatch(/^VM-/);
    expect(vm.name).toBe('web-1');
    expect(vm.status).toBe('running');
    expect(vm.vcpu).toBe(4);
    expect(vm.ramGB).toBe(8);
    expect(vm.osImage).toBe('ubuntu-24.04');
    expect(vm.osImageName).toBe('Ubuntu 24.04');
    expect(vm.host.id).toBe('host-1');
    expect(vm.tenant.id).toBe(tenant.tenant.id);

    const host = await getHost('host-1');
    expect(host.usedVcpu).toBe(4);
    expect(host.usedRamGB).toBe(8);

    const events = await EventLog.find({ vm: vm._id, type: 'VM_CREATED' });
    expect(events).toHaveLength(1);
    expect(String(events[0].tenant)).toBe(tenant.tenant.id);
    expect(String(events[0].sourceHost)).toBe(String(host._id));
    expect(String(events[0].actor)).toBe(adminUser.id);

    const records = await BillingRecord.find({ vm: vm._id });
    expect(records.length).toBeGreaterThanOrEqual(1);
    expect(records[0].vmId).toBe(vm.id);

    const detail = await request(app)
      .get(`/api/vms/${vm.id}`)
      .set('Authorization', `Bearer ${adminToken}`);
    expect(detail.status).toBe(200);
    expect(detail.body.vm.id).toBe(vm.id);
    expect(detail.body.events.some((e) => e.type === 'VM_CREATED')).toBe(true);
  });

  test('creates every supported OS image and rejects unsupported images', async () => {
    const tenant = await registerTenant();
    for (const osImage of ['ubuntu-24.04', 'ubuntu-22.04', 'debian-12', 'windows-server-2022']) {
      // eslint-disable-next-line no-await-in-loop
      const res = await createVm(adminToken, {
        name: `vm-${osImage}`,
        tenantId: tenant.tenant.id,
        vcpu: 1,
        ramGB: 1,
        osImage,
      });
      expect(res.status).toBe(201);
      expect(res.body.vm.osImage).toBe(osImage);
    }
    const bad = await createVm(adminToken, {
      name: 'bad-os',
      tenantId: tenant.tenant.id,
      vcpu: 1,
      ramGB: 1,
      osImage: 'arch-linux',
    });
    expect(bad.status).toBe(422);
    expect(bad.body.error.code).toBe('VALIDATION_ERROR');
  });

  test('rejects allocation with a meaningful reason and logs ALLOCATION_REJECTED', async () => {
    const EventLog = require('../models/EventLog');
    const tenant = await registerTenant();

    // Fill 31 GB RAM on all four hosts (1 vCPU / 31 GB each). Best-Fit spreads
    // because each host has only 1 GB free RAM afterward.
    for (let i = 0; i < 4; i += 1) {
      // eslint-disable-next-line no-await-in-loop
      const fill = await createVm(adminToken, {
        name: `ram-fill-${i}`,
        tenantId: tenant.tenant.id,
        vcpu: 1,
        ramGB: 31,
        osImage: 'ubuntu-24.04',
      });
      expect(fill.status).toBe(201);
    }

    const res = await createVm(adminToken, {
      name: 'too-big',
      tenantId: tenant.tenant.id,
      vcpu: 1,
      ramGB: 12,
      osImage: 'ubuntu-24.04',
    });
    expect(res.status).toBe(409);
    expect(res.body.error.code).toBe('ALLOCATION_REJECTED');
    expect(res.body.error.message).toBe('No host has 12 GB free RAM.');

    const rejection = await EventLog.findOne({ type: 'ALLOCATION_REJECTED' });
    expect(rejection).toBeTruthy();
    expect(rejection.message).toBe('No host has 12 GB free RAM.');
    expect(rejection.metadata.operation).toBe('create');
    expect(rejection.metadata.requested).toMatchObject({ vcpu: 1, ramGB: 12 });
    expect(String(rejection.tenant)).toBe(tenant.tenant.id);
  });

  test('CPU capacity limit rejection when all hosts are at 24 vCPU', async () => {
    const Host = require('../models/Host');
    await Host.updateMany({}, { $set: { usedVcpu: 24, usedRamGB: 0 } });
    const tenant = await registerTenant();
    const res = await createVm(adminToken, {
      name: 'no-cpu',
      tenantId: tenant.tenant.id,
      vcpu: 8,
      ramGB: 2,
      osImage: 'ubuntu-24.04',
    });
    expect(res.status).toBe(409);
    expect(res.body.error.message).toBe('No host has 8 vCPU free.');
  });

  test('RAM capacity limit rejection when hosts have RAM but not enough', async () => {
    const Host = require('../models/Host');
    await Host.updateMany({}, { $set: { usedVcpu: 0, usedRamGB: 30 } });
    const tenant = await registerTenant();
    const res = await createVm(adminToken, {
      name: 'no-ram',
      tenantId: tenant.tenant.id,
      vcpu: 2,
      ramGB: 4,
      osImage: 'ubuntu-24.04',
    });
    expect(res.status).toBe(409);
    expect(res.body.error.message).toBe('No host has 4 GB free RAM.');
  });

  test('no single host fits both resources', async () => {
    const Host = require('../models/Host');
    await Host.updateOne({ hostId: 'host-1' }, { $set: { usedVcpu: 4, usedRamGB: 30 } }); // 20 vCPU, 2 GB
    await Host.updateOne({ hostId: 'host-2' }, { $set: { usedVcpu: 22, usedRamGB: 4 } }); // 2 vCPU, 28 GB
    await Host.updateOne({ hostId: 'host-3' }, { $set: { usedVcpu: 24, usedRamGB: 32 } });
    await Host.updateOne({ hostId: 'host-4' }, { $set: { usedVcpu: 24, usedRamGB: 32 } });
    const tenant = await registerTenant();
    const res = await createVm(adminToken, {
      name: 'split',
      tenantId: tenant.tenant.id,
      vcpu: 8,
      ramGB: 8,
      osImage: 'ubuntu-24.04',
    });
    expect(res.status).toBe(409);
    expect(res.body.error.message).toBe('No single host has 8 vCPU and 8 GB RAM available.');
  });

  test('stop releases CPU and RAM but retains host; start reuses the host', async () => {
    const tenant = await registerTenant();
    const created = await createVm(adminToken, {
      name: 'lifecycle-vm',
      tenantId: tenant.tenant.id,
      vcpu: 24,
      ramGB: 32,
      osImage: 'ubuntu-24.04',
    });
    expect(created.status).toBe(201);
    const vmId = created.body.vm.id;
    const originalHostId = created.body.vm.host.id;
    expect(originalHostId).toBe('host-1');

    const stopped = await request(app)
      .patch(`/api/vms/${vmId}`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ action: 'stop' });
    expect(stopped.status).toBe(200);
    expect(stopped.body.vm.status).toBe('stopped');
    expect(stopped.body.vm.host.id).toBe(originalHostId);
    let host = await getHost(originalHostId);
    expect(host.usedVcpu).toBe(0);
    expect(host.usedRamGB).toBe(0);

    const started = await request(app)
      .patch(`/api/vms/${vmId}`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ action: 'start' });
    expect(started.status).toBe(200);
    expect(started.body.vm.status).toBe('running');
    expect(started.body.vm.host.id).toBe(originalHostId);
    host = await getHost(originalHostId);
    expect(host.usedVcpu).toBe(24);
    expect(host.usedRamGB).toBe(32);

    const EventLog = require('../models/EventLog');
    const types = (await EventLog.find({ vm: started.body.vm._id }).sort({ timestamp: 1 })).map((e) => e.type);
    expect(types).toEqual(expect.arrayContaining(['VM_CREATED', 'VM_STOPPED', 'VM_STARTED']));

    // Stopping a running VM again is valid; stopping an already-stopped VM is rejected.
    const stopAgain = await request(app)
      .patch(`/api/vms/${vmId}`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ action: 'stop' });
    expect(stopAgain.status).toBe(200);
    expect(stopAgain.body.vm.status).toBe('stopped');
    const stopThird = await request(app)
      .patch(`/api/vms/${vmId}`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ action: 'stop' });
    expect(stopThird.status).toBe(409);
    expect(stopThird.body.error.code).toBe('VM_ALREADY_STOPPED');
  });

  test('restart automatically relocates to another host when original host is full', async () => {
    const tenant = await registerTenant();
    const vmA = await createVm(adminToken, {
      name: 'relocate-me',
      tenantId: tenant.tenant.id,
      vcpu: 16,
      ramGB: 16,
      osImage: 'ubuntu-24.04',
    });
    expect(vmA.status).toBe(201);
    expect(vmA.body.vm.host.id).toBe('host-1');
    const idA = vmA.body.vm.id;

    // Stop A: releases host-1 resources.
    const stopA = await request(app)
      .patch(`/api/vms/${idA}`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ action: 'stop' });
    expect(stopA.status).toBe(200);

    // Occupy host-1 (Best-Fit fills host-1 first) with a 20 vCPU / 32 GB VM.
    const vmB = await createVm(adminToken, {
      name: 'host1-filler',
      tenantId: tenant.tenant.id,
      vcpu: 20,
      ramGB: 32,
      osImage: 'ubuntu-24.04',
    });
    expect(vmB.status).toBe(201);
    expect(vmB.body.vm.host.id).toBe('host-1');

    // Restart A: original host has only 4 vCPU free -> relocates to host-2.
    const startA = await request(app)
      .patch(`/api/vms/${idA}`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ action: 'start' });
    expect(startA.status).toBe(200);
    expect(startA.body.vm.status).toBe('running');
    expect(startA.body.vm.host.id).toBe('host-2');

    const host1 = await getHost('host-1');
    const host2 = await getHost('host-2');
    expect(host1.usedVcpu).toBe(20);
    expect(host1.usedRamGB).toBe(32);
    expect(host2.usedVcpu).toBe(16);
    expect(host2.usedRamGB).toBe(16);

    const EventLog = require('../models/EventLog');
    const startedEvent = await EventLog.findOne({ vm: startA.body.vm._id, type: 'VM_STARTED' });
    expect(startedEvent.metadata.relocated).toBe(true);
    expect(startedEvent.metadata.previousHostId).toBe('host-1');
    expect(startedEvent.metadata.hostId).toBe('host-2');
  });

  test('restart is rejected with meaningful reason when no host can accommodate it', async () => {
    const EventLog = require('../models/EventLog');
    const tenant = await registerTenant();
    const vm = await createVm(adminToken, {
      name: 'cannot-restart',
      tenantId: tenant.tenant.id,
      vcpu: 16,
      ramGB: 16,
      osImage: 'ubuntu-24.04',
    });
    expect(vm.status).toBe(201);
    const vmId = vm.body.vm.id;
    await request(app)
      .patch(`/api/vms/${vmId}`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ action: 'stop' })
      .expect(200);

    // Fill every host's RAM with 20 vCPU / 32 GB VMs.
    for (let i = 0; i < 4; i += 1) {
      // eslint-disable-next-line no-await-in-loop
      const filler = await createVm(adminToken, {
        name: `filler-${i}`,
        tenantId: tenant.tenant.id,
        vcpu: 20,
        ramGB: 32,
        osImage: 'ubuntu-24.04',
      });
      expect(filler.status).toBe(201);
    }

    const res = await request(app)
      .patch(`/api/vms/${vmId}`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ action: 'start' });
    expect(res.status).toBe(409);
    expect(res.body.error.code).toBe('ALLOCATION_REJECTED');
    expect(res.body.error.message).toMatch(/No host has 16/);

    const after = await request(app)
      .get(`/api/vms/${vmId}`)
      .set('Authorization', `Bearer ${adminToken}`);
    expect(after.body.vm.status).toBe('stopped');
    const rejection = await EventLog.findOne({ type: 'ALLOCATION_REJECTED', vm: vm.body.vm._id });
    expect(rejection).toBeTruthy();
    expect(rejection.metadata.operation).toBe('start');
  });

  test('termination permanently releases resources and forbids restart/stop', async () => {
    const EventLog = require('../models/EventLog');
    const tenant = await registerTenant();
    const vm = await createVm(adminToken, {
      name: 'terminate-me',
      tenantId: tenant.tenant.id,
      vcpu: 8,
      ramGB: 16,
      osImage: 'debian-12',
    });
    const vmId = vm.body.vm.id;
    const vmObjectId = vm.body.vm._id;

    const del = await request(app)
      .delete(`/api/vms/${vmId}`)
      .set('Authorization', `Bearer ${adminToken}`);
    expect(del.status).toBe(200);
    expect(del.body.vm.status).toBe('terminated');
    expect(del.body.vm.terminatedAt).toBeTruthy();

    const host = await getHost('host-1');
    expect(host.usedVcpu).toBe(0);
    expect(host.usedRamGB).toBe(0);

    for (const action of ['start', 'stop']) {
      // eslint-disable-next-line no-await-in-loop
      const res = await request(app)
        .patch(`/api/vms/${vmId}`)
        .set('Authorization', `Bearer ${adminToken}`)
        .send({ action });
      expect(res.status).toBe(409);
      expect(res.body.error.code).toBe('VM_TERMINATED');
    }
    const deleteAgain = await request(app)
      .delete(`/api/vms/${vmId}`)
      .set('Authorization', `Bearer ${adminToken}`);
    expect(deleteAgain.status).toBe(409);

    const terminatedEvent = await EventLog.findOne({ vm: vmObjectId, type: 'VM_TERMINATED' });
    expect(terminatedEvent).toBeTruthy();
    expect(terminatedEvent.metadata.previousStatus).toBe('running');
    expect(terminatedEvent.metadata.released).toBe(true);
  });

  test('terminating a stopped VM does not release resources twice', async () => {
    const tenant = await registerTenant();
    const vm = await createVm(adminToken, {
      name: 'stop-then-terminate',
      tenantId: tenant.tenant.id,
      vcpu: 4,
      ramGB: 8,
      osImage: 'ubuntu-24.04',
    });
    const vmId = vm.body.vm.id;
    await request(app)
      .patch(`/api/vms/${vmId}`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ action: 'stop' })
      .expect(200);
    // Occupy the same host with another VM to expose double-release corruption.
    const other = await createVm(adminToken, {
      name: 'other-vm',
      tenantId: tenant.tenant.id,
      vcpu: 4,
      ramGB: 8,
      osImage: 'ubuntu-24.04',
    });
    expect(other.status).toBe(201);
    await request(app)
      .delete(`/api/vms/${vmId}`)
      .set('Authorization', `Bearer ${adminToken}`)
      .expect(200);
    const host = await getHost('host-1');
    expect(host.usedVcpu).toBe(4);
    expect(host.usedRamGB).toBe(8);
  });

  test('live migration moves VM, releases source after destination reservation and audits event', async () => {
    const EventLog = require('../models/EventLog');
    const tenant = await registerTenant();
    const vm = await createVm(adminToken, {
      name: 'migrate-me',
      tenantId: tenant.tenant.id,
      vcpu: 8,
      ramGB: 8,
      osImage: 'ubuntu-24.04',
    });
    expect(vm.status).toBe(201);
    expect(vm.body.vm.host.id).toBe('host-1');
    const vmId = vm.body.vm.id;

    const res = await request(app)
      .post(`/api/vms/${vmId}/migrate`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ destinationHostId: 'host-2' });
    expect(res.status).toBe(200);
    expect(res.body.vm.host.id).toBe('host-2');

    const host1 = await getHost('host-1');
    const host2 = await getHost('host-2');
    expect(host1.usedVcpu).toBe(0);
    expect(host1.usedRamGB).toBe(0);
    expect(host2.usedVcpu).toBe(8);
    expect(host2.usedRamGB).toBe(8);

    const events = await EventLog.find({ vm: vm.body.vm._id, type: 'VM_MIGRATED' });
    expect(events).toHaveLength(1);
    expect(events[0].sourceHost.toString()).toBe(String(host1._id));
    expect(events[0].destinationHost.toString()).toBe(String(host2._id));
    expect(String(events[0].actor)).toBe(adminUser.id);
    expect(events[0].metadata.fromHostId).toBe('host-1');
    expect(events[0].metadata.toHostId).toBe('host-2');

    // Dashboard/resource statistics reflect migration immediately.
    const hosts = await request(app).get('/api/hosts').set('Authorization', `Bearer ${adminToken}`);
    const h1 = hosts.body.items.find((h) => h.id === 'host-1');
    const h2 = hosts.body.items.find((h) => h.id === 'host-2');
    expect(h1.usedVcpu).toBe(0);
    expect(h2.usedVcpu).toBe(8);
    expect(h2.runningVms).toBe(1);
  });

  test('migration failures do not corrupt accounting and log rejections', async () => {
    const EventLog = require('../models/EventLog');
    const tenant = await registerTenant();

    // Fill host-1 completely.
    const filler = await createVm(adminToken, {
      name: 'mig-filler',
      tenantId: tenant.tenant.id,
      vcpu: 24,
      ramGB: 32,
      osImage: 'ubuntu-24.04',
    });
    expect(filler.status).toBe(201);
    expect(filler.body.vm.host.id).toBe('host-1');

    const vm = await createVm(adminToken, {
      name: 'mig-source',
      tenantId: tenant.tenant.id,
      vcpu: 8,
      ramGB: 8,
      osImage: 'ubuntu-24.04',
    });
    expect(vm.status).toBe(201);
    expect(vm.body.vm.host.id).toBe('host-2');
    const vmId = vm.body.vm.id;

    // Destination is full -> rejected, VM stays on host-2 with intact accounting.
    const fullDest = await request(app)
      .post(`/api/vms/${vmId}/migrate`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ destinationHostId: 'host-1' });
    expect(fullDest.status).toBe(409);
    expect(fullDest.body.error.code).toBe('ALLOCATION_REJECTED');
    expect(fullDest.body.error.message).toMatch(/Destination host host-1/);

    let host1 = await getHost('host-1');
    let host2 = await getHost('host-2');
    expect(host1.usedVcpu).toBe(24);
    expect(host1.usedRamGB).toBe(32);
    expect(host2.usedVcpu).toBe(8);
    expect(host2.usedRamGB).toBe(8);
    let detail = await request(app).get(`/api/vms/${vmId}`).set('Authorization', `Bearer ${adminToken}`);
    expect(detail.body.vm.host.id).toBe('host-2');

    const rejected = await EventLog.findOne({
      vm: vm.body.vm._id,
      type: 'ALLOCATION_REJECTED',
      'metadata.operation': 'migrate',
    });
    expect(rejected).toBeTruthy();
    expect(String(rejected.destinationHost)).toBe(String(host1._id));

    // Same host rejected.
    const sameHost = await request(app)
      .post(`/api/vms/${vmId}/migrate`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ destinationHostId: 'host-2' });
    expect(sameHost.status).toBe(400);
    expect(sameHost.body.error.code).toBe('SAME_HOST');

    // Stop VM -> running-only rule rejects migration.
    await request(app)
      .patch(`/api/vms/${vmId}`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ action: 'stop' })
      .expect(200);
    const stoppedMigrate = await request(app)
      .post(`/api/vms/${vmId}/migrate`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ destinationHostId: 'host-3' });
    expect(stoppedMigrate.status).toBe(409);
    expect(stoppedMigrate.body.error.code).toBe('VM_NOT_RUNNING');

    expect(await EventLog.countDocuments({ type: 'VM_MIGRATED' })).toBe(0);
  });

  test('concurrent vCPU allocation is atomic and prevents over-allocation', async () => {
    const Host = require('../models/Host');
    const tenant = await registerTenant();
    // host-1 has exactly 4 vCPU and 4 GB free; all other hosts are full.
    await Host.updateOne({ hostId: 'host-1' }, { $set: { usedVcpu: 20, usedRamGB: 28 } });
    await Host.updateMany({ hostId: { $in: ['host-2', 'host-3', 'host-4'] } }, { $set: { usedVcpu: 24, usedRamGB: 32 } });

    const payload = {
      name: 'race-vm',
      tenantId: tenant.tenant.id,
      vcpu: 4,
      ramGB: 4,
      osImage: 'ubuntu-24.04',
    };
    const [first, second] = await Promise.all([
      createVm(adminToken, { ...payload, name: 'race-vm-1' }),
      createVm(adminToken, { ...payload, name: 'race-vm-2' }),
    ]);
    const statuses = [first.status, second.status].sort();
    expect(statuses).toEqual([201, 409]);

    const host1 = await getHost('host-1');
    expect(host1.usedVcpu).toBe(24);
    expect(host1.usedRamGB).toBe(32);
    const otherHosts = await Host.find({ hostId: { $in: ['host-2', 'host-3', 'host-4'] } });
    for (const host of otherHosts) {
      expect(host.usedVcpu).toBe(24);
      expect(host.usedRamGB).toBe(32);
    }
    expect(await mongoose.model('VirtualMachine').countDocuments({ name: /^race-vm/ })).toBe(1);
  });

  test('events endpoint exposes audit trail and filters by type', async () => {
    const tenant = await registerTenant();
    const vm = await createVm(adminToken, {
      name: 'event-vm',
      tenantId: tenant.tenant.id,
      vcpu: 2,
      ramGB: 2,
      osImage: 'ubuntu-24.04',
    });
    await request(app)
      .patch(`/api/vms/${vm.body.vm.id}`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ action: 'stop' })
      .expect(200);

    const all = await request(app)
      .get('/api/events?limit=100')
      .set('Authorization', `Bearer ${adminToken}`);
    expect(all.status).toBe(200);
    const types = all.body.items.map((e) => e.type);
    expect(types).toEqual(
      expect.arrayContaining(['AUTH_ADMIN_INITIALIZED', 'AUTH_REGISTER', 'AUTH_LOGIN', 'VM_CREATED', 'VM_STOPPED'])
    );
    expect(all.body.items[0]).toHaveProperty('metadata');

    const stopped = await request(app)
      .get('/api/events?type=VM_STOPPED')
      .set('Authorization', `Bearer ${adminToken}`);
    expect(stopped.status).toBe(200);
    expect(stopped.body.items.length).toBeGreaterThanOrEqual(1);
    expect(stopped.body.items.every((e) => e.type === 'VM_STOPPED')).toBe(true);
    expect(stopped.body.items[0].vm.id).toBe(vm.body.vm.id);

    const badType = await request(app)
      .get('/api/events?type=NOT_A_TYPE')
      .set('Authorization', `Bearer ${adminToken}`);
    expect(badType.status).toBe(422);
  });
});
