const {
  buildIntervalsByVm,
  splitIntervalByMonth,
  calculateCharges,
  monthKey,
} = require('../services/billingService');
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

describe('Billing calculation (pure)', () => {
  const HOUR = 60 * 60 * 1000;

  test('billing intervals start on creation, pause on stop and never charge stopped gaps', () => {
    const base = Date.UTC(2026, 0, 10, 0, 0, 0);
    const vm = { _id: 'vm-a', status: 'terminated' };
    const events = [
      { vm: 'vm-a', type: 'VM_CREATED', timestamp: new Date(base) },
      { vm: 'vm-a', type: 'VM_STOPPED', timestamp: new Date(base + 2 * HOUR) },
      { vm: 'vm-a', type: 'VM_STARTED', timestamp: new Date(base + 5 * HOUR) },
      { vm: 'vm-a', type: 'VM_MIGRATED', timestamp: new Date(base + 6 * HOUR) },
      { vm: 'vm-a', type: 'VM_TERMINATED', timestamp: new Date(base + 9 * HOUR) },
    ];
    const intervals = buildIntervalsByVm(events, [vm], new Date(base + 20 * HOUR)).get('vm-a');
    expect(intervals).toEqual([
      { start: new Date(base), end: new Date(base + 2 * HOUR) },
      { start: new Date(base + 5 * HOUR), end: new Date(base + 9 * HOUR) },
    ]);
    const totalMs = intervals.reduce((sum, i) => sum + (i.end - i.start), 0);
    expect(totalMs).toBe(6 * HOUR); // 2h + 4h; migration must not reset and stopped gap is excluded
  });

  test('running intervals are open until asOf, duplicate events are idempotent', () => {
    const base = Date.UTC(2026, 0, 10, 0, 0, 0);
    const vm = { _id: 'vm-b', status: 'running' };
    const events = [
      { vm: 'vm-b', type: 'VM_CREATED', timestamp: new Date(base) },
      { vm: 'vm-b', type: 'VM_CREATED', timestamp: new Date(base + HOUR) },
      { vm: 'vm-b', type: 'VM_STARTED', timestamp: new Date(base + 2 * HOUR) },
    ];
    const intervals = buildIntervalsByVm(events, [vm], new Date(base + 3 * HOUR)).get('vm-b');
    expect(intervals).toEqual([{ start: new Date(base), end: new Date(base + 3 * HOUR) }]);
  });

  test('inconsistent stopped VM without closing event is never charged past last event', () => {
    const base = Date.UTC(2026, 0, 10, 0, 0, 0);
    const vm = { _id: 'vm-c', status: 'stopped' };
    const events = [{ vm: 'vm-c', type: 'VM_CREATED', timestamp: new Date(base) }];
    const intervals = buildIntervalsByVm(events, [vm], new Date(base + 10 * HOUR)).get('vm-c');
    expect(intervals).toBeUndefined();
  });

  test('splits running intervals across UTC month boundaries', () => {
    const start = new Date(Date.UTC(2026, 0, 31, 23, 0, 0));
    const end = new Date(Date.UTC(2026, 1, 1, 1, 0, 0));
    const segments = splitIntervalByMonth({ start, end });
    expect(segments).toEqual([
      { period: '2026-01', start, end: new Date(Date.UTC(2026, 1, 1, 0, 0, 0)) },
      { period: '2026-02', start: new Date(Date.UTC(2026, 1, 1, 0, 0, 0)), end },
    ]);
    expect(segments[0].end - segments[0].start).toBe(HOUR);
    expect(segments[1].end - segments[1].start).toBe(HOUR);
  });

  test('calculates CPU (₹3/vCPU-hour) and RAM (₹0.50/GB-hour) charges exactly', () => {
    const charges = calculateCharges({
      runningMs: 6 * HOUR,
      vcpu: 4,
      ramGB: 8,
      rates: { cpuRatePerVcpuHour: 3, ramRatePerGBHour: 0.5 },
    });
    expect(charges.runningHours).toBe(6);
    expect(charges.cpuUsageHours).toBe(24);
    expect(charges.ramUsageHours).toBe(48);
    expect(charges.cpuCharges).toBe(72); // 4 vCPU * 6h * ₹3
    expect(charges.ramCharges).toBe(24); // 8 GB * 6h * ₹0.50
    expect(charges.totalAmount).toBe(96);
  });

  test('rounds charges to paise without float artifacts', () => {
    const tenMinutes = 10 * 60 * 1000;
    const charges = calculateCharges({
      runningMs: tenMinutes,
      vcpu: 1,
      ramGB: 1,
      rates: { cpuRatePerVcpuHour: 3, ramRatePerGBHour: 0.5 },
    });
    expect(charges.cpuCharges).toBe(0.5);
    expect(charges.ramCharges).toBe(0.08);
    expect(charges.totalAmount).toBe(0.58);
    expect(calculateCharges({ runningMs: 0, vcpu: 4, ramGB: 8 }).totalAmount).toBe(0);
  });

  test('monthKey uses UTC', () => {
    expect(monthKey(new Date(Date.UTC(2026, 11, 31, 23, 59, 59)))).toBe('2026-12');
    expect(monthKey(new Date(Date.UTC(2027, 0, 1, 0, 0, 0)))).toBe('2027-01');
  });
});

