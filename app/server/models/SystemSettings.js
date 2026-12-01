const mongoose = require('mongoose');

const systemSettingsSchema = new mongoose.Schema(
  {
    key: {
      type: String,
      default: 'global',
      unique: true,
      index: true,
    },
    allowAccountantCertificate: {
      type: Boolean,
      default: false,
    },
    defaultPaymentDays: {
      type: Number,
      default: 15,
    },
    updatedBy: {
      type: String,
      default: '',
    },
  },
  {
    timestamps: true,
  }
);

module.exports =
  mongoose.models.SystemSettings || mongoose.model('SystemSettings', systemSettingsSchema);
