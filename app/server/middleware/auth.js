const jwt = require('jsonwebtoken');
const { store } = require('../config/db');

function getJwtSecret() {
  return process.env.JWT_SECRET || 'krr_reparacoes_jwt_secret_2026_secure';
}

function signToken(user) {
  return jwt.sign(
    {
      sub: user.id || user._id,
      email: user.email,
      role: user.role,
      name: user.name,
    },
    getJwtSecret(),
    { expiresIn: '7d' }
  );
}

async function requireAuth(req, res, next) {
  try {
    const authHeader = req.headers.authorization || '';
    const token = authHeader.startsWith('Bearer ')
      ? authHeader.slice(7).trim()
      : req.query.token || '';

    if (!token) {
      return res.status(401).json({ error: 'Não autenticado. Faça login novamente.' });
    }

    const decoded = jwt.verify(token, getJwtSecret());
    const user = await store.findUserById(decoded.sub);

    if (!user || !user.active) {
      return res.status(401).json({ error: 'Usuário inválido ou desativado.' });
    }

    req.user = {
      id: user.id,
      name: user.name,
      email: user.email,
      role: user.role,
    };
    return next();
  } catch (err) {
    return res.status(401).json({ error: 'Sessão expirada ou inválida.' });
  }
}

function requireAdmin(req, res, next) {
  if (!req.user || req.user.role !== 'admin') {
    return res
      .status(403)
      .json({ error: 'Acesso restrito ao administrador do sistema.' });
  }
  return next();
}

module.exports = {
  signToken,
  requireAuth,
  requireAdmin,
};
