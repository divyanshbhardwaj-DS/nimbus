/* eslint-disable no-console */
/**
 * Safe initialization script.
 *   npm run seed        -> initialize hosts + admin from env (idempotent)
 *   npm run seed:demo   -> additionally create demo tenants + VMs (idempotent,
 *                          refuses to exceed host capacity through the real
 *                          allocation engine)
 */
const crypto = require('crypto');
const env = require('../config/env');
const { connectDB, disconnectDB } = require('../config/db');
const { initializeHosts } = require('../services/hostService');
const { initializeAdminFromEnv } = require('../services/authService');
const tenantService = require('../services/tenantService');
const vmService = require('../services/vmService');
const User = require('../models/User');
const Tenant = require('../models/Tenant');

async function main() {
  const demo = process.argv.includes('--demo');
  await connectDB();
  await initializeHosts();
  await initializeAdminFromEnv({ required: true });

  const admin = await User.findOne({ email: env.adminEmail, role: 'admin' });
  if (!admin) throw new Error('Admin user missing after initialization.');
  console.log(`Hosts initialized (${env.mongoUri.includes('mongodb+srv') ? 'MongoDB Atlas' : 'MongoDB'}).`);
  console.log(`Admin account ready: ${env.adminEmail}`);

  if (!demo) return;

  const tenantPassword = process.env.SEED_TENANT_PASSWORD || crypto.randomBytes(12).toString('base64url');
  const generatedPassword = !process.env.SEED_TENANT_PASSWORD;
  const tenantDefs = [
    {
      name: process.env.SEED_TENANT_NAME || 'Demo Tenant',
      email: (process.env.SEED_TENANT_EMAIL || 'demo@example.com').toLowerCase(),
      userName: 'Demo Tenant Admin',
      vms: [
        { name: 'web-prod', vcpu: 4, ramGB: 8, osImage: 'ubuntu-24.04' },
        { name: 'api-prod', vcpu: 2, ramGB: 4, osImage: 'ubuntu-22.04' },
        { name: 'db-prod', vcpu: 4, ramGB: 16, osImage: 'debian-12' },
        { name: 'staging', vcpu: 2, ramGB: 4, osImage: 'ubuntu-24.04' },
      ],
    },
    {
      name: process.env.SEED_TENANT2_NAME || 'Research Lab',
      email: (process.env.SEED_TENANT2_EMAIL || 'research@example.com').toLowerCase(),
      userName: 'Research Lab Admin',
      vms: [
        { name: 'ml-workspace', vcpu: 8, ramGB: 16, osImage: 'ubuntu-24.04' },
        { name: 'training-node', vcpu: 4, ramGB: 8, osImage: 'ubuntu-24.04' },
      ],
    },
  ];

  for (const def of tenantDefs) {
    const existing = await Tenant.findOne({ email: def.email });
    if (existing) {
      console.log(`Demo tenant already exists, skipping: ${def.email}`);
      continue;
    }
    const { tenant } = await tenantService.createTenant(
      { name: def.name, email: def.email, password: tenantPassword, userName: def.userName },
      admin
    );
    console.log(`Created demo tenant: ${tenant.name} (${tenant.email})`);
    for (const spec of def.vms) {
      try {
        const vm = await vmService.createVm({
          ...spec,
          tenantId: tenant.id,
          actor: admin,
        });
        console.log(`  Created VM ${vm.vmId} ${vm.name} on host ${vm.host.hostId}`);
      } catch (err) {
        console.warn(`  Skipped VM ${spec.name}: ${err.message}`);
      }
    }
  }

  if (generatedPassword) {
    console.log('\nGenerated demo tenant password (copy it now, it is not stored anywhere else):');
    console.log(`  ${tenantPassword}`);
  }
  console.log('\nDemo tenant logins:');
  for (const def of tenantDefs) {
    console.log(`  ${def.email} / ${tenantPassword}`);
  }
}

main()
  .catch((err) => {
    console.error('Seed failed:', err.message);
    process.exitCode = 1;
  })
  .finally(async () => {
    await disconnectDB();
  });