describe('Billing integration: persisted lifecycle timestamps, records and CSV', () => {
  const HOUR = 60 * 60 * 1000;
  let app;
  let adminToken;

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

  async function setEventTimestamps(events, timestamps) {
    const EventLog = require('../models/EventLog');
    for (let i = 0; i < events.length; i += 1) {
      // eslint-disable-next-line no-await-in-loop
      await EventLog.updateOne({ _id: events[i]._id }, { $set: { timestamp: timestamps[i] } });
      events[i].timestamp = timestamps[i];
    }
  }

  async function getBill(tenantId, token = adminToken) {
    return request(app)
      .get(`/api/tenants/${tenantId}/bill`)
      .set('Authorization', `Bearer ${token}`);
  }

  test('bills only actual Running intervals, persists idempotent records and never duplicates', async () => {
    const EventLog = require('../models/EventLog');
    const BillingRecord = require('../models/BillingRecord');
    const tenant = await registerTenant();
    const tenantId = tenant.tenant.id;

    const vmRes = await createVm(adminToken, {
      name: 'billing-vm',
      tenantId,
      vcpu: 4,
      ramGB: 8,
      osImage: 'ubuntu-24.04',
    });
    expect(vmRes.status).toBe(201);
    const vm = vmRes.body.vm;

    // Create -> Running (t0), stop at t0+2h, restart at t0+4h.
    await request(app)
      .patch(`/api/vms/${vm.id}`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ action: 'stop' })
      .expect(200);
    await request(app)
      .patch(`/api/vms/${vm.id}`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ action: 'start' })
      .expect(200);

    const events = await EventLog.find({
      vm: vm._id,
      type: { $in: ['VM_CREATED', 'VM_STOPPED', 'VM_STARTED'] },
    }).sort({ timestamp: 1, _id: 1 });
    expect(events.map((e) => e.type)).toEqual(['VM_CREATED', 'VM_STOPPED', 'VM_STARTED']);

    // Simulate a persisted lifecycle that started 10 hours ago:
    // Running [t0, t0+2h] and [t0+4h, now] = 2h + 6h = 8h; 2h stopped gap excluded.
    const now = Date.now();
    await setEventTimestamps(events, [
      new Date(now - 10 * HOUR),
      new Date(now - 8 * HOUR),
      new Date(now - 6 * HOUR),
    ]);
    await BillingRecord.deleteMany({ tenant: tenantId });

    const res = await getBill(tenantId);
    expect(res.status).toBe(200);
    const bill = res.body;
    expect(bill.currency).toBe('INR');
    expect(bill.rates).toEqual({ cpuRatePerVcpuHour: 3, ramRatePerGBHour: 0.5 });
    expect(bill.allTime.runningHours).toBeCloseTo(8, 2);
    expect(bill.allTime.cpuCharges).toBeCloseTo(96, 1); // 4 vCPU * 8h * ₹3
    expect(bill.allTime.ramCharges).toBeCloseTo(32, 1); // 8 GB * 8h * ₹0.50
    expect(bill.allTime.totalAmount).toBeCloseTo(128, 1);
    expect(bill.vms).toHaveLength(1);
    expect(bill.vms[0].vmId).toBe(vm.id);
    expect(bill.vms[0].runningPeriods).toHaveLength(2);
    const periods = bill.vms[0].runningPeriods;
    expect(Date.parse(periods[0].end) - Date.parse(periods[0].start)).toBe(2 * HOUR);
    expect(Date.parse(periods[1].start) - Date.parse(periods[0].end)).toBe(2 * HOUR); // excluded gap
    expect(bill.history.length).toBeGreaterThanOrEqual(1);
    const historyTotal = bill.history.reduce((sum, h) => sum + h.totalAmount, 0);
    expect(historyTotal).toBeCloseTo(bill.allTime.totalAmount, 2);

    const stored = await BillingRecord.find({ tenant: tenantId });
    expect(stored.length).toBe(bill.records.length);
    const storedTotal = stored.reduce((sum, r) => sum + r.totalAmount, 0);
    expect(storedTotal).toBeCloseTo(bill.allTime.totalAmount, 2);
    expect(stored[0].runningPeriods.length).toBeGreaterThanOrEqual(1);
    expect(stored[0].rates.cpuRatePerVcpuHour).toBe(3);
    expect(stored[0].cpuUsageHours).toBeCloseTo(stored[0].runningHours * 4, 4);

    // Recalculate repeatedly: never creates duplicate billing records.
    await getBill(tenantId);
    await getBill(tenantId);
    const countAfter = await BillingRecord.countDocuments({ tenant: tenantId });
    expect(countAfter).toBe(stored.length);
    const uniqueKeys = new Set((await BillingRecord.find({ tenant: tenantId })).map((r) => `${r.vm}-${r.period}`));
    expect(uniqueKeys.size).toBe(stored.length);
  });

  test('pauses billing on stop and stops billing permanently on terminate', async () => {
    const EventLog = require('../models/EventLog');
    const tenant = await registerTenant();
    const tenantId = tenant.tenant.id;
    const created = await createVm(adminToken, {
      name: 'pause-vm',
      tenantId,
      vcpu: 2,
      ramGB: 4,
      osImage: 'ubuntu-24.04',
    });
    const vm = created.body.vm;

    // Simulate 5 hours of running, then stop now.
    let createdEvent = await EventLog.findOne({ vm: vm._id, type: 'VM_CREATED' });
    await setEventTimestamps([createdEvent], [new Date(Date.now() - 5 * HOUR)]);
    await request(app)
      .patch(`/api/vms/${vm.id}`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ action: 'stop' })
      .expect(200);

    const stoppedBill1 = (await getBill(tenantId)).body;
    expect(stoppedBill1.allTime.runningHours).toBeCloseTo(5, 2);
    await new Promise((resolve) => setTimeout(resolve, 80));
    const stoppedBill2 = (await getBill(tenantId)).body;
    expect(stoppedBill2.allTime.runningHours).toBe(stoppedBill1.allTime.runningHours);
    expect(stoppedBill2.allTime.totalAmount).toBe(stoppedBill1.allTime.totalAmount);
    // 2 vCPU * ₹3 + 4 GB * ₹0.5 = ₹8/hour -> 5h = ₹40
    expect(stoppedBill1.allTime.totalAmount).toBeCloseTo(40, 1);

    // Restart, run for 1 more hour, then terminate while Running.
    await request(app)
      .patch(`/api/vms/${vm.id}`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ action: 'start' })
      .expect(200);
    const startedEvent = await EventLog.findOne({ vm: vm._id, type: 'VM_STARTED' });
    const stoppedEvent = await EventLog.findOne({ vm: vm._id, type: 'VM_STOPPED' });
    await EventLog.updateOne({ _id: startedEvent._id }, { $set: { timestamp: new Date(Date.now() - 1 * HOUR) } });
    await EventLog.updateOne({ _id: stoppedEvent._id }, { $set: { timestamp: new Date(Date.now() - 2 * HOUR) } });

    await request(app)
      .delete(`/api/vms/${vm.id}`)
      .set('Authorization', `Bearer ${adminToken}`)
      .expect(200);

    // Running intervals: [now-5h, now-2h] = 3h and [now-1h, now] = 1h -> 4h total.
    const terminatedBill1 = (await getBill(tenantId)).body;
    expect(terminatedBill1.allTime.runningHours).toBeCloseTo(4, 2);
    expect(terminatedBill1.allTime.totalAmount).toBeCloseTo(32, 1);
    expect(terminatedBill1.vms[0].status).toBe('terminated');
    await new Promise((resolve) => setTimeout(resolve, 80));
    const terminatedBill2 = (await getBill(tenantId)).body;
    expect(terminatedBill2.allTime.runningHours).toBe(terminatedBill1.allTime.runningHours);
    expect(terminatedBill2.allTime.totalAmount).toBe(terminatedBill1.allTime.totalAmount);
  });

  test('migration does not reset billing time', async () => {
    const EventLog = require('../models/EventLog');
    const tenant = await registerTenant();
    const tenantId = tenant.tenant.id;
    const created = await createVm(adminToken, {
      name: 'migrate-billing',
      tenantId,
      vcpu: 2,
      ramGB: 2,
      osImage: 'ubuntu-24.04',
    });
    const vm = created.body.vm;
    const createdEvent = await EventLog.findOne({ vm: vm._id, type: 'VM_CREATED' });
    await EventLog.updateOne({ _id: createdEvent._id }, { $set: { timestamp: new Date(Date.now() - 3 * HOUR) } });

    const migrated = await request(app)
      .post(`/api/vms/${vm.id}/migrate`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ destinationHostId: 'host-2' });
    expect(migrated.status).toBe(200);

    const bill = (await getBill(tenantId)).body;
    expect(bill.allTime.runningHours).toBeCloseTo(3, 2);
    // 2 vCPU * ₹3 + 2 GB * ₹0.5 = ₹7/hour -> 3h = ₹21
    expect(bill.allTime.totalAmount).toBeCloseTo(21, 1);
    const vmEvents = await EventLog.find({ vm: vm._id }).sort({ timestamp: 1 });
    expect(vmEvents.some((e) => e.type === 'VM_MIGRATED')).toBe(true);
    expect(vmEvents.some((e) => e.type === 'VM_STOPPED')).toBe(false);
  });

  test('CSV billing report downloads with tenant-scoped data', async () => {
    const tenant = await registerTenant();
    const tenantId = tenant.tenant.id;
    await createVm(adminToken, {
      name: 'csv-vm',
      tenantId,
      vcpu: 2,
      ramGB: 4,
      osImage: 'ubuntu-24.04',
    });
    const res = await request(app)
      .get(`/api/tenants/${tenantId}/bill?format=csv`)
      .set('Authorization', `Bearer ${adminToken}`);
    expect(res.status).toBe(200);
    expect(res.headers['content-type']).toMatch(/text\/csv/);
    expect(res.headers['content-disposition']).toMatch(/attachment; filename="nimbuslab-bill-/);
    expect(res.text).toContain('Period,VM ID,VM Name');
    expect(res.text).toContain('csv-vm');
    expect(res.text).toContain('ALL TIME TOTAL');
    expect(res.text).toContain('CPU Charges (INR)');
  });

  test('tenant can only download their own bill', async () => {
    const tenantA = await registerTenant();
    const tenantB = await registerTenant();
    await createVm(adminToken, {
      name: 'a-vm',
      tenantId: tenantA.tenant.id,
      vcpu: 1,
      ramGB: 1,
      osImage: 'ubuntu-24.04',
    });
    const own = await getBill(tenantA.tenant.id, tenantA.token);
    expect(own.status).toBe(200);
    expect(own.body.tenant.id).toBe(tenantA.tenant.id);
    const ownCsv = await request(app)
      .get(`/api/tenants/${tenantA.tenant.id}/bill?format=csv`)
      .set('Authorization', `Bearer ${tenantA.token}`);
    expect(ownCsv.status).toBe(200);
    const other = await getBill(tenantB.tenant.id, tenantA.token);
    expect(other.status).toBe(403);
  });
});
