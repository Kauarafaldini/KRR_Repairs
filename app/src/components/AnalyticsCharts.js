import React from 'react';
import { View, Text, StyleSheet } from 'react-native';
import { useTheme } from '../context/ThemeContext';

const SHORT_MONTHS = [
  'Jan',
  'Fev',
  'Mar',
  'Abr',
  'Mai',
  'Jun',
  'Jul',
  'Ago',
  'Set',
  'Out',
  'Nov',
  'Dez',
];

function formatBRL(val) {
  return Number(val || 0).toLocaleString('pt-BR', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  });
}

export default function AnalyticsCharts({
  services = [],
  selectedMonth = new Date().getMonth(),
  selectedYear = new Date().getFullYear(),
}) {
  const { theme } = useTheme();
  const styles = getStyles(theme);

  // Serviços com valor > 0 no período selecionado (ou ano caso selectedMonth === -1)
  const periodServices = services.filter((s) => {
    const d = new Date(s.data);
    if (d.getFullYear() !== selectedYear) return false;
    if (selectedMonth !== -1 && d.getMonth() !== selectedMonth) return false;
    return true;
  });

  const valuedPeriod = periodServices.filter((s) => !s.valorPendente && Number(s.valor || 0) > 0);
  const periodSum = valuedPeriod.reduce((acc, s) => acc + (Number(s.valor) || 0), 0);
  const avgTicket = valuedPeriod.length > 0 ? periodSum / valuedPeriod.length : 0;

  const emittedPeriod = valuedPeriod.filter((s) => s.nfEmitida).length;
  const nfRate =
    valuedPeriod.length > 0 ? Math.round((emittedPeriod / valuedPeriod.length) * 100) : 0;

  // Faturamento acumulado no ano inteiro
  const yearServices = services.filter((s) => new Date(s.data).getFullYear() === selectedYear);
  const yearTotal = yearServices.reduce((acc, s) => acc + (Number(s.valor) || 0), 0);

  // Total de fotos anexadas no período
  const totalPhotos = periodServices.reduce(
    (acc, s) =>
      acc +
      (Array.isArray(s.fotosCaminhao) ? s.fotosCaminhao.length : 0) +
      (s.fotoPreview ? 1 : 0),
    0
  );

  // Dados dos últimos 6 meses até o mês selecionado (ou até o mês atual)
  const anchorMonth = selectedMonth === -1 ? new Date().getMonth() : selectedMonth;
  const monthlySeries = [];
  for (let offset = 5; offset >= 0; offset--) {
    let m = anchorMonth - offset;
    let y = selectedYear;
    if (m < 0) {
      m += 12;
      y -= 1;
    }
    const mList = services.filter((s) => {
      const d = new Date(s.data);
      return d.getMonth() === m && d.getFullYear() === y;
    });
    const mValue = mList.reduce((acc, s) => acc + (Number(s.valor) || 0), 0);
    monthlySeries.push({
      key: `${y}-${m}`,
      label: `${SHORT_MONTHS[m]}/${String(y).slice(-2)}`,
      month: m,
      year: y,
      value: mValue,
      count: mList.length,
      isCurrent: m === selectedMonth && y === selectedYear,
    });
  }

  const maxMonthlyVal = Math.max(...monthlySeries.map((i) => i.value), 1);

  // Ranking por modelo de caminhão (no ano ou período)
  const modelSource = periodServices.length > 0 ? periodServices : yearServices;
  const modelMap = {};
  modelSource.forEach((s) => {
    const key = (s.modelo || 'Modelo não inf.').trim().toUpperCase();
    if (!modelMap[key]) {
      modelMap[key] = { name: key, count: 0, total: 0 };
    }
    modelMap[key].count += 1;
    modelMap[key].total += Number(s.valor) || 0;
  });

  const topModels = Object.values(modelMap)
    .sort((a, b) => b.count - a.count || b.total - a.total)
    .slice(0, 4);
  const maxModelCount = Math.max(...topModels.map((m) => m.count), 1);

  return (
    <View style={styles.wrapper}>
      {/* Linha de Indicadores Rápidos */}
      <View style={styles.metricsRow}>
        <View style={styles.metricPill}>
          <Text style={styles.metricLabel}>Ticket Médio / Serviço</Text>
          <Text style={[styles.metricValue, { color: theme.primary }]}>
            R$ {formatBRL(avgTicket)}
          </Text>
          <Text style={styles.metricSub}>
            Base: {valuedPeriod.length} serviço(s) c/ valor
          </Text>
        </View>

        <View style={styles.metricPill}>
          <Text style={styles.metricLabel}>Acumulado em {selectedYear}</Text>
          <Text style={[styles.metricValue, { color: theme.success }]}>
            R$ {formatBRL(yearTotal)}
          </Text>
          <Text style={styles.metricSub}>{yearServices.length} SS registradas no ano</Text>
        </View>

        <View style={styles.metricPill}>
          <Text style={styles.metricLabel}>Cobertura DANFE / NF</Text>
          <Text style={[styles.metricValue, { color: theme.accent }]}>{nfRate}%</Text>
          <Text style={styles.metricSub}>
            {emittedPeriod} de {valuedPeriod.length} faturados
          </Text>
        </View>

        <View style={styles.metricPill}>
          <Text style={styles.metricLabel}>Registros Fotográficos</Text>
          <Text style={[styles.metricValue, { color: theme.text }]}>{totalPhotos}</Text>
          <Text style={styles.metricSub}>fotos SS & Antes/Depois</Text>
        </View>
      </View>

      <View style={styles.chartsGrid}>
        {/* Gráfico 1: Evolução Mensal de Faturamento e Volume */}
        <View style={styles.chartCard}>
          <Text style={styles.chartTitle}>📈 Evolução de Faturamento (Últimos 6 Meses)</Text>
          <Text style={styles.chartSub}>Comparativo mensal de receita e quantidade de SS</Text>

          <View style={styles.barsContainer}>
            {monthlySeries.map((col) => {
              const heightPct = Math.max(Math.round((col.value / maxMonthlyVal) * 100), 6);
              return (
                <View key={col.key} style={styles.barColumn}>
                  <Text style={styles.barValueTop} numberOfLines={1}>
                    {col.value > 0
                      ? col.value >= 1000
                        ? `${(col.value / 1000).toFixed(1)}k`
                        : `R$${Math.round(col.value)}`
                      : 'R$0'}
                  </Text>
                  <View style={styles.barTrack}>
                    <View
                      style={[
                        styles.barFill,
                        {
                          height: `${heightPct}%`,
                          backgroundColor: col.isCurrent ? theme.primary : theme.accent,
                          opacity: col.value > 0 ? 1 : 0.25,
                        },
                      ]}
                    />
                  </View>
                  <Text
                    style={[
                      styles.barLabel,
                      col.isCurrent && { color: theme.primary, fontWeight: '800' },
                    ]}
                  >
                    {col.label}
                  </Text>
                  <Text style={styles.barCount}>{col.count} SS</Text>
                </View>
              );
            })}
          </View>
        </View>

        {/* Gráfico 2: Modelos Mais Atendidos */}
        <View style={styles.chartCard}>
          <Text style={styles.chartTitle}>🚛 Modelos Mais Atendidos</Text>
          <Text style={styles.chartSub}>Volume de caminhões e receita por modelo</Text>

          {topModels.length === 0 ? (
            <View style={{ paddingVertical: 26, alignItems: 'center' }}>
              <Text style={{ color: theme.textMuted, fontSize: 13 }}>
                Cadastre serviços para visualizar a distribuição por modelo.
              </Text>
            </View>
          ) : (
            <View style={{ gap: 12, marginTop: 10 }}>
              {topModels.map((m) => {
                const widthPct = Math.max(Math.round((m.count / maxModelCount) * 100), 8);
                return (
                  <View key={m.name} style={{ gap: 4 }}>
                    <View style={{ flexDirection: 'row', justifyContent: 'space-between' }}>
                      <Text style={styles.modelRowName}>{m.name}</Text>
                      <Text style={styles.modelRowMeta}>
                        {m.count} {m.count === 1 ? 'caminhão' : 'caminhões'} • R${' '}
                        {formatBRL(m.total)}
                      </Text>
                    </View>
                    <View style={styles.hBarTrack}>
                      <View
                        style={[
                          styles.hBarFill,
                          { width: `${widthPct}%`, backgroundColor: theme.primary },
                        ]}
                      />
                    </View>
                  </View>
                );
              })}
            </View>
          )}
        </View>
      </View>
    </View>
  );
}

