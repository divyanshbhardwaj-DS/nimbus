const mongoose = require('mongoose');
const systemConfig = require('../config/systemConfig');

const OS_IDS = systemConfig.osImages.map((image) => image.id);

const virtualMachineSchema = new mongoose.Schema(
  {
    vmId: { type: String, required: true, unique: true, trim: true },
    name: { type: String, required: true, trim: true, minlength: 1, maxlength: 80 },
    tenant: { type: mongoose.Schema.Types.ObjectId, ref: 'Tenant', required: true, index: true },
    host: { type: mongoose.Schema.Types.ObjectId, ref: 'Host', required: true, index: true },
    vcpu: { type: Number, required: true, min: systemConfig.vmLimits.minVcpu, max: systemConfig.vmLimits.maxVcpu },
    ramGB: { type: Number, required: true, min: systemConfig.vmLimits.minRamGB, max: systemConfig.vmLimits.maxRamGB },
    osImage: { type: String, required: true, enum: OS_IDS },
    status: { type: String, required: true, enum: ['running', 'stopped', 'terminated'], default: 'running', index: true },
    createdBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User', default: null },
    autoScalingGroup: { type: mongoose.Schema.Types.ObjectId, ref: 'AutoScalingGroup', default: null },
    terminatedAt: { type: Date, default: null },
  },
  { timestamps: true, versionKey: false }
);

virtualMachineSchema.index({ tenant: 1, status: 1 });
virtualMachineSchema.index({ host: 1, status: 1 });

module.exports = mongoose.model('VirtualMachine', virtualMachineSchema);
module.exports.OS_IDS = OS_IDS;
