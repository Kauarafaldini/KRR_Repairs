const fs = require('fs');
const path = require('path');
const express = require('express');
const Tesseract = require('tesseract.js');
const { requireAuth } = require('../middleware/auth');
const { parseSolicitacaoServico } = require('../../src/utils/ssParser');

let sharp = null;
try {
  sharp = require('sharp');
} catch (_e) {
  sharp = null;
}

const router = express.Router();
const TESSDATA_CACHE = path.resolve(__dirname, '..', 'data', 'tessdata');

let workerPromise = null;

async function getOcrWorker() {
  if (!workerPromise) {
    if (!fs.existsSync(TESSDATA_CACHE)) {
      fs.mkdirSync(TESSDATA_CACHE, { recursive: true });
    }
    workerPromise = Tesseract.createWorker(['eng', 'por'], 1, {
      cachePath: TESSDATA_CACHE,
      errorHandler: () => {},
    });
  }
  return workerPromise;
}

async function buildOcrBuffers(imageBuffer) {
  let fullBuffer = imageBuffer;
  let headerTopBuffer = null;
  let rightBoxBuffer = null;
  let previewDataUrl = '';

  if (sharp) {
    try {
      const rotated = sharp(imageBuffer).rotate();
      const meta = await rotated.metadata();
      const width = meta.width || 1000;
      const height = meta.height || 1300;

      // 1) Imagem principal ampliada (2400px) para textos pequenos como VIN e Número SS ficarem nítidos
      fullBuffer = await sharp(imageBuffer)
        .rotate()
        .resize({ width: 2400 })
        .grayscale()
        .linear(1.35, -25)
        .sharpen({ sigma: 1.2 })
        .png()
        .toBuffer();

      // 2) Recorte focado no topo da folha (SOLICITAÇÃO DE SERVIÇO + Modelo + Chassi + Placa)
      const topCropHeight = Math.round(height * 0.28);
      headerTopBuffer = await sharp(imageBuffer)
        .rotate()
        .extract({
          left: Math.round(width * 0.03),
          top: Math.round(height * 0.06),
          width: Math.round(width * 0.94),
          height: topCropHeight,
        })
        .resize({ width: 2400 })
        .grayscale()
        .linear(1.5, -40)
        .sharpen({ sigma: 1.4 })
        .png()
        .toBuffer();

      // 3) Recorte focado na coluna direita (Número SS + VIN) sem interferência da coluna esquerda
      rightBoxBuffer = await sharp(imageBuffer)
        .rotate()
        .extract({
          left: Math.round(width * 0.42),
          top: Math.round(height * 0.14),
          width: Math.round(width * 0.52),
          height: Math.round(height * 0.32),
        })
        .resize({ width: 2000 })
        .grayscale()
        .linear(1.45, -35)
        .sharpen({ sigma: 1.3 })
        .png()
        .toBuffer();

      // Miniatura leve para visualização no card
      const thumbBuffer = await sharp(imageBuffer)
        .rotate()
        .resize({ width: 420, withoutEnlargement: true })
        .jpeg({ quality: 65 })
        .toBuffer();
      previewDataUrl = `data:image/jpeg;base64,${thumbBuffer.toString('base64')}`;
    } catch (err) {
      console.warn('[OCR] Aviso no pré-processamento sharp:', err.message);
    }
  }

  return { fullBuffer, headerTopBuffer, rightBoxBuffer, previewDataUrl };
}

async function extractDataFromImageBuffer(imageBuffer) {
  const { fullBuffer, headerTopBuffer, rightBoxBuffer, previewDataUrl } =
    await buildOcrBuffers(imageBuffer);
  const worker = await getOcrWorker();

  const segments = [];

  if (headerTopBuffer) {
    await worker.setParameters({ tessedit_pageseg_mode: '6' });
    const topRes = await worker.recognize(headerTopBuffer);
    if (topRes?.data?.text) segments.push('=== HEADER_TOP ===\n' + topRes.data.text);
  }

  if (rightBoxBuffer) {
    await worker.setParameters({ tessedit_pageseg_mode: '6' });
    const rightRes = await worker.recognize(rightBoxBuffer);
    if (rightRes?.data?.text) segments.push('=== RIGHT_COL ===\n' + rightRes.data.text);
  }

  await worker.setParameters({ tessedit_pageseg_mode: '3' });
  const fullRes = await worker.recognize(fullBuffer);
  if (fullRes?.data?.text) segments.push('=== FULL_PAGE ===\n' + fullRes.data.text);

  const combinedText = segments.join('\n');
  const parsed = parseSolicitacaoServico(combinedText);

  return {
    ...parsed,
    rawText: combinedText,
    fotoPreview: previewDataUrl,
  };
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
    const extracted = await extractDataFromImageBuffer(imageBuffer);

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
