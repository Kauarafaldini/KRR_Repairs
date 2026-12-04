let sharp = null;
try {
  sharp = require('sharp');
  sharp.cache(false);
  sharp.concurrency(1);
} catch (_err) {
  sharp = null;
}

/**
 * Redimensiona e comprime uma imagem em Data URL / Base64 usando sharp no servidor.
 * Reduz fotos de câmera de 4–8 MB para ~90–150 KB mantendo excelente nitidez
 * e protegendo o limite de 16 MB por documento do MongoDB e os 512 MB de RAM do Render.
 */
async function compressBase64Image(rawInput, { maxWidth = 1280, quality = 74 } = {}) {
  if (!rawInput || typeof rawInput !== 'string') return '';
  const trimmed = rawInput.trim();
  if (!trimmed) return '';

  // Não processa URLs externas nem arquivos não-imagem (PDF/XML)
  if (trimmed.startsWith('http://') || trimmed.startsWith('https://')) {
    return trimmed;
  }
  if (
    trimmed.startsWith('data:') &&
    !trimmed.startsWith('data:image/')
  ) {
    return trimmed;
  }

  if (!sharp) {
    return trimmed.startsWith('data:') ? trimmed : `data:image/jpeg;base64,${trimmed}`;
  }

  try {
    const cleanBase64 = trimmed.includes('base64,')
      ? trimmed.split('base64,')[1]
      : trimmed;
    const inputBuffer = Buffer.from(cleanBase64, 'base64');
    if (!inputBuffer.length) return trimmed;

    const outputBuffer = await sharp(inputBuffer)
      .rotate() // Corrige orientação EXIF de celulares Android/iOS
      .resize({
        width: maxWidth,
        height: maxWidth,
        fit: 'inside',
        withoutEnlargement: true,
      })
      .jpeg({ quality, mozjpeg: true })
      .toBuffer();

    // Se a imagem original já era menor que a recomprimida e pequena (< 140 KB), preserva
    if (outputBuffer.length >= inputBuffer.length && inputBuffer.length < 140 * 1024) {
      return trimmed.startsWith('data:') ? trimmed : `data:image/jpeg;base64,${trimmed}`;
    }

    return `data:image/jpeg;base64,${outputBuffer.toString('base64')}`;
  } catch (err) {
    console.warn('[ImageProcessor] Mantendo imagem original devido a aviso:', err.message);
    return trimmed.startsWith('data:') ? trimmed : `data:image/jpeg;base64,${trimmed}`;
  }
}

/**
 * Comprime sequencialmente (1 por vez para baixo consumo de RAM) todas as fotos do caminhão.
 */
async function compressPhotosArray(fotosCaminhao) {
  if (!Array.isArray(fotosCaminhao) || fotosCaminhao.length === 0) return [];
  const result = [];

  for (const item of fotosCaminhao) {
    if (!item || !item.url) continue;
    // Evita recomprimir fotos já otimizadas anteriormente
    if (item.compressed && String(item.url).length < 240000) {
      result.push(item);
      continue;
    }
    const compressedUrl = await compressBase64Image(item.url, {
      maxWidth: 1280,
      quality: 74,
    });
    result.push({
      ...item,
      url: compressedUrl,
      compressed: true,
    });
  }

  return result;
}

module.exports = {
  compressBase64Image,
  compressPhotosArray,
};
