import React, { useState, useEffect } from 'react';
import {
  View,
  Text,
  StyleSheet,
  TouchableOpacity,
  Platform,
  useWindowDimensions,
  SafeAreaView,
} from 'react-native';
import { useTheme } from '../context/ThemeContext';
import { useAuth } from '../context/AuthContext';
import Dashboard from './Dashboard';
import ActiveTrucks from './ActiveTrucks';
import TruckHistory from './TruckHistory';
import FinancialReport from './FinancialReport';
import AdminPanel from './AdminPanel';

export default function MainShell({ navigation }) {
  const { theme, isDark, toggleTheme } = useTheme();
  const {
    user,
    dbStatus,
    isAdmin,
    isOwner,
    isAccountant,
    canManageServices,
    canSeeCompanyFinance,
    canSeeAccountantPortal,
    roleLabel,
    logout,
  } = useAuth();

  const { width } = useWindowDimensions();
  const isWebDesktop = Platform.OS === 'web' && width >= 840;
  const styles = getStyles(theme, isWebDesktop);

  // Abas estritamente filtradas pelas permissões do cargo
  const tabs = [];
  if (canManageServices) {
    tabs.push({
      key: 'services',
      icon: '🔧',
      shortLabel: 'Serviços',
      desktopLabel: 'Ordens de Serviço (SS)',
    });
    tabs.push({
      key: 'active_trucks',
      icon: '🛠️',
      shortLabel: 'Em Trabalho',
      desktopLabel: 'Caminhões em Trabalho',
    });
  }
  tabs.push({
    key: 'history',
    icon: '🚛',
    shortLabel: 'Prontuário',
    desktopLabel: 'Prontuário por Chassi',
  });

  // Somente Responsável da Empresa ('fiscal') e Admin/Dono veem Financeiro
  if (canSeeCompanyFinance) {
    tabs.push({
      key: 'financial',
      icon: '💰',
      shortLabel: 'Financeiro',
      desktopLabel: 'Financeiro',
    });
  }

  // O Contador e o Resp. Fiscal veem o Portal DANFE (sem gastos privados da empresa)
  if (canSeeAccountantPortal && !canSeeCompanyFinance) {
    tabs.push({
      key: 'danfe_portal',
      icon: '🧾',
      shortLabel: 'DANFE',
      desktopLabel: isAccountant ? 'Portal Contábil (DANFE)' : 'Portal Fiscal (DANFE)',
    });
  }

  if (isAdmin || isOwner) {
    tabs.push({
      key: 'admin',
      icon: '⚙️',
      shortLabel: 'Config',
      desktopLabel: isAdmin ? 'Configurações & Equipe' : 'Configurações & Preços',
    });
  }

  const defaultTab = canManageServices ? 'services' : canSeeAccountantPortal ? 'danfe_portal' : 'history';
  const [activeTab, setActiveTab] = useState(defaultTab);
  const [historyFilterChassi, setHistoryFilterChassi] = useState('');

  useEffect(() => {
    if (!tabs.some((t) => t.key === activeTab)) {
      setActiveTab(defaultTab);
    }
  }, [user?.role]);

  const handleOpenTruckHistory = (chassiOrPlaca) => {
    setHistoryFilterChassi(String(chassiOrPlaca || '').trim());
    setActiveTab('history');
  };

  const canOpenSettings = isAdmin || isOwner;

  const renderContent = () => {
    if (activeTab === 'services' && canManageServices) {
      return (
        <Dashboard
          navigation={navigation}
          onOpenTruckHistory={handleOpenTruckHistory}
          onOpenFinancial={
            canSeeCompanyFinance ? () => setActiveTab('financial') : undefined
          }
          onOpenSettings={
            canOpenSettings ? () => setActiveTab('admin') : undefined
          }
        />
      );
    }
    if (activeTab === 'active_trucks' && canManageServices) {
      return (
        <ActiveTrucks
          navigation={navigation}
          onOpenTruckHistory={handleOpenTruckHistory}
        />
      );
    }
    if (activeTab === 'history') {
      return (
        <TruckHistory
          initialQuery={historyFilterChassi}
          onClearInitialQuery={() => setHistoryFilterChassi('')}
        />
      );
    }
    if (activeTab === 'financial' && canSeeCompanyFinance) {
      return (
        <FinancialReport
          mode="company"
          onOpenSettings={canOpenSettings ? () => setActiveTab('admin') : undefined}
        />
      );
    }
    if (activeTab === 'danfe_portal' && canSeeAccountantPortal) {
      return <FinancialReport mode="accountant_only" />;
    }
    if (activeTab === 'admin' && canOpenSettings) {
      return <AdminPanel />;
    }
    return null;
  };

  // =========================================================================
  // LAYOUT 1: WEB DESKTOP (Sidebar Lateral Fixa + Área de Trabalho Ampla)
  // =========================================================================
  if (isWebDesktop) {
    return (
      <View style={styles.desktopRoot}>
        {/* Sidebar Lateral */}
        <View style={styles.sidebar}>
          <View>
            <View style={styles.sidebarBrand}>
              <View style={styles.logoBox}>
                <Text style={styles.logoText}>KRR</Text>
              </View>
              <View style={{ flex: 1 }}>
                <Text style={styles.brandName}>KRR Reparações</Text>
                {isAdmin ? (
                  <Text
                    style={[
                      styles.dbModeText,
                      {
                        color: dbStatus?.mongoConnected ? theme.success : theme.danger,
                      },
                    ]}
                  >
                    {dbStatus?.mongoConnected
                      ? '🟢 Banco Conectado (MongoDB)'
                      : '🔴 Banco Desconectado'}
                  </Text>
                ) : (
                  <Text style={[styles.dbModeText, { color: theme.textMuted }]}>
                    Gestão de Serviços
                  </Text>
                )}
              </View>
            </View>

            {/* Card do Usuário e Cargo */}
            <View style={styles.userCard}>
              <Text style={styles.userCardRole}>{roleLabel}</Text>
              <Text style={styles.userCardName} numberOfLines={1}>
                {user?.name || user?.email}
              </Text>
              {user?.isDemoPreview ? (
                <TouchableOpacity style={styles.switchRoleBanner} onPress={logout}>
                  <Text style={styles.switchRoleBannerText}>
                    🔄 Trocar Cargo de Teste
                  </Text>
                </TouchableOpacity>
              ) : null}
            </View>

            {/* Menu Lateral */}
            <View style={styles.sidebarMenu}>
              <Text style={styles.menuSectionLabel}>NAVEGAÇÃO</Text>
              {tabs.map((tab) => {
                const active = activeTab === tab.key;
                return (
                  <TouchableOpacity
                    key={tab.key}
                    style={[styles.sidebarItem, active && styles.sidebarItemActive]}
                    onPress={() => setActiveTab(tab.key)}
                  >
                    <Text style={{ fontSize: 16 }}>{tab.icon}</Text>
                    <Text
                      style={[
                        styles.sidebarItemText,
                        active && styles.sidebarItemTextActive,
                      ]}
                    >
                      {tab.desktopLabel}
                    </Text>
                  </TouchableOpacity>
                );
              })}
            </View>
          </View>

          {/* Rodapé da Sidebar */}
          <View style={styles.sidebarFooter}>
            <TouchableOpacity style={styles.sidebarFooterBtn} onPress={toggleTheme}>
              <Text style={styles.sidebarFooterBtnText}>
                {isDark ? '☀️ Mudar p/ Tema Claro' : '🌙 Mudar p/ Tema Escuro'}
              </Text>
            </TouchableOpacity>
            <TouchableOpacity style={styles.logoutBtnDesktop} onPress={logout}>
              <Text style={styles.logoutText}>Sair da Conta</Text>
            </TouchableOpacity>
          </View>
        </View>

        {/* Área Principal Desktop */}
        <View style={styles.desktopMain}>{renderContent()}</View>
      </View>
    );
  }

  // =========================================================================
  // LAYOUT 2: CELULAR / MOBILE (Header Compacto + Barra Inferior Nativa)
  // =========================================================================
  return (
    <SafeAreaView style={styles.mobileRoot}>
      <View style={styles.mobileHeader}>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10, flex: 1 }}>
          <View style={styles.logoBoxSmall}>
            <Text style={styles.logoTextSmall}>KRR</Text>
          </View>
          <View style={{ flex: 1 }}>
            <Text style={styles.brandNameMobile} numberOfLines={1}>
              KRR Reparações
            </Text>
            <Text style={styles.mobileRoleSub} numberOfLines={1}>
              {roleLabel}
            </Text>
          </View>
        </View>

        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
          <TouchableOpacity style={styles.iconBtnMobile} onPress={toggleTheme}>
            <Text style={{ fontSize: 15 }}>{isDark ? '☀️' : '🌙'}</Text>
          </TouchableOpacity>
          <TouchableOpacity style={styles.logoutBtnMobile} onPress={logout}>
            <Text style={styles.logoutTextMobile}>
              {user?.isDemoPreview ? 'Trocar Cargo' : 'Sair'}
            </Text>
          </TouchableOpacity>
        </View>
      </View>

      <View style={styles.mobileBody}>{renderContent()}</View>

      {/* Bottom Tab Bar exclusiva da visualização Mobile */}
      {tabs.length > 1 ? (
        <View style={styles.bottomTabBar}>
          {tabs.map((tab) => {
            const active = activeTab === tab.key;
            return (
              <TouchableOpacity
                key={tab.key}
                style={styles.bottomTabItem}
                onPress={() => setActiveTab(tab.key)}
              >
                <View
                  style={[
                    styles.bottomIconPill,
                    active && { backgroundColor: theme.primarySoft },
                  ]}
                >
                  <Text style={{ fontSize: 17 }}>{tab.icon}</Text>
                </View>
                <Text
                  style={[
                    styles.bottomTabLabel,
                    active && { color: theme.primary, fontWeight: '800' },
                  ]}
                  numberOfLines={1}
                >
                  {tab.shortLabel}
                </Text>
              </TouchableOpacity>
            );
          })}
        </View>
      ) : null}
    </SafeAreaView>
  );
}

