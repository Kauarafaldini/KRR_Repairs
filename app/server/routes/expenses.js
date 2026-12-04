const express = require('express');
const { store } = require('../config/db');
const { requireAuth, requireRole } = require('../middleware/auth');

const router = express.Router();

// Apenas o Dono / Responsável da Empresa ('owner') e o Admin ('admin') têm acesso aos Gastos/Financeiro da empresa
router.use(requireAuth, requireRole(['owner']));

function buildCompetencia(year, monthIndex) {
  const yyyy = String(year);
  const mm = String(monthIndex + 1).padStart(2, '0');
  return `${yyyy}-${mm}`;
}

// ============================================================================
// DESPESAS FIXAS MENSAIS RECORRENTES (Modelos & Geração Automática s/ Duplicar)
// ============================================================================
router.get('/fixed', async (_req, res) => {
  try {
    const settings = await store.getSettings();
    return res.json(Array.isArray(settings.fixedExpenses) ? settings.fixedExpenses : []);
  } catch (err) {
    return res.status(500).json({ error: 'Erro ao carregar modelos de despesas fixas.' });
  }
});

router.post('/fixed', async (req, res) => {
  try {
    const { descricao, categoria, valor, diaVencimento, fornecedor } = req.body || {};
    const cleanDesc = String(descricao || '').trim();
    if (!cleanDesc) {
      return res.status(400).json({ error: 'Informe a descrição da despesa fixa.' });
    }

    const numVal = Number(valor);
    if (Number.isNaN(numVal) || numVal <= 0) {
      return res.status(400).json({ error: 'Informe um valor mensal válido maior que zero.' });
    }

    const dia = Math.min(31, Math.max(1, Number(diaVencimento) || 10));
    const settings = await store.getSettings();
    const current = Array.isArray(settings.fixedExpenses) ? [...settings.fixedExpenses] : [];

    const newItem = {
      id: `fix-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      descricao: cleanDesc,
      categoria: String(categoria || 'Impostos / Contabilidade').trim(),
      valor: numVal,
      diaVencimento: dia,
      fornecedor: String(fornecedor || '').trim(),
      ativo: true,
    };

    const actor = req.user.name ? `${req.user.name} (${req.user.email})` : req.user.email;
    const updated = await store.updateSettings({
      fixedExpenses: [...current, newItem],
      updatedBy: actor,
    });

    return res.status(201).json({
      item: newItem,
      fixedExpenses: updated.fixedExpenses,
    });
  } catch (err) {
    return res.status(500).json({ error: 'Erro ao salvar despesa fixa: ' + err.message });
  }
});

router.patch('/fixed/:id', async (req, res) => {
  try {
    const targetId = String(req.params.id);
    const { descricao, categoria, valor, diaVencimento, fornecedor, ativo } = req.body || {};

    const settings = await store.getSettings();
    const current = Array.isArray(settings.fixedExpenses) ? [...settings.fixedExpenses] : [];
    const idx = current.findIndex((item) => String(item.id) === targetId);
    if (idx === -1) {
      return res.status(404).json({ error: 'Despesa fixa não encontrada.' });
    }

    if (descricao !== undefined && String(descricao).trim()) {
      current[idx].descricao = String(descricao).trim();
    }
    if (categoria !== undefined) {
      current[idx].categoria = String(categoria || 'Impostos / Contabilidade').trim();
    }
    if (valor !== undefined) {
      current[idx].valor = Math.max(0, Number(valor) || 0);
    }
    if (diaVencimento !== undefined) {
      current[idx].diaVencimento = Math.min(31, Math.max(1, Number(diaVencimento) || 10));
    }
    if (fornecedor !== undefined) {
      current[idx].fornecedor = String(fornecedor || '').trim();
    }
    if (ativo !== undefined) {
      current[idx].ativo = Boolean(ativo);
    }

    const actor = req.user.name ? `${req.user.name} (${req.user.email})` : req.user.email;
    const updated = await store.updateSettings({
      fixedExpenses: current,
      updatedBy: actor,
    });

    return res.json({
      item: current[idx],
      fixedExpenses: updated.fixedExpenses,
    });
  } catch (err) {
    return res.status(500).json({ error: 'Erro ao atualizar despesa fixa.' });
  }
});

router.delete('/fixed/:id', async (req, res) => {
  try {
    const targetId = String(req.params.id);
    const settings = await store.getSettings();
    const current = Array.isArray(settings.fixedExpenses) ? [...settings.fixedExpenses] : [];
    const filtered = current.filter((item) => String(item.id) !== targetId);

    if (filtered.length === current.length) {
      return res.status(404).json({ error: 'Despesa fixa não encontrada.' });
    }

    const actor = req.user.name ? `${req.user.name} (${req.user.email})` : req.user.email;
    const updated = await store.updateSettings({
      fixedExpenses: filtered,
      updatedBy: actor,
    });

    return res.json({
      success: true,
      fixedExpenses: updated.fixedExpenses,
    });
  } catch (err) {
    return res.status(500).json({ error: 'Erro ao remover despesa fixa.' });
  }
});

// Lança todas as despesas fixas ativas para o mês/ano informado sem duplicar lançamentos existentes
router.post('/generate-fixed', async (req, res) => {
  try {
    const now = new Date();
    const rawMonth = req.body?.month;
    const rawYear = req.body?.year;

    const targetMonth =
      rawMonth !== undefined && rawMonth !== null && Number(rawMonth) >= 0 && Number(rawMonth) <= 11
        ? Number(rawMonth)
        : now.getMonth();
    const targetYear =
      rawYear !== undefined && rawYear !== null && Number(rawYear) >= 2000 && Number(rawYear) <= 2100
        ? Number(rawYear)
        : now.getFullYear();

    const competenciaMes = buildCompetencia(targetYear, targetMonth);
    const settings = await store.getSettings();
    const templates = (settings.fixedExpenses || []).filter((t) => t.ativo !== false && Number(t.valor) > 0);

    if (templates.length === 0) {
      return res.status(400).json({
        error: 'Nenhuma despesa fixa mensal ativa cadastrada. Cadastre suas despesas fixas primeiro.',
      });
    }

    const existingExpenses = await store.listExpenses();
    const maxDayInMonth = new Date(targetYear, targetMonth + 1, 0).getDate();
    const actor = req.user.name ? `${req.user.name} (${req.user.email})` : req.user.email;

    const created = [];
    let skippedCount = 0;

    for (const tpl of templates) {
      const alreadyExists = existingExpenses.some((exp) => {
        if (exp.competenciaMes === competenciaMes && exp.fixedTemplateId === tpl.id) {
          return true;
        }
        // Proteção extra por descrição na mesma competência
        const expDate = exp.data ? new Date(exp.data) : null;
        const sameMonthYear =
          expDate &&
          !Number.isNaN(expDate.getTime()) &&
          expDate.getUTCFullYear() === targetYear &&
          expDate.getUTCMonth() === targetMonth;
        return (
          Boolean(exp.isFixa) &&
          sameMonthYear &&
          String(exp.descricao || '').toLowerCase() === String(tpl.descricao || '').toLowerCase()
        );
      });

      if (alreadyExists) {
        skippedCount += 1;
        continue;
      }

      const clampedDay = Math.min(maxDayInMonth, Math.max(1, Number(tpl.diaVencimento) || 10));
      const dueIso = `${targetYear}-${String(targetMonth + 1).padStart(2, '0')}-${String(
        clampedDay
      ).padStart(2, '0')}T12:00:00.000Z`;

      const exp = await store.createExpense({
        descricao: tpl.descricao,
        categoria: tpl.categoria || 'Impostos / Contabilidade',
        valor: tpl.valor,
        data: dueIso,
        statusPagamento: 'pendente',
        fornecedor: tpl.fornecedor || '',
        observacao: `Despesa fixa mensal (Venc. dia ${clampedDay} — Comp. ${String(
          targetMonth + 1
        ).padStart(2, '0')}/${targetYear})`,
        isFixa: true,
        fixedTemplateId: tpl.id,
        competenciaMes,
        createdBy: actor,
      });
      created.push(exp);
    }

    return res.status(201).json({
      competenciaMes,
      createdCount: created.length,
      skippedCount,
      created,
    });
  } catch (err) {
    return res.status(500).json({ error: 'Erro ao gerar despesas fixas do mês: ' + err.message });
  }
});

// ============================================================================
// GASTOS REGULARES DA EMPRESA
// ============================================================================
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
    const {
      descricao,
      categoria,
      valor,
      data,
      statusPagamento,
      fornecedor,
      observacao,
      salvarComoFixa,
      diaVencimento,
    } = req.body || {};

    if (!descricao || !String(descricao).trim()) {
      return res.status(400).json({ error: 'Informe a descrição do gasto.' });
    }
    const numVal = Number(valor);
    if (Number.isNaN(numVal) || numVal <= 0) {
      return res.status(400).json({ error: 'Informe um valor válido maior que zero.' });
    }

    const actor = req.user.name ? `${req.user.name} (${req.user.email})` : req.user.email;
    let fixedTemplateId = '';
    let competenciaMes = '';
    const isFixa = Boolean(salvarComoFixa || req.body?.isFixa);

    if (salvarComoFixa) {
      const settings = await store.getSettings();
      const currentFixed = Array.isArray(settings.fixedExpenses) ? [...settings.fixedExpenses] : [];
      const parsedRef = data ? new Date(data) : new Date();
      const fallbackDay = !Number.isNaN(parsedRef.getTime()) ? parsedRef.getDate() : 10;
      const dueDay = Math.min(31, Math.max(1, Number(diaVencimento) || fallbackDay));

      const existingTpl = currentFixed.find(
        (t) => String(t.descricao || '').toLowerCase() === String(descricao).trim().toLowerCase()
      );
      if (existingTpl) {
        fixedTemplateId = existingTpl.id;
      } else {
        fixedTemplateId = `fix-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
        currentFixed.push({
          id: fixedTemplateId,
          descricao: String(descricao).trim(),
          categoria: String(categoria || 'Impostos / Contabilidade').trim(),
          valor: numVal,
          diaVencimento: dueDay,
          fornecedor: String(fornecedor || '').trim(),
          ativo: true,
        });
        await store.updateSettings({ fixedExpenses: currentFixed, updatedBy: actor });
      }
    }

    const created = await store.createExpense({
      descricao,
      categoria: categoria || 'Peças / Insumos',
      valor: numVal,
      data: data || new Date(),
      statusPagamento: statusPagamento || 'pago',
      fornecedor,
      observacao,
      isFixa,
      fixedTemplateId,
      competenciaMes,
      createdBy: actor,
    });

    if (isFixa && !created.competenciaMes && created.data) {
      const d = new Date(created.data);
      if (!Number.isNaN(d.getTime())) {
        competenciaMes = buildCompetencia(d.getUTCFullYear(), d.getUTCMonth());
        await store.updateExpense(created.id, { competenciaMes });
        created.competenciaMes = competenciaMes;
      }
    }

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
