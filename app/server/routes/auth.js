const crypto = require('crypto');
const express = require('express');
const bcrypt = require('bcryptjs');
const { store, getDbStatus } = require('../config/db');
const { signToken, requireAuth } = require('../middleware/auth');

const router = express.Router();

const DEMO_ROLES = {
  admin: {
    name: 'Visualização: Administrador (Sistema)',
    email: 'preview.admin@krr.local',
    role: 'admin',
  },
  owner: {
    name: 'Visualização: Dono / Resp. Empresa',
    email: 'preview.owner@krr.local',
    role: 'owner',
  },
  fiscal: {
    name: 'Visualização: Responsável Fiscal',
    email: 'preview.fiscal@krr.local',
    role: 'fiscal',
  },
  manager: {
    name: 'Visualização: Chefe da Reforma',
    email: 'preview.manager@krr.local',
    role: 'manager',
  },
  assistant: {
    name: 'Visualização: Assistente da Reforma',
    email: 'preview.assistant@krr.local',
    role: 'assistant',
  },
  accountant: {
    name: 'Visualização: Contador (DANFE)',
    email: 'preview.accountant@krr.local',
    role: 'accountant',
  },
};

router.post('/login', async (req, res) => {
  try {
    const { email, password } = req.body || {};
    if (!email || !password) {
      return res.status(400).json({ error: 'Informe e-mail e senha.' });
    }

    const user = await store.findUserByEmail(email);
    if (!user) {
      return res.status(401).json({ error: 'E-mail ou senha incorretos.' });
    }

    if (!user.active) {
      return res
        .status(403)
        .json({ error: 'Este acesso está desativado. Contate o administrador.' });
    }

    const valid = await bcrypt.compare(String(password), user.passwordHash);
    if (!valid) {
      return res.status(401).json({ error: 'E-mail ou senha incorretos.' });
    }

    const settings = await store.getSettings();
    const token = signToken(user);
    return res.json({
      token,
      user: {
        id: user.id,
        name: user.name,
        email: user.email,
        role: user.role,
      },
      settings,
      dbStatus: user.role === 'admin' ? getDbStatus() : null,
    });
  } catch (err) {
    return res.status(500).json({ error: 'Erro interno no login: ' + err.message });
  }
});

// Login rápido temporário por cargo para testar e visualizar a tela de cada perfil
router.post('/demo-role', async (req, res) => {
  try {
    if (String(process.env.DISABLE_DEMO_LOGIN || '').toLowerCase() === 'true') {
      return res.status(403).json({ error: 'O modo de visualização rápida está desativado.' });
    }

    const { role } = req.body || {};
    const preset = DEMO_ROLES[role];
    if (!preset) {
      return res.status(400).json({ error: 'Cargo de visualização inválido.' });
    }

    let user = await store.findUserByEmail(preset.email);
    if (!user) {
      const randomLockHash = await bcrypt.hash(crypto.randomBytes(24).toString('hex'), 8);
      user = await store.createUser({
        name: preset.name,
        email: preset.email,
        passwordHash: randomLockHash,
        role: preset.role,
        active: true,
        createdBy: 'demo_preview',
      });
    } else if (!user.active || user.role !== preset.role) {
      user = await store.updateUser(user.id, { active: true, role: preset.role, name: preset.name });
    }

    const settings = await store.getSettings();
    const token = signToken(user);
    return res.json({
      token,
      user: {
        id: user.id,
        name: user.name,
        email: user.email,
        role: user.role,
        isDemoPreview: true,
      },
      settings,
      dbStatus: user.role === 'admin' ? getDbStatus() : null,
    });
  } catch (err) {
    return res.status(500).json({ error: 'Erro ao iniciar visualização de cargo: ' + err.message });
  }
});

router.get('/me', requireAuth, async (req, res) => {
  const settings = await store.getSettings().catch(() => ({
    allowAccountantCertificate: false,
    defaultPaymentDays: 15,
  }));
  return res.json({
    user: req.user,
    settings,
    dbStatus: req.user.role === 'admin' ? getDbStatus() : null,
  });
});

router.put('/password', requireAuth, async (req, res) => {
  try {
    const { currentPassword, newPassword } = req.body || {};
    if (!currentPassword || !newPassword || String(newPassword).length < 6) {
      return res
        .status(400)
        .json({ error: 'Informe a senha atual e uma nova senha de pelo menos 6 caracteres.' });
    }

    const fullUser = await store.findUserById(req.user.id);
    if (!fullUser) {
      return res.status(404).json({ error: 'Usuário não encontrado.' });
    }

    const valid = await bcrypt.compare(String(currentPassword), fullUser.passwordHash);
    if (!valid) {
      return res.status(401).json({ error: 'Senha atual incorreta.' });
    }

    const passwordHash = await bcrypt.hash(String(newPassword), 10);
    await store.updateUser(req.user.id, { passwordHash });

    return res.json({ success: true, message: 'Senha alterada com sucesso!' });
  } catch (err) {
    return res.status(500).json({ error: 'Erro ao atualizar senha.' });
  }
});

module.exports = router;
