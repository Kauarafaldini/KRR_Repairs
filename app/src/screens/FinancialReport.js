import React, { useState, useEffect, useCallback, useMemo } from 'react';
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
  useWindowDimensions,
} from 'react-native';
import RNFS from 'react-native-fs';
import Share from 'react-native-share';
import { useTheme } from '../context/ThemeContext';
import { useAuth } from '../context/AuthContext';
import { api } from '../services/api';
import {
  WORKFLOW_STEPS,
  normalizeWorkflowKey,
  getWorkflowMeta,
  computeReceivableD15,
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

const EXPENSE_CATEGORIES = [
  'Peças / Insumos',
  'Ferramentas',
  'Combustível / Transporte',
  'Equipe / Mão de Obra',
  'Impostos / Contabilidade',
  'Alimentação',
  'Outros',
];

function formatBRL(val) {
  return Number(val || 0).toLocaleString('pt-BR', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  });
}

export default function FinancialReport({ mode = 'company', onOpenSettings }) {
  const { theme } = useTheme();
  const { canSeeCompanyFinance, canAccessCertificate, isAccountant } = useAuth();
  const { width } = useWindowDimensions();
  const isDesktop = Platform.OS === 'web' && width >= 860;
  const styles = getStyles(theme, isDesktop);

  // Garante isolamento: somente Responsável da Empresa e Admin veem Financeiro Real & Gastos
  const showCompanyFinance = canSeeCompanyFinance && mode !== 'accountant_only';

  const [subTab, setSubTab] = useState(showCompanyFinance ? 'receivables' : 'danfe');
  const [services, setServices] = useState([]);
  const [expenses, setExpenses] = useState([]);
  const [fixedExpenses, setFixedExpenses] = useState([]);
  const [certInfo, setCertInfo] = useState(null);
  const [loading, setLoading] = useState(true);

  const [selectedMonth, setSelectedMonth] = useState(-1);
  const [selectedYear, setSelectedYear] = useState(new Date().getFullYear());
  const [showMonthModal, setShowMonthModal] = useState(false);

  // Filtros de etapa e recebimento
  const [workflowFilter, setWorkflowFilter] = useState('all');
  const [paymentFilter, setPaymentFilter] = useState('all'); // all | due_reached | waiting_d15 | paid | waiting_nf
  const [expenseCategoryFilter, setExpenseCategoryFilter] = useState('Todas');

  // Modais de NF, Lote, Fotos e DANFE
  const [invoiceModalService, setInvoiceModalService] = useState(null);
  const [showBatchImport, setShowBatchImport] = useState(false);
  const [photoModalService, setPhotoModalService] = useState(null);
  const [danfeTextModal, setDanfeTextModal] = useState('');
  const [showCertPassword, setShowCertPassword] = useState(false);

  // Formulário de Novo Gasto
  const [expDesc, setExpDesc] = useState('');
  const [expCat, setExpCat] = useState('Peças / Insumos');
  const [expValor, setExpValor] = useState('');
  const [expFornecedor, setExpFornecedor] = useState('');
  const [expStatus, setExpStatus] = useState('pago');
  const [expSalvarFixa, setExpSalvarFixa] = useState(false);
  const [expDiaVenc, setExpDiaVenc] = useState('10');
  const [savingExpense, setSavingExpense] = useState(false);

  // Formulário de Despesas Fixas Mensais Recorrentes
  const [showFixedForm, setShowFixedForm] = useState(false);
  const [fixDesc, setFixDesc] = useState('');
  const [fixCat, setFixCat] = useState('Impostos / Contabilidade');
  const [fixValor, setFixValor] = useState('');
  const [fixDia, setFixDia] = useState('10');
  const [fixFornecedor, setFixFornecedor] = useState('');
  const [savingFixed, setSavingFixed] = useState(false);
  const [generatingFixed, setGeneratingFixed] = useState(false);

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
      const promises = [
        api.listServices(),
        canAccessCertificate
          ? api.getCertificateInfo().catch(() => ({ hasCertificate: false, certificate: null }))
          : Promise.resolve({ hasCertificate: false, certificate: null }),
        showCompanyFinance ? api.listExpenses().catch(() => []) : Promise.resolve([]),
        showCompanyFinance ? api.listFixedExpenses().catch(() => []) : Promise.resolve([]),
      ];
      const [svcList, certRes, expList, fixedList] = await Promise.all(promises);
      setServices(Array.isArray(svcList) ? svcList : []);
      setCertInfo(certRes?.certificate || null);
      setExpenses(Array.isArray(expList) ? expList : []);
      setFixedExpenses(Array.isArray(fixedList) ? fixedList : []);
    } catch (err) {
      notify('Erro', err.message || 'Falha ao carregar dados financeiros.');
    } finally {
      setLoading(false);
    }
  }, [canAccessCertificate, showCompanyFinance]);

  useEffect(() => {
    loadData();
  }, [loadData]);

  // Filtra serviços pelo período selecionado (quando -1 exibe todos os períodos)
  const periodServices = useMemo(() => {
    if (selectedMonth === -1) return services;
    return services.filter((s) => {
      const d = new Date(s.dataEmissaoNf || s.data);
      return d.getFullYear() === selectedYear && d.getMonth() === selectedMonth;
    });
  }, [services, selectedMonth, selectedYear]);

  // Filtra gastos pelo período selecionado (quando -1 exibe todos os períodos)
  const periodExpenses = useMemo(() => {
    if (selectedMonth === -1) return expenses;
    return expenses.filter((e) => {
      const d = new Date(e.data);
      return d.getFullYear() === selectedYear && d.getMonth() === selectedMonth;
    });
  }, [expenses, selectedMonth, selectedYear]);

  // Métricas Financeiras Reais (D+15 + Gastos)
  const financeMetrics = useMemo(() => {
    let emittedTotal = 0;
    let paidInBank = 0;
    let waitingD15 = 0;
    let dueReachedPending = 0;
    let dueReachedCount = 0;
    let liberatedForDanfeSum = 0;
    let liberatedForDanfeCount = 0;

    periodServices.forEach((s) => {
      const val = Number(s.valor) || 0;
      const wf = normalizeWorkflowKey(s);

      if (!s.nfEmitida && (wf === 'liberado_faturamento' || wf === 'com_contador')) {
        liberatedForDanfeCount += 1;
        liberatedForDanfeSum += val;
      }

      if (s.nfEmitida) {
        emittedTotal += val;
        const d15 = computeReceivableD15(s);
        if (d15.state === 'recebido') {
          paidInBank += val;
        } else if (d15.state === 'prazo_atingido') {
          dueReachedPending += val;
          dueReachedCount += 1;
          waitingD15 += val;
        } else {
          waitingD15 += val;
        }
      }
    });

    const totalExpenses = periodExpenses.reduce((acc, e) => acc + (Number(e.valor) || 0), 0);
    const paidExpenses = periodExpenses
      .filter((e) => e.statusPagamento === 'pago')
      .reduce((acc, e) => acc + (Number(e.valor) || 0), 0);

    return {
      emittedTotal,
      paidInBank,
      waitingD15,
      dueReachedPending,
      dueReachedCount,
      liberatedForDanfeSum,
      liberatedForDanfeCount,
      totalExpenses,
      paidExpenses,
      realCashBalance: paidInBank - paidExpenses,
      projectedProfit: emittedTotal - totalExpenses,
    };
  }, [periodServices, periodExpenses]);

  // Lista filtrada para Recebimentos D+15
  const receivablesList = useMemo(() => {
    return periodServices.filter((s) => {
      if (workflowFilter !== 'all' && normalizeWorkflowKey(s) !== workflowFilter) {
        return false;
      }
      const d15 = computeReceivableD15(s);
      if (paymentFilter === 'due_reached') return d15.state === 'prazo_atingido';
      if (paymentFilter === 'waiting_d15') return d15.state === 'em_prazo';
      if (paymentFilter === 'paid') return d15.state === 'recebido';
      if (paymentFilter === 'waiting_nf') return !s.nfEmitida;
      return true;
    });
  }, [periodServices, workflowFilter, paymentFilter]);

  // Lista filtrada para Portal Contábil / DANFE
  const danfeServicesList = useMemo(() => {
    return periodServices.filter((s) => {
      const wf = normalizeWorkflowKey(s);
      // Para o contador puro, exibe prioritariamente os liberados, em faturamento ou já emitidos
      if (isAccountant && workflowFilter === 'all') {
        return ['liberado_faturamento', 'com_contador', 'nota_emitida', 'concluido_enviado'].includes(wf);
      }
      if (workflowFilter !== 'all') return wf === workflowFilter;
      return true;
    });
  }, [periodServices, workflowFilter, isAccountant]);

  const periodLabel =
    selectedMonth === -1
      ? 'Todos os Períodos'
      : `${months.find((m) => m.value === selectedMonth)?.label || ''}/${selectedYear}`;

  const handleToggleBankCredit = async (svc) => {
    const isAlreadyPaid = svc.pagamentoStatus === 'recebido' || Boolean(svc.dataRecebimento);
    const nextStatus = isAlreadyPaid ? 'a_receber' : 'recebido';
    try {
      await api.updateServicePayment(svc.id, {
        pagamentoStatus: nextStatus,
        dataRecebimento: nextStatus === 'recebido' ? new Date().toISOString() : null,
      });
      loadData();
    } catch (err) {
      notify('Erro', err.message || 'Não foi possível atualizar o status de recebimento.');
    }
  };

  const handleAddExpense = async () => {
    if (!expDesc.trim()) {
      notify('Atenção', 'Informe a descrição do gasto.');
      return;
    }
    const val = Number(String(expValor).replace(',', '.'));
    if (Number.isNaN(val) || val <= 0) {
      notify('Atenção', 'Informe um valor válido para o gasto.');
      return;
    }

    setSavingExpense(true);
    try {
      await api.createExpense({
        descricao: expDesc.trim(),
        categoria: expCat,
        valor: val,
        statusPagamento: expStatus,
        fornecedor: expFornecedor.trim(),
        salvarComoFixa: expSalvarFixa,
        diaVencimento: Number(expDiaVenc) || 10,
        data: new Date().toISOString(),
      });
      setExpDesc('');
      setExpValor('');
      setExpFornecedor('');
      setExpSalvarFixa(false);
      loadData();
    } catch (err) {
      notify('Erro', err.message || 'Falha ao salvar gasto.');
    } finally {
      setSavingExpense(false);
    }
  };

  const handleToggleExpensePaid = async (exp) => {
    const next = exp.statusPagamento === 'pago' ? 'pendente' : 'pago';
    try {
      await api.updateExpense(exp.id, { statusPagamento: next });
      loadData();
    } catch (err) {
      notify('Erro', err.message);
    }
  };

  const handleDeleteExpense = (exp) => {
    const run = async () => {
      try {
        await api.deleteExpense(exp.id);
        loadData();
      } catch (err) {
        notify('Erro', err.message);
      }
    };
    if (Platform.OS === 'web' && typeof window !== 'undefined') {
      if (window.confirm(`Excluir gasto "${exp.descricao}"?`)) run();
    } else {
      Alert.alert('Excluir Gasto', `Deseja remover "${exp.descricao}"?`, [
        { text: 'Cancelar', style: 'cancel' },
        { text: 'Excluir', style: 'destructive', onPress: run },
      ]);
    }
  };

  const handleAddFixedTemplate = async () => {
    if (!fixDesc.trim()) {
      notify('Atenção', 'Informe o nome da despesa fixa (ex: Contabilidade, Aluguel, Simples Nacional).');
      return;
    }
    const val = Number(String(fixValor || '').replace(',', '.'));
    if (Number.isNaN(val) || val <= 0) {
      notify('Atenção', 'Informe um valor mensal maior que zero.');
      return;
    }

    setSavingFixed(true);
    try {
      await api.createFixedExpense({
        descricao: fixDesc.trim(),
        categoria: fixCat,
        valor: val,
        diaVencimento: Math.min(31, Math.max(1, Number(fixDia) || 10)),
        fornecedor: fixFornecedor.trim(),
      });
      setFixDesc('');
      setFixValor('');
      setFixFornecedor('');
      setShowFixedForm(false);
      loadData();
    } catch (err) {
      notify('Erro', err.message || 'Falha ao cadastrar despesa fixa.');
    } finally {
      setSavingFixed(false);
    }
  };

  const handleRemoveFixedTemplate = (tpl) => {
    const run = async () => {
      try {
        await api.deleteFixedExpense(tpl.id);
        loadData();
      } catch (err) {
        notify('Erro', err.message || 'Falha ao remover despesa fixa.');
      }
    };
    if (Platform.OS === 'web' && typeof window !== 'undefined') {
      if (window.confirm(`Remover "${tpl.descricao}" dos modelos mensais?`)) run();
    } else {
      Alert.alert('Remover Despesa Fixa', `Deseja remover "${tpl.descricao}" dos modelos mensais?`, [
        { text: 'Cancelar', style: 'cancel' },
        { text: 'Remover', style: 'destructive', onPress: run },
      ]);
    }
  };

  const handleGenerateFixedForMonth = async () => {
    const now = new Date();
    const targetMonth = selectedMonth >= 0 ? selectedMonth : now.getMonth();
    const targetYear = selectedYear || now.getFullYear();
    const monthName = months.find((m) => m.value === targetMonth)?.label || '';

    setGeneratingFixed(true);
    try {
      const res = await api.generateFixedExpenses({ month: targetMonth, year: targetYear });
      await loadData();
      if (res.createdCount === 0) {
        notify(
          'Já Lançadas',
          `Todas as despesas fixas de ${monthName}/${targetYear} já foram lançadas anteriormente (nenhuma duplicidade gerada).`
        );
      } else {
        notify(
          'Despesas Fixas Lançadas',
          `${res.createdCount} despesa(s) fixa(s) gerada(s) como "A Pagar" para ${monthName}/${targetYear}!`
        );
      }
    } catch (err) {
      notify('Atenção', err.message || 'Não foi possível gerar as despesas fixas.');
    } finally {
      setGeneratingFixed(false);
    }
  };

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
    const filePath = `${RNFS.CachesDirectoryPath || RNFS.DocumentDirectoryPath}/${fileName}`;
    await RNFS.writeFile(filePath, content, 'utf8');
    await Share.open({
      url: `file://${filePath}`,
      type: mimeType.split(';')[0],
      title: fileName,
      failOnCancel: false,
    });
  };

  const handleExportCSV = async () => {
    const header =
      '\uFEFFData;Numero_SS;Chassi;Placa;Cliente;CNPJ_Cliente;Servico_Realizado;Valor_RS;Etapa_Fluxo;NF_Emitida;Numero_NF;Previsao_D15;Status_Recebimento\n';
    const rows = danfeServicesList
      .map((s) => {
        const dt = new Date(s.data).toLocaleDateString('pt-BR');
        const val = Number(s.valor || 0).toFixed(2).replace('.', ',');
        const d15 = computeReceivableD15(s);
        const clean = (v) => String(v || '').replace(/;/g, ',').replace(/\r?\n/g, ' ').trim();
        return [
          dt,
          clean(s.ss || s.ordem),
          clean(s.chassi),
          clean(s.placa),
          clean(s.cliente),
          clean(s.cnpjCliente),
          clean(s.servicoRealizado || s.descricao),
          val,
          clean(s.status),
          s.nfEmitida ? 'SIM' : 'NAO',
          clean(s.numeroNf),
          d15.dueDate ? d15.dueDate.toLocaleDateString('pt-BR') : '-',
          showCompanyFinance ? clean(d15.label) : '-',
        ].join(';');
      })
      .join('\n');

    await saveFileOrShare(
      `Relatorio_KRR_${selectedYear}_${selectedMonth + 1}.csv`,
      header + rows,
      'text/csv;charset=utf-8;'
    );
  };

  const handleOpenDanfeDiscrimination = () => {
    const target = periodServices.filter(
      (s) =>
        !s.nfEmitida &&
        Number(s.valor || 0) > 0 &&
        ['liberado_faturamento', 'com_contador'].includes(normalizeWorkflowKey(s))
    );
    const source = target.length > 0 ? target : danfeServicesList.filter((s) => Number(s.valor || 0) > 0);
    if (source.length === 0) {
      notify('Aviso', 'Não há serviços liberados com valor definido neste período.');
      return;
    }

    const total = source.reduce((acc, s) => acc + (Number(s.valor) || 0), 0);
    const lines = [
      `PRESTAÇÃO DE SERVIÇOS DE REPARAÇÃO E MANUTENÇÃO AUTOMOTIVA PESADA (${periodLabel.toUpperCase()}):`,
      '',
      ...source.map((s, idx) => {
        const placaTxt = s.placa ? ` | Placa: ${s.placa}` : '';
        const descTxt = s.servicoRealizado || s.descricao ? ` - ${s.servicoRealizado || s.descricao}` : '';
        return `${idx + 1}. SS ${s.ss || s.ordem} | Chassi: ${s.chassi}${placaTxt}${descTxt} — R$ ${formatBRL(
          s.valor
        )}`;
      }),
      '',
      `VALOR TOTAL DOS SERVIÇOS: R$ ${formatBRL(total)}`,
    ];
    setDanfeTextModal(lines.join('\n'));
  };

  const handleDownloadCertificate = async () => {
    try {
      const data = await api.downloadCertificateData();
      const cleanB64 = String(data.fileBase64 || '')
        .replace(/^data:[^;]+;base64,/, '')
        .replace(/\s+/g, '');
      if (Platform.OS === 'web' && typeof document !== 'undefined') {
        const bin = window.atob(cleanB64);
        const arr = new Uint8Array(bin.length);
        for (let i = 0; i < bin.length; i++) arr[i] = bin.charCodeAt(i);
        const blob = new Blob([arr], { type: data.mimeType || 'application/x-pkcs12' });
        const url = URL.createObjectURL(blob);
        const a = document.createElement('a');
        a.href = url;
        a.download = data.fileName || 'certificado_krr.pfx';
        document.body.appendChild(a);
        a.click();
        document.body.removeChild(a);
        URL.revokeObjectURL(url);
        return;
      }
      const filePath = `${RNFS.CachesDirectoryPath || RNFS.DocumentDirectoryPath}/${
        data.fileName || 'certificado.pfx'
      }`;
      await RNFS.writeFile(filePath, cleanB64, 'base64');
      await Share.open({ url: `file://${filePath}`, type: 'application/x-pkcs12', failOnCancel: false });
    } catch (err) {
      notify('Acesso ao Certificado', err.message || 'Não foi possível baixar o certificado.');
    }
  };

  const filteredExpenses = useMemo(() => {
    if (expenseCategoryFilter === 'Todas') return periodExpenses;
    return periodExpenses.filter((e) => e.categoria === expenseCategoryFilter);
  }, [periodExpenses, expenseCategoryFilter]);

  const expensesByCategory = useMemo(() => {
    const map = {};
    periodExpenses.forEach((e) => {
      const c = e.categoria || 'Outros';
      map[c] = (map[c] || 0) + (Number(e.valor) || 0);
    });
    return Object.entries(map).sort((a, b) => b[1] - a[1]);
  }, [periodExpenses]);

  return (
    <ScrollView style={styles.screen} contentContainerStyle={styles.content}>
      {/* Cabeçalho Principal + Seletor de Período + Importação em Lote */}
      <View style={styles.headerBar}>
        <View style={{ flex: 1, minWidth: 240 }}>
          <Text style={styles.pageTitle}>
            {showCompanyFinance
              ? '💰 Financeiro'
              : '🧾 Portal Contábil — Emissão de DANFE / NFS-e'}
          </Text>
          <Text style={styles.pageSub}>
            {showCompanyFinance
              ? 'Controle de liquidação bancária 15 dias após emissão da NF, despesas operacionais e lucro líquido.'
              : 'Visualize os serviços liberados pela oficina, gere a discriminação fiscal e anexe as notas emitidas.'}
          </Text>
        </View>

        <View style={{ flexDirection: 'row', gap: 8, flexWrap: 'wrap', alignItems: 'center' }}>
          <TouchableOpacity
            style={styles.importBatchBtn}
            onPress={() => setShowBatchImport(true)}
          >
            <Text style={styles.importBatchBtnText}>📥 Subir Notas Emitidas (Lote)</Text>
          </TouchableOpacity>

          <TouchableOpacity
            style={styles.periodBtn}
            onPress={() => setShowMonthModal(true)}
          >
            <Text style={styles.periodBtnText}>📅 {periodLabel} ▼</Text>
          </TouchableOpacity>
        </View>
      </View>

      {/* Alerta Preventivo de Vencimento do Certificado Digital */}
      {canAccessCertificate && certInfo?.validUntil ? (
        <CertificateExpiryBanner
          validUntil={certInfo.validUntil}
          fileName={certInfo.fileName}
          onPressConfigure={onOpenSettings}
        />
      ) : null}

      {/* Sub-abas exclusivas do Responsável da Empresa / Admin */}
      {showCompanyFinance ? (
        <View style={styles.subTabsRow}>
          {[
            { key: 'receivables', label: '🏦 Recebimentos (Regra D+15)' },
            { key: 'expenses', label: `📉 Gastos da Empresa (${periodExpenses.length})` },
            { key: 'danfe', label: '🧾 Faturamento & DANFE' },
          ].map((t) => {
            const active = subTab === t.key;
            return (
              <TouchableOpacity
                key={t.key}
                style={[styles.subTabBtn, active && styles.subTabBtnActive]}
                onPress={() => setSubTab(t.key)}
              >
                <Text style={[styles.subTabText, active && styles.subTabTextActive]}>
                  {t.label}
                </Text>
              </TouchableOpacity>
            );
          })}
        </View>
      ) : null}

      {loading ? (
        <ActivityIndicator size="large" color={theme.primary} style={{ marginVertical: 30 }} />
      ) : null}

      {/* ===================================================================== */}
      {/* ABA 1: RECEBIMENTOS BANCÁRIOS D+15 & CAIXA REAL (SOMENTE EMPRESA/ADM) */}
      {/* ===================================================================== */}
      {showCompanyFinance && subTab === 'receivables' ? (
        <View style={{ gap: 16 }}>
          {/* Cards de Resumo de Caixa */}
          <View style={styles.kpiGrid}>
            <View style={styles.kpiCard}>
              <Text style={styles.kpiLabel}>Total NFs Emitidas</Text>
              <Text style={[styles.kpiValue, { color: theme.primary }]}>
                R$ {formatBRL(financeMetrics.emittedTotal)}
              </Text>
              <Text style={styles.kpiSub}>Faturamento fiscal no período</Text>
            </View>

            <View style={[styles.kpiCard, financeMetrics.dueReachedCount > 0 && { borderColor: theme.warning }]}>
              <Text style={styles.kpiLabel}>⏳ A Receber (Regra D+15)</Text>
              <Text style={[styles.kpiValue, { color: theme.warning }]}>
                R$ {formatBRL(financeMetrics.waitingD15)}
              </Text>
              <Text style={styles.kpiSub}>
                {financeMetrics.dueReachedCount > 0
                  ? `🔔 ${financeMetrics.dueReachedCount} NF(s) já completaram 15 dias!`
                  : 'Crédito 15 dias após emissão'}
              </Text>
            </View>

            <View style={styles.kpiCard}>
              <Text style={styles.kpiLabel}>✅ Já Creditado em Conta</Text>
              <Text style={[styles.kpiValue, { color: theme.success }]}>
                R$ {formatBRL(financeMetrics.paidInBank)}
              </Text>
              <Text style={styles.kpiSub}>Receita efetivamente em caixa</Text>
            </View>

            <View style={styles.kpiCard}>
              <Text style={styles.kpiLabel}>📉 Gastos do Período</Text>
              <Text style={[styles.kpiValue, { color: theme.danger }]}>
                R$ {formatBRL(financeMetrics.totalExpenses)}
              </Text>
              <Text style={styles.kpiSub}>
                Pago: R$ {formatBRL(financeMetrics.paidExpenses)}
              </Text>
            </View>

            <View
              style={[
                styles.kpiCard,
                {
                  borderColor:
                    financeMetrics.realCashBalance >= 0 ? theme.success : theme.danger,
                },
              ]}
            >
              <Text style={styles.kpiLabel}>💰 Saldo Líquido em Conta</Text>
              <Text
                style={[
                  styles.kpiValue,
                  {
                    color:
                      financeMetrics.realCashBalance >= 0 ? theme.success : theme.danger,
                  },
                ]}
              >
                R$ {formatBRL(financeMetrics.realCashBalance)}
              </Text>
              <Text style={styles.kpiSub}>
                Projetado c/ D+15: R$ {formatBRL(financeMetrics.projectedProfit)}
              </Text>
            </View>
          </View>

          {/* Filtros de Liquidação D+15 */}
          <ScrollView horizontal showsHorizontalScrollIndicator={false}>
            <View style={{ flexDirection: 'row', gap: 8, paddingVertical: 2 }}>
              {[
                { key: 'all', label: 'Todos do Período' },
                { key: 'due_reached', label: `🔔 Prazo 15d Atingido (${financeMetrics.dueReachedCount})` },
                { key: 'waiting_d15', label: '⏳ Aguardando 15 dias' },
                { key: 'paid', label: '✅ Já em Conta' },
                { key: 'waiting_nf', label: '📋 Ainda sem NF' },
              ].map((f) => {
                const active = paymentFilter === f.key;
                return (
                  <TouchableOpacity
                    key={f.key}
                    style={[styles.filterPill, active && styles.filterPillActive]}
                    onPress={() => setPaymentFilter(f.key)}
                  >
                    <Text style={[styles.filterPillText, active && { color: '#fff' }]}>
                      {f.label}
                    </Text>
                  </TouchableOpacity>
                );
              })}
            </View>
          </ScrollView>

          {/* Lista de Recebimentos D+15 */}
          {receivablesList.length === 0 ? (
            <View style={styles.emptyCard}>
              <Text style={styles.emptyText}>Nenhum registro encontrado para este filtro no período.</Text>
            </View>
          ) : (
            <View style={{ gap: 10 }}>
              {receivablesList.map((item) => {
                const d15 = computeReceivableD15(item);
                const wfMeta = getWorkflowMeta(item);
                const isPaid = d15.state === 'recebido';

                return (
                  <View
                    key={item.id}
                    style={[
                      styles.rowCard,
                      d15.state === 'prazo_atingido' && { borderColor: theme.warning },
                    ]}
                  >
                    <View style={{ flex: 1, minWidth: 220, gap: 4 }}>
                      <View style={{ flexDirection: 'row', gap: 8, alignItems: 'center', flexWrap: 'wrap' }}>
                        <Text style={styles.ssTitle}>SS #{item.ss || item.ordem}</Text>
                        {item.numeroNf ? (
                          <View style={[styles.badge, { backgroundColor: theme.primarySoft }]}>
                            <Text style={[styles.badgeText, { color: theme.primary }]}>
                              NF #{item.numeroNf}
                            </Text>
                          </View>
                        ) : null}
                        <View style={[styles.badge, { backgroundColor: theme.cardAlt }]}>
                          <Text style={[styles.badgeText, { color: theme.textSecondary }]}>
                            {wfMeta.icon} {wfMeta.shortLabel}
                          </Text>
                        </View>
                      </View>

                      <Text style={styles.metaText}>
                        Chassi: <Text style={{ fontWeight: '700', color: theme.text }}>{item.chassi}</Text>
                        {item.placa ? ` • Placa: ${item.placa}` : ''}
                        {item.cliente ? ` • ${item.cliente}` : ''}
                      </Text>

                      <Text
                        style={{
                          fontSize: 12,
                          fontWeight: '700',
                          color:
                            d15.state === 'recebido'
                              ? theme.success
                              : d15.state === 'prazo_atingido'
                              ? theme.warning
                              : d15.state === 'em_prazo'
                              ? theme.primary
                              : theme.textMuted,
                        }}
                      >
                        {d15.state === 'recebido'
                          ? `✅ ${d15.label}`
                          : d15.state === 'prazo_atingido'
                          ? `🔔 ${d15.label}`
                          : d15.state === 'em_prazo'
                          ? `⏳ ${d15.label}`
                          : '📋 Nota Fiscal ainda não emitida'}
                      </Text>
                    </View>

                    <View style={styles.rightActions}>
                      <Text style={styles.moneyText}>R$ {formatBRL(item.valor)}</Text>

                      <View style={{ flexDirection: 'row', gap: 6, flexWrap: 'wrap' }}>
                        {item.nfEmitida ? (
                          <TouchableOpacity
                            style={[
                              styles.actionBtn,
                              isPaid
                                ? { backgroundColor: theme.cardAlt, borderColor: theme.borderStrong }
                                : { backgroundColor: theme.success, borderColor: theme.success },
                            ]}
                            onPress={() => handleToggleBankCredit(item)}
                          >
                            <Text
                              style={{
                                fontSize: 12,
                                fontWeight: '800',
                                color: isPaid ? theme.textSecondary : '#fff',
                              }}
                            >
                              {isPaid ? '↩ Reabrir Recebimento' : '✅ Confirmar Crédito em Conta'}
                            </Text>
                          </TouchableOpacity>
                        ) : null}

                        <TouchableOpacity
                          style={[styles.actionBtn, { backgroundColor: theme.primarySoft, borderColor: theme.primary }]}
                          onPress={() => setInvoiceModalService(item)}
                        >
                          <Text style={{ fontSize: 12, fontWeight: '700', color: theme.primary }}>
                            📄 NF / Fluxo
                          </Text>
                        </TouchableOpacity>
                      </View>
                    </View>
                  </View>
                );
              })}
            </View>
          )}
        </View>
      ) : null}

      {/* ===================================================================== */}
      {/* ABA 2: GASTOS / DESPESAS DA EMPRESA (EXCLUSIVO RESP. EMPRESA & ADMIN) */}
      {/* ===================================================================== */}
      {showCompanyFinance && subTab === 'expenses' ? (
        <View style={{ gap: 16 }}>
          {/* Painel de Despesas Fixas Mensais Recorrentes */}
          <View style={[styles.sectionBox, { borderColor: theme.primary }]}>
            <View
              style={{
                flexDirection: 'row',
                justifyContent: 'space-between',
                alignItems: 'center',
                flexWrap: 'wrap',
                gap: 10,
                marginBottom: 8,
              }}
            >
              <View style={{ flex: 1, minWidth: 220 }}>
                <Text style={styles.sectionTitle}>🔁 Despesas Fixas Mensais</Text>
                <Text style={styles.sectionSub}>
                  Cadastre contas fixas (Contabilidade, Aluguel, Simples Nacional, Energia) e lance todas no mês com 1 clique sem duplicar.
                </Text>
              </View>
              <View style={{ flexDirection: 'row', gap: 8, flexWrap: 'wrap' }}>
                <TouchableOpacity
                  style={styles.secondaryBtn}
                  onPress={() => setShowFixedForm((v) => !v)}
                >
                  <Text style={styles.secondaryBtnText}>
                    {showFixedForm ? 'Fechar Cadastro' : '+ Nova Despesa Fixa'}
                  </Text>
                </TouchableOpacity>

                {fixedExpenses.length > 0 ? (
                  <TouchableOpacity
                    style={[styles.primaryBtn, generatingFixed && { opacity: 0.7 }]}
                    onPress={handleGenerateFixedForMonth}
                    disabled={generatingFixed}
                  >
                    <Text style={styles.primaryBtnText}>
                      {generatingFixed
                        ? 'Gerando...'
                        : `⚡ Lançar Fixas (${
                            selectedMonth >= 0
                              ? `${months.find((m) => m.value === selectedMonth)?.label}/${selectedYear}`
                              : `${months.find((m) => m.value === new Date().getMonth())?.label}/${new Date().getFullYear()}`
                          })`}
                    </Text>
                  </TouchableOpacity>
                ) : null}
              </View>
            </View>

            {showFixedForm ? (
              <View
                style={{
                  backgroundColor: theme.cardAlt,
                  borderRadius: 12,
                  padding: 12,
                  borderWidth: 1,
                  borderColor: theme.borderStrong,
                  marginBottom: 10,
                }}
              >
                <Text style={styles.inputLabel}>Categoria da Despesa Fixa</Text>
                <ScrollView
                  horizontal
                  showsHorizontalScrollIndicator={false}
                  style={{ marginBottom: 8 }}
                >
                  <View style={{ flexDirection: 'row', gap: 6 }}>
                    {EXPENSE_CATEGORIES.map((cat) => {
                      const sel = fixCat === cat;
                      return (
                        <TouchableOpacity
                          key={cat}
                          style={[styles.filterPill, sel && styles.filterPillActive]}
                          onPress={() => setFixCat(cat)}
                        >
                          <Text style={[styles.filterPillText, sel && { color: '#fff' }]}>
                            {cat}
                          </Text>
                        </TouchableOpacity>
                      );
                    })}
                  </View>
                </ScrollView>

                <View style={styles.formRow}>
                  <View style={{ flex: 2, minWidth: 190 }}>
                    <Text style={styles.inputLabel}>Descrição Fixa *</Text>
                    <TextInput
                      style={styles.input}
                      value={fixDesc}
                      onChangeText={setFixDesc}
                      placeholder="Ex: Honorários Contábeis, Aluguel Galpão..."
                      placeholderTextColor={theme.textMuted}
                    />
                  </View>
                  <View style={{ flex: 1, minWidth: 120 }}>
                    <Text style={styles.inputLabel}>Valor Mensal (R$) *</Text>
                    <TextInput
                      style={styles.input}
                      value={fixValor}
                      onChangeText={setFixValor}
                      keyboardType="numeric"
                      placeholder="Ex: 650.00"
                      placeholderTextColor={theme.textMuted}
                    />
                  </View>
                  <View style={{ width: 110 }}>
                    <Text style={styles.inputLabel}>Dia Venc. (1–31)</Text>
                    <TextInput
                      style={styles.input}
                      value={fixDia}
                      onChangeText={setFixDia}
                      keyboardType="numeric"
                      placeholder="10"
                      placeholderTextColor={theme.textMuted}
                    />
                  </View>
                  <View style={{ flex: 1, minWidth: 150 }}>
                    <Text style={styles.inputLabel}>Fornecedor / Órgão</Text>
                    <TextInput
                      style={styles.input}
                      value={fixFornecedor}
                      onChangeText={setFixFornecedor}
                      placeholder="Opcional"
                      placeholderTextColor={theme.textMuted}
                    />
                  </View>
                </View>

                <TouchableOpacity
                  style={styles.primaryBtn}
                  onPress={handleAddFixedTemplate}
                  disabled={savingFixed}
                >
                  <Text style={styles.primaryBtnText}>
                    {savingFixed ? 'Salvando...' : '💾 Salvar Modelo de Despesa Fixa'}
                  </Text>
                </TouchableOpacity>
              </View>
            ) : null}

            {fixedExpenses.length === 0 ? (
              <Text style={styles.metaText}>
                Nenhuma despesa fixa cadastrada ainda. Clique em "+ Nova Despesa Fixa" para configurar contas mensais recorrentes.
              </Text>
            ) : (
              <View style={{ gap: 6 }}>
                {fixedExpenses.map((tpl) => (
                  <View
                    key={tpl.id}
                    style={{
                      flexDirection: 'row',
                      justifyContent: 'space-between',
                      alignItems: 'center',
                      flexWrap: 'wrap',
                      gap: 8,
                      paddingVertical: 8,
                      paddingHorizontal: 10,
                      borderRadius: 10,
                      backgroundColor: theme.cardAlt,
                    }}
                  >
                    <View style={{ flex: 1, minWidth: 180 }}>
                      <Text style={{ color: theme.text, fontWeight: '800', fontSize: 13 }}>
                        🔁 {tpl.descricao}{' '}
                        <Text style={{ color: theme.textSecondary, fontWeight: '600', fontSize: 12 }}>
                          (Todo dia {tpl.diaVencimento} • {tpl.categoria})
                        </Text>
                      </Text>
                    </View>
                    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }}>
                      <Text style={{ color: theme.danger, fontWeight: '900', fontSize: 13 }}>
                        R$ {formatBRL(tpl.valor)}/mês
                      </Text>
                      <TouchableOpacity onPress={() => handleRemoveFixedTemplate(tpl)}>
                        <Text style={{ color: theme.danger, fontSize: 12, fontWeight: '700' }}>
                          Remover
                        </Text>
                      </TouchableOpacity>
                    </View>
                  </View>
                ))}
              </View>
            )}
          </View>

          {/* Card de Lançamento de Novo Gasto */}
          <View style={styles.sectionBox}>
            <Text style={styles.sectionTitle}>➕ Lançar Novo Gasto da Empresa</Text>
            <Text style={styles.sectionSub}>
              Visível exclusivamente para o Responsável da Empresa e Administração.
            </Text>

            <Text style={styles.inputLabel}>Categoria do Gasto</Text>
            <ScrollView horizontal showsHorizontalScrollIndicator={false} style={{ marginBottom: 10 }}>
              <View style={{ flexDirection: 'row', gap: 6 }}>
                {EXPENSE_CATEGORIES.map((cat) => {
                  const sel = expCat === cat;
                  return (
                    <TouchableOpacity
                      key={cat}
                      style={[styles.filterPill, sel && styles.filterPillActive]}
                      onPress={() => setExpCat(cat)}
                    >
                      <Text style={[styles.filterPillText, sel && { color: '#fff' }]}>{cat}</Text>
                    </TouchableOpacity>
                  );
                })}
              </View>
            </ScrollView>

            <View style={styles.formRow}>
              <View style={{ flex: 2, minWidth: 200 }}>
                <Text style={styles.inputLabel}>Descrição da Despesa *</Text>
                <TextInput
                  style={styles.input}
                  value={expDesc}
                  onChangeText={setExpDesc}
                  placeholder="Ex: Compra de cola PU, parafusos, combustível..."
                  placeholderTextColor={theme.textMuted}
                />
              </View>
              <View style={{ flex: 1, minWidth: 130 }}>
                <Text style={styles.inputLabel}>Valor (R$) *</Text>
                <TextInput
                  style={styles.input}
                  value={expValor}
                  onChangeText={setExpValor}
                  placeholder="Ex: 320.00"
                  keyboardType="numeric"
                  placeholderTextColor={theme.textMuted}
                />
              </View>
              <View style={{ flex: 1, minWidth: 160 }}>
                <Text style={styles.inputLabel}>Fornecedor (Opcional)</Text>
                <TextInput
                  style={styles.input}
                  value={expFornecedor}
                  onChangeText={setExpFornecedor}
                  placeholder="Ex: Auto Peças Campinas"
                  placeholderTextColor={theme.textMuted}
                />
              </View>
            </View>

            <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 10 }}>
              <View style={{ flexDirection: 'row', gap: 8, flexWrap: 'wrap', alignItems: 'center' }}>
                {[
                  { key: 'pago', label: '✅ Já Pago' },
                  { key: 'pendente', label: '⏳ A Pagar' },
                ].map((st) => (
                  <TouchableOpacity
                    key={st.key}
                    style={[
                      styles.filterPill,
                      expStatus === st.key && {
                        backgroundColor: st.key === 'pago' ? theme.success : theme.warning,
                        borderColor: st.key === 'pago' ? theme.success : theme.warning,
                      },
                    ]}
                    onPress={() => setExpStatus(st.key)}
                  >
                    <Text
                      style={[
                        styles.filterPillText,
                        expStatus === st.key && { color: '#fff', fontWeight: '800' },
                      ]}
                    >
                      {st.label}
                    </Text>
                  </TouchableOpacity>
                ))}

                <TouchableOpacity
                  style={[
                    styles.filterPill,
                    expSalvarFixa && {
                      backgroundColor: theme.primary,
                      borderColor: theme.primary,
                    },
                  ]}
                  onPress={() => setExpSalvarFixa((v) => !v)}
                >
                  <Text
                    style={[
                      styles.filterPillText,
                      expSalvarFixa && { color: '#fff', fontWeight: '800' },
                    ]}
                  >
                    {expSalvarFixa ? '✓ Salvar como Despesa Fixa' : '🔁 Repetir Todo Mês (Fixa)'}
                  </Text>
                </TouchableOpacity>

                {expSalvarFixa ? (
                  <View style={{ flexDirection: 'row', alignItems: 'center', gap: 4 }}>
                    <Text style={{ color: theme.textSecondary, fontSize: 12, fontWeight: '700' }}>
                      Dia Venc:
                    </Text>
                    <TextInput
                      style={[styles.input, { width: 56, marginBottom: 0, paddingVertical: 6, textAlign: 'center' }]}
                      value={expDiaVenc}
                      onChangeText={setExpDiaVenc}
                      keyboardType="numeric"
                      placeholder="10"
                    />
                  </View>
                ) : null}
              </View>

              <TouchableOpacity
                style={styles.primaryBtn}
                onPress={handleAddExpense}
                disabled={savingExpense}
              >
                <Text style={styles.primaryBtnText}>
                  {savingExpense ? 'Salvando...' : '+ Registrar Gasto'}
                </Text>
              </TouchableOpacity>
            </View>
          </View>

          {/* Resumo por Categoria */}
          {expensesByCategory.length > 0 ? (
            <View style={styles.sectionBox}>
              <Text style={styles.sectionTitle}>
                📊 Distribuição de Gastos em {periodLabel} (Total: R$ {formatBRL(financeMetrics.totalExpenses)})
              </Text>
              <View style={{ gap: 8, marginTop: 6 }}>
                {expensesByCategory.map(([cat, sum]) => {
                  const pct = Math.min(
                    100,
                    Math.round((sum / Math.max(financeMetrics.totalExpenses, 1)) * 100)
                  );
                  return (
                    <View key={cat} style={{ gap: 4 }}>
                      <View style={{ flexDirection: 'row', justifyContent: 'space-between' }}>
                        <Text style={{ color: theme.text, fontSize: 13, fontWeight: '700' }}>
                          {cat}
                        </Text>
                        <Text style={{ color: theme.danger, fontSize: 13, fontWeight: '800' }}>
                          R$ {formatBRL(sum)} ({pct}%)
                        </Text>
                      </View>
                      <View style={{ height: 7, backgroundColor: theme.cardAlt, borderRadius: 4, overflow: 'hidden' }}>
                        <View
                          style={{
                            width: `${pct}%`,
                            height: '100%',
                            backgroundColor: theme.danger,
                          }}
                        />
                      </View>
                    </View>
                  );
                })}
              </View>
            </View>
          ) : null}

          {/* Filtro e Lista de Gastos */}
          <ScrollView horizontal showsHorizontalScrollIndicator={false}>
            <View style={{ flexDirection: 'row', gap: 6 }}>
              {['Todas', ...EXPENSE_CATEGORIES].map((cat) => {
                const active = expenseCategoryFilter === cat;
                return (
                  <TouchableOpacity
                    key={cat}
                    style={[styles.filterPill, active && styles.filterPillActive]}
                    onPress={() => setExpenseCategoryFilter(cat)}
                  >
                    <Text style={[styles.filterPillText, active && { color: '#fff' }]}>{cat}</Text>
                  </TouchableOpacity>
                );
              })}
            </View>
          </ScrollView>

          {filteredExpenses.length === 0 ? (
            <View style={styles.emptyCard}>
              <Text style={styles.emptyText}>Nenhum gasto registrado neste período.</Text>
            </View>
          ) : (
            <View style={{ gap: 8 }}>
              {filteredExpenses.map((exp) => {
                const isPaid = exp.statusPagamento === 'pago';
                return (
                  <View key={exp.id} style={styles.rowCard}>
                    <View style={{ flex: 1, gap: 3 }}>
                      <View style={{ flexDirection: 'row', gap: 8, alignItems: 'center', flexWrap: 'wrap' }}>
                        <Text style={styles.ssTitle}>{exp.descricao}</Text>
                        {exp.isFixa ? (
                          <View style={[styles.badge, { backgroundColor: theme.primarySoft }]}>
                            <Text style={[styles.badgeText, { color: theme.primary }]}>
                              🔁 Fixa Mensal
                            </Text>
                          </View>
                        ) : null}
                        <View style={[styles.badge, { backgroundColor: theme.cardAlt }]}>
                          <Text style={[styles.badgeText, { color: theme.textSecondary }]}>
                            {exp.categoria}
                          </Text>
                        </View>
                      </View>
                      <Text style={styles.metaText}>
                        📅 {new Date(exp.data).toLocaleDateString('pt-BR')}
                        {exp.fornecedor ? ` • Fornecedor: ${exp.fornecedor}` : ''}
                      </Text>
                    </View>

                    <View style={styles.rightActions}>
                      <Text style={[styles.moneyText, { color: theme.danger }]}>
                        - R$ {formatBRL(exp.valor)}
                      </Text>
                      <View style={{ flexDirection: 'row', gap: 8, alignItems: 'center' }}>
                        <TouchableOpacity
                          style={[
                            styles.actionBtn,
                            {
                              backgroundColor: isPaid ? theme.successSoft : theme.warningSoft,
                              borderColor: isPaid ? theme.success : theme.warning,
                            },
                          ]}
                          onPress={() => handleToggleExpensePaid(exp)}
                        >
                          <Text
                            style={{
                              fontSize: 11,
                              fontWeight: '800',
                              color: isPaid ? theme.success : theme.warning,
                            }}
                          >
                            {isPaid ? '✅ Pago' : '⏳ Pendente (Marcar Pago)'}
                          </Text>
                        </TouchableOpacity>

                        <TouchableOpacity onPress={() => handleDeleteExpense(exp)}>
                          <Text style={{ color: theme.danger, fontSize: 12, fontWeight: '700' }}>
                            Excluir
                          </Text>
                        </TouchableOpacity>
                      </View>
                    </View>
                  </View>
                );
              })}
            </View>
          )}
        </View>
      ) : null}

      {/* ===================================================================== */}
      {/* ABA 3 / PORTAL DO CONTADOR: EMISSÃO DE DANFE & FILTROS POR ETAPA      */}
      {/* ===================================================================== */}
      {(!showCompanyFinance || subTab === 'danfe') ? (
        <View style={{ gap: 16 }}>
          {/* Certificado Digital — exibido APENAS se o cargo tiver permissão ativa */}
          {canAccessCertificate && certInfo ? (
            <View style={styles.certBanner}>
              <View style={{ flex: 1, minWidth: 220 }}>
                <Text style={{ color: theme.text, fontWeight: '800', fontSize: 14 }}>
                  🔐 Certificado Digital Disponível: {certInfo.fileName}
                </Text>
                <Text style={styles.metaText}>
                  {certInfo.razaoSocial} {certInfo.cnpjEmpresa ? `• CNPJ ${certInfo.cnpjEmpresa}` : ''}
                  {certInfo.validUntil ? ` • Validade: ${certInfo.validUntil}` : ''}
                </Text>
                {certInfo.hasPassword ? (
                  <TouchableOpacity onPress={() => setShowCertPassword((v) => !v)} style={{ marginTop: 4 }}>
                    <Text style={{ color: theme.primary, fontSize: 12, fontWeight: '700' }}>
                      {showCertPassword
                        ? `🔑 Senha: ${certInfo.certPassword} (toque p/ ocultar)`
                        : '🔑 Mostrar senha do Certificado Digital'}
                    </Text>
                  </TouchableOpacity>
                ) : null}
              </View>
              <TouchableOpacity style={styles.primaryBtn} onPress={handleDownloadCertificate}>
                <Text style={styles.primaryBtnText}>⬇️ Baixar Certificado (.pfx)</Text>
              </TouchableOpacity>
            </View>
          ) : null}

          {/* Ações Rápidas para Emissão de DANFE */}
          <View style={styles.actionsToolbar}>
            <TouchableOpacity style={styles.primaryBtn} onPress={handleOpenDanfeDiscrimination}>
              <Text style={styles.primaryBtnText}>
                📋 Gerar Texto p/ Discriminação DANFE ({financeMetrics.liberatedForDanfeCount} liberado(s))
              </Text>
            </TouchableOpacity>

            <TouchableOpacity style={styles.secondaryBtn} onPress={handleExportCSV}>
              <Text style={styles.secondaryBtnText}>📊 Exportar Planilha CSV / Excel</Text>
            </TouchableOpacity>
          </View>

          {showCompanyFinance ? (
            <AnalyticsCharts
              services={services}
              selectedMonth={selectedMonth}
              selectedYear={selectedYear}
            />
          ) : null}

          {/* Filtros por Etapa do Fluxo no Financeiro / Contador */}
          <ScrollView horizontal showsHorizontalScrollIndicator={false}>
            <View style={{ flexDirection: 'row', gap: 8 }}>
              {[
                { key: 'all', label: isAccountant ? '📋 Todos p/ Contabilidade' : '📋 Todas as Etapas' },
                ...WORKFLOW_STEPS.filter((st) =>
                  isAccountant
                    ? ['liberado_faturamento', 'com_contador', 'nota_emitida', 'concluido_enviado'].includes(st.key)
                    : true
                ).map((st) => ({
                  key: st.key,
                  label: `${st.icon} ${st.shortLabel}`,
                })),
              ].map((f) => {
                const active = workflowFilter === f.key;
                return (
                  <TouchableOpacity
                    key={f.key}
                    style={[styles.filterPill, active && styles.filterPillActive]}
                    onPress={() => setWorkflowFilter(f.key)}
                  >
                    <Text style={[styles.filterPillText, active && { color: '#fff' }]}>
                      {f.label}
                    </Text>
                  </TouchableOpacity>
                );
              })}
            </View>
          </ScrollView>

          {danfeServicesList.length === 0 ? (
            <View style={styles.emptyCard}>
              <Text style={styles.emptyText}>
                Nenhum serviço encontrado nesta etapa para o período selecionado.
              </Text>
            </View>
          ) : (
            <View style={{ gap: 10 }}>
              {danfeServicesList.map((item) => {
                const wfMeta = getWorkflowMeta(item);
                const nfCount = Array.isArray(item.notasFiscais) ? item.notasFiscais.length : 0;
                return (
                  <View key={item.id} style={styles.rowCard}>
                    <View style={{ flex: 1, minWidth: 220, gap: 4 }}>
                      <View style={{ flexDirection: 'row', gap: 8, alignItems: 'center', flexWrap: 'wrap' }}>
                        <Text style={styles.ssTitle}>SS #{item.ss || item.ordem}</Text>
                        <View style={[styles.badge, { backgroundColor: theme.primarySoft }]}>
                          <Text style={[styles.badgeText, { color: theme.primary }]}>
                            {wfMeta.icon} {item.status}
                          </Text>
                        </View>
                        {item.nfEmitida ? (
                          <View style={[styles.badge, { backgroundColor: theme.successSoft }]}>
                            <Text style={[styles.badgeText, { color: theme.success }]}>
                              🧾 NF {item.numeroNf ? `#${item.numeroNf}` : 'Emitida'}
                            </Text>
                          </View>
                        ) : null}
                      </View>

                      <Text style={styles.metaText}>
                        Chassi: <Text style={{ fontWeight: '700', color: theme.text }}>{item.chassi}</Text>
                        {item.placa ? ` • Placa: ${item.placa}` : ''} •{' '}
                        {new Date(item.data).toLocaleDateString('pt-BR')}
                      </Text>

                      {item.cliente ? (
                        <Text style={styles.metaText}>
                          🏢 {item.cliente} {item.cnpjCliente ? `(${item.cnpjCliente})` : ''}
                        </Text>
                      ) : null}

                      {item.servicoRealizado || item.descricao ? (
                        <Text style={[styles.metaText, { color: theme.text }]}>
                          🔧 {item.servicoRealizado || item.descricao}
                        </Text>
                      ) : null}
                    </View>

                    <View style={styles.rightActions}>
                      <Text style={styles.moneyText}>
                        {Number(item.valor) > 0 ? `R$ ${formatBRL(item.valor)}` : 'Valor pendente'}
                      </Text>

                      <TouchableOpacity
                        style={[
                          styles.actionBtn,
                          {
                            backgroundColor: nfCount > 0 ? theme.successSoft : theme.primary,
                            borderColor: nfCount > 0 ? theme.success : theme.primary,
                          },
                        ]}
                        onPress={() => setInvoiceModalService(item)}
                      >
                        <Text
                          style={{
                            fontSize: 12,
                            fontWeight: '800',
                            color: nfCount > 0 ? theme.success : '#fff',
                          }}
                        >
                          {nfCount > 0
                            ? `📄 ${nfCount} NF Anexa (Ver / Substituir)`
                            : '🧾 Em Faturamento / Anexar NF'}
                        </Text>
                      </TouchableOpacity>
                    </View>
                  </View>
                );
              })}
            </View>
          )}
        </View>
      ) : null}

      {/* Modal: Discriminação pronta para copiar para DANFE */}
      <Modal
        visible={Boolean(danfeTextModal)}
        transparent
        animationType="fade"
        onRequestClose={() => setDanfeTextModal('')}
      >
        <View style={styles.modalOverlay}>
          <View style={[styles.modalCard, { maxWidth: 600 }]}>
            <Text style={styles.sectionTitle}>📋 Discriminação dos Serviços p/ DANFE</Text>
            <Text style={styles.sectionSub}>
              Copie o texto abaixo e cole no sistema emissor de NFS-e da prefeitura:
            </Text>
            <TextInput
              style={[styles.input, { minHeight: 190, textAlignVertical: 'top', marginTop: 8 }]}
              value={danfeTextModal}
              onChangeText={setDanfeTextModal}
              multiline
            />
            <View style={{ flexDirection: 'row', gap: 10, marginTop: 12, justifyContent: 'flex-end' }}>
              {Platform.OS === 'web' && typeof navigator !== 'undefined' && navigator.clipboard ? (
                <TouchableOpacity
                  style={styles.primaryBtn}
                  onPress={() => {
                    navigator.clipboard.writeText(danfeTextModal);
                    notify('Copiado', 'Discriminação copiada para a área de transferência!');
                  }}
                >
                  <Text style={styles.primaryBtnText}>📋 Copiar Texto</Text>
                </TouchableOpacity>
              ) : null}
              <TouchableOpacity style={styles.secondaryBtn} onPress={() => setDanfeTextModal('')}>
                <Text style={styles.secondaryBtnText}>Fechar</Text>
              </TouchableOpacity>
            </View>
          </View>
        </View>
      </Modal>

      {/* Modal Seletor de Mês/Ano */}
      <Modal
        visible={showMonthModal}
        transparent
        animationType="fade"
        onRequestClose={() => setShowMonthModal(false)}
      >
        <View style={styles.modalOverlay}>
          <View style={styles.modalCard}>
            <Text style={styles.sectionTitle}>Selecionar Período</Text>
            <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginVertical: 10 }}>
              <TouchableOpacity style={styles.secondaryBtn} onPress={() => setSelectedYear((y) => y - 1)}>
                <Text style={styles.secondaryBtnText}>◀ {selectedYear - 1}</Text>
              </TouchableOpacity>
              <Text style={{ fontSize: 18, fontWeight: '800', color: theme.text }}>{selectedYear}</Text>
              <TouchableOpacity style={styles.secondaryBtn} onPress={() => setSelectedYear((y) => y + 1)}>
                <Text style={styles.secondaryBtnText}>{selectedYear + 1} ▶</Text>
              </TouchableOpacity>
            </View>
            <ScrollView style={{ maxHeight: 280 }}>
              {months.map((m) => (
                <TouchableOpacity
                  key={m.value}
                  style={[
                    styles.monthOption,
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
                      fontWeight: selectedMonth === m.value ? '800' : '600',
                    }}
                  >
                    {m.label}
                  </Text>
                </TouchableOpacity>
              ))}
            </ScrollView>
            <TouchableOpacity
              style={[styles.secondaryBtn, { marginTop: 10, alignItems: 'center' }]}
              onPress={() => setShowMonthModal(false)}
            >
              <Text style={styles.secondaryBtnText}>Fechar</Text>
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

      <BatchInvoiceImportModal
        visible={showBatchImport}
        existingServices={services}
        onClose={() => setShowBatchImport(false)}
        onImported={() => loadData()}
        theme={theme}
      />
    </ScrollView>
  );
}

