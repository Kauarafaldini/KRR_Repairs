const express = require('express');
const bcrypt = require('bcryptjs');
const { store, getDbStatus } = require('../config/db');
const { signToken, requireAuth } = require('../middleware/auth');

const router = express.Router();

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

    const token = signToken(user);
    return res.json({
      token,
      user: {
        id: user.id,
        name: user.name,
        email: user.email,
        role: user.role,
      },
      dbStatus: getDbStatus(),
    });
  } catch (err) {
    return res.status(500).json({ error: 'Erro interno no login: ' + err.message });
  }
});

router.get('/me', requireAuth, async (req, res) => {
  return res.json({
    user: req.user,
    dbStatus: getDbStatus(),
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