function getStyles(theme) {
  return StyleSheet.create({
    desktopRoot: {
      flex: 1,
      flexDirection: 'row',
      backgroundColor: theme.bg,
    },
    sidebar: {
      width: 265,
      backgroundColor: theme.headerBg,
      borderRightWidth: 1,
      borderRightColor: theme.border,
      padding: 18,
      justifyContent: 'space-between',
    },
    sidebarBrand: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 12,
      marginBottom: 18,
    },
    logoBox: {
      backgroundColor: theme.primary,
      paddingHorizontal: 12,
      paddingVertical: 9,
      borderRadius: 12,
    },
    logoText: {
      color: '#fff',
      fontWeight: '900',
      fontSize: 16,
      letterSpacing: 1,
    },
    brandName: {
      fontSize: 17,
      fontWeight: '800',
      color: theme.text,
    },
    dbModeText: {
      fontSize: 11,
      color: theme.success,
      fontWeight: '600',
      marginTop: 2,
    },
    userCard: {
      backgroundColor: theme.cardAlt,
      borderWidth: 1,
      borderColor: theme.border,
      borderRadius: 14,
      padding: 12,
      marginBottom: 20,
    },
    userCardRole: {
      fontSize: 12,
      fontWeight: '800',
      color: theme.primary,
    },
    userCardName: {
      fontSize: 13,
      fontWeight: '600',
      color: theme.text,
      marginTop: 3,
    },
    switchRoleBanner: {
      marginTop: 8,
      backgroundColor: theme.warningSoft,
      borderWidth: 1,
      borderColor: theme.warning,
      borderRadius: 8,
      paddingVertical: 6,
      alignItems: 'center',
    },
    switchRoleBannerText: {
      color: theme.warning,
      fontSize: 11,
      fontWeight: '800',
    },
    sidebarMenu: {
      gap: 6,
    },
    menuSectionLabel: {
      fontSize: 10,
      fontWeight: '800',
      color: theme.textMuted,
      letterSpacing: 0.8,
      marginBottom: 4,
      paddingHorizontal: 6,
    },
    sidebarItem: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 10,
      paddingVertical: 11,
      paddingHorizontal: 12,
      borderRadius: 12,
    },
    sidebarItemActive: {
      backgroundColor: theme.primary,
    },
    sidebarItemText: {
      fontSize: 14,
      fontWeight: '700',
      color: theme.textSecondary,
    },
    sidebarItemTextActive: {
      color: '#fff',
      fontWeight: '800',
    },
    sidebarFooter: {
      gap: 8,
      paddingTop: 14,
      borderTopWidth: 1,
      borderTopColor: theme.border,
    },
    sidebarFooterBtn: {
      backgroundColor: theme.card,
      borderWidth: 1,
      borderColor: theme.border,
      borderRadius: 10,
      paddingVertical: 10,
      alignItems: 'center',
    },
    sidebarFooterBtnText: {
      color: theme.text,
      fontSize: 12,
      fontWeight: '700',
    },
    logoutBtnDesktop: {
      backgroundColor: theme.dangerSoft,
      borderWidth: 1,
      borderColor: theme.danger,
      borderRadius: 10,
      paddingVertical: 10,
      alignItems: 'center',
    },
    logoutText: {
      color: theme.danger,
      fontSize: 13,
      fontWeight: '800',
    },
    desktopMain: {
      flex: 1,
      backgroundColor: theme.bg,
    },

    // MOBILE STYLES
    mobileRoot: {
      flex: 1,
      backgroundColor: theme.bg,
    },
    mobileHeader: {
      backgroundColor: theme.headerBg,
      borderBottomWidth: 1,
      borderBottomColor: theme.border,
      paddingHorizontal: 14,
      paddingVertical: 10,
      flexDirection: 'row',
      justifyContent: 'space-between',
      alignItems: 'center',
      gap: 8,
    },
    logoBoxSmall: {
      backgroundColor: theme.primary,
      paddingHorizontal: 9,
      paddingVertical: 6,
      borderRadius: 9,
    },
    logoTextSmall: {
      color: '#fff',
      fontWeight: '900',
      fontSize: 13,
    },
    brandNameMobile: {
      fontSize: 15,
      fontWeight: '800',
      color: theme.text,
    },
    mobileRoleSub: {
      fontSize: 11,
      color: theme.primary,
      fontWeight: '700',
    },
    iconBtnMobile: {
      backgroundColor: theme.card,
      borderWidth: 1,
      borderColor: theme.border,
      width: 36,
      height: 36,
      borderRadius: 10,
      alignItems: 'center',
      justifyContent: 'center',
    },
    logoutBtnMobile: {
      backgroundColor: theme.dangerSoft,
      borderWidth: 1,
      borderColor: theme.danger,
      paddingHorizontal: 10,
      paddingVertical: 7,
      borderRadius: 9,
    },
    logoutTextMobile: {
      color: theme.danger,
      fontSize: 12,
      fontWeight: '800',
    },
    mobileBody: {
      flex: 1,
    },
    bottomTabBar: {
      flexDirection: 'row',
      backgroundColor: theme.headerBg,
      borderTopWidth: 1,
      borderTopColor: theme.border,
      paddingVertical: 6,
      paddingHorizontal: 4,
    },
    bottomTabItem: {
      flex: 1,
      alignItems: 'center',
      justifyContent: 'center',
      gap: 2,
    },
    bottomIconPill: {
      paddingHorizontal: 14,
      paddingVertical: 3,
      borderRadius: 999,
    },
    bottomTabLabel: {
      fontSize: 11,
      fontWeight: '600',
      color: theme.textSecondary,
    },
  });
}
