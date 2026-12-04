const express = require('express');
const { store } = require('../config/db');
const { requireAuth, requireRole } = require('../middleware/auth');
const { compressBase64Image, compressPhotosArray } = require('../utils/imageProcessor');

const router = express.Router();

router.use(requireAuth);

const DAY_MS = 24 * 60 * 60 * 1000;

const STATUS_LABEL_MAP = {
  em_servico: 'Em Serviço',
  finalizado_aguardando_liberacao: 'Finalizado (Aguardando Liberação)',
  liberado_faturamento: 'Liberado para Faturamento',
  com_contador: 'Em Faturamento / Com Contador',
  nota_emitida: 'Nota Emitida (Aguardando Envio)',
  concluido_enviado: 'Concluído / Enviado',
};

// Permissões granulares por cargo em cada etapa do Workflow
const WORKFLOW_PERMISSIONS_BY_ROLE = {
  admin: [
    'em_servico',
    'finalizado_aguardando_liberacao',
    'liberado_faturamento',
    'com_contador',
    'nota_emitida',
    'concluido_enviado',
  ],
  owner: [
    'em_servico',
    'finalizado_aguardando_liberacao',
    'liberado_faturamento',
    'com_contador',
    'nota_emitida',
    'concluido_enviado',
  ],
  manager: [
    'em_servico',
    'finalizado_aguardando_liberacao',
    'liberado_faturamento',
  ],
  assistant: [
    'em_servico',
    'finalizado_aguardando_liberacao',
    'liberado_faturamento',
  ],
  accountant: ['com_contador', 'nota_emitida'],
  fiscal: ['liberado_faturamento', 'nota_emitida', 'concluido_enviado'],
};

function canSetWorkflowStage(role, stage) {
  const allowed = WORKFLOW_PERMISSIONS_BY_ROLE[role] || [];
  return allowed.includes(stage);
}

// Parser seguro que aceita DD/MM/AAAA, AAAA-MM-DD ou ISO sem gerar Invalid Date nem voltar 1 dia no fuso BR
function parseSafeDate(val, fallback = new Date()) {
  if (!val) return fallback;
  if (val instanceof Date && !Number.isNaN(val.getTime())) return val;
  const s = String(val).trim();
  const brMatch = s.match(/^(\d{1,2})[\/\-](\d{1,2})[\/\-](\d{4})$/);
  if (brMatch) {
    const [, dd, mm, yyyy] = brMatch;
    const d = new Date(`${yyyy}-${mm.padStart(2, '0')}-${dd.padStart(2, '0')}T12:00:00.000Z`);
    if (!Number.isNaN(d.getTime())) return d;
  }
  const isoDateOnly = s.match(/^(\d{4})[\/\-](\d{1,2})[\/\-](\d{1,2})$/);
  if (isoDateOnly) {
    const [, yyyy, mm, dd] = isoDateOnly;
    const d = new Date(`${yyyy}-${mm.padStart(2, '0')}-${dd.padStart(2, '0')}T12:00:00.000Z`);
    if (!Number.isNaN(d.getTime())) return d;
  }
  const parsed = new Date(s);
  return Number.isNaN(parsed.getTime()) ? fallback : parsed;
}

function appendHistory(existingHistory, { etapa, usuario, cargo, observacao }) {
  const list = Array.isArray(existingHistory) ? [...existingHistory] : [];
  list.unshift({
    etapa,
    statusLabel: STATUS_LABEL_MAP[etapa] || etapa,
    usuario,
    cargo,
    observacao: String(observacao || '').trim(),
    data: new Date(),
  });
  return list.slice(0, 30);
}

// 1. LISTAGEM LEVE (sem carregar fotos/PDFs base64 pesados em memória)
router.get('/', async (_req, res) => {
  try {
    const services = await store.listServices({ includeHeavyMedia: false });
    return res.json(services);
  } catch (err) {
    return res.status(500).json({ error: 'Erro ao buscar serviços.' });
  }
});

// 2. BUSCA DETALHADA DE UM SERVIÇO
router.get('/:id', async (req, res) => {
  try {
    const includeMedia = req.query.media === '1' || req.query.media === 'true';
    const svc = await store.findServiceById(req.params.id, { stripMedia: !includeMedia });
    if (!svc) {
      return res.status(404).json({ error: 'Serviço não encontrado.' });
    }
    return res.json(svc);
  } catch (err) {
    return res.status(500).json({ error: 'Erro ao carregar detalhes do serviço.' });
  }
});

