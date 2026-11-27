import React, { createContext, useContext, useState, useEffect, useMemo } from 'react';
import AsyncStorage from '@react-native-async-storage/async-storage';

const THEME_STORAGE_KEY = '@krr_theme_mode';

export const darkColors = {
  mode: 'dark',
  bg: '#070b14',
  bgSecondary: '#0d1424',
  card: '#121b2f',
  cardAlt: '#18243d',
  headerBg: '#0b1120',
  border: 'rgba(255, 255, 255, 0.09)',
  borderStrong: 'rgba(255, 255, 255, 0.18)',
  text: '#eef2fb',
  textSecondary: '#a3adc2',
  textMuted: '#6b7690',
  inputBg: '#0a101d',
  primary: '#2f7bff',
  primaryDark: '#1f63f0',
  primarySoft: 'rgba(47, 123, 255, 0.16)',
  accent: '#4fd1ff',
  success: '#10b981',
  successSoft: 'rgba(16, 185, 129, 0.16)',
  warning: '#ffb547',
  warningSoft: 'rgba(255, 181, 71, 0.16)',
  danger: '#ef4444',
  dangerSoft: 'rgba(239, 68, 68, 0.16)',
  modalOverlay: 'rgba(3, 6, 14, 0.78)',
};

export const lightColors = {
  mode: 'light',
  bg: '#f1f5fb',
  bgSecondary: '#e8eef7',
  card: '#ffffff',
  cardAlt: '#f8fafd',
  headerBg: '#ffffff',
  border: '#dce3f0',
  borderStrong: '#cbd5e1',
  text: '#0f172a',
  textSecondary: '#475569',
  textMuted: '#64748b',
  inputBg: '#f8fafc',
  primary: '#1f63f0',
  primaryDark: '#1455d9',
  primarySoft: 'rgba(31, 99, 240, 0.11)',
  accent: '#0284c7',
  success: '#059669',
  successSoft: 'rgba(5, 150, 105, 0.12)',
  warning: '#d97706',
  warningSoft: 'rgba(217, 119, 6, 0.13)',
  danger: '#dc2626',
  dangerSoft: 'rgba(220, 38, 38, 0.12)',
  modalOverlay: 'rgba(15, 23, 42, 0.55)',
};

const ThemeContext = createContext({
  theme: darkColors,
  isDark: true,
  toggleTheme: () => {},
  setThemeMode: () => {},
});

export function ThemeProvider({ children }) {
  const [mode, setMode] = useState('dark');

  useEffect(() => {
    AsyncStorage.getItem(THEME_STORAGE_KEY)
      .then((saved) => {
        if (saved === 'light' || saved === 'dark') {
          setMode(saved);
        }
      })
      .catch(() => {});
  }, []);

  const setThemeMode = async (nextMode) => {
    const valid = nextMode === 'light' ? 'light' : 'dark';
    setMode(valid);
    try {
      await AsyncStorage.setItem(THEME_STORAGE_KEY, valid);
    } catch (_e) {}
  };

  const toggleTheme = () => {
    setThemeMode(mode === 'dark' ? 'light' : 'dark');
  };

  const value = useMemo(
    () => ({
      theme: mode === 'dark' ? darkColors : lightColors,
      isDark: mode === 'dark',
      toggleTheme,
      setThemeMode,
    }),
    [mode]
  );

  return <ThemeContext.Provider value={value}>{children}</ThemeContext.Provider>;
}

export function useTheme() {
  return useContext(ThemeContext);
}
