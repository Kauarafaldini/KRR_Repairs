import React from 'react';
import { View, Text, StyleSheet, TouchableOpacity } from 'react-native';
import { useTheme } from '../context/ThemeContext';
import { computeCertificateExpiry } from '../utils/workflow';

export default function CertificateExpiryBanner({
  validUntil,
  fileName,
  showWhenValid = false,
  onPressConfigure,
}) {
  const { theme } = useTheme();
  const expiry = computeCertificateExpiry(validUntil);

  if (!expiry.hasDate) {
    if (!showWhenValid) return null;
    return (
      <View
        style={[
          styles.banner,
          {
            backgroundColor: theme.warningSoft,
            borderColor: theme.warning,
          },
        ]}
      >
        <View style={{ flex: 1 }}>
          <Text style={[styles.title, { color: theme.warning }]}>
            📅 Validade do Certificado Digital não informada
          </Text>
          <Text style={[styles.desc, { color: theme.textSecondary }]}>
            Informe a data de vencimento do seu arquivo .pfx/.p12 para ativar o alerta preventivo de 30 dias antes de expirar.
          </Text>
        </View>
      </View>
    );
  }

  if (expiry.state === 'valid' && !showWhenValid) {
    return null;
  }

  const isExpired = expiry.state === 'expired';
  const isSoon = expiry.state === 'expiring_soon';

  const bgColor = isExpired
    ? theme.dangerSoft
    : isSoon
    ? theme.warningSoft
    : theme.successSoft;
  const borderColor = isExpired
    ? theme.danger
    : isSoon
    ? theme.warning
    : theme.success;
  const titleColor = isExpired
    ? theme.danger
    : isSoon
    ? theme.warning
    : theme.success;

  return (
    <View style={[styles.banner, { backgroundColor: bgColor, borderColor }]}>
      <View style={{ flex: 1, minWidth: 220 }}>
        <Text style={[styles.title, { color: titleColor }]}>
          {expiry.title}
          {fileName ? ` (${fileName})` : ''}
        </Text>
        <Text style={[styles.desc, { color: theme.text }]}>{expiry.message}</Text>
      </View>

      {onPressConfigure && (isExpired || isSoon) ? (
        <TouchableOpacity
          style={[styles.actionBtn, { backgroundColor: titleColor }]}
          onPress={onPressConfigure}
        >
          <Text style={styles.actionBtnText}>Atualizar Certificado</Text>
        </TouchableOpacity>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  banner: {
    borderWidth: 1.5,
    borderRadius: 14,
    padding: 14,
    marginBottom: 14,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    flexWrap: 'wrap',
    gap: 10,
  },
  title: {
    fontSize: 14,
    fontWeight: '900',
    marginBottom: 3,
  },
  desc: {
    fontSize: 12,
    lineHeight: 18,
    fontWeight: '600',
  },
  actionBtn: {
    paddingHorizontal: 14,
    paddingVertical: 9,
    borderRadius: 9,
  },
  actionBtnText: {
    color: '#fff',
    fontWeight: '800',
    fontSize: 12,
  },
});