// 3. FOTOS DO CAMINHÃO SOB DEMANDA
router.get('/:id/photos', async (req, res) => {
  try {
    const media = await store.getServicePhotos(req.params.id);
    if (!media) {
      return res.status(404).json({ error: 'Serviço não encontrado.' });
    }
    return res.json(media);
  } catch (err) {
    return res.status(500).json({ error: 'Erro ao carregar fotos do caminhão.' });
  }
});

// 4. ARQUIVO DA NOTA FISCAL SOB DEMANDA (JSON ou Download binário direto p/ Android & Web)
router.get('/:id/invoices/:invoiceId', async (req, res) => {
  try {
    const inv = await store.getServiceInvoiceFile(req.params.id, req.params.invoiceId);
    if (!inv || !inv.urlArquivo) {
      return res.status(404).json({ error: 'Arquivo da Nota Fiscal não encontrado.' });
    }

    if (req.query.download === '1') {
      const raw = String(inv.urlArquivo);
      const cleanBase64 = raw.includes('base64,') ? raw.split('base64,')[1] : raw;
      const buf = Buffer.from(cleanBase64, 'base64');
      const mime = inv.tipoArquivo || 'application/pdf';
      const safeName = encodeURIComponent(
        inv.nomeArquivo || `NF_${inv.numeroNf || 'DANFE'}.pdf`
      );
      res.setHeader('Content-Type', mime);
      res.setHeader('Content-Disposition', `attachment; filename="${safeName}"`);
      return res.send(buf);
    }

    return res.json(inv);
  } catch (err) {
    return res.status(500).json({ error: 'Erro ao obter arquivo da Nota Fiscal.' });
  }
});

// 5. CRIAR ORDEM DE SERVIÇO (Admin, Dono, Chefe, Assistente e Fiscal)
router.post('/', requireRole(['owner', 'manager', 'assistant', 'fiscal']), async (req, res) => {
  try {
    const body = req.body || {};
    const ss = String(body.ss || body.ordem || '').trim();
    const chassi = String(body.chassi || '').trim();

    if (!chassi || !ss) {
      return res.status(400).json({ error: 'Os campos Chassi e SS (Ordem) são obrigatórios.' });
    }

    const requestedWorkflow = body.workflowStatus || 'em_servico';
    const workflowStatus = canSetWorkflowStage(req.user.role, requestedWorkflow)
      ? requestedWorkflow
      : 'em_servico';

    const hasValue =
      body.valor !== undefined &&
      body.valor !== null &&
      String(body.valor).trim() !== '' &&
      Number(body.valor) > 0;

    const actor = req.user.name ? `${req.user.name} (${req.user.email})` : req.user.email;

    // Compressão automática das fotos do caminhão e preview via sharp no servidor
    const compressedPhotos = Array.isArray(body.fotosCaminhao)
      ? await compressPhotosArray(body.fotosCaminhao)
      : [];
    const compressedPreview = body.fotoPreview
      ? await compressBase64Image(body.fotoPreview, { maxWidth: 640, quality: 68 })
      : '';

    const created = await store.createService({
      ...body,
      ss,
      ordem: ss,
      chassi,
      fotoPreview: compressedPreview,
      fotosCaminhao: compressedPhotos,
      valor: hasValue ? Number(body.valor) : 0,
      valorPendente: body.valorPendente !== undefined ? Boolean(body.valorPendente) : !hasValue,
      workflowStatus,
      status: STATUS_LABEL_MAP[workflowStatus] || 'Em Serviço',
      liberadoPor: workflowStatus === 'liberado_faturamento' ? actor : '',
      dataLiberacao: workflowStatus === 'liberado_faturamento' ? new Date() : null,
      historicoFluxo: [
        {
          etapa: workflowStatus,
          statusLabel: STATUS_LABEL_MAP[workflowStatus] || 'Em Serviço',
          usuario: actor,
          cargo: req.user.role,
          observacao: 'Cadastro inicial do serviço',
          data: new Date(),
        },
      ],
      createdBy: req.user.email,
    });

    return res.status(201).json(created);
  } catch (err) {
    return res.status(500).json({ error: 'Erro ao salvar serviço: ' + err.message });
  }
});

