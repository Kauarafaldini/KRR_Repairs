const express = require('express');
const { store } = require('../config/db');
const { requireAuth, requireAdmin } = require('../middleware/auth');
const { encryptText, decryptText } = require('../utils/crypto');

const router = express.Router();

router.use(requireAuth);

async function checkCertificateAccess(user) {
  if (!user) return { allowed: false, reason: 'Não autenticado.' };
  // Admin e Responsável/Dono da Empresa ('fiscal') sempre possuem acesso
  if (user.role === 'admin' || user.role === 'fiscal') {
    return { allowed: true };
  }
  // Contador só possui acesso se o Admin habilitou explicitamente nas configurações
  if (user.role === 'accountant') {
    const settings = await store.getSettings();
    if (settings.allowAccountantCertificate) {
      return { allowed: true };
    }
    return {
      allowed: false,
      reason: 'O acesso ao Certificado Digital para o contador está desativado pelo administrador.',
    };
  }
  return {
    allowed: false,
    reason: 'Seu cargo não possui permissão para acessar o Certificado Digital da empresa.',
  };
}

router.get('/settings', async (req, res) => {
  try {
    const settings = await store.getSettings();
    return res.json(settings);
  } catch (err) {
    return res.status(500).json({ error: 'Erro ao consultar configurações do certificado.' });
  }
});

// Apenas o Admin pode configurar se o Contador tem ou não acesso ao Certificado Digital
router.patch('/settings', requireAdmin, async (req, res) => {
  try {
    const { allowAccountantCertificate, defaultPaymentDays } = req.body || {};
    const updated = await store.updateSettings({
      allowAccountantCertificate,
      defaultPaymentDays,
      updatedBy: req.user.email,
    });
    return res.json(updated);
  } catch (err) {
    return res.status(500).json({ error: 'Erro ao salvar configurações do certificado.' });
  }
});

router.get('/info', async (req, res) => {
  try {
    const access = await checkCertificateAccess(req.user);
    if (!access.allowed) {
      return res.status(403).json({
        error: access.reason,
        accessDenied: true,
      });
    }

    const [cert, settings] = await Promise.all([
      store.getActiveCertificate(),
      store.getSettings(),
    ]);

    if (!cert) {
      return res.json({
        hasCertificate: false,
        certificate: null,
        settings,
      });
    }

    return res.json({
      hasCertificate: true,
      settings,
      certificate: {
        id: cert.id,
        fileName: cert.fileName,
        mimeType: cert.mimeType,
        fileSize: cert.fileSize,
        cnpjEmpresa: cert.cnpjEmpresa,
        razaoSocial: cert.razaoSocial,
        inscricaoMunicipal: cert.inscricaoMunicipal,
        validUntil: cert.validUntil,
        notes: cert.notes,
        hasPassword: Boolean(cert.certPasswordEncrypted),
        certPassword: decryptText(cert.certPasswordEncrypted),
        uploadedBy: cert.uploadedBy,
        updatedAt: cert.updatedAt || cert.createdAt,
      },
    });
  } catch (err) {
    return res.status(500).json({ error: 'Erro ao consultar certificado digital.' });
  }
});

router.post('/', async (req, res) => {
  try {
    // Apenas Admin e Responsável/Dono da Empresa podem enviar/atualizar o Certificado Digital
    if (req.user.role !== 'admin' && req.user.role !== 'fiscal') {
      return res.status(403).json({
        error: 'Apenas o Administrador ou Dono/Responsável da empresa pode enviar o Certificado Digital.',
      });
    }

    const {
      fileName,
      mimeType,
      fileBase64,
      certPassword,
      cnpjEmpresa,
      razaoSocial,
      inscricaoMunicipal,
      validUntil,
      notes,
    } = req.body || {};

    if (!fileName || !fileBase64) {
      return res
        .status(400)
        .json({ error: 'Selecione um arquivo de certificado digital (.pfx ou .p12).' });
    }

    const cleanBase64 = String(fileBase64).includes('base64,')
      ? String(fileBase64).split('base64,')[1]
      : String(fileBase64);

    const bufferSize = Buffer.from(cleanBase64, 'base64').length;

    const saved = await store.saveCertificate({
      fileName: String(fileName).trim(),
      mimeType: mimeType || 'application/x-pkcs12',
      fileSize: bufferSize,
      fileBase64: cleanBase64,
      certPasswordEncrypted: certPassword ? encryptText(certPassword) : '',
      cnpjEmpresa: String(cnpjEmpresa || '').trim(),
      razaoSocial: String(razaoSocial || 'KRR Reparações').trim(),
      inscricaoMunicipal: String(inscricaoMunicipal || '').trim(),
      validUntil: String(validUntil || '').trim(),
      notes: String(notes || '').trim(),
      uploadedBy: req.user.email,
    });

    return res.status(201).json({
      success: true,
      certificate: {
        id: saved.id,
        fileName: saved.fileName,
        fileSize: saved.fileSize,
        cnpjEmpresa: saved.cnpjEmpresa,
        razaoSocial: saved.razaoSocial,
        inscricaoMunicipal: saved.inscricaoMunicipal,
        validUntil: saved.validUntil,
        notes: saved.notes,
        uploadedBy: saved.uploadedBy,
        updatedAt: saved.updatedAt || saved.createdAt,
      },
    });
  } catch (err) {
    return res.status(500).json({ error: 'Erro ao salvar certificado digital: ' + err.message });
  }
});

router.get('/download', async (req, res) => {
  try {
    const access = await checkCertificateAccess(req.user);
    if (!access.allowed) {
      return res.status(403).json({ error: access.reason });
    }

    const cert = await store.getActiveCertificate();
    if (!cert || !cert.fileBase64) {
      return res.status(404).json({ error: 'Nenhum certificado digital cadastrado.' });
    }

    if (req.query.format === 'json') {
      return res.json({
        fileName: cert.fileName,
        mimeType: cert.mimeType || 'application/x-pkcs12',
        fileBase64: cert.fileBase64,
      });
    }

    const fileBuffer = Buffer.from(cert.fileBase64, 'base64');
    res.setHeader('Content-Type', cert.mimeType || 'application/x-pkcs12');
    res.setHeader(
      'Content-Disposition',
      `attachment; filename="${encodeURIComponent(cert.fileName)}"`
    );
    return res.send(fileBuffer);
  } catch (err) {
    return res.status(500).json({ error: 'Erro ao baixar certificado digital.' });
  }
});

router.delete('/', requireAdmin, async (_req, res) => {
  try {
    await store.deleteCertificate();
    return res.json({ success: true });
  } catch (err) {
    return res.status(500).json({ error: 'Erro ao remover certificado digital.' });
  }
});

module.exports = router;
