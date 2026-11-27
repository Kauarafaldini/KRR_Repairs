import React, { createContext, useContext, useState, useEffect, useCallback } from 'react';
import { api, setStoredToken, getStoredToken } from '../services/api';

const AuthContext = createContext({
  user: null,
  dbStatus: null,
  loading: true,
  isAdmin: false,
  isManager: false,
  isAssistant: false,
  isAccountant: false,
  isFiscal: false,
  canManageServices: false,
  roleLabel: '',
  login: async () => {},
  logout: async () => {},
  refreshSession: async () => {},
});

export function AuthProvider({ children }) {
  const [user, setUser] = useState(null);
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
  const canManageServices = isAdmin || isManager || isAssistant;

  const roleLabelMap = {
    admin: '👑 Administrador',
    manager: '🔨 Chefe da Reforma',
    assistant: '📋 Assistente da Reforma',
    accountant: '👨‍💼 Contador (Escritório Fiscal)',
    fiscal: '🏢 Responsável Fiscal da Empresa',
  };

  return (
    <AuthContext.Provider
      value={{
        user,
        dbStatus,
        loading,
        isAdmin,
        isManager,
        isAssistant,
        isAccountant,
        isFiscal,
        canManageServices,
        roleLabel: roleLabelMap[role] || '👤 Usuário',
        login,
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