// 6. IMPORTAÇÃO EM LOTE / NOTAS ANTIGAS JÁ EMITIDAS
router.post('/import-invoice', requireRole(['owner', 'fiscal', 'accountant']), async (req, res) => {
  try {
    const body = req.body || {};
    const {
      serviceId,
      numeroNf,
      ss,
      chassi,
      placa,
      modelo,
      cliente,
      cnpjCliente,
      descricao,
      valor,
      dataEmissaoNf,
      pagamentoStatus,
      dataRecebimento,
      nomeArquivo,
      tipoArquivo,
      urlArquivo,
      observacao,
    } = body;

    if (!urlArquivo) {
      return res.status(400).json({ error: 'Envie o arquivo (PDF, imagem ou XML) da Nota Fiscal.' });
    }

    const actor = req.user.name ? `${req.user.name} (${req.user.email})` : req.user.email;
    const emissaoDate = parseSafeDate(dataEmissaoNf, new Date());
    const previsaoDate = new Date(emissaoDate.getTime() + 15 * DAY_MS);
    const numVal = Math.max(0, Number(valor) || 0);
    // Somente Admin e Dono ('owner') podem marcar pagamento como 'recebido' na importação
    const canMarkPaid = req.user.role === 'admin' || req.user.role === 'owner';
    const isPaid = canMarkPaid && pagamentoStatus === 'recebido';

    const optimizedInvoiceUrl =
      String(tipoArquivo || '').startsWith('image/') || String(urlArquivo).startsWith('data:image/')
        ? await compressBase64Image(urlArquivo, { maxWidth: 1600, quality: 78 })
        : urlArquivo;

    const newInvoice = {
      id: `nf-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      numeroNf: String(numeroNf || '').trim(),
      nomeArquivo: String(nomeArquivo || `NF-${numeroNf || Date.now()}`).trim(),
      tipoArquivo: tipoArquivo || 'application/pdf',
      urlArquivo: optimizedInvoiceUrl,
      valorNf: numVal,
      observacao: String(observacao || 'Importação de nota já emitida').trim(),
      enviadoPor: actor,
      enviadoEm: emissaoDate,
    };

    // Caso 1: Vincular a uma SS já existente
    if (serviceId) {
      const existingSvc = await store.findServiceById(serviceId, { stripMedia: false });
      if (!existingSvc) {
        return res.status(404).json({ error: 'Serviço selecionado para vínculo não encontrado.' });
      }
      const updatedInvoices = [
        newInvoice,
        ...(Array.isArray(existingSvc.notasFiscais) ? existingSvc.notasFiscais : []),
      ];
      const finalVal = numVal > 0 ? numVal : Number(existingSvc.valor) || 0;

      const updated = await store.updateService(serviceId, {
        notasFiscais: updatedInvoices,
        nfEmitida: true,
        numeroNf: newInvoice.numeroNf || existingSvc.numeroNf,
        dataEmissaoNf: emissaoDate,
        valor: finalVal,
        valorPendente: finalVal <= 0,
        pagamentoStatus: isPaid ? 'recebido' : 'a_receber',
        dataPrevisaoRecebimento: previsaoDate,
        dataRecebimento: isPaid ? parseSafeDate(dataRecebimento, previsaoDate) : null,
        workflowStatus: existingSvc.workflowStatus === 'concluido_enviado' ? 'concluido_enviado' : 'nota_emitida',
        status:
          existingSvc.workflowStatus === 'concluido_enviado'
            ? 'Concluído / Enviado'
            : 'Nota Emitida (Aguardando Envio)',
        historicoFluxo: appendHistory(existingSvc.historicoFluxo, {
          etapa: 'nota_emitida',
          usuario: actor,
          cargo: req.user.role,
          observacao: `NF #${newInvoice.numeroNf || 'S/N'} importada e vinculada`,
        }),
      });
      return res.status(201).json(updated);
    }

    // Caso 2: Criar registro de serviço histórico já com a nota fiscal anexada
    const cleanNf = String(numeroNf || '').trim();
    const finalSs = String(ss || (cleanNf ? `NF-${cleanNf}` : `HIST-${Date.now().toString().slice(-5)}`)).trim();
    const finalChassi = String(chassi || placa || `NF-${cleanNf || 'AVULSA'}`).trim();

    const created = await store.createService({
      ss: finalSs,
      ordem: finalSs,
      chassi: finalChassi,
      placa: String(placa || '').toUpperCase().trim(),
      modelo: String(modelo || '').trim(),
      cliente: String(cliente || '').trim(),
      cnpjCliente: String(cnpjCliente || '').trim(),
      descricao: String(descricao || observacao || 'Serviço importado via Nota Fiscal emitida').trim(),
      servicoRealizado: String(descricao || observacao || 'Serviço importado via Nota Fiscal emitida').trim(),
      valor: numVal,
      valorPendente: numVal <= 0,
      workflowStatus: isPaid ? 'concluido_enviado' : 'nota_emitida',
      status: isPaid ? 'Concluído / Enviado' : 'Nota Emitida (Aguardando Envio)',
      notasFiscais: [newInvoice],
      nfEmitida: true,
      numeroNf: cleanNf,
      dataEmissaoNf: emissaoDate,
      pagamentoStatus: isPaid ? 'recebido' : 'a_receber',
      dataPrevisaoRecebimento: previsaoDate,
      dataRecebimento: isPaid ? parseSafeDate(dataRecebimento, previsaoDate) : null,
      data: emissaoDate,
      origemCadastro: 'importacao_lote',
      historicoFluxo: [
        {
          etapa: isPaid ? 'concluido_enviado' : 'nota_emitida',
          statusLabel: isPaid ? 'Concluído / Enviado' : 'Nota Emitida (Aguardando Envio)',
          usuario: actor,
          cargo: req.user.role,
          observacao: `Importação de Nota Fiscal já emitida (${newInvoice.nomeArquivo})`,
          data: new Date(),
        },
      ],
      createdBy: req.user.email,
    });

    return res.status(201).json(created);
  } catch (err) {
    return res.status(500).json({ error: 'Erro ao importar nota fiscal: ' + err.message });
  }
});

