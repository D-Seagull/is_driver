import { StyleSheet, Text, View } from 'react-native';

import { VoiceMessagePlayer } from '@/components/voice-message-player';
import { Colors, Radius, Spacing } from '@/constants/theme';
import { useColorScheme } from '@/hooks/use-color-scheme';
import { fullName } from '@/lib/format';
import { formatDateTime } from '@/lib/format-date';

interface AudioDoc {
  signedUrl: string;
  createdAt: string;
  durationMs?: number | null;
  waveform?: string | null;
  uploader?: { firstName: string; lastName: string | null } | null;
}

/**
 * A voice message in a documents list (the "Audio" tab): it plays right in
 * the row with the chat's own player — never handed to a viewer or another
 * app. Under it: when it was sent and by whom.
 */
export function AudioDocRow({ doc }: { doc: AudioDoc }) {
  const c = Colors[useColorScheme() ?? 'light'];
  const who = fullName(doc.uploader);
  const when = formatDateTime(doc.createdAt, {
    day: '2-digit',
    month: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
  });
  return (
    <View style={[styles.row, { backgroundColor: c.card, borderColor: c.border }]}>
      <VoiceMessagePlayer
        uri={doc.signedUrl}
        durationMs={doc.durationMs}
        waveform={doc.waveform}
        isOwn={false}
      />
      <Text style={[styles.meta, { color: c.mutedForeground }]} numberOfLines={1}>
        {who ? `${when} · ${who}` : when}
      </Text>
    </View>
  );
}

const styles = StyleSheet.create({
  row: {
    borderWidth: StyleSheet.hairlineWidth,
    borderRadius: Radius.md,
    paddingBottom: Spacing.sm,
    alignItems: 'flex-start',
  },
  meta: { fontSize: 12, paddingHorizontal: 12 },
});
