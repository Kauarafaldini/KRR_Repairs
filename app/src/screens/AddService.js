import React, { useState, useEffect } from 'react';
import {
  View,
  Text,
  StyleSheet,
  TextInput,
  TouchableOpacity,
  Alert,
  KeyboardAvoidingView,
  Platform,
  ScrollView,
  Modal,
  ActivityIndicator,
  Image,
} from 'react-native';
import { launchCamera, launchImageLibrary } from 'react-native-image-picker';
import { useTheme } from '../context/ThemeContext';
import { useAuth } from '../context/AuthContext';
import { compressImageDataUrl } from '../utils/imageCompressor';
import { api } from '../services/api';
import {
  getAllowedWorkflowSteps,
  WORKFLOW_STEPS,
  DEFAULT_CATALOG_FALLBACK,
  isCatalogItemSelected,
  toggleCatalogServiceSelection,
} from '../utils/workflow';

function formatBRL(val) {
  return Number(val || 0).toLocaleString('pt-BR', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  });
}

export default function AddService({ navigation }) {
  const { theme } = useTheme();
  const { user } = useAuth();
  const styles = getStyles(theme);

  const allowedSteps = getAllowedWorkflowSteps(user?.role || 'manager');
  const statusOptions = (allowedSteps.length > 0 ? allowedSteps : WORKFLOW_STEPS.slice(0, 3)).map(
    (st) => ({
      label: `${st.icon} ${st.label}`,
      value: st.key,
      plainLabel: st.label,
    })
  );

  const [ss, setSs] = useState('');
  const [chassi, setChassi] = useState('');
  const [placa, setPlaca] = useState('');
  const [modelo, setModelo] = useState('');
  const [cliente, setCliente] = useState('');
  const [cnpjCliente, setCnpjCliente] = useState('');
  const [descricao, setDescricao] = useState('');
  const [valor, setValor] = useState('');
  const [workflowStatus, setWorkflowStatus] = useState('em_servico');
  const [fotoPreview, setFotoPreview] = useState('');
  const [origemCadastro, setOrigemCadastro] = useState('manual');
  const [fotosCaminhao, setFotosCaminhao] = useState([]);
  const [photoStage, setPhotoStage] = useState('depois');

  const [showStatusPicker, setShowStatusPicker] = useState(false);
  const [scanning, setScanning] = useState(false);
  const [saving, setSaving] = useState(false);
  const [catalog, setCatalog] = useState(DEFAULT_CATALOG_FALLBACK);

  useEffect(() => {
    let active = true;
    api
      .listCatalog()
      .then((list) => {
        if (active && Array.isArray(list) && list.length > 0) {
          setCatalog(list.filter((c) => c.ativo !== false));
        }
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, []);

  const notify = (title, msg) => {
    if (Platform.OS === 'web' && typeof window !== 'undefined') {
      window.alert(`${title}: ${msg}`);
    } else {
      Alert.alert(title, msg);
    }
  };

  const handleToggleCatalogItem = (item) => {
    const { nextDesc, nextValor } = toggleCatalogServiceSelection({
      item,
      currentDesc: descricao,
      currentValor: valor,
    });
    setDescricao(nextDesc);
    setValor(nextValor);
  };

  const handlePhotoScan = async (useCamera = false) => {
    try {
      const pickerFn = useCamera ? launchCamera : launchImageLibrary;
      const result = await pickerFn({
        mediaType: 'photo',
        includeBase64: true,
        quality: 0.9,
      });

      if (result?.didCancel || !result?.assets?.[0]) return;
      const asset = result.assets[0];
      const base64Data = asset.base64 || asset.uri;
      if (!base64Data) {
        notify('Erro', 'Não foi possível carregar a imagem selecionada.');
        return;
      }

      setScanning(true);
      const extracted = await api.scanServiceOrderPhoto(base64Data);

      if (extracted.ss) setSs(extracted.ss);
      if (extracted.chassi) setChassi(extracted.chassi);
      if (extracted.placa) setPlaca(extracted.placa);
      if (extracted.modelo) setModelo(extracted.modelo);
      if (extracted.cliente) setCliente(extracted.cliente);
      if (extracted.cnpjCliente) setCnpjCliente(extracted.cnpjCliente);
      if (extracted.descricao && !descricao) setDescricao(extracted.descricao);
      if (extracted.fotoPreview) setFotoPreview(extracted.fotoPreview);
      setOrigemCadastro('foto_ocr');

      if (!extracted.chassi && !extracted.ss) {
        notify(
          'Atenção',
          'Não identificamos o Chassi ou a SS automaticamente. Confira a nitidez ou preencha abaixo.'
        );
      }
    } catch (err) {
      notify('Erro na Leitura', err.message || 'Falha ao processar foto da Ordem de Serviço.');
    } finally {
      setScanning(false);
    }
  };

  const handleAttachTruckPhoto = async (useCamera = false, tipo = photoStage) => {
    try {
      const picker = useCamera ? launchCamera : launchImageLibrary;
      const result = await picker({
        mediaType: 'photo',
        includeBase64: true,
        quality: 0.82,
      });
      if (result?.didCancel || !result?.assets?.[0]) return;
      const asset = result.assets[0];
      const raw = asset.base64 || asset.uri;
      const compressed = await compressImageDataUrl(raw, 960, 0.72, asset.type);
      setFotosCaminhao((prev) => [
        ...prev,
        {
          id: `foto-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
          tipo,
          url: compressed,
          legenda:
            tipo === 'antes'
              ? 'Foto do caminhão (Antes)'
              : tipo === 'depois'
              ? 'Serviço realizado (Depois)'
              : 'Foto do caminhão',
          data: new Date().toISOString(),
        },
      ]);
    } catch (_err) {
      notify('Erro', 'Não foi possível anexar a foto do caminhão.');
    }
  };

  const handleSave = async () => {
    if (!chassi.trim() || !ss.trim()) {
      notify('Campos obrigatórios', 'Informe ao menos o Chassi e o Número da SS.');
      return;
    }

    const cleanValor = String(valor || '').replace(',', '.').trim();
    const numericValor = cleanValor ? Number(cleanValor) : 0;

    setSaving(true);
    try {
      await api.createService({
        ss: ss.trim(),
        ordem: ss.trim(),
        chassi: chassi.trim(),
        placa: placa.trim().toUpperCase(),
        modelo: modelo.trim(),
        cliente: cliente.trim(),
        cnpjCliente: cnpjCliente.trim(),
        descricao: descricao.trim(),
        servicoRealizado: descricao.trim(),
        valor: numericValor,
        valorPendente: numericValor <= 0,
        workflowStatus,
        status:
          statusOptions.find((o) => o.value === workflowStatus)?.plainLabel || 'Em Serviço',
        origemCadastro,
        data: new Date().toISOString(),
        fotoPreview,
        fotosCaminhao,
      });
      navigation.goBack();
    } catch (err) {
      notify('Erro', err.message || 'Não foi possível salvar o serviço.');
    } finally {
      setSaving(false);
    }
  };

  return (
    <KeyboardAvoidingView
      behavior={Platform.OS === 'ios' ? 'padding' : undefined}
      style={styles.container}
    >
      <ScrollView contentContainerStyle={styles.scrollContainer} keyboardShouldPersistTaps="handled">
        <View style={styles.scanBanner}>
          <Text style={styles.scanTitle}>📄 1. Ler Folha da Solicitação de Serviço (SS)</Text>
          <Text style={styles.scanSubtitle}>
            Tire foto da folha da SS para preencher Chassi, Número SS e Placa automaticamente.
          </Text>
          <View style={styles.scanButtonsRow}>
            <TouchableOpacity
              style={styles.scanPrimaryBtn}
              onPress={() => handlePhotoScan(true)}
              disabled={scanning}
            >
              <Text style={styles.scanPrimaryBtnText}>
                {scanning ? 'Lendo folha SS...' : '📸 Câmera (Folha SS)'}
              </Text>
            </TouchableOpacity>
            <TouchableOpacity
              style={styles.scanSecondaryBtn}
              onPress={() => handlePhotoScan(false)}
              disabled={scanning}
            >
              <Text style={styles.scanSecondaryBtnText}>🖼️ Escolher Foto da SS</Text>
            </TouchableOpacity>
          </View>
          {scanning ? (
            <View style={{ flexDirection: 'row', alignItems: 'center', marginTop: 12, gap: 8 }}>
              <ActivityIndicator color={theme.primary} size="small" />
              <Text style={{ color: theme.textSecondary, fontSize: 13 }}>
                Extraindo Chassi, Número SS e dados do caminhão...
              </Text>
            </View>
          ) : null}
        </View>

        <View style={styles.formContainer}>
          <View style={styles.row2}>
            <View style={{ flex: 1 }}>
              <Text style={styles.label}>Número SS (Ordem) *</Text>
              <TextInput
                style={styles.input}
                value={ss}
                onChangeText={setSs}
                placeholder="Ex: 3396680"
                placeholderTextColor={theme.textMuted}
              />
            </View>
            <View style={{ flex: 1 }}>
              <Text style={styles.label}>Chassi *</Text>
              <TextInput
                style={styles.input}
                value={chassi}
                onChangeText={setChassi}
                placeholder="Ex: 00887527"
                placeholderTextColor={theme.textMuted}
              />
            </View>
          </View>

          <View style={styles.row2}>
            <View style={{ flex: 1 }}>
              <Text style={styles.label}>Placa</Text>
              <TextInput
                style={styles.input}
                value={placa}
                onChangeText={setPlaca}
                autoCapitalize="characters"
                placeholder="Ex: RDZ5C77"
                placeholderTextColor={theme.textMuted}
              />
            </View>
            <View style={{ flex: 1 }}>
              <Text style={styles.label}>Modelo do Caminhão</Text>
              <TextInput
                style={styles.input}
                value={modelo}
                onChangeText={setModelo}
                placeholder="Ex: FH (4)"
                placeholderTextColor={theme.textMuted}
              />
            </View>
          </View>

          {/* CAMPO EM DESTAQUE: O QUE FOI FEITO NO CAMINHÃO */}
          <View style={styles.highlightSection}>
            <Text style={styles.highlightTitle}>🔧 O que foi feito no caminhão (Serviço Realizado)</Text>
            <Text style={styles.highlightSub}>
              Toque nos serviços do catálogo abaixo para preencher a descrição e somar automaticamente o preço padrão (ou digite livremente):
            </Text>

            <View style={styles.tagsWrap}>
              {catalog.map((item) => {
                const selected = isCatalogItemSelected(item.nome, descricao);
                const hasPrice = Number(item.valorPadrao) > 0;
                return (
                  <TouchableOpacity
                    key={item.id || item.nome}
                    style={[
                      styles.quickTag,
                      selected && {
                        backgroundColor: theme.primary,
                        borderColor: theme.primary,
                      },
                    ]}
                    onPress={() => handleToggleCatalogItem(item)}
                  >
                    <Text
                      style={[
                        styles.quickTagText,
                        selected && { color: '#fff', fontWeight: '800' },
                      ]}
                    >
                      {selected ? '✓ ' : '+ '}
                      {item.nome}
                      {hasPrice ? ` • R$ ${formatBRL(item.valorPadrao)}` : ''}
                    </Text>
                  </TouchableOpacity>
                );
              })}
            </View>

            <TextInput
              style={[styles.input, { minHeight: 82, textAlignVertical: 'top', marginBottom: 0 }]}
              value={descricao}
              onChangeText={setDescricao}
              multiline
              placeholder="Digite aqui tudo o que foi feito no caminhão (ex: Montagem completa da cabine, troca do para-brisa e reparo do chicote elétrico)..."
              placeholderTextColor={theme.textMuted}
            />
          </View>

          {/* CAMPO EM DESTAQUE: VINCULAR FOTOS DO CAMINHÃO */}
          <View style={styles.highlightSection}>
            <Text style={styles.highlightTitle}>🚛 Vincular Fotos do Caminhão</Text>
            <Text style={styles.highlightSub}>
              Registre fotos do caminhão (antes ou depois do serviço realizado):
            </Text>

            <View style={styles.stageRow}>
              {[
                { key: 'depois', label: '✅ Serviço Pronto (Depois)' },
                { key: 'antes', label: '🛠️ Antes do Serviço' },
                { key: 'geral', label: '🚛 Foto Geral' },
              ].map((st) => (
                <TouchableOpacity
                  key={st.key}
                  style={[
                    styles.stageChip,
                    photoStage === st.key && {
                      backgroundColor: theme.primary,
                      borderColor: theme.primary,
                    },
                  ]}
                  onPress={() => setPhotoStage(st.key)}
                >
                  <Text
                    style={[
                      styles.stageChipText,
                      photoStage === st.key && { color: '#fff', fontWeight: '800' },
                    ]}
                  >
                    {st.label}
                  </Text>
                </TouchableOpacity>
              ))}
            </View>

            <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 10 }}>
              <TouchableOpacity
                style={styles.cameraTruckBtn}
                onPress={() => handleAttachTruckPhoto(true, photoStage)}
              >
                <Text style={styles.cameraTruckBtnText}>📸 Tirar Foto do Caminhão</Text>
              </TouchableOpacity>
              <TouchableOpacity
                style={styles.galleryTruckBtn}
                onPress={() => handleAttachTruckPhoto(false, photoStage)}
              >
                <Text style={styles.galleryTruckBtnText}>🖼️ Anexar Foto da Galeria / PC</Text>
              </TouchableOpacity>
            </View>

            {fotosCaminhao.length > 0 ? (
              <View style={styles.attachedRow}>
                {fotosCaminhao.map((p) => (
                  <View key={p.id} style={styles.attachedThumbWrap}>
                    <Image source={{ uri: p.url }} style={styles.attachedThumb} />
                    <TouchableOpacity
                      style={styles.removeThumbBtn}
                      onPress={() =>
                        setFotosCaminhao((prev) => prev.filter((item) => item.id !== p.id))
                      }
                    >
                      <Text style={{ color: '#fff', fontSize: 10, fontWeight: '800' }}>✕</Text>
                    </TouchableOpacity>
                    <Text style={styles.attachedThumbLabel}>{p.tipo.toUpperCase()}</Text>
                  </View>
                ))}
              </View>
            ) : (
              <Text style={{ fontSize: 12, color: theme.textMuted, marginTop: 4 }}>
                Nenhuma foto do caminhão vinculada ainda.
              </Text>
            )}
          </View>

          <Text style={styles.label}>
            Valor do Serviço (R$) — Automático pelo catálogo ou editável
          </Text>
          <TextInput
            style={styles.input}
            value={valor}
            onChangeText={setValor}
            placeholder="Deixe em branco para definir depois"
            keyboardType="numeric"
            placeholderTextColor={theme.textMuted}
          />

          <View style={styles.row2}>
            <View style={{ flex: 1 }}>
              <Text style={styles.label}>Cliente / Concessionária</Text>
              <TextInput
                style={styles.input}
                value={cliente}
                onChangeText={setCliente}
                placeholder="Ex: DIOGO BRAMBILA LTDA"
                placeholderTextColor={theme.textMuted}
              />
            </View>
            <View style={{ flex: 1 }}>
              <Text style={styles.label}>CNPJ do Cliente</Text>
              <TextInput
                style={styles.input}
                value={cnpjCliente}
                onChangeText={setCnpjCliente}
                placeholder="Ex: 14.460.993/0002-70"
                placeholderTextColor={theme.textMuted}
              />
            </View>
          </View>

          <Text style={styles.label}>Etapa Inicial do Fluxo</Text>
          <TouchableOpacity
            style={styles.statusButton}
            onPress={() => setShowStatusPicker(true)}
          >
            <Text style={styles.statusButtonText}>
              {statusOptions.find((o) => o.value === workflowStatus)?.label || '🔧 Em Serviço'}
            </Text>
          </TouchableOpacity>

          <TouchableOpacity
            style={[styles.saveButton, saving && { opacity: 0.7 }]}
            onPress={handleSave}
            disabled={saving}
          >
            <Text style={styles.saveButtonText}>
              {saving
                ? 'Salvando...'
                : valor.trim()
                ? 'Salvar Serviço e Fotos'
                : 'Salvar Serviço (Definir Valor Depois)'}
            </Text>
          </TouchableOpacity>
        </View>
      </ScrollView>

      <Modal
        visible={showStatusPicker}
        transparent
        animationType="fade"
        onRequestClose={() => setShowStatusPicker(false)}
      >
        <View style={styles.modalOverlay}>
          <View style={styles.modalContent}>
            <Text style={styles.modalTitle}>Selecione a Etapa do Fluxo</Text>
            {statusOptions.map((opt) => (
              <TouchableOpacity
                key={opt.value}
                style={[styles.statusOption, workflowStatus === opt.value && styles.selectedStatus]}
                onPress={() => {
                  setWorkflowStatus(opt.value);
                  setShowStatusPicker(false);
                }}
              >
                <Text
                  style={[
                    styles.statusOptionText,
                    workflowStatus === opt.value && { color: '#fff', fontWeight: '700' },
                  ]}
                >
                  {opt.label}
                </Text>
              </TouchableOpacity>
            ))}
            <TouchableOpacity
              style={styles.closeButton}
              onPress={() => setShowStatusPicker(false)}
            >
              <Text style={styles.closeButtonText}>Cancelar</Text>
            </TouchableOpacity>
          </View>
        </View>
      </Modal>
    </KeyboardAvoidingView>
  );
}

function getStyles(theme) {
  return StyleSheet.create({
    container: {
      flex: 1,
      backgroundColor: theme.bg,
    },
    scrollContainer: {
      padding: 16,
      maxWidth: 780,
      width: '100%',
      alignSelf: 'center',
      paddingBottom: 40,
    },
    scanBanner: {
      backgroundColor: theme.card,
      borderWidth: 1,
      borderColor: theme.primary,
      borderRadius: 16,
      padding: 16,
      marginBottom: 16,
    },
    scanTitle: {
      fontSize: 16,
      fontWeight: '800',
      color: theme.text,
      marginBottom: 4,
    },
    scanSubtitle: {
      fontSize: 13,
      color: theme.textSecondary,
      marginBottom: 12,
      lineHeight: 18,
    },
    scanButtonsRow: {
      flexDirection: 'row',
      gap: 10,
      flexWrap: 'wrap',
    },
    scanPrimaryBtn: {
      backgroundColor: theme.primary,
      paddingVertical: 11,
      paddingHorizontal: 16,
      borderRadius: 10,
    },
    scanPrimaryBtnText: {
      color: '#fff',
      fontWeight: '700',
      fontSize: 14,
    },
    scanSecondaryBtn: {
      backgroundColor: theme.cardAlt,
      borderWidth: 1,
      borderColor: theme.borderStrong,
      paddingVertical: 11,
      paddingHorizontal: 16,
      borderRadius: 10,
    },
    scanSecondaryBtnText: {
      color: theme.text,
      fontWeight: '600',
      fontSize: 14,
    },
    formContainer: {
      backgroundColor: theme.card,
      padding: 18,
      borderRadius: 16,
      borderWidth: 1,
      borderColor: theme.border,
    },
    row2: {
      flexDirection: 'row',
      gap: 12,
      flexWrap: 'wrap',
    },
    label: {
      fontSize: 13,
      fontWeight: '700',
      color: theme.textSecondary,
      marginBottom: 6,
    },
    input: {
      backgroundColor: theme.inputBg,
      color: theme.text,
      paddingHorizontal: 12,
      paddingVertical: 11,
      borderRadius: 10,
      marginBottom: 14,
      fontSize: 15,
      borderWidth: 1,
      borderColor: theme.border,
    },
    highlightSection: {
      backgroundColor: theme.cardAlt,
      borderRadius: 14,
      padding: 14,
      borderWidth: 1,
      borderColor: theme.borderStrong,
      marginBottom: 16,
      gap: 10,
    },
    highlightTitle: {
      fontSize: 15,
      fontWeight: '800',
      color: theme.text,
    },
    highlightSub: {
      fontSize: 12,
      color: theme.textSecondary,
      lineHeight: 17,
    },
    tagsWrap: {
      flexDirection: 'row',
      flexWrap: 'wrap',
      gap: 6,
    },
    quickTag: {
      backgroundColor: theme.primarySoft,
      borderWidth: 1,
      borderColor: theme.primary,
      paddingHorizontal: 10,
      paddingVertical: 6,
      borderRadius: 8,
    },
    quickTagText: {
      color: theme.primary,
      fontSize: 12,
      fontWeight: '700',
    },
    stageRow: {
      flexDirection: 'row',
      flexWrap: 'wrap',
      gap: 8,
    },
    stageChip: {
      backgroundColor: theme.card,
      borderWidth: 1,
      borderColor: theme.borderStrong,
      paddingHorizontal: 11,
      paddingVertical: 6,
      borderRadius: 8,
    },
    stageChipText: {
      color: theme.text,
      fontSize: 12,
      fontWeight: '600',
    },
    cameraTruckBtn: {
      backgroundColor: theme.primary,
      paddingVertical: 11,
      paddingHorizontal: 15,
      borderRadius: 10,
    },
    cameraTruckBtnText: {
      color: '#fff',
      fontWeight: '700',
      fontSize: 13,
    },
    galleryTruckBtn: {
      backgroundColor: theme.card,
      borderWidth: 1,
      borderColor: theme.primary,
      paddingVertical: 11,
      paddingHorizontal: 15,
      borderRadius: 10,
    },
    galleryTruckBtnText: {
      color: theme.primary,
      fontWeight: '700',
      fontSize: 13,
    },
    attachedRow: {
      flexDirection: 'row',
      flexWrap: 'wrap',
      gap: 10,
      marginTop: 4,
    },
    attachedThumbWrap: {
      width: 74,
      height: 74,
      borderRadius: 10,
      overflow: 'hidden',
      position: 'relative',
      borderWidth: 1,
      borderColor: theme.borderStrong,
    },
    attachedThumb: {
      width: '100%',
      height: '100%',
    },
    removeThumbBtn: {
      position: 'absolute',
      top: 3,
      right: 3,
      backgroundColor: 'rgba(220,38,38,0.92)',
      width: 20,
      height: 20,
      borderRadius: 10,
      alignItems: 'center',
      justifyContent: 'center',
    },
    attachedThumbLabel: {
      position: 'absolute',
      bottom: 0,
      left: 0,
      right: 0,
      backgroundColor: 'rgba(0,0,0,0.75)',
      color: '#fff',
      fontSize: 9,
      fontWeight: '800',
      textAlign: 'center',
      paddingVertical: 1,
    },
    statusButton: {
      backgroundColor: theme.inputBg,
      padding: 12,
      borderRadius: 10,
      marginBottom: 14,
      borderWidth: 1,
      borderColor: theme.border,
    },
    statusButtonText: {
      fontSize: 15,
      color: theme.text,
      fontWeight: '600',
    },
    saveButton: {
      backgroundColor: theme.primary,
      paddingVertical: 14,
      borderRadius: 12,
      alignItems: 'center',
      marginTop: 8,
    },
    saveButtonText: {
      color: '#fff',
      fontSize: 15,
      fontWeight: '700',
    },
    modalOverlay: {
      flex: 1,
      justifyContent: 'center',
      alignItems: 'center',
      backgroundColor: theme.modalOverlay,
      padding: 20,
    },
    modalContent: {
      backgroundColor: theme.card,
      borderRadius: 16,
      padding: 20,
      width: '100%',
      maxWidth: 380,
      borderWidth: 1,
      borderColor: theme.border,
    },
    modalTitle: {
      fontSize: 18,
      fontWeight: '800',
      color: theme.text,
      marginBottom: 14,
      textAlign: 'center',
    },
    statusOption: {
      padding: 13,
      borderRadius: 10,
      marginBottom: 6,
      backgroundColor: theme.cardAlt,
    },
    selectedStatus: {
      backgroundColor: theme.primary,
    },
    statusOptionText: {
      fontSize: 15,
      color: theme.text,
    },
    closeButton: {
      backgroundColor: theme.dangerSoft,
      padding: 12,
      borderRadius: 10,
      alignItems: 'center',
      marginTop: 10,
    },
    closeButtonText: {
      color: theme.danger,
      fontSize: 14,
      fontWeight: '700',
    },
  });
}
