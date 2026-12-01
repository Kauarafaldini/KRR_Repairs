const express = require('express');
const { store } = require('../config/db');
const { requireAuth, requireRole } = require('../middleware/auth');

const router = express.Router();

// Apenas o Responsável da Empresa ('fiscal') e o Admin/Dono ('admin') têm acesso aos Gastos/Financeiro da empresa
router.use(requireAuth, requireRole(['fiscal']));

router.get('/', async (_req, res) => {
  try {
    const list = await store.listExpenses();
    return res.json(list);
  } catch (err) {
    return res.status(500).json({ error: 'Erro ao carregar gastos da empresa.' });
  }
});

router.post('/', async (req, res) => {
  try {
    const { descricao, categoria, valor, data, statusPagamento, fornecedor, observacao } =
      req.body || {};

    if (!descricao || !String(descricao).trim()) {
      return res.status(400).json({ error: 'Informe a descrição do gasto.' });
    }
    const numVal = Number(valor);
    if (Number.isNaN(numVal) || numVal <= 0) {
      return res.status(400).json({ error: 'Informe um valor válido maior que zero.' });
    }

    const created = await store.createExpense({
      descricao,
      categoria: categoria || 'Peças / Insumos',
      valor: numVal,
      data: data || new Date(),
      statusPagamento: statusPagamento || 'pago',
      fornecedor,
      observacao,
      createdBy: req.user.name ? `${req.user.name} (${req.user.email})` : req.user.email,
    });

    return res.status(201).json(created);
  } catch (err) {
    return res.status(500).json({ error: 'Erro ao registrar gasto: ' + err.message });
  }
});

router.patch('/:id', async (req, res) => {
  try {
    const updated = await store.updateExpense(req.params.id, req.body || {});
    if (!updated) {
      return res.status(404).json({ error: 'Gasto não encontrado.' });
    }
    return res.json(updated);
  } catch (err) {
    return res.status(500).json({ error: 'Erro ao atualizar gasto.' });
  }
});

router.delete('/:id', async (req, res) => {
  try {
    const ok = await store.deleteExpense(req.params.id);
    if (!ok) {
      return res.status(404).json({ error: 'Gasto não encontrado.' });
    }
    return res.json({ success: true });
  } catch (err) {
    return res.status(500).json({ error: 'Erro ao remover gasto.' });
  }
});

module.exports = router;
