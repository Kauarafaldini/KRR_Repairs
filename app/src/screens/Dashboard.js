import React, { useState, useCallback } from 'react';
import {
  View,
  Text,
  StyleSheet,
  FlatList,
  TouchableOpacity,
  Alert,
  Modal,
  ScrollView,
  TextInput,
  Platform,
  ActivityIndicator,
  Image,
  useWindowDimensions,
} from 'react-native';
import { launchCamera, launchImageLibrary } from 'react-native-image-picker';
import { useFocusEffect } from '@react-navigation/native';
import { useTheme } from '../context/ThemeContext';
import { useAuth } from '../context/AuthContext';
import { api } from '../services/api';
import { compressImageDataUrl } from '../utils/imageCompressor';
import {
  WORKFLOW_STEPS,
  normalizeWorkflowKey,
  DEFAULT_CATALOG_FALLBACK,
  isCatalogItemSelected,
  toggleCatalogServiceSelection,
} from '../utils/workflow';
import AnalyticsCharts from '../components/AnalyticsCharts';
import TruckPhotoManagerModal from '../components/TruckPhotoManagerModal';
import InvoiceManagerModal from '../components/InvoiceManagerModal';
import BatchInvoiceImportModal from '../components/BatchInvoiceImportModal';
import CertificateExpiryBanner from '../components/CertificateExpiryBanner';

const months = [
  { label: 'Todos os Períodos', value: -1 },
  { label: 'Janeiro', value: 0 },
  { label: 'Fevereiro', value: 1 },
  { label: 'Março', value: 2 },
  { label: 'Abril', value: 3 },
  { label: 'Maio', value: 4 },
  { label: 'Junho', value: 5 },
  { label: 'Julho', value: 6 },
  { label: 'Agosto', value: 7 },
  { label: 'Setembro', value: 8 },
  { label: 'Outubro', value: 9 },
  { label: 'Novembro', value: 10 },
  { label: 'Dezembro', value: 11 },
];

function formatBRL(val) {
  return Number(val || 0).toLocaleString('pt-BR', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  });
}

