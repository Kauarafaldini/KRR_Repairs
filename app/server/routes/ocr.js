const fs = require('fs');
const path = require('path');
const express = require('express');
const Tesseract = require('tesseract.js');
const { requireAuth } = require('../middleware/auth');
const { parseSolicitacaoServico } = require('../../src/utils/ssParser');

let sharp = null;
try {
  sharp = require('sharp');
  // Limita memória nativa e threads no container de 512MB do Render para evitar OOM Kill
  sharp.cache(false);
  sharp.concurrency(1);
} catch (_e) {
  sharp = null;
}

const router = express.Router();
const TESSDATA_CACHE = path.resolve(__dirname, '..', 'data', 'tessdata');

let workerPromise = null;
let workerIdleTimer = null;

function scheduleWorkerCleanup() {
  if (workerIdleTimer) clearTimeout(workerIdleTimer);
  // Libera ~250MB de RAM WASM após 90s sem uso de OCR
  workerIdleTimer = setTimeout(async () => {
    const current = workerPromise;
    workerPromise = null;
    if (current) {
      try {
        const w = await current;
        await w.terminate();
      } catch (_err) {
        // ignora erro ao encerrar worker ocioso
      }
    }
  }, 90 * 1000);
  if (typeof workerIdleTimer.unref === 'function') {
    workerIdleTimer.unref();
  }
}

async function getOcrWorker() {
  if (!workerPromise) {
    if (!fs.existsSync(TESSDATA_CACHE)) {
      fs.mkdirSync(TESSDATA_CACHE, { recursive: true });
    }
    workerPromise = Tesseract.createWorker(['eng', 'por'], 1, {
      cachePath: TESSDATA_CACHE,
      errorHandler: (err) => {
        console.warn('[OCR Worker Warning]:', err?.message || err);
      },
    }).catch((err) => {
      workerPromise = null;
      throw err;
    });
  }
  scheduleWorkerCleanup();
  return workerPromise;
}

async function extractDataFromImageBuffer(imageBuffer) {
  let previewDataUrl = '';
  const segments = [];
  const worker = await getOcrWorker();

  if (sharp) {
    try {
      const meta = await sharp(imageBuffer).rotate().metadata();
      const width = meta.width || 1000;
      const height = meta.height || 1300;

      // Miniatura leve para visualização no card (~15-25 KB)
      const thumbBuffer = await sharp(imageBuffer)
        .rotate()
        .resize({ width: 380, withoutEnlargement: true })
        .jpeg({ quality: 62 })
        .toBuffer();
      previewDataUrl = `data:image/jpeg;base64,${thumbBuffer.toString('base64')}`;

      // Processamento sequencial com liberação imediata de buffers (seguro para 512MB RAM)
      const topCropHeight = Math.round(height * 0.28);
      let buf = await sharp(imageBuffer)
        .rotate()
        .extract({
          left: Math.round(width * 0.03),
          top: Math.round(height * 0.05),
          width: Math.round(width * 0.94),
          height: topCropHeight,
        })
        .resize({ width: 1600, withoutEnlargement: false })
        .grayscale()
        .linear(1.45, -35)
        .sharpen({ sigma: 1.2 })
        .jpeg({ quality: 85 })
        .toBuffer();

      await worker.setParameters({ tessedit_pageseg_mode: '6' });
      const topRes = await worker.recognize(buf);
      buf = null;
      if (topRes?.data?.text) segments.push('=== HEADER_TOP ===\n' + topRes.data.text);

      buf = await sharp(imageBuffer)
        .rotate()
        .extract({
          left: Math.round(width * 0.42),
          top: Math.round(height * 0.14),
          width: Math.round(width * 0.52),
          height: Math.round(height * 0.32),
        })
        .resize({ width: 1500, withoutEnlargement: false })
        .grayscale()
        .linear(1.4, -30)
        .sharpen({ sigma: 1.2 })
        .jpeg({ quality: 85 })
        .toBuffer();

      const rightRes = await worker.recognize(buf);
      buf = null;
      if (rightRes?.data?.text) segments.push('=== RIGHT_COL ===\n' + rightRes.data.text);

      buf = await sharp(imageBuffer)
        .rotate()
        .resize({ width: 1650, withoutEnlargement: false })
        .grayscale()
        .linear(1.3, -20)
        .sharpen({ sigma: 1.1 })
        .jpeg({ quality: 85 })
        .toBuffer();

      await worker.setParameters({ tessedit_pageseg_mode: '3' });
      const fullRes = await worker.recognize(buf);
      buf = null;
      if (fullRes?.data?.text) segments.push('=== FULL_PAGE ===\n' + fullRes.data.text);
    } catch (err) {
      console.warn('[OCR] Fallback direto devido a aviso no pré-processamento:', err.message);
      await worker.setParameters({ tessedit_pageseg_mode: '3' });
      const fallbackRes = await worker.recognize(imageBuffer);
      if (fallbackRes?.data?.text) segments.push(fallbackRes.data.text);
    }
  } else {
    await worker.setParameters({ tessedit_pageseg_mode: '3' });
    const fullRes = await worker.recognize(imageBuffer);
    if (fullRes?.data?.text) segments.push(fullRes.data.text);
  }

  scheduleWorkerCleanup();
  const combinedText = segments.join('\n');
  const parsed = parseSolicitacaoServico(combinedText);

  return {
    ...parsed,
    rawText: combinedText,
    fotoPreview: previewDataUrl,
  };
}

let ocrQueue = Promise.resolve();

function runSerializedOcr(taskFn) {
  const next = ocrQueue.then(taskFn, taskFn);
  ocrQueue = next.catch(() => {});
  return next;
}

router.post('/ss', requireAuth, async (req, res) => {
  try {
    const { imageBase64 } = req.body || {};
    if (!imageBase64) {
      return res.status(400).json({ error: 'Envie a imagem da Ordem de Serviço (SS).' });
    }

    const cleanBase64 = String(imageBase64).includes('base64,')
      ? String(imageBase64).split('base64,')[1]
      : String(imageBase64);

    const imageBuffer = Buffer.from(cleanBase64, 'base64');
    // Fila sequencial: evita colisão no worker Tesseract e picos duplos de RAM no Render
    const extracted = await runSerializedOcr(() => extractDataFromImageBuffer(imageBuffer));

    return res.json({
      success: true,
      extracted,
    });
  } catch (err) {
    workerPromise = null;
    console.error('[OCR] Erro ao processar imagem:', err);
    return res.status(500).json({
      error: 'Não foi possível ler a imagem da SS automaticamente: ' + err.message,
    });
  }
});

module.exports = {
  router,
  extractDataFromImageBuffer,
  getOcrWorker,
};
