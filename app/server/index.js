const { createApiApp, initDatabase } = require('./app');

const PORT = Number(process.env.PORT) || 4000;

async function start() {
  await initDatabase();
  const app = createApiApp();
  app.listen(PORT, () => {
    console.log(`[KRR API] Servidor rodando em http://localhost:${PORT}`);
  });
}

start().catch((err) => {
  console.error('[KRR API] Erro fatal ao iniciar servidor:', err);
  process.exit(1);
});
