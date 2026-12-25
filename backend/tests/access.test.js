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

function auth(token) {
  return { Authorization: `Bearer ${token}` };
}

async function createTenantViaAdmin(payload) {
  return request(app).post('/api/tenants').set(auth(adminToken)).send(payload);
}

describe('Authentication, RBAC, tenant isolation and settings', () => {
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

  test('register, login, /me and password security', async () => {
    const User = require('../models/User');
    const EventLog = require('../models/EventLog');
    const tenant = await registerTenant({
      name: 'Asha Rao',
      email: 'asha@test.local',
      tenantName: 'Asha Labs',
      password: 'StrongPass123!',
    });
    expect(tenant.token).toBeTruthy();
    expect(tenant.user.role).toBe('tenant');
    expect(tenant.user.email).toBe('asha@test.local');
    expect(tenant.user.tenant.name).toBe('Asha Labs');
    expect(tenant.tenant.id).toBe(tenant.user.tenant.id);
    expect(tenant.user.passwordHash).toBeUndefined();

    const stored = await User.findOne({ email: 'asha@test.local' }).select('+passwordHash');
    expect(stored.passwordHash).toBeDefined();
    expect(stored.passwordHash).not.toContain('StrongPass123!');
    expect(stored.passwordHash.startsWith('$2')).toBe(true);

    const me = await request(app).get('/api/auth/me').set(auth(tenant.token));
    expect(me.status).toBe(200);
    expect(me.body.user.email).toBe('asha@test.local');

    const login = await request(app)
      .post('/api/auth/login')
      .send({ email: 'asha@test.local', password: 'StrongPass123!' });
    expect(login.status).toBe(200);
    expect(login.body.token).toBeTruthy();
    expect(login.body.user.role).toBe('tenant');

    const wrong = await request(app)
      .post('/api/auth/login')
      .send({ email: 'asha@test.local', password: 'WrongPassword!' });
    expect(wrong.status).toBe(401);
    expect(wrong.body.error.code).toBe('INVALID_CREDENTIALS');
    expect(await EventLog.countDocuments({ type: 'AUTH_LOGIN_FAILED' })).toBe(1);
    expect(await EventLog.countDocuments({ type: 'AUTH_REGISTER' })).toBe(1);
    expect(await EventLog.countDocuments({ type: 'AUTH_LOGIN' })).toBeGreaterThanOrEqual(2);

    const duplicate = await request(app).post('/api/auth/register').send({
      name: 'Copycat',
      email: 'asha@test.local',
      password: 'StrongPass123!',
      tenantName: 'Copy Labs',
    });
    expect(duplicate.status).toBe(409);

    // Attempting to self-register as admin is ignored; role stays tenant.
    const sneaky = await registerTenant({ email: 'sneaky@test.local', role: 'admin' });
    expect(sneaky.user.role).toBe('tenant');

    const noToken = await request(app).get('/api/auth/me');
    expect(noToken.status).toBe(401);
    const badToken = await request(app).get('/api/auth/me').set(auth('not-a-jwt'));
    expect(badToken.status).toBe(401);
  });

  test('profile update and password change flow', async () => {
    const tenant = await registerTenant({ email: 'profile@test.local', password: 'OldPass123!' });
    const profile = await request(app)
      .patch('/api/auth/me')
      .set(auth(tenant.token))
      .send({ name: 'Updated Name' });
    expect(profile.status).toBe(200);
    expect(profile.body.user.name).toBe('Updated Name');

    const wrongCurrent = await request(app)
      .patch('/api/auth/password')
      .set(auth(tenant.token))
      .send({ currentPassword: 'Nope12345', newPassword: 'NewPass123!' });
    expect(wrongCurrent.status).toBe(400);
    expect(wrongCurrent.body.error.code).toBe('INVALID_CURRENT_PASSWORD');

    const changed = await request(app)
      .patch('/api/auth/password')
      .set(auth(tenant.token))
      .send({ currentPassword: 'OldPass123!', newPassword: 'NewPass123!' });
    expect(changed.status).toBe(200);

    const oldLogin = await request(app)
      .post('/api/auth/login')
      .send({ email: 'profile@test.local', password: 'OldPass123!' });
    expect(oldLogin.status).toBe(401);
    const newLogin = await request(app)
      .post('/api/auth/login')
      .send({ email: 'profile@test.local', password: 'NewPass123!' });
    expect(newLogin.status).toBe(200);
  });

  test('admin initializes exactly once and no default credentials exist', async () => {
    const User = require('../models/User');
    const { initializeAdminFromEnv } = require('../services/authService');
    const admins = await User.find({ role: 'admin' });
    expect(admins).toHaveLength(1);
    expect(admins[0].email).toBe('admin@test.local');
    const again = await initializeAdminFromEnv({ required: true });
    expect(again.created).toBe(false);
    expect(await User.countDocuments({ role: 'admin' })).toBe(1);
  });

  test('admin-only tenant creation provisions login; tenants cannot create tenants', async () => {
    const created = await createTenantViaAdmin({
      name: 'Acme Cloud',
      email: 'acme@test.local',
      password: 'AcmePass123!',
      userName: 'Acme Admin',
    });
    expect(created.status).toBe(201);
    expect(created.body.tenant.name).toBe('Acme Cloud');
    expect(created.body.user.role).toBe('tenant');
    expect(created.body.user.tenant.id).toBe(created.body.tenant.id);

    const login = await request(app)
      .post('/api/auth/login')
      .send({ email: 'acme@test.local', password: 'AcmePass123!' });
    expect(login.status).toBe(200);
    const acmeToken = login.body.token;

    const duplicate = await createTenantViaAdmin({ name: 'Acme 2', email: 'acme@test.local' });
    expect(duplicate.status).toBe(409);

    const forbidden = await request(app)
      .post('/api/tenants')
      .set(auth(acmeToken))
      .send({ name: 'Rogue', email: 'rogue@test.local' });
    expect(forbidden.status).toBe(403);

    const list = await request(app).get('/api/tenants').set(auth(adminToken));
    expect(list.status).toBe(200);
    const acme = list.body.items.find((t) => t.email === 'acme@test.local');
    expect(acme.consumption.vms.total).toBe(0);
    expect(acme.consumption.currentMonthCharges).toBe(0);

    const tenantList = await request(app).get('/api/tenants').set(auth(acmeToken));
    expect(tenantList.status).toBe(403);

    // Tenant may read only its own tenant detail.
    const ownDetail = await request(app)
      .get(`/api/tenants/${created.body.tenant.id}`)
      .set(auth(acmeToken));
    expect(ownDetail.status).toBe(200);
    const otherDetail = await request(app)
      .get(`/api/tenants/${created.body.tenant.id}`)
      .set(auth((await registerTenant()).token));
    expect(otherDetail.status).toBe(403);
  });

  test('tenant isolation across VMs, events, bills, hosts, settings and migration', async () => {
    const tenantA = await registerTenant({ name: 'A User', tenantName: 'Alpha' });
    const tenantB = await registerTenant({ name: 'B User', tenantName: 'Beta' });

    // Admin creates one VM per tenant.
    const vmB = await createVm(adminToken, {
      name: 'beta-vm',
      tenantId: tenantB.tenant.id,
      vcpu: 2,
      ramGB: 2,
      osImage: 'ubuntu-24.04',
    });
    expect(vmB.status).toBe(201);
    const vmBId = vmB.body.vm.id;

    // Tenant A creates own VM without passing tenantId.
    const own = await createVm(tenantA.token, {
      name: 'alpha-vm',
      vcpu: 2,
      ramGB: 2,
      osImage: 'ubuntu-24.04',
    });
    expect(own.status).toBe(201);
    expect(own.body.vm.tenant.id).toBe(tenantA.tenant.id);
    const ownVmId = own.body.vm.id;

    // Tenant A cannot create for B by spoofing tenantId.
    const spoof = await createVm(tenantA.token, {
      name: 'spoof-vm',
      tenantId: tenantB.tenant.id,
      vcpu: 1,
      ramGB: 1,
      osImage: 'ubuntu-24.04',
    });
    expect(spoof.status).toBe(403);

    // Listing is automatically scoped for tenant A.
    const listA = await request(app).get('/api/vms').set(auth(tenantA.token));
    expect(listA.status).toBe(200);
    expect(listA.body.items).toHaveLength(1);
    expect(listA.body.items[0].name).toBe('alpha-vm');
    expect(listA.body.items.every((vm) => vm.tenant.id === tenantA.tenant.id)).toBe(true);

    // Tenant A guessing tenant query cannot widen scope.
    const listASpoof = await request(app)
      .get(`/api/vms?tenant=${tenantB.tenant.id}`)
      .set(auth(tenantA.token));
    expect(listASpoof.status).toBe(200);
    expect(listASpoof.body.items.every((vm) => vm.tenant.id === tenantA.tenant.id)).toBe(true);

    // Admin sees both.
    const listAdmin = await request(app).get('/api/vms').set(auth(adminToken));
    expect(listAdmin.body.items.length).toBe(2);

    // Cross-tenant read/actions are forbidden.
    const readB = await request(app).get(`/api/vms/${vmBId}`).set(auth(tenantA.token));
    expect(readB.status).toBe(403);
    for (const [method, url, body] of [
      ['patch', `/api/vms/${vmBId}`, { action: 'stop' }],
      ['patch', `/api/vms/${vmBId}`, { action: 'start' }],
      ['delete', `/api/vms/${vmBId}`, undefined],
      ['post', `/api/vms/${vmBId}/migrate`, { destinationHostId: 'host-2' }],
    ]) {
      // eslint-disable-next-line no-await-in-loop
      const res = await request(app)[method](url).set(auth(tenantA.token)).send(body);
      expect([403]).toContain(res.status);
    }
    // Admin-only routes are blocked for tenant tokens.
    for (const [method, url, body] of [
      ['get', '/api/hosts', undefined],
      ['get', '/api/hosts/host-1', undefined],
      ['get', '/api/hosts/heatmap', undefined],
      ['post', '/api/hosts/consolidate', {}],
      ['patch', '/api/hosts/host-1/status', { status: 'powered_off' }],
      ['get', '/api/tenants', undefined],
      ['post', '/api/tenants', { name: 'X', email: 'x@test.local' }],
      ['patch', '/api/settings/policy', { policy: 'first-fit' }],
    ]) {
      // eslint-disable-next-line no-await-in-loop
      const res = await request(app)[method](url).set(auth(tenantA.token)).send(body);
      expect(res.status).toBe(403);
    }

    // Tenant A can start/stop own VM.
    const stopOwn = await request(app)
      .patch(`/api/vms/${ownVmId}`)
      .set(auth(tenantA.token))
      .send({ action: 'stop' });
    expect(stopOwn.status).toBe(200);
    const startOwn = await request(app)
      .patch(`/api/vms/${ownVmId}`)
      .set(auth(tenantA.token))
      .send({ action: 'start' });
    expect(startOwn.status).toBe(200);

    // Events for tenant A never expose tenant B's VM/tenant events.
    const eventsA = await request(app).get('/api/events?limit=100').set(auth(tenantA.token));
    expect(eventsA.status).toBe(200);
    expect(eventsA.body.items.length).toBeGreaterThan(0);
    for (const event of eventsA.body.items) {
      if (event.tenant) expect(event.tenant.id).toBe(tenantA.tenant.id);
      if (event.vm) expect(event.vm.id).not.toBe(vmBId);
    }

    // Bill access and VM filter query parameters.
    const filtered = await request(app)
      .get(`/api/vms?tenant=${tenantA.tenant.id}&status=running&search=alpha`)
      .set(auth(adminToken));
    expect(filtered.status).toBe(200);
    expect(filtered.body.items).toHaveLength(1);
    expect(filtered.body.items[0].name).toBe('alpha-vm');

    const hostFiltered = await request(app)
      .get('/api/vms?host=host-2')
      .set(auth(adminToken));
    expect(hostFiltered.status).toBe(200);
    expect(hostFiltered.body.items.every((vm) => vm.host && vm.host.id === 'host-2')).toBe(true);

    const badStatusFilter = await request(app)
      .get('/api/vms?status=exploded')
      .set(auth(adminToken));
    expect(badStatusFilter.status).toBe(422);
  });

  test('allocation policy switching is admin-only, persisted and audited', async () => {
    const EventLog = require('../models/EventLog');
    const initial = await request(app).get('/api/settings').set(auth(adminToken));
    expect(initial.status).toBe(200);
    expect(initial.body.allocationPolicy).toBe('best-fit');
    expect(initial.body.system).toMatchObject({
      physicalHosts: 4,
      physicalCpuCoresPerHost: 16,
      physicalRamGBPerHost: 32,
      cpuOvercommitRatio: 1.5,
      virtualCpuCapacityPerHost: 24,
      ramOvercommitAllowed: false,
      defaultAllocationPolicy: 'best-fit',
      alternativeAllocationPolicy: 'first-fit',
    });
    expect(initial.body.system.billing.cpuRatePerVcpuHour).toBe(3);
    expect(initial.body.system.billing.ramRatePerGBHour).toBe(0.5);
    expect(initial.body.availablePolicies.map((p) => p.id)).toEqual(['best-fit', 'first-fit']);

    const tenant = await registerTenant();
    const denied = await request(app)
      .patch('/api/settings/policy')
      .set(auth(tenant.token))
      .send({ policy: 'first-fit' });
    expect(denied.status).toBe(403);

    const changed = await request(app)
      .patch('/api/settings/policy')
      .set(auth(adminToken))
      .send({ policy: 'first-fit' });
    expect(changed.status).toBe(200);
    expect(changed.body.allocationPolicy).toBe('first-fit');

    const fresh = await request(app).get('/api/settings').set(auth(tenant.token));
    expect(fresh.body.allocationPolicy).toBe('first-fit');

    const event = await EventLog.findOne({ type: 'SETTINGS_POLICY_CHANGED' });
    expect(event).toBeTruthy();
    expect(event.metadata).toEqual({ from: 'best-fit', to: 'first-fit' });

    const invalid = await request(app)
      .patch('/api/settings/policy')
      .set(auth(adminToken))
      .send({ policy: 'worst-fit' });
    expect(invalid.status).toBe(422);
  });

  test('policy changes affect placement: First-Fit picks host order, Best-Fit packs', async () => {
    const tenant = await registerTenant();
    // Fill host-1 partially, and host-2 more fully.
    await createVm(adminToken, {
      name: 'h1-preb',
      tenantId: tenant.tenant.id,
      vcpu: 4,
      ramGB: 4,
      osImage: 'ubuntu-24.04',
    });
    // Under best-fit, second VM goes to host-1 as well (least remaining).
    await createVm(adminToken, {
      name: 'h1-pre2',
      tenantId: tenant.tenant.id,
      vcpu: 16,
      ramGB: 24,
      osImage: 'ubuntu-24.04',
    });
    const Host = require('../models/Host');
    let h1 = await Host.findOne({ hostId: 'host-1' });
    expect(h1.usedVcpu).toBe(20);
    expect(h1.usedRamGB).toBe(28);

    // Switch to First-Fit: new VM must choose host-1 if it fits, otherwise host-2.
    await request(app)
      .patch('/api/settings/policy')
      .set(auth(adminToken))
      .send({ policy: 'first-fit' });
    const fitsHost1 = await createVm(adminToken, {
      name: 'ff-h1',
      tenantId: tenant.tenant.id,
      vcpu: 4,
      ramGB: 4,
      osImage: 'ubuntu-24.04',
    });
    expect(fitsHost1.body.vm.host.id).toBe('host-1');

    const noFitHost1 = await createVm(adminToken, {
      name: 'ff-h2',
      tenantId: tenant.tenant.id,
      vcpu: 2,
      ramGB: 2,
      osImage: 'ubuntu-24.04',
    });
    expect(noFitHost1.body.vm.host.id).toBe('host-2');
  });

  test('dashboard overview returns real database statistics for admin and tenant', async () => {
    const tenant = await registerTenant({ tenantName: 'Overview Tenant' });
    const vm1 = await createVm(adminToken, {
      name: 'dash-running',
      tenantId: tenant.tenant.id,
      vcpu: 4,
      ramGB: 8,
      osImage: 'ubuntu-24.04',
    });
    const vm2 = await createVm(adminToken, {
      name: 'dash-stopped',
      tenantId: tenant.tenant.id,
      vcpu: 2,
      ramGB: 4,
      osImage: 'ubuntu-24.04',
    });
    const vm3 = await createVm(adminToken, {
      name: 'dash-terminated',
      tenantId: tenant.tenant.id,
      vcpu: 1,
      ramGB: 1,
      osImage: 'ubuntu-24.04',
    });
    await request(app)
      .patch(`/api/vms/${vm2.body.vm.id}`)
      .set(auth(adminToken))
      .send({ action: 'stop' })
      .expect(200);
    await request(app)
      .delete(`/api/vms/${vm3.body.vm.id}`)
      .set(auth(adminToken))
      .expect(200);

    // Anchor the running VM's persisted lifecycle 1 hour back so real accrued revenue is non-zero.
    const EventLog = require('../models/EventLog');
    await EventLog.updateOne(
      { vm: vm1.body.vm._id, type: 'VM_CREATED' },
      { $set: { timestamp: new Date(Date.now() - 60 * 60 * 1000) } }
    );

    const adminOverview = await request(app).get('/api/dashboard/overview').set(auth(adminToken));
    expect(adminOverview.status).toBe(200);
    expect(adminOverview.body.role).toBe('admin');
    expect(adminOverview.body.hosts).toHaveLength(4);
    expect(adminOverview.body.vms).toEqual({ total: 3, running: 1, stopped: 1, terminated: 1 });
    expect(adminOverview.body.hostsSummary.total).toBe(4);
    expect(adminOverview.body.hostsSummary.usedVcpu).toBe(4);
    expect(adminOverview.body.hostsSummary.usedRamGB).toBe(8);
    expect(adminOverview.body.revenue.currency).toBe('INR');
    expect(adminOverview.body.revenue.monthlyEstimated).toBeGreaterThan(0);
    expect(adminOverview.body.recentEvents.length).toBeGreaterThan(0);
    expect(vm1.status).toBe(201);

    const tenantOverview = await request(app)
      .get('/api/dashboard/overview')
      .set(auth(tenant.token));
    expect(tenantOverview.status).toBe(200);
    expect(tenantOverview.body.role).toBe('tenant');
    expect(tenantOverview.body.vms).toEqual({ total: 3, running: 1, stopped: 1, terminated: 1 });
    expect(tenantOverview.body.hosts).toBeUndefined();
    expect(tenantOverview.body.recentEvents.every((e) => !e.tenant || e.tenant.id === tenant.tenant.id)).toBe(true);
  });

  test('host detail returns assigned VMs and persisted utilization history', async () => {
    const tenant = await registerTenant();
    await createVm(adminToken, {
      name: 'host-detail-vm',
      tenantId: tenant.tenant.id,
      vcpu: 6,
      ramGB: 8,
      osImage: 'ubuntu-24.04',
    });
    await createVm(adminToken, {
      name: 'host-detail-vm2',
      tenantId: tenant.tenant.id,
      vcpu: 2,
      ramGB: 4,
      osImage: 'ubuntu-24.04',
    });
    const res = await request(app).get('/api/hosts/host-1').set(auth(adminToken));
    expect(res.status).toBe(200);
    expect(res.body.host.id).toBe('host-1');
    expect(res.body.host.usedVcpu).toBe(8);
    expect(res.body.host.usedRamGB).toBe(12);
    expect(res.body.host.runningVms).toBe(2);
    expect(res.body.vms).toHaveLength(2);
    expect(res.body.utilizationHistory.length).toBeGreaterThanOrEqual(1);
    expect(res.body.utilizationHistory[res.body.utilizationHistory.length - 1].cpuUtilizationPercent).toBeCloseTo(
      33.33,
      1
    );

    const missing = await request(app).get('/api/hosts/does-not-exist').set(auth(adminToken));
    expect(missing.status).toBe(404);
  });

  test('unknown routes return structured 404 and validation errors are descriptive', async () => {
    const notFound = await request(app).get('/api/unknown');
    expect(notFound.status).toBe(404);
    expect(notFound.body.error.code).toBe('ROUTE_NOT_FOUND');

    const validation = await request(app)
      .post('/api/vms')
      .set(auth(adminToken))
      .send({ name: '', vcpu: 999, ramGB: -1, osImage: 'nope' });
    expect(validation.status).toBe(422);
    expect(validation.body.error.code).toBe('VALIDATION_ERROR');
    expect(Array.isArray(validation.body.error.details)).toBe(true);
  });
});
