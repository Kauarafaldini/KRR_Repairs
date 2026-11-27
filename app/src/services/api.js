import { Platform } from 'react-native';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { parseSolicitacaoServico } from '../utils/ssParser';

const TOKEN_KEY = '@krr_auth_token';
const API_BASE_URL_KEY = '@krr_api_base_url';
const OFFLINE_USERS_KEY = '@krr_offline_users';
const OFFLINE_SERVICES_KEY = '@krr_services';
const OFFLINE_CERT_KEY = '@krr_offline_cert';

// Na web usa o servidor integrado na mesma origem (/api); no Android usa a URL configurada (Render) ou 10.0.2.2:4000
const DEFAULT_BASE_URL =
  Platform.OS === 'web' ? '/api' : 'http://10.0.2.2:4000/api';

let authToken = null;
let cachedBaseUrl = null;

export async function getApiBaseUrl() {
  if (Platform.OS === 'web') return DEFAULT_BASE_URL;
  if (cachedBaseUrl) return cachedBaseUrl;
  const saved = await AsyncStorage.getItem(API_BASE_URL_KEY);
  cachedBaseUrl = saved ? saved.replace(/\/+$/, '') : DEFAULT_BASE_URL;
  return cachedBaseUrl;
}

export async function setApiBaseUrl(url) {
  const cleaned = String(url || '').trim().replace(/\/+$/, '');
  if (!cleaned) {
    cachedBaseUrl = DEFAULT_BASE_URL;
    await AsyncStorage.removeItem(API_BASE_URL_KEY);
    return DEFAULT_BASE_URL;
  }
  const normalized = cleaned.endsWith('/api') ? cleaned : `${cleaned}/api`;
  cachedBaseUrl = normalized;
  await AsyncStorage.setItem(API_BASE_URL_KEY, normalized);
  return normalized;
}

export async function setStoredToken(token) {
  authToken = token;
  if (token) {
    await AsyncStorage.setItem(TOKEN_KEY, token);
  } else {
    await AsyncStorage.removeItem(TOKEN_KEY);
  }
}

export async function getStoredToken() {
  if (authToken) return authToken;
  authToken = await AsyncStorage.getItem(TOKEN_KEY);
  return authToken;
}

async function request(endpoint, options = {}) {
  const token = await getStoredToken();
  const headers = {
    'Content-Type': 'application/json',
    ...(options.headers || {}),
  };
  if (token) {
    headers.Authorization = `Bearer ${token}`;
  }

  const controller = typeof AbortController !== 'undefined' ? new AbortController() : null;
  const timeoutMs = options.timeoutMs || (Platform.OS === 'web' ? 35000 : 6000);
  const timer = controller ? setTimeout(() => controller.abort(), timeoutMs) : null;

  try {
    const baseUrl = await getApiBaseUrl();
    const response = await fetch(`${baseUrl}${endpoint}`, {
      ...options,
      headers,
      signal: controller ? controller.signal : undefined,
    });
    if (timer) clearTimeout(timer);

    const data = await response.json().catch(() => ({}));
    if (!response.ok) {
      const err = new Error(data.error || `Erro HTTP ${response.status}`);
      err.status = response.status;
      throw err;
    }
    return data;
  } catch (err) {
    if (timer) clearTimeout(timer);
    throw err;
  }
}

function isNetworkFailure(err) {
  if (!err) return false;
  if (err.status) return false; // Veio resposta HTTP da API (ex: 401 senha incorreta)
  return true;
}

// ============================================================================
// Fallback Offline (caso o app rode isolado no celular sem API conectada)
// ============================================================================
async function ensureOfflineUsers() {
  const raw = await AsyncStorage.getItem(OFFLINE_USERS_KEY);
  let users = raw ? JSON.parse(raw) : [];
  if (users.length === 0) {
    users.unshift({
      id: 'admin-local-1',
      name: 'Administrador (Offline)',
      email: 'admin@krr.com',
      passwordPlain: 'admin123',
      role: 'admin',
      active: true,
      createdAt: new Date().toISOString(),
    });
    await AsyncStorage.setItem(OFFLINE_USERS_KEY, JSON.stringify(users));
  }
  return users;
}

