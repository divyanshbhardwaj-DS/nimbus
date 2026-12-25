const Tenant = require('../models/Tenant');
const VirtualMachine = require('../models/VirtualMachine');
const EventLog = require('../models/EventLog');
const BillingRecord = require('../models/BillingRecord');
const systemConfig = require('../config/systemConfig');
const { AppError } = require('../utils/errors');
const { round2, round6 } = require('../utils/money');
const { toCsv } = require('../utils/ids');
const { serializeTenant } = require('../utils/serializers');

const RUNNING_EVENT_TYPES = ['VM_CREATED', 'VM_STARTED', 'VM_STOPPED', 'VM_TERMINATED'];
const START_EVENTS = new Set(['VM_CREATED', 'VM_STARTED']);
const STOP_EVENTS = new Set(['VM_STOPPED', 'VM_TERMINATED']);

function monthKey(date) {
  const d = new Date(date);
  return `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, '0')}`;
}

function monthBounds(period) {
  const [yearStr, monthStr] = String(period).split('-');
  const year = Number(yearStr);
  const monthIndex = Number(monthStr) - 1;
  const start = new Date(Date.UTC(year, monthIndex, 1, 0, 0, 0, 0));
  const end = new Date(Date.UTC(year, monthIndex + 1, 1, 0, 0, 0, 0));
  return { start, end };
}

/**
 * Build running intervals for every VM strictly from persisted lifecycle
 * event timestamps. Billing starts on VM_CREATED (new VMs are Running) or
 * VM_STARTED, pauses on VM_STOPPED, and ends on VM_TERMINATED. Migration events
 * are intentionally ignored so migrating never resets billing time.
 *
 * @param {Array} events lifecycle events (any order)
 * @param {Array} vms VM docs/lean objects with _id and status
 * @param {Date} asOf current time used to close open Running intervals
 * @returns {Map<string, Array<{start: Date, end: Date}>>}
 */
function buildIntervalsByVm(events, vms, asOf = new Date()) {
  const statusByVm = new Map(vms.map((vm) => [String(vm._id), vm.status]));
  const sorted = [...events].sort((a, b) => {
    const diff = new Date(a.timestamp).getTime() - new Date(b.timestamp).getTime();
    if (diff !== 0) return diff;
    return String(a._id || '').localeCompare(String(b._id || ''));
  });

  const openStart = new Map();
  const lastEventAt = new Map();
  const intervals = new Map();
  const pushInterval = (vmKey, start, end) => {
    if (!(end instanceof Date)) end = new Date(end);
    if (!(start instanceof Date)) start = new Date(start);
    if (end.getTime() <= start.getTime()) return;
    if (!intervals.has(vmKey)) intervals.set(vmKey, []);
    intervals.get(vmKey).push({ start, end });
  };

  for (const event of sorted) {
    const vmKey = String(event.vm && event.vm._id ? event.vm._id : event.vm);
    if (!vmKey || vmKey === 'undefined' || vmKey === 'null') continue;
    const ts = new Date(event.timestamp);
    lastEventAt.set(vmKey, ts);

    if (START_EVENTS.has(event.type)) {
      if (!openStart.has(vmKey)) openStart.set(vmKey, ts);
    } else if (STOP_EVENTS.has(event.type)) {
      if (openStart.has(vmKey)) {
        pushInterval(vmKey, openStart.get(vmKey), ts);
        openStart.delete(vmKey);
      }
    }
  }

  for (const [vmKey, start] of openStart.entries()) {
    const status = statusByVm.get(vmKey);
    if (status === undefined || status === 'running') {
      if (asOf.getTime() > start.getTime()) pushInterval(vmKey, start, asOf);
    } else {
      // Inconsistent data fallback: never charge unclosed stopped/terminated time.
      const fallbackEnd = lastEventAt.get(vmKey) || start;
      pushInterval(vmKey, start, fallbackEnd);
    }
  }

  return intervals;
}

/**
 * Split an interval at UTC month boundaries for monthly billing history.
 */
function splitIntervalByMonth(interval) {
  const segments = [];
  let cursor = new Date(interval.start).getTime();
  const endMs = new Date(interval.end).getTime();
  if (endMs <= cursor) return segments;

  while (cursor < endMs) {
    const current = new Date(cursor);
    const year = current.getUTCFullYear();
    const monthIndex = current.getUTCMonth();
    const monthEndMs = Date.UTC(year, monthIndex + 1, 1, 0, 0, 0, 0);
    const segmentEndMs = Math.min(endMs, monthEndMs);
    if (segmentEndMs <= cursor) break;
    segments.push({
      period: `${year}-${String(monthIndex + 1).padStart(2, '0')}`,
      start: new Date(cursor),
      end: new Date(segmentEndMs),
    });
    cursor = segmentEndMs;
  }
  return segments;
}

/**
 * Pure charge calculation. CPU: rate * vCPU * running hours.
 * RAM: rate * GB * running hours. Components rounded to paise (2 dp).
 */
