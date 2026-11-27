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
} from 'react-native';
import { useTheme } from '../context/ThemeContext';
import { useAuth } from '../context/AuthContext';
import { getApiBaseUrl, setApiBaseUrl } from '../services/api';

export default function Login() {
  const { theme, isDark, toggleTheme } = useTheme();
  const { login } = useAuth();

  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [errorMsg, setErrorMsg] = useState('');
  const [showServerConfig, setShowServerConfig] = useState(false);
  const [serverUrl, setServerUrl] = useState('');
  const [serverSavedMsg, setServerSavedMsg] = useState('');

  useEffect(() => {
    if (Platform.OS !== 'web') {
      getApiBaseUrl().then((u) => setServerUrl(u));
    }
  }, []);

  const handleSaveServerUrl = async () => {
    const updated = await setApiBaseUrl(serverUrl);
    setServerUrl(updated);
    setServerSavedMsg('URL do servidor atualizada!');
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

  const styles = getStyles(theme);

  return (
    <KeyboardAvoidingView
      behavior={Platform.OS === 'ios' ? 'padding' : undefined}
      style={styles.screen}
    >
      <ScrollView contentContainerStyle={styles.scrollContent} keyboardShouldPersistTaps="handled">
        <View style={styles.topRow}>
          <View style={styles.brandBadge}>
            <Text style={styles.brandBadgeText}>KRR</Text>
          </View>
          <TouchableOpacity style={styles.themeBtn} onPress={toggleTheme}>
            <Text style={styles.themeBtnText}>
              {isDark ? '☀️ Tema Claro' : '🌙 Tema Escuro'}
            </Text>
          </TouchableOpacity>
        </View>

        <View style={styles.card}>
          <Text style={styles.title}>KRR Reparações</Text>
          <Text style={styles.subtitle}>
            Gestão de Ordens de Serviço (SS), Faturamento e Portal Contábil DANFE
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
            disabled={submitting}
          >
            {submitting ? (
              <ActivityIndicator color="#fff" />
            ) : (
              <Text style={styles.loginButtonText}>Entrar no Sistema</Text>
            )}
          </TouchableOpacity>

          <View style={styles.infoFooter}>
            <Text style={styles.infoFooterTitle}>Perfis suportados:</Text>
            <Text style={styles.infoFooterText}>
              • <Text style={{ fontWeight: '700', color: theme.text }}>Administrador:</Text> Gestão de SS por foto, valores, acesso do contador e certificado digital.
            </Text>
            <Text style={styles.infoFooterText}>
              • <Text style={{ fontWeight: '700', color: theme.text }}>Contador:</Text> Relatório financeiro mensal, dados fiscais e certificado para emissão de DANFE de Serviço.
            </Text>

            {Platform.OS !== 'web' && (
              <View style={{ marginTop: 10 }}>
                <TouchableOpacity onPress={() => setShowServerConfig((v) => !v)}>
                  <Text style={{ color: theme.primary, fontSize: 12, fontWeight: '700' }}>
                    {showServerConfig ? '▲ Ocultar Servidor API (Render)' : '⚙️ Configurar URL do Servidor (Render)'}
                  </Text>
                </TouchableOpacity>
                {showServerConfig && (
                  <View style={{ marginTop: 8, gap: 8 }}>
                    <TextInput
                      style={[styles.input, { marginBottom: 4, paddingVertical: 10, fontSize: 13 }]}
                      value={serverUrl}
                      onChangeText={setServerUrl}
                      placeholder="https://seu-app.onrender.com"
                      placeholderTextColor={theme.textMuted}
                      autoCapitalize="none"
                    />
                    <TouchableOpacity
                      style={[styles.themeBtn, { alignSelf: 'flex-start' }]}
                      onPress={handleSaveServerUrl}
                    >
                      <Text style={styles.themeBtnText}>Salvar URL da API</Text>
                    </TouchableOpacity>
                    {serverSavedMsg ? (
                      <Text style={{ color: theme.success || '#10b981', fontSize: 12, fontWeight: '600' }}>
                        ✓ {serverSavedMsg}
                      </Text>
                    ) : null}
                  </View>
                )}
              </View>
            )}
          </View>
        </View>
      </ScrollView>
    </KeyboardAvoidingView>
  );
}

function getStyles(theme) {
  return StyleSheet.create({
    screen: {
      flex: 1,
      backgroundColor: theme.bg,
    },
    scrollContent: {
      flexGrow: 1,
      justifyContent: 'center',
      alignItems: 'center',
      padding: 20,
    },
    topRow: {
      width: '100%',
      maxWidth: 440,
      flexDirection: 'row',
      justifyContent: 'space-between',
      alignItems: 'center',
      marginBottom: 16,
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
    card: {
      width: '100%',
      maxWidth: 440,
      backgroundColor: theme.card,
      borderRadius: 20,
      padding: 28,
      borderWidth: 1,
      borderColor: theme.border,
    },
    title: {
      fontSize: 26,
      fontWeight: '800',
      color: theme.text,
      marginBottom: 6,
    },
    subtitle: {
      fontSize: 14,
      color: theme.textSecondary,
      lineHeight: 20,
      marginBottom: 24,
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
      fontSize: 13,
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
      fontSize: 16,
      fontWeight: '700',
    },
    infoFooter: {
      marginTop: 24,
      paddingTop: 16,
      borderTopWidth: 1,
      borderTopColor: theme.border,
      gap: 6,
    },
    infoFooterTitle: {
      fontSize: 12,
      fontWeight: '700',
      color: theme.textMuted,
      textTransform: 'uppercase',
      marginBottom: 2,
    },
    infoFooterText: {
      fontSize: 12,
      color: theme.textSecondary,
      lineHeight: 18,
    },
  });
}
