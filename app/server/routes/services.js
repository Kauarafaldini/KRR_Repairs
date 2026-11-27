const express = require('express');
const { store } = require('../config/db');
const { requireAuth, requireAdmin } = require('../middleware/auth');

const router = express.Router();

router.use(requireAuth);

router.get('/', async (_req, res) => {
  try {
    const services = await store.listServices();
    return res.json(services);
  } catch (err) {
    return res.status(500).json({ error: 'Erro ao buscar serviços.' });
  }
});

router.post('/', requireAdmin, async (req, res) => {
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
      createdBy: req.user.email,
    });

    return res.status(201).json(created);
  } catch (err) {
    return res.status(500).json({ error: 'Erro ao salvar serviço: ' + err.message });
  }
});

router.put('/:id', requireAdmin, async (req, res) => {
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

router.patch('/:id/value', requireAdmin, async (req, res) => {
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

router.patch('/:id/photos', requireAdmin, async (req, res) => {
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

// Tanto Admin quanto Contador podem marcar NF/DANFE como emitida!
router.patch('/:id/nf', async (req, res) => {
  try {
    const { nfEmitida, numeroNf, status } = req.body || {};
    const updates = {
      nfEmitida: Boolean(nfEmitida),
      numeroNf: String(numeroNf || '').trim(),
      dataEmissaoNf: nfEmitida ? new Date() : null,
    };
    if (status) {
      updates.status = status;
    } else if (nfEmitida) {
      updates.status = 'Lançado';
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

router.delete('/:id', requireAdmin, async (req, res) => {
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
