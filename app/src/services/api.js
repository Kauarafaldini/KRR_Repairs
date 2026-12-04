import { Platform } from 'react-native';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { runClientOcrFallback } from '../utils/clientOcr';
import { DEFAULT_CATALOG_FALLBACK } from '../utils/workflow';

const TOKEN_KEY = '@krr_auth_token';
const API_BASE_URL_KEY = '@krr_api_base_url';
const OFFLINE_USERS_KEY = '@krr_offline_users';
const OFFLINE_SERVICES_KEY = '@krr_services';
const OFFLINE_EXPENSES_KEY = '@krr_expenses';
const OFFLINE_CERT_KEY = '@krr_offline_cert';
const OFFLINE_SETTINGS_KEY = '@krr_offline_settings';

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

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

// Requisição HTTP resiliente com retry automático para absorver cold-starts ou oscilações do Render
async function request(endpoint, options = {}) {
  const token = await getStoredToken();
  const baseUrl = await getApiBaseUrl();
  const isRemoteServer = Platform.OS === 'web' || !baseUrl.includes('10.0.2.2');

  const headers = {
    'Content-Type': 'application/json',
    ...(options.headers || {}),
  };
  if (token) {
    headers.Authorization = `Bearer ${token}`;
  }

  const maxAttempts = options.retries !== undefined ? options.retries : isRemoteServer ? 2 : 1;
  const timeoutMs = options.timeoutMs || (isRemoteServer ? 28000 : 5000);

  let lastErr = null;
  for (let attempt = 1; attempt <= maxAttempts; attempt++) {
    const controller = typeof AbortController !== 'undefined' ? new AbortController() : null;
    const timer = controller ? setTimeout(() => controller.abort(), timeoutMs) : null;

    try {
      const response = await fetch(`${baseUrl}${endpoint}`, {
        ...options,
        headers,
        signal: controller ? controller.signal : undefined,
      });
      if (timer) clearTimeout(timer);

      // Se o Render retornar 502/503/504 durante acordar de instância, aguarda 1.5s e tenta novamente
      if ([502, 503, 504].includes(response.status) && attempt < maxAttempts) {
        await sleep(1500);
        continue;
      }

      const data = await response.json().catch(() => ({}));
      if (!response.ok) {
        const err = new Error(data.error || `Erro HTTP ${response.status}`);
        err.status = response.status;
        throw err;
      }
      return data;
    } catch (err) {
      if (timer) clearTimeout(timer);
      lastErr = err;
      if (err.status && ![502, 503, 504].includes(err.status)) {
        throw err;
      }
      if (attempt < maxAttempts) {
        await sleep(1200);
      }
    }
  }
  throw lastErr;
}

function isNetworkFailure(err) {
  if (!err) return false;
  if (err.status && ![502, 503, 504].includes(err.status)) return false;
  return true;
}

async function ensureOfflineUsers() {
  const raw = await AsyncStorage.getItem(OFFLINE_USERS_KEY);
  let users = raw ? JSON.parse(raw) : [];
  if (users.length === 0) {
    users.unshift({
      id: 'admin-local-1',
      name: 'Administrador (Offline)',
      email: 'admin@krr.local',
      passwordPlain: 'admin123',
      role: 'admin',
      active: true,
      createdAt: new Date().toISOString(),
    });
    await AsyncStorage.setItem(OFFLINE_USERS_KEY, JSON.stringify(users));
  }
  return users;
}

async function getOfflineSettings() {
  const raw = await AsyncStorage.getItem(OFFLINE_SETTINGS_KEY);
  const parsed = raw
    ? JSON.parse(raw)
    : {
        allowAccountantCertificate: false,
        defaultPaymentDays: 15,
        serviceCatalog: DEFAULT_CATALOG_FALLBACK,
        fixedExpenses: [],
      };
  if (!Array.isArray(parsed.serviceCatalog)) {
    parsed.serviceCatalog = DEFAULT_CATALOG_FALLBACK;
  }
  if (!Array.isArray(parsed.fixedExpenses)) {
    parsed.fixedExpenses = [];
  }
  return parsed;
}

