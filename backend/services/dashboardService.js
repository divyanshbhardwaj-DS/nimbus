const Tenant = require('../models/Tenant');
const VirtualMachine = require('../models/VirtualMachine');
const { listHostsWithCounts, getAvailability } = require('./hostService');
const { getActivePolicy } = require('./settingsService');
const { listEvents } = require('./eventService');
const { computeTenantBill } = require('./billingService');
const systemConfig = require('../config/systemConfig');
const { round2 } = require('../utils/money');

async function getOverview(user) {
  const policy = await getActivePolicy();

  if (user.role === 'admin') {
    const [hosts, vmStatusRows, tenants, recentEvents] = await Promise.all([
      listHostsWithCounts(),
      VirtualMachine.aggregate([{ $group: { _id: '$status', count: { $sum: 1 } } }]),
      Tenant.find().lean(),
      listEvents({ filter: {}, page: 1, limit: 8 }),
    ]);

    const vmCounts = { total: 0, running: 0, stopped: 0, terminated: 0 };
    for (const row of vmStatusRows) {
      vmCounts[row._id] = row.count;
      vmCounts.total += row.count;
    }

    const totalVcpuCapacity = hosts.reduce((s, h) => s + h.vcpuCapacity, 0);
    const usedVcpu = hosts.reduce((s, h) => s + h.usedVcpu, 0);
    const totalRamGB = hosts.reduce((s, h) => s + h.ramCapacityGB, 0);
    const usedRamGB = hosts.reduce((s, h) => s + h.usedRamGB, 0);

    const bills = await Promise.all(tenants.map((t) => computeTenantBill(t._id, { persist: true })));
    const revenueTotals = bills.reduce(
      (acc, bill) => {
        acc.cpuCharges = round2(acc.cpuCharges + bill.currentMonth.cpuCharges);
        acc.ramCharges = round2(acc.ramCharges + bill.currentMonth.ramCharges);
        acc.totalAmount = round2(acc.totalAmount + bill.currentMonth.totalAmount);
        return acc;
      },
      { cpuCharges: 0, ramCharges: 0, totalAmount: 0 }
    );

    return {
      role: 'admin',
      policy,
      hostsSummary: {
        total: hosts.length,
        online: hosts.filter((h) => h.status === 'online').length,
        poweredOff: hosts.filter((h) => h.status === 'powered_off').length,
        totalVcpuCapacity,
        usedVcpu,
        availableVcpu: totalVcpuCapacity - usedVcpu,
        totalRamGB,
        usedRamGB: round2(usedRamGB),
        availableRamGB: round2(totalRamGB - usedRamGB),
        cpuUtilizationPercent: totalVcpuCapacity ? round2((usedVcpu / totalVcpuCapacity) * 100) : 0,
        ramUtilizationPercent: totalRamGB ? round2((usedRamGB / totalRamGB) * 100) : 0,
      },
      hosts,
      vms: vmCounts,
      revenue: {
        currency: systemConfig.billing.currency,
        period: bills[0] ? bills[0].period : new Date().toISOString().slice(0, 7),
        monthlyEstimated: revenueTotals.totalAmount,
        cpuCharges: revenueTotals.cpuCharges,
        ramCharges: revenueTotals.ramCharges,
        tenantCount: tenants.length,
      },
      recentEvents: recentEvents.items,
    };
  }

  // Tenant overview: only their own VMs, bill, events and aggregate availability.
  const tenantId = user.tenant._id;
  const [vms, availability, bill, recentEvents] = await Promise.all([
    VirtualMachine.find({ tenant: tenantId }).lean(),
    getAvailability(),
    computeTenantBill(tenantId, { persist: true }),
    listEvents({ filter: { tenant: tenantId }, page: 1, limit: 8 }),
  ]);

  const vmCounts = { total: vms.length, running: 0, stopped: 0, terminated: 0 };
  let usedVcpu = 0;
  let usedRamGB = 0;
  for (const vm of vms) {
    vmCounts[vm.status] = (vmCounts[vm.status] || 0) + 1;
    if (vm.status === 'running') {
      usedVcpu += vm.vcpu;
      usedRamGB += vm.ramGB;
    }
  }

  return {
    role: 'tenant',
    policy,
    tenant: { id: String(tenantId), name: user.tenant.name, email: user.tenant.email },
    availability,
    vms: vmCounts,
    resources: { usedVcpu, usedRamGB: round2(usedRamGB) },
    revenue: {
      currency: bill.currency,
      period: bill.period,
      monthlyEstimated: bill.currentMonth.totalAmount,
      cpuCharges: bill.currentMonth.cpuCharges,
      ramCharges: bill.currentMonth.ramCharges,
      tenantCount: 1,
    },
    recentEvents: recentEvents.items,
  };
}

module.exports = { getOverview };
