const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const bcrypt = require('bcryptjs');
const mongoose = require('mongoose');
const User = require('../models/User');
const Service = require('../models/Service');
const Certificate = require('../models/Certificate');
const Expense = require('../models/Expense');
const SystemSettings = require('../models/SystemSettings');

const DATA_DIR = path.resolve(__dirname, '..', 'data');
const LOCAL_DB_FILE = path.join(DATA_DIR, 'local-db.json');

let mongoConnected = false;
let mongoError = null;
let initialized = false;
let connectingPromise = null;
let lastConnectAttempt = 0;
let eventsBound = false;

const DAY_MS = 24 * 60 * 60 * 1000;

function bindMongooseEvents() {
  if (eventsBound) return;
  eventsBound = true;

  mongoose.connection.on('connected', () => {
    mongoConnected = true;
    mongoError = null;
    console.log('[DB] Conexão MongoDB ativa.');
  });

  mongoose.connection.on('reconnected', () => {
    mongoConnected = true;
    mongoError = null;
    console.log('[DB] MongoDB reconectado automaticamente.');
  });

  mongoose.connection.on('disconnected', () => {
    mongoConnected = false;
    console.warn('[DB] MongoDB desconectado — aguardando reconexão automática.');
  });

  // Essencial: evita que erro de socket no EventEmitter derrube o processo Node no Render
  mongoose.connection.on('error', (err) => {
    mongoError = err?.message || String(err);
    console.error('[DB] Erro na conexão MongoDB (tratado sem queda):', mongoError);
  });
}

function isMongoReady() {
  return mongoConnected && mongoose.connection.readyState === 1;
}

function getDefaultCatalogClone() {
  return (SystemSettings.DEFAULT_SERVICE_CATALOG || []).map((item) => ({ ...item }));
}

function parseSafeRecordDate(val, fallback = new Date()) {
  if (!val) return fallback;
  if (val instanceof Date && !Number.isNaN(val.getTime())) return val;
  const s = String(val).trim();
  const brMatch = s.match(/^(\d{1,2})[\/\-](\d{1,2})[\/\-](\d{4})$/);
  if (brMatch) {
    const [, dd, mm, yyyy] = brMatch;
    const d = new Date(`${yyyy}-${mm.padStart(2, '0')}-${dd.padStart(2, '0')}T12:00:00.000Z`);
    if (!Number.isNaN(d.getTime())) return d;
  }
  const isoDateOnly = s.match(/^(\d{4})[\/\-](\d{1,2})[\/\-](\d{1,2})$/);
  if (isoDateOnly) {
    const [, yyyy, mm, dd] = isoDateOnly;
    const d = new Date(`${yyyy}-${mm.padStart(2, '0')}-${dd.padStart(2, '0')}T12:00:00.000Z`);
    if (!Number.isNaN(d.getTime())) return d;
  }
  const parsed = new Date(s);
  return Number.isNaN(parsed.getTime()) ? fallback : parsed;
}

function readLocalFile() {
  try {
    if (!fs.existsSync(DATA_DIR)) {
      fs.mkdirSync(DATA_DIR, { recursive: true });
    }
    if (!fs.existsSync(LOCAL_DB_FILE)) {
      const initial = {
        users: [],
        services: [],
        certificates: [],
        expenses: [],
        settings: {
          allowAccountantCertificate: false,
          defaultPaymentDays: 15,
          serviceCatalog: getDefaultCatalogClone(),
          fixedExpenses: [],
        },
      };
      fs.writeFileSync(LOCAL_DB_FILE, JSON.stringify(initial, null, 2), 'utf8');
      return initial;
    }
    const parsed = JSON.parse(fs.readFileSync(LOCAL_DB_FILE, 'utf8'));
    if (!Array.isArray(parsed.users)) parsed.users = [];
    if (!Array.isArray(parsed.services)) parsed.services = [];
    if (!Array.isArray(parsed.certificates)) parsed.certificates = [];
    if (!Array.isArray(parsed.expenses)) parsed.expenses = [];
    if (!parsed.settings) {
      parsed.settings = {
        allowAccountantCertificate: false,
        defaultPaymentDays: 15,
        serviceCatalog: getDefaultCatalogClone(),
        fixedExpenses: [],
      };
    } else {
      if (!Array.isArray(parsed.settings.serviceCatalog)) {
        parsed.settings.serviceCatalog = getDefaultCatalogClone();
      }
      if (!Array.isArray(parsed.settings.fixedExpenses)) {
        parsed.settings.fixedExpenses = [];
      }
    }
    return parsed;
  } catch (_err) {
    return {
      users: [],
      services: [],
      certificates: [],
      expenses: [],
      settings: {
        allowAccountantCertificate: false,
        defaultPaymentDays: 15,
        serviceCatalog: getDefaultCatalogClone(),
        fixedExpenses: [],
      },
    };
  }
}

