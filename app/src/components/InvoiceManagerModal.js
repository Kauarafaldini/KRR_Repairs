import React, { useState } from 'react';
import {
  Modal,
  View,
  Text,
  StyleSheet,
  TouchableOpacity,
  ScrollView,
  TextInput,
  Platform,
  Alert,
  ActivityIndicator,
} from 'react-native';
import RNFS from 'react-native-fs';
import Share from 'react-native-share';
import { launchCamera, launchImageLibrary } from 'react-native-image-picker';
import { api } from '../services/api';
import { useAuth } from '../context/AuthContext';
import {
  WORKFLOW_STEPS,
  canUserSetWorkflow,
  canUploadInvoice,
  canRemoveInvoice,
  normalizeWorkflowKey,
  computeReceivableD15,
} from '../utils/workflow';

export default function InvoiceManagerModal({ visible, service, onClose, onUpdated, theme }) {
  const styles = getStyles(theme);
  const { user, canSeeCompanyFinance } = useAuth();
  const userRole = user?.role || '';

  const [numeroNf, setNumeroNf] = useState('');
  const [valorNf, setValorNf] = useState('');
  const [observacao, setObservacao] = useState('');
  const [replacingInvId, setReplacingInvId] = useState(null);
  const [selectedFile, setSelectedFile] = useState(null); // { name, type, base64, size }
  const [submitting, setSubmitting] = useState(false);
  const [tramitando, setTramitando] = useState(false);
  const [downloadingId, setDownloadingId] = useState(null);

  if (!visible || !service) return null;

  const invoices = Array.isArray(service.notasFiscais) ? service.notasFiscais : [];
  const currentWorkflow = normalizeWorkflowKey(service);
  const userCanUpload = canUploadInvoice(userRole);
  const userCanDeleteInv = canRemoveInvoice(userRole, service);
  const d15Info = computeReceivableD15(service);

  const notify = (title, msg) => {
    if (Platform.OS === 'web' && typeof window !== 'undefined') {
      window.alert(`${title}: ${msg}`);
    } else {
      Alert.alert(title, msg);
    }
  };

  const handlePickFileWeb = (e) => {
    const file = e.target?.files?.[0];
    if (!file) return;

    if (file.size > 18 * 1024 * 1024) {
      notify('Arquivo Grande', 'O tamanho máximo da nota fiscal é 18MB.');
      return;
    }

    const reader = new FileReader();
    reader.onload = (evt) => {
      setSelectedFile({
        name: file.name,
        type: file.type || 'application/pdf',
        base64: evt.target.result,
        size: (file.size / 1024).toFixed(1) + ' KB',
      });
      if (!numeroNf) {
        const digits = file.name.match(/\d+/g);
        if (digits) setNumeroNf(digits[0]);
      }
    };
    reader.readAsDataURL(file);
  };

  const handlePickFileNative = (useCamera = false) => {
    const picker = useCamera ? launchCamera : launchImageLibrary;
    picker({ mediaType: 'photo', quality: 0.85, includeBase64: true }, (response) => {
      if (response?.didCancel || response?.errorCode) return;
      const asset = response?.assets?.[0];
      if (!asset) return;

      const dataUrl = asset.base64?.startsWith('data:')
        ? asset.base64
        : `data:${asset.type || 'image/jpeg'};base64,${asset.base64}`;

      setSelectedFile({
        name: asset.fileName || `NF_${Date.now()}.jpg`,
        type: asset.type || 'image/jpeg',
        base64: dataUrl,
        size: asset.fileSize ? (asset.fileSize / 1024).toFixed(1) + ' KB' : '',
      });
    });
  };

  const handleUploadInvoice = async () => {
    if (!selectedFile) {
      notify('Atenção', 'Selecione ou fotografe o arquivo da Nota Fiscal (PDF, Imagem ou XML).');
      return;
    }

    setSubmitting(true);
    try {
      const updated = await api.attachInvoice(service.id, {
        numeroNf: numeroNf.trim() || service.numeroNf || '',
        nomeArquivo: selectedFile.name,
        tipoArquivo: selectedFile.type,
        urlArquivo: selectedFile.base64,
        valorNf: valorNf ? Number(String(valorNf).replace(',', '.')) : service.valor || 0,
        observacao: observacao.trim(),
        replaceInvoiceId: replacingInvId || undefined,
      });
      setSelectedFile(null);
      setNumeroNf('');
      setValorNf('');
      setObservacao('');
      setReplacingInvId(null);
      notify(
        'Sucesso',
        replacingInvId
          ? 'Nota Fiscal substituída com sucesso!'
          : 'Nota Fiscal anexada! Previsão de recebimento (D+15) calculada automaticamente.'
      );
      if (onUpdated) onUpdated(updated);
    } catch (err) {
      notify('Erro', err.message || 'Falha ao anexar Nota Fiscal.');
    } finally {
      setSubmitting(false);
    }
  };

  const handleRemoveInvoice = (invId) => {
    const doDelete = async () => {
      try {
        const updated = await api.removeInvoice(service.id, invId);
        notify('Sucesso', 'Nota fiscal removida.');
        if (onUpdated) onUpdated(updated);
      } catch (err) {
        notify('Erro', err.message || 'Falha ao remover nota.');
      }
    };

    if (Platform.OS === 'web' && typeof window !== 'undefined') {
      if (window.confirm('Deseja realmente remover esta nota fiscal anexada?')) {
        doDelete();
      }
    } else {
      Alert.alert('Remover Nota Fiscal', 'Deseja realmente remover este anexo?', [
        { text: 'Cancelar', style: 'cancel' },
        { text: 'Remover', style: 'destructive', onPress: doDelete },
      ]);
    }
  };

  const handleUpdateWorkflow = async (newWorkflowStatus) => {
    if (!canUserSetWorkflow(userRole, newWorkflowStatus)) {
      notify(
        'Acesso Restrito por Cargo',
        'Seu cargo não possui permissão para alterar para esta etapa do fluxo.'
      );
      return;
    }

    setTramitando(true);
    try {
      const updated = await api.updateWorkflowStatus(service.id, newWorkflowStatus);
      notify('Tramitação Atualizada', `Novo status: ${updated.status}`);
      if (onUpdated) onUpdated(updated);
    } catch (err) {
      notify('Erro', err.message || 'Falha ao alterar status de tramitação.');
    } finally {
      setTramitando(false);
    }
  };

  // Busca sob demanda o arquivo pesado (PDF/Imagem) e abre/baixa/compartilha nativamente no Android ou Web
  const resolveFullInvoice = async (inv) => {
    if (inv.urlArquivo) return inv;
    return api.getInvoiceFile(service.id, inv.id);
  };

  const handlePreviewOrShareInvoice = async (inv, mode = 'download') => {
    setDownloadingId(inv.id);
    try {
      const fullInv = await resolveFullInvoice(inv);
      if (!fullInv?.urlArquivo) {
        throw new Error('Conteúdo do arquivo não encontrado no servidor.');
      }

      const rawDataUrl = String(fullInv.urlArquivo);
      const mimeType = fullInv.tipoArquivo || 'application/pdf';
      const ext = mimeType.includes('pdf')
        ? '.pdf'
        : mimeType.includes('xml')
        ? '.xml'
        : mimeType.includes('png')
        ? '.png'
        : '.jpg';
      const baseName = (
        fullInv.nomeArquivo || `NF_${fullInv.numeroNf || 'DANFE'}_SS_${service.ss || service.ordem}${ext}`
      ).replace(/[^a-zA-Z0-9._-]/g, '_');

      if (Platform.OS === 'web' && typeof window !== 'undefined') {
        const cleanBase64 = (rawDataUrl.includes('base64,')
          ? rawDataUrl.split('base64,')[1]
          : rawDataUrl
        ).replace(/\s+/g, '');
        const byteChars = window.atob(cleanBase64);
        const byteNumbers = new Array(byteChars.length);
        for (let i = 0; i < byteChars.length; i++) {
          byteNumbers[i] = byteChars.charCodeAt(i);
        }
        const blob = new Blob([new Uint8Array(byteNumbers)], { type: mimeType });
        const blobUrl = URL.createObjectURL(blob);

        if (mode === 'preview') {
          window.open(blobUrl, '_blank');
        } else {
          const link = document.createElement('a');
          link.href = blobUrl;
          link.download = baseName;
          document.body.appendChild(link);
          link.click();
          document.body.removeChild(link);
        }
        setTimeout(() => URL.revokeObjectURL(blobUrl), 60000);
        return;
      }

      // NATIVO ANDROID / IOS: grava no cache local e abre visualizador / compartilhamento WhatsApp & E-mail!
      const cleanBase64 = rawDataUrl.includes('base64,')
        ? rawDataUrl.split('base64,')[1]
        : rawDataUrl;
      const baseDir = RNFS.CachesDirectoryPath || RNFS.DocumentDirectoryPath;
      const filePath = `${baseDir}/${baseName}`;
      await RNFS.writeFile(filePath, cleanBase64, 'base64');

      const summaryMsg =
        `📄 Nota Fiscal #${fullInv.numeroNf || 'Emitida'} — KRR Reparações\n` +
        `• SS: ${service.ss || service.ordem}\n` +
        `• Chassi: ${service.chassi}${service.placa ? ` | Placa: ${service.placa}` : ''}\n` +
        (service.servicoRealizado || service.descricao
          ? `• Serviço: ${service.servicoRealizado || service.descricao}\n`
          : '') +
        (fullInv.valorNf > 0
          ? `• Valor: R$ ${Number(fullInv.valorNf).toLocaleString('pt-BR', { minimumFractionDigits: 2 })}`
          : '');

      await Share.open({
        url: `file://${filePath}`,
        type: mimeType,
        title: `NF #${fullInv.numeroNf || ''} - SS ${service.ss || service.ordem}`,
        message: mode === 'share' ? summaryMsg : undefined,
        failOnCancel: false,
      });
    } catch (err) {
      if (err?.message && !String(err.message).includes('User did not share')) {
        notify('Erro no Arquivo', err.message || 'Não foi possível abrir/compartilhar a Nota Fiscal.');
      }
    } finally {
      setDownloadingId(null);
    }
  };

  return (
    <Modal visible={visible} transparent animationType="slide" onRequestClose={onClose}>
      <View style={styles.modalOverlay}>
        <View style={styles.modalContainer}>
          {/* Header */}
          <View style={styles.modalHeader}>
            <View style={{ flex: 1 }}>
              <Text style={styles.modalTitle}>📄 Notas Fiscais & Tramitação por Cargo</Text>
              <Text style={styles.modalSub}>
                SS: <Text style={{ fontWeight: '800', color: theme.text }}>{service.ss || service.ordem}</Text> •
                Chassi: <Text style={{ fontWeight: '800', color: theme.text }}>{service.chassi}</Text> • Placa:{' '}
                <Text style={{ fontWeight: '800', color: theme.text }}>{service.placa || 'N/I'}</Text>
              </Text>
            </View>
            <TouchableOpacity style={styles.closeBtn} onPress={onClose}>
              <Text style={styles.closeBtnText}>✕</Text>
            </TouchableOpacity>
          </View>

          <ScrollView contentContainerStyle={styles.scrollArea}>
            {/* ETAPA DO FLUXO COM TRAVAS GRANULARES POR CARGO */}
            <View style={styles.sectionCard}>
              <Text style={styles.sectionTitle}>🔄 Etapa do Fluxo (Permissões por Cargo)</Text>
              <Text style={styles.sectionDesc}>
                • <Text style={{ fontWeight: '700' }}>Chefe / Assistente:</Text> Em Serviço → Finalizado → Liberado p/ Faturamento{'\n'}
                • <Text style={{ fontWeight: '700' }}>Contador:</Text> Em Faturamento → Anexar/Substituir NF (Nota Emitida){'\n'}
                • <Text style={{ fontWeight: '700' }}>Dono / Resp. Fiscal / Admin:</Text> Concluído & Enviado
              </Text>

              <View style={styles.workflowGrid}>
                {WORKFLOW_STEPS.map((step, idx) => {
                  const isCurrent = currentWorkflow === step.key;
                  const allowed = canUserSetWorkflow(userRole, step.key);
                  return (
                    <TouchableOpacity
                      key={step.key}
                      style={[
                        styles.workflowBtn,
                        isCurrent && styles.workflowBtnActive,
                        !allowed && !isCurrent && styles.workflowBtnLocked,
                      ]}
                      onPress={() => handleUpdateWorkflow(step.key)}
                      disabled={tramitando || (!allowed && !isCurrent)}
                    >
                      <Text
                        style={[
                          styles.workflowBtnText,
                          isCurrent && styles.workflowBtnTextActive,
                          !allowed && !isCurrent && { color: theme.textMuted },
                        ]}
                      >
                        {!allowed && !isCurrent ? '🔒 ' : `${step.icon} `}
                        {idx + 1}. {step.label}
                      </Text>
                    </TouchableOpacity>
                  );
                })}
              </View>

              {(service.liberadoPor || service.enviadoResponsavelPor) && (
                <View style={styles.auditBox}>
                  {service.liberadoPor ? (
                    <Text style={styles.auditText}>
                      ✓ <Text style={{ fontWeight: '700' }}>Liberado p/ faturamento por:</Text> {service.liberadoPor}
                    </Text>
                  ) : null}
                  {service.enviadoResponsavelPor ? (
                    <Text style={styles.auditText}>
                      ✓ <Text style={{ fontWeight: '700' }}>NF enviada ao responsável por:</Text>{' '}
                      {service.enviadoResponsavelPor}
                    </Text>
                  ) : null}
                </View>
              )}

              {/* Resumo D+15 visível apenas p/ Admin e Resp. da Empresa */}
              {canSeeCompanyFinance && service.nfEmitida ? (
                <View
                  style={[
                    styles.auditBox,
                    {
                      borderColor:
                        d15Info.state === 'recebido'
                          ? theme.success
                          : d15Info.state === 'prazo_atingido'
                          ? theme.warning
                          : theme.primary,
                    },
                  ]}
                >
                  <Text
                    style={{
                      fontSize: 12,
                      fontWeight: '800',
                      color:
                        d15Info.state === 'recebido'
                          ? theme.success
                          : d15Info.state === 'prazo_atingido'
                          ? theme.warning
                          : theme.primary,
                    }}
                  >
                    🏦 Liquidação Financeira (Regra D+15): {d15Info.label}
                  </Text>
                </View>
              ) : null}
            </View>

            {/* NOTAS JÁ ANEXADAS */}
            <View style={styles.sectionCard}>
              <Text style={styles.sectionTitle}>📋 Notas Fiscais Anexadas ({invoices.length})</Text>
              {invoices.length === 0 ? (
                <View style={styles.emptyBox}>
                  <Text style={styles.emptyText}>
                    Nenhuma nota fiscal anexada a este serviço ainda.
                  </Text>
                </View>
              ) : (
                <View style={{ gap: 10 }}>
                  {invoices.map((inv, idx) => {
                    const isBusy = downloadingId === inv.id;
                    return (
                      <View key={inv.id || idx} style={styles.invoiceItemCard}>
                        <View style={{ flex: 1, minWidth: 180 }}>
                          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
                            <Text style={styles.invoiceNumber}>NF nº {inv.numeroNf || 'S/N'}</Text>
                            {inv.valorNf > 0 && (
                              <Text style={styles.invoiceVal}>
                                R$ {Number(inv.valorNf).toLocaleString('pt-BR', { minimumFractionDigits: 2 })}
                              </Text>
                            )}
                          </View>
                          <Text style={styles.invoiceFileName}>📁 {inv.nomeArquivo}</Text>
                          <Text style={styles.invoiceMeta}>
                            Enviado por: {inv.enviadoPor || 'Sistema'} •{' '}
                            {new Date(inv.enviadoEm || Date.now()).toLocaleDateString('pt-BR')}
                          </Text>
                          {inv.observacao ? (
                            <Text style={styles.invoiceObs}>Obs: {inv.observacao}</Text>
                          ) : null}
                        </View>

                        <View style={styles.invActionsCol}>
                          {Platform.OS === 'web' ? (
                            <View style={{ flexDirection: 'row', gap: 6, flexWrap: 'wrap' }}>
                              <TouchableOpacity
                                style={styles.previewBtn}
                                onPress={() => handlePreviewOrShareInvoice(inv, 'preview')}
                                disabled={isBusy}
                              >
                                <Text style={styles.previewBtnText}>
                                  {isBusy ? '...' : '👁️ Abrir'}
                                </Text>
                              </TouchableOpacity>
                              <TouchableOpacity
                                style={styles.downloadBtn}
                                onPress={() => handlePreviewOrShareInvoice(inv, 'download')}
                                disabled={isBusy}
                              >
                                <Text style={styles.downloadBtnText}>⬇️ Baixar</Text>
                              </TouchableOpacity>
                            </View>
                          ) : (
                            <View style={{ flexDirection: 'row', gap: 6, flexWrap: 'wrap' }}>
                              <TouchableOpacity
                                style={styles.previewBtn}
                                onPress={() => handlePreviewOrShareInvoice(inv, 'open')}
                                disabled={isBusy}
                              >
                                <Text style={styles.previewBtnText}>
                                  {isBusy ? 'Abrindo...' : '👁️ Ver / Salvar'}
                                </Text>
                              </TouchableOpacity>
                              <TouchableOpacity
                                style={styles.downloadBtn}
                                onPress={() => handlePreviewOrShareInvoice(inv, 'share')}
                                disabled={isBusy}
                              >
                                <Text style={styles.downloadBtnText}>📲 Enviar NF</Text>
                              </TouchableOpacity>
                            </View>
                          )}

                          <View style={{ flexDirection: 'row', gap: 8, marginTop: 4 }}>
                            {userCanUpload ? (
                              <TouchableOpacity
                                onPress={() => {
                                  setReplacingInvId(inv.id);
                                  setNumeroNf(inv.numeroNf || '');
                                  setValorNf(inv.valorNf ? String(inv.valorNf) : '');
                                  setObservacao(inv.observacao || '');
                                }}
                              >
                                <Text style={{ color: theme.warning, fontSize: 11, fontWeight: '700' }}>
                                  🔄 Substituir
                                </Text>
                              </TouchableOpacity>
                            ) : null}

                            {userCanDeleteInv ? (
                              <TouchableOpacity onPress={() => handleRemoveInvoice(inv.id)}>
                                <Text style={styles.removeInvBtnText}>Excluir</Text>
                              </TouchableOpacity>
                            ) : null}
                          </View>
                        </View>
                      </View>
                    );
                  })}
                </View>
              )}
            </View>

            {/* FORMULÁRIO DE ANEXAR / SUBSTITUIR NOTA FISCAL (Contador, Admin e Resp. Empresa) */}
            {userCanUpload ? (
              <View style={[styles.sectionCard, { borderColor: replacingInvId ? theme.warning : theme.primary }]}>
                <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }}>
                  <Text
                    style={[
                      styles.sectionTitle,
                      { color: replacingInvId ? theme.warning : theme.primary },
                    ]}
                  >
                    {replacingInvId
                      ? '🔄 Substituir Nota Fiscal Selecionada'
                      : '➕ Subir / Anexar Nota Fiscal (DANFE)'}
                  </Text>
                  {replacingInvId ? (
                    <TouchableOpacity onPress={() => setReplacingInvId(null)}>
                      <Text style={{ color: theme.textSecondary, fontSize: 12, fontWeight: '700' }}>
                        Cancelar substituição
                      </Text>
                    </TouchableOpacity>
                  ) : null}
                </View>

                <Text style={styles.sectionDesc}>
                  Envie o PDF da DANFE, XML ou foto legível da nota emitida pelo contador:
                </Text>

                <View style={styles.row2}>
                  <View style={{ flex: 1, minWidth: 140 }}>
                    <Text style={styles.inputLabel}>Número da NF</Text>
                    <TextInput
                      style={styles.input}
                      value={numeroNf}
                      onChangeText={setNumeroNf}
                      placeholder="Ex: 004128"
                      placeholderTextColor={theme.textMuted}
                      keyboardType="numeric"
                    />
                  </View>
                  <View style={{ flex: 1, minWidth: 140 }}>
                    <Text style={styles.inputLabel}>Valor da NF (R$)</Text>
                    <TextInput
                      style={styles.input}
                      value={valorNf}
                      onChangeText={setValorNf}
                      placeholder={service.valor ? String(service.valor) : 'Ex: 1500.00'}
                      placeholderTextColor={theme.textMuted}
                      keyboardType="numeric"
                    />
                  </View>
                </View>

                <Text style={styles.inputLabel}>Observação (Opcional)</Text>
                <TextInput
                  style={styles.input}
                  value={observacao}
                  onChangeText={setObservacao}
                  placeholder="Ex: Nota referente a reparo elétrico e montagem de cabine"
                  placeholderTextColor={theme.textMuted}
                />

                <View style={{ marginVertical: 8 }}>
                  {Platform.OS === 'web' ? (
                    <View style={styles.filePickerWrap}>
                      <input
                        type="file"
                        accept=".pdf,image/*,.xml"
                        id="nf-file-input"
                        style={{ display: 'none' }}
                        onChange={handlePickFileWeb}
                      />
                      <label htmlFor="nf-file-input" style={webBtnStyle(theme)}>
                        📁 Selecionar Arquivo (PDF, Imagem ou XML)
                      </label>
                    </View>
                  ) : (
                    <View style={{ flexDirection: 'row', gap: 8, flexWrap: 'wrap' }}>
                      <TouchableOpacity
                        style={[styles.pickFileBtn, { flex: 1 }]}
                        onPress={() => handlePickFileNative(true)}
                      >
                        <Text style={styles.pickFileBtnText}>📸 Fotografar NF</Text>
                      </TouchableOpacity>
                      <TouchableOpacity
                        style={[styles.pickFileBtn, { flex: 1 }]}
                        onPress={() => handlePickFileNative(false)}
                      >
                        <Text style={styles.pickFileBtnText}>🖼️ Escolher da Galeria</Text>
                      </TouchableOpacity>
                    </View>
                  )}

                  {selectedFile && (
                    <View style={styles.selectedFileBox}>
                      <Text style={styles.selectedFileName} numberOfLines={1}>
                        ✓ {selectedFile.name}
                      </Text>
                      <Text style={styles.selectedFileSize}>{selectedFile.size}</Text>
                    </View>
                  )}
                </View>

                <TouchableOpacity
                  style={[styles.uploadSubmitBtn, (!selectedFile || submitting) && { opacity: 0.6 }]}
                  onPress={handleUploadInvoice}
                  disabled={!selectedFile || submitting}
                >
                  {submitting ? (
                    <ActivityIndicator color="#fff" />
                  ) : (
                    <Text style={styles.uploadSubmitBtnText}>
                      {replacingInvId ? 'Confirmar Substituição da NF' : 'Salvar e Anexar Nota Fiscal'}
                    </Text>
                  )}
                </TouchableOpacity>
              </View>
            ) : (
              <View style={styles.emptyBox}>
                <Text style={styles.emptyText}>
                  🔒 Somente o Contador, Responsável Fiscal, Dono da Empresa ou Administrador podem anexar ou substituir arquivos de Nota Fiscal. Você pode visualizar e compartilhar as notas já emitidas acima.
                </Text>
              </View>
            )}
          </ScrollView>
        </View>
      </View>
    </Modal>
  );
}

