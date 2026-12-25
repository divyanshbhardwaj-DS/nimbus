const mongoose = require('mongoose');
const VirtualMachine = require('../models/VirtualMachine');
const Host = require('../models/Host');
const Tenant = require('../models/Tenant');
const systemConfig = require('../config/systemConfig');
const { AppError, AllocationError } = require('../utils/errors');
const { generateVmId } = require('../utils/ids');
const { serializeVm } = require('../utils/serializers');
const {
  allocateHost,
  reserveSpecificHost,
  releaseHostResources,
  tryReserveOnHost,
} = require('./allocationService');
const { getActivePolicy } = require('./settingsService');
const { logEvent, listEvents } = require('./eventService');
const { recordUtilizationSnapshot } = require('./hostService');
const { refreshTenantBillingRecords } = require('./billingService');

const OS_IDS = systemConfig.osImages.map((image) => image.id);

function populateVm(query) {
  return query.populate('tenant', 'name email').populate('host', 'hostId name status');
}

async function findVmByIdentifier(identifier) {
  if (!identifier) return null;
  if (mongoose.isValidObjectId(identifier)) {
    const byId = await populateVm(VirtualMachine.findById(identifier));
    if (byId) return byId;
  }
  return populateVm(VirtualMachine.findOne({ vmId: String(identifier) }));
}

function tenantIdOf(user) {
  return user && user.tenant ? String(user.tenant._id || user.tenant) : null;
}

function ensureVmAccess(user, vm) {
  if (!user) throw new AppError('Authentication required', 401, 'UNAUTHENTICATED');
  if (user.role === 'admin') return;
  const ownerTenantId = vm.tenant && vm.tenant._id ? String(vm.tenant._id) : String(vm.tenant);
  if (user.role === 'tenant' && tenantIdOf(user) === ownerTenantId) return;
  throw new AppError('You do not have access to this virtual machine.', 403, 'FORBIDDEN');
}

function ensureAdmin(actor) {
  if (!actor || actor.role !== 'admin') {
    throw new AppError('Administrator access required', 403, 'FORBIDDEN');
  }
}

function validateVmSpec({ name, vcpu, ramGB, osImage }) {
  const limits = systemConfig.vmLimits;
  if (!name || typeof name !== 'string' || name.trim().length < 1 || name.trim().length > 80) {
    throw new AppError('VM name must be between 1 and 80 characters.', 422, 'VALIDATION_ERROR');
  }
  if (!Number.isInteger(Number(vcpu)) || Number(vcpu) < limits.minVcpu || Number(vcpu) > limits.maxVcpu) {
    throw new AppError(`vCPU must be an integer between ${limits.minVcpu} and ${limits.maxVcpu}.`, 422, 'VALIDATION_ERROR');
  }
  if (!Number.isFinite(Number(ramGB)) || Number(ramGB) < limits.minRamGB || Number(ramGB) > limits.maxRamGB) {
    throw new AppError(`RAM must be between ${limits.minRamGB} and ${limits.maxRamGB} GB.`, 422, 'VALIDATION_ERROR');
  }
  if (!OS_IDS.includes(osImage)) {
    throw new AppError('Unsupported OS image.', 422, 'VALIDATION_ERROR');
  }
}

async function safeSnapshot() {
  try {
    await recordUtilizationSnapshot();
  } catch (err) {
    // eslint-disable-next-line no-console
    console.error('[utilization] failed to persist sample', err.message);
  }
}

async function safeRefreshBilling(tenantId) {
  try {
    await refreshTenantBillingRecords(tenantId);
  } catch (err) {
    // eslint-disable-next-line no-console
    console.error('[billing] failed to refresh records', err.message);
  }
}

/**
 * Create a VM in Running state. Atomically reserves host capacity first,
 * rolls back the reservation if persistence fails, and logs every allocation
 * rejection.
 */
