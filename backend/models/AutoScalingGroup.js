const mongoose = require('mongoose');
const systemConfig = require('../config/systemConfig');

const OS_IDS = systemConfig.osImages.map((image) => image.id);

const autoScalingGroupSchema = new mongoose.Schema(
  {
    name: { type: String, required: true, trim: true, minlength: 2, maxlength: 80 },
    tenant: { type: mongoose.Schema.Types.ObjectId, ref: 'Tenant', required: true, index: true },
    template: {
      osImage: { type: String, required: true, enum: OS_IDS },
      vcpu: { type: Number, required: true, min: 1, max: 24 },
      ramGB: { type: Number, required: true, min: 1, max: 32 },
      namePrefix: { type: String, required: true, trim: true, maxlength: 40 },
    },
    thresholdPercent: {
      type: Number,
      required: true,
      min: 1,
      max: 100,
      default: systemConfig.autoscaling.defaultThresholdPercent,
    },
    cooldownSeconds: {
      type: Number,
      required: true,
      min: 0,
      max: 86400,
      default: systemConfig.autoscaling.defaultCooldownSeconds,
    },
    maxVms: {
      type: Number,
      required: true,
      min: 1,
      max: 50,
      default: systemConfig.autoscaling.defaultMaxVms,
    },
    enabled: { type: Boolean, default: true },
    lastScaledAt: { type: Date, default: null },
    lastAttemptAt: { type: Date, default: null },
    createdBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User', default: null },
  },
  { timestamps: true, versionKey: false }
);

autoScalingGroupSchema.index({ tenant: 1, name: 1 }, { unique: true });

module.exports = mongoose.model('AutoScalingGroup', autoScalingGroupSchema);