export default function Dashboard({
  navigation,
  onOpenTruckHistory,
  onOpenFinancial,
  onOpenSettings,
}) {
  const { theme } = useTheme();
  const { user, canSeeCompanyFinance, isAssistant } = useAuth();
  const { width } = useWindowDimensions();
  const isDesktop = Platform.OS === 'web' && width >= 1040;
  const styles = getStyles(theme);

  const [services, setServices] = useState([]);
  const [catalog, setCatalog] = useState(DEFAULT_CATALOG_FALLBACK);
  const [certInfo, setCertInfo] = useState(null);
  const [loading, setLoading] = useState(true);
  const [selectedMonth, setSelectedMonth] = useState(-1);
  const [selectedYear, setSelectedYear] = useState(new Date().getFullYear());
  const [searchQuery, setSearchQuery] = useState('');
  const [workflowFilter, setWorkflowFilter] = useState('all');
  const [onlyPendingValue, setOnlyPendingValue] = useState(false);
  const [showCharts, setShowCharts] = useState(true);
  const [showMonthPicker, setShowMonthPicker] = useState(false);
  const [showBatchImport, setShowBatchImport] = useState(false);

  // Scanner OCR states
  const [scanning, setScanning] = useState(false);
  const [scanModal, setScanModal] = useState(null);

  // Quick Value & Work Done Modal states
  const [valueModalService, setValueModalService] = useState(null);
  const [quickValueInput, setQuickValueInput] = useState('');
  const [quickWorkInput, setQuickWorkInput] = useState('');
  const [savingQuickValue, setSavingQuickValue] = useState(false);

  // Modal de Fotos do Caminhão (Antes / Depois)
  const [photoModalService, setPhotoModalService] = useState(null);

  // Modal de Notas Fiscais e Tramitação
  const [invoiceModalService, setInvoiceModalService] = useState(null);

  const notify = (title, msg) => {
    if (Platform.OS === 'web' && typeof window !== 'undefined') {
      window.alert(`${title}: ${msg}`);
    } else {
      Alert.alert(title, msg);
    }
  };

  const loadServices = useCallback(async () => {
    try {
      setLoading(true);
      const [list, catList, certRes] = await Promise.all([
        api.listServices(),
        api.listCatalog().catch(() => DEFAULT_CATALOG_FALLBACK),
        canSeeCompanyFinance
          ? api.getCertificateInfo().catch(() => null)
          : Promise.resolve(null),
      ]);
      setServices(list);
      if (Array.isArray(catList) && catList.length > 0) {
        setCatalog(catList.filter((c) => c.ativo !== false));
      }
      setCertInfo(certRes?.certificate || null);
    } catch (err) {
      notify('Erro', err.message || 'Erro ao carregar serviços.');
    } finally {
      setLoading(false);
    }
  }, [canSeeCompanyFinance]);

  useFocusEffect(
    useCallback(() => {
      loadServices();
    }, [loadServices])
  );

  const handleScanPhoto = async (useCamera = false) => {
    try {
      const picker = useCamera ? launchCamera : launchImageLibrary;
      const picked = await picker({
        mediaType: 'photo',
        includeBase64: true,
        quality: 0.9,
      });

      if (picked?.didCancel || !picked?.assets?.[0]) return;
      const asset = picked.assets[0];
      const base64Data = asset.base64 || asset.uri;
      if (!base64Data) return;

      setScanning(true);
      const extracted = await api.scanServiceOrderPhoto(base64Data);

      if (extracted.chassi && extracted.ss) {
        const created = await api.createService({
          ss: extracted.ss,
          ordem: extracted.ss,
          chassi: extracted.chassi,
          placa: extracted.placa || '',
          modelo: extracted.modelo || '',
          vin: extracted.vin || '',
          cliente: extracted.cliente || '',
          cnpjCliente: extracted.cnpjCliente || '',
          descricao: extracted.descricao || '',
          valor: 0,
          valorPendente: true,
          workflowStatus: 'em_servico',
          status: 'Em Serviço',
          data: new Date().toISOString(),
          origemCadastro: 'foto_ocr',
          fotoPreview: extracted.fotoPreview || '',
          fotosCaminhao: [],
        });

        await loadServices();

        setScanModal({
          createdId: created.id || created._id,
          autoSaved: true,
          ss: created.ss,
          chassi: created.chassi,
          placa: created.placa || '',
          modelo: created.modelo || '',
          cliente: created.cliente || '',
          cnpjCliente: created.cnpjCliente || '',
          descricao: created.servicoRealizado || created.descricao || '',
          fotosCaminhao: [],
          valor: '',
          fotoPreview: extracted.fotoPreview || '',
        });
      } else {
        setScanModal({
          createdId: null,
          autoSaved: false,
          ss: extracted.ss || '',
          chassi: extracted.chassi || '',
          placa: extracted.placa || '',
          modelo: extracted.modelo || '',
          cliente: extracted.cliente || '',
          cnpjCliente: extracted.cnpjCliente || '',
          descricao: extracted.descricao || '',
          fotosCaminhao: [],
          valor: '',
          fotoPreview: extracted.fotoPreview || '',
        });
      }
    } catch (err) {
      notify('Erro ao ler foto', err.message || 'Não foi possível processar a imagem da SS.');
    } finally {
      setScanning(false);
    }
  };

  const handleAttachPhotoToScanModal = async (useCamera = false) => {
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
      setScanModal((prev) => ({
        ...prev,
        fotosCaminhao: [
          ...(Array.isArray(prev?.fotosCaminhao) ? prev.fotosCaminhao : []),
          {
            id: `foto-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
            tipo: 'depois',
            url: compressed,
            legenda: 'Foto do caminhão',
            data: new Date().toISOString(),
          },
        ],
      }));
    } catch (_err) {
      notify('Erro', 'Não foi possível anexar a foto do caminhão.');
    }
  };

  const handleConfirmScanModal = async () => {
    if (!scanModal) return;
    if (!scanModal.chassi.trim() || !scanModal.ss.trim()) {
      notify('Atenção', 'Preencha o Chassi e o Número da SS.');
      return;
    }

    const cleanVal = String(scanModal.valor || '').replace(',', '.').trim();
    const numericVal = cleanVal ? Number(cleanVal) : 0;
    const workText = String(scanModal.descricao || '').trim();
    const attachedPhotos = Array.isArray(scanModal.fotosCaminhao) ? scanModal.fotosCaminhao : [];

    try {
      if (scanModal.createdId) {
        await api.updateService(scanModal.createdId, {
          ss: scanModal.ss.trim(),
          ordem: scanModal.ss.trim(),
          chassi: scanModal.chassi.trim(),
          placa: scanModal.placa.trim().toUpperCase(),
          modelo: scanModal.modelo.trim(),
          cliente: scanModal.cliente.trim(),
          cnpjCliente: scanModal.cnpjCliente.trim(),
          descricao: workText,
          servicoRealizado: workText,
          fotosCaminhao: attachedPhotos,
          valor: numericVal,
          valorPendente: numericVal <= 0,
        });
      } else {
        await api.createService({
          ss: scanModal.ss.trim(),
          ordem: scanModal.ss.trim(),
          chassi: scanModal.chassi.trim(),
          placa: scanModal.placa.trim().toUpperCase(),
          modelo: scanModal.modelo.trim(),
          cliente: scanModal.cliente.trim(),
          cnpjCliente: scanModal.cnpjCliente.trim(),
          descricao: workText,
          servicoRealizado: workText,
          fotosCaminhao: attachedPhotos,
          valor: numericVal,
          valorPendente: numericVal <= 0,
          workflowStatus: 'em_servico',
          status: 'Em Serviço',
          data: new Date().toISOString(),
          origemCadastro: 'foto_ocr',
          fotoPreview: scanModal.fotoPreview || '',
        });
      }
      setScanModal(null);
      loadServices();
    } catch (err) {
      notify('Erro', err.message || 'Não foi possível salvar os ajustes.');
    }
  };

  const handleSaveQuickValue = async () => {
    if (!valueModalService) return;
    const clean = String(quickValueInput || '').replace(',', '.').trim();
    const num = clean ? Number(clean) : 0;
    if (clean && (Number.isNaN(num) || num < 0)) {
      notify('Valor inválido', 'Digite um valor numérico válido.');
      return;
    }

    setSavingQuickValue(true);
    try {
      const workDone = String(quickWorkInput || '').trim();
      await api.updateService(
        valueModalService.id || valueModalService._id || valueModalService.data,
        {
          valor: num,
          valorPendente: num <= 0,
          descricao: workDone,
          servicoRealizado: workDone,
        }
      );
      setValueModalService(null);
      setQuickValueInput('');
      setQuickWorkInput('');
      loadServices();
    } catch (err) {
      notify('Erro', err.message || 'Falha ao salvar informações.');
    } finally {
      setSavingQuickValue(false);
    }
  };

  const handleDeleteService = (service) => {
    const runDelete = async () => {
      try {
        await api.deleteService(service.id || service._id || service.data);
        loadServices();
      } catch (err) {
        notify('Erro', err.message || 'Erro ao excluir.');
      }
    };

    if (Platform.OS === 'web' && typeof window !== 'undefined') {
      if (window.confirm(`Deseja realmente excluir a SS ${service.ss || service.ordem}?`)) {
        runDelete();
      }
      return;
    }

    Alert.alert('Confirmar exclusão', 'Deseja excluir este serviço?', [
      { text: 'Cancelar', style: 'cancel' },
      { text: 'Excluir', style: 'destructive', onPress: runDelete },
    ]);
  };

  // Serviços do período selecionado (quando -1 exibe TODOS os serviços cadastrados)
  const monthServices =
    selectedMonth === -1
      ? services
      : services.filter((s) => {
          const d = new Date(s.data);
          return d.getMonth() === selectedMonth && d.getFullYear() === selectedYear;
        });

  // Alertas globais / mensais
  const pendingValueMonth = monthServices.filter(
    (s) => s.valorPendente || Number(s.valor || 0) <= 0
  );
  const pendingDanfeMonth = monthServices.filter(
    (s) => !s.nfEmitida && !s.valorPendente && Number(s.valor || 0) > 0
  );
  const pendingDanfeSum = pendingDanfeMonth.reduce((acc, s) => acc + (Number(s.valor) || 0), 0);

  const filteredServices = monthServices.filter((s) => {
    if (workflowFilter !== 'all' && normalizeWorkflowKey(s) !== workflowFilter) {
      return false;
    }
    if (onlyPendingValue && !(s.valorPendente || Number(s.valor || 0) <= 0)) {
      return false;
    }
    if (!searchQuery.trim()) return true;
    const q = searchQuery.toLowerCase().trim();
    return (
      String(s.ss || s.ordem || '').toLowerCase().includes(q) ||
      String(s.chassi || '').toLowerCase().includes(q) ||
      String(s.placa || '').toLowerCase().includes(q) ||
      String(s.cliente || '').toLowerCase().includes(q)
    );
  });

  const totalValue = monthServices.reduce((acc, s) => acc + (Number(s.valor) || 0), 0);

  const renderServiceItem = ({ item }) => {
    const isPendingVal = item.valorPendente || Number(item.valor || 0) <= 0;
    const truckPhotos = Array.isArray(item.fotosCaminhao) ? item.fotosCaminhao : [];
    const totalPhotoCount = truckPhotos.length + (item.fotoPreview ? 1 : 0);

    // Conta quantas passagens esse chassi tem no histórico total
    const chassiPasses = services.filter(
      (s) =>
        s.chassi &&
        item.chassi &&
        String(s.chassi).toUpperCase().trim() === String(item.chassi).toUpperCase().trim()
    ).length;

    return (
      <View
        style={[
          styles.serviceCard,
          isDesktop && { flex: 1 },
          isPendingVal && { borderColor: theme.warning },
        ]}
      >
        <View style={styles.serviceTopRow}>
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
            <View style={styles.ssPill}>
              <Text style={styles.ssPillText}>SS #{item.ss || item.ordem}</Text>
            </View>
            {item.modelo ? <Text style={styles.modelTag}>{item.modelo}</Text> : null}
            {item.origemCadastro === 'foto_ocr' ? (
              <Text style={styles.photoTag}>📷 Via Foto SS</Text>
            ) : null}
            {chassiPasses > 1 ? (
              <TouchableOpacity
                style={styles.recurringTag}
                onPress={() => onOpenTruckHistory && onOpenTruckHistory(item.chassi)}
              >
                <Text style={styles.recurringTagText}>🔄 {chassiPasses}ª passagem</Text>
              </TouchableOpacity>
            ) : null}
          </View>

          <View style={{ flexDirection: 'row', gap: 6, alignItems: 'center' }}>
            {item.notasFiscais && item.notasFiscais.length > 0 ? (
              <TouchableOpacity
                style={[styles.badge, { backgroundColor: theme.primarySoft }]}
                onPress={() => setInvoiceModalService(item)}
              >
                <Text style={[styles.badgeText, { color: theme.primary }]}>
                  📄 {item.notasFiscais.length} NF(s) Anexa(s)
                </Text>
              </TouchableOpacity>
            ) : item.nfEmitida ? (
              <TouchableOpacity
                style={[styles.badge, { backgroundColor: theme.primarySoft }]}
                onPress={() => setInvoiceModalService(item)}
              >
                <Text style={[styles.badgeText, { color: theme.primary }]}>
                  🧾 NF #{item.numeroNf || 'Emitida'}
                </Text>
              </TouchableOpacity>
            ) : null}
            <TouchableOpacity
              onPress={() => setInvoiceModalService(item)}
              style={[
                styles.badge,
                {
                  backgroundColor:
                    item.workflowStatus === 'concluido_enviado'
                      ? theme.successSoft
                      : item.workflowStatus === 'liberado_faturamento'
                      ? theme.primarySoft
                      : item.workflowStatus === 'finalizado_aguardando_liberacao'
                      ? theme.warningSoft || theme.cardAlt
                      : theme.cardAlt,
                },
              ]}
            >
              <Text
                style={[
                  styles.badgeText,
                  {
                    color:
                      item.workflowStatus === 'concluido_enviado'
                        ? theme.success
                        : item.workflowStatus === 'liberado_faturamento'
                        ? theme.primary
                        : theme.textSecondary,
                  },
                ]}
              >
                {item.status || 'Em Serviço'}
              </Text>
            </TouchableOpacity>
          </View>
        </View>

        <View style={styles.detailsGrid}>
          <TouchableOpacity
            style={styles.detailBox}
            onPress={() => onOpenTruckHistory && onOpenTruckHistory(item.chassi)}
          >
            <Text style={styles.detailLabel}>Chassi (Ver Prontuário)</Text>
            <Text style={[styles.detailValue, { color: theme.primary }]}>
              {item.chassi} ↗
            </Text>
          </TouchableOpacity>
          <View style={styles.detailBox}>
            <Text style={styles.detailLabel}>Placa</Text>
            <Text style={styles.detailValue}>{item.placa || '—'}</Text>
          </View>
          <View style={styles.detailBox}>
            <Text style={styles.detailLabel}>Data</Text>
            <Text style={styles.detailValue}>
              {new Date(item.data).toLocaleDateString('pt-BR')}
            </Text>
          </View>
          <View style={styles.detailBox}>
            <Text style={styles.detailLabel}>Valor</Text>
            {isPendingVal ? (
              <Text style={[styles.detailValue, { color: theme.warning }]}>⏳ A definir</Text>
            ) : (
              <Text style={[styles.detailValue, { color: theme.success }]}>
                R$ {formatBRL(item.valor)}
              </Text>
            )}
          </View>
        </View>

        {item.cliente ? (
          <Text style={styles.clientLine} numberOfLines={1}>
            🏢 {item.cliente} {item.cnpjCliente ? `(${item.cnpjCliente})` : ''}
          </Text>
        ) : null}

        {/* Campo exibindo O QUE FOI FEITO NO CAMINHÃO */}
        {item.servicoRealizado || item.descricao ? (
          <TouchableOpacity
            style={styles.workDoneBox}
            onPress={() => {
              setValueModalService(item);
              setQuickValueInput(item.valor && Number(item.valor) > 0 ? String(item.valor) : '');
              setQuickWorkInput(item.servicoRealizado || item.descricao || '');
            }}
          >
            <Text style={styles.workDoneLabel}>🔧 O que foi feito no caminhão (toque p/ editar):</Text>
            <Text style={styles.workDoneText}>{item.servicoRealizado || item.descricao}</Text>
          </TouchableOpacity>
        ) : (
          <TouchableOpacity
            style={styles.addWorkDoneBtn}
            onPress={() => {
              setValueModalService(item);
              setQuickValueInput(item.valor && Number(item.valor) > 0 ? String(item.valor) : '');
              setQuickWorkInput('');
            }}
          >
            <Text style={styles.addWorkDoneBtnText}>
              🔧 + Adicionar o que foi feito no caminhão
            </Text>
          </TouchableOpacity>
        )}

        {/* Resumo leve de Fotos Antes e Depois (arquivos pesados carregados sob demanda) */}
        {truckPhotos.length > 0 ? (
          <TouchableOpacity
            style={styles.workDoneBox}
            onPress={() => setPhotoModalService(item)}
          >
            <Text style={{ color: theme.primary, fontSize: 12, fontWeight: '800' }}>
              📸 {truckPhotos.length} foto(s) registrada(s) (
              {truckPhotos.filter((p) => p.tipo === 'antes').length} Antes •{' '}
              {truckPhotos.filter((p) => p.tipo === 'depois').length} Depois) — Toque para abrir galeria
            </Text>
          </TouchableOpacity>
        ) : null}

        <View style={styles.cardActions}>
          {isPendingVal ? (
            <TouchableOpacity
              style={styles.defineValueBtn}
              onPress={() => {
                setValueModalService(item);
                setQuickValueInput('');
                setQuickWorkInput(item.servicoRealizado || item.descricao || '');
              }}
            >
              <Text style={styles.defineValueBtnText}>💰 Definir Valor / Serviço</Text>
            </TouchableOpacity>
          ) : null}

          <TouchableOpacity
            style={[styles.photosBtn, { backgroundColor: theme.primary }]}
            onPress={() => setInvoiceModalService(item)}
          >
            <Text style={[styles.photosBtnText, { color: '#fff' }]}>
              📄 Notas Fiscais ({item.notasFiscais?.length || (item.nfEmitida ? 1 : 0)}) & Tramitação
            </Text>
          </TouchableOpacity>

          <TouchableOpacity
            style={styles.photosBtn}
            onPress={() => setPhotoModalService(item)}
          >
            <Text style={styles.photosBtnText}>
              📸 Fotos ({totalPhotoCount})
            </Text>
          </TouchableOpacity>

          {onOpenTruckHistory ? (
            <TouchableOpacity
              style={styles.historyBtn}
              onPress={() => onOpenTruckHistory(item.chassi)}
            >
              <Text style={styles.historyBtnText}>🚛 Prontuário</Text>
            </TouchableOpacity>
          ) : null}

          <TouchableOpacity
            style={styles.editBtn}
            onPress={() => navigation.navigate('EditService', { service: item })}
          >
            <Text style={styles.editBtnText}>Editar</Text>
          </TouchableOpacity>

          {!isAssistant ? (
            <TouchableOpacity
              style={styles.deleteBtn}
              onPress={() => handleDeleteService(item)}
            >
              <Text style={styles.deleteBtnText}>Excluir</Text>
            </TouchableOpacity>
          ) : null}
        </View>
      </View>
    );
  };

  const listHeader = (
    <View>
      {/* ALERTA DE VENCIMENTO DO CERTIFICADO DIGITAL (Exibido p/ Admin e Dono se vencido ou <= 30 dias) */}
      {canSeeCompanyFinance && certInfo?.validUntil ? (
        <CertificateExpiryBanner
          validUntil={certInfo.validUntil}
          fileName={certInfo.fileName}
          onPressConfigure={onOpenSettings}
        />
      ) : null}

      {/* ALERTAS INTELIGENTES: Serviços Sem Valor e Notas Pendentes */}
      {pendingValueMonth.length > 0 || pendingDanfeMonth.length > 0 ? (
        <View style={styles.alertsStack}>
          {pendingValueMonth.length > 0 ? (
            <View style={[styles.alertBanner, styles.alertWarning]}>
              <View style={{ flex: 1 }}>
                <Text style={[styles.alertTitle, { color: theme.warning }]}>
                  ⚠️ {pendingValueMonth.length}{' '}
                  {pendingValueMonth.length === 1
                    ? 'serviço aguardando definição de valor'
                    : 'serviços aguardando definição de valor'}
                </Text>
                <Text style={styles.alertSub}>
                  Defina os valores pendentes para que entrem no faturamento e na emissão da DANFE.
                </Text>
              </View>
              <TouchableOpacity
                style={[
                  styles.alertActionBtn,
                  {
                    backgroundColor: onlyPendingValue ? theme.warning : theme.card,
                    borderColor: theme.warning,
                  },
                ]}
                onPress={() => setOnlyPendingValue((p) => !p)}
              >
                <Text
                  style={{
                    color: onlyPendingValue ? '#000' : theme.warning,
                    fontWeight: '800',
                    fontSize: 12,
                  }}
                >
                  {onlyPendingValue ? 'Mostrar Todos' : 'Filtrar Sem Valor'}
                </Text>
              </TouchableOpacity>
            </View>
          ) : null}

          {pendingDanfeMonth.length > 0 ? (
            <View style={[styles.alertBanner, styles.alertInfo]}>
              <View style={{ flex: 1 }}>
                <Text style={[styles.alertTitle, { color: theme.primary }]}>
                  🧾 {pendingDanfeMonth.length}{' '}
                  {pendingDanfeMonth.length === 1
                    ? 'serviço pronto aguardando emissão de DANFE'
                    : 'serviços prontos aguardando emissão de DANFE'}{' '}
                  (R$ {formatBRL(pendingDanfeSum)})
                </Text>
                <Text style={styles.alertSub}>
                  Estes serviços já possuem valor definido e estão prontos para o contador emitir a Nota Fiscal.
                </Text>
              </View>
              {onOpenFinancial ? (
                <TouchableOpacity
                  style={[
                    styles.alertActionBtn,
                    { backgroundColor: theme.primary, borderColor: theme.primary },
                  ]}
                  onPress={onOpenFinancial}
                >
                  <Text style={{ color: '#fff', fontWeight: '800', fontSize: 12 }}>
                    Abrir Financeiro →
                  </Text>
                </TouchableOpacity>
              ) : null}
            </View>
          ) : null}
        </View>
      ) : null}

      {/* Barra rápida de adição por foto da SS ou manual */}
      <View style={styles.quickActionCard}>
        <View style={{ flex: 1 }}>
          <Text style={styles.quickActionTitle}>Adicionar Ordem de Serviço (SS)</Text>
          <Text style={styles.quickActionSub}>
            Tire foto da folha SS para cadastrar Chassi e SS na hora e definir o valor depois.
          </Text>
        </View>
        <View style={styles.quickButtonsWrap}>
          <TouchableOpacity
            style={styles.cameraBtn}
            onPress={() => handleScanPhoto(true)}
            disabled={scanning}
          >
            <Text style={styles.cameraBtnText}>
              {scanning ? 'Processando...' : '📸 Câmera SS'}
            </Text>
          </TouchableOpacity>

          <TouchableOpacity
            style={styles.uploadPhotoBtn}
            onPress={() => handleScanPhoto(false)}
            disabled={scanning}
          >
            <Text style={styles.uploadPhotoBtnText}>🖼️ Enviar Foto SS</Text>
          </TouchableOpacity>

          <TouchableOpacity
            style={styles.manualBtn}
            onPress={() => navigation.navigate('AddService')}
          >
            <Text style={styles.manualBtnText}>+ Manual</Text>
          </TouchableOpacity>

          {canSeeCompanyFinance ? (
            <TouchableOpacity
              style={styles.uploadPhotoBtn}
              onPress={() => setShowBatchImport(true)}
            >
              <Text style={styles.uploadPhotoBtnText}>📥 Subir NFs Antigas (Lote)</Text>
            </TouchableOpacity>
          ) : null}

          {onOpenSettings ? (
            <TouchableOpacity
              style={styles.uploadPhotoBtn}
              onPress={onOpenSettings}
            >
              <Text style={styles.uploadPhotoBtnText}>🏷️ Catálogo & Preços</Text>
            </TouchableOpacity>
          ) : null}

          {canSeeCompanyFinance ? (
            <TouchableOpacity
              style={styles.toggleChartsBtn}
              onPress={() => setShowCharts((c) => !c)}
            >
              <Text style={styles.toggleChartsBtnText}>
                {showCharts ? '📊 Ocultar Gráficos' : '📊 Ver Gráficos'}
              </Text>
            </TouchableOpacity>
          ) : null}
        </View>
      </View>

      {scanning ? (
        <View style={styles.scanningBanner}>
          <ActivityIndicator color={theme.primary} />
          <Text style={styles.scanningBannerText}>
            Lendo foto da Solicitação de Serviço (identificando Chassi no topo e Número SS)...
          </Text>
        </View>
      ) : null}

      {/* Gráficos de Indicadores Rápidos (visível apenas p/ Responsável da Empresa e Admin) */}
      {canSeeCompanyFinance && showCharts ? (
        <AnalyticsCharts
          services={services}
          selectedMonth={selectedMonth}
          selectedYear={selectedYear}
        />
      ) : null}

      {/* Resumo e Filtros por Etapa do Fluxo */}
      <View style={styles.filterBar}>
        <View style={styles.kpiGroup}>
          {canSeeCompanyFinance ? (
            <View style={styles.kpiItem}>
              <Text style={styles.kpiLabel}>
                {selectedMonth === -1 ? 'Total Geral' : 'Total do Mês'}
              </Text>
              <Text style={[styles.kpiValue, { color: theme.success }]}>
                R$ {formatBRL(totalValue)}
              </Text>
            </View>
          ) : null}
          <View style={styles.kpiItem}>
            <Text style={styles.kpiLabel}>
              {selectedMonth === -1 ? 'Total de Serviços' : 'Serviços no Mês'}
            </Text>
            <Text style={styles.kpiValue}>{monthServices.length}</Text>
          </View>
          {pendingValueMonth.length > 0 ? (
            <View style={styles.kpiItem}>
              <Text style={styles.kpiLabel}>Sem Valor</Text>
              <Text style={[styles.kpiValue, { color: theme.warning }]}>
                {pendingValueMonth.length} pend.
              </Text>
            </View>
          ) : null}
        </View>

        <View style={styles.searchAndMonthRow}>
          <TextInput
            style={styles.searchInput}
            value={searchQuery}
            onChangeText={setSearchQuery}
            placeholder="Buscar por SS, Chassi, Placa ou Cliente..."
            placeholderTextColor={theme.textMuted}
          />
          <TouchableOpacity
            style={styles.monthSelectorBtn}
            onPress={() => setShowMonthPicker(true)}
          >
            <Text style={styles.monthSelectorText}>
              {selectedMonth === -1
                ? '📅 Todos os Períodos ▼'
                : `📅 ${months.find((m) => m.value === selectedMonth)?.label || ''} / ${selectedYear} ▼`}
            </Text>
          </TouchableOpacity>
        </View>

        {/* Chips de Filtro por Etapa do Fluxo */}
        <ScrollView horizontal showsHorizontalScrollIndicator={false} style={{ marginTop: 10 }}>
          <View style={{ flexDirection: 'row', gap: 7 }}>
            {[
              { key: 'all', label: `Todos (${monthServices.length})` },
              ...WORKFLOW_STEPS.map((st) => {
                const cnt = monthServices.filter((s) => normalizeWorkflowKey(s) === st.key).length;
                return {
                  key: st.key,
                  label: `${st.icon} ${st.shortLabel} (${cnt})`,
                };
              }),
            ].map((chip) => {
              const active = workflowFilter === chip.key;
              return (
                <TouchableOpacity
                  key={chip.key}
                  style={[
                    styles.quickChip,
                    active && { backgroundColor: theme.primary, borderColor: theme.primary },
                  ]}
                  onPress={() => setWorkflowFilter(chip.key)}
                >
                  <Text
                    style={[
                      styles.quickChipText,
                      active && { color: '#fff', fontWeight: '800' },
                    ]}
                  >
                    {chip.label}
                  </Text>
                </TouchableOpacity>
              );
            })}
          </View>
        </ScrollView>
      </View>
    </View>
  );

  return (
    <View style={styles.container}>
      <FlatList
        key={isDesktop ? 'desktop-2cols' : 'mobile-1col'}
        numColumns={isDesktop ? 2 : 1}
        columnWrapperStyle={isDesktop ? { gap: 14 } : undefined}
        data={loading ? [] : filteredServices}
        renderItem={renderServiceItem}
        keyExtractor={(item, idx) => String(item.id || item._id || idx)}
        ListHeaderComponent={listHeader}
        ListEmptyComponent={
          loading ? (
            <View style={styles.emptyBox}>
              <ActivityIndicator color={theme.primary} size="large" />
            </View>
          ) : (
            <View style={styles.emptyBox}>
              <Text style={styles.emptyTitle}>Nenhum serviço encontrado</Text>
              <Text style={styles.emptySub}>
                {services.length > 0
                  ? `Existem ${services.length} serviço(s) cadastrado(s), mas estão ocultos pelo filtro atual.`
                  : 'Use o botão "📸 Câmera SS", "🖼️ Enviar Foto SS" ou "+ Manual" acima para cadastrar uma ordem de serviço!'}
              </Text>
              {services.length > 0 ? (
                <TouchableOpacity
                  style={[styles.cameraBtn, { marginTop: 12 }]}
                  onPress={() => {
                    setSelectedMonth(-1);
                    setWorkflowFilter('all');
                    setOnlyPendingValue(false);
                    setSearchQuery('');
                  }}
                >
                  <Text style={styles.cameraBtnText}>
                    Mostrar Todos os Serviços ({services.length})
                  </Text>
                </TouchableOpacity>
              ) : null}
            </View>
          )
        }
        contentContainerStyle={{ paddingBottom: 36 }}
      />

      {/* Modal: Galeria e Upload de Fotos do Caminhão (Antes / Depois) */}
      <TruckPhotoManagerModal
        visible={Boolean(photoModalService)}
        service={photoModalService}
        onClose={() => setPhotoModalService(null)}
        onUpdated={() => loadServices()}
      />

      {/* Modal: Gestão de Notas Fiscais e Tramitação de Fluxo */}
      <InvoiceManagerModal
        visible={Boolean(invoiceModalService)}
        service={invoiceModalService}
        onClose={() => setInvoiceModalService(null)}
        onUpdated={() => loadServices()}
        theme={theme}
      />

      {/* Modal: Importação em Lote de Notas Antigas / Emitidas */}
      <BatchInvoiceImportModal
        visible={showBatchImport}
        existingServices={services}
        onClose={() => setShowBatchImport(false)}
        onImported={() => loadServices()}
        theme={theme}
      />

      {/* Modal: Confirmação rápida de Foto SS Escaneada */}
      <Modal
        visible={Boolean(scanModal)}
        transparent
        animationType="fade"
        onRequestClose={() => setScanModal(null)}
      >
        <View style={styles.modalOverlay}>
          <ScrollView
            contentContainerStyle={{ flexGrow: 1, justifyContent: 'center', alignItems: 'center' }}
            style={{ width: '100%' }}
          >
            <View style={[styles.modalCard, { maxWidth: 460 }]}>
              <Text style={styles.modalTitle}>
                {scanModal?.autoSaved
                  ? '✅ Serviço Adicionado pela Foto!'
                  : '📷 Confira os Dados da Folha SS'}
              </Text>
              <Text style={styles.modalSub}>
                {scanModal?.autoSaved
                  ? 'O Chassi e a SS já foram salvos! Você pode fechar para definir o valor depois ou já informar o valor abaixo.'
                  : 'Complete ou ajuste os campos identificados na imagem antes de salvar.'}
              </Text>

              {scanModal?.fotoPreview ? (
                <Image
                  source={{ uri: scanModal.fotoPreview }}
                  style={styles.previewThumb}
                  resizeMode="cover"
                />
              ) : null}

              <View style={{ flexDirection: 'row', gap: 10 }}>
                <View style={{ flex: 1 }}>
                  <Text style={styles.inputLabel}>Número SS *</Text>
                  <TextInput
                    style={styles.modalInput}
                    value={scanModal?.ss || ''}
                    onChangeText={(t) => setScanModal((p) => ({ ...p, ss: t }))}
                    placeholder="Ex: 3396680"
                    placeholderTextColor={theme.textMuted}
                  />
                </View>
                <View style={{ flex: 1 }}>
                  <Text style={styles.inputLabel}>Chassi *</Text>
                  <TextInput
                    style={styles.modalInput}
                    value={scanModal?.chassi || ''}
                    onChangeText={(t) => setScanModal((p) => ({ ...p, chassi: t }))}
                    placeholder="Ex: 00887527"
                    placeholderTextColor={theme.textMuted}
                  />
                </View>
              </View>

              <View style={{ flexDirection: 'row', gap: 10 }}>
                <View style={{ flex: 1 }}>
                  <Text style={styles.inputLabel}>Placa</Text>
                  <TextInput
                    style={styles.modalInput}
                    value={scanModal?.placa || ''}
                    onChangeText={(t) => setScanModal((p) => ({ ...p, placa: t }))}
                    placeholder="Ex: RDZ5C77"
                    placeholderTextColor={theme.textMuted}
                  />
                </View>
                <View style={{ flex: 1 }}>
                  <Text style={styles.inputLabel}>Modelo</Text>
                  <TextInput
                    style={styles.modalInput}
                    value={scanModal?.modelo || ''}
                    onChangeText={(t) => setScanModal((p) => ({ ...p, modelo: t }))}
                    placeholder="Ex: FH (4)"
                    placeholderTextColor={theme.textMuted}
                  />
                </View>
              </View>

              <Text style={styles.inputLabel}>🔧 O que foi feito no caminhão (Catálogo c/ Preço Automático)</Text>
              <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 6, marginBottom: 8 }}>
                {catalog.map((item) => {
                  const selected = isCatalogItemSelected(item.nome, scanModal?.descricao || '');
                  const hasPrice = Number(item.valorPadrao) > 0;
                  return (
                    <TouchableOpacity
                      key={item.id || item.nome}
                      style={[
                        styles.quickChip,
                        selected && { backgroundColor: theme.primary, borderColor: theme.primary },
                      ]}
                      onPress={() =>
                        setScanModal((p) => {
                          const { nextDesc, nextValor } = toggleCatalogServiceSelection({
                            item,
                            currentDesc: p?.descricao || '',
                            currentValor: p?.valor || '',
                          });
                          return { ...p, descricao: nextDesc, valor: nextValor };
                        })
                      }
                    >
                      <Text
                        style={[
                          styles.quickChipText,
                          selected && { color: '#fff', fontWeight: '800' },
                        ]}
                      >
                        {selected ? '✓ ' : '+ '}
                        {item.nome}
                        {hasPrice ? ` (R$ ${formatBRL(item.valorPadrao)})` : ''}
                      </Text>
                    </TouchableOpacity>
                  );
                })}
              </View>
              <TextInput
                style={[styles.modalInput, { minHeight: 62, textAlignVertical: 'top' }]}
                value={scanModal?.descricao || ''}
                onChangeText={(t) => setScanModal((p) => ({ ...p, descricao: t }))}
                multiline
                placeholder="Ex: Montagem de cabine, instalação de para-brisa..."
                placeholderTextColor={theme.textMuted}
              />

              <Text style={styles.inputLabel}>🚛 Vincular Fotos do Caminhão</Text>
              <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8, marginBottom: 10 }}>
                <TouchableOpacity
                  style={styles.attachModalBtn}
                  onPress={() => handleAttachPhotoToScanModal(true)}
                >
                  <Text style={styles.attachModalBtnText}>📸 Tirar Foto do Caminhão</Text>
                </TouchableOpacity>
                <TouchableOpacity
                  style={styles.attachModalBtn}
                  onPress={() => handleAttachPhotoToScanModal(false)}
                >
                  <Text style={styles.attachModalBtnText}>🖼️ Escolher Foto do Caminhão</Text>
                </TouchableOpacity>
              </View>
              {Array.isArray(scanModal?.fotosCaminhao) && scanModal.fotosCaminhao.length > 0 ? (
                <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8, marginBottom: 10 }}>
                  {scanModal.fotosCaminhao.map((p) => (
                    <Image
                      key={p.id}
                      source={{ uri: p.url }}
                      style={{ width: 58, height: 58, borderRadius: 8 }}
                    />
                  ))}
                </View>
              ) : null}

              <Text style={styles.inputLabel}>Valor (R$) — Opcional agora</Text>
              <TextInput
                style={styles.modalInput}
                value={scanModal?.valor || ''}
                onChangeText={(t) => setScanModal((p) => ({ ...p, valor: t }))}
                placeholder="Deixe vazio para definir sozinho depois"
                keyboardType="numeric"
                placeholderTextColor={theme.textMuted}
              />

              <View style={{ flexDirection: 'row', gap: 10, marginTop: 8 }}>
                <TouchableOpacity
                  style={[styles.primaryModalBtn, { flex: 1 }]}
                  onPress={handleConfirmScanModal}
                >
                  <Text style={styles.primaryModalBtnText}>
                    {scanModal?.valor?.trim()
                      ? 'Salvar Serviço com Valor'
                      : 'Salvar Serviço (Definir Valor Depois)'}
                  </Text>
                </TouchableOpacity>
              </View>
            </View>
          </ScrollView>
        </View>
      </Modal>

      {/* Modal: Definir Valor e O Que Foi Feito no Caminhão */}
      <Modal
        visible={Boolean(valueModalService)}
        transparent
        animationType="fade"
        onRequestClose={() => setValueModalService(null)}
      >
        <View style={styles.modalOverlay}>
          <View style={[styles.modalCard, { maxWidth: 460 }]}>
            <Text style={styles.modalTitle}>🔧 Serviço Realizado & Valor</Text>
            <Text style={styles.modalSub}>
              SS #{valueModalService?.ss || valueModalService?.ordem} • Chassi{' '}
              {valueModalService?.chassi}
            </Text>

            <Text style={styles.inputLabel}>O que foi feito no caminhão (Toque p/ somar preço)</Text>
            <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 6, marginBottom: 8 }}>
              {catalog.map((item) => {
                const selected = isCatalogItemSelected(item.nome, quickWorkInput);
                const hasPrice = Number(item.valorPadrao) > 0;
                return (
                  <TouchableOpacity
                    key={item.id || item.nome}
                    style={[
                      styles.quickChip,
                      selected && { backgroundColor: theme.primary, borderColor: theme.primary },
                    ]}
                    onPress={() => {
                      const { nextDesc, nextValor } = toggleCatalogServiceSelection({
                        item,
                        currentDesc: quickWorkInput,
                        currentValor: quickValueInput,
                      });
                      setQuickWorkInput(nextDesc);
                      setQuickValueInput(nextValor);
                    }}
                  >
                    <Text
                      style={[
                        styles.quickChipText,
                        selected && { color: '#fff', fontWeight: '800' },
                      ]}
                    >
                      {selected ? '✓ ' : '+ '}
                      {item.nome}
                      {hasPrice ? ` (R$ ${formatBRL(item.valorPadrao)})` : ''}
                    </Text>
                  </TouchableOpacity>
                );
              })}
            </View>
            <TextInput
              style={[styles.modalInput, { minHeight: 68, textAlignVertical: 'top' }]}
              value={quickWorkInput}
              onChangeText={setQuickWorkInput}
              multiline
              placeholder="Descreva o que foi feito neste caminhão..."
              placeholderTextColor={theme.textMuted}
            />

            <Text style={styles.inputLabel}>Valor do Serviço (R$)</Text>
            <TextInput
              style={styles.modalInput}
              value={quickValueInput}
              onChangeText={setQuickValueInput}
              placeholder="Ex: 450.00 (ou deixe em branco para definir depois)"
              keyboardType="numeric"
              placeholderTextColor={theme.textMuted}
            />

            <View style={{ flexDirection: 'row', gap: 10, marginTop: 8 }}>
              <TouchableOpacity
                style={styles.secondaryModalBtn}
                onPress={() => setValueModalService(null)}
              >
                <Text style={styles.secondaryModalBtnText}>Cancelar</Text>
              </TouchableOpacity>
              <TouchableOpacity
                style={[styles.primaryModalBtn, { flex: 1 }]}
                onPress={handleSaveQuickValue}
                disabled={savingQuickValue}
              >
                <Text style={styles.primaryModalBtnText}>
                  {savingQuickValue ? 'Salvando...' : 'Salvar Dados'}
                </Text>
              </TouchableOpacity>
            </View>
          </View>
        </View>
      </Modal>

      {/* Modal Seletor de Mês/Ano */}
      <Modal
        visible={showMonthPicker}
        transparent
        animationType="fade"
        onRequestClose={() => setShowMonthPicker(false)}
      >
        <View style={styles.modalOverlay}>
          <View style={styles.modalCard}>
            <Text style={styles.modalTitle}>Selecionar Período</Text>
            <View style={styles.yearSwitchRow}>
              <TouchableOpacity
                style={styles.yearBtn}
                onPress={() => setSelectedYear((y) => y - 1)}
              >
                <Text style={styles.yearBtnText}>◀ {selectedYear - 1}</Text>
              </TouchableOpacity>
              <Text style={styles.yearCurrentText}>{selectedYear}</Text>
              <TouchableOpacity
                style={styles.yearBtn}
                onPress={() => setSelectedYear((y) => y + 1)}
              >
                <Text style={styles.yearBtnText}>{selectedYear + 1} ▶</Text>
              </TouchableOpacity>
            </View>

            <ScrollView style={{ maxHeight: 300 }}>
              {months.map((m) => (
                <TouchableOpacity
                  key={m.value}
                  style={[
                    styles.monthOption,
                    selectedMonth === m.value && { backgroundColor: theme.primary },
                  ]}
                  onPress={() => {
                    setSelectedMonth(m.value);
                    setShowMonthPicker(false);
                  }}
                >
                  <Text
                    style={[
                      styles.monthOptionText,
                      selectedMonth === m.value && { color: '#fff', fontWeight: '700' },
                    ]}
                  >
                    {m.label}
                  </Text>
                </TouchableOpacity>
              ))}
            </ScrollView>

            <TouchableOpacity
              style={[styles.secondaryModalBtn, { marginTop: 12 }]}
              onPress={() => setShowMonthPicker(false)}
            >
              <Text style={styles.secondaryModalBtnText}>Fechar</Text>
            </TouchableOpacity>
          </View>
        </View>
      </Modal>
    </View>
  );
}

function getStyles(theme) {
  return StyleSheet.create({
    container: {
      flex: 1,
      backgroundColor: theme.bg,
      paddingHorizontal: 16,
      paddingTop: 14,
      maxWidth: 1060,
      width: '100%',
      alignSelf: 'center',
    },
    alertsStack: {
      gap: 8,
      marginBottom: 12,
    },
    alertBanner: {
      flexDirection: 'row',
      justifyContent: 'space-between',
      alignItems: 'center',
      flexWrap: 'wrap',
      gap: 10,
      padding: 13,
      borderRadius: 14,
      borderWidth: 1,
    },
    alertWarning: {
      backgroundColor: theme.warningSoft,
      borderColor: theme.warning,
    },
    alertInfo: {
      backgroundColor: theme.primarySoft,
      borderColor: theme.primary,
    },
    alertTitle: {
      fontSize: 13,
      fontWeight: '800',
    },
    alertSub: {
      fontSize: 12,
      color: theme.textSecondary,
      marginTop: 2,
    },
    alertActionBtn: {
      paddingHorizontal: 13,
      paddingVertical: 8,
      borderRadius: 9,
      borderWidth: 1,
    },
    quickActionCard: {
      backgroundColor: theme.card,
      borderRadius: 16,
      padding: 16,
      borderWidth: 1,
      borderColor: theme.border,
      marginBottom: 12,
      gap: 12,
    },
    quickActionTitle: {
      fontSize: 16,
      fontWeight: '800',
      color: theme.text,
      marginBottom: 2,
    },
    quickActionSub: {
      fontSize: 13,
      color: theme.textSecondary,
    },
    quickButtonsWrap: {
      flexDirection: 'row',
      flexWrap: 'wrap',
      gap: 8,
    },
    cameraBtn: {
      backgroundColor: theme.primary,
      paddingVertical: 11,
      paddingHorizontal: 16,
      borderRadius: 10,
    },
    cameraBtnText: {
      color: '#fff',
      fontWeight: '700',
      fontSize: 14,
    },
    uploadPhotoBtn: {
      backgroundColor: theme.primarySoft,
      borderWidth: 1,
      borderColor: theme.primary,
      paddingVertical: 11,
      paddingHorizontal: 16,
      borderRadius: 10,
    },
    uploadPhotoBtnText: {
      color: theme.primary,
      fontWeight: '700',
      fontSize: 14,
    },
    manualBtn: {
      backgroundColor: theme.cardAlt,
      borderWidth: 1,
      borderColor: theme.borderStrong,
      paddingVertical: 11,
      paddingHorizontal: 16,
      borderRadius: 10,
    },
    manualBtnText: {
      color: theme.text,
      fontWeight: '700',
      fontSize: 14,
    },
    toggleChartsBtn: {
      backgroundColor: theme.cardAlt,
      borderWidth: 1,
      borderColor: theme.border,
      paddingVertical: 11,
      paddingHorizontal: 14,
      borderRadius: 10,
      marginLeft: 'auto',
    },
    toggleChartsBtnText: {
      color: theme.textSecondary,
      fontWeight: '700',
      fontSize: 13,
    },
    scanningBanner: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 10,
      backgroundColor: theme.primarySoft,
      borderWidth: 1,
      borderColor: theme.primary,
      padding: 12,
      borderRadius: 12,
      marginBottom: 12,
    },
    scanningBannerText: {
      color: theme.text,
      fontSize: 13,
      fontWeight: '600',
      flex: 1,
    },
    filterBar: {
      backgroundColor: theme.card,
      borderRadius: 16,
      padding: 14,
      borderWidth: 1,
      borderColor: theme.border,
      marginBottom: 14,
      gap: 12,
    },
    kpiGroup: {
      flexDirection: 'row',
      flexWrap: 'wrap',
      gap: 16,
    },
    kpiItem: {
      minWidth: 110,
    },
    kpiLabel: {
      fontSize: 12,
      color: theme.textMuted,
      fontWeight: '600',
      textTransform: 'uppercase',
    },
    kpiValue: {
      fontSize: 20,
      fontWeight: '800',
      color: theme.text,
      marginTop: 2,
    },
    searchAndMonthRow: {
      flexDirection: 'row',
      flexWrap: 'wrap',
      gap: 10,
      alignItems: 'center',
    },
    searchInput: {
      flex: 1,
      minWidth: 200,
      backgroundColor: theme.inputBg,
      color: theme.text,
      borderWidth: 1,
      borderColor: theme.border,
      borderRadius: 10,
      paddingHorizontal: 12,
      paddingVertical: 9,
      fontSize: 14,
    },
    monthSelectorBtn: {
      backgroundColor: theme.cardAlt,
      borderWidth: 1,
      borderColor: theme.borderStrong,
      paddingHorizontal: 14,
      paddingVertical: 10,
      borderRadius: 10,
    },
    monthSelectorText: {
      color: theme.text,
      fontWeight: '700',
      fontSize: 13,
    },
    serviceCard: {
      backgroundColor: theme.card,
      borderRadius: 14,
      padding: 15,
      marginBottom: 10,
      borderWidth: 1,
      borderColor: theme.border,
    },
    serviceTopRow: {
      flexDirection: 'row',
      justifyContent: 'space-between',
      alignItems: 'center',
      flexWrap: 'wrap',
      gap: 8,
      marginBottom: 12,
    },
    ssPill: {
      backgroundColor: theme.primarySoft,
      paddingHorizontal: 10,
      paddingVertical: 4,
      borderRadius: 8,
    },
    ssPillText: {
      color: theme.primary,
      fontWeight: '800',
      fontSize: 14,
    },
    modelTag: {
      color: theme.textSecondary,
      fontSize: 13,
      fontWeight: '700',
    },
    photoTag: {
      color: theme.accent,
      fontSize: 12,
      fontWeight: '600',
    },
    recurringTag: {
      backgroundColor: theme.cardAlt,
      borderWidth: 1,
      borderColor: theme.borderStrong,
      paddingHorizontal: 8,
      paddingVertical: 3,
      borderRadius: 8,
    },
    recurringTagText: {
      color: theme.textSecondary,
      fontSize: 11,
      fontWeight: '700',
    },
    badge: {
      paddingHorizontal: 10,
      paddingVertical: 4,
      borderRadius: 8,
    },
    badgeText: {
      fontSize: 12,
      fontWeight: '700',
    },
    detailsGrid: {
      flexDirection: 'row',
      flexWrap: 'wrap',
      gap: 16,
      marginBottom: 10,
    },
    detailBox: {
      minWidth: 105,
    },
    detailLabel: {
      fontSize: 11,
      color: theme.textMuted,
      textTransform: 'uppercase',
      fontWeight: '600',
    },
    detailValue: {
      fontSize: 15,
      color: theme.text,
      fontWeight: '700',
      marginTop: 2,
    },
    clientLine: {
      fontSize: 12,
      color: theme.textSecondary,
      marginBottom: 10,
    },
    workDoneBox: {
      backgroundColor: theme.cardAlt,
      borderRadius: 10,
      padding: 10,
      borderWidth: 1,
      borderColor: theme.borderStrong,
      marginBottom: 10,
    },
    workDoneLabel: {
      fontSize: 11,
      fontWeight: '700',
      color: theme.primary,
      marginBottom: 2,
    },
    workDoneText: {
      fontSize: 13,
      color: theme.text,
      fontWeight: '600',
      lineHeight: 18,
    },
    addWorkDoneBtn: {
      borderWidth: 1,
      borderStyle: 'dashed',
      borderColor: theme.primary,
      backgroundColor: theme.primarySoft,
      borderRadius: 10,
      paddingVertical: 8,
      paddingHorizontal: 12,
      marginBottom: 10,
      alignSelf: 'flex-start',
    },
    addWorkDoneBtnText: {
      color: theme.primary,
      fontSize: 12,
      fontWeight: '700',
    },
    quickChip: {
      backgroundColor: theme.primarySoft,
      borderWidth: 1,
      borderColor: theme.primary,
      paddingHorizontal: 9,
      paddingVertical: 5,
      borderRadius: 8,
    },
    quickChipText: {
      color: theme.primary,
      fontSize: 11,
      fontWeight: '700',
    },
    attachModalBtn: {
      backgroundColor: theme.cardAlt,
      borderWidth: 1,
      borderColor: theme.primary,
      paddingVertical: 8,
      paddingHorizontal: 11,
      borderRadius: 8,
    },
    attachModalBtnText: {
      color: theme.primary,
      fontSize: 12,
      fontWeight: '700',
    },
    thumbStrip: {
      flexDirection: 'row',
      flexWrap: 'wrap',
      gap: 8,
      marginBottom: 10,
    },
    thumbItem: {
      width: 66,
      height: 66,
      borderRadius: 9,
      overflow: 'hidden',
      borderWidth: 1,
      borderColor: theme.borderStrong,
      position: 'relative',
    },
    thumbImg: {
      width: '100%',
      height: '100%',
    },
    thumbLabelBox: {
      position: 'absolute',
      bottom: 0,
      left: 0,
      right: 0,
      paddingVertical: 2,
    },
    thumbLabelText: {
      color: '#fff',
      fontSize: 9,
      fontWeight: '800',
      textAlign: 'center',
    },
    cardActions: {
      flexDirection: 'row',
      justifyContent: 'flex-end',
      flexWrap: 'wrap',
      gap: 8,
      paddingTop: 10,
      borderTopWidth: 1,
      borderTopColor: theme.border,
    },
    defineValueBtn: {
      backgroundColor: theme.warningSoft,
      borderWidth: 1,
      borderColor: theme.warning,
      paddingHorizontal: 12,
      paddingVertical: 7,
      borderRadius: 8,
      marginRight: 'auto',
    },
    defineValueBtnText: {
      color: theme.warning,
      fontWeight: '800',
      fontSize: 13,
    },
    photosBtn: {
      backgroundColor: theme.primarySoft,
      borderWidth: 1,
      borderColor: theme.primary,
      paddingHorizontal: 12,
      paddingVertical: 7,
      borderRadius: 8,
    },
    photosBtnText: {
      color: theme.primary,
      fontWeight: '700',
      fontSize: 13,
    },
    historyBtn: {
      backgroundColor: theme.cardAlt,
      borderWidth: 1,
      borderColor: theme.borderStrong,
      paddingHorizontal: 12,
      paddingVertical: 7,
      borderRadius: 8,
    },
    historyBtnText: {
      color: theme.text,
      fontWeight: '600',
      fontSize: 13,
    },
    editBtn: {
      backgroundColor: theme.cardAlt,
      borderWidth: 1,
      borderColor: theme.borderStrong,
      paddingHorizontal: 14,
      paddingVertical: 7,
      borderRadius: 8,
    },
    editBtnText: {
      color: theme.text,
      fontWeight: '600',
      fontSize: 13,
    },
    deleteBtn: {
      backgroundColor: theme.dangerSoft,
      paddingHorizontal: 14,
      paddingVertical: 7,
      borderRadius: 8,
    },
    deleteBtnText: {
      color: theme.danger,
      fontWeight: '700',
      fontSize: 13,
    },
    emptyBox: {
      backgroundColor: theme.card,
      borderRadius: 16,
      padding: 36,
      alignItems: 'center',
      borderWidth: 1,
      borderColor: theme.border,
    },
    emptyTitle: {
      fontSize: 16,
      fontWeight: '700',
      color: theme.text,
      marginBottom: 6,
    },
    emptySub: {
      fontSize: 13,
      color: theme.textSecondary,
      textAlign: 'center',
      maxWidth: 420,
      lineHeight: 19,
    },
    modalOverlay: {
      flex: 1,
      backgroundColor: theme.modalOverlay,
      justifyContent: 'center',
      alignItems: 'center',
      padding: 18,
    },
    modalCard: {
      width: '100%',
      maxWidth: 400,
      backgroundColor: theme.card,
      borderRadius: 18,
      padding: 20,
      borderWidth: 1,
      borderColor: theme.borderStrong,
    },
    modalTitle: {
      fontSize: 18,
      fontWeight: '800',
      color: theme.text,
      marginBottom: 6,
    },
    modalSub: {
      fontSize: 13,
      color: theme.textSecondary,
      marginBottom: 14,
      lineHeight: 18,
    },
    previewThumb: {
      width: '100%',
      height: 120,
      borderRadius: 10,
      marginBottom: 12,
      backgroundColor: theme.bgSecondary,
    },
    inputLabel: {
      fontSize: 12,
      fontWeight: '700',
      color: theme.textSecondary,
      marginBottom: 4,
    },
    modalInput: {
      backgroundColor: theme.inputBg,
      color: theme.text,
      borderWidth: 1,
      borderColor: theme.border,
      borderRadius: 10,
      paddingHorizontal: 12,
      paddingVertical: 10,
      fontSize: 15,
      marginBottom: 10,
    },
    primaryModalBtn: {
      backgroundColor: theme.primary,
      paddingVertical: 12,
      paddingHorizontal: 16,
      borderRadius: 10,
      alignItems: 'center',
    },
    primaryModalBtnText: {
      color: '#fff',
      fontWeight: '700',
      fontSize: 14,
    },
    secondaryModalBtn: {
      backgroundColor: theme.cardAlt,
      paddingVertical: 12,
      paddingHorizontal: 16,
      borderRadius: 10,
      alignItems: 'center',
    },
    secondaryModalBtnText: {
      color: theme.text,
      fontWeight: '600',
      fontSize: 14,
    },
    yearSwitchRow: {
      flexDirection: 'row',
      justifyContent: 'space-between',
      alignItems: 'center',
      marginBottom: 12,
    },
    yearBtn: {
      backgroundColor: theme.cardAlt,
      paddingHorizontal: 12,
      paddingVertical: 6,
      borderRadius: 8,
    },
    yearBtnText: {
      color: theme.textSecondary,
      fontWeight: '700',
      fontSize: 13,
    },
    yearCurrentText: {
      color: theme.text,
      fontWeight: '800',
      fontSize: 16,
    },
    monthOption: {
      paddingVertical: 11,
      paddingHorizontal: 14,
      borderRadius: 10,
      marginBottom: 4,
    },
    monthOptionText: {
      color: theme.text,
      fontSize: 15,
    },
  });
}