function getStyles(theme) {
  return StyleSheet.create({
    wrapper: {
      marginBottom: 14,
      gap: 12,
    },
    metricsRow: {
      flexDirection: 'row',
      flexWrap: 'wrap',
      gap: 10,
    },
    metricPill: {
      flex: 1,
      minWidth: 165,
      backgroundColor: theme.card,
      borderRadius: 14,
      padding: 13,
      borderWidth: 1,
      borderColor: theme.border,
    },
    metricLabel: {
      fontSize: 11,
      fontWeight: '700',
      color: theme.textMuted,
      textTransform: 'uppercase',
    },
    metricValue: {
      fontSize: 19,
      fontWeight: '800',
      marginVertical: 4,
    },
    metricSub: {
      fontSize: 11,
      color: theme.textSecondary,
    },
    chartsGrid: {
      flexDirection: 'row',
      flexWrap: 'wrap',
      gap: 12,
    },
    chartCard: {
      flex: 1,
      minWidth: 290,
      backgroundColor: theme.card,
      borderRadius: 14,
      padding: 15,
      borderWidth: 1,
      borderColor: theme.border,
    },
    chartTitle: {
      fontSize: 14,
      fontWeight: '800',
      color: theme.text,
    },
    chartSub: {
      fontSize: 12,
      color: theme.textSecondary,
      marginTop: 2,
      marginBottom: 12,
    },
    barsContainer: {
      flexDirection: 'row',
      alignItems: 'flex-end',
      justifyContent: 'space-between',
      height: 150,
      paddingTop: 14,
      gap: 6,
    },
    barColumn: {
      flex: 1,
      alignItems: 'center',
      height: '100%',
      justifyContent: 'flex-end',
    },
    barValueTop: {
      fontSize: 10,
      fontWeight: '700',
      color: theme.textSecondary,
      marginBottom: 4,
    },
    barTrack: {
      width: '72%',
      maxWidth: 34,
      height: 88,
      backgroundColor: theme.cardAlt,
      borderRadius: 7,
      justifyContent: 'flex-end',
      overflow: 'hidden',
    },
    barFill: {
      width: '100%',
      borderRadius: 7,
    },
    barLabel: {
      fontSize: 11,
      color: theme.textSecondary,
      marginTop: 5,
      fontWeight: '600',
    },
    barCount: {
      fontSize: 10,
      color: theme.textMuted,
    },
    modelRowName: {
      fontSize: 13,
      fontWeight: '700',
      color: theme.text,
    },
    modelRowMeta: {
      fontSize: 12,
      color: theme.textSecondary,
      fontWeight: '600',
    },
    hBarTrack: {
      width: '100%',
      height: 9,
      backgroundColor: theme.cardAlt,
      borderRadius: 6,
      overflow: 'hidden',
    },
    hBarFill: {
      height: '100%',
      borderRadius: 6,
    },
  });
}
