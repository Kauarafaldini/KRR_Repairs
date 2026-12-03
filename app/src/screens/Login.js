import React, { useState, useEffect } from 'react';
import {
  View,
  Text,
  StyleSheet,
  TextInput,
  TouchableOpacity,
  KeyboardAvoidingView,
  Platform,
  ScrollView,
  ActivityIndicator,
  useWindowDimensions,
} from 'react-native';
import { useTheme } from '../context/ThemeContext';
import { useAuth } from '../context/AuthContext';
import { api, getApiBaseUrl, setApiBaseUrl } from '../services/api';
import { ROLES_META } from '../utils/workflow';

const QUICK_ROLES = [
  { key: 'admin', icon: '⚙️', title: 'Administrador (Sistema)', sub: 'Criador do app/site, equipe e configurações' },
  { key: 'owner', icon: '👑', title: 'Dono / Resp. Empresa', sub: 'Financeiro (D+15), Gastos, Certificado e Gestão' },
  { key: 'fiscal', icon: '🧾', title: 'Responsável Fiscal', sub: 'Conferência e envio final de Notas Fiscais' },
  { key: 'manager', icon: '🔨', title: 'Chefe da Reforma', sub: 'Serviços, Fotos e Liberação NF' },
  { key: 'assistant', icon: '📋', title: 'Assistente', sub: 'Cadastro de SS e Fotos' },
  { key: 'accountant', icon: '👨‍💼', title: 'Contador', sub: 'Portal DANFE e Anexar NF' },
];

