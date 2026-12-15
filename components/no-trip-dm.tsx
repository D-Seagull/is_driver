import { Ionicons } from '@expo/vector-icons';
import { useTranslation } from 'react-i18next';
import { Pressable, StyleSheet, Text, View } from 'react-native';

import { DmConversation } from '@/components/dm-conversation';
import { Colors, Spacing } from '@/constants/theme';
import { useColorScheme } from '@/hooks/use-color-scheme';
import { formatDayMonth, shortenTripTitle } from '@/lib/no-trip';

// Kept identical in is-manager and is-driver.

type LastTrip = { title: string; status: string; updatedAt?: string | null };
/** Who the DM is with: the driver (is-manager) or the truck's manager (is-driver). */
type PeerRole = 'driver' | 'manager';

/**
 * One line in the trip header's place: "ⓘ Рейсу немає · Останній: A → B ·
 * доставлено 01.12". Never wraps — the tail is cut with an ellipsis, while
 * "Рейсу немає" always stays visible.
 */
export function NoTripBar({
  lastTrip,
  peerRole,
  docsCount,
  onOpenFolder,
}: {
  lastTrip: LastTrip | null;
  peerRole: PeerRole;
  docsCount?: number;
  onOpenFolder?: () => void;
}) {
  const { t } = useTranslation();
  const c = Colors[useColorScheme() ?? 'light'];
  const tail = lastTrip
    ? t('noTripChat.last', {
        route: shortenTripTitle(lastTrip.title),
        status:
          lastTrip.status === 'DELIVERED'
            ? t('noTripChat.delivered')
            : t(`tripStatus.${lastTrip.status}`).toLocaleLowerCase(),
        date: formatDayMonth(lastTrip.updatedAt),
      })
    : t(peerRole === 'driver' ? 'noTripChat.dmDriver' : 'noTripChat.dmManager');
  return (
    <View style={[styles.bar, { backgroundColor: c.card, borderBottomColor: c.border }]}>
      <Ionicons name="information-circle-outline" size={16} color={c.mutedForeground} />
      <Text style={[styles.label, { color: c.foreground }]} numberOfLines={1}>
        {t('noTripChat.label')}
      </Text>
      <Text
        style={[styles.tail, { color: c.mutedForeground }]}
        numberOfLines={1}
        ellipsizeMode="tail"
      >
        · {tail}
      </Text>
      {onOpenFolder ? (
        <Pressable
          onPress={onOpenFolder}
          hitSlop={8}
          style={({ pressed }) => [styles.folderBtn, { opacity: pressed ? 0.6 : 1 }]}
        >
          <Ionicons name="folder-outline" size={16} color={c.mutedForeground} />
          {docsCount ? (
            <Text style={[styles.folderText, { color: c.mutedForeground }]}>{docsCount}</Text>
          ) : null}
        </Pressable>
      ) : null}
    </View>
  );
}

/**
 * No trip in progress: the chat is the personal conversation with the other
 * side — the same DM as in Chats — under the "no trip" line.
 */
export function NoTripDm({
  peerId,
  peerRole,
  lastTrip,
  active,
}: {
  peerId: string;
  peerRole: PeerRole;
  lastTrip: LastTrip | null;
  /** The chat is on screen — gates read receipts. */
  active: boolean;
}) {
  return (
    <DmConversation
      key={peerId}
      peerId={peerId}
      active={active}
      header={(h) => (
        <NoTripBar
          lastTrip={lastTrip}
          peerRole={peerRole}
          docsCount={h.docsCount}
          onOpenFolder={h.openFolder}
        />
      )}
    />
  );
}

const styles = StyleSheet.create({
  bar: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: Spacing.md,
    paddingVertical: 10,
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
  label: { fontSize: 13, fontWeight: '700', flexShrink: 0 },
  tail: { fontSize: 13, flex: 1, minWidth: 0 },
  folderBtn: { flexDirection: 'row', alignItems: 'center', gap: 4, paddingLeft: 4 },
  folderText: { fontSize: 12, fontWeight: '600' },
});