// 7. ATUALIZAR DADOS DA SS (Whitelist estrita p/ evitar Mass Assignment em campos financeiros/fiscais)
router.put('/:id', requireRole(['owner', 'manager', 'assistant', 'fiscal']), async (req, res) => {
  try {
    const body = req.body || {};
    const ALLOWED_FIELDS = [
      'ss',
      'ordem',
      'chassi',
      'placa',
      'modelo',
      'vin',
      'cliente',
      'cnpjCliente',
      'descricao',
      'servicoRealizado',
      'valor',
      'fotosCaminhao',
      'workflowStatus',
    ];

    const updates = {};
    for (const key of ALLOWED_FIELDS) {
      if (body[key] !== undefined) {
        updates[key] = body[key];
      }
    }

    // Se enviou workflowStatus na edição, valida se o cargo tem permissão
    if (updates.workflowStatus) {
      if (!canSetWorkflowStage(req.user.role, updates.workflowStatus)) {
        return res.status(403).json({
          error: `Seu cargo não tem permissão para definir a etapa '${STATUS_LABEL_MAP[updates.workflowStatus] || updates.workflowStatus}'.`,
        });
      }
      updates.status = STATUS_LABEL_MAP[updates.workflowStatus] || updates.status;
      if (updates.workflowStatus === 'liberado_faturamento') {
        updates.liberadoPor = req.user.name ? `${req.user.name} (${req.user.email})` : req.user.email;
        updates.dataLiberacao = new Date();
      }
    }

    // Não sobrescreve fotosCaminhao com array sem URL caso venha da listagem leve; comprime novas fotos via sharp
    if (Array.isArray(updates.fotosCaminhao)) {
      const hasMissingUrl = updates.fotosCaminhao.some((f) => !f.url);
      if (hasMissingUrl) {
        delete updates.fotosCaminhao;
      } else {
        updates.fotosCaminhao = await compressPhotosArray(updates.fotosCaminhao);
      }
    }

    if (updates.valor !== undefined) {
      const parsedVal = Number(updates.valor) || 0;
      updates.valor = parsedVal;
      updates.valorPendente = parsedVal <= 0;
    }

    const updated = await store.updateService(req.params.id, updates);
    if (!updated) {
      return res.status(404).json({ error: 'Serviço não encontrado.' });
    }
    return res.json(updated);
  } catch (err) {
    return res.status(500).json({ error: 'Erro ao atualizar serviço.' });
  }
});

