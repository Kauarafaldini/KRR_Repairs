import React, { useState, useCallback, useMemo } from 'react';
import {
  View,
  Text,
  StyleSheet,
  FlatList,
  TouchableOpacity,
  TextInput,
  Platform,
  Alert,
  ActivityIndicator,
  useWindowDimensions,
} from 'react-native';
import { useFocusEffect } from '@react-navigation/native';
import { useTheme } from '../context/ThemeContext';
import { useAuth } from '../context/AuthContext';
import { api } from '../services/api';
import {
  WORKFLOW_STEPS,
  normalizeWorkflowKey,
  getWorkflowMeta,
  canUserSetWorkflow,
} from '../utils/workflow';
import TruckPhotoManagerModal from '../components/TruckPhotoManagerModal';
import InvoiceManagerModal from '../components/InvoiceManagerModal';

const ACTIVE_WORKFLOW_KEYS = [
  'em_servico',
  'finalizado_aguardando_liberacao',
  'liberado_faturamento',
  'com_contador',
];

function isActiveTruckInWork(s) {
  const wf = normalizeWorkflowKey(s);
  const hasInvoice =
    Boolean(s.nfEmitida) ||
    (Array.isArray(s.notasFiscais) && s.notasFiscais.length > 0) ||
    wf === 'nota_emitida' ||
    wf === 'concluido_enviado';
  const isPaid =
    s.pagamentoStatus === 'recebido' || Boolean(s.dataRecebimento);
  return !hasInvoice && !isPaid;
}

function getNextStageAction(currentWf, userRole) {
  if (
    currentWf === 'em_servico' &&
    canUserSetWorkflow(userRole, 'finalizado_aguardando_liberacao')
  ) {
    return {
      target: 'finalizado_aguardando_liberacao',
      label: '⏳ Marcar Finalizado',
    };
  }
  if (
    currentWf === 'finalizado_aguardando_liberacao' &&
    canUserSetWorkflow(userRole, 'liberado_faturamento')
  ) {
    return {
      target: 'liberado_faturamento',
      label: '✅ Liberar p/ Faturamento',
    };
  }
  if (
    currentWf === 'liberado_faturamento' &&
    canUserSetWorkflow(userRole, 'com_contador')
  ) {
    return {
      target: 'com_contador',
      label: '👨‍💼 Enviar p/ Contador',
    };
  }
  return null;
}

function formatBRL(val) {
  return Number(val || 0).toLocaleString('pt-BR', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  });
}

