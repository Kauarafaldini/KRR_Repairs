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

// Extrai dados automaticamente caso o arquivo seja um XML de NFS-e / DANFE
function parseXmlMetadata(xmlText) {
  const getTag = (tags) => {
    for (const t of tags) {
      const m = xmlText.match(new RegExp(`<${t}[^>]*>([^<]+)</${t}>`, 'i'));
      if (m && m[1]) return m[1].trim();
    }
    return '';
  };

  const numeroNf = getTag(['Numero', 'nNF', 'NumeroNfse']);
  const valorRaw = getTag(['ValorServicos', 'ValorLiquidoNfse', 'vNF', 'vServ']);
  const dataRaw = getTag(['DataEmissao', 'dhEmi', 'dEmi']);
  const discriminacao = getTag(['Discriminacao', 'xProd', 'infCpl']);
  const cliente = getTag(['RazaoSocial', 'xNome']);

  const ssMatch = discriminacao.match(/\bSS\s*#?\s*(\d{4,10})\b/i);
  const chassiMatch = discriminacao.match(/\b(\d{6,8}|[A-HJ-NPR-Z0-9]{17})\b/i);
  const placaMatch = discriminacao.match(/\b([A-Z]{3}-?[0-9][A-Z0-9][0-9]{2})\b/i);

  return {
    numeroNf,
    valor: valorRaw ? String(Number(valorRaw.replace(',', '.')) || '') : '',
    dataEmissao: dataRaw ? dataRaw.slice(0, 10) : new Date().toISOString().slice(0, 10),
    descricao: discriminacao.slice(0, 260),
    cliente,
    ss: ssMatch ? ssMatch[1] : '',
    chassi: chassiMatch ? chassiMatch[1] : '',
    placa: placaMatch ? placaMatch[1].toUpperCase() : '',
  };
}

export default function BatchInvoiceImportModal({
  visible,
  existingServices = [],
  onClose,
  onImported,
  theme,
}) {
  const styles = getStyles(theme);
  const { canSeeCompanyFinance } = useAuth();
  const defaultPayment = canSeeCompanyFinance ? 'recebido' : 'a_receber';

  const [items, setItems] = useState([]);
  const [importing, setImporting] = useState(false);
  const [progressText, setProgressText] = useState('');

  if (!visible) return null;

  const notify = (title, msg) => {
    if (Platform.OS === 'web' && typeof window !== 'undefined') {
      window.alert(`${title}: ${msg}`);
    } else {
      Alert.alert(title, msg);
    }
  };

  const autoMatchServiceId = (ss, chassi, placa) => {
    if (!existingServices.length) return '';
    const found = existingServices.find((s) => {
      if (ss && String(s.ss || s.ordem).trim() === String(ss).trim()) return true;
      if (chassi && String(s.chassi).toUpperCase().trim() === String(chassi).toUpperCase().trim()) {
        return !s.nfEmitida;
      }
      if (placa && String(s.placa).toUpperCase().trim() === String(placa).toUpperCase().trim()) {
        return !s.nfEmitida;
      }
      return false;
    });
    return found ? found.id : '';
  };

  const handleWebMultiSelect = async (e) => {
    const files = Array.from(e.target?.files || []);
    if (!files.length) return;

    const readPromises = files.map(
      (file) =>
        new Promise((resolve) => {
          const reader = new FileReader();
          reader.onload = () => {
            const dataUrl = String(reader.result || '');
            const digits = file.name.match(/\d+/g);
            const fallbackNf = digits ? digits[0] : '';

            if (file.name.toLowerCase().endsWith('.xml') || file.type.includes('xml')) {
              const textReader = new FileReader();
              textReader.onload = () => {
                const meta = parseXmlMetadata(String(textReader.result || ''));
                resolve({
                  uid: `batch-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
                  nomeArquivo: file.name,
                  tipoArquivo: file.type || 'text/xml',
                  urlArquivo: dataUrl,
                  numeroNf: meta.numeroNf || fallbackNf,
                  ss: meta.ss || (meta.numeroNf ? `NF-${meta.numeroNf}` : ''),
                  chassi: meta.chassi || '',
                  placa: meta.placa || '',
                  cliente: meta.cliente || '',
                  valor: meta.valor || '',
                  descricao: meta.descricao || 'Nota Fiscal já emitida (importada)',
                  dataEmissaoNf: meta.dataEmissao || new Date().toISOString().slice(0, 10),
                  pagamentoStatus: defaultPayment,
                  serviceId: autoMatchServiceId(meta.ss, meta.chassi, meta.placa),
                });
              };
              textReader.readAsText(file);
            } else {
              resolve({
                uid: `batch-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
                nomeArquivo: file.name,
                tipoArquivo: file.type || 'application/pdf',
                urlArquivo: dataUrl,
                numeroNf: fallbackNf,
                ss: fallbackNf ? `NF-${fallbackNf}` : '',
                chassi: '',
                placa: '',
                cliente: '',
                valor: '',
                descricao: 'Nota Fiscal emitida (importada em lote)',
                dataEmissaoNf: new Date().toISOString().slice(0, 10),
                pagamentoStatus: defaultPayment,
                serviceId: '',
              });
            }
          };
          reader.readAsDataURL(file);
        })
    );

    const parsedItems = await Promise.all(readPromises);
    setItems((prev) => [...prev, ...parsedItems]);
  };

  const handleNativeMultiSelect = () => {
    launchImageLibrary(
      { mediaType: 'photo', selectionLimit: 0, quality: 0.82, includeBase64: true },
      (res) => {
        if (res?.didCancel || !res?.assets?.length) return;
        const added = res.assets.map((asset, idx) => {
          const digits = (asset.fileName || '').match(/\d+/g);
          const nfGuess = digits ? digits[0] : '';
          const dataUrl = asset.base64?.startsWith('data:')
            ? asset.base64
            : `data:${asset.type || 'image/jpeg'};base64,${asset.base64}`;
          return {
            uid: `batch-${Date.now()}-${idx}`,
            nomeArquivo: asset.fileName || `NF_${idx + 1}.jpg`,
            tipoArquivo: asset.type || 'image/jpeg',
            urlArquivo: dataUrl,
            numeroNf: nfGuess,
            ss: nfGuess ? `NF-${nfGuess}` : '',
            chassi: '',
            placa: '',
            cliente: '',
            valor: '',
            descricao: 'Nota Fiscal emitida (importada pelo celular)',
            dataEmissaoNf: new Date().toISOString().slice(0, 10),
            pagamentoStatus: defaultPayment,
            serviceId: '',
          };
        });
        setItems((prev) => [...prev, ...added]);
      }
    );
  };

  const updateItemField = (uid, field, val) => {
    setItems((prev) => prev.map((it) => (it.uid === uid ? { ...it, [field]: val } : it)));
  };

  const removeItem = (uid) => {
    setItems((prev) => prev.filter((it) => it.uid !== uid));
  };

  const markAllPaymentStatus = (status) => {
    setItems((prev) => prev.map((it) => ({ ...it, pagamentoStatus: status })));
  };

  const handleRunImport = async () => {
    if (items.length === 0) {
      notify('Atenção', 'Adicione ao menos um arquivo de Nota Fiscal para importar.');
      return;
    }

    setImporting(true);
    let successCount = 0;
    try {
      // Envia 1 por 1 sequencialmente para nunca estourar memória do Render
      for (let i = 0; i < items.length; i++) {
        const it = items[i];
        setProgressText(`Importando nota ${i + 1} de ${items.length} (${it.nomeArquivo})...`);
        await api.importSingleInvoice({
          serviceId: it.serviceId || undefined,
          numeroNf: it.numeroNf,
          ss: it.ss || `NF-${it.numeroNf || i + 1}`,
          chassi: it.chassi || it.placa || `NF-${it.numeroNf || i + 1}`,
          placa: it.placa,
          cliente: it.cliente,
          descricao: it.descricao,
          valor: Number(String(it.valor || '0').replace(',', '.')) || 0,
          dataEmissaoNf: it.dataEmissaoNf || new Date().toISOString(),
          pagamentoStatus: it.pagamentoStatus,
          nomeArquivo: it.nomeArquivo,
          tipoArquivo: it.tipoArquivo,
          urlArquivo: it.urlArquivo,
        });
        successCount += 1;
      }

      setItems([]);
      setProgressText('');
      notify('Importação Concluída', `${successCount} Nota(s) Fiscal(is) importada(s) com sucesso!`);
      if (onImported) onImported();
      onClose();
    } catch (err) {
      notify(
        'Aviso na Importação',
        `Foram importadas ${successCount} nota(s). Erro no item atual: ${err.message}`
      );
      if (successCount > 0 && onImported) onImported();
    } finally {
      setImporting(false);
      setProgressText('');
    }
  };

  const pendingServices = existingServices.filter((s) => !s.nfEmitida);

  return (
    <Modal visible={visible} transparent animationType="slide" onRequestClose={onClose}>
      <View style={styles.overlay}>
        <View style={styles.container}>
          <View style={styles.header}>
            <View style={{ flex: 1 }}>
              <Text style={styles.title}>📥 Subir Notas Fiscais Já Emitidas (Lote)</Text>
              <Text style={styles.sub}>
                Selecione várias DANFEs (PDF, XML ou Fotos) de uma vez para registrar seu histórico ou vincular a caminhões.
              </Text>
            </View>
            <TouchableOpacity style={styles.closeBtn} onPress={onClose} disabled={importing}>
              <Text style={styles.closeBtnText}>✕</Text>
            </TouchableOpacity>
          </View>

          <ScrollView contentContainerStyle={styles.body}>
            {/* Botão de Seleção Múltipla */}
            <View style={styles.dropBox}>
              {Platform.OS === 'web' ? (
                <>
                  <input
                    id="batch-nf-input"
                    type="file"
                    multiple
                    accept=".pdf,image/*,.xml"
                    style={{ display: 'none' }}
                    onChange={handleWebMultiSelect}
                  />
                  <label htmlFor="batch-nf-input" style={webMultiLabelStyle(theme)}>
                    📂 Selecionar Vários Arquivos de Notas (PDF, XML ou Imagens)
                  </label>
                </>
              ) : (
                <TouchableOpacity style={styles.pickMobileBtn} onPress={handleNativeMultiSelect}>
                  <Text style={styles.pickMobileBtnText}>
                    🖼️ Selecionar Várias Fotos de Notas na Galeria
                  </Text>
                </TouchableOpacity>
              )}
              <Text style={styles.dropHint}>
                Dica: Arquivos XML preenchem Número da NF, Valor, Cliente e Data automaticamente!
              </Text>
            </View>

            {items.length > 0 && (
              <View style={styles.bulkBar}>
                <Text style={{ color: theme.text, fontWeight: '800', fontSize: 13 }}>
                  📋 {items.length} arquivo(s) na fila
                </Text>
                {canSeeCompanyFinance ? (
                  <View style={{ flexDirection: 'row', gap: 8, flexWrap: 'wrap' }}>
                    <TouchableOpacity
                      style={styles.smallBulkBtn}
                      onPress={() => markAllPaymentStatus('recebido')}
                    >
                      <Text style={styles.smallBulkText}>✅ Todas Já Recebidas</Text>
                    </TouchableOpacity>
                    <TouchableOpacity
                      style={styles.smallBulkBtn}
                      onPress={() => markAllPaymentStatus('a_receber')}
                    >
                      <Text style={styles.smallBulkText}>⏳ Todas A Receber (D+15)</Text>
                    </TouchableOpacity>
                  </View>
                ) : null}
              </View>
            )}

            {items.map((it, index) => (
              <View key={it.uid} style={styles.itemCard}>
                <View style={styles.itemTop}>
                  <Text style={styles.itemFileTitle} numberOfLines={1}>
                    #{index + 1} • 📁 {it.nomeArquivo}
                  </Text>
                  <TouchableOpacity onPress={() => removeItem(it.uid)}>
                    <Text style={{ color: theme.danger, fontWeight: '700', fontSize: 12 }}>
                      Remover
                    </Text>
                  </TouchableOpacity>
                </View>

                {/* Vincular a SS aberta opcional */}
                {pendingServices.length > 0 && (
                  <View style={{ marginBottom: 8 }}>
                    <Text style={styles.label}>Vincular a caminhão já cadastrado (opcional):</Text>
                    <ScrollView horizontal showsHorizontalScrollIndicator={false}>
                      <View style={{ flexDirection: 'row', gap: 6 }}>
                        <TouchableOpacity
                          style={[
                            styles.linkChip,
                            !it.serviceId && { backgroundColor: theme.primary, borderColor: theme.primary },
                          ]}
                          onPress={() => updateItemField(it.uid, 'serviceId', '')}
                        >
                          <Text
                            style={{
                              fontSize: 11,
                              fontWeight: '700',
                              color: !it.serviceId ? '#fff' : theme.textSecondary,
                            }}
                          >
                            + Criar Novo Registro
                          </Text>
                        </TouchableOpacity>
                        {pendingServices.slice(0, 12).map((svc) => {
                          const active = it.serviceId === svc.id;
                          return (
                            <TouchableOpacity
                              key={svc.id}
                              style={[
                                styles.linkChip,
                                active && { backgroundColor: theme.primary, borderColor: theme.primary },
                              ]}
                              onPress={() => {
                                updateItemField(it.uid, 'serviceId', svc.id);
                                if (!it.valor && svc.valor) {
                                  updateItemField(it.uid, 'valor', String(svc.valor));
                                }
                              }}
                            >
                              <Text
                                style={{
                                  fontSize: 11,
                                  fontWeight: '700',
                                  color: active ? '#fff' : theme.text,
                                }}
                              >
                                SS #{svc.ss || svc.ordem} ({svc.chassi})
                              </Text>
                            </TouchableOpacity>
                          );
                        })}
                      </View>
                    </ScrollView>
                  </View>
                )}

                <View style={styles.fieldsGrid}>
                  <View style={styles.fieldCol}>
                    <Text style={styles.label}>Nº da NF</Text>
                    <TextInput
                      style={styles.input}
                      value={it.numeroNf}
                      onChangeText={(v) => updateItemField(it.uid, 'numeroNf', v)}
                      placeholder="Ex: 412"
                      placeholderTextColor={theme.textMuted}
                    />
                  </View>
                  <View style={styles.fieldCol}>
                    <Text style={styles.label}>Valor R$</Text>
                    <TextInput
                      style={styles.input}
                      value={it.valor}
                      onChangeText={(v) => updateItemField(it.uid, 'valor', v)}
                      placeholder="Ex: 850.00"
                      keyboardType="numeric"
                      placeholderTextColor={theme.textMuted}
                    />
                  </View>
                  <View style={styles.fieldCol}>
                    <Text style={styles.label}>Data Emissão (DD/MM/AAAA)</Text>
                    <TextInput
                      style={styles.input}
                      value={it.dataEmissaoNf}
                      onChangeText={(v) => updateItemField(it.uid, 'dataEmissaoNf', v)}
                      placeholder="15/11/2026 ou 2026-11-15"
                      placeholderTextColor={theme.textMuted}
                    />
                  </View>
                </View>

                {!it.serviceId && (
                  <View style={styles.fieldsGrid}>
                    <View style={styles.fieldCol}>
                      <Text style={styles.label}>SS / Ordem</Text>
                      <TextInput
                        style={styles.input}
                        value={it.ss}
                        onChangeText={(v) => updateItemField(it.uid, 'ss', v)}
                        placeholder="Ex: 3396680"
                        placeholderTextColor={theme.textMuted}
                      />
                    </View>
                    <View style={styles.fieldCol}>
                      <Text style={styles.label}>Chassi / Identificação</Text>
                      <TextInput
                        style={styles.input}
                        value={it.chassi}
                        onChangeText={(v) => updateItemField(it.uid, 'chassi', v)}
                        placeholder="Ex: 00887527"
                        placeholderTextColor={theme.textMuted}
                      />
                    </View>
                    <View style={styles.fieldCol}>
                      <Text style={styles.label}>Placa (Opcional)</Text>
                      <TextInput
                        style={styles.input}
                        value={it.placa}
                        onChangeText={(v) => updateItemField(it.uid, 'placa', v)}
                        placeholder="RDZ5C77"
                        autoCapitalize="characters"
                        placeholderTextColor={theme.textMuted}
                      />
                    </View>
                  </View>
                )}

                {canSeeCompanyFinance ? (
                  <View style={{ flexDirection: 'row', gap: 8, marginTop: 6 }}>
                    <TouchableOpacity
                      style={[
                        styles.payToggle,
                        it.pagamentoStatus === 'recebido' && {
                          backgroundColor: theme.successSoft,
                          borderColor: theme.success,
                        },
                      ]}
                      onPress={() => updateItemField(it.uid, 'pagamentoStatus', 'recebido')}
                    >
                      <Text
                        style={{
                          fontSize: 12,
                          fontWeight: '700',
                          color:
                            it.pagamentoStatus === 'recebido' ? theme.success : theme.textSecondary,
                        }}
                      >
                        ✅ Já Creditada na Conta
                      </Text>
                    </TouchableOpacity>
                    <TouchableOpacity
                      style={[
                        styles.payToggle,
                        it.pagamentoStatus === 'a_receber' && {
                          backgroundColor: theme.warningSoft,
                          borderColor: theme.warning,
                        },
                      ]}
                      onPress={() => updateItemField(it.uid, 'pagamentoStatus', 'a_receber')}
                    >
                      <Text
                        style={{
                          fontSize: 12,
                          fontWeight: '700',
                          color:
                            it.pagamentoStatus === 'a_receber' ? theme.warning : theme.textSecondary,
                        }}
                      >
                        ⏳ A Receber (D+15 da emissão)
                      </Text>
                    </TouchableOpacity>
                  </View>
                ) : null}
              </View>
            ))}
          </ScrollView>

          <View style={styles.footer}>
            {progressText ? (
              <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8, marginBottom: 8 }}>
                <ActivityIndicator size="small" color={theme.primary} />
                <Text style={{ color: theme.primary, fontSize: 12, fontWeight: '700' }}>
                  {progressText}
                </Text>
              </View>
            ) : null}

            <TouchableOpacity
              style={[styles.importBtn, (items.length === 0 || importing) && { opacity: 0.6 }]}
              onPress={handleRunImport}
              disabled={items.length === 0 || importing}
            >
              <Text style={styles.importBtnText}>
                {importing
                  ? 'Importando Notas...'
                  : `📥 Confirmar Importação (${items.length} nota${items.length === 1 ? '' : 's'})`}
              </Text>
            </TouchableOpacity>
          </View>
        </View>
      </View>
    </Modal>
  );
}