function getStyles(theme, isDesktop) {
  return StyleSheet.create({
    screen: {
      flex: 1,
      backgroundColor: theme.bg,
    },
    content: {
      padding: isDesktop ? 26 : 16,
      paddingBottom: 48,
      maxWidth: 1280,
      width: '100%',
      alignSelf: 'center',
      gap: 16,
    },
    headerBar: {
      flexDirection: 'row',
      justifyContent: 'space-between',
      alignItems: 'flex-start',
      flexWrap: 'wrap',
      gap: 12,
    },
    pageTitle: {
      fontSize: isDesktop ? 23 : 19,
      fontWeight: '800',
      color: theme.text,
    },
    pageSub: {
      fontSize: 13,
      color: theme.textSecondary,
      marginTop: 3,
      lineHeight: 18,
    },
    importBatchBtn: {
      backgroundColor: theme.primarySoft,
      borderWidth: 1,
      borderColor: theme.primary,
      paddingHorizontal: 14,
      paddingVertical: 10,
      borderRadius: 10,
    },
    importBatchBtnText: {
      color: theme.primary,
      fontWeight: '800',
      fontSize: 13,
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
      fontWeight: '800',
      fontSize: 13,
    },
    subTabsRow: {
      flexDirection: 'row',
      flexWrap: 'wrap',
      gap: 8,
      backgroundColor: theme.card,
      padding: 6,
      borderRadius: 14,
      borderWidth: 1,
      borderColor: theme.border,
    },
    subTabBtn: {
      flex: isDesktop ? 0 : 1,
      minWidth: 150,
      paddingHorizontal: 16,
      paddingVertical: 10,
      borderRadius: 10,
      alignItems: 'center',
    },
    subTabBtnActive: {
      backgroundColor: theme.primary,
    },
    subTabText: {
      color: theme.textSecondary,
      fontWeight: '700',
      fontSize: 13,
    },
    subTabTextActive: {
      color: '#fff',
      fontWeight: '800',
    },
    kpiGrid: {
      flexDirection: 'row',
      flexWrap: 'wrap',
      gap: 12,
    },
    kpiCard: {
      flex: 1,
      minWidth: isDesktop ? 210 : 155,
      backgroundColor: theme.card,
      borderRadius: 14,
      padding: 15,
      borderWidth: 1,
      borderColor: theme.border,
      gap: 4,
    },
    kpiLabel: {
      fontSize: 12,
      fontWeight: '700',
      color: theme.textSecondary,
    },
    kpiValue: {
      fontSize: 20,
      fontWeight: '800',
    },
    kpiSub: {
      fontSize: 11,
      color: theme.textMuted,
    },
    filterPill: {
      backgroundColor: theme.card,
      borderWidth: 1,
      borderColor: theme.borderStrong,
      paddingHorizontal: 13,
      paddingVertical: 8,
      borderRadius: 999,
    },
    filterPillActive: {
      backgroundColor: theme.primary,
      borderColor: theme.primary,
    },
    filterPillText: {
      color: theme.textSecondary,
      fontSize: 12,
      fontWeight: '700',
    },
    rowCard: {
      backgroundColor: theme.card,
      borderWidth: 1,
      borderColor: theme.border,
      borderRadius: 14,
      padding: 15,
      flexDirection: 'row',
      justifyContent: 'space-between',
      alignItems: 'center',
      flexWrap: 'wrap',
      gap: 12,
    },
    ssTitle: {
      fontSize: 15,
      fontWeight: '800',
      color: theme.text,
    },
    metaText: {
      fontSize: 12,
      color: theme.textSecondary,
    },
    badge: {
      paddingHorizontal: 8,
      paddingVertical: 3,
      borderRadius: 6,
    },
    badgeText: {
      fontSize: 11,
      fontWeight: '800',
    },
    rightActions: {
      alignItems: isDesktop ? 'flex-end' : 'flex-start',
      gap: 6,
    },
    moneyText: {
      fontSize: 16,
      fontWeight: '800',
      color: theme.text,
    },
    actionBtn: {
      borderWidth: 1,
      paddingHorizontal: 12,
      paddingVertical: 8,
      borderRadius: 9,
    },
    sectionBox: {
      backgroundColor: theme.card,
      borderWidth: 1,
      borderColor: theme.border,
      borderRadius: 16,
      padding: 18,
      gap: 10,
    },
    sectionTitle: {
      fontSize: 16,
      fontWeight: '800',
      color: theme.text,
    },
    sectionSub: {
      fontSize: 12,
      color: theme.textSecondary,
    },
    formRow: {
      flexDirection: 'row',
      flexWrap: 'wrap',
      gap: 10,
    },
    inputLabel: {
      fontSize: 12,
      fontWeight: '700',
      color: theme.textSecondary,
      marginBottom: 4,
    },
    input: {
      backgroundColor: theme.inputBg,
      borderWidth: 1,
      borderColor: theme.border,
      borderRadius: 10,
      paddingHorizontal: 12,
      paddingVertical: 10,
      color: theme.text,
      fontSize: 14,
    },
    primaryBtn: {
      backgroundColor: theme.primary,
      paddingHorizontal: 16,
      paddingVertical: 11,
      borderRadius: 10,
      alignItems: 'center',
    },
    primaryBtnText: {
      color: '#fff',
      fontWeight: '800',
      fontSize: 13,
    },
    secondaryBtn: {
      backgroundColor: theme.card,
      borderWidth: 1,
      borderColor: theme.borderStrong,
      paddingHorizontal: 14,
      paddingVertical: 10,
      borderRadius: 10,
    },
    secondaryBtnText: {
      color: theme.text,
      fontWeight: '700',
      fontSize: 13,
    },
    certBanner: {
      backgroundColor: theme.card,
      borderWidth: 1,
      borderColor: theme.success,
      borderRadius: 14,
      padding: 16,
      flexDirection: 'row',
      justifyContent: 'space-between',
      alignItems: 'center',
      flexWrap: 'wrap',
      gap: 12,
    },
    actionsToolbar: {
      flexDirection: 'row',
      flexWrap: 'wrap',
      gap: 10,
    },
    emptyCard: {
      backgroundColor: theme.card,
      borderWidth: 1,
      borderColor: theme.border,
      borderRadius: 14,
      padding: 24,
      alignItems: 'center',
    },
    emptyText: {
      color: theme.textMuted,
      fontSize: 13,
      textAlign: 'center',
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
      borderRadius: 16,
      padding: 20,
      borderWidth: 1,
      borderColor: theme.border,
    },
    monthOption: {
      paddingVertical: 11,
      paddingHorizontal: 14,
      borderRadius: 8,
      marginBottom: 4,
    },
  });
}
