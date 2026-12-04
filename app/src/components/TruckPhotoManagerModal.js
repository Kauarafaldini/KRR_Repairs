import React, { useState, useEffect } from 'react';
import {
  View,
  Text,
  StyleSheet,
  Modal,
  TouchableOpacity,
  ScrollView,
  Image,
  TextInput,
  ActivityIndicator,
  Platform,
  Alert,
} from 'react-native';
import { launchCamera, launchImageLibrary } from 'react-native-image-picker';
import { useTheme } from '../context/ThemeContext';
import { compressImageDataUrl } from '../utils/imageCompressor';
import { api } from '../services/api';

const PHOTO_TYPES = [
  { key: 'antes', label: '🛠️ Antes do Reparo', colorKey: 'warning' },
  { key: 'depois', label: '✅ Depois (Finalizado)', colorKey: 'success' },
  { key: 'geral', label: '🚛 Detalhe / Geral', colorKey: 'primary' },
];

export default function TruckPhotoManagerModal({
  visible,
  service,
  onClose,
  onUpdated,
  readOnly = false,
}) {
  const { theme } = useTheme();
  const styles = getStyles(theme);

  const [photos, setPhotos] = useState([]);
  const [ssPreviewUrl, setSsPreviewUrl] = useState('');
  const [loadingMedia, setLoadingMedia] = useState(false);
  const [selectedType, setSelectedType] = useState('antes');
  const [captionInput, setCaptionInput] = useState('');
  const [addingPhoto, setAddingPhoto] = useState(false);
  const [saving, setSaving] = useState(false);
  const [zoomPhoto, setZoomPhoto] = useState(null);

  useEffect(() => {
    let active = true;
    if (visible && service) {
      setCaptionInput('');
      const initialList = Array.isArray(service.fotosCaminhao) ? service.fotosCaminhao : [];
      const alreadyLoaded = initialList.length === 0 || initialList.every((p) => Boolean(p.url));
      if (alreadyLoaded && service.fotoPreview !== undefined) {
        setPhotos(initialList);
        setSsPreviewUrl(service.fotoPreview || '');
      } else {
        setLoadingMedia(true);
        const svcId = service.id || service._id || service.data;
        api
          .getServicePhotos(svcId)
          .then((res) => {
            if (!active) return;
            setPhotos(Array.isArray(res?.fotosCaminhao) ? res.fotosCaminhao : []);
            setSsPreviewUrl(res?.fotoPreview || '');
          })
          .catch(() => {
            if (!active) return;
            setPhotos(initialList.filter((p) => Boolean(p.url)));
          })
          .finally(() => {
            if (active) setLoadingMedia(false);
          });
      }
    }
    return () => {
      active = false;
    };
  }, [visible, service]);

  if (!service) return null;

  const notify = (title, msg) => {
    if (Platform.OS === 'web' && typeof window !== 'undefined') {
      window.alert(`${title}: ${msg}`);
    } else {
      Alert.alert(title, msg);
    }
  };

  const persistPhotos = async (nextList) => {
    setSaving(true);
    try {
      const id = service.id || service._id || service.data;
      await api.updateServicePhotos(id, nextList);
      setPhotos(nextList);
      if (onUpdated) onUpdated(nextList);
    } catch (err) {
      notify('Erro', err.message || 'Não foi possível salvar as fotos do caminhão.');
    } finally {
      setSaving(false);
    }
  };

  const handleAddPhoto = async (useCamera = false) => {
    try {
      const picker = useCamera ? launchCamera : launchImageLibrary;
      const result = await picker({
        mediaType: 'photo',
        includeBase64: true,
        quality: 0.82,
      });

      if (result?.didCancel || !result?.assets?.[0]) return;
      const asset = result.assets[0];
      const rawData = asset.base64 || asset.uri;
      if (!rawData) return;

      setAddingPhoto(true);
      const compressedUrl = await compressImageDataUrl(rawData, 960, 0.72, asset.type);
      const newPhoto = {
        id: `foto-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
        tipo: selectedType,
        url: compressedUrl,
        legenda:
          captionInput.trim() ||
          (selectedType === 'antes'
            ? 'Estado inicial (Antes)'
            : selectedType === 'depois'
            ? 'Serviço concluído (Depois)'
            : 'Registro do caminhão'),
        data: new Date().toISOString(),
      };

      const nextList = [...photos, newPhoto];
      setCaptionInput('');
      await persistPhotos(nextList);
    } catch (err) {
      notify('Erro', err.message || 'Falha ao adicionar foto.');
    } finally {
      setAddingPhoto(false);
    }
  };

  const handleRemovePhoto = async (photoId) => {
    const nextList = photos.filter((p) => (p.id || p._id || p.url) !== photoId);
    await persistPhotos(nextList);
  };

  const getTypeBadgeStyle = (tipo) => {
    if (tipo === 'antes') return { bg: theme.warningSoft, text: theme.warning, label: '🛠️ ANTES' };
    if (tipo === 'depois')
      return { bg: theme.successSoft, text: theme.success, label: '✅ DEPOIS' };
    return { bg: theme.primarySoft, text: theme.primary, label: '🚛 GERAL' };
  };

  return (
    <Modal visible={visible} transparent animationType="fade" onRequestClose={onClose}>
      <View style={styles.overlay}>
        <View style={styles.card}>
          <View style={styles.headerRow}>
            <View style={{ flex: 1 }}>
              <Text style={styles.title}>📸 Registro Fotográfico do Caminhão</Text>
              <Text style={styles.subtitle}>
                SS #{service.ss || service.ordem} • Chassi {service.chassi}
                {service.placa ? ` • Placa ${service.placa}` : ''}
              </Text>
            </View>
            <TouchableOpacity style={styles.closeTopBtn} onPress={onClose}>
              <Text style={styles.closeTopBtnText}>✕</Text>
            </TouchableOpacity>
          </View>

          <ScrollView style={{ maxHeight: 520 }} contentContainerStyle={{ gap: 14 }}>
            {!readOnly ? (
              <View style={styles.uploadBox}>
                <Text style={styles.sectionLabel}>1. Selecione a Etapa da Foto:</Text>
                <View style={styles.typePillsRow}>
                  {PHOTO_TYPES.map((t) => {
                    const active = selectedType === t.key;
                    return (
                      <TouchableOpacity
                        key={t.key}
                        style={[
                          styles.typePill,
                          active && {
                            backgroundColor: theme.primary,
                            borderColor: theme.primary,
                          },
                        ]}
                        onPress={() => setSelectedType(t.key)}
                      >
                        <Text
                          style={[
                            styles.typePillText,
                            active && { color: '#fff', fontWeight: '800' },
                          ]}
                        >
                          {t.label}
                        </Text>
                      </TouchableOpacity>
                    );
                  })}
                </View>

                <Text style={styles.sectionLabel}>2. Observação / Legenda (Opcional):</Text>
                <TextInput
                  style={styles.captionInput}
                  value={captionInput}
                  onChangeText={setCaptionInput}
                  placeholder="Ex: Cabine ao chegar / Para-brisa e defletor montados"
                  placeholderTextColor={theme.textMuted}
                />

                <View style={styles.actionBtnsRow}>
                  <TouchableOpacity
                    style={styles.cameraBtn}
                    onPress={() => handleAddPhoto(true)}
                    disabled={addingPhoto || saving}
                  >
                    <Text style={styles.cameraBtnText}>
                      {addingPhoto ? 'Processando...' : '📸 Tirar Foto Agora'}
                    </Text>
                  </TouchableOpacity>
                  <TouchableOpacity
                    style={styles.galleryBtn}
                    onPress={() => handleAddPhoto(false)}
                    disabled={addingPhoto || saving}
                  >
                    <Text style={styles.galleryBtnText}>🖼️ Escolher da Galeria / PC</Text>
                  </TouchableOpacity>
                </View>
              </View>
            ) : null}

            {/* Foto da Folha SS (se existir) */}
            {ssPreviewUrl ? (
              <View style={styles.ssPhotoRow}>
                <TouchableOpacity onPress={() => setZoomPhoto({ url: ssPreviewUrl, legenda: `Folha SS #${service.ss || service.ordem}` })}>
                  <Image source={{ uri: ssPreviewUrl }} style={styles.ssThumb} />
                </TouchableOpacity>
                <View style={{ flex: 1 }}>
                  <Text style={styles.ssPhotoTitle}>📄 Foto da Folha de Solicitação (SS)</Text>
                  <Text style={styles.ssPhotoSub}>
                    Capturada no escaneamento automático. Toque na miniatura para ampliar.
                  </Text>
                </View>
              </View>
            ) : null}

            {/* Galeria Antes e Depois */}
            <View>
              <View style={{ flexDirection: 'row', justifyContent: 'space-between', marginBottom: 8 }}>
                <Text style={styles.sectionLabel}>
                  Fotos do Caminhão ({photos.length})
                </Text>
                {saving || loadingMedia ? <ActivityIndicator size="small" color={theme.primary} /> : null}
              </View>

              {loadingMedia ? (
                <View style={styles.emptyGallery}>
                  <ActivityIndicator size="large" color={theme.primary} />
                  <Text style={[styles.emptyGalleryText, { marginTop: 8 }]}>
                    Carregando fotos em alta resolução...
                  </Text>
                </View>
              ) : photos.length === 0 ? (
                <View style={styles.emptyGallery}>
                  <Text style={styles.emptyGalleryText}>
                    Nenhuma foto de Antes / Depois anexada a este caminhão ainda.
                  </Text>
                </View>
              ) : (
                <View style={styles.photoGrid}>
                  {photos.map((p, idx) => {
                    const badge = getTypeBadgeStyle(p.tipo);
                    const pid = p.id || p._id || p.url || String(idx);
                    return (
                      <View key={pid} style={styles.photoCard}>
                        <TouchableOpacity onPress={() => setZoomPhoto(p)}>
                          <Image
                            source={{ uri: p.url }}
                            style={styles.photoImg}
                            resizeMode="cover"
                          />
                        </TouchableOpacity>
                        <View style={styles.photoBody}>
                          <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }}>
                            <View style={[styles.typeBadge, { backgroundColor: badge.bg }]}>
                              <Text style={[styles.typeBadgeText, { color: badge.text }]}>
                                {badge.label}
                              </Text>
                            </View>
                            {!readOnly ? (
                              <TouchableOpacity onPress={() => handleRemovePhoto(pid)}>
                                <Text style={{ color: theme.danger, fontSize: 12, fontWeight: '700' }}>
                                  Excluir
                                </Text>
                              </TouchableOpacity>
                            ) : null}
                          </View>
                          <Text style={styles.photoCaption} numberOfLines={2}>
                            {p.legenda || 'Sem legenda'}
                          </Text>
                          {p.data ? (
                            <Text style={styles.photoDate}>
                              {new Date(p.data).toLocaleDateString('pt-BR')}
                            </Text>
                          ) : null}
                        </View>
                      </View>
                    );
                  })}
                </View>
              )}
            </View>
          </ScrollView>

          <TouchableOpacity style={styles.doneBtn} onPress={onClose}>
            <Text style={styles.doneBtnText}>Concluir e Fechar</Text>
          </TouchableOpacity>
        </View>

        {/* Lightbox Zoom */}
        <Modal
          visible={Boolean(zoomPhoto)}
          transparent
          animationType="fade"
          onRequestClose={() => setZoomPhoto(null)}
        >
          <View style={styles.zoomOverlay}>
            <View style={styles.zoomContainer}>
              {zoomPhoto ? (
                <>
                  <Image
                    source={{ uri: zoomPhoto.url }}
                    style={styles.zoomImage}
                    resizeMode="contain"
                  />
                  <Text style={styles.zoomCaption}>{zoomPhoto.legenda}</Text>
                </>
              ) : null}
              <TouchableOpacity
                style={styles.zoomCloseBtn}
                onPress={() => setZoomPhoto(null)}
              >
                <Text style={styles.zoomCloseBtnText}>Fechar Imagem</Text>
              </TouchableOpacity>
            </View>
          </View>
        </Modal>
      </View>
    </Modal>
  );
}

