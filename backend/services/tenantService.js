const bcrypt = require('bcryptjs');
const mongoose = require('mongoose');
const Tenant = require('../models/Tenant');
const User = require('../models/User');
const VirtualMachine = require('../models/VirtualMachine');
const { AppError } = require('../utils/errors');
const { serializeTenant, serializeVm, serializeUser } = require('../utils/serializers');
const { round2 } = require('../utils/money');
const { logEvent } = require('./eventService');
const { computeTenantBill } = require('./billingService');

const BCRYPT_ROUNDS = 10;

function normalizeEmail(email) {
  return String(email || '').trim().toLowerCase();
}

/**
 * Compute tenant consumption from their VMs. Running VMs consume capacity;
 * stopped VMs retain host assignment but release resources.
 */
async function computeConsumption(tenantId, vms) {
  const counts = { total: vms.length, running: 0, stopped: 0, terminated: 0 };
  let usedVcpu = 0;
  let usedRamGB = 0;
  for (const vm of vms) {
    counts[vm.status] = (counts[vm.status] || 0) + 1;
    if (vm.status === 'running') {
      usedVcpu += vm.vcpu;
      usedRamGB += vm.ramGB;
    }
  }
  return {
    vms: counts,
    usedVcpu,
    usedRamGB: round2(usedRamGB),
  };
}

async function listTenants() {
  const tenants = await Tenant.find().sort({ createdAt: -1 }).lean();
  const results = [];
  for (const tenant of tenants) {
    // eslint-disable-next-line no-await-in-loop
    const [vms, bill] = await Promise.all([
      VirtualMachine.find({ tenant: tenant._id }).lean(),
      computeTenantBill(tenant._id, { persist: true }),
    ]);
    results.push({
      ...serializeTenant(tenant),
      consumption: {
        ...(await computeConsumption(tenant._id, vms)),
        currentMonthCharges: bill.currentMonth.totalAmount,
        allTimeCharges: bill.allTime.totalAmount,
      },
    });
  }
  return results;
}

async function getTenantDetail(tenantId) {
  const tenant = await Tenant.findById(tenantId);
  if (!tenant) throw new AppError('Tenant not found', 404, 'TENANT_NOT_FOUND');

  const vms = await VirtualMachine.find({ tenant: tenant._id })
    .sort({ createdAt: -1 })
    .populate('tenant', 'name email')
    .populate('host', 'hostId name status');
  const bill = await computeTenantBill(tenant._id, { persist: true });
  const consumption = await computeConsumption(tenant._id, vms);

  return {
    tenant: serializeTenant(tenant),
    vms: vms.map(serializeVm),
    consumption: {
      ...consumption,
      currentMonthCharges: bill.currentMonth.totalAmount,
      allTimeCharges: bill.allTime.totalAmount,
    },
    billSummary: {
      period: bill.period,
      currency: bill.currency,
      rates: bill.rates,
      currentMonth: bill.currentMonth,
      allTime: bill.allTime,
    },
  };
}

/**
 * Admin-only tenant provisioning. Optionally creates the tenant's login user
 * when a password is supplied.
 */
async function createTenant({ name, email, password, userName }, actor) {
  if (!actor || actor.role !== 'admin') {
    throw new AppError('Administrator access required', 403, 'FORBIDDEN');
  }
  const normalizedEmail = normalizeEmail(email);
  const normalizedName = String(name || '').trim();

  const existingTenant = await Tenant.findOne({ email: normalizedEmail });
  if (existingTenant) throw new AppError('A tenant with this email already exists.', 409, 'EMAIL_IN_USE');

  let passwordHash = null;
  if (password) {
    if (String(password).length < 8) {
      throw new AppError('Password must be at least 8 characters long.', 422, 'VALIDATION_ERROR');
    }
    const existingUser = await User.findOne({ email: normalizedEmail });
    if (existingUser) {
      throw new AppError('A user with this email already exists.', 409, 'EMAIL_IN_USE');
    }
    passwordHash = await bcrypt.hash(password, BCRYPT_ROUNDS);
  }

  let tenant;
  let user = null;
  try {
    tenant = await Tenant.create({ name: normalizedName, email: normalizedEmail });
    if (passwordHash) {
      user = await User.create({
        name: String(userName || normalizedName).trim(),
        email: normalizedEmail,
        passwordHash,
        role: 'tenant',
        tenant: tenant._id,
      });
    }
    await logEvent({
      type: 'TENANT_CREATED',
      tenant: tenant._id,
      actor: actor._id,
      message: `Tenant ${tenant.name} created by administrator`,
      metadata: { email: tenant.email, loginCreated: Boolean(user) },
    });
    return {
      tenant: serializeTenant(tenant),
      user: user ? serializeUser(user) : null,
    };
  } catch (err) {
    if (user) await User.deleteOne({ _id: user._id }).catch(() => {});
    if (tenant) await Tenant.deleteOne({ _id: tenant._id }).catch(() => {});
    throw err;
  }
}

async function assertTenantExists(tenantId) {
  if (!mongoose.isValidObjectId(String(tenantId))) {
    throw new AppError('Tenant not found', 404, 'TENANT_NOT_FOUND');
  }
  const tenant = await Tenant.findById(tenantId);
  if (!tenant) throw new AppError('Tenant not found', 404, 'TENANT_NOT_FOUND');
  return tenant;
}

module.exports = {
  computeConsumption,
  listTenants,
  getTenantDetail,
  createTenant,
  assertTenantExists,
};