router.patch('/:id/value', requireRole(['owner', 'manager', 'assistant', 'fiscal']), async (req, res) => {
  try {
    const numVal = Number(req.body?.valor);
    if (Number.isNaN(numVal) || numVal < 0) {
      return res.status(400).json({ error: 'Informe um valor numérico válido.' });
    }

    const updates = {
      valor: numVal,
      valorPendente: numVal <= 0,
    };
    if (req.body?.workflowStatus && canSetWorkflowStage(req.user.role, req.body.workflowStatus)) {
      updates.workflowStatus = req.body.workflowStatus;
      updates.status = STATUS_LABEL_MAP[req.body.workflowStatus];
    }

    const updated = await store.updateService(req.params.id, updates);
    if (!updated) {
      return res.status(404).json({ error: 'Serviço não encontrado.' });
    }
    return res.json(updated);
  } catch (err) {
    return res.status(500).json({ error: 'Erro ao definir valor do serviço.' });
  }
});

router.patch('/:id/photos', requireRole(['owner', 'manager', 'assistant', 'fiscal']), async (req, res) => {
  try {
    const rawPhotos = Array.isArray(req.body?.fotosCaminhao) ? req.body.fotosCaminhao : [];
    const fotosCaminhao = await compressPhotosArray(rawPhotos);
    const updated = await store.updateService(req.params.id, { fotosCaminhao }, { stripMedia: false });
    if (!updated) {
      return res.status(404).json({ error: 'Serviço não encontrado.' });
    }
    return res.json(updated);
  } catch (err) {
    return res.status(500).json({ error: 'Erro ao salvar fotos do caminhão.' });
  }
});

// 8. ALTERAÇÃO DE ETAPA DO WORKFLOW COM PERMISSÕES GRANULARES POR CARGO
router.patch('/:id/workflow', async (req, res) => {
  try {
    const { workflowStatus, observacao } = req.body || {};
    const valid = Object.keys(STATUS_LABEL_MAP);

    if (!valid.includes(workflowStatus)) {
      return res.status(400).json({ error: 'Status de fluxo inválido.' });
    }

    if (!canSetWorkflowStage(req.user.role, workflowStatus)) {
      return res.status(403).json({
        error: `Permissão negada: seu perfil (${req.user.role}) não pode alterar o serviço para '${STATUS_LABEL_MAP[workflowStatus]}'.`,
      });
    }

    const current = await store.findServiceById(req.params.id, { stripMedia: true });
    if (!current) {
      return res.status(404).json({ error: 'Serviço não encontrado.' });
    }

    const actor = req.user.name ? `${req.user.name} (${req.user.email})` : req.user.email;
    const updates = {
      workflowStatus,
      status: STATUS_LABEL_MAP[workflowStatus] || workflowStatus,
      historicoFluxo: appendHistory(current.historicoFluxo, {
        etapa: workflowStatus,
        usuario: actor,
        cargo: req.user.role,
        observacao,
      }),
    };

    if (workflowStatus === 'liberado_faturamento') {
      updates.liberadoPor = actor;
      updates.dataLiberacao = new Date();
    }

    if (workflowStatus === 'concluido_enviado') {
      updates.enviadoResponsavelPor = actor;
      updates.dataEnvioResponsavel = new Date();
    }

    const updated = await store.updateService(req.params.id, updates);
    return res.json(updated);
  } catch (err) {
    return res.status(500).json({ error: 'Erro ao atualizar fluxo do serviço: ' + err.message });
  }
});

