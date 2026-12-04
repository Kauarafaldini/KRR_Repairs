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
import ServiceCatalogConfigCard from '../components/ServiceCatalogConfigCard';
import CertificateExpiryBanner from '../components/CertificateExpiryBanner';

export default function AdminPanel() {
  const { theme } = useTheme();
  const { user, dbStatus, isAdmin, refreshSession } = useAuth();
  const styles = getStyles(theme);

  const [team, setTeam] = useState([]);
  const [certInfo, setCertInfo] = useState(null);
  const [allowAccountantCert, setAllowAccountantCert] = useState(false);
  const [savingCertAccess, setSavingCertAccess] = useState(false);
  const [loading, setLoading] = useState(true);

  // Novo Membro da Equipe states
  const [memberName, setMemberName] = useState('');
  const [memberEmail, setMemberEmail] = useState('');
  const [memberPassword, setMemberPassword] = useState('');
  const [memberRole, setMemberRole] = useState('manager'); // 'manager', 'assistant', 'accountant', 'fiscal'
  const [creatingMember, setCreatingMember] = useState(false);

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
      const [teamList, certRes] = await Promise.all([
        isAdmin ? api.listTeam() : Promise.resolve([]),
        api.getCertificateInfo(),
      ]);
      setTeam(teamList);
      if (certRes?.settings) {
        setAllowAccountantCert(Boolean(certRes.settings.allowAccountantCertificate));
      }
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
      notify('Erro', err.message || 'Falha ao carregar configurações.');
    } finally {
      setLoading(false);
    }
  }, [isAdmin, refreshSession]);

  useEffect(() => {
    loadAdminData();
  }, [loadAdminData]);

  const handleCreateMember = async () => {
    if (!memberName.trim() || !memberEmail.trim() || !memberPassword) {
      notify('Atenção', 'Preencha o nome, e-mail e senha do usuário.');
      return;
    }
    setCreatingMember(true);
    try {
      await api.createTeamMember({
        name: memberName.trim(),
        email: memberEmail.trim(),
        password: memberPassword,
        role: memberRole,
      });
      setMemberName('');
      setMemberEmail('');
      setMemberPassword('');
      notify('Sucesso', 'Membro da equipe criado com sucesso!');
      loadAdminData();
    } catch (err) {
      notify('Erro', err.message || 'Erro ao criar usuário.');
    } finally {
      setCreatingMember(false);
    }
  };

  const handleToggleMember = async (m) => {
    try {
      await api.updateTeamMember(m.id, { active: !m.active });
      loadAdminData();
    } catch (err) {
      notify('Erro', err.message);
    }
  };

  const handleDeleteMember = (m) => {
    const runDelete = async () => {
      try {
        await api.deleteTeamMember(m.id);
        loadAdminData();
      } catch (err) {
        notify('Erro', err.message);
      }
    };

    if (Platform.OS === 'web' && typeof window !== 'undefined') {
      if (window.confirm(`Remover o acesso de ${m.name} (${m.email})?`)) {
        runDelete();
      }
      return;
    }
    Alert.alert('Remover Membro', `Deseja remover o acesso de ${m.name} (${m.email})?`, [
      { text: 'Cancelar', style: 'cancel' },
      { text: 'Remover', style: 'destructive', onPress: runDelete },
    ]);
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

  const handleRemoveCertificate = () => {
    const runRemove = async () => {
      try {
        await api.deleteCertificate();
        setCertInfo(null);
        loadAdminData();
      } catch (err) {
        notify('Erro', err.message);
      }
    };

    if (Platform.OS === 'web' && typeof window !== 'undefined') {
      if (window.confirm('Deseja remover o certificado digital salvo?')) {
        runRemove();
      }
      return;
    }
    Alert.alert('Remover Certificado', 'Deseja remover o certificado digital salvo?', [
      { text: 'Cancelar', style: 'cancel' },
      { text: 'Remover', style: 'destructive', onPress: runRemove },
    ]);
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
      <Text style={styles.pageTitle}>
        {isAdmin ? '⚙️ Configurações & Painel do Administrador' : '⚙️ Configurações da Empresa'}
      </Text>
      <Text style={styles.pageSubtitle}>
        Logado como <Text style={{ fontWeight: '800', color: theme.text }}>{user?.email}</Text>
      </Text>

      {loading ? (
        <ActivityIndicator color={theme.primary} style={{ marginVertical: 20 }} />
      ) : null}

      {/* CATÁLOGO DE SERVIÇOS E PREÇOS PADRÃO (Disponível p/ Admin e Dono da Empresa) */}
      <ServiceCatalogConfigCard />

      {/* SEÇÃO 1: GESTÃO DE EQUIPE E CARGOS (Exclusivo Admin) */}
      {isAdmin ? (
      <View style={styles.sectionCard}>
        <Text style={styles.sectionTitle}>👥 Equipe, Cargos & Acessos</Text>
        <Text style={styles.sectionDesc}>
          Defina os acessos separados para o Dono da Empresa, Responsável Fiscal, Chefe da Reforma, Assistente e Contador.
        </Text>

        <View style={styles.rowWrap}>
          <View style={{ flex: 1, minWidth: 200 }}>
            <Text style={styles.label}>Nome do Colaborador</Text>
            <TextInput
              style={styles.input}
              value={memberName}
              onChangeText={setMemberName}
              placeholder="Ex: João (Chefe da Oficina)"
              placeholderTextColor={theme.textMuted}
            />
          </View>
          <View style={{ flex: 1, minWidth: 200 }}>
            <Text style={styles.label}>E-mail de Login</Text>
            <TextInput
              style={styles.input}
              value={memberEmail}
              onChangeText={setMemberEmail}
              autoCapitalize="none"
              keyboardType="email-address"
              placeholder="colaborador@empresa.com"
              placeholderTextColor={theme.textMuted}
            />
          </View>
          <View style={{ flex: 1, minWidth: 160 }}>
            <Text style={styles.label}>Senha Inicial</Text>
            <TextInput
              style={styles.input}
              value={memberPassword}
              onChangeText={setMemberPassword}
              placeholder="Mínimo 6 caracteres"
              placeholderTextColor={theme.textMuted}
            />
          </View>
        </View>

        {/* Seletor de Cargo */}
        <Text style={[styles.label, { marginTop: 6 }]}>Cargo / Função na Plataforma</Text>
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8, marginBottom: 16 }}>
          {[
            { key: 'owner', label: '👑 Dono / Resp. da Empresa' },
            { key: 'fiscal', label: '🧾 Responsável Fiscal' },
            { key: 'manager', label: '🔨 Chefe da Reforma' },
            { key: 'assistant', label: '📋 Assistente da Reforma' },
            { key: 'accountant', label: '👨‍💼 Contador (Escritório)' },
          ].map((r) => {
            const isSel = memberRole === r.key;
            return (
              <TouchableOpacity
                key={r.key}
                style={[
                  styles.smallBtn,
                  { paddingHorizontal: 12, paddingVertical: 8 },
                  isSel && { backgroundColor: theme.primary, borderColor: theme.primary },
                ]}
                onPress={() => setMemberRole(r.key)}
              >
                <Text style={[styles.smallBtnText, isSel && { color: '#fff', fontWeight: '800' }]}>
                  {r.label}
                </Text>
              </TouchableOpacity>
            );
          })}
        </View>

        <TouchableOpacity
          style={styles.primaryBtn}
          onPress={handleCreateMember}
          disabled={creatingMember}
        >
          <Text style={styles.primaryBtnText}>
            {creatingMember ? 'Cadastrando membro...' : '+ Adicionar Membro da Equipe'}
          </Text>
        </TouchableOpacity>

        {/* Lista de Membros da Equipe */}
        <View style={{ marginTop: 22 }}>
          <Text style={styles.subHeading}>
            Equipe Cadastrada ({team.length})
          </Text>
          {team.length === 0 ? (
            <Text style={styles.mutedInfo}>
              Nenhum membro cadastrado ainda. Adicione no formulário acima.
            </Text>
          ) : (
            team.map((m) => {
              const roleDisplayMap = {
                admin: '⚙️ Administrador (Sistema)',
                owner: '👑 Dono / Resp. Empresa',
                fiscal: '🧾 Resp. Fiscal',
                manager: '🔨 Chefe da Reforma',
                assistant: '📋 Assistente da Reforma',
                accountant: '👨‍💼 Contador',
              };
              return (
                <View key={m.id} style={styles.userRow}>
                  <View style={{ flex: 1 }}>
                    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
                      <Text style={styles.userName}>{m.name}</Text>
                      <Text style={{ fontSize: 11, color: theme.primary, fontWeight: '700' }}>
                        {roleDisplayMap[m.role] || m.role}
                      </Text>
                    </View>
                    <Text style={styles.userEmail}>{m.email}</Text>
                  </View>
                  <View style={{ flexDirection: 'row', gap: 8, alignItems: 'center' }}>
                    <View
                      style={[
                        styles.statusBadge,
                        { backgroundColor: m.active ? theme.successSoft : theme.dangerSoft },
                      ]}
                    >
                      <Text
                        style={{
                          fontSize: 12,
                          fontWeight: '700',
                          color: m.active ? theme.success : theme.danger,
                        }}
                      >
                        {m.active ? 'Ativo' : 'Bloqueado'}
                      </Text>
                    </View>
                    {m.role !== 'admin' && (
                      <>
                        <TouchableOpacity
                          style={styles.smallBtn}
                          onPress={() => handleToggleMember(m)}
                        >
                          <Text style={styles.smallBtnText}>
                            {m.active ? 'Bloquear' : 'Ativar'}
                          </Text>
                        </TouchableOpacity>
                        <TouchableOpacity
                          style={[styles.smallBtn, { backgroundColor: theme.dangerSoft }]}
                          onPress={() => handleDeleteMember(m)}
                        >
                          <Text style={[styles.smallBtnText, { color: theme.danger }]}>Excluir</Text>
                        </TouchableOpacity>
                      </>
                    )}
                  </View>
                </View>
              );
            })
          )}
        </View>
      </View>
      ) : null}

      {/* SEÇÃO 2: CERTIFICADO DIGITAL */}
      <View style={styles.sectionCard}>
        <Text style={styles.sectionTitle}>🔐 Certificado Digital (A1 - .pfx / .p12)</Text>
        <Text style={styles.sectionDesc}>
          {isAdmin
            ? 'Restrito por padrão ao Administrador do sistema e ao Dono / Responsável da Empresa. Abaixo você pode liberar ou bloquear o acesso do Contador ao certificado e acompanhar a validade.'
            : 'Gerencie o arquivo .pfx/.p12 da empresa e acompanhe o alerta preventivo de vencimento.'}
        </Text>

        {/* Alerta / Status de Vencimento do Certificado Digital */}
        {(certInfo || validUntil) ? (
          <CertificateExpiryBanner
            validUntil={validUntil || certInfo?.validUntil}
            fileName={certInfo?.fileName}
            showWhenValid={true}
          />
        ) : null}

        {/* Controle Configurável de Acesso do Contador ao Certificado Digital (Exclusivo Admin) */}
        {isAdmin ? (
        <View
          style={{
            backgroundColor: theme.cardAlt,
            borderWidth: 1,
            borderColor: allowAccountantCert ? theme.warning : theme.borderStrong,
            borderRadius: 12,
            padding: 14,
            marginBottom: 14,
            flexDirection: 'row',
            justifyContent: 'space-between',
            alignItems: 'center',
            flexWrap: 'wrap',
            gap: 10,
          }}
        >
          <View style={{ flex: 1, minWidth: 220 }}>
            <Text style={{ color: theme.text, fontWeight: '800', fontSize: 14 }}>
              {allowAccountantCert
                ? '🔓 Acesso do Contador ao Certificado: LIBERADO'
                : '🔒 Acesso do Contador ao Certificado: BLOQUEADO (Padrão)'}
            </Text>
            <Text style={styles.mutedInfo}>
              {allowAccountantCert
                ? 'O Contador pode visualizar a senha e baixar o arquivo .pfx/.p12 para emitir notas.'
                : 'Somente Admin e Responsável/Dono da Empresa conseguem ver ou baixar o Certificado Digital.'}
            </Text>
          </View>
          <TouchableOpacity
            style={[
              styles.smallBtn,
              {
                backgroundColor: allowAccountantCert ? theme.dangerSoft : theme.primary,
                borderColor: allowAccountantCert ? theme.danger : theme.primary,
                paddingHorizontal: 14,
                paddingVertical: 10,
              },
            ]}
            disabled={savingCertAccess}
            onPress={async () => {
              setSavingCertAccess(true);
              try {
                const nextVal = !allowAccountantCert;
                const res = await api.updateCertificateSettings({
                  allowAccountantCertificate: nextVal,
                });
                setAllowAccountantCert(Boolean(res.allowAccountantCertificate));
                refreshSession();
                notify(
                  'Permissão Atualizada',
                  nextVal
                    ? 'O Contador agora pode acessar o Certificado Digital.'
                    : 'O acesso do Contador ao Certificado Digital foi bloqueado.'
                );
              } catch (err) {
                notify('Erro', err.message || 'Falha ao atualizar permissão.');
              } finally {
                setSavingCertAccess(false);
              }
            }}
          >
            <Text
              style={{
                color: allowAccountantCert ? theme.danger : '#fff',
                fontWeight: '800',
                fontSize: 12,
              }}
            >
              {savingCertAccess
                ? 'Salvando...'
                : allowAccountantCert
                ? 'Bloquear p/ Contador'
                : 'Liberar p/ Contador'}
            </Text>
          </TouchableOpacity>
        </View>
        ) : null}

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
            {isAdmin ? (
              <TouchableOpacity style={styles.removeCertBtn} onPress={handleRemoveCertificate}>
                <Text style={{ color: theme.danger, fontWeight: '700', fontSize: 12 }}>
                  Remover Certificado
                </Text>
              </TouchableOpacity>
            ) : null}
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

      {/* SEÇÃO 3: SEGURANÇA (E STATUS MONGODB EXCLUSIVO DO ADMIN) */}
      <View style={styles.sectionCard}>
        <Text style={styles.sectionTitle}>
          {isAdmin ? '🗄️ Banco de Dados MongoDB & Segurança' : '🔒 Segurança da Conta'}
        </Text>
        {isAdmin ? (
          <View style={[styles.dbBox, { marginBottom: 18 }]}>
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
                ? 'Todos os usuários, ordens de serviço (SS), catálogo de preços e certificados estão sendo gravados diretamente no seu cluster MongoDB.'
                : 'Enquanto você não preencher a variável MONGODB_URI no arquivo app/.env, o sistema salva tudo automaticamente no banco local de contingência sem perder nenhum dado.'}
            </Text>
          </View>
        ) : null}

        <Text style={styles.subHeading}>Alterar Minha Senha de Acesso</Text>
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