function writeLocalFile(data) {
  try {
    if (!fs.existsSync(DATA_DIR)) {
      fs.mkdirSync(DATA_DIR, { recursive: true });
    }
    fs.writeFileSync(LOCAL_DB_FILE, JSON.stringify(data, null, 2), 'utf8');
  } catch (err) {
    console.warn('[DB] Aviso ao gravar fallback local:', err.message);
  }
}

function normalizeDoc(doc) {
  if (!doc) return null;
  const plain = doc.toObject ? doc.toObject() : { ...doc };
  plain.id = String(plain._id || plain.id);
  plain._id = plain.id;
  return plain;
}

function enrichServiceDoc(doc, { stripMedia = false } = {}) {
  const plain = normalizeDoc(doc);
  if (!plain) return null;

  // Normaliza workflowStatus legado
  const validWorkflows = [
    'em_servico',
    'finalizado_aguardando_liberacao',
    'liberado_faturamento',
    'com_contador',
    'nota_emitida',
    'concluido_enviado',
  ];
  if (!plain.workflowStatus || !validWorkflows.includes(plain.workflowStatus)) {
    plain.workflowStatus = plain.nfEmitida ? 'nota_emitida' : 'em_servico';
  }

  const statusLabelMap = {
    em_servico: 'Em Serviço',
    finalizado_aguardando_liberacao: 'Finalizado (Aguardando Liberação)',
    liberado_faturamento: 'Liberado para Faturamento',
    com_contador: 'Em Faturamento / Com Contador',
    nota_emitida: 'Nota Emitida (Aguardando Envio)',
    concluido_enviado: 'Concluído / Enviado',
  };
  if (!plain.status || plain.status === 'Não Lançado' || plain.status === 'Lançado') {
    plain.status = statusLabelMap[plain.workflowStatus] || 'Em Serviço';
  }

  // Regra financeira D+15 automática para notas emitidas
  if (plain.nfEmitida) {
    const baseDateRaw =
      plain.dataEmissaoNf ||
      (Array.isArray(plain.notasFiscais) && plain.notasFiscais[0]?.enviadoEm) ||
      plain.data ||
      plain.createdAt ||
      new Date();
    const baseTime = new Date(baseDateRaw).getTime() || Date.now();
    if (!plain.dataPrevisaoRecebimento) {
      plain.dataPrevisaoRecebimento = new Date(baseTime + 15 * DAY_MS).toISOString();
    }
    if (plain.pagamentoStatus === 'recebido' || plain.dataRecebimento) {
      plain.pagamentoStatus = 'recebido';
    } else {
      plain.pagamentoStatus = 'a_receber';
    }
  } else if (plain.pagamentoStatus !== 'recebido') {
    plain.pagamentoStatus = 'aguardando_nf';
  }

  if (stripMedia) {
    delete plain.fotoPreview;
    if (Array.isArray(plain.fotosCaminhao)) {
      plain.fotosCaminhao = plain.fotosCaminhao.map((f) => ({
        id: f.id || String(f._id || ''),
        tipo: f.tipo || 'geral',
        legenda: f.legenda || '',
        compressed: Boolean(f.compressed),
        data: f.data,
      }));
    }
    if (Array.isArray(plain.notasFiscais)) {
      plain.notasFiscais = plain.notasFiscais.map((nf) => ({
        id: nf.id || String(nf._id || ''),
        numeroNf: nf.numeroNf || '',
        nomeArquivo: nf.nomeArquivo || '',
        tipoArquivo: nf.tipoArquivo || 'application/pdf',
        valorNf: nf.valorNf || 0,
        observacao: nf.observacao || '',
        enviadoPor: nf.enviadoPor || '',
        enviadoEm: nf.enviadoEm,
      }));
    }
  }

  return plain;
}