// 9. UPLOAD / SUBSTITUIÇÃO DE NOTA FISCAL (Dono, Contador, Fiscal e Admin)
router.post('/:id/invoices', requireRole(['owner', 'accountant', 'fiscal']), async (req, res) => {
  try {
    const {
      numeroNf,
      nomeArquivo,
      tipoArquivo,
      urlArquivo,
      valorNf,
      observacao,
      dataEmissaoNf,
      replaceInvoiceId,
    } = req.body || {};

    if (!urlArquivo) {
      return res.status(400).json({ error: 'O arquivo ou imagem da Nota Fiscal é obrigatório.' });
    }

    const service = await store.findServiceById(req.params.id, { stripMedia: false });
    if (!service) {
      return res.status(404).json({ error: 'Serviço não encontrado.' });
    }

    const actor = req.user.name ? `${req.user.name} (${req.user.email})` : req.user.email;
    const emissaoDate = parseSafeDate(dataEmissaoNf, new Date());
    const previsaoDate = new Date(emissaoDate.getTime() + 15 * DAY_MS);

    let existingInvoices = Array.isArray(service.notasFiscais) ? [...service.notasFiscais] : [];
    if (replaceInvoiceId) {
      existingInvoices = existingInvoices.filter((inv) => inv.id !== replaceInvoiceId);
    }

    const optimizedInvoiceUrl =
      String(tipoArquivo || '').startsWith('image/') || String(urlArquivo).startsWith('data:image/')
        ? await compressBase64Image(urlArquivo, { maxWidth: 1600, quality: 78 })
        : urlArquivo;

    const newInvoice = {
      id: `nf-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      numeroNf: String(numeroNf || '').trim(),
      nomeArquivo: String(nomeArquivo || `NF-${Date.now()}`).trim(),
      tipoArquivo: tipoArquivo || 'application/pdf',
      urlArquivo: optimizedInvoiceUrl,
      valorNf: Number(valorNf) || service.valor || 0,
      observacao: String(observacao || '').trim(),
      enviadoPor: actor,
      enviadoEm: emissaoDate,
    };

    const updatedList = [newInvoice, ...existingInvoices];
    const nextValor =
      (!service.valor || Number(service.valor) <= 0) && newInvoice.valorNf > 0
        ? newInvoice.valorNf
        : service.valor;

    const updates = {
      notasFiscais: updatedList,
      nfEmitida: true,
      numeroNf: newInvoice.numeroNf || service.numeroNf,
      dataEmissaoNf: emissaoDate,
      valor: nextValor,
      valorPendente: Number(nextValor || 0) <= 0,
      pagamentoStatus: service.pagamentoStatus === 'recebido' ? 'recebido' : 'a_receber',
      // Se substituiu a nota fiscal ou ainda não tinha previsão, recalcula D+15 pela emissão da nova NF
      dataPrevisaoRecebimento: replaceInvoiceId
        ? previsaoDate
        : service.dataPrevisaoRecebimento || previsaoDate,
      workflowStatus:
        service.workflowStatus === 'concluido_enviado' ? 'concluido_enviado' : 'nota_emitida',
      status:
        service.workflowStatus === 'concluido_enviado'
          ? 'Concluído / Enviado'
          : 'Nota Emitida (Aguardando Envio)',
      historicoFluxo: appendHistory(service.historicoFluxo, {
        etapa: 'nota_emitida',
        usuario: actor,
        cargo: req.user.role,
        observacao: `${replaceInvoiceId ? 'Substituiu' : 'Anexou'} NF #${newInvoice.numeroNf || 'S/N'}`,
      }),
    };

    const updated = await store.updateService(req.params.id, updates);
    return res.status(201).json(updated);
  } catch (err) {
    return res.status(500).json({ error: 'Erro ao anexar nota fiscal: ' + err.message });
  }
});

// 10. REMOVER NOTA FISCAL ANEXADA (Dono, Fiscal, Admin e Contador antes da conclusão)
router.delete('/:id/invoices/:invoiceId', requireRole(['owner', 'accountant', 'fiscal']), async (req, res) => {
  try {
    const service = await store.findServiceById(req.params.id, { stripMedia: false });
    if (!service) {
      return res.status(404).json({ error: 'Serviço não encontrado.' });
    }

    if (
      req.user.role === 'accountant' &&
      (service.workflowStatus === 'concluido_enviado' || service.pagamentoStatus === 'recebido')
    ) {
      return res.status(403).json({
        error: 'Esta nota já foi concluída/liquidada pela empresa e só pode ser removida pelo Administrador.',
      });
    }

    const existingInvoices = Array.isArray(service.notasFiscais) ? service.notasFiscais : [];
    const filtered = existingInvoices.filter((inv) => inv.id !== req.params.invoiceId);

    const updates = {
      notasFiscais: filtered,
      nfEmitida: filtered.length > 0,
    };
    if (filtered.length === 0) {
      updates.numeroNf = '';
      updates.dataEmissaoNf = null;
      updates.dataPrevisaoRecebimento = null;
      updates.pagamentoStatus = 'aguardando_nf';
      updates.workflowStatus = 'com_contador';
      updates.status = 'Em Faturamento / Com Contador';
    }

    const updated = await store.updateService(req.params.id, updates);
    return res.json(updated);
  } catch (err) {
    return res.status(500).json({ error: 'Erro ao remover nota fiscal: ' + err.message });
  }
});

