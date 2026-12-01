const http = require('http');
const https = require('https');

// Blindagem global do processo Node para que erros assíncronos inesperados nunca derrubem o servidor
process.on('uncaughtException', (err) => {
  console.error('[KRR API] Exceção não tratada interceptada (servidor mantido ativo):', err?.stack || err);
});

process.on('unhandledRejection', (reason) => {
  console.error('[KRR API] Promise rejeitada interceptada (servidor mantido ativo):', reason);
});

const { createApiApp, initDatabase } = require('./app');

const PORT = Number(process.env.PORT) || 4000;

function startRenderKeepAlive(port) {
  const externalUrl = String(
    process.env.RENDER_EXTERNAL_URL || process.env.KEEP_ALIVE_URL || ''
  )
    .trim()
    .replace(/\/+$/, '');

  // Dispara ping periódico a cada 10 minutos (evita hibernação por inatividade no Render)
  const targetUrl = externalUrl ? `${externalUrl}/api/ping` : `http://127.0.0.1:${port}/api/ping`;
  if (!externalUrl && process.env.NODE_ENV !== 'production') return;

  const client = targetUrl.startsWith('https') ? https : http;
  const interval = setInterval(() => {
    try {
      const req = client.get(targetUrl, { timeout: 10000 }, (res) => {
        res.resume(); // consome stream sem alocar memória
      });
      req.on('timeout', () => req.destroy());
      req.on('error', () => {});
    } catch (_e) {
      // ignora silenciosamente falhas de rede no keep-alive
    }
  }, 10 * 60 * 1000);

  if (typeof interval.unref === 'function') {
    interval.unref();
  }
}

async function start() {
  const app = createApiApp();

  // Sobe a porta HTTP imediatamente em 0.0.0.0 (requisito do Load Balancer do Render)
  const server = app.listen(PORT, '0.0.0.0', () => {
    console.log(`[KRR API] Servidor estável rodando em 0.0.0.0:${PORT}`);
    startRenderKeepAlive(PORT);
  });

  // Evita erros 502 Bad Gateway intermitentes no Load Balancer do Render (timeout > 60s)
  server.keepAliveTimeout = 120000;
  server.headersTimeout = 121000;

  server.on('error', (err) => {
    console.error('[KRR API] Erro no socket HTTP:', err.message);
  });

  // Inicializa o banco de dados em background com reconexão automática
  initDatabase().catch((err) => {
    console.error('[KRR API] Aviso na inicialização do banco (tentará reconectar):', err.message);
  });
}

start().catch((err) => {
  console.error('[KRR API] Erro crítico no bootstrap:', err);
});