const webBtnStyle = (theme) => ({
  display: 'inline-block',
  backgroundColor: theme.card,
  border: `1px solid ${theme.borderStrong}`,
  color: theme.text,
  padding: '12px 18px',
  borderRadius: '10px',
  cursor: 'pointer',
  fontWeight: '700',
  fontSize: '14px',
  textAlign: 'center',
});

function getStyles(theme) {
  return StyleSheet.create({
    modalOverlay: {
      flex: 1,
      backgroundColor: theme.modalOverlay,
      justifyContent: 'center',
      alignItems: 'center',
      padding: 16,
    },
    modalContainer: {
      width: '100%',
      maxWidth: 660,
      maxHeight: '92%',
      backgroundColor: theme.card,
      borderRadius: 18,
      overflow: 'hidden',
      borderWidth: 1,
      borderColor: theme.border,
      flexDirection: 'column',
    },
    modalHeader: {
      paddingHorizontal: 20,
      paddingVertical: 16,
      borderBottomWidth: 1,
      borderBottomColor: theme.border,
      flexDirection: 'row',
      justifyContent: 'space-between',
      alignItems: 'center',
      backgroundColor: theme.cardAlt,
      gap: 10,
    },
    modalTitle: {
      fontSize: 17,
      fontWeight: '800',
      color: theme.text,
    },
    modalSub: {
      fontSize: 12,
      color: theme.textSecondary,
      marginTop: 2,
    },
    closeBtn: {
      backgroundColor: theme.border,
      width: 32,
      height: 32,
      borderRadius: 16,
      alignItems: 'center',
      justifyContent: 'center',
    },
    closeBtnText: {
      color: theme.text,
      fontSize: 16,
      fontWeight: '700',
    },
    scrollArea: {
      padding: 18,
      gap: 16,
    },
    sectionCard: {
      backgroundColor: theme.cardAlt,
      borderWidth: 1,
      borderColor: theme.border,
      borderRadius: 14,
      padding: 16,
      gap: 10,
    },
    sectionTitle: {
      fontSize: 15,
      fontWeight: '800',
      color: theme.text,
    },
    sectionDesc: {
      fontSize: 12,
      color: theme.textSecondary,
      lineHeight: 18,
    },
    workflowGrid: {
      flexDirection: 'row',
      flexWrap: 'wrap',
      gap: 8,
      marginTop: 4,
    },
    workflowBtn: {
      backgroundColor: theme.card,
      borderWidth: 1,
      borderColor: theme.borderStrong,
      paddingHorizontal: 12,
      paddingVertical: 8,
      borderRadius: 9,
    },
    workflowBtnActive: {
      backgroundColor: theme.primary,
      borderColor: theme.primary,
    },
    workflowBtnLocked: {
      opacity: 0.52,
      borderStyle: 'dashed',
    },
    workflowBtnText: {
      color: theme.text,
      fontSize: 12,
      fontWeight: '600',
    },
    workflowBtnTextActive: {
      color: '#fff',
      fontWeight: '800',
    },
    auditBox: {
      backgroundColor: theme.card,
      borderWidth: 1,
      borderColor: theme.border,
      borderRadius: 8,
      padding: 10,
      marginTop: 4,
      gap: 4,
    },
    auditText: {
      fontSize: 12,
      color: theme.textSecondary,
    },
    emptyBox: {
      padding: 14,
      alignItems: 'center',
      backgroundColor: theme.card,
      borderRadius: 10,
      borderWidth: 1,
      borderColor: theme.border,
    },
    emptyText: {
      color: theme.textMuted,
      fontSize: 12,
      textAlign: 'center',
      lineHeight: 18,
    },
    invoiceItemCard: {
      backgroundColor: theme.card,
      borderWidth: 1,
      borderColor: theme.border,
      borderRadius: 12,
      padding: 14,
      flexDirection: 'row',
      justifyContent: 'space-between',
      alignItems: 'center',
      flexWrap: 'wrap',
      gap: 10,
    },
    invActionsCol: {
      alignItems: 'flex-end',
      gap: 4,
    },
    invoiceNumber: {
      fontSize: 14,
      fontWeight: '800',
      color: theme.text,
    },
    invoiceVal: {
      fontSize: 13,
      fontWeight: '700',
      color: theme.success,
      backgroundColor: theme.cardAlt,
      paddingHorizontal: 8,
      paddingVertical: 2,
      borderRadius: 6,
    },
    invoiceFileName: {
      fontSize: 12,
      color: theme.textSecondary,
      marginTop: 4,
    },
    invoiceMeta: {
      fontSize: 11,
      color: theme.textMuted,
      marginTop: 2,
    },
    invoiceObs: {
      fontSize: 12,
      color: theme.primary,
      marginTop: 4,
      fontStyle: 'italic',
    },
    previewBtn: {
      backgroundColor: theme.cardAlt,
      borderWidth: 1,
      borderColor: theme.borderStrong,
      paddingHorizontal: 11,
      paddingVertical: 6,
      borderRadius: 8,
    },
    previewBtnText: {
      color: theme.text,
      fontWeight: '700',
      fontSize: 12,
    },
    downloadBtn: {
      backgroundColor: theme.primarySoft,
      borderWidth: 1,
      borderColor: theme.primary,
      paddingHorizontal: 11,
      paddingVertical: 6,
      borderRadius: 8,
    },
    downloadBtnText: {
      color: theme.primary,
      fontWeight: '700',
      fontSize: 12,
    },
    removeInvBtnText: {
      color: theme.danger,
      fontSize: 11,
      fontWeight: '700',
    },
    row2: {
      flexDirection: 'row',
      gap: 12,
      flexWrap: 'wrap',
    },
    inputLabel: {
      fontSize: 12,
      fontWeight: '700',
      color: theme.textSecondary,
      marginBottom: 4,
    },
    input: {
      backgroundColor: theme.card,
      borderWidth: 1,
      borderColor: theme.border,
      borderRadius: 10,
      paddingHorizontal: 12,
      paddingVertical: 10,
      color: theme.text,
      fontSize: 14,
    },
    filePickerWrap: {
      marginVertical: 4,
    },
    pickFileBtn: {
      backgroundColor: theme.card,
      borderWidth: 1,
      borderColor: theme.borderStrong,
      paddingVertical: 12,
      paddingHorizontal: 14,
      borderRadius: 10,
      alignItems: 'center',
    },
    pickFileBtnText: {
      color: theme.text,
      fontWeight: '700',
      fontSize: 13,
    },
    selectedFileBox: {
      flexDirection: 'row',
      justifyContent: 'space-between',
      alignItems: 'center',
      backgroundColor: theme.card,
      borderWidth: 1,
      borderColor: theme.success,
      padding: 10,
      borderRadius: 8,
      marginTop: 8,
      gap: 8,
    },
    selectedFileName: {
      flex: 1,
      color: theme.success,
      fontSize: 13,
      fontWeight: '700',
    },
    selectedFileSize: {
      color: theme.textMuted,
      fontSize: 12,
    },
    uploadSubmitBtn: {
      backgroundColor: theme.primary,
      paddingVertical: 13,
      borderRadius: 12,
      alignItems: 'center',
      justifyContent: 'center',
      marginTop: 6,
    },
    uploadSubmitBtnText: {
      color: '#fff',
      fontWeight: '800',
      fontSize: 14,
    },
  });
}
