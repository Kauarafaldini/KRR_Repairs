import { Platform } from 'react-native';

/**
 * Redimensiona e comprime imagens no navegador para evitar sobrecarga no banco MongoDB,
 * mantendo ótima nitidez para visualização de Antes e Depois do caminhão.
 */
export async function compressImageDataUrl(rawUriOrBase64, maxWidth = 960, quality = 0.72) {
  const dataUrl = String(rawUriOrBase64 || '').startsWith('data:')
    ? String(rawUriOrBase64)
    : `data:image/jpeg;base64,${rawUriOrBase64}`;

  if (Platform.OS !== 'web' || typeof document === 'undefined' || typeof Image === 'undefined') {
    return dataUrl;
  }

  return new Promise((resolve) => {
    try {
      const img = new window.Image();
      img.onload = () => {
        try {
          let width = img.width || maxWidth;
          let height = img.height || maxWidth;
          if (width > maxWidth) {
            height = Math.round((height * maxWidth) / width);
            width = maxWidth;
          }
          const canvas = document.createElement('canvas');
          canvas.width = width;
          canvas.height = height;
          const ctx = canvas.getContext('2d');
          ctx.drawImage(img, 0, 0, width, height);
          const compressed = canvas.toDataURL('image/jpeg', quality);
          resolve(compressed || dataUrl);
        } catch (_e) {
          resolve(dataUrl);
        }
      };
      img.onerror = () => resolve(dataUrl);
      img.src = dataUrl;
    } catch (_err) {
      resolve(dataUrl);
    }
  });
}
