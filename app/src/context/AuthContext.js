import React, { createContext, useContext, useState, useEffect, useCallback } from 'react';
import { api, setStoredToken, getStoredToken } from '../services/api';
import { ROLES_META } from '../utils/workflow';

const AuthContext = createContext({
  user: null,
  settings: { allowAccountantCertificate: false, defaultPaymentDays: 15 },
  dbStatus: null,
  loading: true,
  isAdmin: false,
  isOwner: false,
  isManager: false,
  isAssistant: false,
  isAccountant: false,
  isFiscal: false,
  canManageServices: false,
  canSeeCompanyFinance: false,
  canSeeAccountantPortal: false,
  canAccessCertificate: false,
  roleLabel: '',
  login: async () => {},
  loginDemoRole: async () => {},
  logout: async () => {},
  refreshSession: async () => {},
});

export function AuthProvider({ children }) {
  const [user, setUser] = useState(null);
  const [settings, setSettings] = useState({
    allowAccountantCertificate: false,
    defaultPaymentDays: 15,
  });
  const [dbStatus, setDbStatus] = useState(null);
  const [loading, setLoading] = useState(true);

  const refreshSession = useCallback(async () => {
    try {
      const token = await getStoredToken();
      if (!token) {
        setUser(null);
        setLoading(false);
        return;
      }
      const res = await api.getMe();
      setUser(res.user);
      if (res.settings) setSettings(res.settings);
      setDbStatus(res.user?.role === 'admin' ? res.dbStatus || null : null);
    } catch (_err) {
      await setStoredToken(null);
      setUser(null);
      setDbStatus(null);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    refreshSession();
  }, [refreshSession]);

  const login = async (email, password) => {
    const res = await api.login(email, password);
    setUser(res.user);
    if (res.settings) setSettings(res.settings);
    setDbStatus(res.user?.role === 'admin' ? res.dbStatus || null : null);
    return res.user;
  };

  const loginDemoRole = async (role) => {
    const res = await api.loginAsDemoRole(role);
    setUser(res.user);
    if (res.settings) setSettings(res.settings);
    setDbStatus(res.user?.role === 'admin' ? res.dbStatus || null : null);
    return res.user;
  };

  const logout = async () => {
    await setStoredToken(null);
    setUser(null);
    setDbStatus(null);
  };

  const role = user?.role || '';
  const isAdmin = role === 'admin';
  const isOwner = role === 'owner';
  const isManager = role === 'manager';
  const isAssistant = role === 'assistant';
  const isAccountant = role === 'accountant';
  const isFiscal = role === 'fiscal';

  const canManageServices = isAdmin || isOwner || isManager || isAssistant || isFiscal;
  // Apenas o Dono / Responsável da Empresa ('owner') e o Admin ('admin') veem Financeiro (D+15 & Gastos)!
  const canSeeCompanyFinance = isOwner || isAdmin;
  // O Contador e o Resp. Fiscal veem o Portal de Emissão de DANFE (sem gastos privados da empresa)
  const canSeeAccountantPortal = isAccountant || isFiscal;
  const canAccessCertificate =
    isAdmin || isOwner || (isAccountant && Boolean(settings?.allowAccountantCertificate));

  return (
    <AuthContext.Provider
      value={{
        user,
        settings,
        dbStatus,
        loading,
        isAdmin,
        isOwner,
        isManager,
        isAssistant,
        isAccountant,
        isFiscal,
        canManageServices,
        canSeeCompanyFinance,
        canSeeAccountantPortal,
        canAccessCertificate,
        roleLabel: ROLES_META[role]?.badge || '👤 Usuário',
        login,
        loginDemoRole,
        logout,
        refreshSession,
      }}
    >
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth() {
  return useContext(AuthContext);
}