async function seedAdminUser() {
  const adminEmail = (process.env.ADMIN_EMAIL || '').toLowerCase().trim();
  const adminName = process.env.ADMIN_NAME || 'Administrador';
  const initialPassword = process.env.ADMIN_INITIAL_PASSWORD;

  if (!adminEmail || !initialPassword) {
    return;
  }

  try {
    const existing = await store.findUserByEmail(adminEmail);
    if (!existing) {
      const passwordHash = await bcrypt.hash(initialPassword, 10);
      await store.createUser({
        name: adminName,
        email: adminEmail,
        passwordHash,
        role: 'admin',
        active: true,
        createdBy: 'system',
      });
      console.log(`[DB] Usuário administrador configurado: ${adminEmail}`);
    } else if (existing.role !== 'admin') {
      await store.updateUser(existing.id, { role: 'admin', active: true });
    }
  } catch (err) {
    console.warn('[DB] Aviso ao verificar seed admin:', err.message);
  }
}

async function tryConnectMongo() {
  const uri = (process.env.MONGODB_URI || '').trim();
  if (!uri) return false;
  if (isMongoReady()) return true;
  if (connectingPromise) return connectingPromise;

  const now = Date.now();
  // Evita tempestade de tentativas se a rede estiver oscilando (cooldown de 15s)
  if (initialized && now - lastConnectAttempt < 15000) {
    return false;
  }
  lastConnectAttempt = now;

  bindMongooseEvents();
  const dbName = (process.env.MONGODB_DB_NAME || 'krr_reparacoes').trim();

  connectingPromise = mongoose
    .connect(uri, {
      dbName,
      maxPoolSize: 10,
      serverSelectionTimeoutMS: 12000,
      socketTimeoutMS: 45000,
      heartbeatFrequencyMS: 10000,
    })
    .then(async () => {
      mongoConnected = true;
      mongoError = null;
      console.log(`[DB] Conectado ao MongoDB com sucesso! (Database isolada: ${dbName})`);
      await seedAdminUser();
      return true;
    })
    .catch((err) => {
      mongoConnected = false;
      mongoError = err.message;
      console.warn(
        `[DB] Falha temporária ao conectar ao MongoDB (${err.message}). Tentará reconectar automaticamente.`
      );
      return false;
    })
    .finally(() => {
      connectingPromise = null;
    });

  return connectingPromise;
}

async function initDatabase() {
  const uri = (process.env.MONGODB_URI || '').trim();
  if (uri) {
    if (!isMongoReady()) {
      await tryConnectMongo();
    }
  } else if (!initialized) {
    mongoConnected = false;
    console.log(
      '[DB] MONGODB_URI não configurada — operando com armazenamento local temporário.'
    );
  }

  if (!initialized) {
    await seedAdminUser();
    initialized = true;
  }
  return getDbStatus();
}

function getDbStatus() {
  const uriConfigured = Boolean((process.env.MONGODB_URI || '').trim());
  const ready = isMongoReady();
  return {
    mode: ready ? 'mongodb' : 'local_fallback',
    mongoConnected: ready,
    uriConfigured,
    mongoError,
    adminConfigured: Boolean(process.env.ADMIN_EMAIL),
  };
}

