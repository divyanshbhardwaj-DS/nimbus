process.env.NODE_ENV = 'test';
process.env.JWT_SECRET = process.env.JWT_SECRET || 'nimbuslab-test-secret-key-1234567890';
process.env.ROLL_NO = 'TEST-ROLL-001';
process.env.COMMIT_HASH = 'testcommit123';
process.env.ADMIN_NAME = 'Test Administrator';
process.env.ADMIN_EMAIL = 'admin@test.local';
process.env.ADMIN_PASSWORD = 'AdminPass123!';
process.env.DISABLE_AUTOSCALE_POLL = 'true';
process.env.CORS_ORIGIN = 'http://localhost:5173';

const mongoose = require('mongoose');
const { MongoMemoryServer } = require('mongodb-memory-server');
const request = require('supertest');

// Register all models before clearing collections.
require('../models/User');
require('../models/Tenant');
require('../models/Host');
require('../models/VirtualMachine');
require('../models/EventLog');
require('../models/BillingRecord');
require('../models/Settings');
require('../models/UtilizationSample');
require('../models/AutoScalingGroup');

let mongod = null;
let app = null;

async function setupTestApp() {
  mongod = await MongoMemoryServer.create();
  process.env.MONGODB_URI = mongod.getUri();
  const { connectDB } = require('../config/db');
  await connectDB(process.env.MONGODB_URI);
  const { createApp } = require('../app');
  app = createApp();
  await resetTestState();
  return { app, mongod };
}

async function resetTestState() {
  const collections = Object.values(mongoose.connection.collections);
  for (const collection of collections) {
    // eslint-disable-next-line no-await-in-loop
    await collection.deleteMany({});
  }
  const { initializeHosts } = require('../services/hostService');
  const { initializeAdminFromEnv } = require('../services/authService');
  const { getSettingsDocument } = require('../services/settingsService');
  await initializeHosts();
  await initializeAdminFromEnv({ required: true });
  await getSettingsDocument();
}

async function teardownTestApp() {
  const { disconnectDB } = require('../config/db');
  await disconnectDB();
  if (mongod) await mongod.stop();
}

function getApp() {
  return app;
}

async function login(email, password) {
  const response = await request(app).post('/api/auth/login').send({ email, password });
  if (response.status !== 200) {
    throw new Error(`Login failed (${response.status}): ${JSON.stringify(response.body)}`);
  }
  return response.body;
}

async function adminLogin() {
  return login(process.env.ADMIN_EMAIL, process.env.ADMIN_PASSWORD);
}

let tenantSequence = 0;
async function registerTenant(overrides = {}) {
  tenantSequence += 1;
  const suffix = `${Date.now()}-${tenantSequence}`;
  const payload = {
    name: `Tenant User ${tenantSequence}`,
    email: `tenant-${suffix}@test.local`,
    password: 'TenantPass123!',
    tenantName: `Tenant Co ${tenantSequence}`,
    ...overrides,
  };
  const response = await request(app).post('/api/auth/register').send(payload);
  if (response.status !== 201) {
    throw new Error(`Tenant registration failed (${response.status}): ${JSON.stringify(response.body)}`);
  }
  return { ...response.body, password: payload.password };
}

async function createVm(token, payload) {
  return request(app).post('/api/vms').set('Authorization', `Bearer ${token}`).send(payload);
}

module.exports = {
  setupTestApp,
  resetTestState,
  teardownTestApp,
  getApp,
  login,
  adminLogin,
  registerTenant,
  createVm,
  request,
};