async function createVm({ name, tenantId, vcpu, ramGB, osImage, actor, autoScalingGroup = null }) {
  validateVmSpec({ name, vcpu, ramGB, osImage });
  if (!actor) throw new AppError('Authentication required', 401, 'UNAUTHENTICATED');

  // Enforce tenant isolation in the service layer as well as controllers.
  if (actor.role === 'tenant') {
    const ownTenantId = tenantIdOf(actor);
    if (!ownTenantId) throw new AppError('Tenant account is not linked to a tenant', 403, 'TENANT_UNLINKED');
    if (tenantId && String(tenantId) !== ownTenantId) {
      throw new AppError('Tenants can only create VMs for their own tenant.', 403, 'FORBIDDEN');
    }
    tenantId = ownTenantId;
  }
  if (actor.role !== 'admin' && actor.role !== 'tenant') {
    throw new AppError('Forbidden', 403, 'FORBIDDEN');
  }
  if (!tenantId || !mongoose.isValidObjectId(String(tenantId))) {
    throw new AppError('A valid tenant is required.', 422, 'VALIDATION_ERROR');
  }
  const tenant = await Tenant.findById(tenantId);
  if (!tenant) throw new AppError('Tenant not found', 404, 'TENANT_NOT_FOUND');

  const normalized = {
    name: name.trim(),
    vcpu: Number(vcpu),
    ramGB: Number(ramGB),
    osImage,
  };
  const request = { vcpu: normalized.vcpu, ramGB: normalized.ramGB };
  const policy = await getActivePolicy();

  let reservedHost;
  try {
    reservedHost = await allocateHost(request, policy);
  } catch (err) {
    if (err instanceof AllocationError || err.code === 'ALLOCATION_REJECTED') {
      await logEvent({
        type: 'ALLOCATION_REJECTED',
        tenant: tenant._id,
        actor: actor._id,
        message: err.message,
        metadata: {
          operation: 'create',
          vmName: normalized.name,
          requested: { vcpu: normalized.vcpu, ramGB: normalized.ramGB, osImage: normalized.osImage },
          policy,
        },
      });
    }
    throw err;
  }

  let vm;
  try {
    vm = await VirtualMachine.create({
      vmId: generateVmId(),
      name: normalized.name,
      tenant: tenant._id,
      host: reservedHost._id,
      vcpu: normalized.vcpu,
      ramGB: normalized.ramGB,
      osImage: normalized.osImage,
      status: 'running',
      createdBy: actor._id,
      autoScalingGroup: autoScalingGroup || null,
    });
  } catch (err) {
    // Compensate: release the host reservation if the VM could not be saved.
    await releaseHostResources(reservedHost._id, request).catch(() => {});
    throw err;
  }

  await logEvent({
    type: 'VM_CREATED',
    vm: vm._id,
    tenant: tenant._id,
    actor: actor._id,
    sourceHost: reservedHost._id,
    message: `VM ${vm.name} (${vm.vmId}) created on ${reservedHost.hostId} using ${policy}`,
    metadata: {
      vcpu: vm.vcpu,
      ramGB: vm.ramGB,
      osImage: vm.osImage,
      policy,
      hostId: reservedHost.hostId,
      autoScalingGroup: autoScalingGroup ? String(autoScalingGroup) : null,
    },
  });

  await safeSnapshot();
  await safeRefreshBilling(tenant._id);

  return populateVm(VirtualMachine.findById(vm._id));
}

async function getVmDetail(identifier, user) {
  const vm = await findVmByIdentifier(identifier);
  if (!vm) throw new AppError('Virtual machine not found', 404, 'VM_NOT_FOUND');
  ensureVmAccess(user, vm);

  const events = await listEvents({ filter: { vm: vm._id }, page: 1, limit: 25 });
  return { vm: serializeVm(vm), events: events.items };
}

async function listVms(query = {}, user) {
  if (!user) throw new AppError('Authentication required', 401, 'UNAUTHENTICATED');
  const filter = {};

  if (user.role !== 'admin') {
    filter.tenant = user.tenant._id;
  } else if (query.tenant) {
    if (!mongoose.isValidObjectId(String(query.tenant))) {
      return { items: [], total: 0, page: 1, limit: 100, pages: 1 };
    }
    filter.tenant = query.tenant;
  }

  if (query.host) {
    const host = await Host.findOne({ hostId: String(query.host) });
    if (!host) return { items: [], total: 0, page: 1, limit: 100, pages: 1 };
    filter.host = host._id;
  }

  if (query.status) {
    if (!['running', 'stopped', 'terminated'].includes(query.status)) {
      throw new AppError('Invalid VM status filter.', 422, 'VALIDATION_ERROR');
    }
    filter.status = query.status;
  }

  if (query.search && String(query.search).trim()) {
    const escaped = String(query.search).trim().replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    filter.$or = [
      { name: { $regex: escaped, $options: 'i' } },
      { vmId: { $regex: escaped, $options: 'i' } },
    ];
  }

  const page = Math.max(Number(query.page) || 1, 1);
  const limit = Math.min(Math.max(Number(query.limit) || 100, 1), 200);
  const skip = (page - 1) * limit;

  const [items, total] = await Promise.all([
    populateVm(VirtualMachine.find(filter)).sort({ createdAt: -1 }).skip(skip).limit(limit),
    VirtualMachine.countDocuments(filter),
  ]);

  return {
    items: items.map(serializeVm),
    total,
    page,
    limit,
    pages: Math.max(1, Math.ceil(total / limit)),
  };
}

