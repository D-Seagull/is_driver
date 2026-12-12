import { DocThumb, docThumbSource } from '@/components/doc-thumb';
import { Ionicons } from '@expo/vector-icons';
import { useFocusEffect, useIsFocused , router, useLocalSearchParams } from 'expo-router';
import { diagLog } from '@/lib/diag-log';
import * as Clipboard from 'expo-clipboard';
import * as DocumentPicker from 'expo-document-picker';
import * as ImagePicker from 'expo-image-picker';
import { memo, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { openRemoteFile, readableFileName } from '@/lib/open-file';
import { revealInList, retryScrollToIndex } from '@/lib/reveal-in-list';
import { useFocusMessage } from '@/hooks/use-focus-message';
import { fullName } from "@/lib/format";
import {
  ActivityIndicator,
  Alert,
  BackHandler,
  // eslint-disable-next-line no-restricted-imports -- inverted chat timeline — the composer owns the bottom inset
  FlatList,
  Keyboard,
  Modal,
  Pressable,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import { EmojiPickerSheet } from '@/components/emoji-picker-sheet';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
// Stable KeyboardAvoidingView for new arch + edge-to-edge (RN's built-in one
// lets the input jump). Requires <KeyboardProvider> in app/_layout.tsx.
import { KeyboardPaddingView } from '@/components/keyboard-padding-view';

import { ChatAvatar } from '@/components/chat-avatar';
import { AudioDocRow } from '@/components/audio-doc-row';
import { ChatBackground } from '@/components/chat-background';
import { StatusDot } from '@/components/status-dot';
import { useLastSeenText } from '@/components/last-seen';
import { NotificationBell } from '@/components/notification-bell';
import { MessageActionsSheet, type MessageActions } from '@/components/message-actions-sheet';
import { UserCardSheet } from '@/components/user-card-sheet';
import { MessageQuote } from '@/components/message-quote';
import { LinkedText } from '@/components/linked-text';
import { MessageReactionsCluster } from '@/components/message-reactions';
import {
  useVoiceRecorder,
  VoiceMicButton,
  VoicePreviewBar,
  VoiceRecordingBar,
  VoiceSendButton,
  type VoiceFile,
} from '@/components/voice-recorder';
import { VoiceMessagePlayer } from '@/components/voice-message-player';
import { OutboxMark } from '@/components/outbox-mark';
import { enqueueMessage } from '@/lib/outbox';
import { Colors, Radius, Spacing } from '@/constants/theme';
import { InsetFlatList } from '@/components/inset-list';
import { PhotoGallery } from '@/components/photo-gallery';
import { useColorScheme } from '@/hooks/use-color-scheme';
import { useAppActive } from '@/hooks/use-app-active';
import { useClearChatNotifications } from '@/hooks/use-clear-chat-notifications';
import { useComposerBottomPadding } from '@/hooks/use-composer-bottom-padding';
import { useChatEvents } from '@/hooks/use-chat-events';
import {
  useConversationDocuments,
  useConversationDocsSocketSync,
  useDeleteConversationDoc,
  useDeleteConversationDocAlbum,
  useUploadConversationDocs,
  type ConversationDocumentFull,
} from '@/hooks/use-conversation-documents';
import {
  useChatUser,
  useDeleteDirectMessage,
  useDirectMessages,
  useEditDirectMessage,
  useLoadOlderDirectMessages,
  type DirectMessage,
} from '@/hooks/use-direct-messages';
import { useChatTyping } from '@/hooks/use-chat-typing';
import { useReactionsSocketSync } from '@/hooks/use-message-reactions';
import { TypingIndicator } from '@/components/typing-indicator';
import { albumSizes, groupAlbums } from '@/lib/albums';
import { compressPhotos, pickedPhotos, PICKER_QUALITY } from '@/lib/compress-photo';
import { UploadOverlay } from '@/components/upload-overlay';
import {
  addToDocList,
  isPendingDoc,
  type LocalFile,
  sendFiles,
  stableKey,
  useMergedUploads,
} from '@/lib/upload-outbox';
import { useQueryClient } from '@tanstack/react-query';
import { AlbumGrid } from '@/components/album-grid';
import { EDIT_WINDOW_MS } from '@/lib/constants';
import { formatDate, formatTime } from '@/lib/format-date';
import { getSocket } from '@/lib/socket';
import { useUser } from '@/store/auth';
import { uploadErrorText } from '@/lib/upload-error';

type ReplyTarget = {
  id: string;
  targetType: 'msg' | 'doc';
  senderName: string | null;
  content: string;
  isDeleted: boolean;
};

type EditingState = { id: string; original: string };

// Messages + documents share one time-ordered timeline.
type TimelineItem =
  | { kind: 'msg'; data: DirectMessage; ts: number }
  | { kind: 'doc'; data: ConversationDocumentFull; ts: number }
  // Files sent in one message: `data` is the first, `docs` all of them.
  | { kind: 'album'; data: ConversationDocumentFull; docs: ConversationDocumentFull[]; ts: number };

export default function DmScreen() {
  const { t } = useTranslation();
  const scheme = useColorScheme() ?? 'light';
  const c = Colors[scheme];
  const insets = useSafeAreaInsets();
  // Safe-area pad when the keyboard is closed, small gap when it's open.
  const { userId: peerId, messageId: focusMessageId } = useLocalSearchParams<{
    userId: string;
    messageId?: string;
  }>();
  const me = useUser();
  const myId = me?.id ?? '';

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

  // Drawer keeps screens mounted, so this DM screen stays alive after you
  // navigate away. Only mark messages read while it's actually focused —
  // otherwise incoming messages get silently ack'd and never show as unread.
  // Focused AND on screen — no read receipts from a backgrounded app.
  const appActive = useAppActive();
  const isFocused = useIsFocused() && appActive;
  const focusedRef = useRef(isFocused);
  useEffect(() => {
    focusedRef.current = isFocused;
  }, [isFocused]);

  // ─── Data ──────────────────────────────────────────────────────────
  const { data: peer } = useChatUser(peerId);
  // "останній вхід 12:30" after 15+ min out of the app (null otherwise).
  const peerLastSeen = useLastSeenText(peer);
  const { data: messages = [], isLoading } = useDirectMessages(peerId);
  // Open on screen → this chat's banners leave the notification tray.
  useClearChatNotifications(peerId ? { userId: peerId } : null, isFocused, messages.length);
  const { loadOlder, loadingOlder, hasMore } = useLoadOlderDirectMessages(peerId);
  const { data: documents = [] } = useConversationDocuments(peerId);
  // Stored files + the ones still on their way from this phone.
  const uploadConversation = `dm:${peerId}`;
  const shownDocs = useMergedUploads(documents, uploadConversation, me?.id);
  const queryClient = useQueryClient();
  // Every photo of this chat, oldest first (timeline order) — the gallery
  // flips through all of them, starting at the one tapped.
  const galleryPhotos = useMemo(
    () =>
      documents
        .filter((d) => d.fileType === 'PHOTO' && !d.deletedAt && d.signedUrl)
        // id breaks ties so an album flips in the same order as its grid.
        .sort(
          (a, b) =>
            new Date(a.createdAt).getTime() - new Date(b.createdAt).getTime() ||
            a.id.localeCompare(b.id),
        )
        .map((d) => ({ id: d.id, uri: d.signedUrl, thumbUri: d.thumbUrl, fileName: d.fileName })),
    [documents],
  );
  const deleteMsg = useDeleteDirectMessage();
  const editMsg = useEditDirectMessage(peerId);
  const uploadDocs = useUploadConversationDocs(peerId);
  const deleteDoc = useDeleteConversationDoc(peerId);
  const deleteAlbum = useDeleteConversationDocAlbum(peerId);

  // ─── Realtime ──────────────────────────────────────────────────────
  useChatEvents({ dmOtherUserId: peerId, myUserId: myId });
  useReactionsSocketSync({ dmOtherUserId: peerId });
  useConversationDocsSocketSync(peerId);
  const typing = useChatTyping(peerId ? { kind: 'dm', peerId } : null);

  // Mark-as-read fires only on conversation open (peer change). Subsequent
  // unread bumps from inbound messages are caught by the socket handler
  // below so we don't double-emit on every messages.length change (which
  // would echo the same event twice per render).
  useEffect(() => {
    if (peerId && isFocused) getSocket().emit('mark_as_read', { senderId: peerId });
  }, [peerId, isFocused]);

  // While the conversation is open, ACK each incoming message from the
  // peer immediately so their ✓✓ flips without waiting for the next open.
  useEffect(() => {
    if (!peerId) return;
    const socket = getSocket();
    const onNewDirect = (m: DirectMessage) => {
      if (focusedRef.current && m.senderId === peerId && m.receiverId === myId) {
        socket.emit('mark_as_read', { senderId: peerId });
      }
    };
    socket.on('new_direct_message', onNewDirect);
    return () => {
      socket.off('new_direct_message', onNewDirect);
    };
  }, [peerId, myId]);

  // ─── Composer state ────────────────────────────────────────────────
  const [text, setText] = useState('');
  const [emojiOpen, setEmojiOpen] = useState(false);
  const [replyingTo, setReplyingTo] = useState<ReplyTarget | null>(null);
  const [editing, setEditing] = useState<EditingState | null>(null);
  // Re-read the keyboard when the composer's mode changes: Reply / Edit come
  // from a sheet that can hide the keyboard without telling this window.
  const composerPad = useComposerBottomPadding(replyingTo?.id ?? editing?.id ?? null);

  // Photo viewer + documents folder overlays.
  // Index into `galleryPhotos` of the photo open in the gallery, or null.
  const [galleryIndex, setGalleryIndex] = useState<number | null>(null);
  const [folderOpen, setFolderOpen] = useState(false);

  // ─── Long-press actions sheet ──────────────────────────────────────
  const [sheetFor, setSheetFor] = useState<DirectMessage | null>(null);
  const [docSheetFor, setDocSheetFor] = useState<ConversationDocumentFull | null>(null);

  // Live (non-deleted) docs power the folder count + the folder modal.
  const liveDocs = useMemo(() => documents.filter((d) => !d.deletedAt), [documents]);

  // ─── List — messages + documents merged into one timeline ──────────
  const listRef = useRef<FlatList<TimelineItem>>(null);
  // Jump-to-latest button: the list is inverted, so offset 0 is the newest.
  // Scrolling up to older messages grows contentOffset.y past the threshold.
  const [showScrollDown, setShowScrollDown] = useState(false);
  // Newest first for the inverted list (viewport is flipped, so the newest
  // item sits at the visual bottom).
  const data = useMemo<TimelineItem[]>(() => {
    const items: TimelineItem[] = [
      ...messages.map((m) => ({
        kind: 'msg' as const,
        data: m,
        ts: new Date(m.createdAt).getTime(),
      })),
      ...groupAlbums(shownDocs).map((g): TimelineItem => {
        const ts = new Date(g[0].createdAt).getTime();
        return g.length > 1
          ? { kind: 'album', data: g[0], docs: g, ts }
          : { kind: 'doc', data: g[0], ts };
      }),
    ];
    return items.sort((a, b) => b.ts - a.ts);
  }, [messages, shownDocs]);

  // A quoted file that belongs to an album reads "Album · N files".
  const albumSize = useMemo(() => albumSizes(documents), [documents]);
  const docLabel = useCallback(
    (d: { fileName: string; batchId?: string | null; fileType?: string }) => {
      if (d.fileType === 'AUDIO') return `🎤 ${t('voice.message')}`;
      const count = d.batchId ? albumSize.get(d.batchId) : undefined;
      return count ? t('common.album', { count }) : d.fileName;
    },
    [albumSize, t],
  );

  // ─── Jump to a replied-to message/document ─────────────────────────
  const [highlightId, setHighlightId] = useState<string | null>(null);
  const [cardOpen, setCardOpen] = useState(false);
  // Latest list / loader in refs so the jump can read them after awaiting.
  const dataRef = useRef(data);
  const loadOlderRef = useRef(loadOlder);
  useEffect(() => {
    dataRef.current = data;
    loadOlderRef.current = loadOlder;
  });
  const scrollRetries = useRef(0);
  const onScrollToIndexFailed = useCallback(
    (info: { index: number; averageItemLength: number }) =>
      retryScrollToIndex(listRef.current, info, scrollRetries),
    [],
  );
  const scrollToMessage = useCallback(
    (targetId?: string | null) => {
      if (!targetId) return;
      // Older than the loaded pages → load back until it's there.
      void revealInList({
        items: () => dataRef.current,
        matches: (it) =>
          it.data.id === targetId ||
          (it.kind === 'album' && it.docs.some((d) => d.id === targetId)),
        scrollTo: (index) => {
          listRef.current?.scrollToIndex({ index, animated: true, viewPosition: 0.5 });
          setHighlightId(targetId);
          setTimeout(
            () => setHighlightId((h) => (h === targetId ? null : h)),
            1500,
          );
        },
        loadOlder: () => loadOlderRef.current(),
      }).then((found) => {
        if (!found) Alert.alert('', t('chat.quotedNotFound'));
      });
    },
    [t],
  );

  // Opened from a push → straight to that message.
  useFocusMessage(
    typeof focusMessageId === 'string' ? focusMessageId : undefined,
    data,
    (it, id) =>
      it.data.id === id ||
      (it.kind === 'album' && it.docs.some((d) => d.id === id)),
    scrollToMessage,
  );

  // ─── Attach flow ───────────────────────────────────────────────────
  // Files show in the chat at once and upload in the background
  // (lib/upload-outbox); `prepare` (photo compression) runs inside the job.
  const sendDocs = (input: {
    files: LocalFile[];
    prepare?: () => Promise<LocalFile[]>;
    durationMs?: number | null;
    waveform?: string | null;
    replyToMessageId?: string | null;
    replyToDocumentId?: string | null;
  }) => {
    if (!me || !peerId) return;
    const otherUserId = peerId;
    const reply = {
      replyToMessageId: input.replyToMessageId ?? null,
      replyToDocumentId: input.replyToDocumentId ?? null,
    };
    sendFiles<ConversationDocumentFull>({
      conversation: uploadConversation,
      files: input.files,
      prepare: input.prepare,
      meId: me.id,
      serverDocs: documents,
      durationMs: input.durationMs,
      waveform: input.waveform,
      extra: {
        otherUserId,
        fileUrl: '',
        publicId: null,
        uploader: { id: me.id, firstName: me.firstName, lastName: me.lastName ?? null, role: me.role },
        ...reply,
      },
      upload: (files, onProgress) =>
        uploadDocs.mutateAsync({
          files: files.map((f) => ({ uri: f.uri, name: f.name, type: f.mimeType })),
          durationMs: input.durationMs,
          waveform: input.waveform,
          ...reply,
          onProgress,
        }),
      onSent: (real) =>
        queryClient.setQueryData<ConversationDocumentFull[]>(
          ['conversation-documents', otherUserId],
          (old) => addToDocList(old, real),
        ),
      onError: (e) => Alert.alert(t('documents.uploadFailed'), uploadErrorText(e, t)),
    });
    listRef.current?.scrollToOffset({ offset: 0, animated: true });
  };

  const pickAndUpload = async (source: 'camera' | 'gallery' | 'document') => {
    try {
      if (source === 'camera') {
        const perm = await ImagePicker.requestCameraPermissionsAsync();
        if (!perm.granted) return;
        const r = await ImagePicker.launchCameraAsync({ quality: PICKER_QUALITY });
        if (r.canceled) return;
        sendDocs({ files: pickedPhotos(r.assets), prepare: () => compressPhotos(r.assets) });
      } else if (source === 'gallery') {
        const perm = await ImagePicker.requestMediaLibraryPermissionsAsync();
        if (!perm.granted) return;
        const r = await ImagePicker.launchImageLibraryAsync({
          mediaTypes: ['images'],
          allowsMultipleSelection: true,
          quality: PICKER_QUALITY,
        });
        if (r.canceled) return;
        sendDocs({ files: pickedPhotos(r.assets), prepare: () => compressPhotos(r.assets) });
      } else {
        const r = await DocumentPicker.getDocumentAsync({
          multiple: true,
          copyToCacheDirectory: true,
          type: '*/*',
        });
        if (r.canceled) return;
        sendDocs({
          files: r.assets.map((a) => ({
            uri: a.uri,
            name: readableFileName(a.name),
            mimeType: a.mimeType ?? 'application/octet-stream',
          })),
        });
      }
    } catch (e) {
      Alert.alert(t('documents.uploadFailed'), uploadErrorText(e, t));
    }
  };

  const showAttachSheet = () => {
    Alert.alert(t('trip.attachSheet.title'), t('documents.uploadSheet.subtitle'), [
      { text: t('documents.uploadSheet.camera'), onPress: () => pickAndUpload('camera') },
      { text: t('documents.uploadSheet.gallery'), onPress: () => pickAndUpload('gallery') },
      { text: t('documents.uploadSheet.file'), onPress: () => pickAndUpload('document') },
      { text: t('common.cancel'), style: 'cancel' },
    ], { cancelable: true }); // Android: a tap outside closes it
  };

  // Voice message: recorded in the composer, sent at once as its own bubble
  // (an active reply target travels with it).
  const sendVoice = (file: VoiceFile, durationMs: number, waveform: string | null) => {
    const reply = replyingTo;
    setReplyingTo(null);
    sendDocs({
      files: [{ uri: file.uri, name: file.name, mimeType: file.mimeType }],
      durationMs,
      waveform,
      replyToMessageId: reply?.targetType === 'msg' ? reply.id : null,
      replyToDocumentId: reply?.targetType === 'doc' ? reply.id : null,
    });
  };
  const voice = useVoiceRecorder(
    (file, durationMs, waveform) => sendVoice(file, durationMs, waveform),
  );

  const openDoc = useCallback(
    async (doc: ConversationDocumentFull) => {
      if (doc.fileType === 'PHOTO') {
        const i = galleryPhotos.findIndex((p) => p.id === doc.id);
        if (i < 0) return;
        if (folderOpen) {
          // From the documents folder: iOS won't show a Modal while
          // another one is still closing — close it, then open.
          setFolderOpen(false);
          setTimeout(() => setGalleryIndex(i), 400);
        } else {
          setGalleryIndex(i);
        }
        return;
      }
      try {
        await openRemoteFile(doc);
      } catch (e) {
        Alert.alert(t('documents.cannotOpen'), (e as Error).message);
      }
    },
    [t, galleryPhotos, folderOpen],
  );

  // Stable per-list callbacks so the memoized bubbles don't re-render on every
  // parent update (typing, presence ticks).
  const handleMsgLongPress = useCallback((m: DirectMessage) => setSheetFor(m), []);
  const handleDocLongPress = useCallback(
    (d: ConversationDocumentFull) => setDocSheetFor(d),
    [],
  );

  // ─── Send / edit ───────────────────────────────────────────────────
  const handleSend = async () => {
    const trimmed = text.trim();
    if (!trimmed) return;

    if (editing) {
      if (trimmed === editing.original.trim()) {
        setEditing(null);
        setText('');
        return;
      }
      try {
        await editMsg.mutateAsync({ id: editing.id, content: trimmed });
      } finally {
        setEditing(null);
        setText('');
      }
      return;
    }

    const replyMsgId = replyingTo?.targetType === 'msg' ? replyingTo.id : null;
    const replyDocId = replyingTo?.targetType === 'doc' ? replyingTo.id : null;
    typing.notifyStopTyping();
    enqueueMessage({
      kind: 'dm',
      scopeId: peerId,
      content: trimmed,
      replyToId: replyMsgId,
      replyToDocumentId: replyDocId,
    });
    setText('');
    setReplyingTo(null);
    // Snap to the newest so the just-sent message isn't hidden under the composer.
    listRef.current?.scrollToOffset({ offset: 0, animated: true });
    setShowScrollDown(false);
  };

  // ─── Header ────────────────────────────────────────────────────────
  const peerName = fullName(peer) || t('nav.chatFallback');

  return (
    <KeyboardPaddingView style={[styles.root, { backgroundColor: c.background }]}>
      <ChatBackground />
      {/* Header */}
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
        <Pressable
          onPress={goBackToChat}
          hitSlop={10}
          style={styles.backBtn}
        >
          <Ionicons name="chevron-back" size={26} color={c.foreground} />
        </Pressable>
        {/* Tap the peer's avatar/name → mini profile card */}
        <Pressable onPress={() => peerId && setCardOpen(true)} hitSlop={6} style={styles.headerPeer}>
          <View style={{ width: 36, height: 36 }}>
            <ChatAvatar user={peer} size={36} />
            <View style={{ position: 'absolute', right: -2, bottom: -2 }}>
              <StatusDot user={peer} size={11} ring={c.card} />
            </View>
          </View>
          <View style={styles.headerText}>
            <Text style={[styles.headerName, { color: c.foreground }]} numberOfLines={1}>
              {peerName}
            </Text>
            <Text style={[styles.headerRole, { color: c.mutedForeground }]} numberOfLines={1}>
              {peer?.role?.toLowerCase()}
            </Text>
            {peerLastSeen ? (
              <Text style={[styles.headerLastSeen, { color: c.mutedForeground }]} numberOfLines={1}>
                {peerLastSeen}
              </Text>
            ) : null}
          </View>
        </Pressable>
        {/* Quick access to all attachments — same pill as the Trip chat */}
        <Pressable
          onPress={() => setFolderOpen(true)}
          hitSlop={6}
          style={({ pressed }) => [styles.folderBtn, { opacity: pressed ? 0.6 : 1 }]}
        >
          <Ionicons name="folder-outline" size={16} color={c.mutedForeground} />
          <Text style={[styles.folderBtnText, { color: c.mutedForeground }]}>
            {liveDocs.length}
          </Text>
        </Pressable>
        <NotificationBell colors={c} />
      </View>

      {/* Messages */}
      <View style={{ flex: 1 }}>
      {isLoading ? (
        <View style={styles.center}>
          <ActivityIndicator color={c.primary} />
        </View>
      ) : (
        <FlatList
          ref={listRef}
          data={data}
          // stableKey: a sent file keeps its key when swapped for the stored one.
          keyExtractor={(it) => `${it.kind}:${stableKey(it.data.id)}`}
          initialNumToRender={12}
          maxToRenderPerBatch={10}
          windowSize={11}
          removeClippedSubviews
          inverted
          onScroll={(e) =>
            setShowScrollDown(e.nativeEvent.contentOffset.y > 200)
          }
          scrollEventThrottle={16}
          contentContainerStyle={{ paddingVertical: Spacing.sm }}
          onScrollToIndexFailed={onScrollToIndexFailed}
          // Tap on a message gap dismisses the keyboard; a scroll drag too.
          keyboardShouldPersistTaps="handled"
          keyboardDismissMode="on-drag"
          // Inverted list → reaching the "end" is the visual top: pull the
          // previous page of history. The footer (rendered at the top of an
          // inverted list) shows the loading spinner.
          onEndReachedThreshold={0.3}
          onEndReached={() => {
            if (hasMore && !loadingOlder) loadOlder();
          }}
          ListFooterComponent={
            loadingOlder ? (
              <View style={{ paddingVertical: Spacing.md }}>
                <ActivityIndicator size="small" color={c.mutedForeground} />
              </View>
            ) : undefined
          }
          renderItem={({ item }) =>
            item.kind === 'msg' ? (
              <MessageBubble
                msg={item.data}
                isOwn={item.data.senderId === myId}
                myId={myId}
                highlighted={item.data.id === highlightId}
                onLongPress={handleMsgLongPress}
                onReplyJump={scrollToMessage}
                docLabel={docLabel}
              />
            ) : item.kind === 'album' ? (
              <AlbumBubble
                docs={item.docs}
                isOwn={item.data.uploadedBy === myId}
                myId={myId}
                highlighted={item.docs.some((d) => d.id === highlightId)}
                onOpen={openDoc}
                onLongPress={handleDocLongPress}
              />
            ) : (
              <DocBubble
                doc={item.data}
                isOwn={item.data.uploadedBy === myId}
                myId={myId}
                highlighted={item.data.id === highlightId}
                onOpen={openDoc}
                onLongPress={handleDocLongPress}
              />
            )
          }
        />
      )}
      {showScrollDown && (
        <Pressable
          onPress={() =>
            listRef.current?.scrollToOffset({ offset: 0, animated: true })
          }
          hitSlop={8}
          style={[
            styles.scrollDownBtn,
            { backgroundColor: c.card, borderColor: c.border },
          ]}
        >
          <Ionicons name="chevron-down" size={22} color={c.foreground} />
        </Pressable>
      )}
      </View>

      {/* Reply banner */}
      {replyingTo && !editing && (
        <Banner
          kind="reply"
          target={replyingTo}
          onCancel={() => setReplyingTo(null)}
        />
      )}

      {/* Edit banner */}
      {editing && (
        <Banner
          kind="edit"
          target={{
            id: editing.id,
            targetType: 'msg',
            senderName: fullName(me) || null,
            content: editing.original,
            isDeleted: false,
          }}
          onCancel={() => {
            setEditing(null);
            setText('');
          }}
        />
      )}

      {/* Typing indicator — same row as the trip chat. */}
      <TypingIndicator names={typing.typers.size > 0 ? [peerName] : []} />

      {/* Composer */}
      {me?.company?.isActive === false ? (
        <View
          style={[
            styles.composer,
            {
              backgroundColor: c.card,
              borderTopColor: c.border,
              paddingBottom: composerPad,
              justifyContent: 'center',
            },
          ]}
        >
          <Text style={{ color: c.mutedForeground, fontSize: 12, textAlign: 'center' }}>
            {t('chat.companyDeactivatedNotice')}
          </Text>
        </View>
      ) : (
        <View
          style={[
            styles.composer,
            {
              backgroundColor: c.card,
              borderTopColor: c.border,
              paddingBottom: composerPad,
            },
          ]}
        >
          {voice.recording ? (
          <VoiceRecordingBar elapsedMs={voice.elapsedMs} />
        ) : voice.draft ? (
          <VoicePreviewBar draft={voice.draft} onDiscard={voice.discardDraft} />
        ) : (
        <>
          {!editing && (
            <>
              <Pressable
                onPress={showAttachSheet}
                hitSlop={6}
                style={({ pressed }) => [
                  styles.attachBtn,
                  { opacity: pressed ? 0.5 : 1 },
                ]}
              >
                <Ionicons name="attach" size={24} color={c.mutedForeground} />
              </Pressable>
              <Pressable
                onPress={() => void pickAndUpload('camera')}
                hitSlop={6}
                style={({ pressed }) => [
                  styles.attachBtn,
                  { opacity: pressed ? 0.5 : 1 },
                ]}
              >
                <Ionicons name="camera-outline" size={24} color={c.mutedForeground} />
              </Pressable>
            </>
          )}
          <Pressable
            onPress={() => {
              Keyboard.dismiss();
              setEmojiOpen(true);
            }}
            hitSlop={6}
            style={({ pressed }) => [
              styles.attachBtn,
              { opacity: pressed ? 0.6 : 1 },
            ]}
          >
            <Ionicons name="happy-outline" size={24} color={c.mutedForeground} />
          </Pressable>
          </>
        )}
          {/* Always mounted: unmounting it while the mic is held closed the keyboard,
              the composer jumped and the mic slid out from under the finger. */}
          <TextInput
            value={text}
            onChangeText={(v) => {
              setText(v);
              if (!editing) typing.notifyTyping();
            }}
            onBlur={typing.notifyStopTyping}
            placeholder={editing ? t('chat.editPlaceholder') : t('chat.messagePlaceholder')}
            placeholderTextColor={c.mutedForeground}
            style={[styles.input, !text && styles.inputEmpty, { color: c.foreground, backgroundColor: c.muted },
            (voice.recording || voice.draft) && styles.inputHidden,
          ]}
            multiline
          />
        {/* One button for the whole hold: the composer changes around it. */}
        {voice.draft ? (
          <VoiceSendButton onPress={voice.sendDraft} />
        ) : !editing && !text.trim() ? (
          <VoiceMicButton
            onHoldStart={() => void voice.startHold()}
            onHoldEnd={voice.endHold}
            recording={voice.recording}
          />
        ) : (
        <Pressable
            onPress={handleSend}
            disabled={!text.trim()}
            style={({ pressed }) => [
              styles.sendBtn,
              {
                backgroundColor: c.primary,
                opacity: pressed ? 0.7 : text.trim() ? 1 : 0.4,
              },
            ]}
          >
            <Ionicons
              name={editing ? 'checkmark' : 'send'}
              size={18}
              color={c.primaryForeground}
            />
          </Pressable>
        )}
        </View>
      )}

      <EmojiPickerSheet
        open={emojiOpen}
        onClose={() => setEmojiOpen(false)}
        onEmojiSelected={(e) => setText((prev) => prev + e.emoji)}
      />

      {/* Tap the peer header → mini profile card */}
      <UserCardSheet userId={cardOpen ? peerId : null} onClose={() => setCardOpen(false)}
      />

      {/* Long-press menu */}
      <MessageActionsSheet
        visible={!!sheetFor}
        onClose={() => setSheetFor(null)}
        actions={buildActions({
          msg: sheetFor,
          isOwn: sheetFor?.senderId === myId,
          onReply: (m) => {
            setReplyingTo({
              id: m.id,
              targetType: 'msg',
              senderName: fullName(m.sender) || null,
              content: m.content,
              isDeleted: !!m.deletedAt,
            });
            setEditing(null);
          },
          onCopy: (m) => Clipboard.setStringAsync(m.content),
          onEdit: (m) => {
            setEditing({ id: m.id, original: m.content });
            setText(m.content);
            setReplyingTo(null);
          },
          onDelete: (m) => deleteMsg.mutate(m.id),
        })}
      />

      {/* Long-press menu for a document — reply + delete only */}
      <MessageActionsSheet
        visible={!!docSheetFor}
        onClose={() => setDocSheetFor(null)}
        actions={{
          onReply: docSheetFor
            ? () => {
                const d = docSheetFor;
                setReplyingTo({
                  id: d.id,
                  targetType: 'doc',
                  senderName: fullName(d.uploader) || null,
                  content: d.caption || docLabel(d),
                  isDeleted: false,
                });
                setEditing(null);
              }
            : undefined,
          onDelete:
            docSheetFor && docSheetFor.uploadedBy === myId
              ? () =>
                  // An album is one message — it goes as a whole.
                  (docSheetFor.batchId ? deleteAlbum : deleteDoc).mutate(docSheetFor.id)
              : undefined,
        }}
      />

      {/* Documents folder — quick access to every attachment in the chat */}
      <DocsFolderModal
        visible={folderOpen}
        docs={liveDocs}
        onOpen={(d) => openDoc(d)}
        onUpload={showAttachSheet}
        uploading={uploadDocs.isPending}
        onClose={() => setFolderOpen(false)}
      />

      {/* Full-screen photo gallery: swipe, pinch / double-tap zoom */}
      <PhotoGallery
        photos={galleryPhotos}
        startIndex={galleryIndex}
        onClose={() => setGalleryIndex(null)}
      />
    </KeyboardPaddingView>
  );
}

// ─── Helpers ──────────────────────────────────────────────────────────────

function buildActions(opts: {
  msg: DirectMessage | null;
  isOwn: boolean;
  onReply: (m: DirectMessage) => void;
  onCopy: (m: DirectMessage) => void;
  onEdit: (m: DirectMessage) => void;
  onDelete: (m: DirectMessage) => void;
}): MessageActions {
  const m = opts.msg;
  if (!m) return { onCopy: () => {} };
  const isDeleted = !!m.deletedAt;
  const canEdit =
    opts.isOwn &&
    !isDeleted &&
    Date.now() - new Date(m.createdAt).getTime() < EDIT_WINDOW_MS;
  return {
    onCopy: () => opts.onCopy(m),
    onReply: isDeleted ? undefined : () => opts.onReply(m),
    onEdit: canEdit ? () => opts.onEdit(m) : undefined,
    onDelete: opts.isOwn && !isDeleted ? () => opts.onDelete(m) : undefined,
  };
}

// ─── Banner (reply / edit preview above composer) ─────────────────────────

function Banner({
  kind,
  target,
  onCancel,
}: {
  kind: 'reply' | 'edit';
  target: ReplyTarget;
  onCancel: () => void;
}) {
  const { t } = useTranslation();
  const scheme = useColorScheme() ?? 'light';
  const c = Colors[scheme];
  return (
    <View
      style={[
        styles.banner,
        { backgroundColor: c.card, borderTopColor: c.border },
      ]}
    >
      <View
        style={[
          styles.bannerQuote,
          { borderLeftColor: c.primary, backgroundColor: `${c.primary}14` },
        ]}
      >
        <View style={styles.bannerTitleRow}>
          <Ionicons
            name={kind === 'edit' ? 'create-outline' : 'arrow-undo-outline'}
            size={12}
            color={c.primary}
          />
          <Text style={[styles.bannerTitle, { color: c.primary }]}>
            {kind === 'edit'
              ? t('chat.editingMessage')
              : t('chat.replyTo', {
                  name: target.senderName ?? t('chat.unknownSender'),
                })}
          </Text>
        </View>
        <Text
          style={[styles.bannerPreview, { color: c.mutedForeground }]}
          numberOfLines={1}
        >
          {target.isDeleted
            ? target.targetType === 'doc'
              ? t('common.fileDeleted')
              : t('common.messageDeleted')
            : target.content}
        </Text>
      </View>
      <Pressable onPress={onCancel} hitSlop={6} style={styles.bannerClose}>
        <Ionicons name="close" size={18} color={c.mutedForeground} />
      </Pressable>
    </View>
  );
}

// ─── Message bubble ───────────────────────────────────────────────────────

const MessageBubble = memo(function MessageBubble({
  msg,
  isOwn,
  myId,
  highlighted,
  onLongPress,
  onReplyJump,
  docLabel,
}: {
  msg: DirectMessage;
  isOwn: boolean;
  myId: string;
  highlighted?: boolean;
  onLongPress: (m: DirectMessage) => void;
  onReplyJump: (targetId: string) => void;
  docLabel: (
    d: { fileName: string; batchId?: string | null; fileType?: string },
  ) => string;
}) {
  const { t } = useTranslation();
  const scheme = useColorScheme() ?? 'light';
  const c = Colors[scheme];
  const isDeleted = !!msg.deletedAt;
  const time = formatTime(msg.createdAt, { hour: '2-digit', minute: '2-digit' });

  // Cluster sits inline with the bubble (own→left, other→right). It always
  // renders my Trigger (active emoji or idle 👍 outline) and appends the
  // other participant's reactions as plain glyphs next to it.
  const sidekick = isDeleted ? null : (
    <MessageReactionsCluster
      type="DM"
      targetId={msg.id}
      reactions={msg.reactions ?? []}
      currentUserId={myId}
    />
  );

  const bubble = (
    <Pressable
      onLongPress={() => onLongPress(msg)}
      delayLongPress={400}
      style={[
        styles.bubble,
        isDeleted
          ? styles.bubbleDeleted
          : isOwn
          ? { backgroundColor: c.primary }
          : { backgroundColor: c.muted },
        highlighted && { borderWidth: 2, borderColor: c.primary },
      ]}
    >
      {!isDeleted && msg.replyTo && (
        <MessageQuote
          senderName={fullName(msg.replyTo.sender)}
          content={msg.replyTo.content}
          isDeleted={!!msg.replyTo.deletedAt}
          onPress={() => onReplyJump(msg.replyTo!.id)}
          variant={isOwn ? 'onPrimary' : 'default'}
        />
      )}
      {!isDeleted && msg.replyToDocument && (
        <MessageQuote
          kind="doc"
          senderName={fullName(msg.replyToDocument.uploader)}
          fileName={docLabel(msg.replyToDocument)}
          content=""
          isDeleted={!!msg.replyToDocument.deletedAt}
          onPress={() => onReplyJump(msg.replyToDocument!.id)}
          variant={isOwn ? 'onPrimary' : 'default'}
        />
      )}
      <LinkedText
        style={[
          styles.bubbleText,
          {
            color: isDeleted
              ? c.mutedForeground
              : isOwn
              ? c.primaryForeground
              : c.foreground,
            fontStyle: isDeleted ? 'italic' : 'normal',
            fontSize: isDeleted ? 12 : 14,
          },
        ]}
          text={isDeleted ? t('common.messageDeleted') : msg.content}
          onPrimary={isOwn}
          onLongPress={() => onLongPress(msg)}
        />
    </Pressable>
  );

  return (
    <View style={[styles.outerCol, isOwn && styles.outerColOwn]}>
      {/* trigger + bubble inline so `alignItems:center` centres trigger
          on the bubble only (not on bubble + meta + bar) */}
      <View style={styles.bubbleRow}>
        {isOwn && sidekick}
        {bubble}
        {!isOwn && sidekick}
      </View>
      <View style={[styles.meta, isOwn && styles.metaOwn]}>
        {msg.editedAt && !isDeleted && (
          <Text
            style={[
              styles.metaText,
              { color: c.mutedForeground, fontStyle: 'italic' },
            ]}
          >
            {t('chat.editedShort')}
          </Text>
        )}
        <Text style={[styles.metaText, { color: c.mutedForeground }]}>
          {time}
        </Text>
        {isOwn && !isDeleted && <OutboxMark msg={msg} />}
        {isOwn && !isDeleted && !msg.pending && !msg.failed && (
          <Text
            style={[
              styles.metaText,
              { color: msg.isRead ? c.primary : c.mutedForeground },
            ]}
          >
            {msg.isRead ? '✓✓' : '✓'}
          </Text>
        )}
      </View>
    </View>
  );
});

// ─── Album bubble (several files sent in one message) ─────────────────────

/**
 * Photo grid (+N), the other files under it, the caption once. Reactions
 * belong to the first file; long press opens the album's actions (reply,
 * delete the whole album). Tapping a photo opens the gallery at it.
 */
const AlbumBubble = memo(function AlbumBubble({
  docs,
  isOwn,
  myId,
  highlighted,
  onOpen,
  onLongPress,
}: {
  docs: ConversationDocumentFull[];
  isOwn: boolean;
  myId: string;
  highlighted?: boolean;
  onOpen: (d: ConversationDocumentFull) => void;
  onLongPress: (d: ConversationDocumentFull) => void;
}) {
  const { t } = useTranslation();
  const scheme = useColorScheme() ?? 'light';
  const c = Colors[scheme];
  const lead = docs[0];
  // Still on its way from this phone (lib/upload-outbox): no actions yet.
  const pending = isPendingDoc(lead);
  // Files can also be deleted one by one from the documents folder.
  const live = docs.filter((d) => !d.deletedAt && d.signedUrl);
  const photos = live.filter((d) => d.fileType === 'PHOTO');
  const files = live.filter((d) => d.fileType !== 'PHOTO');
  const caption = lead.caption?.trim();
  const time = formatTime(lead.createdAt, { hour: '2-digit', minute: '2-digit' });
  const fg = isOwn ? c.primaryForeground : c.foreground;
  const press = pending ? () => {} : () => onLongPress(lead);


  if (live.length === 0) {
    return (
      <View style={[styles.outerCol, isOwn && styles.outerColOwn]}>
        <View style={[styles.bubble, styles.bubbleDeleted]}>
          <Text style={[styles.bubbleText, { color: c.mutedForeground, fontStyle: 'italic', fontSize: 12 }]}>
            {t('common.fileDeleted')}
          </Text>
        </View>
      </View>
    );
  }

  const sidekick = pending ? null : (
    <MessageReactionsCluster
      type="DM_DOC"
      targetId={lead.id}
      reactions={lead.reactions ?? []}
      currentUserId={myId}
    />
  );

  return (
    <View style={[styles.outerCol, isOwn && styles.outerColOwn]}>
      <View style={[styles.bubbleRow, styles.bubbleRowDoc]}>
        {isOwn && sidekick}
        <View
          style={[
            styles.albumBubble,
            { backgroundColor: isOwn ? c.primary : c.muted },
            highlighted && { borderWidth: 2, borderColor: c.primary },
          ]}
        >
          <AlbumGrid
            photos={photos.map((p) => ({ id: p.id, source: docThumbSource(p) }))}
            onOpen={(id) => {
              if (pending) return;
              const p = photos.find((x) => x.id === id);
              if (p) onOpen(p);
            }}
            onLongPress={press}
          />
          {files.map((d) => (
            <Pressable
              key={d.id}
              onPress={pending ? undefined : () => onOpen(d)}
              onLongPress={press}
              delayLongPress={400}
              style={styles.docFileRow}
            >
              <Ionicons name="document-text" size={22} color={fg} />
              <Text style={[styles.docFileName, { color: fg }]} numberOfLines={2}>
                {d.fileName}
              </Text>
            </Pressable>
          ))}
          {!!caption && (
            <Pressable onLongPress={press} delayLongPress={400}>
              <LinkedText style={[styles.albumCaption, { color: fg }]} text={caption} onPrimary={isOwn} onLongPress={press} />
            </Pressable>
          )}
          <UploadOverlay doc={lead} />
        </View>
        {!isOwn && sidekick}
      </View>
      <View style={[styles.meta, isOwn && styles.metaOwn]}>
        <Text style={[styles.metaText, { color: c.mutedForeground }]}>{time}</Text>
      </View>
    </View>
  );
});

// ─── Document bubble (photo thumbnail / file card) ────────────────────────

const DocBubble = memo(function DocBubble({
  doc,
  isOwn,
  myId,
  highlighted,
  onOpen,
  onLongPress,
}: {
  doc: ConversationDocumentFull;
  isOwn: boolean;
  myId: string;
  highlighted?: boolean;
  onOpen: (d: ConversationDocumentFull) => void;
  onLongPress: (d: ConversationDocumentFull) => void;
}) {
  const { t } = useTranslation();
  const scheme = useColorScheme() ?? 'light';
  const c = Colors[scheme];
  const isDeleted = !!doc.deletedAt;
  // Still on its way from this phone (lib/upload-outbox): no actions yet.
  const pending = isPendingDoc(doc);
  const isPhoto = doc.fileType === 'PHOTO';
  const isAudio = doc.fileType === 'AUDIO';
  const time = formatTime(doc.createdAt, { hour: '2-digit', minute: '2-digit' });
  const sidekick = isDeleted || pending ? null : (
    <MessageReactionsCluster
      type="DM_DOC"
      targetId={doc.id}
      reactions={doc.reactions ?? []}
      currentUserId={myId}
    />
  );

  if (isDeleted) {
    return (
      <View style={[styles.outerCol, isOwn && styles.outerColOwn]}>
        <View style={[styles.bubble, styles.bubbleDeleted]}>
          <Text style={[styles.bubbleText, { color: c.mutedForeground, fontStyle: 'italic', fontSize: 12 }]}>
            {t('common.fileDeleted')}
          </Text>
        </View>
      </View>
    );
  }

  return (
    <View style={[styles.outerCol, isOwn && styles.outerColOwn]}>
      <View style={[styles.bubbleRow, styles.bubbleRowDoc]}>
      {isOwn && sidekick}
      <Pressable
        onPress={isAudio || pending ? undefined : () => onOpen(doc)}
        onLongPress={pending ? undefined : () => onLongPress(doc)}
        delayLongPress={400}
        style={[
          styles.docBubble,
          { backgroundColor: isOwn ? c.primary : c.muted },
          highlighted && { borderWidth: 2, borderColor: c.primary },
        ]}
      >
        {isAudio ? (
          <VoiceMessagePlayer
            uri={doc.signedUrl}
            durationMs={doc.durationMs}
            waveform={doc.waveform}
            isOwn={isOwn}
          />
        ) : isPhoto ? (
          <DocThumb doc={doc} style={styles.docThumb} />
        ) : (
          <View style={styles.docFileRow}>
            <Ionicons
              name="document-text"
              size={22}
              color={isOwn ? c.primaryForeground : c.foreground}
            />
            <Text
              style={[styles.docFileName, { color: isOwn ? c.primaryForeground : c.foreground }]}
              numberOfLines={2}
            >
              {doc.fileName}
            </Text>
          </View>
        )}
        {doc.caption ? (
          <LinkedText style={[styles.docCaption, { color: isOwn ? c.primaryForeground : c.foreground }]} text={doc.caption} onPrimary={isOwn} onLongPress={() => onLongPress(doc)} />
        ) : null}
        <UploadOverlay doc={doc} />
      </Pressable>
      {!isOwn && sidekick}
      </View>
      <View style={[styles.meta, isOwn && styles.metaOwn]}>
        <Text style={[styles.metaText, { color: c.mutedForeground }]}>{time}</Text>
        {isOwn && pending && <Ionicons name="time-outline" size={12} color={c.mutedForeground} />}
        {isOwn && !pending && (
          <Text style={[styles.metaText, { color: doc.isRead ? c.primary : c.mutedForeground }]}>
            {doc.isRead ? '✓✓' : '✓'}
          </Text>
        )}
      </View>
    </View>
  );
});

// ─── Documents folder modal — standardised with the Trip docs modal ───────

type DocTab = 'ALL' | 'PHOTO' | 'DOCUMENT' | 'AUDIO';

function DocsFolderModal({
  visible,
  docs,
  onOpen,
  onUpload,
  uploading,
  onClose,
}: {
  visible: boolean;
  docs: ConversationDocumentFull[];
  onOpen: (d: ConversationDocumentFull) => void;
  onUpload: () => void;
  uploading: boolean;
  onClose: () => void;
}) {
  const { t } = useTranslation();
  const scheme = useColorScheme() ?? 'light';
  const c = Colors[scheme];
  const insets = useSafeAreaInsets();
  const [tab, setTab] = useState<DocTab>('ALL');

  const photos = docs.filter((d) => d.fileType === 'PHOTO');
  const documents = docs.filter((d) => d.fileType === 'DOCUMENT');
  // Voice messages of the chat — they play right in the list.
  const audios = docs.filter((d) => d.fileType === 'AUDIO');
  const filtered =
    tab === 'ALL' ? docs : tab === 'PHOTO' ? photos : tab === 'AUDIO' ? audios : documents;
  const counts = {
    ALL: docs.length,
    PHOTO: photos.length,
    DOCUMENT: documents.length,
    AUDIO: audios.length,
  };

  return (
    <Modal
      visible={visible}
      animationType="slide"
      presentationStyle="pageSheet"
      onRequestClose={onClose}
    >
      <View style={{ flex: 1, backgroundColor: c.background }}>
        <View
          style={[
            styles.docsHeader,
            {
              backgroundColor: c.card,
              borderBottomColor: c.border,
              paddingTop: insets.top + Spacing.sm,
            },
          ]}
        >
          <Pressable onPress={onClose} hitSlop={8} style={{ padding: 4 }}>
            <Ionicons name="close" size={24} color={c.foreground} />
          </Pressable>
          <Text style={[styles.docsTitle, { color: c.foreground }]}>{t('nav.items.documents')}</Text>
          <Pressable
            onPress={onUpload}
            disabled={uploading}
            hitSlop={8}
            style={({ pressed }) => [
              styles.uploadBtn,
              { backgroundColor: c.primary, opacity: pressed || uploading ? 0.85 : 1 },
            ]}
          >
            {uploading ? (
              <ActivityIndicator size="small" color="#fff" />
            ) : (
              <Ionicons name="cloud-upload-outline" size={16} color="#fff" />
            )}
            <Text style={styles.uploadText}>{t('common.upload')}</Text>
          </Pressable>
        </View>

        {/* Tabs */}
        <View style={[styles.docsTabs, { borderBottomColor: c.border }]}>
          {(['ALL', 'PHOTO', 'DOCUMENT', 'AUDIO'] as DocTab[]).map((tabKey) => {
            const active = tabKey === tab;
            const label =
              tabKey === 'ALL'
                ? t('documents.tabs.all')
                : tabKey === 'PHOTO'
                  ? t('documents.tabs.photos')
                  : tabKey === 'AUDIO'
                    ? t('documents.tabs.audio')
                    : t('documents.tabs.documents');
            return (
              <Pressable
                key={tabKey}
                onPress={() => setTab(tabKey)}
                style={[
                  styles.docsTab,
                  active && { borderBottomColor: c.primary, borderBottomWidth: 2 },
                ]}
              >
                <Text
                  style={[
                    styles.docsTabText,
                    {
                      color: active ? c.primary : c.mutedForeground,
                      fontWeight: active ? '700' : '500',
                    },
                  ]}
                >
                  {label} ({counts[tabKey]})
                </Text>
              </Pressable>
            );
          })}
        </View>

        {filtered.length === 0 ? (
          <View style={styles.center}>
            <Text style={{ color: c.mutedForeground }}>{t('documents.nothingHere')}</Text>
          </View>
        ) : (
          <InsetFlatList bottomGap={Spacing.lg}
            data={filtered}
            keyExtractor={(d) => d.id}
            contentContainerStyle={{ padding: Spacing.lg, gap: Spacing.sm }}
            renderItem={({ item }) => item.fileType === 'AUDIO' ? (
              <AudioDocRow doc={item} />
            ) : (
              <Pressable
                onPress={() => onOpen(item)}
                style={({ pressed }) => [
                  styles.docRow,
                  {
                    backgroundColor: c.card,
                    borderColor: c.border,
                    borderRadius: Radius.md,
                    opacity: pressed ? 0.92 : 1,
                  },
                ]}
              >
                {item.fileType === 'PHOTO' ? (
                  <DocThumb doc={item} style={styles.docRowThumb} />
                ) : (
                  <View
                    style={[
                      styles.docRowThumb,
                      { backgroundColor: c.muted, alignItems: 'center', justifyContent: 'center' },
                    ]}
                  >
                    <Ionicons name="document-text-outline" size={24} color={c.mutedForeground} />
                  </View>
                )}
                <View style={{ flex: 1 }}>
                  <Text style={[styles.docRowName, { color: c.foreground }]} numberOfLines={2}>
                    {item.fileName}
                  </Text>
                  <Text style={[styles.docRowMeta, { color: c.mutedForeground }]}>
                    {formatDate(item.createdAt)}
                    {fullName(item.uploader) ? ` · ${fullName(item.uploader)}` : ''}
                  </Text>
                </View>
              </Pressable>
            )}
          />
        )}
      </View>
    </Modal>
  );
}

// ─── Styles ───────────────────────────────────────────────────────────────

const styles = StyleSheet.create({
  root: { flex: 1 },
  center: { flex: 1, alignItems: 'center', justifyContent: 'center' },
  scrollDownBtn: {
    position: 'absolute',
    right: 16,
    bottom: 16,
    width: 44,
    height: 44,
    borderRadius: 22,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
    shadowColor: '#000',
    shadowOpacity: 0.15,
    shadowRadius: 4,
    shadowOffset: { width: 0, height: 2 },
    elevation: 3,
  },

  // Header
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

  // Document bubble
  docBubble: {
    borderRadius: Radius.lg,
    padding: 4,
    maxWidth: '100%',
    overflow: 'hidden',
  },
  docThumb: { width: 200, height: 200, borderRadius: Radius.md },
  docFileRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.sm,
    paddingHorizontal: 8,
    paddingVertical: 8,
    maxWidth: 240,
  },
  // flexShrink, not flex: 1 — in a content-sized bubble flex: 1 squeezed the
  // name to zero width on Android (file cards showed no name).
  docFileName: { flexShrink: 1, fontSize: 13, fontWeight: '600' },
  docCaption: { fontSize: 13, paddingHorizontal: 6, paddingVertical: 4 },
  albumBubble: { borderRadius: Radius.lg, overflow: 'hidden', width: 240 },
  albumCaption: { fontSize: 14, lineHeight: 18, paddingHorizontal: 10, paddingVertical: 8 },

  // Photo viewer
  viewerBackdrop: {
    flex: 1,
    backgroundColor: 'rgba(0,0,0,0.92)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  viewerImage: { width: '100%', height: '100%' },
  viewerClose: { position: 'absolute', right: Spacing.lg },

  // Documents folder (standardised with the Trip docs modal)
  docsHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.md,
    paddingHorizontal: Spacing.lg,
    paddingBottom: Spacing.md,
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
  docsTitle: { flex: 1, fontSize: 16, fontWeight: '700' },
  uploadBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: Spacing.md,
    paddingVertical: 8,
    borderRadius: Radius.md,
  },
  uploadText: { color: '#fff', fontSize: 13, fontWeight: '700' },
  docsTabs: { flexDirection: 'row', borderBottomWidth: StyleSheet.hairlineWidth },
  docsTab: { flex: 1, paddingVertical: Spacing.md, alignItems: 'center' },
  docsTabText: { fontSize: 13 },
  docRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.md,
    padding: Spacing.sm,
    borderWidth: StyleSheet.hairlineWidth,
  },
  docRowThumb: { width: 56, height: 56, borderRadius: Radius.sm },
  docRowName: { fontSize: 13, fontWeight: '600' },
  docRowMeta: { fontSize: 10, marginTop: 2 },
  attachBtn: {
    width: 38,
    height: 38,
    alignItems: 'center',
    justifyContent: 'center',
  },

  // Outer column owns the bubble + meta + bar so they share the same
  // horizontal edge (own→right, other→left). The reaction trigger sits
  // inside `bubbleRow` so it's only centred relative to the bubble itself
  // — not the whole column (which would push the trigger off-centre).
  outerCol: {
    paddingHorizontal: Spacing.md,
    paddingVertical: 3,
    maxWidth: '92%',
    alignSelf: 'flex-start',
  },
  outerColOwn: { alignSelf: 'flex-end' },
  bubbleRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  // Attachments vary in height; pin the reaction to the bubble's bottom edge
  // so the gap reads the same for tall photos and short file cards.
  bubbleRowDoc: { alignItems: 'flex-end' },
  barWrap: { marginTop: 3 },
  barWrapOwn: { alignItems: 'flex-end' },

  bubble: {
    // Shrink next to the reaction trigger — maxWidth '100%' alone lets a long
    // message push the row past the screen edge.
    flexShrink: 1,
    borderRadius: Radius.lg,
    paddingHorizontal: 12,
    paddingVertical: 8,
    maxWidth: '100%',
  },
  bubbleDeleted: {
    backgroundColor: 'rgba(128,128,128,0.15)',
    paddingHorizontal: 10,
    paddingVertical: 4,
  },
  bubbleText: { lineHeight: 18 },

  meta: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingHorizontal: 4,
    marginTop: 2,
  },
  metaOwn: { flexDirection: 'row-reverse' },
  metaText: { fontSize: 10 },

  // Banner (reply / edit)
  banner: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: Spacing.md,
    paddingVertical: Spacing.xs,
    borderTopWidth: StyleSheet.hairlineWidth,
    gap: Spacing.sm,
  },
  bannerQuote: {
    flex: 1,
    borderLeftWidth: 2,
    paddingLeft: Spacing.sm,
    paddingVertical: 2,
    borderRadius: Radius.sm,
  },
  bannerTitleRow: { flexDirection: 'row', alignItems: 'center', gap: 3 },
  bannerTitle: { fontSize: 11, fontWeight: '600' },
  bannerPreview: { fontSize: 11, marginTop: 1 },
  bannerClose: { padding: 4 },

  // Composer
  composer: {
    flexDirection: 'row',
    alignItems: 'flex-end',
    paddingHorizontal: Spacing.sm,
    paddingTop: Spacing.sm,
    borderTopWidth: StyleSheet.hairlineWidth,
    gap: Spacing.sm,
  },
  // Android keeps a multiline input at its grown height after the text is
  // cleared; an empty composer is pinned back to one line.
  inputEmpty: { height: 38 },
  inputHidden: { position: 'absolute', width: 1, height: 1, opacity: 0 },
  input: {
    flex: 1,
    minHeight: 38,
    maxHeight: 120,
    borderRadius: Radius.md,
    paddingHorizontal: Spacing.md,
    paddingVertical: 8,
    fontSize: 15,
  },
  sendBtn: {
    width: 38,
    height: 38,
    borderRadius: 19,
    alignItems: 'center',
    justifyContent: 'center',
  },
});
