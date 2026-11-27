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
import { launchImageLibrary } from 'react-native-image-picker';
import { api } from '../services/api';
import { useAuth } from '../context/AuthContext';

export default function InvoiceManagerModal({ visible, service, onClose, onUpdated, theme }) {
  const styles = getStyles(theme);
  const { user } = useAuth();

  const [numeroNf, setNumeroNf] = useState('');
  const [valorNf, setValorNf] = useState('');
  const [observacao, setObservacao] = useState('');
  const [selectedFile, setSelectedFile] = useState(null); // { name, type, base64, size }
  const [submitting, setSubmitting] = useState(false);
  const [tramitando, setTramitando] = useState(false);

  if (!visible || !service) return null;

  const invoices = Array.isArray(service.notasFiscais) ? service.notasFiscais : [];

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

    if (file.size > 15 * 1024 * 1024) {
      notify('Arquivo Grande', 'O tamanho máximo da nota fiscal é 15MB.');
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
        // Tenta extrair números do nome do arquivo
        const digits = file.name.match(/\d+/g);
        if (digits) setNumeroNf(digits.join(''));
      }
    };
    reader.readAsDataURL(file);
  };

  const handlePickFileNative = () => {
    launchImageLibrary({ mediaType: 'photo', quality: 0.85, includeBase64: true }, (response) => {
      if (response.didCancel || response.errorCode) return;
      const asset = response.assets?.[0];
      if (!asset) return;

      const dataUrl = asset.base64?.startsWith('data:')
        ? asset.base64
        : `data:${asset.type || 'image/jpeg'};base64,${asset.base64}`;

      setSelectedFile({
        name: asset.fileName || `foto_nf_${Date.now()}.jpg`,
        type: asset.type || 'image/jpeg',
        base64: dataUrl,
        size: asset.fileSize ? (asset.fileSize / 1024).toFixed(1) + ' KB' : '',
      });
    });
  };

  const handleUploadInvoice = async () => {
    if (!selectedFile) {
      notify('Atenção', 'Selecione ou fotografe o arquivo/foto da Nota Fiscal (PDF ou Imagem).');
      return;
    }

    setSubmitting(true);
    try {
      const updated = await api.attachInvoice(service.id, {
        numeroNf: numeroNf.trim() || service.numeroNf || '',
        nomeArquivo: selectedFile.name,
        tipoArquivo: selectedFile.type,
        urlArquivo: selectedFile.base64,
        valorNf: valorNf ? Number(valorNf.replace(',', '.')) : service.valor || 0,
        observacao: observacao.trim(),
      });
      setSelectedFile(null);
      setNumeroNf('');
      setValorNf('');
      setObservacao('');
      notify('Sucesso', 'Nota Fiscal anexada com sucesso!');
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
    setTramitando(true);
    try {
      const updated = await api.updateWorkflowStatus(service.id, newWorkflowStatus);
      notify('Sucesso', `Status atualizado para: ${updated.status}`);
      if (onUpdated) onUpdated(updated);
    } catch (err) {
      notify('Erro', err.message || 'Falha ao alterar status de tramitação.');
    } finally {
      setTramitando(false);
    }
  };

  const handleDownloadInvoice = (inv) => {
    if (Platform.OS === 'web' && typeof window !== 'undefined') {
      const link = document.createElement('a');
      link.href = inv.urlArquivo;
      link.download = inv.nomeArquivo || `Nota_Fiscal_${inv.numeroNf || 'DANFE'}.pdf`;
      document.body.appendChild(link);
      link.click();
      document.body.removeChild(link);
    } else {
      notify('Nota Fiscal', `Arquivo disponível: ${inv.nomeArquivo}`);
    }
  };

  const currentWorkflow = service.workflowStatus || (service.nfEmitida ? 'nota_emitida' : 'em_servico');

  return (
    <Modal visible={visible} transparent animationType="slide" onRequestClose={onClose}>
      <View style={styles.modalOverlay}>
        <View style={styles.modalContainer}>
          {/* Header */}
          <View style={styles.modalHeader}>
            <View>
              <Text style={styles.modalTitle}>📄 Notas Fiscais & Tramitação</Text>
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
            {/* ETAPA DO FLUXO (WORKFLOW) */}
            <View style={styles.sectionCard}>
              <Text style={styles.sectionTitle}>🔄 Etapa do Fluxo / Tramitação</Text>
              <Text style={styles.sectionDesc}>
                Alterne a fase do serviço conforme as notas e manutenções forem concluídas:
              </Text>

              <View style={styles.workflowGrid}>
                {[
                  { key: 'em_servico', label: '1. Em Serviço', icon: '🔧' },
                  { key: 'finalizado_aguardando_liberacao', label: '2. Finalizado (Aguardando Liberação)', icon: '⏳' },
                  { key: 'liberado_faturamento', label: '3. Liberado p/ Faturamento', icon: '✅' },
                  { key: 'com_contador', label: '4. Em Faturamento (Com Contador)', icon: '👨‍💼' },
                  { key: 'nota_emitida', label: '5. Nota Emitida (Anexada)', icon: '📄' },
                  { key: 'concluido_enviado', label: '6. Concluído & Enviado ao Resp.', icon: '🚀' },
                ].map((step) => {
                  const isCurrent = currentWorkflow === step.key;
                  return (
                    <TouchableOpacity
                      key={step.key}
                      style={[styles.workflowBtn, isCurrent && styles.workflowBtnActive]}
                      onPress={() => handleUpdateWorkflow(step.key)}
                      disabled={tramitando}
                    >
                      <Text style={[styles.workflowBtnText, isCurrent && styles.workflowBtnTextActive]}>
                        {step.icon} {step.label}
                      </Text>
                    </TouchableOpacity>
                  );
                })}
              </View>

              {/* Informações de Liberação / Envio */}
              {(service.liberadoPor || service.enviadoResponsavelPor) && (
                <View style={styles.auditBox}>
                  {service.liberadoPor ? (
                    <Text style={styles.auditText}>
                      ✓ <Text style={{ fontWeight: '700' }}>Faturamento liberado por:</Text> {service.liberadoPor}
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
            </View>

            {/* NOTAS JÁ ANEXADAS */}
            <View style={styles.sectionCard}>
              <Text style={styles.sectionTitle}>
                📋 Notas Fiscais Emitidas ({invoices.length})
              </Text>
              {invoices.length === 0 ? (
                <View style={styles.emptyBox}>
                  <Text style={styles.emptyText}>
                    Nenhuma nota fiscal anexada a este serviço ainda.
                  </Text>
                </View>
              ) : (
                <View style={{ gap: 10 }}>
                  {invoices.map((inv, idx) => (
                    <View key={inv.id || idx} style={styles.invoiceItemCard}>
                      <View style={{ flex: 1 }}>
                        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
                          <Text style={styles.invoiceNumber}>
                            NF nº {inv.numeroNf || 'S/N'}
                          </Text>
                          {inv.valorNf > 0 && (
                            <Text style={styles.invoiceVal}>
                              R$ {Number(inv.valorNf).toLocaleString('pt-BR', { minimumFractionDigits: 2 })}
                            </Text>
                          )}
                        </View>
                        <Text style={styles.invoiceFileName}>📁 {inv.nomeArquivo}</Text>
                        <Text style={styles.invoiceMeta}>
                          Enviado por: {inv.enviadoPor || 'Usuário'} • {new Date(inv.enviadoEm || Date.now()).toLocaleDateString('pt-BR')}
                        </Text>
                        {inv.observacao ? (
                          <Text style={styles.invoiceObs}>Obs: {inv.observacao}</Text>
                        ) : null}
                      </View>

                      <View style={{ gap: 6, alignItems: 'flex-end' }}>
                        <TouchableOpacity
                          style={styles.downloadBtn}
                          onPress={() => handleDownloadInvoice(inv)}
                        >
                          <Text style={styles.downloadBtnText}>⬇️ Baixar</Text>
                        </TouchableOpacity>
                        <TouchableOpacity
                          style={styles.removeInvBtn}
                          onPress={() => handleRemoveInvoice(inv.id)}
                        >
                          <Text style={styles.removeInvBtnText}>Excluir</Text>
                        </TouchableOpacity>
                      </View>
                    </View>
                  ))}
                </View>
              )}
            </View>

            {/* FORMULÁRIO DE ANEXAR NOVA NOTA FISCAL */}
            <View style={[styles.sectionCard, { borderColor: theme.primary }]}>
              <Text style={[styles.sectionTitle, { color: theme.primary }]}>
                ➕ Subir / Anexar Nova Nota Fiscal
              </Text>
              <Text style={styles.sectionDesc}>
                Envie o arquivo PDF da DANFE ou foto legível da nota gerada pelo contador:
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

              <Text style={styles.inputLabel}>Observação / Descrição da Nota (Opcional)</Text>
              <TextInput
                style={styles.input}
                value={observacao}
                onChangeText={setObservacao}
                placeholder="Ex: Nota referente a reparo elétrico e montagem de cabine"
                placeholderTextColor={theme.textMuted}
              />

              {/* Botões de Escolher Arquivo */}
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
                      📁 Selecionar Arquivo (PDF ou Imagem)
                    </label>
                  </View>
                ) : (
                  <TouchableOpacity style={styles.pickFileBtn} onPress={handlePickFileNative}>
                    <Text style={styles.pickFileBtnText}>📷 Selecionar Foto / Arquivo da NF</Text>
                  </TouchableOpacity>
                )}

                {selectedFile && (
                  <View style={styles.selectedFileBox}>
                    <Text style={styles.selectedFileName}>✓ {selectedFile.name}</Text>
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
                  <Text style={styles.uploadSubmitBtnText}>Salvar e Anexar Nota Fiscal</Text>
                )}
              </TouchableOpacity>
            </View>
          </ScrollView>
        </View>
      </View>
    </Modal>
  );
}

const webBtnStyle = (theme) => ({
  display: 'inline-block',
  backgroundColor: theme.cardAlt,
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
      maxWidth: 620,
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
    },
    modalTitle: {
      fontSize: 18,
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
      marginTop: 6,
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
      fontSize: 13,
      textAlign: 'center',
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
      gap: 10,
    },
    invoiceNumber: {
      fontSize: 14,
      fontWeight: '800',
      color: theme.text,
    },
    invoiceVal: {
      fontSize: 13,
      fontWeight: '700',
      color: theme.success || '#10b981',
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
    downloadBtn: {
      backgroundColor: theme.primarySoft || theme.cardAlt,
      borderWidth: 1,
      borderColor: theme.primary,
      paddingHorizontal: 12,
      paddingVertical: 6,
      borderRadius: 8,
    },
    downloadBtnText: {
      color: theme.primary,
      fontWeight: '700',
      fontSize: 12,
    },
    removeInvBtn: {
      paddingHorizontal: 8,
      paddingVertical: 4,
    },
    removeInvBtnText: {
      color: theme.danger,
      fontSize: 11,
      fontWeight: '600',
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
      backgroundColor: theme.cardAlt,
      borderWidth: 1,
      borderColor: theme.borderStrong,
      paddingVertical: 12,
      paddingHorizontal: 16,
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
      backgroundColor: theme.card,
      borderWidth: 1,
      borderColor: theme.success || '#10b981',
      padding: 10,
      borderRadius: 8,
      marginTop: 8,
    },
    selectedFileName: {
      color: theme.success || '#10b981',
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
