const mongoose = require('mongoose');
const systemConfig = require('../config/systemConfig');

const hostSchema = new mongoose.Schema(
  {
    hostId: { type: String, required: true, unique: true, trim: true },
    name: { type: String, required: true, trim: true },
    order: { type: Number, required: true, default: 0 },
    status: { type: String, enum: ['online', 'powered_off'], default: 'online', index: true },
    cpuCapacityCores: { type: Number, required: true, default: systemConfig.physicalCpuCoresPerHost },
    ramCapacityGB: { type: Number, required: true, default: systemConfig.physicalRamGBPerHost },
    vcpuCapacity: { type: Number, required: true, default: systemConfig.virtualCpuCapacityPerHost },
    usedVcpu: { type: Number, required: true, default: 0, min: 0 },
    usedRamGB: { type: Number, required: true, default: 0, min: 0 },
  },
  { timestamps: true, versionKey: false, toJSON: { virtuals: true }, toObject: { virtuals: true } }
);

hostSchema.virtual('freeVcpu').get(function computeFreeVcpu() {
  return Math.max(0, this.vcpuCapacity - this.usedVcpu);
});

hostSchema.virtual('freeRamGB').get(function computeFreeRam() {
  return Math.max(0, this.ramCapacityGB - this.usedRamGB);
});

hostSchema.virtual('cpuUtilizationPercent').get(function computeCpuUtil() {
  if (!this.vcpuCapacity) return 0;
  return Math.round((this.usedVcpu / this.vcpuCapacity) * 10000) / 100;
});

hostSchema.virtual('ramUtilizationPercent').get(function computeRamUtil() {
  if (!this.ramCapacityGB) return 0;
  return Math.round((this.usedRamGB / this.ramCapacityGB) * 10000) / 100;
});

module.exports = mongoose.model('Host', hostSchema);