export default function Login() {
  const { theme, isDark, toggleTheme } = useTheme();
  const { login, loginDemoRole } = useAuth();
  const { width } = useWindowDimensions();
  const isWebDesktop = Platform.OS === 'web' && width >= 880;

  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [demoLoadingRole, setDemoLoadingRole] = useState('');
  const [errorMsg, setErrorMsg] = useState('');

  const [showServerConfig, setShowServerConfig] = useState(false);
  const [serverUrl, setServerUrl] = useState('');
  const [serverSavedMsg, setServerSavedMsg] = useState('');
  const [serverOnline, setServerOnline] = useState(null);

  useEffect(() => {
    if (Platform.OS !== 'web') {
      getApiBaseUrl().then((u) => setServerUrl(u));
    }
    api.pingServer().then((res) => {
      setServerOnline(Boolean(res?.status === 'ok'));
    });
  }, []);

  const handleSaveServerUrl = async () => {
    const updated = await setApiBaseUrl(serverUrl);
    setServerUrl(updated);
    setServerSavedMsg('URL do servidor atualizada!');
    const ping = await api.pingServer();
    setServerOnline(Boolean(ping?.status === 'ok'));
    setTimeout(() => setServerSavedMsg(''), 3000);
  };

  const handleLogin = async () => {
    setErrorMsg('');
    if (!email.trim() || !password) {
      setErrorMsg('Preencha seu e-mail e sua senha para entrar.');
      return;
    }

    setSubmitting(true);
    try {
      await login(email.trim(), password);
    } catch (err) {
      setErrorMsg(err.message || 'Não foi possível realizar o login.');
    } finally {
      setSubmitting(false);
    }
  };

  const handleDemoRole = async (roleKey) => {
    setErrorMsg('');
    setDemoLoadingRole(roleKey);
    try {
      await loginDemoRole(roleKey);
    } catch (err) {
      setErrorMsg(err.message || 'Falha ao entrar na visualização rápida.');
    } finally {
      setDemoLoadingRole('');
    }
  };

  const styles = getStyles(theme, isWebDesktop);

  return (
    <KeyboardAvoidingView
      behavior={Platform.OS === 'ios' ? 'padding' : undefined}
      style={styles.screen}
    >
      <ScrollView contentContainerStyle={styles.scrollContent} keyboardShouldPersistTaps="handled">
        {/* Barra Superior */}
        <View style={styles.topRow}>
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }}>
            <View style={styles.brandBadge}>
              <Text style={styles.brandBadgeText}>KRR</Text>
            </View>
            <View
              style={[
                styles.healthPill,
                {
                  backgroundColor:
                    serverOnline === null
                      ? theme.cardAlt
                      : serverOnline
                      ? theme.successSoft
                      : theme.warningSoft,
                },
              ]}
            >
              <Text
                style={{
                  fontSize: 11,
                  fontWeight: '700',
                  color:
                    serverOnline === null
                      ? theme.textMuted
                      : serverOnline
                      ? theme.success
                      : theme.warning,
                }}
              >
                {serverOnline === null
                  ? '⏳ Verificando API...'
                  : serverOnline
                  ? '🟢 Servidor Online'
                  : '⚡ Modo Offline / Reconectando'}
              </Text>
            </View>
          </View>

          <TouchableOpacity style={styles.themeBtn} onPress={toggleTheme}>
            <Text style={styles.themeBtnText}>
              {isDark ? '☀️ Tema Claro' : '🌙 Tema Escuro'}
            </Text>
          </TouchableOpacity>
        </View>

        {/* Layout Responsivo: 2 Colunas no Desktop Web vs Coluna Compacta no Celular */}
        <View style={styles.mainLayout}>
          {/* Painel de Login Oficial */}
          <View style={styles.card}>
            <Text style={styles.platformBadge}>
              {isWebDesktop ? '💻 PORTAL WEB DESKTOP' : '📱 APLICATIVO MOBILE'}
            </Text>
            <Text style={styles.title}>KRR Reparações</Text>
            <Text style={styles.subtitle}>
              Gestão de Ordens de Serviço (SS), Tramitação de Notas Fiscais e Controle Financeiro
            </Text>

            {errorMsg ? (
              <View style={styles.errorBox}>
                <Text style={styles.errorText}>⚠️ {errorMsg}</Text>
              </View>
            ) : null}

            <Text style={styles.label}>E-mail de Acesso</Text>
            <TextInput
              style={styles.input}
              value={email}
              onChangeText={setEmail}
              placeholder="seu-email@dominio.com"
              placeholderTextColor={theme.textMuted}
              autoCapitalize="none"
              keyboardType="email-address"
            />

            <Text style={styles.label}>Senha</Text>
            <View style={styles.passwordWrapper}>
              <TextInput
                style={styles.passwordInput}
                value={password}
                onChangeText={setPassword}
                placeholder="Digite sua senha"
                placeholderTextColor={theme.textMuted}
                secureTextEntry={!showPassword}
                onSubmitEditing={handleLogin}
              />
              <TouchableOpacity
                style={styles.eyeButton}
                onPress={() => setShowPassword((prev) => !prev)}
              >
                <Text style={styles.eyeText}>{showPassword ? 'Ocultar' : 'Mostrar'}</Text>
              </TouchableOpacity>
            </View>

            <TouchableOpacity
              style={[styles.loginButton, submitting && { opacity: 0.7 }]}
              onPress={handleLogin}
              disabled={submitting || Boolean(demoLoadingRole)}
            >
              {submitting ? (
                <ActivityIndicator color="#fff" />
              ) : (
                <Text style={styles.loginButtonText}>Entrar com Credenciais</Text>
              )}
            </TouchableOpacity>

            {Platform.OS !== 'web' && (
              <View style={{ marginTop: 18 }}>
                <TouchableOpacity onPress={() => setShowServerConfig((v) => !v)}>
                  <Text style={{ color: theme.primary, fontSize: 12, fontWeight: '700' }}>
                    {showServerConfig
                      ? '▲ Ocultar Servidor API (Render)'
                      : '⚙️ Configurar URL do Servidor (Render)'}
                  </Text>
                </TouchableOpacity>
                {showServerConfig && (
                  <View style={{ marginTop: 8, gap: 8 }}>
                    <TextInput
                      style={[styles.input, { marginBottom: 4, paddingVertical: 10, fontSize: 13 }]}
                      value={serverUrl}
                      onChangeText={setServerUrl}
                      placeholder="https://seu-servico.onrender.com"
                      placeholderTextColor={theme.textMuted}
                      autoCapitalize="none"
                    />
                    <TouchableOpacity
                      style={[styles.themeBtn, { alignSelf: 'flex-start' }]}
                      onPress={handleSaveServerUrl}
                    >
                      <Text style={styles.themeBtnText}>Salvar e Testar Conexão</Text>
                    </TouchableOpacity>
                    {serverSavedMsg ? (
                      <Text style={{ color: theme.success, fontSize: 12, fontWeight: '600' }}>
                        ✓ {serverSavedMsg}
                      </Text>
                    ) : null}
                  </View>
                )}
              </View>
            )}
          </View>

          {/* Painel Temporário: Botões Rápidos para Visualizar Cada Cargo */}
          <View style={styles.demoCard}>
            <View style={styles.tempPill}>
              <Text style={styles.tempPillText}>🧪 TEMPORÁRIO • VISUALIZAÇÃO POR CARGO</Text>
            </View>
            <Text style={styles.demoTitle}>Testar Visão de Cada Função</Text>
            <Text style={styles.demoDesc}>
              Toque em qualquer função abaixo para entrar imediatamente e verificar exatamente o que cada cargo enxerga e pode fazer:
            </Text>

            <View style={styles.roleButtonsGrid}>
              {QUICK_ROLES.map((item) => {
                const isLoading = demoLoadingRole === item.key;
                return (
                  <TouchableOpacity
                    key={item.key}
                    style={[
                      styles.rolePreviewBtn,
                      isLoading && { borderColor: theme.primary, opacity: 0.8 },
                    ]}
                    onPress={() => handleDemoRole(item.key)}
                    disabled={Boolean(demoLoadingRole) || submitting}
                  >
                    <View style={styles.roleIconCircle}>
                      {isLoading ? (
                        <ActivityIndicator size="small" color={theme.primary} />
                      ) : (
                        <Text style={{ fontSize: 18 }}>{item.icon}</Text>
                      )}
                    </View>
                    <View style={{ flex: 1 }}>
                      <Text style={styles.roleBtnTitle}>{item.title}</Text>
                      <Text style={styles.roleBtnSub}>{item.sub}</Text>
                    </View>
                    <Text style={{ color: theme.primary, fontWeight: '800', fontSize: 14 }}>→</Text>
                  </TouchableOpacity>
                );
              })}
            </View>
          </View>
        </View>
      </ScrollView>
    </KeyboardAvoidingView>
  );
}