export default function ActiveTrucks({ navigation, onOpenTruckHistory }) {
  const { theme } = useTheme();
  const { user, canSeeCompanyFinance } = useAuth();
  const { width } = useWindowDimensions();
  const isDesktop = Platform.OS === 'web' && width >= 1040;
  const styles = getStyles(theme, isDesktop);

  const [services, setServices] = useState([]);
  const [loading, setLoading] = useState(true);
  const [searchQuery, setSearchQuery] = useState('');
  const [stageFilter, setStageFilter] = useState('all');
  const [advancingId, setAdvancingId] = useState(null);

  const [photoModalService, setPhotoModalService] = useState(null);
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
      const list = await api.listServices();
      setServices(Array.isArray(list) ? list : []);
    } catch (err) {
      notify('Erro', err.message || 'Erro ao carregar caminhões em trabalho.');
    } finally {
      setLoading(false);
    }
  }, []);

  useFocusEffect(
    useCallback(() => {
      loadServices();
    }, [loadServices])
  );

  const activeTrucks = useMemo(() => {
    return services.filter(isActiveTruckInWork);
  }, [services]);

  const filteredTrucks = useMemo(() => {
    return activeTrucks.filter((s) => {
      if (stageFilter !== 'all' && normalizeWorkflowKey(s) !== stageFilter) {
        return false;
      }
      if (!searchQuery.trim()) return true;
      const q = searchQuery.toLowerCase().trim();
      return (
        String(s.ss || s.ordem || '').toLowerCase().includes(q) ||
        String(s.chassi || '').toLowerCase().includes(q) ||
        String(s.placa || '').toLowerCase().includes(q) ||
        String(s.modelo || '').toLowerCase().includes(q) ||
        String(s.cliente || '').toLowerCase().includes(q) ||
        String(s.servicoRealizado || s.descricao || '').toLowerCase().includes(q)
      );
    });
  }, [activeTrucks, stageFilter, searchQuery]);

  const handleAdvanceStage = async (item, nextStage) => {
    const id = item.id || item._id || item.data;
    setAdvancingId(id);
    try {
      await api.updateWorkflowStatus(id, nextStage);
      loadServices();
    } catch (err) {
      notify('Erro', err.message || 'Não foi possível avançar a etapa.');
    } finally {
      setAdvancingId(null);
    }
  };

  const renderTruckCard = ({ item }) => {
    const id = item.id || item._id || item.data;
    const wfKey = normalizeWorkflowKey(item);
    const wfMeta = getWorkflowMeta(item);
    const isPendingVal = item.valorPendente || Number(item.valor || 0) <= 0;
    const truckPhotos = Array.isArray(item.fotosCaminhao) ? item.fotosCaminhao : [];
    const totalPhotoCount = truckPhotos.length + (item.fotoPreview ? 1 : 0);
    const nextAction = getNextStageAction(wfKey, user?.role);
    const workText = item.servicoRealizado || item.descricao || '';

    return (
      <View
        style={[
          styles.card,
          isDesktop && { flex: 1 },
          wfKey === 'liberado_faturamento' && { borderColor: theme.accent || theme.primary },
        ]}
      >
        {/* Cabeçalho do Cartão */}
        <View style={styles.cardTopRow}>
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
            <View style={styles.ssPill}>
              <Text style={styles.ssPillText}>SS #{item.ss || item.ordem}</Text>
            </View>
            {item.modelo ? <Text style={styles.modelTag}>{item.modelo}</Text> : null}
          </View>

          <View
            style={[
              styles.stageBadge,
              {
                backgroundColor:
                  wfKey === 'liberado_faturamento'
                    ? theme.primarySoft
                    : wfKey === 'finalizado_aguardando_liberacao'
                    ? theme.warningSoft
                    : theme.cardAlt,
              },
            ]}
          >
            <Text
              style={[
                styles.stageBadgeText,
                {
                  color:
                    wfKey === 'liberado_faturamento'
                      ? theme.primary
                      : wfKey === 'finalizado_aguardando_liberacao'
                      ? theme.warning
                      : theme.textSecondary,
                },
              ]}
            >
              {wfMeta.icon} {wfMeta.shortLabel}
            </Text>
          </View>
        </View>

        {/* Identificação do Caminhão */}
        <View style={styles.infoGrid}>
          <TouchableOpacity
            style={styles.infoBox}
            onPress={() => onOpenTruckHistory && onOpenTruckHistory(item.chassi)}
          >
            <Text style={styles.infoLabel}>Chassi (Ver Prontuário)</Text>
            <Text style={[styles.infoValue, { color: theme.primary }]}>
              {item.chassi} ↗
            </Text>
          </TouchableOpacity>

          <View style={styles.infoBox}>
            <Text style={styles.infoLabel}>Placa</Text>
            <Text style={styles.infoValue}>{item.placa || '—'}</Text>
          </View>

          <View style={styles.infoBox}>
            <Text style={styles.infoLabel}>Entrada</Text>
            <Text style={styles.infoValue}>
              {new Date(item.data).toLocaleDateString('pt-BR')}
            </Text>
          </View>

          {canSeeCompanyFinance ? (
            <View style={styles.infoBox}>
              <Text style={styles.infoLabel}>Valor</Text>
              <Text
                style={[
                  styles.infoValue,
                  { color: isPendingVal ? theme.warning : theme.success },
                ]}
              >
                {isPendingVal ? '⏳ A definir' : `R$ ${formatBRL(item.valor)}`}
              </Text>
            </View>
          ) : null}
        </View>

        {item.cliente ? (
          <Text style={styles.clientText} numberOfLines={1}>
            🏢 {item.cliente} {item.cnpjCliente ? `(${item.cnpjCliente})` : ''}
          </Text>
        ) : null}

        {/* Serviço em execução */}
        <View style={styles.workBox}>
          <Text style={styles.workLabel}>🔧 Serviço em Execução no Caminhão:</Text>
          <Text style={styles.workText}>
            {workText || 'Descrição ainda não preenchida — toque em Editar para informar.'}
          </Text>
        </View>

        {/* Ações Rápidas */}
        <View style={styles.actionsRow}>
          {nextAction ? (
            <TouchableOpacity
              style={styles.advanceBtn}
              onPress={() => handleAdvanceStage(item, nextAction.target)}
              disabled={advancingId === id}
            >
              <Text style={styles.advanceBtnText}>
                {advancingId === id ? 'Atualizando...' : nextAction.label}
              </Text>
            </TouchableOpacity>
          ) : null}

          <TouchableOpacity
            style={styles.actionBtn}
            onPress={() => setInvoiceModalService(item)}
          >
            <Text style={styles.actionBtnText}>📄 Fluxo / Lançar NF</Text>
          </TouchableOpacity>

          <TouchableOpacity
            style={styles.actionBtn}
            onPress={() => setPhotoModalService(item)}
          >
            <Text style={styles.actionBtnText}>📸 Fotos ({totalPhotoCount})</Text>
          </TouchableOpacity>

          <TouchableOpacity
            style={styles.actionBtn}
            onPress={() => navigation.navigate('EditService', { service: item })}
          >
            <Text style={styles.actionBtnText}>✏️ Editar</Text>
          </TouchableOpacity>
        </View>
      </View>
    );
  };

  const activeStepsMeta = WORKFLOW_STEPS.filter((st) =>
    ACTIVE_WORKFLOW_KEYS.includes(st.key)
  );

  const listHeader = (
    <View style={styles.headerWrapper}>
      <View style={styles.topBanner}>
        <View style={{ flex: 1, minWidth: 220 }}>
          <Text style={styles.pageTitle}>🛠️ Caminhões em Trabalho</Text>
          <Text style={styles.pageSub}>
            Exibe apenas os caminhões atualmente em andamento na oficina ou aguardando faturamento. Assim que a Nota Fiscal é lançada ou o serviço é pago, ele sai automaticamente desta fila.
          </Text>
        </View>

        <TouchableOpacity
          style={styles.newSsBtn}
          onPress={() => navigation.navigate('AddService')}
        >
          <Text style={styles.newSsBtnText}>+ Nova SS</Text>
        </TouchableOpacity>
      </View>

      {/* Busca + Chips de Etapas Ativas */}
      <View style={styles.filterCard}>
        <View style={styles.searchRow}>
          <TextInput
            style={styles.searchInput}
            value={searchQuery}
            onChangeText={setSearchQuery}
            placeholder="Buscar caminhão em trabalho por SS, Chassi, Placa, Modelo ou Cliente..."
            placeholderTextColor={theme.textMuted}
          />
          <View style={styles.countBadge}>
            <Text style={styles.countBadgeText}>
              {activeTrucks.length} {activeTrucks.length === 1 ? 'caminhão ativo' : 'caminhões ativos'}
            </Text>
          </View>
        </View>

        <View style={styles.chipsRow}>
          {[
            { key: 'all', label: `Todos em Trabalho (${activeTrucks.length})` },
            ...activeStepsMeta.map((st) => {
              const cnt = activeTrucks.filter(
                (s) => normalizeWorkflowKey(s) === st.key
              ).length;
              return {
                key: st.key,
                label: `${st.icon} ${st.shortLabel} (${cnt})`,
              };
            }),
          ].map((chip) => {
            const active = stageFilter === chip.key;
            return (
              <TouchableOpacity
                key={chip.key}
                style={[styles.chip, active && styles.chipActive]}
                onPress={() => setStageFilter(chip.key)}
              >
                <Text style={[styles.chipText, active && styles.chipTextActive]}>
                  {chip.label}
                </Text>
              </TouchableOpacity>
            );
          })}
        </View>
      </View>
    </View>
  );

  return (
    <View style={styles.container}>
      <FlatList
        key={isDesktop ? 'active-desktop-2cols' : 'active-mobile-1col'}
        numColumns={isDesktop ? 2 : 1}
        columnWrapperStyle={isDesktop ? { gap: 14 } : undefined}
        data={loading ? [] : filteredTrucks}
        renderItem={renderTruckCard}
        keyExtractor={(item, idx) => String(item.id || item._id || idx)}
        ListHeaderComponent={listHeader}
        ListEmptyComponent={
          loading ? (
            <View style={styles.emptyBox}>
              <ActivityIndicator color={theme.primary} size="large" />
            </View>
          ) : (
            <View style={styles.emptyBox}>
              <Text style={styles.emptyTitle}>Nenhum caminhão em trabalho no momento</Text>
              <Text style={styles.emptySub}>
                {services.length > 0 && activeTrucks.length === 0
                  ? 'Todos os serviços cadastrados já possuem Nota Fiscal lançada ou foram pagos! Consulte-os em "Ordens de Serviço (SS)" ou "Prontuário".'
                  : stageFilter !== 'all' || searchQuery.trim()
                  ? 'Nenhum caminhão em trabalho corresponde ao filtro atual.'
                  : 'Clique em "+ Nova SS" acima para iniciar um novo serviço.'}
              </Text>
            </View>
          )
        }
        contentContainerStyle={{ paddingBottom: 36 }}
      />

      <TruckPhotoManagerModal
        visible={Boolean(photoModalService)}
        service={photoModalService}
        onClose={() => setPhotoModalService(null)}
        onUpdated={() => loadServices()}
      />

      <InvoiceManagerModal
        visible={Boolean(invoiceModalService)}
        service={invoiceModalService}
        onClose={() => setInvoiceModalService(null)}
        onUpdated={() => loadServices()}
        theme={theme}
      />
    </View>
  );
}