/**
 * PATCH action: start or stop.
 */
async function applyVmAction(identifier, action, actor) {
  if (action === 'start') return startVm(identifier, actor);
  if (action === 'stop') return stopVm(identifier, actor);
  throw new AppError('Action must be either "start" or "stop".', 422, 'VALIDATION_ERROR');
}

/**
 * Start a stopped VM. Tries its original host first, otherwise automatically
 * reallocates to another host. Rejects with the allocation reason if nothing fits.
 */
async function startVm(identifier, actor) {
  const vm = await findVmByIdentifier(identifier);
  if (!vm) throw new AppError('Virtual machine not found', 404, 'VM_NOT_FOUND');
  ensureVmAccess(actor, vm);

  if (vm.status === 'terminated') {
    throw new AppError('Terminated VMs cannot be restarted.', 409, 'VM_TERMINATED');
  }
  if (vm.status === 'running') {
    throw new AppError('VM is already running.', 409, 'VM_ALREADY_RUNNING');
  }
  if (vm.status !== 'stopped') {
    throw new AppError(`Invalid VM state transition from ${vm.status}.`, 409, 'INVALID_STATE');
  }

  const request = { vcpu: vm.vcpu, ramGB: vm.ramGB };
  const previousHostId = String(vm.host._id || vm.host);
  const previousHost = await Host.findById(previousHostId);
  const policy = await getActivePolicy();

  let reservedHost = null;
  if (previousHost) {
    // First choice: the VM's assigned host, if it is online and has room.
    reservedHost = await tryReserveOnHost(previousHost, request);
  }

  if (!reservedHost) {
    try {
      reservedHost = await allocateHost(request, policy);
    } catch (err) {
      if (err instanceof AllocationError || err.code === 'ALLOCATION_REJECTED') {
        await logEvent({
          type: 'ALLOCATION_REJECTED',
          vm: vm._id,
          tenant: vm.tenant._id || vm.tenant,
          actor: actor._id,
          sourceHost: previousHostId,
          message: err.message,
          metadata: {
            operation: 'start',
            vmId: vm.vmId,
            requested: { vcpu: vm.vcpu, ramGB: vm.ramGB },
            previousHostId: previousHost ? previousHost.hostId : null,
            policy,
          },
        });
      }
      throw err;
    }
  }

  let updated;
  try {
    updated = await VirtualMachine.findOneAndUpdate(
      { _id: vm._id, status: 'stopped' },
      { $set: { status: 'running', host: reservedHost._id } },
      { new: true }
    );
    if (!updated) {
      await releaseHostResources(reservedHost._id, request);
      throw new AppError('VM state changed concurrently; start aborted.', 409, 'CONCURRENT_MODIFICATION');
    }
  } catch (err) {
    if (!String(err.code || '').includes('CONCURRENT_MODIFICATION') && !(err instanceof AppError)) {
      await releaseHostResources(reservedHost._id, request).catch(() => {});
    }
    throw err;
  }

  const relocated = String(reservedHost._id) !== previousHostId;
  await logEvent({
    type: 'VM_STARTED',
    vm: updated._id,
    tenant: updated.tenant,
    actor: actor._id,
    sourceHost: reservedHost._id,
    message: relocated
      ? `VM ${updated.name} restarted on ${reservedHost.hostId} (relocated from previous host)`
      : `VM ${updated.name} restarted on ${reservedHost.hostId}`,
    metadata: {
      hostId: reservedHost.hostId,
      previousHostId: previousHost ? previousHost.hostId : null,
      relocated,
      policy,
    },
  });

  await safeSnapshot();
  await safeRefreshBilling(updated.tenant);

  return populateVm(VirtualMachine.findById(updated._id));
}

