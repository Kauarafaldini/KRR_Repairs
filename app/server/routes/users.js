const express = require('express');
const bcrypt = require('bcryptjs');
const { store } = require('../config/db');
const { requireAuth, requireAdmin } = require('../middleware/auth');

const router = express.Router();

router.use(requireAuth, requireAdmin);

router.get('/team', async (_req, res) => {
  try {
    const list = await store.listUsers();
    return res.json(
      list.map((u) => ({
        id: u.id,
        name: u.name,
        email: u.email,
        role: u.role,
        active: u.active,
        createdAt: u.createdAt,
      }))
    );
  } catch (err) {
    return res.status(500).json({ error: 'Erro ao listar equipe.' });
  }
});

router.post('/team', async (req, res) => {
  try {
    const { name, email, password, role } = req.body || {};
    if (!name || !email || !password) {
      return res.status(400).json({ error: 'Preencha nome, e-mail e senha do usuário.' });
    }
    if (String(password).length < 6) {
      return res.status(400).json({ error: 'A senha deve ter no mínimo 6 caracteres.' });
    }

    const validRoles = ['admin', 'owner', 'fiscal', 'manager', 'assistant', 'accountant'];
    const assignedRole = validRoles.includes(role) ? role : 'accountant';

    const normalizedEmail = String(email).toLowerCase().trim();
    const existing = await store.findUserByEmail(normalizedEmail);
    if (existing) {
      return res.status(409).json({ error: 'Já existe um usuário cadastrado com este e-mail.' });
    }

    const passwordHash = await bcrypt.hash(String(password), 10);
    const created = await store.createUser({
      name: String(name).trim(),
      email: normalizedEmail,
      passwordHash,
      role: assignedRole,
      active: true,
      createdBy: req.user.email,
    });

    return res.status(201).json({
      id: created.id,
      name: created.name,
      email: created.email,
      role: created.role,
      active: created.active,
      createdAt: created.createdAt,
    });
  } catch (err) {
    return res.status(500).json({ error: 'Erro ao criar usuário: ' + err.message });
  }
});

router.patch('/team/:id', async (req, res) => {
  try {
    const { id } = req.params;
    const { name, active, newPassword, role } = req.body || {};
    const updates = {};

    if (name !== undefined) updates.name = String(name).trim();
    if (active !== undefined) updates.active = Boolean(active);
    if (role && ['admin', 'owner', 'fiscal', 'manager', 'assistant', 'accountant'].includes(role)) {
      updates.role = role;
    }
    if (newPassword) {
      if (String(newPassword).length < 6) {
        return res.status(400).json({ error: 'A nova senha deve ter pelo menos 6 caracteres.' });
      }
      updates.passwordHash = await bcrypt.hash(String(newPassword), 10);
    }

    const target = await store.findUserById(id);
    if (!target) {
      return res.status(404).json({ error: 'Usuário não encontrado.' });
    }
    if (target.email === req.user.email) {
      if (updates.active === false) {
        return res.status(400).json({ error: 'Você não pode bloquear seu próprio acesso de administrador.' });
      }
      if (updates.role && updates.role !== 'admin') {
        return res.status(400).json({ error: 'Você não pode remover seu próprio cargo de administrador.' });
      }
    }

    const updated = await store.updateUser(id, updates);
    return res.json({
      id: updated.id,
      name: updated.name,
      email: updated.email,
      role: updated.role,
      active: updated.active,
    });
  } catch (err) {
    return res.status(500).json({ error: 'Erro ao atualizar usuário.' });
  }
});

router.delete('/team/:id', async (req, res) => {
  try {
    const target = await store.findUserById(req.params.id);
    if (!target) {
      return res.status(404).json({ error: 'Usuário não encontrado.' });
    }
    if (target.email === req.user.email) {
      return res.status(400).json({ error: 'Não é possível excluir o próprio usuário autenticado.' });
    }
    await store.deleteUser(req.params.id);
    return res.json({ success: true });
  } catch (err) {
    return res.status(500).json({ error: 'Erro ao remover usuário.' });
  }
});

router.get('/accountants', async (_req, res) => {
  try {
    const list = await store.listAccountants();
    return res.json(
      list.map((u) => ({
        id: u.id,
        name: u.name,
        email: u.email,
        role: u.role,
        active: u.active,
        createdAt: u.createdAt,
      }))
    );
  } catch (err) {
    return res.status(500).json({ error: 'Erro ao listar contadores.' });
  }
});

router.post('/accountants', async (req, res) => {
  try {
    const { name, email, password } = req.body || {};
    if (!name || !email || !password) {
      return res.status(400).json({ error: 'Preencha nome, e-mail e senha do contador.' });
    }
    if (String(password).length < 6) {
      return res.status(400).json({ error: 'A senha deve ter no mínimo 6 caracteres.' });
    }

    const normalizedEmail = String(email).toLowerCase().trim();
    const existing = await store.findUserByEmail(normalizedEmail);
    if (existing) {
      return res.status(409).json({ error: 'Já existe um usuário cadastrado com este e-mail.' });
    }

    const passwordHash = await bcrypt.hash(String(password), 10);
    const created = await store.createUser({
      name: String(name).trim(),
      email: normalizedEmail,
      passwordHash,
      role: 'accountant',
      active: true,
      createdBy: req.user.email,
    });

    return res.status(201).json({
      id: created.id,
      name: created.name,
      email: created.email,
      role: created.role,
      active: created.active,
      createdAt: created.createdAt,
    });
  } catch (err) {
    return res.status(500).json({ error: 'Erro ao criar acesso do contador: ' + err.message });
  }
});

router.patch('/accountants/:id', async (req, res) => {
  try {
    const { id } = req.params;
    const { name, active, newPassword } = req.body || {};
    const updates = {};

    if (name !== undefined) updates.name = String(name).trim();
    if (active !== undefined) updates.active = Boolean(active);
    if (newPassword) {
      if (String(newPassword).length < 6) {
        return res.status(400).json({ error: 'A nova senha deve ter pelo menos 6 caracteres.' });
      }
      updates.passwordHash = await bcrypt.hash(String(newPassword), 10);
    }

    const target = await store.findUserById(id);
    if (!target || target.role !== 'accountant') {
      return res.status(404).json({ error: 'Contador não encontrado.' });
    }

    const updated = await store.updateUser(id, updates);
    return res.json({
      id: updated.id,
      name: updated.name,
      email: updated.email,
      role: updated.role,
      active: updated.active,
    });
  } catch (err) {
    return res.status(500).json({ error: 'Erro ao atualizar contador.' });
  }
});

router.delete('/accountants/:id', async (req, res) => {
  try {
    const target = await store.findUserById(req.params.id);
    if (!target || target.role !== 'accountant') {
      return res.status(404).json({ error: 'Contador não encontrado.' });
    }
    await store.deleteUser(req.params.id);
    return res.json({ success: true });
  } catch (err) {
    return res.status(500).json({ error: 'Erro ao remover contador.' });
  }
});

module.exports = router;
