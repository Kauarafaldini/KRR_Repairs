import { Platform } from 'react-native';
import RNFS from 'react-native-fs';

/**
 * Normaliza, lê (se URI local no Android) e comprime imagens para salvar sempre
 * uma Data URL válida (data:image/jpeg;base64,...) sem corromper URIs file://.
 */
export async function compressImageDataUrl(
  rawUriOrBase64,
  maxWidth = 960,
  quality = 0.72,
  mimeType = 'image/jpeg'
) {
  const input = String(rawUriOrBase64 || '').trim();
  if (!input) return '';

  let dataUrl = '';

  if (input.startsWith('data:')) {
    dataUrl = input;
  } else if (
    input.startsWith('file://') ||
    input.startsWith('content://') ||
    input.startsWith('/')
  ) {
    // Em dispositivos nativos Android/iOS, lê o arquivo local caso base64 não tenha vindo direto
    if (Platform.OS !== 'web' && RNFS && typeof RNFS.readFile === 'function') {
      try {
        const b64 = await RNFS.readFile(input, 'base64');
        dataUrl = `data:${mimeType || 'image/jpeg'};base64,${b64}`;
      } catch (_err) {
        return input;
      }
    } else {
      return input;
    }
  } else if (input.startsWith('http://') || input.startsWith('https://')) {
    return input;
  } else {
    dataUrl = `data:${mimeType || 'image/jpeg'};base64,${input}`;
  }

  if (Platform.OS !== 'web' || typeof document === 'undefined' || typeof window === 'undefined') {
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
