const mongoose = require('mongoose');

const serviceSchema = new mongoose.Schema(
  {
    ss: {
      type: String,
      required: true,
      trim: true,
      index: true,
    },
    ordem: {
      type: String,
      trim: true,
    },
    chassi: {
      type: String,
      required: true,
      trim: true,
      index: true,
    },
    placa: {
      type: String,
      default: '',
      uppercase: true,
      trim: true,
    },
    modelo: {
      type: String,
      default: '',
      trim: true,
    },
    vin: {
      type: String,
      default: '',
      uppercase: true,
      trim: true,
    },
    cliente: {
      type: String,
      default: '',
      trim: true,
    },
    cnpjCliente: {
      type: String,
      default: '',
      trim: true,
    },
    descricao: {
      type: String,
      default: '',
      trim: true,
    },
    servicoRealizado: {
      type: String,
      default: '',
      trim: true,
    },
    valor: {
      type: Number,
      default: 0,
    },
    valorPendente: {
      type: Boolean,
      default: false,
      index: true,
    },
    status: {
      type: String,
      enum: ['Lançado', 'Não Lançado'],
      default: 'Não Lançado',
      index: true,
    },
    nfEmitida: {
      type: Boolean,
      default: false,
      index: true,
    },
    numeroNf: {
      type: String,
      default: '',
      trim: true,
    },
    dataEmissaoNf: {
      type: Date,
      default: null,
    },
    data: {
      type: Date,
      default: Date.now,
      index: true,
    },
    origemCadastro: {
      type: String,
      enum: ['manual', 'foto_ocr'],
      default: 'manual',
    },
    fotoPreview: {
      type: String,
      default: '',
    },
    fotosCaminhao: [
      {
        id: { type: String, default: '' },
        tipo: {
          type: String,
          enum: ['antes', 'depois', 'geral'],
          default: 'antes',
        },
        url: { type: String, required: true },
        legenda: { type: String, default: '' },
        data: { type: Date, default: Date.now },
      },
    ],
    createdBy: {
      type: String,
      default: '',
    },
  },
  {
    timestamps: true,
  }
);

serviceSchema.pre('save', function syncOrdem(next) {
  if (this.ss && !this.ordem) {
    this.ordem = this.ss;
  } else if (this.ordem && !this.ss) {
    this.ss = this.ordem;
  }
  next();
});

module.exports = mongoose.models.Service || mongoose.model('Service', serviceSchema);
