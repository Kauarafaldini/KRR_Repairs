const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const bcrypt = require('bcryptjs');
const mongoose = require('mongoose');
const User = require('../models/User');
const Service = require('../models/Service');
const Certificate = require('../models/Certificate');

const DATA_DIR = path.resolve(__dirname, '..', 'data');
const LOCAL_DB_FILE = path.join(DATA_DIR, 'local-db.json');

let mongoConnected = false;
let mongoError = null;
let initialized = false;

function readLocalFile() {
  try {
    if (!fs.existsSync(DATA_DIR)) {
      fs.mkdirSync(DATA_DIR, { recursive: true });
    }
    if (!fs.existsSync(LOCAL_DB_FILE)) {
      const initial = { users: [], services: [], certificates: [] };
      fs.writeFileSync(LOCAL_DB_FILE, JSON.stringify(initial, null, 2), 'utf8');
      return initial;
    }
    return JSON.parse(fs.readFileSync(LOCAL_DB_FILE, 'utf8'));
  } catch (err) {
    return { users: [], services: [], certificates: [] };
  }
}

function writeLocalFile(data) {
  if (!fs.existsSync(DATA_DIR)) {
    fs.mkdirSync(DATA_DIR, { recursive: true });
  }
  fs.writeFileSync(LOCAL_DB_FILE, JSON.stringify(data, null, 2), 'utf8');
}

function normalizeDoc(doc) {
  if (!doc) return null;
  const plain = doc.toObject ? doc.toObject() : { ...doc };
  plain.id = String(plain._id || plain.id);
  plain._id = plain.id;
  return plain;
}

async function seedAdminUser() {
  const adminEmail = (process.env.ADMIN_EMAIL || '').toLowerCase().trim();
  const adminName = process.env.ADMIN_NAME || 'Administrador';
  const initialPassword = process.env.ADMIN_INITIAL_PASSWORD;

  if (!adminEmail || !initialPassword) {
    return;
  }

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
}

async function initDatabase() {
  if (initialized) return getDbStatus();

  const uri = (process.env.MONGODB_URI || '').trim();
  const dbName = (process.env.MONGODB_DB_NAME || 'krr_reparacoes').trim();
  if (uri) {
    try {
      await mongoose.connect(uri, {
        dbName,
        serverSelectionTimeoutMS: 10000,
      });
      mongoConnected = true;
      mongoError = null;
      console.log(`[DB] Conectado ao MongoDB com sucesso! (Database isolada: ${dbName})`);
    } catch (err) {
      mongoConnected = false;
      mongoError = err.message;
      console.warn(
        `[DB] Falha ao conectar ao MongoDB (${err.message}). Usando armazenamento local temporário.`
      );
    }
  } else {
    mongoConnected = false;
    console.log(
      '[DB] MONGODB_URI ainda não preenchida no .env — usando banco local temporário pronto para migração.'
    );
  }

  await seedAdminUser();
  initialized = true;
  return getDbStatus();
}

function getDbStatus() {
  const uriConfigured = Boolean((process.env.MONGODB_URI || '').trim());
  return {
    mode: mongoConnected ? 'mongodb' : 'local_fallback',
    mongoConnected,
    uriConfigured,
    mongoError,
    adminConfigured: Boolean(process.env.ADMIN_EMAIL),
  };
}

const store = {
  // USERS
  async findUserByEmail(email) {
    const normalized = String(email || '').toLowerCase().trim();
    if (mongoConnected) {
      const doc = await User.findOne({ email: normalized });
      return normalizeDoc(doc);
    }
    const db = readLocalFile();
    return normalizeDoc(db.users.find((u) => u.email === normalized) || null);
  },

  async findUserById(id) {
    if (mongoConnected) {
      if (!mongoose.Types.ObjectId.isValid(id)) return null;
      const doc = await User.findById(id);
      return normalizeDoc(doc);
    }
    const db = readLocalFile();
    return normalizeDoc(db.users.find((u) => String(u._id || u.id) === String(id)) || null);
  },

  async listUsers() {
    if (mongoConnected) {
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
    if (mongoConnected) {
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
    if (mongoConnected) {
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
    if (mongoConnected) {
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
    if (mongoConnected) {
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

  // SERVICES
  async listServices() {
    if (mongoConnected) {
      const docs = await Service.find({}).sort({ data: -1, createdAt: -1 });
      return docs.map(normalizeDoc);
    }
    const db = readLocalFile();
    return db.services
      .slice()
      .sort((a, b) => new Date(b.data || 0) - new Date(a.data || 0))
      .map(normalizeDoc);
  },

  async findServiceById(id) {
    if (mongoConnected) {
      if (!mongoose.Types.ObjectId.isValid(id)) return null;
      const doc = await Service.findById(id);
      return normalizeDoc(doc);
    }
    const db = readLocalFile();
    return normalizeDoc(
      db.services.find(
        (s) => String(s._id || s.id) === String(id) || String(s.data) === String(id)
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
      nfEmitida: Boolean(serviceData.nfEmitida),
      numeroNf: String(serviceData.numeroNf || '').trim(),
      dataEmissaoNf: serviceData.dataEmissaoNf || null,
      data: serviceData.data ? new Date(serviceData.data) : new Date(),
      origemCadastro: serviceData.origemCadastro || 'manual',
      fotoPreview: serviceData.fotoPreview || '',
      fotosCaminhao: Array.isArray(serviceData.fotosCaminhao) ? serviceData.fotosCaminhao : [],
      createdBy: serviceData.createdBy || '',
    };

    if (mongoConnected) {
      const created = await Service.create(payload);
      return normalizeDoc(created);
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
    return normalizeDoc(newSvc);
  },

  async updateService(id, updates) {
    const patch = { ...updates };
    if (patch.ss !== undefined && patch.ordem === undefined) patch.ordem = patch.ss;
    if (patch.ordem !== undefined && patch.ss === undefined) patch.ss = patch.ordem;
    if (patch.servicoRealizado !== undefined && patch.descricao === undefined) {
      patch.descricao = patch.servicoRealizado;
    }
    if (patch.descricao !== undefined && patch.servicoRealizado === undefined) {
      patch.servicoRealizado = patch.descricao;
    }

    if (mongoConnected) {
      if (!mongoose.Types.ObjectId.isValid(id)) return null;
      const updated = await Service.findByIdAndUpdate(id, { $set: patch }, { new: true });
      return normalizeDoc(updated);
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
    return normalizeDoc(db.services[idx]);
  },

  async deleteService(id) {
    if (mongoConnected) {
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

  // DIGITAL CERTIFICATE
  async getActiveCertificate() {
    if (mongoConnected) {
      const doc = await Certificate.findOne({}).sort({ createdAt: -1 });
      return normalizeDoc(doc);
    }
    const db = readLocalFile();
    if (!db.certificates || db.certificates.length === 0) return null;
    return normalizeDoc(db.certificates[db.certificates.length - 1]);
  },

  async saveCertificate(certData) {
    if (mongoConnected) {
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
    if (mongoConnected) {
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
  getDbStatus,
  store,
};