/**
 * Stop a running VM, releasing its CPU/RAM while retaining its host assignment.
 */
async function stopVm(identifier, actor) {
  const vm = await findVmByIdentifier(identifier);
  if (!vm) throw new AppError('Virtual machine not found', 404, 'VM_NOT_FOUND');
  ensureVmAccess(actor, vm);

  if (vm.status === 'terminated') {
    throw new AppError('Terminated VMs cannot be stopped.', 409, 'VM_TERMINATED');
  }
  if (vm.status === 'stopped') {
    throw new AppError('VM is already stopped.', 409, 'VM_ALREADY_STOPPED');
  }
  if (vm.status !== 'running') {
    throw new AppError(`Invalid VM state transition from ${vm.status}.`, 409, 'INVALID_STATE');
  }

  const hostId = vm.host._id || vm.host;
  const request = { vcpu: vm.vcpu, ramGB: vm.ramGB };

  const updated = await VirtualMachine.findOneAndUpdate(
    { _id: vm._id, status: 'running' },
    { $set: { status: 'stopped' } },
    { new: true }
  );
  if (!updated) {
    throw new AppError('VM state changed concurrently; stop aborted.', 409, 'CONCURRENT_MODIFICATION');
  }

  try {
    await releaseHostResources(hostId, request);
  } catch (err) {
    // Restore the prior state if resource release failed unexpectedly.
    await VirtualMachine.updateOne({ _id: vm._id, status: 'stopped' }, { $set: { status: 'running' } }).catch(() => {});
    throw err;
  }

  await logEvent({
    type: 'VM_STOPPED',
    vm: updated._id,
    tenant: updated.tenant,
    actor: actor._id,
    sourceHost: hostId,
    message: `VM ${updated.name} stopped; ${updated.vcpu} vCPU and ${updated.ramGB} GB RAM released`,
    metadata: { hostId: vm.host.hostId || null, released: request },
  });

  await safeSnapshot();
  await safeRefreshBilling(updated.tenant);

  return populateVm(VirtualMachine.findById(updated._id));
}

/**
 * Terminate a VM permanently. Releases running resources, stops billing, and
 * disallows any further lifecycle transitions.
 */
async function terminateVm(identifier, actor) {
  const vm = await findVmByIdentifier(identifier);
  if (!vm) throw new AppError('Virtual machine not found', 404, 'VM_NOT_FOUND');
  ensureVmAccess(actor, vm);

  if (vm.status === 'terminated') {
    throw new AppError('VM is already terminated.', 409, 'VM_TERMINATED');
  }

  const previousStatus = vm.status;
  const hostId = vm.host?._id || vm.host;
  const request = { vcpu: vm.vcpu, ramGB: vm.ramGB };
  const now = new Date();

  const updated = await VirtualMachine.findOneAndUpdate(
    { _id: vm._id, status: { $ne: 'terminated' } },
    { $set: { status: 'terminated', terminatedAt: now } },
    { new: true }
  );
  if (!updated) {
    throw new AppError('VM state changed concurrently; termination aborted.', 409, 'CONCURRENT_MODIFICATION');
  }

  if (previousStatus === 'running') {
    try {
      await releaseHostResources(hostId, request);
    } catch (err) {
      await VirtualMachine.updateOne(
        { _id: vm._id, status: 'terminated' },
        { $set: { status: previousStatus, terminatedAt: null } }
      ).catch(() => {});
      throw err;
    }
  }

  await logEvent({
    type: 'VM_TERMINATED',
    vm: updated._id,
    tenant: updated.tenant,
    actor: actor._id,
    sourceHost: hostId,
    message: `VM ${updated.name} terminated permanently`,
    metadata: {
      previousStatus,
      released: previousStatus === 'running',
      vcpu: updated.vcpu,
      ramGB: updated.ramGB,
      hostId: vm.host?.hostId || null,
    },
  });

  await safeSnapshot();
  await safeRefreshBilling(updated.tenant);

  return populateVm(VirtualMachine.findById(updated._id));
}

async function findDestinationHost(destinationHostId) {
  if (!destinationHostId) return null;
  let host = await Host.findOne({ hostId: String(destinationHostId) });
  if (!host && mongoose.isValidObjectId(String(destinationHostId))) {
    host = await Host.findById(destinationHostId);
  }
  return host;
}