function calculateCharges({ runningMs, vcpu, ramGB, rates = systemConfig.billing }) {
  const safeMs = Math.max(0, Number(runningMs) || 0);
  const hours = safeMs / 3600000;
  const cpuRate = rates.cpuRatePerVcpuHour ?? systemConfig.billing.cpuRatePerVcpuHour;
  const ramRate = rates.ramRatePerGBHour ?? systemConfig.billing.ramRatePerGBHour;
  const cpuCharges = round2(hours * Number(vcpu) * cpuRate);
  const ramCharges = round2(hours * Number(ramGB) * ramRate);
  return {
    runningHours: round6(hours),
    cpuUsageHours: round6(hours * Number(vcpu)),
    ramUsageHours: round6(hours * Number(ramGB)),
    cpuCharges,
    ramCharges,
    totalAmount: round2(cpuCharges + ramCharges),
  };
}

function emptyTotals() {
  return {
    runningHours: 0,
    cpuUsageHours: 0,
    ramUsageHours: 0,
    cpuCharges: 0,
    ramCharges: 0,
    totalAmount: 0,
  };
}

function addTotals(target, source) {
  target.runningHours = round6(target.runningHours + (source.runningHours || 0));
  target.cpuUsageHours = round6(target.cpuUsageHours + (source.cpuUsageHours || 0));
  target.ramUsageHours = round6(target.ramUsageHours + (source.ramUsageHours || 0));
  target.cpuCharges = round2(target.cpuCharges + (source.cpuCharges || 0));
  target.ramCharges = round2(target.ramCharges + (source.ramCharges || 0));
  target.totalAmount = round2(target.totalAmount + (source.totalAmount || 0));
  return target;
}

/**
 * Compute a tenant's full bill from lifecycle events, persist idempotent
 * per-VM/per-month BillingRecord snapshots, and return detailed results.
 */
async function computeTenantBill(tenantId, { asOf = new Date(), persist = true } = {}) {
  const tenant = await Tenant.findById(tenantId);
  if (!tenant) throw new AppError('Tenant not found', 404, 'TENANT_NOT_FOUND');

  const rates = {
    cpuRatePerVcpuHour: systemConfig.billing.cpuRatePerVcpuHour,
    ramRatePerGBHour: systemConfig.billing.ramRatePerGBHour,
  };
  const currentPeriod = monthKey(asOf);

  const vms = await VirtualMachine.find({ tenant: tenant._id }).sort({ createdAt: 1 }).lean();
  const baseBill = {
    tenant: serializeTenant(tenant),
    generatedAt: asOf,
    currency: systemConfig.billing.currency,
    rates,
    period: currentPeriod,
    currentMonth: { period: currentPeriod, ...emptyTotals() },
    allTime: emptyTotals(),
    vms: [],
    history: [],
    records: [],
  };
  if (!vms.length) return baseBill;

  const vmIds = vms.map((vm) => vm._id);
  const events = await EventLog.find({
    vm: { $in: vmIds },
    type: { $in: RUNNING_EVENT_TYPES },
  })
    .sort({ timestamp: 1, _id: 1 })
    .lean();

  const intervalsByVm = buildIntervalsByVm(events, vms, asOf);

  // Accumulate per-VM per-period segments.
  const recordMap = new Map();
  const vmSummaries = new Map();

  for (const vm of vms) {
    const key = String(vm._id);
    const intervals = intervalsByVm.get(key) || [];
    vmSummaries.set(key, {
      vmId: vm.vmId,
      _id: key,
      name: vm.name,
      status: vm.status,
      vcpu: vm.vcpu,
      ramGB: vm.ramGB,
      runningPeriods: intervals.map((i) => ({ start: i.start, end: i.end })),
      ...emptyTotals(),
      currentMonthTotal: 0,
    });

    for (const interval of intervals) {
      const segments = splitIntervalByMonth(interval);
      for (const segment of segments) {
        const recordKey = `${key}|${segment.period}`;
        if (!recordMap.has(recordKey)) {
          recordMap.set(recordKey, {
            tenant: tenant._id,
            vm: vm._id,
            vmId: vm.vmId,
            vmName: vm.name,
            period: segment.period,
            currency: systemConfig.billing.currency,
            vcpu: vm.vcpu,
            ramGB: vm.ramGB,
            runningPeriods: [],
            runningMs: 0,
            rates,
          });
        }
        const record = recordMap.get(recordKey);
        record.runningPeriods.push({ start: segment.start, end: segment.end });
        record.runningMs += segment.end.getTime() - segment.start.getTime();
      }
    }
  }

  // Finalize charges per record and build response records/history.
  const records = [];
  const historyMap = new Map();
  const allTime = emptyTotals();

  for (const raw of recordMap.values()) {
    const charges = calculateCharges({
      runningMs: raw.runningMs,
      vcpu: raw.vcpu,
      ramGB: raw.ramGB,
      rates,
    });
    const record = {
      tenant: raw.tenant,
      vm: raw.vm,
      vmId: raw.vmId,
      vmName: raw.vmName,
      period: raw.period,
      currency: raw.currency,
      vcpu: raw.vcpu,
      ramGB: raw.ramGB,
      runningPeriods: raw.runningPeriods,
      ...charges,
      rates,
    };
    records.push(record);

    const vmSummary = vmSummaries.get(String(raw.vm));
    if (vmSummary) {
      addTotals(vmSummary, charges);
      if (raw.period === currentPeriod) {
        vmSummary.currentMonthTotal = round2(vmSummary.currentMonthTotal + charges.totalAmount);
      }
    }
    if (!historyMap.has(raw.period)) {
      historyMap.set(raw.period, { period: raw.period, ...emptyTotals() });
    }
    addTotals(historyMap.get(raw.period), charges);
    addTotals(allTime, charges);
  }

  records.sort((a, b) => {
    if (a.period !== b.period) return a.period < b.period ? 1 : -1;
    return a.vmName.localeCompare(b.vmName);
  });
  const history = [...historyMap.values()].sort((a, b) => (a.period < b.period ? 1 : -1));

  const bill = {
    ...baseBill,
    currentMonth: { period: currentPeriod, ...(historyMap.get(currentPeriod) || emptyTotals()) },
    allTime,
    vms: [...vmSummaries.values()],
    history,
    records: records.map((r) => ({
      vmId: r.vmId,
      vmName: r.vmName,
      period: r.period,
      currency: r.currency,
      vcpu: r.vcpu,
      ramGB: r.ramGB,
      runningPeriods: r.runningPeriods,
      runningHours: r.runningHours,
      cpuUsageHours: r.cpuUsageHours,
      ramUsageHours: r.ramUsageHours,
      cpuCharges: r.cpuCharges,
      ramCharges: r.ramCharges,
      totalAmount: r.totalAmount,
    })),
  };

  if (persist && records.length) {
    const operations = records.map((record) => ({
      updateOne: {
        filter: { tenant: record.tenant, vm: record.vm, period: record.period },
        update: {
          $set: {
            vmId: record.vmId,
            vmName: record.vmName,
            currency: record.currency,
            vcpu: record.vcpu,
            ramGB: record.ramGB,
            runningPeriods: record.runningPeriods,
            runningHours: record.runningHours,
            cpuUsageHours: record.cpuUsageHours,
            ramUsageHours: record.ramUsageHours,
            cpuCharges: record.cpuCharges,
            ramCharges: record.ramCharges,
            totalAmount: record.totalAmount,
            rates: record.rates,
          },
        },
        upsert: true,
      },
    }));
    await BillingRecord.bulkWrite(operations, { ordered: false });
  }

  return bill;
}

