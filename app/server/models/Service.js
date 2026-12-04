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
      enum: [
        'Em Serviço',
        'Finalizado (Aguardando Liberação)',
        'Liberado para Faturamento',
        'Em Faturamento / Com Contador',
        'Nota Emitida (Aguardando Envio)',
        'Concluído / Enviado',
        'Lançado',
        'Não Lançado',
      ],
      default: 'Em Serviço',
      index: true,
    },
    workflowStatus: {
      type: String,
      enum: [
        'em_servico',
        'finalizado_aguardando_liberacao',
        'liberado_faturamento',
        'com_contador',
        'nota_emitida',
        'concluido_enviado',
      ],
      default: 'em_servico',
      index: true,
    },
    liberadoPor: {
      type: String,
      default: '',
    },
    dataLiberacao: {
      type: Date,
      default: null,
    },
    enviadoResponsavelPor: {
      type: String,
      default: '',
    },
    dataEnvioResponsavel: {
      type: Date,
      default: null,
    },
    notasFiscais: [
      {
        id: { type: String, default: '' },
        numeroNf: { type: String, default: '' },
        nomeArquivo: { type: String, default: '' },
        tipoArquivo: { type: String, default: 'application/pdf' }, // pdf, imagem, xml
        urlArquivo: { type: String, default: '' }, // base64 data url ou storage link
        valorNf: { type: Number, default: 0 },
        observacao: { type: String, default: '' },
        enviadoPor: { type: String, default: '' },
        enviadoEm: { type: Date, default: Date.now },
      },
    ],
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
    pagamentoStatus: {
      type: String,
      enum: ['aguardando_nf', 'a_receber', 'recebido'],
      default: 'aguardando_nf',
      index: true,
    },
    dataPrevisaoRecebimento: {
      type: Date,
      default: null,
      index: true,
    },
    dataRecebimento: {
      type: Date,
      default: null,
    },
    observacaoPagamento: {
      type: String,
      default: '',
      trim: true,
    },
    historicoFluxo: [
      {
        etapa: { type: String, default: '' },
        statusLabel: { type: String, default: '' },
        usuario: { type: String, default: '' },
        cargo: { type: String, default: '' },
        observacao: { type: String, default: '' },
        data: { type: Date, default: Date.now },
      },
    ],
    data: {
      type: Date,
      default: Date.now,
      index: true,
    },
    origemCadastro: {
      type: String,
      enum: ['manual', 'foto_ocr', 'importacao_lote'],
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
        compressed: { type: Boolean, default: false },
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
