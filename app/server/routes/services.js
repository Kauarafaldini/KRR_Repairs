const express = require('express');
const { store } = require('../config/db');
const { requireAuth, requireRole } = require('../middleware/auth');

const router = express.Router();

router.use(requireAuth);

// Mapeamento amigável de status
const STATUS_LABEL_MAP = {
  em_servico: 'Em Serviço',
  finalizado_aguardando_liberacao: 'Finalizado (Aguardando Liberação)',
  liberado_faturamento: 'Liberado para Faturamento',
  com_contador: 'Em Faturamento / Com Contador',
  nota_emitida: 'Nota Emitida (Aguardando Envio)',
  concluido_enviado: 'Concluído / Enviado',
};

router.get('/', async (_req, res) => {
  try {
    const services = await store.listServices();
    return res.json(services);
  } catch (err) {
    return res.status(500).json({ error: 'Erro ao buscar serviços.' });
  }
});

// Admin, Chefe da Reforma (manager) e Assistente (assistant) podem abrir SS
router.post('/', requireRole(['manager', 'assistant']), async (req, res) => {
  try {
    const body = req.body || {};
    const ss = String(body.ss || body.ordem || '').trim();
    const chassi = String(body.chassi || '').trim();

    if (!chassi || !ss) {
      return res.status(400).json({ error: 'Os campos Chassi e SS (Ordem) são obrigatórios.' });
    }

    const hasValue =
      body.valor !== undefined && body.valor !== null && String(body.valor).trim() !== '' && Number(body.valor) > 0;

    const created = await store.createService({
      ...body,
      ss,
      ordem: ss,
      chassi,
      valor: hasValue ? Number(body.valor) : 0,
      valorPendente: body.valorPendente !== undefined ? Boolean(body.valorPendente) : !hasValue,
      status: body.status || 'Em Serviço',
      workflowStatus: body.workflowStatus || 'em_servico',
      createdBy: req.user.email,
    });

    return res.status(201).json(created);
  } catch (err) {
    return res.status(500).json({ error: 'Erro ao salvar serviço: ' + err.message });
  }
});

