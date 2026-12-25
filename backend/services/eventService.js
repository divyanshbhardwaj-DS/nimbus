const EventLog = require('../models/EventLog');

/**
 * Persist an audit event. Every lifecycle, migration, allocation rejection and
 * administrative/auth action flows through this function.
 */
async function logEvent({
  type,
  vm = null,
  tenant = null,
  actor = null,
  sourceHost = null,
  destinationHost = null,
  message = '',
  metadata = {},
  timestamp = new Date(),
}) {
  const event = await EventLog.create({
    type,
    vm,
    tenant,
    actor,
    sourceHost,
    destinationHost,
    message,
    metadata,
    timestamp,
  });
  return event;
}

function serializeEvent(event) {
  if (!event) return null;
  const idOf = (doc) => (doc && doc._id ? doc._id.toString() : doc ? doc.toString() : null);
  const nameOf = (doc) => (doc && doc.name ? doc.name : null);

  const vm = event.vm && event.vm._id ? event.vm : null;
  const tenant = event.tenant && event.tenant._id ? event.tenant : null;
  const actor = event.actor && event.actor._id ? event.actor : null;
  const sourceHost = event.sourceHost && event.sourceHost._id ? event.sourceHost : null;
  const destinationHost = event.destinationHost && event.destinationHost._id ? event.destinationHost : null;

  return {
    id: event._id.toString(),
    type: event.type,
    vm: vm ? { id: vm.vmId || vm._id.toString(), name: vm.name || null } : null,
    tenant: tenant ? { id: tenant._id.toString(), name: tenant.name } : null,
    actor: actor ? { id: actor._id.toString(), name: actor.name, email: actor.email, role: actor.role } : null,
    sourceHost: sourceHost ? { id: sourceHost.hostId || idOf(sourceHost), name: sourceHost.name } : null,
    destinationHost: destinationHost ? { id: destinationHost.hostId || idOf(destinationHost), name: destinationHost.name } : null,
    message: event.message || '',
    metadata: event.metadata || {},
    timestamp: event.timestamp,
    createdAt: event.createdAt,
  };
}

async function listEvents({ filter = {}, page = 1, limit = 50 }) {
  const safeLimit = Math.min(Math.max(Number(limit) || 50, 1), 100);
  const safePage = Math.max(Number(page) || 1, 1);
  const skip = (safePage - 1) * safeLimit;

  const [items, total] = await Promise.all([
    EventLog.find(filter)
      .sort({ timestamp: -1, _id: -1 })
      .skip(skip)
      .limit(safeLimit)
      .populate('vm', 'vmId name status')
      .populate('tenant', 'name email')
      .populate('actor', 'name email role')
      .populate('sourceHost', 'hostId name')
      .populate('destinationHost', 'hostId name')
      .lean({ virtuals: false }),
    EventLog.countDocuments(filter),
  ]);

  return {
    items: items.map(serializeEvent),
    total,
    page: safePage,
    limit: safeLimit,
    pages: Math.max(1, Math.ceil(total / safeLimit)),
  };
}

module.exports = { logEvent, serializeEvent, listEvents };
