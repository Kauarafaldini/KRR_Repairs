import React, { useState, useEffect, useCallback } from 'react';
import {
  View,
  Text,
  StyleSheet,
  TextInput,
  TouchableOpacity,
  ActivityIndicator,
  Platform,
  Alert,
} from 'react-native';
import { useTheme } from '../context/ThemeContext';
import { api } from '../services/api';

function formatCurrency(val) {
  return `R$ ${Number(val || 0).toLocaleString('pt-BR', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  })}`;
}

export default function ServiceCatalogConfigCard() {
  const { theme } = useTheme();
  const styles = getStyles(theme);

  const [catalog, setCatalog] = useState([]);
  const [loading, setLoading] = useState(true);

  const [novoNome, setNovoNome] = useState('');
  const [novoPreco, setNovoPreco] = useState('');
  const [adding, setAdding] = useState(false);

  // Mapa de edições inline de preços: { [id]: '850.00' }
  const [priceDrafts, setPriceDrafts] = useState({});
  const [savingId, setSavingId] = useState(null);

  const notify = (title, msg) => {
    if (Platform.OS === 'web' && typeof window !== 'undefined') {
      window.alert(`${title}: ${msg}`);
    } else {
      Alert.alert(title, msg);
    }
  };

  const loadCatalog = useCallback(async () => {
    setLoading(true);
    try {
      const list = await api.listCatalog();
      const arr = Array.isArray(list) ? list : [];
      setCatalog(arr);
      const drafts = {};
      arr.forEach((item) => {
        drafts[item.id] = item.valorPadrao > 0 ? String(item.valorPadrao) : '';
      });
      setPriceDrafts(drafts);
    } catch (err) {
      notify('Erro', err.message || 'Não foi possível carregar o catálogo de serviços.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadCatalog();
  }, [loadCatalog]);

  const handleAddService = async () => {
    const cleanNome = novoNome.trim();
    if (!cleanNome) {
      notify('Atenção', 'Digite o nome do serviço (ex: Montagem de Cabine).');
      return;
    }
    const parsedPrice = Math.max(0, Number(String(novoPreco || '').replace(',', '.')) || 0);

    setAdding(true);
    try {
      const res = await api.createCatalogItem({
        nome: cleanNome,
        valorPadrao: parsedPrice,
      });
      const updatedList = Array.isArray(res?.catalog) ? res.catalog : [];
      setCatalog(updatedList);
      const drafts = {};
      updatedList.forEach((item) => {
        drafts[item.id] = item.valorPadrao > 0 ? String(item.valorPadrao) : '';
      });
      setPriceDrafts(drafts);
      setNovoNome('');
      setNovoPreco('');
    } catch (err) {
      notify('Erro', err.message || 'Falha ao adicionar serviço ao catálogo.');
    } finally {
      setAdding(false);
    }
  };

  const handleSaveItemPrice = async (item) => {
    const rawDraft = priceDrafts[item.id] ?? '';
    const parsedPrice = Math.max(0, Number(String(rawDraft).replace(',', '.')) || 0);

    setSavingId(item.id);
    try {
      const res = await api.updateCatalogItem(item.id, { valorPadrao: parsedPrice });
      const updatedList = Array.isArray(res?.catalog) ? res.catalog : catalog;
      setCatalog(updatedList);
      setPriceDrafts((prev) => ({
        ...prev,
        [item.id]: parsedPrice > 0 ? String(parsedPrice) : '',
      }));
      notify('Preço Salvo', `Preço padrão de "${item.nome}" atualizado para ${formatCurrency(parsedPrice)}.`);
    } catch (err) {
      notify('Erro', err.message || 'Erro ao atualizar preço do serviço.');
    } finally {
      setSavingId(null);
    }
  };

  const handleRemoveItem = (item) => {
    const runDelete = async () => {
      try {
        const res = await api.deleteCatalogItem(item.id);
        if (Array.isArray(res?.catalog)) {
          setCatalog(res.catalog);
        } else {
          setCatalog((prev) => prev.filter((c) => c.id !== item.id));
        }
      } catch (err) {
        notify('Erro', err.message || 'Falha ao remover serviço.');
      }
    };

    if (Platform.OS === 'web' && typeof window !== 'undefined') {
      if (window.confirm(`Remover "${item.nome}" do catálogo de serviços rápidos?`)) {
        runDelete();
      }
      return;
    }
    Alert.alert('Remover Serviço', `Deseja remover "${item.nome}" do catálogo?`, [
      { text: 'Cancelar', style: 'cancel' },
      { text: 'Remover', style: 'destructive', onPress: runDelete },
    ]);
  };

  return (
    <View style={styles.sectionCard}>
      <Text style={styles.sectionTitle}>🏷️ Catálogo de Serviços & Preços Padrão</Text>
      <Text style={styles.sectionDesc}>
        Cadastre os serviços realizados pela reforma e defina o preço padrão (R$). Ao clicar no serviço durante o lançamento da SS, o nome e o valor são preenchidos e somados automaticamente.
      </Text>

      {/* Formulário para Adicionar Novo Serviço ao Catálogo */}
      <View style={styles.addBox}>
        <Text style={styles.subHeading}>+ Adicionar Novo Serviço ao Catálogo</Text>
        <View style={styles.rowWrap}>
          <View style={{ flex: 2, minWidth: 210 }}>
            <Text style={styles.label}>Nome do Serviço</Text>
            <TextInput
              style={styles.input}
              value={novoNome}
              onChangeText={setNovoNome}
              placeholder="Ex: Pintura Completa de Cabine"
              placeholderTextColor={theme.textMuted}
            />
          </View>
          <View style={{ flex: 1, minWidth: 150 }}>
            <Text style={styles.label}>Preço Padrão (R$)</Text>
            <TextInput
              style={styles.input}
              value={novoPreco}
              onChangeText={setNovoPreco}
              keyboardType="numeric"
              placeholder="Ex: 1250.00"
              placeholderTextColor={theme.textMuted}
            />
          </View>
        </View>
        <TouchableOpacity
          style={[styles.primaryBtn, adding && { opacity: 0.7 }]}
          onPress={handleAddService}
          disabled={adding}
        >
          <Text style={styles.primaryBtnText}>
            {adding ? 'Adicionando...' : '+ Cadastrar Serviço e Preço'}
          </Text>
        </TouchableOpacity>
      </View>

      {/* Lista de Serviços e Edição Rápida de Preços */}
      <View style={{ marginTop: 18 }}>
        <Text style={styles.subHeading}>
          Serviços Cadastrados ({catalog.length})
        </Text>

        {loading ? (
          <ActivityIndicator color={theme.primary} style={{ marginVertical: 14 }} />
        ) : catalog.length === 0 ? (
          <Text style={styles.mutedInfo}>
            Nenhum serviço no catálogo ainda. Adicione acima para agilizar o lançamento de SS.
          </Text>
        ) : (
          catalog.map((item) => {
            const draftVal = priceDrafts[item.id] ?? '';
            const currentNumeric = Number(String(draftVal).replace(',', '.')) || 0;
            const savedNumeric = Number(item.valorPadrao) || 0;
            const isDirty = Math.abs(currentNumeric - savedNumeric) > 0.001;

            return (
              <View key={item.id} style={styles.itemRow}>
                <View style={{ flex: 1, minWidth: 180 }}>
                  <Text style={styles.itemName}>{item.nome}</Text>
                  <Text style={styles.itemSub}>
                    {savedNumeric > 0
                      ? `Preço automático ativo: ${formatCurrency(savedNumeric)}`
                      : 'Sem preço automático (preenchimento livre na SS)'}
                  </Text>
                </View>

                <View style={styles.priceActionsRow}>
                  <View style={styles.priceInputWrap}>
                    <Text style={styles.currencyPrefix}>R$</Text>
                    <TextInput
                      style={styles.priceInput}
                      value={draftVal}
                      onChangeText={(txt) =>
                        setPriceDrafts((prev) => ({ ...prev, [item.id]: txt }))
                      }
                      keyboardType="numeric"
                      placeholder="0,00"
                      placeholderTextColor={theme.textMuted}
                    />
                  </View>

                  <TouchableOpacity
                    style={[
                      styles.savePriceBtn,
                      isDirty && {
                        backgroundColor: theme.success,
                        borderColor: theme.success,
                      },
                    ]}
                    disabled={savingId === item.id}
                    onPress={() => handleSaveItemPrice(item)}
                  >
                    <Text
                      style={[
                        styles.savePriceBtnText,
                        isDirty && { color: '#fff' },
                      ]}
                    >
                      {savingId === item.id ? '...' : isDirty ? '💾 Salvar' : 'Atualizar'}
                    </Text>
                  </TouchableOpacity>

                  <TouchableOpacity
                    style={styles.deleteBtn}
                    onPress={() => handleRemoveItem(item)}
                  >
                    <Text style={styles.deleteBtnText}>Excluir</Text>
                  </TouchableOpacity>
                </View>
              </View>
            );
          })
        )}
      </View>
    </View>
  );
}

function getStyles(theme) {
  return StyleSheet.create({
    sectionCard: {
      backgroundColor: theme.card,
      borderRadius: 16,
      padding: 20,
      borderWidth: 1,
      borderColor: theme.border,
      marginBottom: 18,
    },
    sectionTitle: {
      fontSize: 17,
      fontWeight: '800',
      color: theme.text,
      marginBottom: 4,
    },
    sectionDesc: {
      fontSize: 13,
      color: theme.textSecondary,
      marginBottom: 16,
      lineHeight: 19,
    },
    addBox: {
      backgroundColor: theme.cardAlt,
      borderRadius: 12,
      padding: 14,
      borderWidth: 1,
      borderColor: theme.borderStrong,
    },
    subHeading: {
      fontSize: 14,
      fontWeight: '800',
      color: theme.text,
      marginBottom: 10,
    },
    mutedInfo: {
      fontSize: 12,
      color: theme.textSecondary,
      lineHeight: 18,
    },
    rowWrap: {
      flexDirection: 'row',
      flexWrap: 'wrap',
      gap: 12,
    },
    label: {
      fontSize: 12,
      fontWeight: '700',
      color: theme.textSecondary,
      marginBottom: 5,
    },
    input: {
      backgroundColor: theme.inputBg,
      color: theme.text,
      borderWidth: 1,
      borderColor: theme.border,
      borderRadius: 10,
      paddingHorizontal: 12,
      paddingVertical: 10,
      fontSize: 14,
      marginBottom: 10,
    },
    primaryBtn: {
      backgroundColor: theme.primary,
      paddingVertical: 11,
      paddingHorizontal: 16,
      borderRadius: 10,
      alignSelf: 'flex-start',
    },
    primaryBtnText: {
      color: '#fff',
      fontWeight: '800',
      fontSize: 13,
    },
    itemRow: {
      flexDirection: 'row',
      justifyContent: 'space-between',
      alignItems: 'center',
      flexWrap: 'wrap',
      gap: 10,
      paddingVertical: 12,
      borderTopWidth: 1,
      borderTopColor: theme.border,
    },
    itemName: {
      color: theme.text,
      fontWeight: '800',
      fontSize: 14,
    },
    itemSub: {
      color: theme.textSecondary,
      fontSize: 12,
      marginTop: 2,
    },
    priceActionsRow: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 8,
      flexWrap: 'wrap',
    },
    priceInputWrap: {
      flexDirection: 'row',
      alignItems: 'center',
      backgroundColor: theme.inputBg,
      borderWidth: 1,
      borderColor: theme.borderStrong,
      borderRadius: 9,
      paddingHorizontal: 10,
      height: 38,
      width: 125,
    },
    currencyPrefix: {
      color: theme.textMuted,
      fontWeight: '800',
      fontSize: 12,
      marginRight: 4,
    },
    priceInput: {
      flex: 1,
      color: theme.text,
      fontWeight: '700',
      fontSize: 13,
      paddingVertical: 4,
    },
    savePriceBtn: {
      backgroundColor: theme.cardAlt,
      borderWidth: 1,
      borderColor: theme.borderStrong,
      paddingHorizontal: 12,
      height: 38,
      borderRadius: 9,
      justifyContent: 'center',
      alignItems: 'center',
    },
    savePriceBtnText: {
      color: theme.text,
      fontWeight: '800',
      fontSize: 12,
    },
    deleteBtn: {
      backgroundColor: theme.dangerSoft,
      borderWidth: 1,
      borderColor: theme.danger,
      paddingHorizontal: 10,
      height: 38,
      borderRadius: 9,
      justifyContent: 'center',
      alignItems: 'center',
    },
    deleteBtnText: {
      color: theme.danger,
      fontWeight: '800',
      fontSize: 12,
    },
  });
}