/**
 * Admin-only live migration of a Running VM. Capacity is reserved atomically
 * on the destination before source resources are released; any failure path
 * releases partial reservations and never corrupts accounting.
 */
async function migrateVm(identifier, destinationHostId, actor) {
  ensureAdmin(actor);
  const vm = await findVmByIdentifier(identifier);
  if (!vm) throw new AppError('Virtual machine not found', 404, 'VM_NOT_FOUND');

  if (vm.status !== 'running') {
    throw new AppError('Only running VMs can be migrated.', 409, 'VM_NOT_RUNNING');
  }

  const destination = await findDestinationHost(destinationHostId);
  if (!destination) throw new AppError('Destination host not found', 404, 'HOST_NOT_FOUND');

  const sourceId = String(vm.host._id || vm.host);
  const destinationId = String(destination._id);
  if (sourceId === destinationId) {
    throw new AppError('Source and destination hosts must be different.', 400, 'SAME_HOST');
  }

  const request = { vcpu: vm.vcpu, ramGB: vm.ramGB };
  const tenantId = vm.tenant._id || vm.tenant;

  if (destination.status !== 'online') {
    const message = `Destination host ${destination.hostId} is powered off.`;
    await logEvent({
      type: 'ALLOCATION_REJECTED',
      vm: vm._id,
      tenant: tenantId,
      actor: actor._id,
      sourceHost: sourceId,
      destinationHost: destination._id,
      message,
      metadata: { operation: 'migrate', destinationHostId: destination.hostId },
    });
    // Re-open the VM's billing interval integrity: migration events are ignored by billing.
    throw new AllocationError(message);
  }

  let reservedDestination;
  try {
    reservedDestination = await reserveSpecificHost(destination, request);
  } catch (err) {
    if (err instanceof AllocationError || err.code === 'ALLOCATION_REJECTED') {
      await logEvent({
        type: 'ALLOCATION_REJECTED',
        vm: vm._id,
        tenant: tenantId,
        actor: actor._id,
        sourceHost: sourceId,
        destinationHost: destination._id,
        message: err.message,
        metadata: {
          operation: 'migrate',
          destinationHostId: destination.hostId,
          requested: request,
        },
      });
    }
    throw err;
  }

  let updated;
  try {
    updated = await VirtualMachine.findOneAndUpdate(
      { _id: vm._id, status: 'running', host: sourceId },
      { $set: { host: reservedDestination._id } },
      { new: true }
    );
    if (!updated) {
      await releaseHostResources(reservedDestination._id, request);
      throw new AppError('VM state changed concurrently; migration aborted.', 409, 'CONCURRENT_MODIFICATION');
    }
  } catch (err) {
    if (!(err instanceof AppError)) {
      await releaseHostResources(reservedDestination._id, request).catch(() => {});
    }
    throw err;
  }

  try {
    // Release source only after destination allocation and VM update succeeded.
    await releaseHostResources(sourceId, request);
  } catch (err) {
    // Roll back: VM still occupies source accounting, so just move reference back
    // and release the destination reservation.
    await VirtualMachine.updateOne(
      { _id: vm._id, host: reservedDestination._id },
      { $set: { host: sourceId } }
    ).catch(() => {});
    await releaseHostResources(reservedDestination._id, request).catch(() => {});
    throw err;
  }

  await logEvent({
    type: 'VM_MIGRATED',
    vm: updated._id,
    tenant: tenantId,
    actor: actor._id,
    sourceHost: sourceId,
    destinationHost: reservedDestination._id,
    message: `VM ${updated.name} migrated from ${vm.host.hostId || sourceId} to ${reservedDestination.hostId}`,
    metadata: {
      fromHostId: vm.host.hostId || null,
      toHostId: reservedDestination.hostId,
      vcpu: updated.vcpu,
      ramGB: updated.ramGB,
    },
  });

  await safeSnapshot();
  await safeRefreshBilling(tenantId);

  return populateVm(VirtualMachine.findById(updated._id));
}

module.exports = {
  findVmByIdentifier,
  ensureVmAccess,
  createVm,
  getVmDetail,
  listVms,
  applyVmAction,
  startVm,
  stopVm,
  terminateVm,
  migrateVm,
};
