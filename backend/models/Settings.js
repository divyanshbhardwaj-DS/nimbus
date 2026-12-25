const mongoose = require('mongoose');
const systemConfig = require('../config/systemConfig');

const settingsSchema = new mongoose.Schema(
  {
    key: { type: String, required: true, unique: true, default: 'global' },
    allocationPolicy: {
      type: String,
      enum: systemConfig.allocationPolicies.available,
      default: systemConfig.allocationPolicies.default,
    },
    updatedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User', default: null },
  },
  { timestamps: true, versionKey: false }
);

module.exports = mongoose.model('Settings', settingsSchema);
