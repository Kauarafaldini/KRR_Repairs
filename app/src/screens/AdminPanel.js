import React, { useState, useEffect, useCallback } from 'react';
import {
  View,
  Text,
  StyleSheet,
  ScrollView,
  TextInput,
  TouchableOpacity,
  Platform,
  Alert,
  ActivityIndicator,
} from 'react-native';
import { useTheme } from '../context/ThemeContext';
import { useAuth } from '../context/AuthContext';
import { api } from '../services/api';

export default function AdminPanel() {
  const { theme } = useTheme();
  const { user, dbStatus, refreshSession } = useAuth();
  const styles = getStyles(theme);

  const [accountants, setAccountants] = useState([]);
  const [certInfo, setCertInfo] = useState(null);
  const [loading, setLoading] = useState(true);

  // Novo Contador states
  const [accName, setAccName] = useState('');
  const [accEmail, setAccEmail] = useState('');
  const [accPassword, setAccPassword] = useState('');
  const [creatingAcc, setCreatingAcc] = useState(false);

  // Certificado Digital states
  const [selectedCertFile, setSelectedCertFile] = useState(null); // { fileName, mimeType, fileBase64, size }
  const [certPassword, setCertPassword] = useState('');
  const [cnpjEmpresa, setCnpjEmpresa] = useState('');
  const [razaoSocial, setRazaoSocial] = useState('KRR Reparações');
  const [inscricaoMunicipal, setInscricaoMunicipal] = useState('');
  const [validUntil, setValidUntil] = useState('');
  const [certNotes, setCertNotes] = useState('');
  const [uploadingCert, setUploadingCert] = useState(false);

  // Alterar senha Admin
  const [currentPwd, setCurrentPwd] = useState('');
  const [newPwd, setNewPwd] = useState('');
  const [changingPwd, setChangingPwd] = useState(false);

  const notify = (title, msg) => {
    if (Platform.OS === 'web' && typeof window !== 'undefined') {
      window.alert(`${title}: ${msg}`);
    } else {
      Alert.alert(title, msg);
    }
  };

  const loadAdminData = useCallback(async () => {
    setLoading(true);
    try {
      const [accList, certRes] = await Promise.all([
        api.listAccountants(),
        api.getCertificateInfo(),
      ]);
      setAccountants(accList);
      if (certRes?.certificate) {
        setCertInfo(certRes.certificate);
        setCnpjEmpresa(certRes.certificate.cnpjEmpresa || '');
        setRazaoSocial(certRes.certificate.razaoSocial || 'KRR Reparações');
        setInscricaoMunicipal(certRes.certificate.inscricaoMunicipal || '');
        setValidUntil(certRes.certificate.validUntil || '');
        setCertNotes(certRes.certificate.notes || '');
      } else {
        setCertInfo(null);
      }
      refreshSession();
    } catch (err) {
      notify('Erro', err.message || 'Falha ao carregar painel administrativo.');
    } finally {
      setLoading(false);
    }
  }, [refreshSession]);

  useEffect(() => {
    loadAdminData();
  }, [loadAdminData]);

  const handleCreateAccountant = async () => {
    if (!accName.trim() || !accEmail.trim() || !accPassword) {
      notify('Atenção', 'Preencha o nome, e-mail e senha para o contador.');
      return;
    }
    setCreatingAcc(true);
    try {
      await api.createAccountant({
        name: accName.trim(),
        email: accEmail.trim(),
        password: accPassword,
      });
      setAccName('');
      setAccEmail('');
      setAccPassword('');
      notify('Sucesso', 'Acesso do contador criado com sucesso!');
      loadAdminData();
    } catch (err) {
      notify('Erro', err.message || 'Erro ao criar contador.');
    } finally {
      setCreatingAcc(false);
    }
  };

  const handleToggleAccountant = async (acc) => {
    try {
      await api.updateAccountant(acc.id, { active: !acc.active });
      loadAdminData();
    } catch (err) {
      notify('Erro', err.message);
    }
  };

  const handleDeleteAccountant = async (acc) => {
    if (Platform.OS === 'web' && typeof window !== 'undefined') {
      if (!window.confirm(`Remover o acesso do contador ${acc.email}?`)) return;
    }
    try {
      await api.deleteAccountant(acc.id);
      loadAdminData();
    } catch (err) {
      notify('Erro', err.message);
    }
  };

  const handlePickCertificateFile = () => {
    if (Platform.OS === 'web' && typeof document !== 'undefined') {
      const input = document.createElement('input');
      input.type = 'file';
      input.accept = '.pfx,.p12,application/x-pkcs12';
      input.onchange = () => {
        const file = input.files && input.files[0];
        if (!file) return;
        const reader = new FileReader();
        reader.onload = () => {
          const dataUrl = String(reader.result || '');
          const base64 = dataUrl.includes('base64,') ? dataUrl.split('base64,')[1] : dataUrl;
          setSelectedCertFile({
            fileName: file.name,
            mimeType: file.type || 'application/x-pkcs12',
            fileBase64: base64,
            size: file.size,
          });
        };
        reader.readAsDataURL(file);
      };
      input.click();
    } else {
      notify(
        'Upload de Certificado',
        'Para selecionar o arquivo .pfx/.p12, acesse pelo navegador Web ou transfira o arquivo para o dispositivo.'
      );
    }
  };

  const handleUploadCertificate = async () => {
    if (!selectedCertFile && !certInfo) {
      notify('Arquivo obrigatório', 'Selecione o arquivo .pfx ou .p12 do seu Certificado Digital.');
      return;
    }

    setUploadingCert(true);
    try {
      let base64ToSave = selectedCertFile?.fileBase64;
      let fileNameToSave = selectedCertFile?.fileName;
      let mimeToSave = selectedCertFile?.mimeType;

      if (!base64ToSave && certInfo) {
        const existingData = await api.downloadCertificateData();
        base64ToSave = existingData.fileBase64;
        fileNameToSave = existingData.fileName;
        mimeToSave = existingData.mimeType;
      }

      await api.uploadCertificate({
        fileName: fileNameToSave,
        mimeType: mimeToSave || 'application/x-pkcs12',
        fileBase64: base64ToSave,
        certPassword: certPassword || certInfo?.certPassword || '',
        cnpjEmpresa,
        razaoSocial,
        inscricaoMunicipal,
        validUntil,
        notes: certNotes,
      });

      setSelectedCertFile(null);
      setCertPassword('');
      notify('Sucesso', 'Certificado digital salvo e disponibilizado para o contador!');
      loadAdminData();
    } catch (err) {
      notify('Erro', err.message || 'Falha ao enviar certificado.');
    } finally {
      setUploadingCert(false);
    }
  };

  const handleRemoveCertificate = async () => {
    if (Platform.OS === 'web' && typeof window !== 'undefined') {
      if (!window.confirm('Deseja remover o certificado digital salvo?')) return;
    }
    try {
      await api.deleteCertificate();
      setCertInfo(null);
      loadAdminData();
    } catch (err) {
      notify('Erro', err.message);
    }
  };

  const handleChangeAdminPassword = async () => {
    if (!currentPwd || newPwd.length < 6) {
      notify('Atenção', 'Informe sua senha atual e uma nova senha de no mínimo 6 caracteres.');
      return;
    }
    setChangingPwd(true);
    try {
      await api.changePassword(currentPwd, newPwd);
      setCurrentPwd('');
      setNewPwd('');
      notify('Sucesso', 'Sua senha de administrador foi alterada!');
    } catch (err) {
      notify('Erro', err.message);
    } finally {
      setChangingPwd(false);
    }
  };

  return (
    <ScrollView style={styles.screen} contentContainerStyle={styles.content}>
      <Text style={styles.pageTitle}>⚙️ Painel do Administrador</Text>
      <Text style={styles.pageSubtitle}>
        Logado como <Text style={{ fontWeight: '800', color: theme.text }}>{user?.email}</Text>
      </Text>

      {loading ? (
        <ActivityIndicator color={theme.primary} style={{ marginVertical: 20 }} />
      ) : null}

      {/* SEÇÃO 1: ACESSO DO CONTADOR */}
      <View style={styles.sectionCard}>
        <Text style={styles.sectionTitle}>👨‍💼 Criar e Gerenciar Acesso do Contador</Text>
        <Text style={styles.sectionDesc}>
          O contador terá acesso exclusivo ao Relatório Financeiro para emitir a DANFE de Serviço e baixar o certificado digital.
        </Text>

        <View style={styles.rowWrap}>
          <View style={{ flex: 1, minWidth: 200 }}>
            <Text style={styles.label}>Nome do Contador / Escritório</Text>
            <TextInput
              style={styles.input}
              value={accName}
              onChangeText={setAccName}
              placeholder="Ex: Contabilidade Silva"
              placeholderTextColor={theme.textMuted}
            />
          </View>
          <View style={{ flex: 1, minWidth: 200 }}>
            <Text style={styles.label}>E-mail de Login</Text>
            <TextInput
              style={styles.input}
              value={accEmail}
              onChangeText={setAccEmail}
              autoCapitalize="none"
              keyboardType="email-address"
              placeholder="contador@escritorio.com.br"
              placeholderTextColor={theme.textMuted}
            />
          </View>
          <View style={{ flex: 1, minWidth: 180 }}>
            <Text style={styles.label}>Senha Inicial</Text>
            <TextInput
              style={styles.input}
              value={accPassword}
              onChangeText={setAccPassword}
              placeholder="Mínimo 6 caracteres"
              placeholderTextColor={theme.textMuted}
            />
          </View>
        </View>

        <TouchableOpacity
          style={styles.primaryBtn}
          onPress={handleCreateAccountant}
          disabled={creatingAcc}
        >
          <Text style={styles.primaryBtnText}>
            {creatingAcc ? 'Criando acesso...' : '+ Criar Acesso do Contador'}
          </Text>
        </TouchableOpacity>

        {/* Lista de Contadores */}
        <View style={{ marginTop: 20 }}>
          <Text style={styles.subHeading}>
            Contadores Cadastrados ({accountants.length})
          </Text>
          {accountants.length === 0 ? (
            <Text style={styles.mutedInfo}>
              Nenhum contador cadastrado ainda. Crie o acesso no formulário acima.
            </Text>
          ) : (
            accountants.map((acc) => (
              <View key={acc.id} style={styles.userRow}>
                <View style={{ flex: 1 }}>
                  <Text style={styles.userName}>{acc.name}</Text>
                  <Text style={styles.userEmail}>{acc.email}</Text>
                </View>
                <View style={{ flexDirection: 'row', gap: 8, alignItems: 'center' }}>
                  <View
                    style={[
                      styles.statusBadge,
                      { backgroundColor: acc.active ? theme.successSoft : theme.dangerSoft },
                    ]}
                  >
                    <Text
                      style={{
                        fontSize: 12,
                        fontWeight: '700',
                        color: acc.active ? theme.success : theme.danger,
                      }}
                    >
                      {acc.active ? 'Ativo' : 'Bloqueado'}
                    </Text>
                  </View>
                  <TouchableOpacity
                    style={styles.smallBtn}
                    onPress={() => handleToggleAccountant(acc)}
                  >
                    <Text style={styles.smallBtnText}>
                      {acc.active ? 'Bloquear' : 'Ativar'}
                    </Text>
                  </TouchableOpacity>
                  <TouchableOpacity
                    style={[styles.smallBtn, { backgroundColor: theme.dangerSoft }]}
                    onPress={() => handleDeleteAccountant(acc)}
                  >
                    <Text style={[styles.smallBtnText, { color: theme.danger }]}>Excluir</Text>
                  </TouchableOpacity>
                </View>
              </View>
            ))
          )}
        </View>
      </View>

      {/* SEÇÃO 2: CERTIFICADO DIGITAL */}
      <View style={styles.sectionCard}>
        <Text style={styles.sectionTitle}>🔐 Certificado Digital (A1 - .pfx / .p12)</Text>
        <Text style={styles.sectionDesc}>
          Suba seu Certificado Digital para deixá-lo salvo com criptografia no banco e disponível para o contador emitir a DANFE de Serviço.
        </Text>

        {certInfo ? (
          <View style={styles.activeCertBox}>
            <View style={{ flex: 1 }}>
              <Text style={{ color: theme.success, fontWeight: '800', fontSize: 14 }}>
                ✅ Certificado Ativo: {certInfo.fileName}
              </Text>
              <Text style={styles.mutedInfo}>
                Enviado por {certInfo.uploadedBy} •{' '}
                {certInfo.validUntil ? `Validade: ${certInfo.validUntil}` : 'Sem validade informada'}
              </Text>
            </View>
            <TouchableOpacity style={styles.removeCertBtn} onPress={handleRemoveCertificate}>
              <Text style={{ color: theme.danger, fontWeight: '700', fontSize: 12 }}>
                Remover Certificado
              </Text>
            </TouchableOpacity>
          </View>
        ) : null}

        <TouchableOpacity style={styles.filePickerBtn} onPress={handlePickCertificateFile}>
          <Text style={styles.filePickerBtnText}>
            {selectedCertFile
              ? `📎 Arquivo selecionado: ${selectedCertFile.fileName}`
              : '📁 Selecionar Arquivo de Certificado (.pfx ou .p12)'}
          </Text>
        </TouchableOpacity>

        <View style={styles.rowWrap}>
          <View style={{ flex: 1, minWidth: 200 }}>
            <Text style={styles.label}>Razão Social da Empresa</Text>
            <TextInput
              style={styles.input}
              value={razaoSocial}
              onChangeText={setRazaoSocial}
              placeholder="KRR Reparações"
              placeholderTextColor={theme.textMuted}
            />
          </View>
          <View style={{ flex: 1, minWidth: 180 }}>
            <Text style={styles.label}>CNPJ da Empresa</Text>
            <TextInput
              style={styles.input}
              value={cnpjEmpresa}
              onChangeText={setCnpjEmpresa}
              placeholder="00.000.000/0001-00"
              placeholderTextColor={theme.textMuted}
            />
          </View>
          <View style={{ flex: 1, minWidth: 160 }}>
            <Text style={styles.label}>Inscrição Municipal</Text>
            <TextInput
              style={styles.input}
              value={inscricaoMunicipal}
              onChangeText={setInscricaoMunicipal}
              placeholder="Opcional (p/ NFS-e)"
              placeholderTextColor={theme.textMuted}
            />
          </View>
        </View>

        <View style={styles.rowWrap}>
          <View style={{ flex: 1, minWidth: 200 }}>
            <Text style={styles.label}>Senha do Certificado Digital (Criptografada)</Text>
            <TextInput
              style={styles.input}
              value={certPassword}
              onChangeText={setCertPassword}
              secureTextEntry
              placeholder={
                certInfo?.hasPassword
                  ? 'Deixe vazio para manter a senha atual'
                  : 'Senha de instalação do .pfx'
              }
              placeholderTextColor={theme.textMuted}
            />
          </View>
          <View style={{ flex: 1, minWidth: 160 }}>
            <Text style={styles.label}>Validade do Certificado</Text>
            <TextInput
              style={styles.input}
              value={validUntil}
              onChangeText={setValidUntil}
              placeholder="Ex: 15/10/2027"
              placeholderTextColor={theme.textMuted}
            />
          </View>
        </View>

        <TouchableOpacity
          style={styles.primaryBtn}
          onPress={handleUploadCertificate}
          disabled={uploadingCert}
        >
          <Text style={styles.primaryBtnText}>
            {uploadingCert ? 'Salvando...' : '💾 Salvar Certificado Digital e Dados Fiscais'}
          </Text>
        </TouchableOpacity>
      </View>

      {/* SEÇÃO 3: STATUS MONGODB & SENHA ADMIN */}
      <View style={styles.sectionCard}>
        <Text style={styles.sectionTitle}>🗄️ Banco de Dados MongoDB & Segurança</Text>
        <View style={styles.dbBox}>
          <Text style={{ color: theme.text, fontWeight: '700', fontSize: 14 }}>
            Status atual:{' '}
            <Text
              style={{
                color: dbStatus?.mongoConnected ? theme.success : theme.warning,
              }}
            >
              {dbStatus?.mongoConnected
                ? '✅ Conectado ao MongoDB'
                : '⏳ Estrutura MongoDB pronta (Aguardando MONGODB_URI em app/.env)'}
            </Text>
          </Text>
          <Text style={[styles.mutedInfo, { marginTop: 4 }]}>
            {dbStatus?.mongoConnected
              ? 'Todos os usuários, ordens de serviço (SS) e certificados estão sendo gravados diretamente no seu cluster MongoDB.'
              : 'Enquanto você não preencher a variável MONGODB_URI no arquivo app/.env, o sistema salva tudo automaticamente no banco local de contingência sem perder nenhum dado.'}
          </Text>
        </View>

        <Text style={[styles.subHeading, { marginTop: 18 }]}>Alterar Senha do Administrador</Text>
        <View style={styles.rowWrap}>
          <View style={{ flex: 1, minWidth: 190 }}>
            <Text style={styles.label}>Senha Atual</Text>
            <TextInput
              style={styles.input}
              value={currentPwd}
              onChangeText={setCurrentPwd}
              secureTextEntry
              placeholder="Sua senha atual"
              placeholderTextColor={theme.textMuted}
            />
          </View>
          <View style={{ flex: 1, minWidth: 190 }}>
            <Text style={styles.label}>Nova Senha</Text>
            <TextInput
              style={styles.input}
              value={newPwd}
              onChangeText={setNewPwd}
              secureTextEntry
              placeholder="Nova senha (mín. 6 caracteres)"
              placeholderTextColor={theme.textMuted}
            />
          </View>
        </View>
        <TouchableOpacity
          style={styles.secondaryActionBtn}
          onPress={handleChangeAdminPassword}
          disabled={changingPwd}
        >
          <Text style={styles.secondaryActionBtnText}>
            {changingPwd ? 'Atualizando...' : 'Atualizar Minha Senha'}
          </Text>
        </TouchableOpacity>
      </View>
    </ScrollView>
  );
}