function getStyles(theme, isWebDesktop) {
  return StyleSheet.create({
    screen: {
      flex: 1,
      backgroundColor: theme.bg,
    },
    scrollContent: {
      flexGrow: 1,
      justifyContent: 'center',
      alignItems: 'center',
      padding: isWebDesktop ? 32 : 18,
    },
    topRow: {
      width: '100%',
      maxWidth: isWebDesktop ? 940 : 460,
      flexDirection: 'row',
      justifyContent: 'space-between',
      alignItems: 'center',
      marginBottom: 18,
    },
    brandBadge: {
      backgroundColor: theme.primary,
      paddingHorizontal: 14,
      paddingVertical: 8,
      borderRadius: 12,
    },
    brandBadgeText: {
      color: '#fff',
      fontWeight: '800',
      fontSize: 16,
      letterSpacing: 1,
    },
    healthPill: {
      paddingHorizontal: 10,
      paddingVertical: 6,
      borderRadius: 999,
      borderWidth: 1,
      borderColor: theme.border,
    },
    themeBtn: {
      backgroundColor: theme.card,
      borderWidth: 1,
      borderColor: theme.border,
      paddingHorizontal: 14,
      paddingVertical: 8,
      borderRadius: 10,
    },
    themeBtnText: {
      color: theme.text,
      fontSize: 13,
      fontWeight: '600',
    },
    mainLayout: {
      width: '100%',
      maxWidth: isWebDesktop ? 940 : 460,
      flexDirection: isWebDesktop ? 'row' : 'column',
      alignItems: 'stretch',
      gap: 20,
    },
    card: {
      flex: isWebDesktop ? 1.05 : undefined,
      width: '100%',
      backgroundColor: theme.card,
      borderRadius: 20,
      padding: isWebDesktop ? 30 : 22,
      borderWidth: 1,
      borderColor: theme.border,
    },
    platformBadge: {
      fontSize: 11,
      fontWeight: '800',
      color: theme.primary,
      letterSpacing: 0.8,
      marginBottom: 6,
    },
    title: {
      fontSize: 26,
      fontWeight: '800',
      color: theme.text,
      marginBottom: 6,
    },
    subtitle: {
      fontSize: 13,
      color: theme.textSecondary,
      lineHeight: 19,
      marginBottom: 22,
    },
    errorBox: {
      backgroundColor: theme.dangerSoft,
      borderWidth: 1,
      borderColor: theme.danger,
      borderRadius: 10,
      padding: 12,
      marginBottom: 16,
    },
    errorText: {
      color: theme.danger,
      fontSize: 13,
      fontWeight: '600',
    },
    label: {
      fontSize: 12,
      fontWeight: '700',
      color: theme.textSecondary,
      marginBottom: 6,
      textTransform: 'uppercase',
      letterSpacing: 0.5,
    },
    input: {
      backgroundColor: theme.inputBg,
      color: theme.text,
      borderWidth: 1,
      borderColor: theme.border,
      borderRadius: 12,
      paddingHorizontal: 14,
      paddingVertical: 13,
      fontSize: 15,
      marginBottom: 16,
    },
    passwordWrapper: {
      flexDirection: 'row',
      alignItems: 'center',
      backgroundColor: theme.inputBg,
      borderWidth: 1,
      borderColor: theme.border,
      borderRadius: 12,
      marginBottom: 22,
    },
    passwordInput: {
      flex: 1,
      color: theme.text,
      paddingHorizontal: 14,
      paddingVertical: 13,
      fontSize: 15,
    },
    eyeButton: {
      paddingHorizontal: 14,
      paddingVertical: 10,
    },
    eyeText: {
      color: theme.primary,
      fontWeight: '700',
      fontSize: 13,
    },
    loginButton: {
      backgroundColor: theme.primary,
      borderRadius: 12,
      paddingVertical: 15,
      alignItems: 'center',
      justifyContent: 'center',
    },
    loginButtonText: {
      color: '#fff',
      fontSize: 15,
      fontWeight: '800',
    },
    demoCard: {
      flex: isWebDesktop ? 0.95 : undefined,
      width: '100%',
      backgroundColor: theme.card,
      borderRadius: 20,
      padding: isWebDesktop ? 26 : 20,
      borderWidth: 1,
      borderColor: theme.borderStrong,
    },
    tempPill: {
      alignSelf: 'flex-start',
      backgroundColor: theme.warningSoft,
      borderWidth: 1,
      borderColor: theme.warning,
      paddingHorizontal: 10,
      paddingVertical: 4,
      borderRadius: 8,
      marginBottom: 10,
    },
    tempPillText: {
      color: theme.warning,
      fontSize: 10,
      fontWeight: '800',
      letterSpacing: 0.5,
    },
    demoTitle: {
      fontSize: 19,
      fontWeight: '800',
      color: theme.text,
      marginBottom: 4,
    },
    demoDesc: {
      fontSize: 12,
      color: theme.textSecondary,
      lineHeight: 18,
      marginBottom: 14,
    },
    roleButtonsGrid: {
      gap: 9,
    },
    rolePreviewBtn: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 12,
      backgroundColor: theme.cardAlt,
      borderWidth: 1,
      borderColor: theme.border,
      borderRadius: 12,
      paddingHorizontal: 12,
      paddingVertical: 11,
    },
    roleIconCircle: {
      width: 38,
      height: 38,
      borderRadius: 10,
      backgroundColor: theme.card,
      borderWidth: 1,
      borderColor: theme.border,
      alignItems: 'center',
      justifyContent: 'center',
    },
    roleBtnTitle: {
      fontSize: 14,
      fontWeight: '800',
      color: theme.text,
    },
    roleBtnSub: {
      fontSize: 11,
      color: theme.textSecondary,
      marginTop: 1,
    },
  });
}