export const api = {
  // AUTH
  async login(email, password) {
    try {
      const res = await request('/auth/login', {
        method: 'POST',
        body: JSON.stringify({ email, password }),
      });
      await setStoredToken(res.token);
      return res;
    } catch (err) {
      if (!isNetworkFailure(err)) throw err;
      const users = await ensureOfflineUsers();
      const found = users.find(
        (u) => u.email === String(email || '').toLowerCase().trim() && u.passwordPlain === password
      );
      if (!found) throw new Error('E-mail ou senha incorretos.');
      if (!found.active) throw new Error('Acesso desativado.');
      const fakeToken = `offline-token:${found.id}`;
      await setStoredToken(fakeToken);
      return {
        token: fakeToken,
        user: { id: found.id, name: found.name, email: found.email, role: found.role },
        dbStatus: { mode: 'offline_device', mongoConnected: false, uriConfigured: false },
      };
    }
  },

  async getMe() {
    try {
      return await request('/auth/me');
    } catch (err) {
      if (!isNetworkFailure(err)) throw err;
      const token = await getStoredToken();
      if (!token || !token.startsWith('offline-token:')) throw new Error('Não autenticado');
      const id = token.replace('offline-token:', '');
      const users = await ensureOfflineUsers();
      const found = users.find((u) => u.id === id);
      if (!found) throw new Error('Sessão inválida');
      return {
        user: { id: found.id, name: found.name, email: found.email, role: found.role },
        dbStatus: { mode: 'offline_device', mongoConnected: false, uriConfigured: false },
      };
    }
  },

  async changePassword(currentPassword, newPassword) {
    try {
      return await request('/auth/password', {
        method: 'PUT',
        body: JSON.stringify({ currentPassword, newPassword }),
      });
    } catch (err) {
      if (!isNetworkFailure(err)) throw err;
      const me = await this.getMe();
      const users = await ensureOfflineUsers();
      const idx = users.findIndex((u) => u.id === me.user.id);
      if (idx === -1 || users[idx].passwordPlain !== currentPassword) {
        throw new Error('Senha atual incorreta.');
      }
      users[idx].passwordPlain = newPassword;
      await AsyncStorage.setItem(OFFLINE_USERS_KEY, JSON.stringify(users));
      return { success: true };
    }
  },

  // ACCOUNTANTS (ADMIN)
  async listTeam() {
    try {
      return await request('/users/team');
    } catch (err) {
      if (!isNetworkFailure(err)) throw err;
      const users = await ensureOfflineUsers();
      return users;
    }
  },

  async createTeamMember({ name, email, password, role }) {
    try {
      return await request('/users/team', {
        method: 'POST',
        body: JSON.stringify({ name, email, password, role }),
      });
    } catch (err) {
      if (!isNetworkFailure(err)) throw err;
      const users = await ensureOfflineUsers();
      const norm = String(email).toLowerCase().trim();
      if (users.some((u) => u.email === norm)) {
        throw new Error('Já existe um usuário com este e-mail.');
      }
      const created = {
        id: `user-${Date.now()}`,
        name: String(name).trim(),
        email: norm,
        passwordPlain: password,
        role: role || 'accountant',
        active: true,
        createdAt: new Date().toISOString(),
      };
      users.push(created);
      await AsyncStorage.setItem(OFFLINE_USERS_KEY, JSON.stringify(users));
      return created;
    }
  },

  async updateTeamMember(id, payload) {
    try {
      return await request(`/users/team/${id}`, {
        method: 'PATCH',
        body: JSON.stringify(payload),
      });
    } catch (err) {
      if (!isNetworkFailure(err)) throw err;
      const users = await ensureOfflineUsers();
      const idx = users.findIndex((u) => u.id === id);
      if (idx === -1) throw new Error('Usuário não encontrado.');
      if (payload.active !== undefined) users[idx].active = payload.active;
      if (payload.name !== undefined) users[idx].name = payload.name;
      if (payload.role !== undefined) users[idx].role = payload.role;
      if (payload.newPassword) users[idx].passwordPlain = payload.newPassword;
      await AsyncStorage.setItem(OFFLINE_USERS_KEY, JSON.stringify(users));
      return users[idx];
    }
  },

  async deleteTeamMember(id) {
    try {
      return await request(`/users/team/${id}`, { method: 'DELETE' });
    } catch (err) {
      if (!isNetworkFailure(err)) throw err;
      const users = await ensureOfflineUsers();
      const filtered = users.filter((u) => u.id !== id);
      await AsyncStorage.setItem(OFFLINE_USERS_KEY, JSON.stringify(filtered));
      return { success: true };
    }
  },

  async listAccountants() {
    try {
      return await request('/users/accountants');
    } catch (err) {
      if (!isNetworkFailure(err)) throw err;
      const users = await ensureOfflineUsers();
      return users.filter((u) => u.role === 'accountant');
    }
  },

  async createAccountant({ name, email, password }) {
    try {
      return await request('/users/accountants', {
        method: 'POST',
        body: JSON.stringify({ name, email, password }),
      });
    } catch (err) {
      if (!isNetworkFailure(err)) throw err;
      const users = await ensureOfflineUsers();
      const norm = String(email).toLowerCase().trim();
      if (users.some((u) => u.email === norm)) {
        throw new Error('Já existe um usuário com este e-mail.');
      }
      const created = {
        id: `acc-${Date.now()}`,
        name: String(name).trim(),
        email: norm,
        passwordPlain: password,
        role: 'accountant',
        active: true,
        createdAt: new Date().toISOString(),
      };
      users.push(created);
      await AsyncStorage.setItem(OFFLINE_USERS_KEY, JSON.stringify(users));
      return created;
    }
  },

  async updateAccountant(id, payload) {
    try {
      return await request(`/users/accountants/${id}`, {
        method: 'PATCH',
        body: JSON.stringify(payload),
      });
    } catch (err) {
      if (!isNetworkFailure(err)) throw err;
      const users = await ensureOfflineUsers();
      const idx = users.findIndex((u) => u.id === id);
      if (idx === -1) throw new Error('Contador não encontrado.');
      if (payload.active !== undefined) users[idx].active = payload.active;
      if (payload.name !== undefined) users[idx].name = payload.name;
      if (payload.newPassword) users[idx].passwordPlain = payload.newPassword;
      await AsyncStorage.setItem(OFFLINE_USERS_KEY, JSON.stringify(users));
      return users[idx];
    }
  },

  async deleteAccountant(id) {
    try {
      return await request(`/users/accountants/${id}`, { method: 'DELETE' });
    } catch (err) {
      if (!isNetworkFailure(err)) throw err;
      const users = await ensureOfflineUsers();
      const filtered = users.filter((u) => u.id !== id);
      await AsyncStorage.setItem(OFFLINE_USERS_KEY, JSON.stringify(filtered));
      return { success: true };
    }
  },

  // SERVICES
  async listServices() {
    try {
      return await request('/services');
    } catch (err) {
      if (!isNetworkFailure(err)) throw err;
      const raw = await AsyncStorage.getItem(OFFLINE_SERVICES_KEY);
      const list = raw ? JSON.parse(raw) : [];
      return list.map((s, idx) => ({
        ...s,
        id: s.id || s._id || s.data || String(idx),
        ss: s.ss || s.ordem || '',
        ordem: s.ordem || s.ss || '',
      }));
    }
  },

  async createService(serviceData) {
    try {
      return await request('/services', {
        method: 'POST',
        body: JSON.stringify(serviceData),
      });
    } catch (err) {
      if (!isNetworkFailure(err)) throw err;
      const list = await this.listServices();
      const numVal = Number(serviceData.valor) || 0;
      const newSvc = {
        ...serviceData,
        id: `svc-${Date.now()}`,
        ss: serviceData.ss || serviceData.ordem || '',
        ordem: serviceData.ss || serviceData.ordem || '',
        valor: numVal,
        valorPendente:
          serviceData.valorPendente !== undefined ? serviceData.valorPendente : numVal <= 0,
        status: serviceData.status || 'Não Lançado',
        nfEmitida: Boolean(serviceData.nfEmitida),
        numeroNf: serviceData.numeroNf || '',
        data: serviceData.data || new Date().toISOString(),
      };
      const updated = [newSvc, ...list];
      await AsyncStorage.setItem(OFFLINE_SERVICES_KEY, JSON.stringify(updated));
      return newSvc;
    }
  },

  async updateService(id, updates) {
    try {
      return await request(`/services/${encodeURIComponent(id)}`, {
        method: 'PUT',
        body: JSON.stringify(updates),
      });
    } catch (err) {
      if (!isNetworkFailure(err)) throw err;
      const list = await this.listServices();
      const idx = list.findIndex((s) => s.id === id || s.data === id);
      if (idx === -1) throw new Error('Serviço não encontrado.');
      const val = updates.valor !== undefined ? Number(updates.valor) || 0 : list[idx].valor;
      list[idx] = {
        ...list[idx],
        ...updates,
        ss: updates.ss || updates.ordem || list[idx].ss,
        ordem: updates.ss || updates.ordem || list[idx].ordem,
        valor: val,
        valorPendente: val <= 0,
      };
      await AsyncStorage.setItem(OFFLINE_SERVICES_KEY, JSON.stringify(list));
      return list[idx];
    }
  },

  async setServiceValue(id, valor, status) {
    try {
      return await request(`/services/${encodeURIComponent(id)}/value`, {
        method: 'PATCH',
        body: JSON.stringify({ valor, status }),
      });
    } catch (err) {
      if (!isNetworkFailure(err)) throw err;
      return this.updateService(id, { valor, ...(status ? { status } : {}) });
    }
  },

  async updateServicePhotos(id, fotosCaminhao) {
    try {
      return await request(`/services/${encodeURIComponent(id)}/photos`, {
        method: 'PATCH',
        body: JSON.stringify({ fotosCaminhao }),
      });
    } catch (err) {
      if (!isNetworkFailure(err)) throw err;
      return this.updateService(id, { fotosCaminhao });
    }
  },

  async updateWorkflowStatus(id, workflowStatus, observacao) {
    try {
      return await request(`/services/${encodeURIComponent(id)}/workflow`, {
        method: 'PATCH',
        body: JSON.stringify({ workflowStatus, observacao }),
      });
    } catch (err) {
      if (!isNetworkFailure(err)) throw err;
      const statusMap = {
        em_servico: 'Em Serviço',
        finalizado_aguardando_liberacao: 'Finalizado (Aguardando Liberação)',
        liberado_faturamento: 'Liberado para Faturamento',
        com_contador: 'Em Faturamento / Com Contador',
        nota_emitida: 'Nota Emitida (Aguardando Envio)',
        concluido_enviado: 'Concluído / Enviado',
      };
      return this.updateService(id, {
        workflowStatus,
        status: statusMap[workflowStatus] || workflowStatus,
      });
    }
  },

  async attachInvoice(id, invoicePayload) {
    try {
      return await request(`/services/${encodeURIComponent(id)}/invoices`, {
        method: 'POST',
        body: JSON.stringify(invoicePayload),
      });
    } catch (err) {
      if (!isNetworkFailure(err)) throw err;
      const service = (await this.listServices()).find((s) => s.id === id || s.data === id);
      const existing = Array.isArray(service?.notasFiscais) ? service.notasFiscais : [];
      const newInv = {
        id: `nf-${Date.now()}`,
        ...invoicePayload,
        enviadoEm: new Date().toISOString(),
      };
      const updatedInvoices = [newInv, ...existing];
      return this.updateService(id, {
        notasFiscais: updatedInvoices,
        nfEmitida: true,
        numeroNf: invoicePayload.numeroNf || service?.numeroNf || '',
        workflowStatus: 'nota_emitida',
        status: 'Nota Emitida (Aguardando Envio)',
      });
    }
  },

  async removeInvoice(id, invoiceId) {
    try {
      return await request(`/services/${encodeURIComponent(id)}/invoices/${encodeURIComponent(invoiceId)}`, {
        method: 'DELETE',
      });
    } catch (err) {
      if (!isNetworkFailure(err)) throw err;
      const service = (await this.listServices()).find((s) => s.id === id || s.data === id);
      const existing = Array.isArray(service?.notasFiscais) ? service.notasFiscais : [];
      const filtered = existing.filter((inv) => inv.id !== invoiceId);
      return this.updateService(id, {
        notasFiscais: filtered,
        nfEmitida: filtered.length > 0,
      });
    }
  },

  async updateServiceNf(id, { nfEmitida, numeroNf, status, workflowStatus }) {
    try {
      return await request(`/services/${encodeURIComponent(id)}/nf`, {
        method: 'PATCH',
        body: JSON.stringify({ nfEmitida, numeroNf, status, workflowStatus }),
      });
    } catch (err) {
      if (!isNetworkFailure(err)) throw err;
      return this.updateService(id, {
        nfEmitida,
        numeroNf,
        status: status || (nfEmitida ? 'Nota Emitida (Aguardando Envio)' : undefined),
        workflowStatus: workflowStatus || (nfEmitida ? 'nota_emitida' : undefined),
      });
    }
  },

  async deleteService(id) {
    try {
      return await request(`/services/${encodeURIComponent(id)}`, { method: 'DELETE' });
    } catch (err) {
      if (!isNetworkFailure(err)) throw err;
      const list = await this.listServices();
      const filtered = list.filter((s) => s.id !== id && s.data !== id);
      await AsyncStorage.setItem(OFFLINE_SERVICES_KEY, JSON.stringify(filtered));
      return { success: true };
    }
  },

  // OCR DE FOTO DA ORDEM DE SERVIÇO (SS)
  async scanServiceOrderPhoto(imageBase64) {
    try {
      const res = await request('/ocr/ss', {
        method: 'POST',
        body: JSON.stringify({ imageBase64 }),
        timeoutMs: 60000,
      });
      return res.extracted;
    } catch (err) {
      if (!isNetworkFailure(err)) throw err;
      // Fallback OCR no cliente usando tesseract.js no navegador
      const Tesseract = require('tesseract.js');
      const dataUrl = String(imageBase64).startsWith('data:')
        ? imageBase64
        : `data:image/jpeg;base64,${imageBase64}`;
      const result = await Tesseract.recognize(dataUrl, 'por+eng');
      const parsed = parseSolicitacaoServico(result?.data?.text || '');
      return {
        ...parsed,
        rawText: result?.data?.text || '',
        fotoPreview: dataUrl,
      };
    }
  },

  // DIGITAL CERTIFICATE
  async getCertificateInfo() {
    try {
      return await request('/certificates/info');
    } catch (err) {
      if (!isNetworkFailure(err)) throw err;
      const raw = await AsyncStorage.getItem(OFFLINE_CERT_KEY);
      if (!raw) return { hasCertificate: false, certificate: null };
      const cert = JSON.parse(raw);
      return { hasCertificate: true, certificate: cert };
    }
  },

  async uploadCertificate(payload) {
    try {
      return await request('/certificates', {
        method: 'POST',
        body: JSON.stringify(payload),
      });
    } catch (err) {
      if (!isNetworkFailure(err)) throw err;
      const saved = {
        ...payload,
        id: `cert-${Date.now()}`,
        updatedAt: new Date().toISOString(),
      };
      await AsyncStorage.setItem(OFFLINE_CERT_KEY, JSON.stringify(saved));
      return { success: true, certificate: saved };
    }
  },

  async downloadCertificateData() {
    try {
      return await request('/certificates/download?format=json');
    } catch (err) {
      if (!isNetworkFailure(err)) throw err;
      const raw = await AsyncStorage.getItem(OFFLINE_CERT_KEY);
      if (!raw) throw new Error('Nenhum certificado encontrado.');
      return JSON.parse(raw);
    }
  },

  async deleteCertificate() {
    try {
      return await request('/certificates', { method: 'DELETE' });
    } catch (err) {
      if (!isNetworkFailure(err)) throw err;
      await AsyncStorage.removeItem(OFFLINE_CERT_KEY);
      return { success: true };
    }
  },
};
