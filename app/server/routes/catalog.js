const express = require('express');
const { store } = require('../config/db');
const { requireAuth, requireRole } = require('../middleware/auth');

const router = express.Router();

// Todos os cargos autenticados podem consultar o catálogo de serviços e preços padrão ao lançar SS
router.get('/', requireAuth, async (_req, res) => {
  try {
    const settings = await store.getSettings();
    const list = Array.isArray(settings.serviceCatalog) ? settings.serviceCatalog : [];
    return res.json(list);
  } catch (err) {
    return res.status(500).json({ error: 'Erro ao carregar catálogo de serviços.' });
  }
});

// Adicionar novo serviço ao catálogo (Dono da Empresa 'owner' e Admin 'admin')
router.post('/', requireAuth, requireRole(['owner']), async (req, res) => {
  try {
    const { nome, valorPadrao } = req.body || {};
    const cleanNome = String(nome || '').trim();
    if (!cleanNome) {
      return res.status(400).json({ error: 'Informe o nome do serviço.' });
    }

    const numVal = Math.max(0, Number(valorPadrao) || 0);
    const settings = await store.getSettings();
    const current = Array.isArray(settings.serviceCatalog) ? [...settings.serviceCatalog] : [];

    const exists = current.some(
      (item) => String(item.nome || '').toLowerCase() === cleanNome.toLowerCase()
    );
    if (exists) {
      return res.status(409).json({ error: 'Já existe um serviço cadastrado com este nome no catálogo.' });
    }

    const newItem = {
      id: `cat-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      nome: cleanNome,
      valorPadrao: numVal,
      ativo: true,
    };

    const nextCatalog = [...current, newItem];
    const actor = req.user.name ? `${req.user.name} (${req.user.email})` : req.user.email;
    const updated = await store.updateSettings({
      serviceCatalog: nextCatalog,
      updatedBy: actor,
    });

    return res.status(201).json({
      item: newItem,
      catalog: updated.serviceCatalog,
    });
  } catch (err) {
    return res.status(500).json({ error: 'Erro ao adicionar serviço ao catálogo: ' + err.message });
  }
});

// Editar preço padrão, nome ou status ativo de um serviço do catálogo
router.patch('/:id', requireAuth, requireRole(['owner']), async (req, res) => {
  try {
    const targetId = String(req.params.id);
    const { nome, valorPadrao, ativo } = req.body || {};

    const settings = await store.getSettings();
    const current = Array.isArray(settings.serviceCatalog) ? [...settings.serviceCatalog] : [];
    const idx = current.findIndex((item) => String(item.id) === targetId);
    if (idx === -1) {
      return res.status(404).json({ error: 'Serviço não encontrado no catálogo.' });
    }

    if (nome !== undefined) {
      const cleanNome = String(nome).trim();
      if (!cleanNome) {
        return res.status(400).json({ error: 'O nome do serviço não pode ficar vazio.' });
      }
      current[idx].nome = cleanNome;
    }
    if (valorPadrao !== undefined) {
      current[idx].valorPadrao = Math.max(0, Number(valorPadrao) || 0);
    }
    if (ativo !== undefined) {
      current[idx].ativo = Boolean(ativo);
    }

    const actor = req.user.name ? `${req.user.name} (${req.user.email})` : req.user.email;
    const updated = await store.updateSettings({
      serviceCatalog: current,
      updatedBy: actor,
    });

    return res.json({
      item: current[idx],
      catalog: updated.serviceCatalog,
    });
  } catch (err) {
    return res.status(500).json({ error: 'Erro ao atualizar item do catálogo.' });
  }
});

// Remover serviço do catálogo
router.delete('/:id', requireAuth, requireRole(['owner']), async (req, res) => {
  try {
    const targetId = String(req.params.id);
    const settings = await store.getSettings();
    const current = Array.isArray(settings.serviceCatalog) ? [...settings.serviceCatalog] : [];
    const filtered = current.filter((item) => String(item.id) !== targetId);

    if (filtered.length === current.length) {
      return res.status(404).json({ error: 'Serviço não encontrado no catálogo.' });
    }

    const actor = req.user.name ? `${req.user.name} (${req.user.email})` : req.user.email;
    const updated = await store.updateSettings({
      serviceCatalog: filtered,
      updatedBy: actor,
    });

    return res.json({
      success: true,
      catalog: updated.serviceCatalog,
    });
  } catch (err) {
    return res.status(500).json({ error: 'Erro ao remover serviço do catálogo.' });
  }
});

module.exports = router;
