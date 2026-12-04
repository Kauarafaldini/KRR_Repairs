import React, { useState, useEffect, useCallback, useMemo } from 'react';
import {
  View,
  Text,
  StyleSheet,
  ScrollView,
  TextInput,
  TouchableOpacity,
  ActivityIndicator,
  Image,
} from 'react-native';
import { useTheme } from '../context/ThemeContext';
import { useAuth } from '../context/AuthContext';
import { api } from '../services/api';
import { getWorkflowMeta, normalizeWorkflowKey } from '../utils/workflow';
import TruckPhotoManagerModal from '../components/TruckPhotoManagerModal';

function formatBRL(val) {
  return Number(val || 0).toLocaleString('pt-BR', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  });
}

export default function TruckHistory({ initialQuery = '', onClearInitialQuery }) {
  const { theme } = useTheme();
  const { canManageServices, canSeeCompanyFinance } = useAuth();
  const styles = getStyles(theme);

  const [services, setServices] = useState([]);
  const [loading, setLoading] = useState(true);
  const [query, setQuery] = useState(initialQuery || '');
  const [expandedKey, setExpandedKey] = useState(null);
  const [photoModalService, setPhotoModalService] = useState(null);

  useEffect(() => {
    if (initialQuery) {
      setQuery(initialQuery);
      setExpandedKey(initialQuery.toUpperCase().trim());
    }
  }, [initialQuery]);

  const loadServices = useCallback(async () => {
    setLoading(true);
    try {
      const list = await api.listServices();
      setServices(list);
    } catch (_err) {
      // ignora erro silencioso
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadServices();
  }, [loadServices]);

  // Agrupa serviços por Chassi (ou Placa caso chassi seja idêntico) formando o Prontuário do Caminhão
  const trucks = useMemo(() => {
    const map = {};
    services.forEach((s) => {
      const chassiKey = String(s.chassi || '').toUpperCase().trim();
      const placaKey = String(s.placa || '').toUpperCase().trim();
      const key = chassiKey || placaKey || `SEM-ID-${s.id}`;

      if (!map[key]) {
        map[key] = {
          key,
          chassi: s.chassi || '—',
          placa: s.placa || '',
          modelo: s.modelo || '',
          vin: s.vin || '',
          cliente: s.cliente || '',
          cnpjCliente: s.cnpjCliente || '',
          visits: [],
          totalSpent: 0,
          pendingCount: 0,
          totalPhotos: 0,
          lastVisitDate: s.data,
        };
      }

      const entry = map[key];
      entry.visits.push(s);
      if (!entry.placa && s.placa) entry.placa = s.placa;
      if (!entry.modelo && s.modelo) entry.modelo = s.modelo;
      if (!entry.vin && s.vin) entry.vin = s.vin;
      if (!entry.cliente && s.cliente) entry.cliente = s.cliente;
      if (!entry.cnpjCliente && s.cnpjCliente) entry.cnpjCliente = s.cnpjCliente;

      const val = Number(s.valor) || 0;
      entry.totalSpent += val;
      if (s.valorPendente || val <= 0) entry.pendingCount += 1;

      const photoCount =
        (Array.isArray(s.fotosCaminhao) ? s.fotosCaminhao.length : 0) +
        (s.fotoPreview ? 1 : 0);
      entry.totalPhotos += photoCount;

      if (new Date(s.data) > new Date(entry.lastVisitDate)) {
        entry.lastVisitDate = s.data;
      }
    });

    // Ordena passagens de cada caminhão da mais recente para a mais antiga
    return Object.values(map)
      .map((t) => ({
        ...t,
        visits: t.visits.sort((a, b) => new Date(b.data) - new Date(a.data)),
      }))
      .sort((a, b) => new Date(b.lastVisitDate) - new Date(a.lastVisitDate));
  }, [services]);

  const filteredTrucks = useMemo(() => {
    if (!query.trim()) return trucks;
    const q = query.toLowerCase().trim();
    return trucks.filter(
      (t) =>
        String(t.chassi).toLowerCase().includes(q) ||
        String(t.placa).toLowerCase().includes(q) ||
        String(t.modelo).toLowerCase().includes(q) ||
        String(t.cliente).toLowerCase().includes(q) ||
        t.visits.some((v) => String(v.ss || v.ordem).toLowerCase().includes(q))
    );
  }, [trucks, query]);

  const recurringCount = trucks.filter((t) => t.visits.length > 1).length;
  const totalFleetRevenue = trucks.reduce((acc, t) => acc + t.totalSpent, 0);
  const avgPerTruck = trucks.length > 0 ? totalFleetRevenue / trucks.length : 0;

  return (
    <ScrollView style={styles.screen} contentContainerStyle={styles.content}>
      <View style={styles.headerRow}>
        <View style={{ flex: 1 }}>
          <Text style={styles.pageTitle}>🚛 Prontuário do Caminhão (Histórico por Chassi / Placa)</Text>
          <Text style={styles.pageSubtitle}>
            Consulte todas as passagens, ordens de serviço (SS), valores cobrados e fotos Antes/Depois de cada veículo.
          </Text>
        </View>
        <TouchableOpacity style={styles.refreshBtn} onPress={loadServices}>
          <Text style={styles.refreshBtnText}>↻ Atualizar</Text>
        </TouchableOpacity>
      </View>

      {/* Indicadores da Frota Atendida */}
      <View style={styles.kpiRow}>
        <View style={styles.kpiCard}>
          <Text style={styles.kpiLabel}>Caminhões Atendidos</Text>
          <Text style={[styles.kpiValue, { color: theme.primary }]}>{trucks.length}</Text>
          <Text style={styles.kpiSub}>chassis únicos registrados</Text>
        </View>
        <View style={styles.kpiCard}>
          <Text style={styles.kpiLabel}>Veículos Recorrentes</Text>
          <Text style={[styles.kpiValue, { color: theme.accent }]}>{recurringCount}</Text>
          <Text style={styles.kpiSub}>com 2 ou mais passagens</Text>
        </View>
        {canSeeCompanyFinance ? (
          <View style={styles.kpiCard}>
            <Text style={styles.kpiLabel}>Receita Média / Caminhão</Text>
            <Text style={[styles.kpiValue, { color: theme.success }]}>
              R$ {formatBRL(avgPerTruck)}
            </Text>
            <Text style={styles.kpiSub}>acumulado histórico por veículo</Text>
          </View>
        ) : null}
      </View>

      {/* Barra de Pesquisa por Chassi ou Placa */}
      <View style={styles.searchCard}>
        <TextInput
          style={styles.searchInput}
          value={query}
          onChangeText={(txt) => {
            setQuery(txt);
            if (!txt && onClearInitialQuery) onClearInitialQuery();
          }}
          placeholder="🔍 Digite o Chassi (ex: 00887527), Placa (ex: RDZ5C77), Modelo ou Cliente..."
          placeholderTextColor={theme.textMuted}
        />
        {query ? (
          <TouchableOpacity
            style={styles.clearBtn}
            onPress={() => {
              setQuery('');
              if (onClearInitialQuery) onClearInitialQuery();
            }}
          >
            <Text style={styles.clearBtnText}>Limpar Filtro</Text>
          </TouchableOpacity>
        ) : null}
      </View>

      {loading ? (
        <ActivityIndicator color={theme.primary} size="large" style={{ marginVertical: 30 }} />
      ) : filteredTrucks.length === 0 ? (
        <View style={styles.emptyBox}>
          <Text style={styles.emptyTitle}>Nenhum caminhão encontrado</Text>
          <Text style={styles.emptySub}>
            Verifique o Chassi ou Placa digitado na busca acima.
          </Text>
        </View>
      ) : (
        filteredTrucks.map((truck) => {
          const isOpen =
            expandedKey === truck.key ||
            filteredTrucks.length === 1;

          return (
            <View key={truck.key} style={styles.truckCard}>
              <TouchableOpacity
                style={styles.truckHeader}
                onPress={() => setExpandedKey(isOpen ? null : truck.key)}
              >
                <View style={{ flex: 1, gap: 4 }}>
                  <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
                    <View style={styles.chassiBadge}>
                      <Text style={styles.chassiBadgeText}>CHASSI {truck.chassi}</Text>
                    </View>
                    {truck.placa ? (
                      <View style={styles.placaBadge}>
                        <Text style={styles.placaBadgeText}>PLACA {truck.placa}</Text>
                      </View>
                    ) : null}
                    {truck.modelo ? (
                      <Text style={styles.modelText}>{truck.modelo}</Text>
                    ) : null}
                    <View
                      style={[
                        styles.visitPill,
                        truck.visits.length > 1 && { backgroundColor: theme.primarySoft },
                      ]}
                    >
                      <Text
                        style={[
                          styles.visitPillText,
                          truck.visits.length > 1 && { color: theme.primary },
                        ]}
                      >
                        {truck.visits.length}{' '}
                        {truck.visits.length === 1 ? 'passagem' : 'passagens'}
                      </Text>
                    </View>
                  </View>

                  <Text style={styles.clientText}>
                    {truck.cliente
                      ? `🏢 ${truck.cliente}${truck.cnpjCliente ? ` (${truck.cnpjCliente})` : ''}`
                      : 'Cliente não informado'}
                    {' • '}Última entrada:{' '}
                    {new Date(truck.lastVisitDate).toLocaleDateString('pt-BR')}
                  </Text>
                </View>

                <View style={styles.truckRight}>
                  {canSeeCompanyFinance ? (
                    <>
                      <Text style={styles.totalLabel}>Total Acumulado</Text>
                      <Text style={styles.totalValue}>R$ {formatBRL(truck.totalSpent)}</Text>
                    </>
                  ) : null}
                  <Text style={styles.expandHint}>
                    {isOpen ? '▲ Ocultar Prontuário' : '▼ Ver Histórico Completo'}
                  </Text>
                </View>
              </TouchableOpacity>

              {isOpen ? (
                <View style={styles.timelineContainer}>
                  <Text style={styles.timelineHeading}>
                    📋 Linha do Tempo de Ordens de Serviço ({truck.visits.length})
                  </Text>
                  {truck.visits.map((v, idx) => {
                    const photosList = Array.isArray(v.fotosCaminhao) ? v.fotosCaminhao : [];
                    const isPending = v.valorPendente || Number(v.valor || 0) <= 0;
                    const wfKey = normalizeWorkflowKey(v);
                    const wfMeta = getWorkflowMeta(v);
                    const isConcluded = wfKey === 'concluido_enviado' || wfKey === 'nota_emitida';

                    return (
                      <View key={String(v.id || v._id || idx)} style={styles.visitItem}>
                        <View style={styles.visitHeader}>
                          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
                            <Text style={styles.visitSs}>SS #{v.ss || v.ordem}</Text>
                            <Text style={styles.visitDate}>
                              📅 {new Date(v.data).toLocaleDateString('pt-BR')}
                            </Text>
                            <View
                              style={[
                                styles.statusTag,
                                {
                                  backgroundColor: isConcluded ? theme.successSoft : theme.card,
                                },
                              ]}
                            >
                              <Text
                                style={{
                                  fontSize: 11,
                                  fontWeight: '700',
                                  color: isConcluded ? theme.success : theme.textSecondary,
                                }}
                              >
                                {wfMeta.icon} {wfMeta.shortLabel}
                              </Text>
                            </View>
                            {v.nfEmitida ? (
                              <View style={[styles.statusTag, { backgroundColor: theme.primarySoft }]}>
                                <Text style={{ fontSize: 11, fontWeight: '700', color: theme.primary }}>
                                  🧾 NF {v.numeroNf ? `#${v.numeroNf}` : 'Emitida'}
                                </Text>
                              </View>
                            ) : null}
                          </View>

                          {canSeeCompanyFinance ? (
                            <Text
                              style={[
                                styles.visitAmount,
                                { color: isPending ? theme.warning : theme.success },
                              ]}
                            >
                              {isPending ? '⏳ Valor a definir' : `R$ ${formatBRL(v.valor)}`}
                            </Text>
                          ) : null}
                        </View>

                        {v.descricao ? (
                          <Text style={styles.visitDesc}>🔧 {v.descricao}</Text>
                        ) : null}

                        {/* Fotos sob demanda (arquivos pesados separados da listagem) */}
                        <View style={styles.visitPhotosRow}>
                          {photosList
                            .filter((p) => Boolean(p.url))
                            .map((p, pIdx) => (
                              <TouchableOpacity
                                key={p.id || pIdx}
                                style={styles.miniPhotoWrap}
                                onPress={() => setPhotoModalService(v)}
                              >
                                <Image source={{ uri: p.url }} style={styles.miniPhoto} />
                                <Text style={styles.miniPhotoTag}>
                                  {p.tipo === 'antes'
                                    ? 'ANTES'
                                    : p.tipo === 'depois'
                                    ? 'DEPOIS'
                                    : 'FOTO'}
                                </Text>
                              </TouchableOpacity>
                            ))}

                          <TouchableOpacity
                            style={styles.managePhotosBtn}
                            onPress={() => setPhotoModalService(v)}
                          >
                            <Text style={styles.managePhotosBtnText}>
                              📸{' '}
                              {photosList.length > 0
                                ? `Abrir Galeria Antes/Depois (${photosList.length})`
                                : canManageServices
                                ? '+ Anexar Fotos (Antes/Depois)'
                                : 'Sem fotos registradas'}
                            </Text>
                          </TouchableOpacity>
                        </View>
                      </View>
                    );
                  })}
                </View>
              ) : null}
            </View>
          );
        })
      )}

      <TruckPhotoManagerModal
        visible={Boolean(photoModalService)}
        service={photoModalService}
        onClose={() => setPhotoModalService(null)}
        onUpdated={() => loadServices()}
        readOnly={!canManageServices}
      />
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
      paddingBottom: 40,
    },
    headerRow: {
      flexDirection: 'row',
      justifyContent: 'space-between',
      alignItems: 'flex-start',
      flexWrap: 'wrap',
      gap: 12,
      marginBottom: 14,
    },
    pageTitle: {
      fontSize: 20,
      fontWeight: '800',
      color: theme.text,
    },
    pageSubtitle: {
      fontSize: 13,
      color: theme.textSecondary,
      marginTop: 2,
    },
    refreshBtn: {
      backgroundColor: theme.card,
      borderWidth: 1,
      borderColor: theme.borderStrong,
      paddingHorizontal: 14,
      paddingVertical: 9,
      borderRadius: 10,
    },
    refreshBtnText: {
      color: theme.text,
      fontWeight: '700',
      fontSize: 13,
    },
    kpiRow: {
      flexDirection: 'row',
      flexWrap: 'wrap',
      gap: 12,
      marginBottom: 14,
    },
    kpiCard: {
      flex: 1,
      minWidth: 190,
      backgroundColor: theme.card,
      borderRadius: 14,
      padding: 14,
      borderWidth: 1,
      borderColor: theme.border,
    },
    kpiLabel: {
      fontSize: 11,
      fontWeight: '700',
      color: theme.textMuted,
      textTransform: 'uppercase',
    },
    kpiValue: {
      fontSize: 21,
      fontWeight: '800',
      marginVertical: 4,
    },
    kpiSub: {
      fontSize: 12,
      color: theme.textSecondary,
    },
    searchCard: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 10,
      backgroundColor: theme.card,
      borderRadius: 14,
      padding: 12,
      borderWidth: 1,
      borderColor: theme.border,
      marginBottom: 14,
    },
    searchInput: {
      flex: 1,
      backgroundColor: theme.inputBg,
      color: theme.text,
      borderWidth: 1,
      borderColor: theme.border,
      borderRadius: 10,
      paddingHorizontal: 14,
      paddingVertical: 11,
      fontSize: 14,
    },
    clearBtn: {
      backgroundColor: theme.cardAlt,
      paddingHorizontal: 12,
      paddingVertical: 10,
      borderRadius: 10,
    },
    clearBtnText: {
      color: theme.textSecondary,
      fontWeight: '700',
      fontSize: 13,
    },
    truckCard: {
      backgroundColor: theme.card,
      borderRadius: 16,
      borderWidth: 1,
      borderColor: theme.border,
      marginBottom: 12,
      overflow: 'hidden',
    },
    truckHeader: {
      padding: 16,
      flexDirection: 'row',
      justifyContent: 'space-between',
      alignItems: 'center',
      flexWrap: 'wrap',
      gap: 12,
    },
    chassiBadge: {
      backgroundColor: theme.primary,
      paddingHorizontal: 10,
      paddingVertical: 4,
      borderRadius: 8,
    },
    chassiBadgeText: {
      color: '#fff',
      fontWeight: '800',
      fontSize: 13,
    },
    placaBadge: {
      backgroundColor: theme.cardAlt,
      borderWidth: 1,
      borderColor: theme.borderStrong,
      paddingHorizontal: 10,
      paddingVertical: 4,
      borderRadius: 8,
    },
    placaBadgeText: {
      color: theme.text,
      fontWeight: '800',
      fontSize: 13,
    },
    modelText: {
      color: theme.text,
      fontWeight: '700',
      fontSize: 14,
    },
    visitPill: {
      backgroundColor: theme.cardAlt,
      paddingHorizontal: 9,
      paddingVertical: 3,
      borderRadius: 12,
    },
    visitPillText: {
      color: theme.textSecondary,
      fontSize: 12,
      fontWeight: '700',
    },
    clientText: {
      color: theme.textSecondary,
      fontSize: 12,
      marginTop: 2,
    },
    truckRight: {
      alignItems: 'flex-end',
    },
    totalLabel: {
      fontSize: 11,
      color: theme.textMuted,
      textTransform: 'uppercase',
      fontWeight: '600',
    },
    totalValue: {
      fontSize: 18,
      fontWeight: '800',
      color: theme.success,
    },
    expandHint: {
      fontSize: 12,
      color: theme.primary,
      fontWeight: '700',
      marginTop: 4,
    },
    timelineContainer: {
      backgroundColor: theme.cardAlt,
      borderTopWidth: 1,
      borderTopColor: theme.border,
      padding: 16,
      gap: 10,
    },
    timelineHeading: {
      fontSize: 13,
      fontWeight: '800',
      color: theme.textSecondary,
      textTransform: 'uppercase',
      marginBottom: 4,
    },
    visitItem: {
      backgroundColor: theme.card,
      borderRadius: 12,
      padding: 13,
      borderWidth: 1,
      borderColor: theme.border,
      gap: 6,
    },
    visitHeader: {
      flexDirection: 'row',
      justifyContent: 'space-between',
      alignItems: 'center',
      flexWrap: 'wrap',
      gap: 8,
    },
    visitSs: {
      color: theme.primary,
      fontWeight: '800',
      fontSize: 14,
    },
    visitDate: {
      color: theme.textSecondary,
      fontSize: 12,
      fontWeight: '600',
    },
    statusTag: {
      paddingHorizontal: 8,
      paddingVertical: 3,
      borderRadius: 6,
    },
    visitAmount: {
      fontSize: 15,
      fontWeight: '800',
    },
    visitDesc: {
      fontSize: 13,
      color: theme.textSecondary,
    },
    visitPhotosRow: {
      flexDirection: 'row',
      alignItems: 'center',
      flexWrap: 'wrap',
      gap: 8,
      marginTop: 4,
    },
    miniPhotoWrap: {
      position: 'relative',
      width: 56,
      height: 56,
      borderRadius: 8,
      overflow: 'hidden',
      borderWidth: 1,
      borderColor: theme.borderStrong,
    },
    miniPhoto: {
      width: '100%',
      height: '100%',
    },
    miniPhotoTag: {
      position: 'absolute',
      bottom: 0,
      left: 0,
      right: 0,
      backgroundColor: 'rgba(0,0,0,0.72)',
      color: '#fff',
      fontSize: 9,
      fontWeight: '800',
      textAlign: 'center',
      paddingVertical: 1,
    },
    managePhotosBtn: {
      backgroundColor: theme.primarySoft,
      borderWidth: 1,
      borderColor: theme.primary,
      paddingHorizontal: 12,
      paddingVertical: 7,
      borderRadius: 8,
    },
    managePhotosBtnText: {
      color: theme.primary,
      fontSize: 12,
      fontWeight: '700',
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
      marginBottom: 4,
    },
    emptySub: {
      fontSize: 13,
      color: theme.textSecondary,
    },
  });
}
