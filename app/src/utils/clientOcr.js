// Fallback nativo (Android/iOS): nunca importa tesseract.js no Metro Bundler p/ evitar quebra no Hermes
export async function runClientOcrFallback() {
  throw new Error(
    'Sem conexão com o servidor para leitura automática da foto. Verifique sua internet ou preencha os campos manualmente.'
  );
}
