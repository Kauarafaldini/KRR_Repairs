function pickImageOnWeb({ capture = false } = {}) {
  return new Promise((resolve) => {
    if (typeof document === 'undefined') {
      resolve({ didCancel: true });
      return;
    }

    const input = document.createElement('input');
    input.type = 'file';
    input.accept = 'image/*';
    if (capture) {
      input.setAttribute('capture', 'environment');
    }

    let settled = false;
    const finish = (payload) => {
      if (!settled) {
        settled = true;
        resolve(payload);
      }
    };

    input.onchange = () => {
      const file = input.files && input.files[0];
      if (!file) {
        finish({ didCancel: true });
        return;
      }

      const reader = new FileReader();
      reader.onload = () => {
        const dataUrl = String(reader.result || '');
        const base64 = dataUrl.includes('base64,') ? dataUrl.split('base64,')[1] : dataUrl;
        finish({
          assets: [
            {
              uri: dataUrl,
              base64,
              fileName: file.name,
              type: file.type || 'image/jpeg',
              fileSize: file.size,
            },
          ],
        });
      };
      reader.onerror = () => finish({ errorCode: 'read_error', errorMessage: 'Falha ao ler imagem' });
      reader.readAsDataURL(file);
    };

    input.click();
  });
}

export function launchCamera(options, callback) {
  const promise = pickImageOnWeb({ capture: true });
  if (typeof callback === 'function') {
    promise.then(callback);
  }
  return promise;
}

export function launchImageLibrary(options, callback) {
  const promise = pickImageOnWeb({ capture: false });
  if (typeof callback === 'function') {
    promise.then(callback);
  }
  return promise;
}

export default {
  launchCamera,
  launchImageLibrary,
};