/**
 * Refresh persisted BillingRecord rows. Kept best-effort for lifecycle hooks.
 */
async function refreshTenantBillingRecords(tenantId, asOf = new Date()) {
  return computeTenantBill(tenantId, { asOf, persist: true });
}

function billToCsv(bill) {
  const statusByVmId = new Map(bill.vms.map((vm) => [vm.vmId, vm.status]));
  const header = [
    'Period',
    'VM ID',
    'VM Name',
    'Status',
    'vCPU',
    'RAM (GB)',
    'Running Hours',
    'CPU Usage Hours',
    'RAM Usage Hours',
    'CPU Charges (INR)',
    'RAM Charges (INR)',
    'Total (INR)',
  ];
  const rows = [header];

  for (const record of bill.records) {
    rows.push([
      record.period,
      record.vmId,
      record.vmName,
      statusByVmId.get(record.vmId) || '',
      record.vcpu,
      record.ramGB,
      record.runningHours,
      record.cpuUsageHours,
      record.ramUsageHours,
      record.cpuCharges,
      record.ramCharges,
      record.totalAmount,
    ]);
  }

  for (const period of bill.history) {
    rows.push([
      period.period,
      `TOTAL-${period.period}`,
      `Monthly total (${period.period})`,
      '',
      '',
      '',
      period.runningHours,
      period.cpuUsageHours,
      period.ramUsageHours,
      period.cpuCharges,
      period.ramCharges,
      period.totalAmount,
    ]);
  }
  rows.push([]);
  rows.push([
    'ALL TIME TOTAL',
    '',
    bill.tenant.name,
    '',
    '',
    '',
    bill.allTime.runningHours,
    bill.allTime.cpuUsageHours,
    bill.allTime.ramUsageHours,
    bill.allTime.cpuCharges,
    bill.allTime.ramCharges,
    bill.allTime.totalAmount,
  ]);

  return `${toCsv(rows)}\r\n`;
}

module.exports = {
  RUNNING_EVENT_TYPES,
  monthKey,
  monthBounds,
  buildIntervalsByVm,
  splitIntervalByMonth,
  calculateCharges,
  emptyTotals,
  addTotals,
  computeTenantBill,
  refreshTenantBillingRecords,
  billToCsv,
};
