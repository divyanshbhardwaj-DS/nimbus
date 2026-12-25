const mongoose = require('mongoose');

const utilizationSampleSchema = new mongoose.Schema(
  {
    host: { type: mongoose.Schema.Types.ObjectId, ref: 'Host', required: true, index: true },
    hostId: { type: String, required: true },
    usedVcpu: { type: Number, required: true, default: 0 },
    usedRamGB: { type: Number, required: true, default: 0 },
    cpuUtilizationPercent: { type: Number, required: true, default: 0 },
    ramUtilizationPercent: { type: Number, required: true, default: 0 },
    runningVms: { type: Number, required: true, default: 0 },
    hostStatus: { type: String, enum: ['online', 'powered_off'], default: 'online' },
    timestamp: { type: Date, default: Date.now, index: true },
  },
  { versionKey: false }
);

utilizationSampleSchema.index({ host: 1, timestamp: -1 });

module.exports = mongoose.model('UtilizationSample', utilizationSampleSchema);
