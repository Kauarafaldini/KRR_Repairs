import Tesseract from 'tesseract.js';
import { parseSolicitacaoServico } from './ssParser';

// Fallback exclusivo Web (navegador): executa OCR localmente caso a API esteja inacessível
export async function runClientOcrFallback(imageBase64) {
  const dataUrl = String(imageBase64 || '').startsWith('data:')
    ? String(imageBase64)
    : `data:image/jpeg;base64,${imageBase64}`;
  const result = await Tesseract.recognize(dataUrl, 'por+eng');
  const parsed = parseSolicitacaoServico(result?.data?.text || '');
  return {
    ...parsed,
    rawText: result?.data?.text || '',
    fotoPreview: dataUrl,
  };
}
