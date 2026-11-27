import React, { useState } from 'react';
import { View, Text, StyleSheet, TouchableOpacity, ScrollView } from 'react-native';
import { useTheme } from '../context/ThemeContext';
import { useAuth } from '../context/AuthContext';
import Dashboard from './Dashboard';
import TruckHistory from './TruckHistory';
import FinancialReport from './FinancialReport';
import AdminPanel from './AdminPanel';

export default function MainShell({ navigation }) {
  const { theme, isDark, toggleTheme } = useTheme();
  const { user, isAdmin, isManager, isAssistant, isAccountant, isFiscal, canManageServices, roleLabel, logout } = useAuth();
  const styles = getStyles(theme);

  // Montagem das abas baseadas no cargo:
  const tabs = [];
  if (canManageServices || isFiscal) {
    tabs.push({ key: 'services', label: '🔧 Serviços & Notas' });
  }
  tabs.push({ key: 'history', label: '🚛 Prontuário (Chassi/Placa)' });
  if (isAdmin || isAccountant || isFiscal) {
    tabs.push({ key: 'financial', label: '📊 Relatório Financeiro (DANFE)' });
  }
  if (isAdmin) {
    tabs.push({ key: 'admin', label: '⚙️ Equipe & Certificado' });
  }

  const defaultTab = canManageServices || isFiscal ? 'services' : 'financial';
  const [activeTab, setActiveTab] = useState(defaultTab);
  const [historyFilterChassi, setHistoryFilterChassi] = useState('');

  const handleOpenTruckHistory = (chassiOrPlaca) => {
    setHistoryFilterChassi(String(chassiOrPlaca || '').trim());
    setActiveTab('history');
  };

  return (
    <View style={styles.root}>
      {/* Top Navbar */}
      <View style={styles.topHeader}>
        <View style={styles.topHeaderInner}>
          <View style={styles.brandGroup}>
            <View style={styles.logoBox}>
              <Text style={styles.logoText}>KRR</Text>
            </View>
            <View>
              <Text style={styles.brandName}>KRR Reparações</Text>
              <Text style={styles.userRoleText}>
                {roleLabel} • {user?.name || user?.email}
              </Text>
            </View>
          </View>

          <View style={styles.headerActions}>
            <TouchableOpacity style={styles.themeToggleBtn} onPress={toggleTheme}>
              <Text style={styles.themeToggleText}>
                {isDark ? '☀️ Claro' : '🌙 Escuro'}
              </Text>
            </TouchableOpacity>
            <TouchableOpacity style={styles.logoutBtn} onPress={logout}>
              <Text style={styles.logoutText}>Sair</Text>
            </TouchableOpacity>
          </View>
        </View>

        {/* Navigation Tabs */}
        {tabs.length > 1 ? (
          <ScrollView
            horizontal
            showsHorizontalScrollIndicator={false}
            contentContainerStyle={styles.tabsBar}
          >
            {tabs.map((tab) => {
              const active = activeTab === tab.key;
              return (
                <TouchableOpacity
                  key={tab.key}
                  style={[styles.tabButton, active && styles.tabButtonActive]}
                  onPress={() => setActiveTab(tab.key)}
                >
                  <Text style={[styles.tabButtonText, active && styles.tabButtonTextActive]}>
                    {tab.label}
                  </Text>
                </TouchableOpacity>
              );
            })}
          </ScrollView>
        ) : null}
      </View>

      {/* Active Tab Content */}
      <View style={styles.body}>
        {activeTab === 'services' ? (
          <Dashboard
            navigation={navigation}
            onOpenTruckHistory={handleOpenTruckHistory}
            onOpenFinancial={() => setActiveTab('financial')}
          />
        ) : null}
        {activeTab === 'history' ? (
          <TruckHistory
            initialQuery={historyFilterChassi}
            onClearInitialQuery={() => setHistoryFilterChassi('')}
          />
        ) : null}
        {activeTab === 'financial' ? <FinancialReport /> : null}
        {activeTab === 'admin' && isAdmin ? <AdminPanel /> : null}
      </View>
    </View>
  );
}

function getStyles(theme) {
  return StyleSheet.create({
    root: {
      flex: 1,
      backgroundColor: theme.bg,
    },
    topHeader: {
      backgroundColor: theme.headerBg,
      borderBottomWidth: 1,
      borderBottomColor: theme.border,
      paddingTop: 12,
    },
    topHeaderInner: {
      maxWidth: 1060,
      width: '100%',
      alignSelf: 'center',
      paddingHorizontal: 16,
      paddingBottom: 10,
      flexDirection: 'row',
      justifyContent: 'space-between',
      alignItems: 'center',
      flexWrap: 'wrap',
      gap: 10,
    },
    brandGroup: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 10,
    },
    logoBox: {
      backgroundColor: theme.primary,
      paddingHorizontal: 11,
      paddingVertical: 7,
      borderRadius: 10,
    },
    logoText: {
      color: '#fff',
      fontWeight: '800',
      fontSize: 14,
      letterSpacing: 0.8,
    },
    brandName: {
      color: theme.text,
      fontSize: 16,
      fontWeight: '800',
    },
    userRoleText: {
      color: theme.textSecondary,
      fontSize: 12,
    },
    headerActions: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 8,
    },
    themeToggleBtn: {
      backgroundColor: theme.cardAlt,
      borderWidth: 1,
      borderColor: theme.borderStrong,
      paddingHorizontal: 12,
      paddingVertical: 7,
      borderRadius: 9,
    },
    themeToggleText: {
      color: theme.text,
      fontSize: 12,
      fontWeight: '700',
    },
    logoutBtn: {
      backgroundColor: theme.dangerSoft,
      paddingHorizontal: 12,
      paddingVertical: 7,
      borderRadius: 9,
    },
    logoutText: {
      color: theme.danger,
      fontSize: 12,
      fontWeight: '700',
    },
    tabsBar: {
      maxWidth: 1060,
      width: '100%',
      alignSelf: 'center',
      paddingHorizontal: 16,
      gap: 8,
    },
    tabButton: {
      paddingVertical: 10,
      paddingHorizontal: 14,
      borderBottomWidth: 3,
      borderBottomColor: 'transparent',
    },
    tabButtonActive: {
      borderBottomColor: theme.primary,
    },
    tabButtonText: {
      color: theme.textSecondary,
      fontSize: 14,
      fontWeight: '600',
    },
    tabButtonTextActive: {
      color: theme.primary,
      fontWeight: '800',
    },
    body: {
      flex: 1,
    },
  });
}