function getStyles(theme) {
  return StyleSheet.create({
    screen: {
      flex: 1,
      backgroundColor: theme.bg,
    },
    content: {
      padding: 16,
      maxWidth: 1060,
      width: '100%',
      alignSelf: 'center',
      paddingBottom: 44,
    },
    pageTitle: {
      fontSize: 20,
      fontWeight: '800',
      color: theme.text,
    },
    pageSubtitle: {
      fontSize: 13,
      color: theme.textSecondary,
      marginTop: 4,
      marginBottom: 18,
    },
    sectionCard: {
      backgroundColor: theme.card,
      borderRadius: 16,
      padding: 20,
      borderWidth: 1,
      borderColor: theme.border,
      marginBottom: 18,
    },
    sectionTitle: {
      fontSize: 17,
      fontWeight: '800',
      color: theme.text,
      marginBottom: 4,
    },
    sectionDesc: {
      fontSize: 13,
      color: theme.textSecondary,
      marginBottom: 16,
      lineHeight: 19,
    },
    subHeading: {
      fontSize: 14,
      fontWeight: '800',
      color: theme.text,
      marginBottom: 10,
    },
    mutedInfo: {
      fontSize: 12,
      color: theme.textSecondary,
      lineHeight: 18,
    },
    rowWrap: {
      flexDirection: 'row',
      flexWrap: 'wrap',
      gap: 12,
    },
    label: {
      fontSize: 12,
      fontWeight: '700',
      color: theme.textSecondary,
      marginBottom: 5,
    },
    input: {
      backgroundColor: theme.inputBg,
      color: theme.text,
      borderWidth: 1,
      borderColor: theme.border,
      borderRadius: 10,
      paddingHorizontal: 12,
      paddingVertical: 11,
      fontSize: 14,
      marginBottom: 12,
    },
    primaryBtn: {
      backgroundColor: theme.primary,
      paddingVertical: 13,
      paddingHorizontal: 18,
      borderRadius: 10,
      alignSelf: 'flex-start',
    },
    primaryBtnText: {
      color: '#fff',
      fontWeight: '700',
      fontSize: 14,
    },
    secondaryActionBtn: {
      backgroundColor: theme.cardAlt,
      borderWidth: 1,
      borderColor: theme.borderStrong,
      paddingVertical: 11,
      paddingHorizontal: 16,
      borderRadius: 10,
      alignSelf: 'flex-start',
    },
    secondaryActionBtnText: {
      color: theme.text,
      fontWeight: '700',
      fontSize: 13,
    },
    userRow: {
      flexDirection: 'row',
      justifyContent: 'space-between',
      alignItems: 'center',
      flexWrap: 'wrap',
      gap: 10,
      paddingVertical: 12,
      borderTopWidth: 1,
      borderTopColor: theme.border,
    },
    userName: {
      color: theme.text,
      fontWeight: '700',
      fontSize: 14,
    },
    userEmail: {
      color: theme.textSecondary,
      fontSize: 13,
    },
    statusBadge: {
      paddingHorizontal: 10,
      paddingVertical: 4,
      borderRadius: 8,
    },
    smallBtn: {
      backgroundColor: theme.cardAlt,
      paddingHorizontal: 12,
      paddingVertical: 6,
      borderRadius: 8,
    },
    smallBtnText: {
      color: theme.text,
      fontWeight: '600',
      fontSize: 12,
    },
    activeCertBox: {
      backgroundColor: theme.successSoft,
      borderWidth: 1,
      borderColor: theme.success,
      borderRadius: 12,
      padding: 14,
      flexDirection: 'row',
      justifyContent: 'space-between',
      alignItems: 'center',
      flexWrap: 'wrap',
      gap: 10,
      marginBottom: 14,
    },
    removeCertBtn: {
      backgroundColor: theme.card,
      paddingHorizontal: 12,
      paddingVertical: 7,
      borderRadius: 8,
    },
    filePickerBtn: {
      backgroundColor: theme.primarySoft,
      borderWidth: 1,
      borderStyle: 'dashed',
      borderColor: theme.primary,
      borderRadius: 12,
      paddingVertical: 15,
      paddingHorizontal: 16,
      alignItems: 'center',
      marginBottom: 16,
    },
    filePickerBtnText: {
      color: theme.primary,
      fontWeight: '700',
      fontSize: 14,
    },
    dbBox: {
      backgroundColor: theme.cardAlt,
      borderRadius: 12,
      padding: 14,
      borderWidth: 1,
      borderColor: theme.border,
    },
  });
}
