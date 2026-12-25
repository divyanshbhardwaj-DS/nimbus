const bcrypt = require('bcryptjs');
const User = require('../models/User');
const Tenant = require('../models/Tenant');
const env = require('../config/env');
const { AppError } = require('../utils/errors');
const { signToken } = require('../utils/token');
const { serializeUser, serializeTenant } = require('../utils/serializers');
const { logEvent } = require('./eventService');

const BCRYPT_ROUNDS = 10;

function normalizeEmail(email) {
  return String(email || '').trim().toLowerCase();
}

async function loadUserWithTenant(userId) {
  return User.findById(userId).populate('tenant', 'name email');
}

function authResponse(user) {
  return {
    token: signToken(user),
    user: serializeUser(user),
  };
}

/**
 * Public tenant signup: creates a new Tenant and its first tenant user.
 * Admin accounts can never be self-registered.
 */
async function register({ name, email, password, tenantName }) {
  const normalizedEmail = normalizeEmail(email);
  const normalizedName = String(name || '').trim();
  const normalizedTenantName = String(tenantName || '').trim();

  const [existingUser, existingTenant] = await Promise.all([
    User.findOne({ email: normalizedEmail }),
    Tenant.findOne({ email: normalizedEmail }),
  ]);
  if (existingUser || existingTenant) {
    throw new AppError('An account with this email already exists.', 409, 'EMAIL_IN_USE');
  }

  const passwordHash = await bcrypt.hash(password, BCRYPT_ROUNDS);

  let tenant;
  try {
    tenant = await Tenant.create({ name: normalizedTenantName, email: normalizedEmail });
    const user = await User.create({
      name: normalizedName,
      email: normalizedEmail,
      passwordHash,
      role: 'tenant',
      tenant: tenant._id,
    });
    await logEvent({
      type: 'AUTH_REGISTER',
      tenant: tenant._id,
      actor: user._id,
      message: `Tenant account registered for ${tenant.name}`,
      metadata: { email: normalizedEmail },
    });
    const populated = await loadUserWithTenant(user._id);
    return { ...authResponse(populated), tenant: serializeTenant(tenant) };
  } catch (err) {
    if (tenant) await Tenant.deleteOne({ _id: tenant._id }).catch(() => {});
    throw err;
  }
}

async function login({ email, password }) {
  const normalizedEmail = normalizeEmail(email);
  const user = await User.findOne({ email: normalizedEmail })
    .select('+passwordHash')
    .populate('tenant', 'name email');

  const fail = async () => {
    await logEvent({
      type: 'AUTH_LOGIN_FAILED',
      actor: user ? user._id : null,
      tenant: user && user.role === 'tenant' && user.tenant ? user.tenant._id : null,
      message: `Failed login attempt for ${normalizedEmail || 'unknown email'}`,
      metadata: { email: normalizedEmail },
    }).catch(() => {});
    throw new AppError('Invalid email or password.', 401, 'INVALID_CREDENTIALS');
  };

  if (!user || !user.passwordHash) return fail();
  const matches = await bcrypt.compare(String(password || ''), user.passwordHash);
  if (!matches) return fail();

  if (user.role === 'tenant' && !user.tenant) {
    throw new AppError('Tenant account is not linked to a tenant.', 403, 'TENANT_UNLINKED');
  }

  await logEvent({
    type: 'AUTH_LOGIN',
    actor: user._id,
    tenant: user.role === 'tenant' && user.tenant ? user.tenant._id : null,
    message: `${user.role === 'admin' ? 'Administrator' : 'Tenant user'} ${user.email} signed in`,
    metadata: { role: user.role },
  });

  return authResponse(user);
}

async function getMe(userId) {
  const user = await loadUserWithTenant(userId);
  if (!user) throw new AppError('User not found', 404, 'USER_NOT_FOUND');
  return serializeUser(user);
}

async function updateProfile(userId, { name }) {
  const user = await User.findByIdAndUpdate(
    userId,
    { $set: { name: String(name).trim() } },
    { new: true, runValidators: true }
  ).populate('tenant', 'name email');
  if (!user) throw new AppError('User not found', 404, 'USER_NOT_FOUND');
  return serializeUser(user);
}

async function changePassword(userId, { currentPassword, newPassword }) {
  const user = await User.findById(userId).select('+passwordHash');
  if (!user) throw new AppError('User not found', 404, 'USER_NOT_FOUND');
  const matches = await bcrypt.compare(String(currentPassword || ''), user.passwordHash);
  if (!matches) throw new AppError('Current password is incorrect.', 400, 'INVALID_CURRENT_PASSWORD');
  user.passwordHash = await bcrypt.hash(newPassword, BCRYPT_ROUNDS);
  await user.save();
  await logEvent({
    type: 'AUTH_PASSWORD_CHANGED',
    actor: user._id,
    tenant: user.role === 'tenant' ? user.tenant : null,
    message: 'Account password changed',
    metadata: {},
  });
  return { changed: true };
}

/**
 * Idempotently create the admin account from environment variables.
 * Never hardcodes credentials; if env vars are absent no admin is created.
 */
async function initializeAdminFromEnv({ required = false } = {}) {
  const email = env.adminEmail;
  const password = env.adminPassword;
  const name = env.adminName;

  if (!email || !password) {
    if (required) {
      throw new Error('ADMIN_EMAIL and ADMIN_PASSWORD must be set to initialize the administrator account.');
    }
    return { created: false, reason: 'ADMIN_EMAIL/ADMIN_PASSWORD not configured' };
  }
  if (password.length < 8) {
    throw new Error('ADMIN_PASSWORD must be at least 8 characters long.');
  }

  const existing = await User.findOne({ email });
  if (existing) {
    if (existing.role !== 'admin') {
      throw new Error(`Cannot initialize admin: ${email} already belongs to a non-admin user.`);
    }
    return { created: false, user: serializeUser(existing) };
  }

  const passwordHash = await bcrypt.hash(password, BCRYPT_ROUNDS);
  const admin = await User.create({
    name,
    email,
    passwordHash,
    role: 'admin',
    tenant: null,
  });

  await logEvent({
    type: 'AUTH_ADMIN_INITIALIZED',
    actor: admin._id,
    message: 'Administrator account initialized from environment configuration',
    metadata: { email },
  });

  return { created: true, user: serializeUser(admin) };
}

module.exports = {
  register,
  login,
  getMe,
  updateProfile,
  changePassword,
  initializeAdminFromEnv,
};
