const mongoose = require('mongoose');

const EVENT_TYPES = [
  'VM_CREATED',
  'VM_STARTED',
  'VM_STOPPED',
  'VM_TERMINATED',
  'VM_MIGRATED',
  'ALLOCATION_REJECTED',
  'AUTH_REGISTER',
  'AUTH_LOGIN',
  'AUTH_LOGIN_FAILED',
  'AUTH_ADMIN_INITIALIZED',
  'AUTH_PASSWORD_CHANGED',
  'TENANT_CREATED',
  'SETTINGS_POLICY_CHANGED',
  'HOST_POWERED_OFF',
  'HOST_POWERED_ON',
  'AUTOSCALE_TRIGGERED',
  'AUTOSCALE_BLOCKED',
];

const eventLogSchema = new mongoose.Schema(
  {
    type: { type: String, required: true, enum: EVENT_TYPES, index: true },
    vm: { type: mongoose.Schema.Types.ObjectId, ref: 'VirtualMachine', default: null, index: true },
    tenant: { type: mongoose.Schema.Types.ObjectId, ref: 'Tenant', default: null, index: true },
    actor: { type: mongoose.Schema.Types.ObjectId, ref: 'User', default: null },
    sourceHost: { type: mongoose.Schema.Types.ObjectId, ref: 'Host', default: null },
    destinationHost: { type: mongoose.Schema.Types.ObjectId, ref: 'Host', default: null },
    message: { type: String, default: '' },
    metadata: { type: mongoose.Schema.Types.Mixed, default: {} },
    timestamp: { type: Date, default: Date.now, index: true },
  },
  { versionKey: false }
);

eventLogSchema.index({ timestamp: -1 });
eventLogSchema.index({ tenant: 1, timestamp: -1 });

module.exports = mongoose.model('EventLog', eventLogSchema);
module.exports.EVENT_TYPES = EVENT_TYPES;
