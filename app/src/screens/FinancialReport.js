import React, { useState, useEffect, useCallback } from 'react';
import {
  View,
  Text,
  StyleSheet,
  ScrollView,
  TouchableOpacity,
  TextInput,
  Modal,
  Platform,
  Alert,
  ActivityIndicator,
} from 'react-native';
import RNFS from 'react-native-fs';
import Share from 'react-native-share';
import { useTheme } from '../context/ThemeContext';
import { api } from '../services/api';
import AnalyticsCharts from '../components/AnalyticsCharts';
import TruckPhotoManagerModal from '../components/TruckPhotoManagerModal';
import InvoiceManagerModal from '../components/InvoiceManagerModal';

const months = [
  { label: 'Ano Inteiro', value: -1 },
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

export default function FinancialReport() {
  const { theme } = useTheme();
  const styles = getStyles(theme);

  const [services, setServices] = useState([]);
  const [certInfo, setCertInfo] = useState(null);
  const [loading, setLoading] = useState(true);

  const [selectedMonth, setSelectedMonth] = useState(new Date().getMonth());
  const [selectedYear, setSelectedYear] = useState(new Date().getFullYear());
  const [fiscalFilter, setFiscalFilter] = useState('all'); // all | pending_nf | emitted_nf | pending_value
  const [showMonthModal, setShowMonthModal] = useState(false);

  // NF Modal
  const [nfModalService, setNfModalService] = useState(null);
  const [numeroNfInput, setNumeroNfInput] = useState('');
  const [invoiceModalService, setInvoiceModalService] = useState(null);

  // DANFE text preview modal
  const [danfeTextModal, setDanfeTextModal] = useState('');
  const [showCertPassword, setShowCertPassword] = useState(false);
  const [photoModalService, setPhotoModalService] = useState(null);

  const notify = (title, msg) => {
    if (Platform.OS === 'web' && typeof window !== 'undefined') {
      window.alert(`${title}: ${msg}`);
    } else {
      Alert.alert(title, msg);
    }
  };

  const loadData = useCallback(async () => {
    setLoading(true);
    try {
      const [svcList, certRes] = await Promise.all([
        api.listServices(),
        api.getCertificateInfo().catch(() => ({ hasCertificate: false, certificate: null })),
      ]);
      setServices(svcList);
      setCertInfo(certRes?.certificate || null);
    } catch (err) {
      notify('Erro', err.message || 'Falha ao carregar dados financeiros.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadData();
  }, [loadData]);

  const periodServices = services.filter((s) => {
    const d = new Date(s.data);
    if (d.getFullYear() !== selectedYear) return false;
    if (selectedMonth !== -1 && d.getMonth() !== selectedMonth) return false;
    return true;
  });

  const filteredServices = periodServices.filter((s) => {
    const noVal = s.valorPendente || Number(s.valor || 0) <= 0;
    if (fiscalFilter === 'pending_nf') return !s.nfEmitida && !noVal;
    if (fiscalFilter === 'emitted_nf') return Boolean(s.nfEmitida);
    if (fiscalFilter === 'pending_value') return noVal;
    return true;
  });

  const totalRevenue = periodServices.reduce((acc, s) => acc + (Number(s.valor) || 0), 0);
  const readyForDanfe = periodServices.filter(
    (s) => !s.nfEmitida && !s.valorPendente && Number(s.valor || 0) > 0
  );
  const readyForDanfeSum = readyForDanfe.reduce((acc, s) => acc + (Number(s.valor) || 0), 0);
  const emittedList = periodServices.filter((s) => s.nfEmitida);
  const emittedSum = emittedList.reduce((acc, s) => acc + (Number(s.valor) || 0), 0);
  const pendingValCount = periodServices.filter(
    (s) => s.valorPendente || Number(s.valor || 0) <= 0
  ).length;

  const periodLabel =
    selectedMonth === -1
      ? `Ano ${selectedYear}`
      : `${months.find((m) => m.value === selectedMonth)?.label || ''}/${selectedYear}`;

  const saveFileOrShare = async (fileName, content, mimeType) => {
    if (Platform.OS === 'web' && typeof document !== 'undefined') {
      const blob = new Blob([content], { type: mimeType });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = fileName;
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      URL.revokeObjectURL(url);
      return;
    }

    const filePath = `${RNFS.DocumentDirectoryPath}/${fileName}`;
    await RNFS.writeFile(filePath, content, 'utf8');
    await Share.open({
      url: `file://${filePath}`,
      type: mimeType.split(';')[0],
      title: fileName,
    });
  };

  const handleExportCSV = async () => {
    const header =
      '\uFEFFData;Numero_SS;Chassi;Placa;Modelo;Cliente;CNPJ_Cliente;Descricao;Valor_RS;Status_Operacional;DANFE_NF_Emitida;Numero_NF\n';
    const rows = filteredServices
      .map((s) => {
        const dt = new Date(s.data).toLocaleDateString('pt-BR');
        const val = Number(s.valor || 0).toFixed(2).replace('.', ',');
        const clean = (v) => String(v || '').replace(/;/g, ',').replace(/\r?\n/g, ' ').trim();
        return [
          dt,
          clean(s.ss || s.ordem),
          clean(s.chassi),
          clean(s.placa),
          clean(s.modelo),
          clean(s.cliente),
          clean(s.cnpjCliente),
          clean(s.descricao),
          val,
          clean(s.status),
          s.nfEmitida ? 'SIM' : 'NAO',
          clean(s.numeroNf),
        ].join(';');
      })
      .join('\n');

    try {
      await saveFileOrShare(
        `relatorio_contabil_krr_${periodLabel.replace('/', '_')}.csv`,
        header + rows,
        'text/csv;charset=utf-8'
      );
    } catch (err) {
      notify('Erro', 'Não foi possível exportar a planilha CSV.');
    }
  };

  const handleBuildDanfeDescription = () => {
    const targetList = readyForDanfe.length > 0 ? readyForDanfe : filteredServices;
    const sum = targetList.reduce((acc, s) => acc + (Number(s.valor) || 0), 0);

    let txt = `PRESTAÇÃO DE SERVIÇOS DE REPARAÇÃO E MONTAGEM DE CABINES / CARROCERIA PESADA - PERÍODO ${periodLabel.toUpperCase()}.\n\n`;
    txt += `RELAÇÃO DE SOLICITAÇÕES DE SERVIÇO (SS) E SERVIÇOS EXECUTADOS NOS CAMINHÕES:\n`;
    targetList.forEach((s) => {
      const workDone = s.servicoRealizado || s.descricao || '';
      txt += `- SS ${s.ss || s.ordem} | Chassi: ${s.chassi}${s.placa ? ` | Placa: ${s.placa}` : ''}${
        s.modelo ? ` (${s.modelo})` : ''
      }${workDone ? ` | Serviço: ${workDone}` : ''} | R$ ${formatBRL(s.valor)}\n`;
    });
    txt += `\nQUANTIDADE DE SERVIÇOS: ${targetList.length}\n`;
    txt += `VALOR TOTAL DOS SERVIÇOS: R$ ${formatBRL(sum)}`;

    setDanfeTextModal(txt);
  };

  const handleCopyText = async (textToCopy) => {
    if (Platform.OS === 'web' && navigator?.clipboard) {
      await navigator.clipboard.writeText(textToCopy);
      notify('Copiado', 'Texto copiado para a área de transferência!');
    } else {
      notify('Informação', textToCopy);
    }
  };

  const handleDownloadCertificate = async () => {
    try {
      const data = await api.downloadCertificateData();
      if (Platform.OS === 'web' && typeof document !== 'undefined') {
        const byteCharacters = atob(data.fileBase64);
        const byteNumbers = new Array(byteCharacters.length);
        for (let i = 0; i < byteCharacters.length; i++) {
          byteNumbers[i] = byteCharacters.charCodeAt(i);
        }
        const byteArray = new Uint8Array(byteNumbers);
        const blob = new Blob([byteArray], { type: data.mimeType || 'application/x-pkcs12' });
        const url = URL.createObjectURL(blob);
        const a = document.createElement('a');
        a.href = url;
        a.download = data.fileName || 'certificado_krr.pfx';
        document.body.appendChild(a);
        a.click();
        document.body.removeChild(a);
        URL.revokeObjectURL(url);
      } else {
        const path = `${RNFS.DocumentDirectoryPath}/${data.fileName || 'certificado.pfx'}`;
        await RNFS.writeFile(path, data.fileBase64, 'base64');
        await Share.open({ url: `file://${path}`, title: data.fileName });
      }
    } catch (err) {
      notify('Erro', err.message || 'Não foi possível baixar o certificado digital.');
    }
  };

  const handleSaveNfStatus = async (emitida) => {
    if (!nfModalService) return;
    try {
      await api.updateServiceNf(nfModalService.id || nfModalService._id || nfModalService.data, {
        nfEmitida: emitida,
        numeroNf: emitida ? numeroNfInput.trim() : '',
      });
      setNfModalService(null);
      setNumeroNfInput('');
      loadData();
    } catch (err) {
      notify('Erro', err.message || 'Erro ao salvar status da NF.');
    }
  };

  return (
    <ScrollView style={styles.screen} contentContainerStyle={styles.content}>
      {/* Cabeçalho Contábil & Filtro de Período */}
      <View style={styles.headerRow}>
        <View style={{ flex: 1 }}>
          <Text style={styles.pageTitle}>📊 Relatório Financeiro & Emissão DANFE</Text>
          <Text style={styles.pageSubtitle}>
            Consolidação mensal de Solicitações de Serviço (SS) para faturamento e emissão de Nota Fiscal de Serviço.
          </Text>
        </View>
        <View style={{ flexDirection: 'row', gap: 8 }}>
          <TouchableOpacity
            style={styles.periodBtn}
            onPress={() => setShowMonthModal(true)}
          >
            <Text style={styles.periodBtnText}>📅 {periodLabel}</Text>
          </TouchableOpacity>
          <TouchableOpacity style={styles.refreshBtn} onPress={loadData}>
            <Text style={styles.refreshBtnText}>↻ Atualizar</Text>
          </TouchableOpacity>
        </View>
      </View>

      {/* Alertas de Pendências Fiscais e de Valores */}
      {pendingValCount > 0 || readyForDanfe.length > 0 ? (
        <View style={{ gap: 8, marginBottom: 14 }}>
          {pendingValCount > 0 ? (
            <View
              style={{
                backgroundColor: theme.warningSoft,
                borderColor: theme.warning,
                borderWidth: 1,
                borderRadius: 12,
                padding: 12,
                flexDirection: 'row',
                justifyContent: 'space-between',
                alignItems: 'center',
                flexWrap: 'wrap',
                gap: 8,
              }}
            >
              <Text style={{ color: theme.warning, fontWeight: '800', fontSize: 13 }}>
                ⚠️ Existem {pendingValCount} serviço(s) no período aguardando definição de valor antes do faturamento.
              </Text>
              <TouchableOpacity onPress={() => setFiscalFilter('pending_value')}>
                <Text style={{ color: theme.warning, fontWeight: '800', fontSize: 12, textDecorationLine: 'underline' }}>
                  Ver pendentes de valor
                </Text>
              </TouchableOpacity>
            </View>
          ) : null}

          {readyForDanfe.length > 0 ? (
            <View
              style={{
                backgroundColor: theme.primarySoft,
                borderColor: theme.primary,
                borderWidth: 1,
                borderRadius: 12,
                padding: 12,
                flexDirection: 'row',
                justifyContent: 'space-between',
                alignItems: 'center',
                flexWrap: 'wrap',
                gap: 8,
              }}
            >
              <Text style={{ color: theme.primary, fontWeight: '800', fontSize: 13 }}>
                🧾 {readyForDanfe.length} serviço(s) somando R$ {formatBRL(readyForDanfeSum)} estão prontos aguardando emissão de DANFE.
              </Text>
              <TouchableOpacity onPress={() => setFiscalFilter('pending_nf')}>
                <Text style={{ color: theme.primary, fontWeight: '800', fontSize: 12, textDecorationLine: 'underline' }}>
                  Filtrar aguardando DANFE
                </Text>
              </TouchableOpacity>
            </View>
          ) : null}
        </View>
      ) : null}

      {/* Gráficos de Indicadores Rápidos */}
      <AnalyticsCharts
        services={services}
        selectedMonth={selectedMonth}
        selectedYear={selectedYear}
      />

      {/* Cards Resumo Financeiro */}
      <View style={styles.kpiGrid}>
        <View style={styles.kpiCard}>
          <Text style={styles.kpiLabel}>Faturamento Total</Text>
          <Text style={[styles.kpiValue, { color: theme.text }]}>
            R$ {formatBRL(totalRevenue)}
          </Text>
          <Text style={styles.kpiFoot}>{periodServices.length} serviços no período</Text>
        </View>

        <View style={[styles.kpiCard, { borderColor: theme.primary }]}>
          <Text style={styles.kpiLabel}>Pronto p/ Emitir DANFE</Text>
          <Text style={[styles.kpiValue, { color: theme.primary }]}>
            R$ {formatBRL(readyForDanfeSum)}
          </Text>
          <Text style={styles.kpiFoot}>{readyForDanfe.length} serviços aguardando NF</Text>
        </View>

        <View style={styles.kpiCard}>
          <Text style={styles.kpiLabel}>NF / DANFE Emitida</Text>
          <Text style={[styles.kpiValue, { color: theme.success }]}>
            R$ {formatBRL(emittedSum)}
          </Text>
          <Text style={styles.kpiFoot}>{emittedList.length} serviços faturados</Text>
        </View>

        <View style={styles.kpiCard}>
          <Text style={styles.kpiLabel}>Valor Pendente</Text>
          <Text style={[styles.kpiValue, { color: theme.warning }]}>{pendingValCount}</Text>
          <Text style={styles.kpiFoot}>aguardando definição de valor</Text>
        </View>
      </View>

      {/* Certificado Digital disponível para o Contador */}
      <View style={styles.certBanner}>
        <View style={{ flex: 1 }}>
          <Text style={styles.certBannerTitle}>
            🔐 Certificado Digital da Empresa{' '}
            {certInfo ? '— Disponível' : '— Ainda não enviado pelo Admin'}
          </Text>
          {certInfo ? (
            <View style={{ gap: 2, marginTop: 4 }}>
              <Text style={styles.certBannerDetail}>
                Empresa: <Text style={{ fontWeight: '700' }}>{certInfo.razaoSocial}</Text>
                {certInfo.cnpjEmpresa ? ` • CNPJ: ${certInfo.cnpjEmpresa}` : ''}
                {certInfo.inscricaoMunicipal ? ` • IM: ${certInfo.inscricaoMunicipal}` : ''}
              </Text>
              <Text style={styles.certBannerDetail}>
                Arquivo: {certInfo.fileName}
                {certInfo.validUntil ? ` • Validade: ${certInfo.validUntil}` : ''}
              </Text>
              {certInfo.certPassword ? (
                <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10, marginTop: 4 }}>
                  <Text style={styles.certBannerDetail}>
                    Senha do Certificado:{' '}
                    <Text style={{ fontWeight: '800', color: theme.text }}>
                      {showCertPassword ? certInfo.certPassword : '••••••••'}
                    </Text>
                  </Text>
                  <TouchableOpacity onPress={() => setShowCertPassword((p) => !p)}>
                    <Text style={{ color: theme.primary, fontSize: 12, fontWeight: '700' }}>
                      {showCertPassword ? 'Ocultar' : 'Mostrar'}
                    </Text>
                  </TouchableOpacity>
                  <TouchableOpacity onPress={() => handleCopyText(certInfo.certPassword)}>
                    <Text style={{ color: theme.primary, fontSize: 12, fontWeight: '700' }}>
                      Copiar Senha
                    </Text>
                  </TouchableOpacity>
                </View>
              ) : null}
            </View>
          ) : (
            <Text style={styles.certBannerDetail}>
              O administrador pode enviar o certificado (.pfx/.p12) na aba Administração para disponibilizá-lo aqui.
            </Text>
          )}
        </View>

        {certInfo ? (
          <TouchableOpacity style={styles.certDownloadBtn} onPress={handleDownloadCertificate}>
            <Text style={styles.certDownloadBtnText}>⬇️ Baixar Certificado (.pfx)</Text>
          </TouchableOpacity>
        ) : null}
      </View>

      {/* Ações para Emissão da DANFE de Serviço */}
      <View style={styles.exportRow}>
        <TouchableOpacity style={styles.danfeBtn} onPress={handleBuildDanfeDescription}>
          <Text style={styles.danfeBtnText}>📋 Gerar Discriminação p/ DANFE</Text>
        </TouchableOpacity>

        <TouchableOpacity style={styles.csvBtn} onPress={handleExportCSV}>
          <Text style={styles.csvBtnText}>📥 Baixar Planilha CSV (Excel)</Text>
        </TouchableOpacity>
      </View>

      {/* Filtros de Status Fiscal */}
      <View style={styles.filterPillsRow}>
        {[
          { key: 'all', label: `Todos (${periodServices.length})` },
          { key: 'pending_nf', label: `Aguardando DANFE (${readyForDanfe.length})` },
          { key: 'emitted_nf', label: `NF Emitida (${emittedList.length})` },
          { key: 'pending_value', label: `Sem Valor (${pendingValCount})` },
        ].map((f) => (
          <TouchableOpacity
            key={f.key}
            style={[
              styles.filterPill,
              fiscalFilter === f.key && {
                backgroundColor: theme.primary,
                borderColor: theme.primary,
              },
            ]}
            onPress={() => setFiscalFilter(f.key)}
          >
            <Text
              style={[
                styles.filterPillText,
                fiscalFilter === f.key && { color: '#fff', fontWeight: '700' },
              ]}
            >
              {f.label}
            </Text>
          </TouchableOpacity>
        ))}
      </View>

      {/* Tabela / Lista Contábil de Serviços */}
      {loading ? (
        <ActivityIndicator color={theme.primary} size="large" style={{ marginVertical: 30 }} />
      ) : filteredServices.length === 0 ? (
        <View style={styles.emptyCard}>
          <Text style={styles.emptyText}>Nenhum registro para o filtro selecionado.</Text>
        </View>
      ) : (
        <View style={styles.tableCard}>
          {filteredServices.map((item, idx) => {
            const noVal = item.valorPendente || Number(item.valor || 0) <= 0;
            return (
              <View
                key={String(item.id || item._id || idx)}
                style={[
                  styles.tableRow,
                  idx === filteredServices.length - 1 && { borderBottomWidth: 0 },
                ]}
              >
                <View style={{ flex: 1, gap: 3 }}>
                  <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
                    <Text style={styles.rowSs}>SS #{item.ss || item.ordem}</Text>
                    <Text style={styles.rowMeta}>
                      Chassi: <Text style={{ fontWeight: '700', color: theme.text }}>{item.chassi}</Text>
                    </Text>
                    {item.placa ? <Text style={styles.rowMeta}>• Placa: {item.placa}</Text> : null}
                    {item.modelo ? <Text style={styles.rowMeta}>• {item.modelo}</Text> : null}
                  </View>

                  <Text style={styles.rowSub}>
                    Data: {new Date(item.data).toLocaleDateString('pt-BR')}
                    {item.cliente ? ` • Cliente: ${item.cliente}` : ''}
                    {item.cnpjCliente ? ` (${item.cnpjCliente})` : ''}
                  </Text>
                  {item.descricao ? (
                    <Text style={styles.rowSub}>Serviço: {item.descricao}</Text>
                  ) : null}
                  {(Array.isArray(item.fotosCaminhao) && item.fotosCaminhao.length > 0) ||
                  item.fotoPreview ? (
                    <TouchableOpacity
                      style={{ marginTop: 4, alignSelf: 'flex-start' }}
                      onPress={() => setPhotoModalService(item)}
                    >
                      <Text style={{ color: theme.primary, fontSize: 12, fontWeight: '700' }}>
                        📸 Ver Registro Fotográfico (
                        {(Array.isArray(item.fotosCaminhao) ? item.fotosCaminhao.length : 0) +
                          (item.fotoPreview ? 1 : 0)}{' '}
                        fotos)
                      </Text>
                    </TouchableOpacity>
                  ) : null}
                </View>

                <View style={styles.rowRight}>
                  <Text
                    style={[
                      styles.rowValue,
                      { color: noVal ? theme.warning : theme.text },
                    ]}
                  >
                    {noVal ? 'Valor pendente' : `R$ ${formatBRL(item.valor)}`}
                  </Text>

                  <TouchableOpacity
                    style={[
                      styles.nfActionBtn,
                      item.notasFiscais && item.notasFiscais.length > 0
                        ? { backgroundColor: theme.primarySoft, borderColor: theme.primary }
                        : item.nfEmitida
                        ? { backgroundColor: theme.successSoft, borderColor: theme.success }
                        : { backgroundColor: theme.primarySoft, borderColor: theme.primary },
                    ]}
                    onPress={() => setInvoiceModalService(item)}
                  >
                    <Text
                      style={{
                        fontSize: 12,
                        fontWeight: '700',
                        color: item.notasFiscais && item.notasFiscais.length > 0
                          ? theme.primary
                          : item.nfEmitida
                          ? theme.success
                          : theme.primary,
                      }}
                    >
                      {item.notasFiscais && item.notasFiscais.length > 0
                        ? `📄 ${item.notasFiscais.length} NF(s) Anexa(s)`
                        : item.nfEmitida
                        ? `✅ NF ${item.numeroNf ? `#${item.numeroNf}` : 'Emitida'}`
                        : '🧾 Anexar / Marcar NF'}
                    </Text>
                  </TouchableOpacity>
                </View>
              </View>
            );
          })}
        </View>
      )}

      {/* Modal: Marcar DANFE / NF Emitida */}
      <Modal
        visible={Boolean(nfModalService)}
        transparent
        animationType="fade"
        onRequestClose={() => setNfModalService(null)}
      >
        <View style={styles.modalOverlay}>
          <View style={styles.modalCard}>
            <Text style={styles.modalTitle}>🧾 Controle de Emissão DANFE / NFS-e</Text>
            <Text style={styles.modalSub}>
              SS #{nfModalService?.ss || nfModalService?.ordem} • Chassi {nfModalService?.chassi} •
              R$ {formatBRL(nfModalService?.valor)}
            </Text>

            <Text style={styles.inputLabel}>Número da Nota Fiscal / DANFE (Opcional)</Text>
            <TextInput
              style={styles.modalInput}
              value={numeroNfInput}
              onChangeText={setNumeroNfInput}
              placeholder="Ex: 000245"
              placeholderTextColor={theme.textMuted}
            />

            <View style={{ flexDirection: 'row', gap: 8, flexWrap: 'wrap', marginTop: 6 }}>
              <TouchableOpacity
                style={styles.cancelBtn}
                onPress={() => setNfModalService(null)}
              >
                <Text style={styles.cancelBtnText}>Cancelar</Text>
              </TouchableOpacity>

              {nfModalService?.nfEmitida ? (
                <TouchableOpacity
                  style={styles.unmarkBtn}
                  onPress={() => handleSaveNfStatus(false)}
                >
                  <Text style={styles.unmarkBtnText}>Desmarcar NF</Text>
                </TouchableOpacity>
              ) : null}

              <TouchableOpacity
                style={[styles.confirmBtn, { flex: 1 }]}
                onPress={() => handleSaveNfStatus(true)}
              >
                <Text style={styles.confirmBtnText}>Confirmar NF Emitida</Text>
              </TouchableOpacity>
            </View>
          </View>
        </View>
      </Modal>

      {/* Modal: Texto pronto para Discriminação da DANFE */}
      <Modal
        visible={Boolean(danfeTextModal)}
        transparent
        animationType="fade"
        onRequestClose={() => setDanfeTextModal('')}
      >
        <View style={styles.modalOverlay}>
          <View style={[styles.modalCard, { maxWidth: 580 }]}>
            <Text style={styles.modalTitle}>📋 Discriminação dos Serviços p/ DANFE</Text>
            <Text style={styles.modalSub}>
              Copie o texto abaixo e cole no campo de discriminação da Nota Fiscal de Serviço (NFS-e):
            </Text>

            <TextInput
              style={[styles.modalInput, { minHeight: 190, textAlignVertical: 'top' }]}
              value={danfeTextModal}
              onChangeText={setDanfeTextModal}
              multiline
            />

            <View style={{ flexDirection: 'row', gap: 10 }}>
              <TouchableOpacity
                style={styles.cancelBtn}
                onPress={() => setDanfeTextModal('')}
              >
                <Text style={styles.cancelBtnText}>Fechar</Text>
              </TouchableOpacity>
              <TouchableOpacity
                style={[styles.confirmBtn, { flex: 1 }]}
                onPress={() => handleCopyText(danfeTextModal)}
              >
                <Text style={styles.confirmBtnText}>📋 Copiar Texto da Nota</Text>
              </TouchableOpacity>
            </View>
          </View>
        </View>
      </Modal>

      {/* Modal Seletor de Período */}
      <Modal
        visible={showMonthModal}
        transparent
        animationType="fade"
        onRequestClose={() => setShowMonthModal(false)}
      >
        <View style={styles.modalOverlay}>
          <View style={styles.modalCard}>
            <Text style={styles.modalTitle}>Período Contábil</Text>
            <View style={styles.yearRow}>
              <TouchableOpacity
                style={styles.cancelBtn}
                onPress={() => setSelectedYear((y) => y - 1)}
              >
                <Text style={styles.cancelBtnText}>◀ {selectedYear - 1}</Text>
              </TouchableOpacity>
              <Text style={{ color: theme.text, fontWeight: '800', fontSize: 16 }}>
                {selectedYear}
              </Text>
              <TouchableOpacity
                style={styles.cancelBtn}
                onPress={() => setSelectedYear((y) => y + 1)}
              >
                <Text style={styles.cancelBtnText}>{selectedYear + 1} ▶</Text>
              </TouchableOpacity>
            </View>
            <ScrollView style={{ maxHeight: 280 }}>
              {months.map((m) => (
                <TouchableOpacity
                  key={m.value}
                  style={[
                    styles.monthItem,
                    selectedMonth === m.value && { backgroundColor: theme.primary },
                  ]}
                  onPress={() => {
                    setSelectedMonth(m.value);
                    setShowMonthModal(false);
                  }}
                >
                  <Text
                    style={{
                      color: selectedMonth === m.value ? '#fff' : theme.text,
                      fontWeight: selectedMonth === m.value ? '700' : '500',
                    }}
                  >
                    {m.label}
                  </Text>
                </TouchableOpacity>
              ))}
            </ScrollView>
            <TouchableOpacity
              style={[styles.cancelBtn, { marginTop: 10, alignItems: 'center' }]}
              onPress={() => setShowMonthModal(false)}
            >
              <Text style={styles.cancelBtnText}>Fechar</Text>
            </TouchableOpacity>
          </View>
        </View>
      </Modal>
      <TruckPhotoManagerModal
        visible={Boolean(photoModalService)}
        service={photoModalService}
        onClose={() => setPhotoModalService(null)}
        onUpdated={() => loadData()}
        readOnly
      />
      <InvoiceManagerModal
        visible={Boolean(invoiceModalService)}
        service={invoiceModalService}
        onClose={() => setInvoiceModalService(null)}
        onUpdated={() => loadData()}
        theme={theme}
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
      marginBottom: 16,
    },
    pageTitle: {
      fontSize: 20,
      fontWeight: '800',
      color: theme.text,
    },
    pageSubtitle: {
      fontSize: 13,
      color: theme.textSecondary,
      marginTop: 3,
    },
    periodBtn: {
      backgroundColor: theme.card,
      borderWidth: 1,
      borderColor: theme.borderStrong,
      paddingHorizontal: 14,
      paddingVertical: 10,
      borderRadius: 10,
    },
    periodBtnText: {
      color: theme.text,
      fontWeight: '700',
      fontSize: 13,
    },
    refreshBtn: {
      backgroundColor: theme.cardAlt,
      borderWidth: 1,
      borderColor: theme.border,
      paddingHorizontal: 12,
      paddingVertical: 10,
      borderRadius: 10,
    },
    refreshBtnText: {
      color: theme.textSecondary,
      fontWeight: '700',
      fontSize: 13,
    },
    kpiGrid: {
      flexDirection: 'row',
      flexWrap: 'wrap',
      gap: 12,
      marginBottom: 16,
    },
    kpiCard: {
      flex: 1,
      minWidth: 200,
      backgroundColor: theme.card,
      borderRadius: 14,
      padding: 16,
      borderWidth: 1,
      borderColor: theme.border,
    },
    kpiLabel: {
      fontSize: 12,
      fontWeight: '700',
      color: theme.textMuted,
      textTransform: 'uppercase',
    },
    kpiValue: {
      fontSize: 22,
      fontWeight: '800',
      marginVertical: 6,
    },
    kpiFoot: {
      fontSize: 12,
      color: theme.textSecondary,
    },
    certBanner: {
      backgroundColor: theme.card,
      borderRadius: 14,
      padding: 16,
      borderWidth: 1,
      borderColor: theme.borderStrong,
      flexDirection: 'row',
      justifyContent: 'space-between',
      alignItems: 'center',
      flexWrap: 'wrap',
      gap: 12,
      marginBottom: 16,
    },
    certBannerTitle: {
      fontSize: 15,
      fontWeight: '800',
      color: theme.text,
    },
    certBannerDetail: {
      fontSize: 13,
      color: theme.textSecondary,
    },
    certDownloadBtn: {
      backgroundColor: theme.primary,
      paddingHorizontal: 16,
      paddingVertical: 11,
      borderRadius: 10,
    },
    certDownloadBtnText: {
      color: '#fff',
      fontWeight: '700',
      fontSize: 13,
    },
    exportRow: {
      flexDirection: 'row',
      flexWrap: 'wrap',
      gap: 10,
      marginBottom: 16,
    },
    danfeBtn: {
      backgroundColor: theme.primary,
      paddingVertical: 12,
      paddingHorizontal: 16,
      borderRadius: 10,
    },
    danfeBtnText: {
      color: '#fff',
      fontWeight: '700',
      fontSize: 14,
    },
    csvBtn: {
      backgroundColor: theme.success,
      paddingVertical: 12,
      paddingHorizontal: 16,
      borderRadius: 10,
    },
    csvBtnText: {
      color: '#fff',
      fontWeight: '700',
      fontSize: 14,
    },
    filterPillsRow: {
      flexDirection: 'row',
      flexWrap: 'wrap',
      gap: 8,
      marginBottom: 14,
    },
    filterPill: {
      backgroundColor: theme.card,
      borderWidth: 1,
      borderColor: theme.border,
      paddingHorizontal: 12,
      paddingVertical: 7,
      borderRadius: 20,
    },
    filterPillText: {
      color: theme.textSecondary,
      fontSize: 13,
      fontWeight: '600',
    },
    tableCard: {
      backgroundColor: theme.card,
      borderRadius: 16,
      borderWidth: 1,
      borderColor: theme.border,
      overflow: 'hidden',
    },
    tableRow: {
      flexDirection: 'row',
      justifyContent: 'space-between',
      alignItems: 'center',
      flexWrap: 'wrap',
      gap: 12,
      padding: 15,
      borderBottomWidth: 1,
      borderBottomColor: theme.border,
    },
    rowSs: {
      color: theme.primary,
      fontWeight: '800',
      fontSize: 15,
    },
    rowMeta: {
      color: theme.textSecondary,
      fontSize: 14,
    },
    rowSub: {
      color: theme.textMuted,
      fontSize: 12,
    },
    rowRight: {
      alignItems: 'flex-end',
      gap: 6,
    },
    rowValue: {
      fontSize: 16,
      fontWeight: '800',
    },
    nfActionBtn: {
      borderWidth: 1,
      paddingHorizontal: 12,
      paddingVertical: 6,
      borderRadius: 8,
    },
    emptyCard: {
      backgroundColor: theme.card,
      borderRadius: 14,
      padding: 32,
      alignItems: 'center',
      borderWidth: 1,
      borderColor: theme.border,
    },
    emptyText: {
      color: theme.textSecondary,
      fontSize: 14,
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
      maxWidth: 420,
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
    inputLabel: {
      fontSize: 12,
      fontWeight: '700',
      color: theme.textSecondary,
      marginBottom: 5,
    },
    modalInput: {
      backgroundColor: theme.inputBg,
      color: theme.text,
      borderWidth: 1,
      borderColor: theme.border,
      borderRadius: 10,
      paddingHorizontal: 12,
      paddingVertical: 10,
      fontSize: 14,
      marginBottom: 12,
    },
    confirmBtn: {
      backgroundColor: theme.primary,
      paddingVertical: 11,
      paddingHorizontal: 14,
      borderRadius: 10,
      alignItems: 'center',
    },
    confirmBtnText: {
      color: '#fff',
      fontWeight: '700',
      fontSize: 13,
    },
    cancelBtn: {
      backgroundColor: theme.cardAlt,
      paddingVertical: 11,
      paddingHorizontal: 14,
      borderRadius: 10,
    },
    cancelBtnText: {
      color: theme.text,
      fontWeight: '600',
      fontSize: 13,
    },
    unmarkBtn: {
      backgroundColor: theme.dangerSoft,
      paddingVertical: 11,
      paddingHorizontal: 14,
      borderRadius: 10,
    },
    unmarkBtnText: {
      color: theme.danger,
      fontWeight: '700',
      fontSize: 13,
    },
    yearRow: {
      flexDirection: 'row',
      justifyContent: 'space-between',
      alignItems: 'center',
      marginBottom: 10,
    },
    monthItem: {
      paddingVertical: 10,
      paddingHorizontal: 12,
      borderRadius: 8,
      marginBottom: 4,
    },
  });
}
