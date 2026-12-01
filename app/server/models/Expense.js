const mongoose = require('mongoose');

const expenseSchema = new mongoose.Schema(
  {
    descricao: {
      type: String,
      required: true,
      trim: true,
    },
    categoria: {
      type: String,
      default: 'Peças / Insumos',
      trim: true,
      index: true,
    },
    valor: {
      type: Number,
      required: true,
      default: 0,
    },
    data: {
      type: Date,
      default: Date.now,
      index: true,
    },
    statusPagamento: {
      type: String,
      enum: ['pago', 'pendente'],
      default: 'pago',
      index: true,
    },
    fornecedor: {
      type: String,
      default: '',
      trim: true,
    },
    observacao: {
      type: String,
      default: '',
      trim: true,
    },
    createdBy: {
      type: String,
      default: '',
    },
  },
  {
    timestamps: true,
  }
);

module.exports = mongoose.models.Expense || mongoose.model('Expense', expenseSchema);