// 11. ATUALIZAÇÃO DE STATUS FISCAL (Dono, Contador, Fiscal e Admin)
router.patch('/:id/nf', requireRole(['owner', 'accountant', 'fiscal']), async (req, res) => {
  try {
    const { nfEmitida, numeroNf, dataEmissaoNf, workflowStatus } = req.body || {};
    const emissaoDate = nfEmitida ? parseSafeDate(dataEmissaoNf, new Date()) : null;

    const updates = {
      nfEmitida: Boolean(nfEmitida),
      numeroNf: String(numeroNf || '').trim(),
      dataEmissaoNf: emissaoDate,
      dataPrevisaoRecebimento: emissaoDate
        ? new Date(emissaoDate.getTime() + 15 * DAY_MS)
        : null,
      pagamentoStatus: nfEmitida ? 'a_receber' : 'aguardando_nf',
    };

    if (workflowStatus && canSetWorkflowStage(req.user.role, workflowStatus)) {
      updates.workflowStatus = workflowStatus;
      updates.status = STATUS_LABEL_MAP[workflowStatus] || workflowStatus;
    } else if (nfEmitida) {
      updates.status = 'Nota Emitida (Aguardando Envio)';
      updates.workflowStatus = 'nota_emitida';
    }

    const updated = await store.updateService(req.params.id, updates);
    if (!updated) {
      return res.status(404).json({ error: 'Serviço não encontrado.' });
    }
    return res.json(updated);
  } catch (err) {
    return res.status(500).json({ error: 'Erro ao atualizar status fiscal do serviço.' });
  }
});

// 12. CONTROLE DE RECEBIMENTO FINANCEIRO D+15 (Exclusivo Dono da Empresa 'owner' e Admin)
router.patch('/:id/payment', requireRole(['owner']), async (req, res) => {
  try {
    const { pagamentoStatus, dataPrevisaoRecebimento, dataRecebimento, observacaoPagamento } =
      req.body || {};

    const updates = {};
    if (pagamentoStatus && ['aguardando_nf', 'a_receber', 'recebido'].includes(pagamentoStatus)) {
      updates.pagamentoStatus = pagamentoStatus;
      if (pagamentoStatus === 'recebido') {
        updates.dataRecebimento = parseSafeDate(dataRecebimento, new Date());
      } else {
        updates.dataRecebimento = null;
      }
    }
    if (dataPrevisaoRecebimento !== undefined) {
      updates.dataPrevisaoRecebimento = dataPrevisaoRecebimento
        ? parseSafeDate(dataPrevisaoRecebimento, null)
        : null;
    }
    if (observacaoPagamento !== undefined) {
      updates.observacaoPagamento = String(observacaoPagamento || '').trim();
    }

    const updated = await store.updateService(req.params.id, updates);
    if (!updated) {
      return res.status(404).json({ error: 'Serviço não encontrado.' });
    }
    return res.json(updated);
  } catch (err) {
    return res.status(500).json({ error: 'Erro ao atualizar recebimento financeiro.' });
  }
});

// 13. EXCLUIR SERVIÇO (Apenas Admin, Dono e Chefe)
router.delete('/:id', requireRole(['owner', 'manager']), async (req, res) => {
  try {
    const ok = await store.deleteService(req.params.id);
    if (!ok) {
      return res.status(404).json({ error: 'Serviço não encontrado.' });
    }
    return res.json({ success: true });
  } catch (err) {
    return res.status(500).json({ error: 'Erro ao excluir serviço.' });
  }
});

module.exports = router;
