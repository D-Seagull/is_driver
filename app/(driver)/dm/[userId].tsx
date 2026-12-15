import { Ionicons } from '@expo/vector-icons';
import { router, useFocusEffect, useIsFocused, useLocalSearchParams } from 'expo-router';
import { useCallback } from 'react';
import { BackHandler, Pressable, StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
// Stable KeyboardAvoidingView for new arch + edge-to-edge (RN's built-in one
// lets the input jump). Requires <KeyboardProvider> in app/_layout.tsx.
import { KeyboardPaddingView } from '@/components/keyboard-padding-view';
import { ChatAvatar } from '@/components/chat-avatar';
import { DmConversation } from '@/components/dm-conversation';
import { NotificationBell } from '@/components/notification-bell';
import { StatusDot } from '@/components/status-dot';
import { Colors, Spacing } from '@/constants/theme';
import { useColorScheme } from '@/hooks/use-color-scheme';
import { diagLog } from '@/lib/diag-log';

export default function DmScreen() {
  const c = Colors[useColorScheme() ?? 'light'];
  const insets = useSafeAreaInsets();
  const { userId: peerId, messageId: focusMessageId } = useLocalSearchParams<{
    userId: string;
    messageId?: string;
  }>();
  // These screens are pushed from the Chat tab but live as drawer routes, so
  // a plain back pops to the drawer's initial screen (Trips). Step back to
  // the Chat list explicitly — for both the header chevron and Android's
  // hardware back button.
  // Only while this screen is focused: the drawer keeps it mounted after you
  // leave, and a listener left behind sent "back" to Chat from every screen.
  const goBackToChat = () => router.navigate('/(driver)/chat');
  useFocusEffect(
    useCallback(() => {
      const sub = BackHandler.addEventListener('hardwareBackPress', () => {
        diagLog('back: dm → chat');
        router.navigate('/(driver)/chat');
        return true;
      });
      return () => sub.remove();
    }, []),
  );
  // Drawer keeps screens mounted — read receipts only while this one is shown.
  const isFocused = useIsFocused();

  return (
    <KeyboardPaddingView style={[styles.root, { backgroundColor: c.background }]}>
      <DmConversation
        key={peerId}
        peerId={peerId}
        focusMessageId={typeof focusMessageId === 'string' ? focusMessageId : undefined}
        active={isFocused}
        header={(h) => (
          <View
            style={[
              styles.header,
              {
                backgroundColor: c.card,
                borderBottomColor: c.border,
                paddingTop: insets.top + Spacing.xs,
              },
            ]}
          >
            <Pressable onPress={goBackToChat} hitSlop={10} style={styles.backBtn}>
              <Ionicons name="chevron-back" size={26} color={c.foreground} />
            </Pressable>
            {/* Tap the peer's avatar/name → mini profile card */}
            <Pressable onPress={() => peerId && h.openCard()} hitSlop={6} style={styles.headerPeer}>
              <View style={{ width: 36, height: 36 }}>
                <ChatAvatar user={h.peer} size={36} />
                <View style={{ position: 'absolute', right: -2, bottom: -2 }}>
                  <StatusDot user={h.peer} size={11} ring={c.card} />
                </View>
              </View>
              <View style={styles.headerText}>
                <Text style={[styles.headerName, { color: c.foreground }]} numberOfLines={1}>
                  {h.peerName}
                </Text>
                <Text style={[styles.headerRole, { color: c.mutedForeground }]} numberOfLines={1}>
                  {h.peer?.role?.toLowerCase()}
                </Text>
                {h.peerLastSeen ? (
                  <Text
                    style={[styles.headerLastSeen, { color: c.mutedForeground }]}
                    numberOfLines={1}
                  >
                    {h.peerLastSeen}
                  </Text>
                ) : null}
              </View>
            </Pressable>
            {/* Quick access to all attachments — same pill as the Trip chat */}
            <Pressable
              onPress={h.openFolder}
              hitSlop={6}
              style={({ pressed }) => [styles.folderBtn, { opacity: pressed ? 0.6 : 1 }]}
            >
              <Ionicons name="folder-outline" size={16} color={c.mutedForeground} />
              <Text style={[styles.folderBtnText, { color: c.mutedForeground }]}>
                {h.docsCount}
              </Text>
            </Pressable>
            <NotificationBell colors={c} />
          </View>
        )}
      />
    </KeyboardPaddingView>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1 },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: Spacing.sm,
    paddingBottom: Spacing.sm,
    borderBottomWidth: StyleSheet.hairlineWidth,
    gap: Spacing.sm,
  },
  backBtn: { padding: 4 },
  headerPeer: { flex: 1, flexDirection: 'row', alignItems: 'center', gap: 10, minWidth: 0 },
  headerText: { flex: 1, minWidth: 0 },
  headerName: { fontSize: 15, fontWeight: '600' },
  // Own line under the role, small: "останній вхід 12:30".
  headerLastSeen: { fontSize: 11, marginTop: 1 },
  headerRole: { fontSize: 12, marginTop: 1, textTransform: 'capitalize' },
  folderBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingHorizontal: 6,
    paddingVertical: 2,
  },
  folderBtnText: { fontSize: 12, fontWeight: '600' },
});