function getStyles(theme) {
  return StyleSheet.create({
    overlay: {
      flex: 1,
      backgroundColor: theme.modalOverlay,
      justifyContent: 'center',
      alignItems: 'center',
      padding: 16,
    },
    card: {
      width: '100%',
      maxWidth: 640,
      backgroundColor: theme.card,
      borderRadius: 18,
      padding: 20,
      borderWidth: 1,
      borderColor: theme.borderStrong,
    },
    headerRow: {
      flexDirection: 'row',
      justifyContent: 'space-between',
      alignItems: 'flex-start',
      marginBottom: 14,
    },
    title: {
      fontSize: 18,
      fontWeight: '800',
      color: theme.text,
    },
    subtitle: {
      fontSize: 13,
      color: theme.textSecondary,
      marginTop: 2,
    },
    closeTopBtn: {
      backgroundColor: theme.cardAlt,
      width: 32,
      height: 32,
      borderRadius: 16,
      alignItems: 'center',
      justifyContent: 'center',
    },
    closeTopBtnText: {
      color: theme.text,
      fontWeight: '800',
      fontSize: 14,
    },
    uploadBox: {
      backgroundColor: theme.cardAlt,
      borderRadius: 14,
      padding: 14,
      borderWidth: 1,
      borderColor: theme.border,
    },
    sectionLabel: {
      fontSize: 12,
      fontWeight: '700',
      color: theme.textSecondary,
      textTransform: 'uppercase',
      marginBottom: 6,
    },
    typePillsRow: {
      flexDirection: 'row',
      flexWrap: 'wrap',
      gap: 8,
      marginBottom: 12,
    },
    typePill: {
      backgroundColor: theme.card,
      borderWidth: 1,
      borderColor: theme.borderStrong,
      paddingHorizontal: 12,
      paddingVertical: 7,
      borderRadius: 10,
    },
    typePillText: {
      color: theme.text,
      fontSize: 12,
      fontWeight: '600',
    },
    captionInput: {
      backgroundColor: theme.inputBg,
      color: theme.text,
      borderWidth: 1,
      borderColor: theme.border,
      borderRadius: 10,
      paddingHorizontal: 12,
      paddingVertical: 9,
      fontSize: 14,
      marginBottom: 12,
    },
    actionBtnsRow: {
      flexDirection: 'row',
      flexWrap: 'wrap',
      gap: 8,
    },
    cameraBtn: {
      backgroundColor: theme.primary,
      paddingVertical: 10,
      paddingHorizontal: 15,
      borderRadius: 10,
    },
    cameraBtnText: {
      color: '#fff',
      fontWeight: '700',
      fontSize: 13,
    },
    galleryBtn: {
      backgroundColor: theme.card,
      borderWidth: 1,
      borderColor: theme.primary,
      paddingVertical: 10,
      paddingHorizontal: 15,
      borderRadius: 10,
    },
    galleryBtnText: {
      color: theme.primary,
      fontWeight: '700',
      fontSize: 13,
    },
    ssPhotoRow: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 12,
      backgroundColor: theme.cardAlt,
      padding: 10,
      borderRadius: 12,
      borderWidth: 1,
      borderColor: theme.border,
    },
    ssThumb: {
      width: 60,
      height: 60,
      borderRadius: 8,
      backgroundColor: theme.bg,
    },
    ssPhotoTitle: {
      fontSize: 13,
      fontWeight: '700',
      color: theme.text,
    },
    ssPhotoSub: {
      fontSize: 12,
      color: theme.textSecondary,
      marginTop: 2,
    },
    emptyGallery: {
      padding: 24,
      alignItems: 'center',
      backgroundColor: theme.cardAlt,
      borderRadius: 12,
      borderWidth: 1,
      borderStyle: 'dashed',
      borderColor: theme.borderStrong,
    },
    emptyGalleryText: {
      color: theme.textSecondary,
      fontSize: 13,
      textAlign: 'center',
    },
    photoGrid: {
      flexDirection: 'row',
      flexWrap: 'wrap',
      gap: 10,
    },
    photoCard: {
      width: 182,
      backgroundColor: theme.cardAlt,
      borderRadius: 12,
      overflow: 'hidden',
      borderWidth: 1,
      borderColor: theme.border,
    },
    photoImg: {
      width: '100%',
      height: 125,
      backgroundColor: theme.bg,
    },
    photoBody: {
      padding: 9,
      gap: 4,
    },
    typeBadge: {
      paddingHorizontal: 7,
      paddingVertical: 3,
      borderRadius: 6,
    },
    typeBadgeText: {
      fontSize: 10,
      fontWeight: '800',
    },
    photoCaption: {
      fontSize: 12,
      color: theme.text,
      fontWeight: '600',
    },
    photoDate: {
      fontSize: 10,
      color: theme.textMuted,
    },
    doneBtn: {
      backgroundColor: theme.primary,
      paddingVertical: 12,
      borderRadius: 10,
      alignItems: 'center',
      marginTop: 14,
    },
    doneBtnText: {
      color: '#fff',
      fontWeight: '700',
      fontSize: 14,
    },
    zoomOverlay: {
      flex: 1,
      backgroundColor: 'rgba(0,0,0,0.9)',
      justifyContent: 'center',
      alignItems: 'center',
      padding: 16,
    },
    zoomContainer: {
      width: '100%',
      maxWidth: 760,
      alignItems: 'center',
      gap: 12,
    },
    zoomImage: {
      width: '100%',
      height: 460,
      borderRadius: 12,
    },
    zoomCaption: {
      color: '#fff',
      fontSize: 15,
      fontWeight: '700',
      textAlign: 'center',
    },
    zoomCloseBtn: {
      backgroundColor: theme.primary,
      paddingHorizontal: 22,
      paddingVertical: 11,
      borderRadius: 10,
    },
    zoomCloseBtnText: {
      color: '#fff',
      fontWeight: '700',
      fontSize: 14,
    },
  });
}
