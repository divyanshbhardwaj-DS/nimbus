const mongoose = require('mongoose');

const runningPeriodSchema = new mongoose.Schema(
  {
    start: { type: Date, required: true },
    end: { type: Date, required: true },
  },
  { _id: false }
);

const billingRecordSchema = new mongoose.Schema(
  {
    tenant: { type: mongoose.Schema.Types.ObjectId, ref: 'Tenant', required: true, index: true },
    vm: { type: mongoose.Schema.Types.ObjectId, ref: 'VirtualMachine', required: true, index: true },
    vmId: { type: String, required: true },
    vmName: { type: String, required: true },
    period: { type: String, required: true }, // YYYY-MM (UTC)
    currency: { type: String, default: 'INR' },
    vcpu: { type: Number, required: true },
    ramGB: { type: Number, required: true },
    runningPeriods: { type: [runningPeriodSchema], default: [] },
    runningHours: { type: Number, required: true, default: 0 },
    cpuUsageHours: { type: Number, required: true, default: 0 },
    ramUsageHours: { type: Number, required: true, default: 0 },
    cpuCharges: { type: Number, required: true, default: 0 },
    ramCharges: { type: Number, required: true, default: 0 },
    totalAmount: { type: Number, required: true, default: 0 },
    rates: {
      cpuRatePerVcpuHour: { type: Number, required: true },
      ramRatePerGBHour: { type: Number, required: true },
    },
  },
  { timestamps: true, versionKey: false }
);

// One persisted record per VM per calendar month - prevents duplicate billing.
billingRecordSchema.index({ tenant: 1, vm: 1, period: 1 }, { unique: true });

module.exports = mongoose.model('BillingRecord', billingRecordSchema);