const store = {
  // SETTINGS
  async getSettings() {
    if (isMongoReady()) {
      let doc = await SystemSettings.findOne({ key: 'global' }).lean();
      if (!doc) {
        doc = await SystemSettings.create({
          key: 'global',
          allowAccountantCertificate: false,
          defaultPaymentDays: 15,
          serviceCatalog: getDefaultCatalogClone(),
          fixedExpenses: [],
        });
        doc = doc.toObject ? doc.toObject() : doc;
      }
      return {
        allowAccountantCertificate: Boolean(doc.allowAccountantCertificate),
        defaultPaymentDays: Number(doc.defaultPaymentDays) || 15,
        serviceCatalog: Array.isArray(doc.serviceCatalog)
          ? doc.serviceCatalog
          : getDefaultCatalogClone(),
        fixedExpenses: Array.isArray(doc.fixedExpenses) ? doc.fixedExpenses : [],
        updatedBy: doc.updatedBy || '',
      };
    }
    const db = readLocalFile();
    return {
      allowAccountantCertificate: Boolean(db.settings?.allowAccountantCertificate),
      defaultPaymentDays: Number(db.settings?.defaultPaymentDays) || 15,
      serviceCatalog: Array.isArray(db.settings?.serviceCatalog)
        ? db.settings.serviceCatalog
        : getDefaultCatalogClone(),
      fixedExpenses: Array.isArray(db.settings?.fixedExpenses)
        ? db.settings.fixedExpenses
        : [],
      updatedBy: db.settings?.updatedBy || '',
    };
  },

  async updateSettings(updates = {}) {
    const patch = {};
    if (updates.allowAccountantCertificate !== undefined) {
      patch.allowAccountantCertificate = Boolean(updates.allowAccountantCertificate);
    }
    if (updates.defaultPaymentDays !== undefined) {
      patch.defaultPaymentDays = Math.max(0, Number(updates.defaultPaymentDays) || 15);
    }
    if (Array.isArray(updates.serviceCatalog)) {
      patch.serviceCatalog = updates.serviceCatalog.map((item, idx) => ({
        id: String(item.id || `cat-${Date.now()}-${idx}`),
        nome: String(item.nome || '').trim(),
        valorPadrao: Math.max(0, Number(item.valorPadrao) || 0),
        ativo: item.ativo !== undefined ? Boolean(item.ativo) : true,
      }));
    }
    if (Array.isArray(updates.fixedExpenses)) {
      patch.fixedExpenses = updates.fixedExpenses.map((item, idx) => ({
        id: String(item.id || `fix-${Date.now()}-${idx}`),
        descricao: String(item.descricao || '').trim(),
        categoria: String(item.categoria || 'Impostos / Contabilidade').trim(),
        valor: Math.max(0, Number(item.valor) || 0),
        diaVencimento: Math.min(31, Math.max(1, Number(item.diaVencimento) || 10)),
        fornecedor: String(item.fornecedor || '').trim(),
        ativo: item.ativo !== undefined ? Boolean(item.ativo) : true,
      }));
    }
    if (updates.updatedBy !== undefined) {
      patch.updatedBy = String(updates.updatedBy || '');
    }

    if (isMongoReady()) {
      const updated = await SystemSettings.findOneAndUpdate(
        { key: 'global' },
        { $set: { key: 'global', ...patch } },
        { upsert: true, new: true }
      ).lean();
      return {
        allowAccountantCertificate: Boolean(updated.allowAccountantCertificate),
        defaultPaymentDays: Number(updated.defaultPaymentDays) || 15,
        serviceCatalog: Array.isArray(updated.serviceCatalog)
          ? updated.serviceCatalog
          : getDefaultCatalogClone(),
        fixedExpenses: Array.isArray(updated.fixedExpenses) ? updated.fixedExpenses : [],
        updatedBy: updated.updatedBy || '',
      };
    }

    const db = readLocalFile();
    db.settings = { ...(db.settings || {}), ...patch };
    writeLocalFile(db);
    return {
      allowAccountantCertificate: Boolean(db.settings.allowAccountantCertificate),
      defaultPaymentDays: Number(db.settings.defaultPaymentDays) || 15,
      serviceCatalog: Array.isArray(db.settings.serviceCatalog)
        ? db.settings.serviceCatalog
        : getDefaultCatalogClone(),
      fixedExpenses: Array.isArray(db.settings.fixedExpenses)
        ? db.settings.fixedExpenses
        : [],
      updatedBy: db.settings.updatedBy || '',
    };
  },

  // USERS
  async findUserByEmail(email) {
    const normalized = String(email || '').toLowerCase().trim();
    if (isMongoReady()) {
      const doc = await User.findOne({ email: normalized });
      return normalizeDoc(doc);
    }
    const db = readLocalFile();
    return normalizeDoc(db.users.find((u) => u.email === normalized) || null);
  },

  async findUserById(id) {
    if (isMongoReady()) {
      if (!mongoose.Types.ObjectId.isValid(id)) return null;
      const doc = await User.findById(id);
      return normalizeDoc(doc);
    }
    const db = readLocalFile();
    return normalizeDoc(db.users.find((u) => String(u._id || u.id) === String(id)) || null);
  },

  async listUsers() {
    if (isMongoReady()) {
      const docs = await User.find({}).sort({ createdAt: -1 });
      return docs.map(normalizeDoc);
    }
    const db = readLocalFile();
    return db.users
      .slice()
      .sort((a, b) => new Date(b.createdAt || 0) - new Date(a.createdAt || 0))
      .map(normalizeDoc);
  },

  async listAccountants() {
    if (isMongoReady()) {
      const docs = await User.find({ role: 'accountant' }).sort({ createdAt: -1 });
      return docs.map(normalizeDoc);
    }
    const db = readLocalFile();
    return db.users
      .filter((u) => u.role === 'accountant')
      .sort((a, b) => new Date(b.createdAt || 0) - new Date(a.createdAt || 0))
      .map(normalizeDoc);
  },

  async createUser(userData) {
    if (isMongoReady()) {
      const created = await User.create(userData);
      return normalizeDoc(created);
    }
    const db = readLocalFile();
    const now = new Date().toISOString();
    const newUser = {
      _id: crypto.randomUUID(),
      ...userData,
      email: String(userData.email).toLowerCase().trim(),
      active: userData.active !== undefined ? userData.active : true,
      createdAt: now,
      updatedAt: now,
    };
    db.users.push(newUser);
    writeLocalFile(db);
    return normalizeDoc(newUser);
  },

  async updateUser(id, updates) {
    if (isMongoReady()) {
      if (!mongoose.Types.ObjectId.isValid(id)) return null;
      const updated = await User.findByIdAndUpdate(id, { $set: updates }, { new: true });
      return normalizeDoc(updated);
    }
    const db = readLocalFile();
    const idx = db.users.findIndex((u) => String(u._id || u.id) === String(id));
    if (idx === -1) return null;
    db.users[idx] = {
      ...db.users[idx],
      ...updates,
      updatedAt: new Date().toISOString(),
    };
    writeLocalFile(db);
    return normalizeDoc(db.users[idx]);
  },

  async deleteUser(id) {
    if (isMongoReady()) {
      if (!mongoose.Types.ObjectId.isValid(id)) return false;
      const res = await User.findByIdAndDelete(id);
      return Boolean(res);
    }
    const db = readLocalFile();
    const before = db.users.length;
    db.users = db.users.filter((u) => String(u._id || u.id) !== String(id));
    writeLocalFile(db);
    return db.users.length < before;
  },

  // SERVICES (separando arquivos pesados da listagem principal para alta performance e baixo uso de RAM)
  async listServices({ includeHeavyMedia = false } = {}) {
    if (isMongoReady()) {
      const query = Service.find({}).sort({ data: -1, createdAt: -1 });
      if (!includeHeavyMedia) {
        query.select('-fotoPreview -fotosCaminhao.url -notasFiscais.urlArquivo');
      }
      const docs = await query.lean();
      return docs.map((d) => enrichServiceDoc(d, { stripMedia: !includeHeavyMedia }));
    }
    const db = readLocalFile();
    return db.services
      .slice()
      .sort((a, b) => new Date(b.data || 0) - new Date(a.data || 0))
      .map((d) => enrichServiceDoc(d, { stripMedia: !includeHeavyMedia }));
  },

  async findServiceById(id, { stripMedia = false } = {}) {
    if (isMongoReady()) {
      if (!mongoose.Types.ObjectId.isValid(id)) return null;
      const query = Service.findById(id);
      if (stripMedia) {
        query.select('-fotoPreview -fotosCaminhao.url -notasFiscais.urlArquivo');
      }
      const doc = await query.lean();
      return enrichServiceDoc(doc, { stripMedia });
    }
    const db = readLocalFile();
    const found =
      db.services.find(
        (s) => String(s._id || s.id) === String(id) || String(s.data) === String(id)
      ) || null;
    return enrichServiceDoc(found, { stripMedia });
  },

  async getServicePhotos(id) {
    if (isMongoReady()) {
      if (!mongoose.Types.ObjectId.isValid(id)) return null;
      const doc = await Service.findById(id).select('fotoPreview fotosCaminhao').lean();
      if (!doc) return null;
      return {
        id: String(doc._id),
        fotoPreview: doc.fotoPreview || '',
        fotosCaminhao: Array.isArray(doc.fotosCaminhao) ? doc.fotosCaminhao : [],
      };
    }
    const full = await this.findServiceById(id, { stripMedia: false });
    if (!full) return null;
    return {
      id: full.id,
      fotoPreview: full.fotoPreview || '',
      fotosCaminhao: Array.isArray(full.fotosCaminhao) ? full.fotosCaminhao : [],
    };
  },

  async getServiceInvoiceFile(id, invoiceId) {
    const full = await this.findServiceById(id, { stripMedia: false });
    if (!full || !Array.isArray(full.notasFiscais)) return null;
    return (
      full.notasFiscais.find(
        (inv) => String(inv.id || inv._id) === String(invoiceId)
      ) || null
    );
  },

  async createService(serviceData) {
    const ssValue = String(serviceData.ss || serviceData.ordem || '').trim();
    const numValor =
      serviceData.valor === '' || serviceData.valor === null || serviceData.valor === undefined
        ? 0
        : Number(serviceData.valor) || 0;
    const valorPendente =
      serviceData.valorPendente !== undefined ? Boolean(serviceData.valorPendente) : numValor <= 0;

    const textoServico = String(
      serviceData.servicoRealizado || serviceData.descricao || ''
    ).trim();

    const nfEmitida = Boolean(serviceData.nfEmitida);
    const dataEmissaoNf = serviceData.dataEmissaoNf
      ? new Date(serviceData.dataEmissaoNf)
      : nfEmitida
      ? new Date()
      : null;

    const dataPrevisaoRecebimento = serviceData.dataPrevisaoRecebimento
      ? new Date(serviceData.dataPrevisaoRecebimento)
      : dataEmissaoNf
      ? new Date(dataEmissaoNf.getTime() + 15 * DAY_MS)
      : null;

    const pagamentoStatus =
      serviceData.pagamentoStatus ||
      (nfEmitida ? 'a_receber' : 'aguardando_nf');

    const payload = {
      ss: ssValue,
      ordem: ssValue,
      chassi: String(serviceData.chassi || '').trim(),
      placa: String(serviceData.placa || '').toUpperCase().trim(),
      modelo: String(serviceData.modelo || '').trim(),
      vin: String(serviceData.vin || '').toUpperCase().trim(),
      cliente: String(serviceData.cliente || '').trim(),
      cnpjCliente: String(serviceData.cnpjCliente || '').trim(),
      descricao: textoServico,
      servicoRealizado: textoServico,
      valor: numValor,
      valorPendente,
      status: serviceData.status || 'Em Serviço',
      workflowStatus: serviceData.workflowStatus || 'em_servico',
      liberadoPor: serviceData.liberadoPor || '',
      dataLiberacao: serviceData.dataLiberacao || null,
      enviadoResponsavelPor: serviceData.enviadoResponsavelPor || '',
      dataEnvioResponsavel: serviceData.dataEnvioResponsavel || null,
      notasFiscais: Array.isArray(serviceData.notasFiscais) ? serviceData.notasFiscais : [],
      nfEmitida,
      numeroNf: String(serviceData.numeroNf || '').trim(),
      dataEmissaoNf,
      pagamentoStatus,
      dataPrevisaoRecebimento,
      dataRecebimento: serviceData.dataRecebimento ? new Date(serviceData.dataRecebimento) : null,
      observacaoPagamento: String(serviceData.observacaoPagamento || '').trim(),
      historicoFluxo: Array.isArray(serviceData.historicoFluxo) ? serviceData.historicoFluxo : [],
      data: serviceData.data ? new Date(serviceData.data) : new Date(),
      origemCadastro: serviceData.origemCadastro || 'manual',
      fotoPreview: serviceData.fotoPreview || '',
      fotosCaminhao: Array.isArray(serviceData.fotosCaminhao) ? serviceData.fotosCaminhao : [],
      createdBy: serviceData.createdBy || '',
    };

    if (isMongoReady()) {
      const created = await Service.create(payload);
      return enrichServiceDoc(created, { stripMedia: true });
    }
    const db = readLocalFile();
    const now = new Date().toISOString();
    const newSvc = {
      _id: crypto.randomUUID(),
      ...payload,
      data: payload.data.toISOString(),
      createdAt: now,
      updatedAt: now,
    };
    db.services.push(newSvc);
    writeLocalFile(db);
    return enrichServiceDoc(newSvc, { stripMedia: true });
  },

  async updateService(id, updates, { stripMedia = true } = {}) {
    const patch = { ...updates };
    if (patch.ss !== undefined && patch.ordem === undefined) patch.ordem = patch.ss;
    if (patch.ordem !== undefined && patch.ss === undefined) patch.ss = patch.ordem;
    if (patch.servicoRealizado !== undefined && patch.descricao === undefined) {
      patch.descricao = patch.servicoRealizado;
    }
    if (patch.descricao !== undefined && patch.servicoRealizado === undefined) {
      patch.servicoRealizado = patch.descricao;
    }

    if (isMongoReady()) {
      if (!mongoose.Types.ObjectId.isValid(id)) return null;
      const query = Service.findByIdAndUpdate(id, { $set: patch }, { new: true });
      if (stripMedia) {
        query.select('-fotoPreview -fotosCaminhao.url -notasFiscais.urlArquivo');
      }
      const updated = await query.lean();
      return enrichServiceDoc(updated, { stripMedia });
    }
    const db = readLocalFile();
    const idx = db.services.findIndex(
      (s) => String(s._id || s.id) === String(id) || String(s.data) === String(id)
    );
    if (idx === -1) return null;
    db.services[idx] = {
      ...db.services[idx],
      ...patch,
      updatedAt: new Date().toISOString(),
    };
    writeLocalFile(db);
    return enrichServiceDoc(db.services[idx], { stripMedia });
  },

  async deleteService(id) {
    if (isMongoReady()) {
      if (!mongoose.Types.ObjectId.isValid(id)) return false;
      const res = await Service.findByIdAndDelete(id);
      return Boolean(res);
    }
    const db = readLocalFile();
    const before = db.services.length;
    db.services = db.services.filter(
      (s) => String(s._id || s.id) !== String(id) && String(s.data) !== String(id)
    );
    writeLocalFile(db);
    return db.services.length < before;
  },

  // EXPENSES (GASTOS DA EMPRESA)
  async listExpenses() {
    if (isMongoReady()) {
      const docs = await Expense.find({}).sort({ data: -1, createdAt: -1 }).lean();
      return docs.map(normalizeDoc);
    }
    const db = readLocalFile();
    return db.expenses
      .slice()
      .sort((a, b) => new Date(b.data || 0) - new Date(a.data || 0))
      .map(normalizeDoc);
  },

  async createExpense(data) {
    const parsedDate = parseSafeRecordDate(data.data, new Date());
    const payload = {
      descricao: String(data.descricao || '').trim(),
      categoria: String(data.categoria || 'Peças / Insumos').trim(),
      valor: Math.max(0, Number(data.valor) || 0),
      data: parsedDate,
      statusPagamento: data.statusPagamento === 'pendente' ? 'pendente' : 'pago',
      fornecedor: String(data.fornecedor || '').trim(),
      observacao: String(data.observacao || '').trim(),
      isFixa: Boolean(data.isFixa),
      fixedTemplateId: String(data.fixedTemplateId || '').trim(),
      competenciaMes: String(data.competenciaMes || '').trim(),
      createdBy: String(data.createdBy || ''),
    };

    if (isMongoReady()) {
      const created = await Expense.create(payload);
      return normalizeDoc(created);
    }
    const db = readLocalFile();
    const now = new Date().toISOString();
    const item = {
      _id: crypto.randomUUID(),
      ...payload,
      data: payload.data.toISOString(),
      createdAt: now,
      updatedAt: now,
    };
    db.expenses.push(item);
    writeLocalFile(db);
    return normalizeDoc(item);
  },

  async updateExpense(id, updates) {
    const patch = { ...updates };
    if (patch.valor !== undefined) patch.valor = Math.max(0, Number(patch.valor) || 0);
    if (patch.data !== undefined) patch.data = parseSafeRecordDate(patch.data, new Date());

    if (isMongoReady()) {
      if (!mongoose.Types.ObjectId.isValid(id)) return null;
      const updated = await Expense.findByIdAndUpdate(id, { $set: patch }, { new: true }).lean();
      return normalizeDoc(updated);
    }
    const db = readLocalFile();
    const idx = db.expenses.findIndex((e) => String(e._id || e.id) === String(id));
    if (idx === -1) return null;
    db.expenses[idx] = {
      ...db.expenses[idx],
      ...patch,
      updatedAt: new Date().toISOString(),
    };
    writeLocalFile(db);
    return normalizeDoc(db.expenses[idx]);
  },

  async deleteExpense(id) {
    if (isMongoReady()) {
      if (!mongoose.Types.ObjectId.isValid(id)) return false;
      const res = await Expense.findByIdAndDelete(id);
      return Boolean(res);
    }
    const db = readLocalFile();
    const before = db.expenses.length;
    db.expenses = db.expenses.filter((e) => String(e._id || e.id) !== String(id));
    writeLocalFile(db);
    return db.expenses.length < before;
  },

  // DIGITAL CERTIFICATE
  async getActiveCertificate() {
    if (isMongoReady()) {
      const doc = await Certificate.findOne({}).sort({ createdAt: -1 });
      return normalizeDoc(doc);
    }
    const db = readLocalFile();
    if (!db.certificates || db.certificates.length === 0) return null;
    return normalizeDoc(db.certificates[db.certificates.length - 1]);
  },

  async saveCertificate(certData) {
    if (isMongoReady()) {
      await Certificate.deleteMany({});
      const created = await Certificate.create(certData);
      return normalizeDoc(created);
    }
    const db = readLocalFile();
    const now = new Date().toISOString();
    const cert = {
      _id: crypto.randomUUID(),
      ...certData,
      createdAt: now,
      updatedAt: now,
    };
    db.certificates = [cert];
    writeLocalFile(db);
    return normalizeDoc(cert);
  },

  async deleteCertificate() {
    if (isMongoReady()) {
      await Certificate.deleteMany({});
      return true;
    }
    const db = readLocalFile();
    db.certificates = [];
    writeLocalFile(db);
    return true;
  },
};

module.exports = {
  initDatabase,
  tryConnectMongo,
  getDbStatus,
  store,
};
