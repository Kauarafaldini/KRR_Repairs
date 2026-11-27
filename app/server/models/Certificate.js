const mongoose = require('mongoose');

const certificateSchema = new mongoose.Schema(
  {
    fileName: {
      type: String,
      required: true,
      trim: true,
    },
    mimeType: {
      type: String,
      default: 'application/x-pkcs12',
    },
    fileSize: {
      type: Number,
      default: 0,
    },
    fileBase64: {
      type: String,
      required: true,
    },
    certPasswordEncrypted: {
      type: String,
      default: '',
    },
    cnpjEmpresa: {
      type: String,
      default: '',
      trim: true,
    },
    razaoSocial: {
      type: String,
      default: 'KRR Reparações',
      trim: true,
    },
    inscricaoMunicipal: {
      type: String,
      default: '',
      trim: true,
    },
    validUntil: {
      type: String,
      default: '',
      trim: true,
    },
    notes: {
      type: String,
      default: '',
      trim: true,
    },
    uploadedBy: {
      type: String,
      default: '',
    },
  },
  {
    timestamps: true,
  }
);

module.exports =
  mongoose.models.Certificate || mongoose.model('Certificate', certificateSchema);