const webMultiLabelStyle = (theme) => ({
  display: 'inline-block',
  backgroundColor: theme.primary,
  color: '#fff',
  padding: '12px 20px',
  borderRadius: '10px',
  cursor: 'pointer',
  fontWeight: '800',
  fontSize: '14px',
  textAlign: 'center',
});

function getStyles(theme) {
  return StyleSheet.create({
    overlay: {
      flex: 1,
      backgroundColor: theme.modalOverlay,
      justifyContent: 'center',
      alignItems: 'center',
      padding: 14,
    },
    container: {
      width: '100%',
      maxWidth: 740,
      maxHeight: '92%',
      backgroundColor: theme.card,
      borderRadius: 18,
      borderWidth: 1,
      borderColor: theme.border,
      overflow: 'hidden',
    },
    header: {
      paddingHorizontal: 20,
      paddingVertical: 16,
      backgroundColor: theme.cardAlt,
      borderBottomWidth: 1,
      borderBottomColor: theme.border,
      flexDirection: 'row',
      alignItems: 'center',
      gap: 12,
    },
    title: {
      fontSize: 17,
      fontWeight: '800',
      color: theme.text,
    },
    sub: {
      fontSize: 12,
      color: theme.textSecondary,
      marginTop: 2,
    },
    closeBtn: {
      width: 32,
      height: 32,
      borderRadius: 16,
      backgroundColor: theme.border,
      alignItems: 'center',
      justifyContent: 'center',
    },
    closeBtnText: {
      color: theme.text,
      fontWeight: '800',
      fontSize: 15,
    },
    body: {
      padding: 18,
      gap: 12,
    },
    dropBox: {
      backgroundColor: theme.cardAlt,
      borderWidth: 1,
      borderStyle: 'dashed',
      borderColor: theme.primary,
      borderRadius: 14,
      padding: 18,
      alignItems: 'center',
      gap: 8,
    },
    dropHint: {
      fontSize: 11,
      color: theme.textSecondary,
      textAlign: 'center',
    },
    pickMobileBtn: {
      backgroundColor: theme.primary,
      paddingHorizontal: 18,
      paddingVertical: 12,
      borderRadius: 10,
    },
    pickMobileBtnText: {
      color: '#fff',
      fontWeight: '800',
      fontSize: 13,
    },
    bulkBar: {
      flexDirection: 'row',
      justifyContent: 'space-between',
      alignItems: 'center',
      flexWrap: 'wrap',
      gap: 8,
      paddingVertical: 4,
    },
    smallBulkBtn: {
      backgroundColor: theme.cardAlt,
      borderWidth: 1,
      borderColor: theme.borderStrong,
      paddingHorizontal: 10,
      paddingVertical: 6,
      borderRadius: 8,
    },
    smallBulkText: {
      color: theme.text,
      fontSize: 11,
      fontWeight: '700',
    },
    itemCard: {
      backgroundColor: theme.cardAlt,
      borderWidth: 1,
      borderColor: theme.border,
      borderRadius: 12,
      padding: 14,
      gap: 8,
    },
    itemTop: {
      flexDirection: 'row',
      justifyContent: 'space-between',
      alignItems: 'center',
      gap: 10,
    },
    itemFileTitle: {
      flex: 1,
      fontSize: 13,
      fontWeight: '800',
      color: theme.text,
    },
    linkChip: {
      backgroundColor: theme.card,
      borderWidth: 1,
      borderColor: theme.borderStrong,
      paddingHorizontal: 10,
      paddingVertical: 6,
      borderRadius: 8,
    },
    fieldsGrid: {
      flexDirection: 'row',
      flexWrap: 'wrap',
      gap: 8,
    },
    fieldCol: {
      flex: 1,
      minWidth: 140,
    },
    label: {
      fontSize: 11,
      fontWeight: '700',
      color: theme.textSecondary,
      marginBottom: 4,
    },
    input: {
      backgroundColor: theme.card,
      borderWidth: 1,
      borderColor: theme.border,
      borderRadius: 8,
      paddingHorizontal: 10,
      paddingVertical: 8,
      color: theme.text,
      fontSize: 13,
    },
    payToggle: {
      flex: 1,
      backgroundColor: theme.card,
      borderWidth: 1,
      borderColor: theme.border,
      borderRadius: 8,
      paddingVertical: 8,
      paddingHorizontal: 10,
      alignItems: 'center',
    },
    footer: {
      padding: 16,
      borderTopWidth: 1,
      borderTopColor: theme.border,
      backgroundColor: theme.cardAlt,
    },
    importBtn: {
      backgroundColor: theme.primary,
      paddingVertical: 14,
      borderRadius: 12,
      alignItems: 'center',
    },
    importBtnText: {
      color: '#fff',
      fontWeight: '800',
      fontSize: 14,
    },
  });
}
