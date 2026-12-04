const fs = require('fs');
const path = require('path');
const express = require('express');
const cors = require('cors');
require('dotenv').config({ path: path.resolve(__dirname, '..', '.env') });

const { initDatabase, getDbStatus } = require('./config/db');
const authRoutes = require('./routes/auth');
const usersRoutes = require('./routes/users');
const servicesRoutes = require('./routes/services');
const certificatesRoutes = require('./routes/certificates');
const expensesRoutes = require('./routes/expenses');
const catalogRoutes = require('./routes/catalog');
const { router: ocrRoutes } = require('./routes/ocr');

function createApiApp() {
  const app = express();

  app.use(cors());
  app.use(express.json({ limit: '25mb' }));
  app.use(express.urlencoded({ extended: true, limit: '25mb' }));

  // Endpoint ultra-leve de keep-alive e health check do Render (responde em <2ms sem bloquear)
  app.get('/api/ping', (_req, res) => {
    res.status(200).json({
      ok: true,
      uptime: Math.round(process.uptime()),
      timestamp: new Date().toISOString(),
    });
  });

  // Garante inicialização e reconexão automática do banco para rotas da API
  app.use('/api', async (_req, _res, next) => {
    try {
      await initDatabase();
      next();
    } catch (err) {
      console.error('[API DB Middleware] Aviso:', err.message);
      next();
    }
  });

  app.get('/api/health', (_req, res) => {
    res.json({
      status: 'ok',
      service: 'KRR Reparações API',
      uptime: Math.round(process.uptime()),
      db: getDbStatus(),
    });
  });

  app.use('/api/auth', authRoutes);
  app.use('/api/users', usersRoutes);
  app.use('/api/services', servicesRoutes);
  app.use('/api/certificates', certificatesRoutes);
  app.use('/api/expenses', expensesRoutes);
  app.use('/api/catalog', catalogRoutes);
  app.use('/api/ocr', ocrRoutes);

  // Serve o bundle web estático em produção (Render) se a pasta dist existir
  const distPath = path.resolve(__dirname, '..', 'dist');
  if (fs.existsSync(distPath)) {
    app.use(express.static(distPath, { maxAge: '1h' }));
    app.get('*', (req, res, next) => {
      if (req.path.startsWith('/api')) return next();
      res.sendFile(path.join(distPath, 'index.html'));
    });
  }

  // Middleware global de tratamento de erros (nunca deixa requisição malformada derrubar o Express)
  app.use((err, _req, res, _next) => {
    if (err?.type === 'entity.too.large') {
      return res.status(413).json({
        error: 'O arquivo enviado excede o tamanho máximo permitido (25MB).',
      });
    }
    if (err instanceof SyntaxError && err.status === 400 && 'body' in err) {
      return res.status(400).json({ error: 'Formato JSON inválido na requisição.' });
    }
    console.error('[Express Error Handler]:', err?.message || err);
    if (!res.headersSent) {
      return res.status(err?.status || 500).json({
        error: err?.message || 'Erro interno no servidor.',
      });
    }
  });

  return app;
}

module.exports = { createApiApp, initDatabase };
