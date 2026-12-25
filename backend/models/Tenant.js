const mongoose = require('mongoose');

const tenantSchema = new mongoose.Schema(
  {
    name: { type: String, required: true, trim: true, minlength: 2, maxlength: 100 },
    email: { type: String, required: true, unique: true, lowercase: true, trim: true },
  },
  { timestamps: true, versionKey: false }
);

module.exports = mongoose.model('Tenant', tenantSchema);