function getStyles(theme, isDesktop) {
  return StyleSheet.create({
    container: {
      flex: 1,
      backgroundColor: theme.bg,
      paddingHorizontal: 16,
      paddingTop: 14,
      maxWidth: 1180,
      width: '100%',
      alignSelf: 'center',
    },
    headerWrapper: {
      gap: 12,
      marginBottom: 14,
    },
    topBanner: {
      backgroundColor: theme.card,
      borderRadius: 16,
      padding: 18,
      borderWidth: 1,
      borderColor: theme.border,
      flexDirection: 'row',
      justifyContent: 'space-between',
      alignItems: 'center',
      flexWrap: 'wrap',
      gap: 12,
    },
    pageTitle: {
      fontSize: isDesktop ? 21 : 18,
      fontWeight: '800',
      color: theme.text,
    },
    pageSub: {
      fontSize: 12,
      color: theme.textSecondary,
      marginTop: 4,
      lineHeight: 18,
    },
    newSsBtn: {
      backgroundColor: theme.primary,
      paddingHorizontal: 16,
      paddingVertical: 11,
      borderRadius: 10,
    },
    newSsBtnText: {
      color: '#fff',
      fontWeight: '800',
      fontSize: 13,
    },
    filterCard: {
      backgroundColor: theme.card,
      borderRadius: 14,
      padding: 14,
      borderWidth: 1,
      borderColor: theme.border,
      gap: 10,
    },
    searchRow: {
      flexDirection: 'row',
      alignItems: 'center',
      flexWrap: 'wrap',
      gap: 10,
    },
    searchInput: {
      flex: 1,
      minWidth: 220,
      backgroundColor: theme.inputBg,
      borderWidth: 1,
      borderColor: theme.border,
      borderRadius: 10,
      paddingHorizontal: 12,
      paddingVertical: 10,
      color: theme.text,
      fontSize: 14,
    },
    countBadge: {
      backgroundColor: theme.primarySoft,
      borderWidth: 1,
      borderColor: theme.primary,
      paddingHorizontal: 12,
      paddingVertical: 8,
      borderRadius: 10,
    },
    countBadgeText: {
      color: theme.primary,
      fontWeight: '800',
      fontSize: 12,
    },
    chipsRow: {
      flexDirection: 'row',
      flexWrap: 'wrap',
      gap: 7,
    },
    chip: {
      backgroundColor: theme.cardAlt,
      borderWidth: 1,
      borderColor: theme.borderStrong,
      paddingHorizontal: 11,
      paddingVertical: 6,
      borderRadius: 999,
    },
    chipActive: {
      backgroundColor: theme.primary,
      borderColor: theme.primary,
    },
    chipText: {
      color: theme.textSecondary,
      fontSize: 12,
      fontWeight: '700',
    },
    chipTextActive: {
      color: '#fff',
      fontWeight: '800',
    },
    card: {
      backgroundColor: theme.card,
      borderRadius: 16,
      padding: 16,
      marginBottom: 14,
      borderWidth: 1,
      borderColor: theme.border,
      gap: 10,
    },
    cardTopRow: {
      flexDirection: 'row',
      justifyContent: 'space-between',
      alignItems: 'center',
      flexWrap: 'wrap',
      gap: 8,
    },
    ssPill: {
      backgroundColor: theme.primary,
      paddingHorizontal: 10,
      paddingVertical: 4,
      borderRadius: 8,
    },
    ssPillText: {
      color: '#fff',
      fontWeight: '800',
      fontSize: 12,
    },
    modelTag: {
      fontSize: 12,
      fontWeight: '700',
      color: theme.text,
      backgroundColor: theme.cardAlt,
      paddingHorizontal: 8,
      paddingVertical: 3,
      borderRadius: 6,
    },
    stageBadge: {
      paddingHorizontal: 10,
      paddingVertical: 4,
      borderRadius: 999,
    },
    stageBadgeText: {
      fontSize: 11,
      fontWeight: '800',
    },
    infoGrid: {
      flexDirection: 'row',
      flexWrap: 'wrap',
      gap: 8,
    },
    infoBox: {
      flex: 1,
      minWidth: 110,
      backgroundColor: theme.cardAlt,
      padding: 9,
      borderRadius: 10,
    },
    infoLabel: {
      fontSize: 10,
      fontWeight: '700',
      color: theme.textMuted,
      textTransform: 'uppercase',
    },
    infoValue: {
      fontSize: 13,
      fontWeight: '800',
      color: theme.text,
      marginTop: 2,
    },
    clientText: {
      fontSize: 12,
      color: theme.textSecondary,
      fontWeight: '600',
    },
    workBox: {
      backgroundColor: theme.cardAlt,
      borderRadius: 10,
      padding: 10,
      borderWidth: 1,
      borderColor: theme.border,
      gap: 3,
    },
    workLabel: {
      fontSize: 11,
      fontWeight: '700',
      color: theme.textMuted,
    },
    workText: {
      fontSize: 13,
      color: theme.text,
      lineHeight: 18,
    },
    actionsRow: {
      flexDirection: 'row',
      flexWrap: 'wrap',
      gap: 8,
      marginTop: 2,
    },
    advanceBtn: {
      backgroundColor: theme.success,
      paddingHorizontal: 12,
      paddingVertical: 8,
      borderRadius: 9,
    },
    advanceBtnText: {
      color: '#fff',
      fontWeight: '800',
      fontSize: 12,
    },
    actionBtn: {
      backgroundColor: theme.cardAlt,
      borderWidth: 1,
      borderColor: theme.borderStrong,
      paddingHorizontal: 11,
      paddingVertical: 8,
      borderRadius: 9,
    },
    actionBtnText: {
      color: theme.text,
      fontWeight: '700',
      fontSize: 12,
    },
    emptyBox: {
      backgroundColor: theme.card,
      borderRadius: 16,
      padding: 32,
      alignItems: 'center',
      borderWidth: 1,
      borderColor: theme.border,
    },
    emptyTitle: {
      fontSize: 16,
      fontWeight: '800',
      color: theme.text,
      marginBottom: 6,
      textAlign: 'center',
    },
    emptySub: {
      fontSize: 13,
      color: theme.textSecondary,
      textAlign: 'center',
      lineHeight: 19,
    },
  });
}