export const api = {
  async pingServer() {
    try {
      return await request('/health', { timeoutMs: 8000, retries: 1 });
    } catch (_err) {
      return null;
    }
  },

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
      const settings = await getOfflineSettings();
      return {
        token: fakeToken,
        user: { id: found.id, name: found.name, email: found.email, role: found.role },
        settings,
        dbStatus: { mode: 'offline_device', mongoConnected: false, uriConfigured: false },
      };
    }
  },

  async loginAsDemoRole(role) {
    try {
      const res = await request('/auth/demo-role', {
        method: 'POST',
        body: JSON.stringify({ role }),
      });
      await setStoredToken(res.token);
      return res;
    } catch (err) {
      if (!isNetworkFailure(err)) throw err;
      const roleNames = {
        admin: 'Visualização: Administrador (Sistema)',
        owner: 'Visualização: Dono / Resp. Empresa',
        fiscal: 'Visualização: Responsável Fiscal',
        manager: 'Visualização: Chefe da Reforma',
        assistant: 'Visualização: Assistente da Reforma',
        accountant: 'Visualização: Contador (DANFE)',
      };
      const users = await ensureOfflineUsers();
      const email = `preview.${role}@krr.local`;
      let found = users.find((u) => u.email === email);
      if (!found) {
        found = {
          id: `demo-${role}`,
          name: roleNames[role] || role,
          email,
          role,
          active: true,
          isDemoPreview: true,
          createdAt: new Date().toISOString(),
        };
        users.push(found);
        await AsyncStorage.setItem(OFFLINE_USERS_KEY, JSON.stringify(users));
      }
      const fakeToken = `offline-token:${found.id}`;
      await setStoredToken(fakeToken);
      const settings = await getOfflineSettings();
      return {
        token: fakeToken,
        user: { ...found, isDemoPreview: true },
        settings,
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
      const settings = await getOfflineSettings();
      return {
        user: {
          id: found.id,
          name: found.name,
          email: found.email,
          role: found.role,
          isDemoPreview: Boolean(found.isDemoPreview),
        },
        settings,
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

  // TEAM & ROLES
  async listTeam() {
    try {
      return await request('/users/team');
    } catch (err) {
      if (!isNetworkFailure(err)) throw err;
      const users = await ensureOfflineUsers();
      return users.filter((u) => !String(u.email || '').endsWith('@krr.local') || u.id === 'admin-local-1');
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

  // SERVICES
  async listServices() {
    try {
      return await request('/services');
    } catch (err) {
      if (!isNetworkFailure(err)) throw err;
      const raw = await AsyncStorage.getItem(OFFLINE_SERVICES_KEY);
      const list = raw ? JSON.parse(raw) : [];
      return list.sort((a, b) => new Date(b.data || 0) - new Date(a.data || 0));
    }
  },

  async getServicePhotos(id) {
    try {
      return await request(`/services/${encodeURIComponent(id)}/photos`);
    } catch (err) {
      if (!isNetworkFailure(err)) throw err;
      const list = await this.listServices();
      const found = list.find((s) => s.id === id || s.data === id);
      return {
        id,
        fotoPreview: found?.fotoPreview || '',
        fotosCaminhao: Array.isArray(found?.fotosCaminhao) ? found.fotosCaminhao : [],
      };
    }
  },

  async getInvoiceFile(serviceId, invoiceId) {
    try {
      return await request(
        `/services/${encodeURIComponent(serviceId)}/invoices/${encodeURIComponent(invoiceId)}`
      );
    } catch (err) {
      if (!isNetworkFailure(err)) throw err;
      const list = await this.listServices();
      const found = list.find((s) => s.id === serviceId || s.data === serviceId);
      const inv = (found?.notasFiscais || []).find((i) => i.id === invoiceId);
      if (!inv) throw new Error('Arquivo da NF não encontrado.');
      return inv;
    }
  },

  async createService(payload) {
    try {
      return await request('/services', {
        method: 'POST',
        body: JSON.stringify(payload),
      });
    } catch (err) {
      if (!isNetworkFailure(err)) throw err;
      const list = await this.listServices();
      const val = Number(payload.valor) || 0;
      const created = {
        id: `svc-${Date.now()}`,
        ss: String(payload.ss || payload.ordem || '').trim(),
        ordem: String(payload.ss || payload.ordem || '').trim(),
        chassi: String(payload.chassi || '').trim(),
        placa: String(payload.placa || '').toUpperCase().trim(),
        modelo: String(payload.modelo || '').trim(),
        vin: String(payload.vin || '').toUpperCase().trim(),
        cliente: String(payload.cliente || '').trim(),
        cnpjCliente: String(payload.cnpjCliente || '').trim(),
        descricao: String(payload.descricao || payload.servicoRealizado || '').trim(),
        servicoRealizado: String(payload.servicoRealizado || payload.descricao || '').trim(),
        valor: val,
        valorPendente: val <= 0,
        workflowStatus: payload.workflowStatus || 'em_servico',
        status: payload.status || 'Em Serviço',
        nfEmitida: Boolean(payload.nfEmitida),
        numeroNf: payload.numeroNf || '',
        pagamentoStatus: payload.nfEmitida ? 'a_receber' : 'aguardando_nf',
        notasFiscais: Array.isArray(payload.notasFiscais) ? payload.notasFiscais : [],
        data: payload.data || new Date().toISOString(),
        origemCadastro: payload.origemCadastro || 'manual',
        fotoPreview: payload.fotoPreview || '',
        fotosCaminhao: Array.isArray(payload.fotosCaminhao) ? payload.fotosCaminhao : [],
      };
      list.unshift(created);
      await AsyncStorage.setItem(OFFLINE_SERVICES_KEY, JSON.stringify(list));
      return created;
    }
  },

  async importSingleInvoice(payload) {
    try {
      return await request('/services/import-invoice', {
        method: 'POST',
        body: JSON.stringify(payload),
        timeoutMs: 45000,
      });
    } catch (err) {
      if (!isNetworkFailure(err)) throw err;
      const emissao = payload.dataEmissaoNf ? new Date(payload.dataEmissaoNf) : new Date();
      const prev = new Date(emissao.getTime() + 15 * 86400000).toISOString();
      const inv = {
        id: `nf-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
        numeroNf: payload.numeroNf || '',
        nomeArquivo: payload.nomeArquivo || 'Nota_Fiscal.pdf',
        tipoArquivo: payload.tipoArquivo || 'application/pdf',
        urlArquivo: payload.urlArquivo,
        valorNf: Number(payload.valor) || 0,
        observacao: payload.observacao || '',
        enviadoEm: emissao.toISOString(),
      };
      if (payload.serviceId) {
        const list = await this.listServices();
        const found = list.find((s) => s.id === payload.serviceId);
        const existing = Array.isArray(found?.notasFiscais) ? found.notasFiscais : [];
        return this.updateService(payload.serviceId, {
          notasFiscais: [inv, ...existing],
          nfEmitida: true,
          numeroNf: inv.numeroNf || found?.numeroNf || '',
          dataEmissaoNf: emissao.toISOString(),
          dataPrevisaoRecebimento: prev,
          pagamentoStatus: payload.pagamentoStatus || 'a_receber',
          workflowStatus: 'nota_emitida',
          status: 'Nota Emitida (Aguardando Envio)',
        });
      }
      return this.createService({
        ...payload,
        ss: payload.ss || `NF-${payload.numeroNf || Date.now().toString().slice(-4)}`,
        chassi: payload.chassi || payload.placa || `NF-${payload.numeroNf || 'AVULSA'}`,
        nfEmitida: true,
        notasFiscais: [inv],
        data: emissao.toISOString(),
        dataEmissaoNf: emissao.toISOString(),
        dataPrevisaoRecebimento: prev,
        pagamentoStatus: payload.pagamentoStatus || 'a_receber',
        workflowStatus: payload.pagamentoStatus === 'recebido' ? 'concluido_enviado' : 'nota_emitida',
        status:
          payload.pagamentoStatus === 'recebido'
            ? 'Concluído / Enviado'
            : 'Nota Emitida (Aguardando Envio)',
      });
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

  async setServiceValue(id, valor, workflowStatus) {
    try {
      return await request(`/services/${encodeURIComponent(id)}/value`, {
        method: 'PATCH',
        body: JSON.stringify({ valor, workflowStatus }),
      });
    } catch (err) {
      if (!isNetworkFailure(err)) throw err;
      return this.updateService(id, { valor, ...(workflowStatus ? { workflowStatus } : {}) });
    }
  },

  async updateServicePhotos(id, fotosCaminhao) {
    try {
      return await request(`/services/${encodeURIComponent(id)}/photos`, {
        method: 'PATCH',
        body: JSON.stringify({ fotosCaminhao }),
        timeoutMs: 45000,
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
        timeoutMs: 45000,
      });
    } catch (err) {
      if (!isNetworkFailure(err)) throw err;
      const service = (await this.listServices()).find((s) => s.id === id || s.data === id);
      let existing = Array.isArray(service?.notasFiscais) ? [...service.notasFiscais] : [];
      if (invoicePayload.replaceInvoiceId) {
        existing = existing.filter((i) => i.id !== invoicePayload.replaceInvoiceId);
      }
      const now = new Date();
      const newInv = {
        id: `nf-${Date.now()}`,
        ...invoicePayload,
        enviadoEm: now.toISOString(),
      };
      return this.updateService(id, {
        notasFiscais: [newInv, ...existing],
        nfEmitida: true,
        numeroNf: invoicePayload.numeroNf || service?.numeroNf || '',
        dataEmissaoNf: now.toISOString(),
        dataPrevisaoRecebimento: new Date(now.getTime() + 15 * 86400000).toISOString(),
        pagamentoStatus: 'a_receber',
        workflowStatus: 'nota_emitida',
        status: 'Nota Emitida (Aguardando Envio)',
      });
    }
  },

  async removeInvoice(id, invoiceId) {
    try {
      return await request(
        `/services/${encodeURIComponent(id)}/invoices/${encodeURIComponent(invoiceId)}`,
        { method: 'DELETE' }
      );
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

  async updateServiceNf(id, { nfEmitida, numeroNf, dataEmissaoNf, workflowStatus }) {
    try {
      return await request(`/services/${encodeURIComponent(id)}/nf`, {
        method: 'PATCH',
        body: JSON.stringify({ nfEmitida, numeroNf, dataEmissaoNf, workflowStatus }),
      });
    } catch (err) {
      if (!isNetworkFailure(err)) throw err;
      const now = new Date();
      return this.updateService(id, {
        nfEmitida,
        numeroNf,
        dataEmissaoNf: nfEmitida ? now.toISOString() : null,
        dataPrevisaoRecebimento: nfEmitida
          ? new Date(now.getTime() + 15 * 86400000).toISOString()
          : null,
        pagamentoStatus: nfEmitida ? 'a_receber' : 'aguardando_nf',
        status: nfEmitida ? 'Nota Emitida (Aguardando Envio)' : 'Em Serviço',
        workflowStatus: workflowStatus || (nfEmitida ? 'nota_emitida' : 'em_servico'),
      });
    }
  },

  async updateServicePayment(id, payload) {
    try {
      return await request(`/services/${encodeURIComponent(id)}/payment`, {
        method: 'PATCH',
        body: JSON.stringify(payload),
      });
    } catch (err) {
      if (!isNetworkFailure(err)) throw err;
      return this.updateService(id, {
        ...payload,
        dataRecebimento:
          payload.pagamentoStatus === 'recebido'
            ? payload.dataRecebimento || new Date().toISOString()
            : null,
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

  // EXPENSES (GASTOS DA EMPRESA)
  async listExpenses() {
    try {
      return await request('/expenses');
    } catch (err) {
      if (!isNetworkFailure(err)) throw err;
      const raw = await AsyncStorage.getItem(OFFLINE_EXPENSES_KEY);
      const list = raw ? JSON.parse(raw) : [];
      return list.sort((a, b) => new Date(b.data || 0) - new Date(a.data || 0));
    }
  },

  async createExpense(payload) {
    try {
      return await request('/expenses', {
        method: 'POST',
        body: JSON.stringify(payload),
      });
    } catch (err) {
      if (!isNetworkFailure(err)) throw err;
      const list = await this.listExpenses();
      const item = {
        id: `exp-${Date.now()}`,
        descricao: String(payload.descricao || '').trim(),
        categoria: payload.categoria || 'Peças / Insumos',
        valor: Number(payload.valor) || 0,
        data: payload.data || new Date().toISOString(),
        statusPagamento: payload.statusPagamento || 'pago',
        fornecedor: payload.fornecedor || '',
        observacao: payload.observacao || '',
      };
      list.unshift(item);
      await AsyncStorage.setItem(OFFLINE_EXPENSES_KEY, JSON.stringify(list));
      return item;
    }
  },

  async updateExpense(id, payload) {
    try {
      return await request(`/expenses/${encodeURIComponent(id)}`, {
        method: 'PATCH',
        body: JSON.stringify(payload),
      });
    } catch (err) {
      if (!isNetworkFailure(err)) throw err;
      const list = await this.listExpenses();
      const idx = list.findIndex((e) => e.id === id);
      if (idx === -1) throw new Error('Gasto não encontrado.');
      list[idx] = { ...list[idx], ...payload };
      await AsyncStorage.setItem(OFFLINE_EXPENSES_KEY, JSON.stringify(list));
      return list[idx];
    }
  },

  async deleteExpense(id) {
    try {
      return await request(`/expenses/${encodeURIComponent(id)}`, { method: 'DELETE' });
    } catch (err) {
      if (!isNetworkFailure(err)) throw err;
      const list = await this.listExpenses();
      const filtered = list.filter((e) => e.id !== id);
      await AsyncStorage.setItem(OFFLINE_EXPENSES_KEY, JSON.stringify(filtered));
      return { success: true };
    }
  },

  // DESPESAS FIXAS MENSAIS RECORRENTES
  async listFixedExpenses() {
    try {
      return await request('/expenses/fixed');
    } catch (err) {
      if (!isNetworkFailure(err)) throw err;
      const settings = await getOfflineSettings();
      return settings.fixedExpenses || [];
    }
  },

  async createFixedExpense(payload) {
    try {
      return await request('/expenses/fixed', {
        method: 'POST',
        body: JSON.stringify(payload),
      });
    } catch (err) {
      if (!isNetworkFailure(err)) throw err;
      const settings = await getOfflineSettings();
      const newItem = {
        id: `fix-${Date.now()}`,
        descricao: String(payload.descricao || '').trim(),
        categoria: payload.categoria || 'Impostos / Contabilidade',
        valor: Math.max(0, Number(payload.valor) || 0),
        diaVencimento: Math.min(31, Math.max(1, Number(payload.diaVencimento) || 10)),
        fornecedor: payload.fornecedor || '',
        ativo: true,
      };
      const nextFixed = [...(settings.fixedExpenses || []), newItem];
      await AsyncStorage.setItem(
        OFFLINE_SETTINGS_KEY,
        JSON.stringify({ ...settings, fixedExpenses: nextFixed })
      );
      return { item: newItem, fixedExpenses: nextFixed };
    }
  },

  async deleteFixedExpense(id) {
    try {
      return await request(`/expenses/fixed/${encodeURIComponent(id)}`, {
        method: 'DELETE',
      });
    } catch (err) {
      if (!isNetworkFailure(err)) throw err;
      const settings = await getOfflineSettings();
      const nextFixed = (settings.fixedExpenses || []).filter((f) => f.id !== id);
      await AsyncStorage.setItem(
        OFFLINE_SETTINGS_KEY,
        JSON.stringify({ ...settings, fixedExpenses: nextFixed })
      );
      return { success: true, fixedExpenses: nextFixed };
    }
  },

  async generateFixedExpenses({ month, year } = {}) {
    try {
      return await request('/expenses/generate-fixed', {
        method: 'POST',
        body: JSON.stringify({ month, year }),
      });
    } catch (err) {
      if (!isNetworkFailure(err)) throw err;
      const now = new Date();
      const targetMonth = month !== undefined && month >= 0 ? month : now.getMonth();
      const targetYear = year || now.getFullYear();
      const competenciaMes = `${targetYear}-${String(targetMonth + 1).padStart(2, '0')}`;
      const settings = await getOfflineSettings();
      const templates = (settings.fixedExpenses || []).filter((t) => t.ativo !== false);
      const list = await this.listExpenses();
      const maxDay = new Date(targetYear, targetMonth + 1, 0).getDate();
      const created = [];
      let skippedCount = 0;

      for (const tpl of templates) {
        const exists = list.some(
          (e) => e.competenciaMes === competenciaMes && e.fixedTemplateId === tpl.id
        );
        if (exists) {
          skippedCount += 1;
          continue;
        }
        const day = Math.min(maxDay, Math.max(1, Number(tpl.diaVencimento) || 10));
        const item = {
          id: `exp-${Date.now()}-${Math.random().toString(36).slice(2, 5)}`,
          descricao: tpl.descricao,
          categoria: tpl.categoria || 'Impostos / Contabilidade',
          valor: Number(tpl.valor) || 0,
          data: `${targetYear}-${String(targetMonth + 1).padStart(2, '0')}-${String(day).padStart(
            2,
            '0'
          )}T12:00:00.000Z`,
          statusPagamento: 'pendente',
          fornecedor: tpl.fornecedor || '',
          observacao: `Despesa fixa mensal (Venc. dia ${day})`,
          isFixa: true,
          fixedTemplateId: tpl.id,
          competenciaMes,
        };
        list.unshift(item);
        created.push(item);
      }
      await AsyncStorage.setItem(OFFLINE_EXPENSES_KEY, JSON.stringify(list));
      return { competenciaMes, createdCount: created.length, skippedCount, created };
    }
  },

  // CATÁLOGO DE SERVIÇOS E PREÇOS PADRÃO
  async listCatalog() {
    try {
      return await request('/catalog');
    } catch (err) {
      if (!isNetworkFailure(err)) throw err;
      const settings = await getOfflineSettings();
      return settings.serviceCatalog || DEFAULT_CATALOG_FALLBACK;
    }
  },

  async createCatalogItem(payload) {
    try {
      return await request('/catalog', {
        method: 'POST',
        body: JSON.stringify(payload),
      });
    } catch (err) {
      if (!isNetworkFailure(err)) throw err;
      const settings = await getOfflineSettings();
      const item = {
        id: `cat-${Date.now()}`,
        nome: String(payload.nome || '').trim(),
        valorPadrao: Math.max(0, Number(payload.valorPadrao) || 0),
        ativo: true,
      };
      const catalog = [...(settings.serviceCatalog || DEFAULT_CATALOG_FALLBACK), item];
      await AsyncStorage.setItem(
        OFFLINE_SETTINGS_KEY,
        JSON.stringify({ ...settings, serviceCatalog: catalog })
      );
      return { item, catalog };
    }
  },

  async updateCatalogItem(id, payload) {
    try {
      return await request(`/catalog/${encodeURIComponent(id)}`, {
        method: 'PATCH',
        body: JSON.stringify(payload),
      });
    } catch (err) {
      if (!isNetworkFailure(err)) throw err;
      const settings = await getOfflineSettings();
      const catalog = (settings.serviceCatalog || DEFAULT_CATALOG_FALLBACK).map((c) =>
        c.id === id
          ? {
              ...c,
              ...(payload.nome !== undefined ? { nome: String(payload.nome).trim() } : {}),
              ...(payload.valorPadrao !== undefined
                ? { valorPadrao: Math.max(0, Number(payload.valorPadrao) || 0) }
                : {}),
              ...(payload.ativo !== undefined ? { ativo: Boolean(payload.ativo) } : {}),
            }
          : c
      );
      await AsyncStorage.setItem(
        OFFLINE_SETTINGS_KEY,
        JSON.stringify({ ...settings, serviceCatalog: catalog })
      );
      return { catalog };
    }
  },

  async deleteCatalogItem(id) {
    try {
      return await request(`/catalog/${encodeURIComponent(id)}`, { method: 'DELETE' });
    } catch (err) {
      if (!isNetworkFailure(err)) throw err;
      const settings = await getOfflineSettings();
      const catalog = (settings.serviceCatalog || DEFAULT_CATALOG_FALLBACK).filter(
        (c) => c.id !== id
      );
      await AsyncStorage.setItem(
        OFFLINE_SETTINGS_KEY,
        JSON.stringify({ ...settings, serviceCatalog: catalog })
      );
      return { success: true, catalog };
    }
  },

  // OCR DE FOTO DA ORDEM DE SERVIÇO (SS)
  async scanServiceOrderPhoto(imageBase64) {
    try {
      const res = await request('/ocr/ss', {
        method: 'POST',
        body: JSON.stringify({ imageBase64 }),
        timeoutMs: 65000,
      });
      return res.extracted;
    } catch (err) {
      if (!isNetworkFailure(err)) throw err;
      return runClientOcrFallback(imageBase64);
    }
  },

  // DIGITAL CERTIFICATE & SETTINGS
  async getCertificateSettings() {
    try {
      return await request('/certificates/settings');
    } catch (err) {
      if (!isNetworkFailure(err)) throw err;
      return getOfflineSettings();
    }
  },

  async updateCertificateSettings(payload) {
    try {
      return await request('/certificates/settings', {
        method: 'PATCH',
        body: JSON.stringify(payload),
      });
    } catch (err) {
      if (!isNetworkFailure(err)) throw err;
      const current = await getOfflineSettings();
      const next = { ...current, ...payload };
      await AsyncStorage.setItem(OFFLINE_SETTINGS_KEY, JSON.stringify(next));
      return next;
    }
  },

  async getCertificateInfo() {
    try {
      return await request('/certificates/info');
    } catch (err) {
      if (!isNetworkFailure(err)) throw err;
      const raw = await AsyncStorage.getItem(OFFLINE_CERT_KEY);
      const settings = await getOfflineSettings();
      if (!raw) return { hasCertificate: false, certificate: null, settings };
      const cert = JSON.parse(raw);
      return { hasCertificate: true, certificate: cert, settings };
    }
  },

  async uploadCertificate(payload) {
    try {
      return await request('/certificates', {
        method: 'POST',
        body: JSON.stringify(payload),
        timeoutMs: 45000,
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
