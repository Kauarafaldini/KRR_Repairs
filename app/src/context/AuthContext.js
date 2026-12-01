import React, { createContext, useContext, useState, useEffect, useCallback } from 'react';
import { api, setStoredToken, getStoredToken } from '../services/api';
import { ROLES_META } from '../utils/workflow';

const AuthContext = createContext({
  user: null,
  settings: { allowAccountantCertificate: false, defaultPaymentDays: 15 },
  dbStatus: null,
  loading: true,
  isAdmin: false,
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
      if (res.dbStatus) setDbStatus(res.dbStatus);
    } catch (_err) {
      await setStoredToken(null);
      setUser(null);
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
    if (res.dbStatus) setDbStatus(res.dbStatus);
    return res.user;
  };

  const loginDemoRole = async (role) => {
    const res = await api.loginAsDemoRole(role);
    setUser(res.user);
    if (res.settings) setSettings(res.settings);
    if (res.dbStatus) setDbStatus(res.dbStatus);
    return res.user;
  };

  const logout = async () => {
    await setStoredToken(null);
    setUser(null);
  };

  const role = user?.role || '';
  const isAdmin = role === 'admin';
  const isManager = role === 'manager';
  const isAssistant = role === 'assistant';
  const isAccountant = role === 'accountant';
  const isFiscal = role === 'fiscal';

  const canManageServices = isAdmin || isManager || isAssistant || isFiscal;
  // Apenas o Responsável da Empresa ('fiscal') e o Admin/Dono ('admin') veem Financeiro Real (D+15) e Gastos!
  const canSeeCompanyFinance = isAdmin || isFiscal;
  // O Contador vê apenas o Portal de Faturamento DANFE (sem gastos e sem saldo bancário da empresa)
  const canSeeAccountantPortal = isAccountant;
  const canAccessCertificate =
    isAdmin || isFiscal || (isAccountant && Boolean(settings?.allowAccountantCertificate));

  return (
    <AuthContext.Provider
      value={{
        user,
        settings,
        dbStatus,
        loading,
        isAdmin,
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
