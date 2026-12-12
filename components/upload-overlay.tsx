import { Ionicons } from '@expo/vector-icons';
import { useTranslation } from 'react-i18next';
import { ActivityIndicator, Alert, Pressable, StyleSheet, Text, View } from 'react-native';

import { Radius } from '@/constants/theme';
import { discardUpload, retryUpload, uploadStateOf } from '@/lib/upload-outbox';

/**
 * Over a file that is still on its way (lib/upload-outbox): a spinner with the
 * percent sent, or — when the upload failed — a red "!" to retry or delete.
 * Renders nothing for a stored document. Put it last inside the bubble.
 *
 * Same file in is-driver and is-manager — keep them in sync.
 */
export function UploadOverlay({ doc }: { doc: object }) {
  const { t } = useTranslation();
  const state = uploadStateOf(doc);
  if (!state) return null;

  if (state.failed) {
    return (
      <Pressable
        style={[StyleSheet.absoluteFill, styles.center, styles.dim]}
        accessibilityLabel={t('chat.outboxFailedTitle', 'Не вдалося надіслати')}
        onPress={() =>
          Alert.alert(t('chat.outboxFailedTitle', 'Не вдалося надіслати'), undefined, [
            { text: t('chat.outboxRetry', 'Повторити'), onPress: () => retryUpload(state.jobId) },
            {
              text: t('chat.outboxDiscard', 'Видалити'),
              style: 'destructive',
              onPress: () => discardUpload(state.jobId),
            },
            { text: t('common.cancel', 'Скасувати'), style: 'cancel' },
          ])
        }
      >
        <View style={styles.failed}>
          <Ionicons name="alert" size={22} color="#fff" />
        </View>
      </Pressable>
    );
  }

  return (
    <View pointerEvents="none" style={[StyleSheet.absoluteFill, styles.center, styles.dim]}>
      <View style={styles.badge}>
        <ActivityIndicator color="#fff" size="small" />
        <Text style={styles.percent}>{state.progress}%</Text>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  center: { alignItems: 'center', justifyContent: 'center' },
  // Same rounding as the chat bubbles it covers.
  dim: { backgroundColor: 'rgba(0,0,0,0.25)', borderRadius: Radius.lg },
  badge: {
    alignItems: 'center',
    justifyContent: 'center',
    width: 56,
    height: 56,
    borderRadius: 28,
    backgroundColor: 'rgba(0,0,0,0.55)',
  },
  percent: { color: '#fff', fontSize: 11, fontWeight: '600', marginTop: 2 },
  failed: {
    alignItems: 'center',
    justifyContent: 'center',
    width: 44,
    height: 44,
    borderRadius: 22,
    backgroundColor: '#dc2626',
  },
});
