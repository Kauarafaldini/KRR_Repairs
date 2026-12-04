const mongoose = require('mongoose');

const DEFAULT_SERVICE_CATALOG = [
  { id: 'cat-1', nome: 'Montagem de Cabine', valorPadrao: 0, ativo: true },
  { id: 'cat-2', nome: 'Desmontagem de Cabine', valorPadrao: 0, ativo: true },
  { id: 'cat-3', nome: 'Instalação de Para-brisa', valorPadrao: 0, ativo: true },
  { id: 'cat-4', nome: 'Instalação de Defletor', valorPadrao: 0, ativo: true },
  { id: 'cat-5', nome: 'Sistema de Cabos da Cabine', valorPadrao: 0, ativo: true },
  { id: 'cat-6', nome: 'Reparo Elétrico / Painel', valorPadrao: 0, ativo: true },
  { id: 'cat-7', nome: 'Alinhamento / Regulagem de Cabine', valorPadrao: 0, ativo: true },
];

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
    serviceCatalog: {
      type: [
        {
          id: { type: String, required: true },
          nome: { type: String, required: true, trim: true },
          valorPadrao: { type: Number, default: 0 },
          ativo: { type: Boolean, default: true },
        },
      ],
      default: () => DEFAULT_SERVICE_CATALOG,
    },
    fixedExpenses: {
      type: [
        {
          id: { type: String, required: true },
          descricao: { type: String, required: true, trim: true },
          categoria: { type: String, default: 'Impostos / Contabilidade', trim: true },
          valor: { type: Number, required: true, default: 0 },
          diaVencimento: { type: Number, default: 10 },
          fornecedor: { type: String, default: '', trim: true },
          ativo: { type: Boolean, default: true },
        },
      ],
      default: [],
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

const SystemSettingsModel =
  mongoose.models.SystemSettings || mongoose.model('SystemSettings', systemSettingsSchema);
SystemSettingsModel.DEFAULT_SERVICE_CATALOG = DEFAULT_SERVICE_CATALOG;

module.exports = SystemSettingsModel;