router.put('/:id', requireRole(['manager', 'assistant', 'fiscal']), async (req, res) => {
  try {
    const body = req.body || {};
    const updates = { ...body };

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

router.patch('/:id/value', requireRole(['manager', 'assistant', 'fiscal']), async (req, res) => {
  try {
    const numVal = Number(req.body?.valor);
    if (Number.isNaN(numVal) || numVal < 0) {
      return res.status(400).json({ error: 'Informe um valor numérico válido.' });
    }

    const updates = {
      valor: numVal,
      valorPendente: numVal <= 0,
    };
    if (req.body?.status) {
      updates.status = req.body.status;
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

router.patch('/:id/photos', requireRole(['manager', 'assistant']), async (req, res) => {
  try {
    const fotosCaminhao = Array.isArray(req.body?.fotosCaminhao) ? req.body.fotosCaminhao : [];
    const updated = await store.updateService(req.params.id, { fotosCaminhao });
    if (!updated) {
      return res.status(404).json({ error: 'Serviço não encontrado.' });
    }
    return res.json(updated);
  } catch (err) {
    return res.status(500).json({ error: 'Erro ao salvar fotos do caminhão.' });
  }
});

// ALTERAÇÃO DE ETAPA DO WORKFLOW (Tramitação entre Chefe, Contador e Fiscal)
router.patch('/:id/workflow', async (req, res) => {
  try {
    const { workflowStatus, observacao } = req.body || {};
    const valid = [
      'em_servico',
      'finalizado_aguardando_liberacao',
      'liberado_faturamento',
      'com_contador',
      'nota_emitida',
      'concluido_enviado',
    ];

    if (!valid.includes(workflowStatus)) {
      return res.status(400).json({ error: 'Status de fluxo inválido.' });
    }

    const updates = {
      workflowStatus,
      status: STATUS_LABEL_MAP[workflowStatus] || workflowStatus,
    };

    if (workflowStatus === 'liberado_faturamento') {
      updates.liberadoPor = req.user.name ? `${req.user.name} (${req.user.email})` : req.user.email;
      updates.dataLiberacao = new Date();
    }

    if (workflowStatus === 'concluido_enviado') {
      updates.enviadoResponsavelPor = req.user.name ? `${req.user.name} (${req.user.email})` : req.user.email;
      updates.dataEnvioResponsavel = new Date();
    }

    const updated = await store.updateService(req.params.id, updates);
    if (!updated) {
      return res.status(404).json({ error: 'Serviço não encontrado.' });
    }
    return res.json(updated);
  } catch (err) {
    return res.status(500).json({ error: 'Erro ao atualizar fluxo do serviço: ' + err.message });
  }
});

// UPLOAD / ANEXO DE NOTA FISCAL (DANFE / PDF / IMAGEM)
router.post('/:id/invoices', async (req, res) => {
  try {
    const { numeroNf, nomeArquivo, tipoArquivo, urlArquivo, valorNf, observacao } = req.body || {};
    if (!urlArquivo) {
      return res.status(400).json({ error: 'O arquivo ou imagem da Nota Fiscal é obrigatório.' });
    }

    const service = await store.findServiceById(req.params.id);
    if (!service) {
      return res.status(404).json({ error: 'Serviço não encontrado.' });
    }

    const existingInvoices = Array.isArray(service.notasFiscais) ? service.notasFiscais : [];
    const newInvoice = {
      id: `nf-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      numeroNf: String(numeroNf || '').trim(),
      nomeArquivo: String(nomeArquivo || `NF-${Date.now()}`).trim(),
      tipoArquivo: tipoArquivo || 'application/pdf',
      urlArquivo,
      valorNf: Number(valorNf) || service.valor || 0,
      observacao: String(observacao || '').trim(),
      enviadoPor: req.user.name ? `${req.user.name} (${req.user.email})` : req.user.email,
      enviadoEm: new Date(),
    };

    const updatedList = [newInvoice, ...existingInvoices];
    const updates = {
      notasFiscais: updatedList,
      nfEmitida: true,
      numeroNf: newInvoice.numeroNf || service.numeroNf,
      dataEmissaoNf: new Date(),
      workflowStatus: 'nota_emitida',
      status: 'Nota Emitida (Aguardando Envio)',
    };

    const updated = await store.updateService(req.params.id, updates);
    return res.status(201).json(updated);
  } catch (err) {
    return res.status(500).json({ error: 'Erro ao anexar nota fiscal: ' + err.message });
  }
});

// REMOVER NOTA FISCAL ANEXADA
router.delete('/:id/invoices/:invoiceId', async (req, res) => {
  try {
    const service = await store.findServiceById(req.params.id);
    if (!service) {
      return res.status(404).json({ error: 'Serviço não encontrado.' });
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
      updates.workflowStatus = 'com_contador';
      updates.status = 'Em Faturamento / Com Contador';
    }

    const updated = await store.updateService(req.params.id, updates);
    return res.json(updated);
  } catch (err) {
    return res.status(500).json({ error: 'Erro ao remover nota fiscal: ' + err.message });
  }
});

// ATUALIZAÇÃO RÁPIDA DE STATUS FISCAL
router.patch('/:id/nf', async (req, res) => {
  try {
    const { nfEmitida, numeroNf, status, workflowStatus } = req.body || {};
    const updates = {
      nfEmitida: Boolean(nfEmitida),
      numeroNf: String(numeroNf || '').trim(),
      dataEmissaoNf: nfEmitida ? new Date() : null,
    };
    if (workflowStatus) {
      updates.workflowStatus = workflowStatus;
      updates.status = STATUS_LABEL_MAP[workflowStatus] || workflowStatus;
    } else if (status) {
      updates.status = status;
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

router.delete('/:id', requireRole(['manager']), async (req, res) => {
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
