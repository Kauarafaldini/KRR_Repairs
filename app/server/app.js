const path = require('path');
const express = require('express');
const cors = require('cors');
require('dotenv').config({ path: path.resolve(__dirname, '..', '.env') });

const { initDatabase, getDbStatus } = require('./config/db');
const authRoutes = require('./routes/auth');
const usersRoutes = require('./routes/users');
const servicesRoutes = require('./routes/services');
const certificatesRoutes = require('./routes/certificates');
const { router: ocrRoutes } = require('./routes/ocr');

function createApiApp() {
  const app = express();

  app.use(cors());
  app.use(express.json({ limit: '30mb' }));
  app.use(express.urlencoded({ extended: true, limit: '30mb' }));

  // Garante inicialização do banco antes de qualquer rota
  let dbReadyPromise = null;
  app.use(async (_req, _res, next) => {
    try {
      if (!dbReadyPromise) {
        dbReadyPromise = initDatabase();
      }
      await dbReadyPromise;
      next();
    } catch (err) {
      next(err);
    }
  });

  app.get('/api/health', (_req, res) => {
    res.json({
      status: 'ok',
      service: 'KRR Reparações API',
      db: getDbStatus(),
    });
  });

  app.use('/api/auth', authRoutes);
  app.use('/api/users', usersRoutes);
  app.use('/api/services', servicesRoutes);
  app.use('/api/certificates', certificatesRoutes);
  app.use('/api/ocr', ocrRoutes);

  // Serve o bundle web estático em produção (ex: Render) se a pasta dist existir
  const distPath = path.resolve(__dirname, '..', 'dist');
  const fs = require('fs');
  if (fs.existsSync(distPath)) {
    app.use(express.static(distPath));
    app.get('*', (req, res, next) => {
      if (req.path.startsWith('/api')) return next();
      res.sendFile(path.join(distPath, 'index.html'));
    });
  }

  return app;
}

module.exports = { createApiApp, initDatabase };
