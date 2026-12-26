import { DocThumb, docThumbSource } from "@/components/doc-thumb";
import { Ionicons, MaterialCommunityIcons } from "@expo/vector-icons";
import { OutboxMark } from "@/components/outbox-mark";
import { openRemoteFile, readableFileName } from "@/lib/open-file";
import { compressPhotos, pickedPhotos, PICKER_QUALITY } from "@/lib/compress-photo";
import { UploadOverlay } from "@/components/upload-overlay";
import {
  addToDocList,
  isPendingDoc,
  sendFiles,
  stableKey,
  useMergedUploads,
} from "@/lib/upload-outbox";
import { useQueryClient } from "@tanstack/react-query";
import { albumSizes, groupAlbums } from "@/lib/albums";
import { AlbumGrid } from "@/components/album-grid";
import { AudioDocRow } from "@/components/audio-doc-row";
import { EDIT_WINDOW_MS } from "@/lib/constants";
import { fullName, formatStopWindow } from "@/lib/format";
import { roleBadgeIcon } from "@/lib/roles";
import { useIsFocused, useNavigation , router, Stack, useLocalSearchParams } from "expo-router";
import type { DrawerNavigationProp } from "expo-router/drawer";
import * as Clipboard from "expo-clipboard";
import * as DocumentPicker from "expo-document-picker";
import * as ImagePicker from "expo-image-picker";
import * as Linking from "expo-linking";
import { memo, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import {
  ActivityIndicator,
  Alert,
  Animated,
  // eslint-disable-next-line no-restricted-imports -- inverted chat timeline — the composer owns the bottom inset
  FlatList,
  Keyboard,
  Modal,
  Platform,
  Pressable,
  RefreshControl,
  // eslint-disable-next-line no-restricted-imports -- height-capped stops panel inside the trip header
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  useWindowDimensions,
  View,
} from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
// Keyboard avoider that can't get stuck lifted (see the component). Requires
// the <KeyboardProvider> mounted in app/_layout.tsx.
import { KeyboardPaddingView } from "@/components/keyboard-padding-view";
import { revealInList, retryScrollToIndex } from "@/lib/reveal-in-list";
import { TypingDots } from "@/components/typing-indicator";
import { EmojiPickerSheet } from "@/components/emoji-picker-sheet";

import { MessageReactionsCluster } from "@/components/message-reactions";
import {
  useVoiceRecorder,
  VoiceMicButton,
  VoicePreviewBar,
  VoiceRecordingBar,
  VoiceSendButton,
  type VoiceFile,
} from "@/components/voice-recorder";
import { VoiceMessagePlayer } from "@/components/voice-message-player";
import { ChatBackground } from "@/components/chat-background";
import { MessageActionsSheet } from "@/components/message-actions-sheet";
import { UserCardSheet } from "@/components/user-card-sheet";
import { MessageQuote } from "@/components/message-quote";
import { LinkedText } from "@/components/linked-text";
import { ScreenPlaceholder } from "@/components/screen-placeholder";
import { StatusPicker } from "@/components/status-picker";
import { Colors, Radius, Spacing } from "@/constants/theme";
import { InsetFlatList, InsetScrollView } from "@/components/inset-list";
import { tripStage, type TripStage } from "@/constants/trip-status";
import { useColorScheme } from "@/hooks/use-color-scheme";
import { PhotoGallery } from "@/components/photo-gallery";
import { useClearChatNotifications } from "@/hooks/use-clear-chat-notifications";
import { useComposerBottomPadding } from "@/hooks/use-composer-bottom-padding";
import { useFocusMessage } from "@/hooks/use-focus-message";
import { documentKeys, useTripDocuments, useUploadDocuments } from "@/hooks/use-documents";
import { NotificationBell } from "@/components/notification-bell";
import { ChatMessage, useTripChat } from "@/hooks/use-trip-chat";
import {
  useActiveTrip,
  useMyTrips,
  useTrip,
  useUpdateMyTripStatus,
} from "@/hooks/use-trips";
import { DriverDocument, UploadFileLocal } from "@/lib/documents-api";
import { formatDate, formatTime } from "@/lib/format-date";
import { systemMessageText } from "@/lib/system-message";
import { Trip, StopType } from "@/lib/types";
import { useUser } from "@/store/auth";
import { NoTripDm } from "@/components/no-trip-dm";
import { useDriverTruck } from "@/hooks/use-truck";
import { lastFinishedTrip, noTripDmPeer } from "@/lib/no-trip";
import { uploadErrorText } from '@/lib/upload-error';

// Reply target for the composer banner — a message or a document quote.
type TripReplyTarget = {
  id: string;
  targetType: "msg" | "doc";
  senderName: string | null;
  content: string;
  isDeleted: boolean;
};

// ─── Main screen ─────────────────────────────────────────────────────────────

export default function TripScreen() {
  const { t } = useTranslation();
  const scheme = useColorScheme() ?? "light";
  const c = Colors[scheme];
  const user = useUser();

  // When opened from My Trips list a tripId param is passed → load that
  // specific trip. Otherwise default to the driver's currently active trip.
  const params = useLocalSearchParams<{ tripId?: string; messageId?: string }>();
  const explicitTripId =
    typeof params.tripId === "string" ? params.tripId : undefined;

  const activeQuery = useActiveTrip();
  const specificQuery = useTrip(explicitTripId);
  const trip = explicitTripId ? specificQuery.data : activeQuery.data;
  const isLoading = explicitTripId
    ? specificQuery.isLoading
    : activeQuery.isLoading;
  const refetch = explicitTripId ? specificQuery.refetch : activeQuery.refetch;
  const updateStatus = useUpdateMyTripStatus();
  // No trip in progress → the chat is the DM with the truck's manager (the
  // driver's own trips give the "last trip" line). A trip opened from My
  // Trips that can't be loaded keeps the plain placeholder.
  const driverTruck = useDriverTruck();
  const { data: myTrips } = useMyTrips();
  const screenFocused = useIsFocused();
  const dmPeerId = noTripDmPeer({
    hasTrip: !!trip || !!explicitTripId,
    peerId: driverTruck.data?.manager?.id,
    meId: user?.id,
  });

  const [manualRefreshing, setManualRefreshing] = useState(false);
  const handleManualRefresh = async () => {
    setManualRefreshing(true);
    await refetch();
    setManualRefreshing(false);
  };

  const handleStatusChange = (next: TripStage) => {
    if (!trip) return;
    updateStatus.mutate({ id: trip.id, stage: next });
  };

  // Plate falls back to whichever truck is currently linked to the driver.
  // If there's no truck at all — leave it null and the header hides the block
  // entirely (no lone dash next to a phantom truck icon).
  const truckPlate = trip?.truck?.plate ?? user?.currentTruck?.plate ?? null;
  const status: TripStage = trip ? tripStage(trip) : "ASSIGNED";
  // A queued trip (opened from My Trips while another load is still in
  // progress): the driver can read its chat, but writes only once it's current.
  const currentTrip = activeQuery.data;
  const chatLocked =
    !!trip &&
    trip.status !== "DELIVERED" &&
    !!currentTrip &&
    currentTrip.id !== trip.id;

  return (
    // Lifts the input above the keyboard, frame by frame, on both platforms
    // (edge-to-edge / new architecture safe) — and drops back when the
    // keyboard closed while the app was in the background.
    <KeyboardPaddingView style={{ flex: 1, backgroundColor: c.background }}>
      <ChatBackground variant="trip" />
      <Stack.Screen options={{ headerShown: false }} />
      <TripHeader
        truck={truckPlate ?? ""}
        status={status}
        onChangeStatus={handleStatusChange}
        canEditStatus={!!trip && !trip.deletedAt}
      />

      {isLoading || (!trip && !explicitTripId && driverTruck.isLoading) ? (
        <View style={styles.center}>
          <ActivityIndicator color={c.primary} />
        </View>
      ) : !trip && dmPeerId ? (
        <NoTripDm
          peerId={dmPeerId}
          peerRole="manager"
          lastTrip={lastFinishedTrip(myTrips)}
          active={screenFocused}
        />
      ) : !trip ? (
        <InsetScrollView
          contentContainerStyle={{ flexGrow: 1 }}
          refreshControl={
            <RefreshControl
              refreshing={manualRefreshing}
              onRefresh={handleManualRefresh}
            />
          }
        >
          <ScreenPlaceholder
            icon="document-text-outline"
            title={t("trip.noActiveTrip.title")}
            subtitle={t("trip.noActiveTrip.subtitle")}
          />
        </InsetScrollView>
      ) : (
        <TripWithChat
          trip={trip}
          onRefresh={handleManualRefresh}
          refreshing={manualRefreshing}
          isActiveView={!explicitTripId}
          chatLocked={chatLocked}
          focusMessageId={
            typeof params.messageId === "string" ? params.messageId : undefined
          }
        />
      )}
    </KeyboardPaddingView>
  );
}

// ─── Trip + Chat combined layout ─────────────────────────────────────────────

function TripWithChat({
  trip,
  onRefresh,
  refreshing,
  isActiveView,
  chatLocked = false,
  focusMessageId,
}: {
  trip: Trip;
  onRefresh: () => void;
  refreshing: boolean;
  isActiveView: boolean;
  chatLocked?: boolean;
  /** From a push tap: scroll to this message and flash it. */
  focusMessageId?: string;
}) {
  const { t } = useTranslation();
  const c = Colors[useColorScheme() ?? "light"];
  const user = useUser();
  // On the active-trip view, surface any pre-assigned upcoming trip as a
  // clearly-separate strip so the driver doesn't confuse it with this one.
  const { data: myTrips = [] } = useMyTrips();
  const nextTrip = isActiveView
    ? myTrips.find((tp) => tp.id !== trip.id && tp.status !== "DELIVERED" && !tp.deletedAt)
    : undefined;
  // Safe-area pad when the keyboard is closed, small gap when it's open.
  const isFocused = useIsFocused();
  // Trip chat open on screen → its message banners leave the tray.
  useClearChatNotifications({ tripId: trip.id }, isFocused);

  // The "next trip" strip is a transient heads-up, not a permanent fixture:
  // it fades in when a newly-assigned upcoming order first appears (or when
  // the driver opens the active trip with one already queued) and fades out
  // after a few seconds. The order stays reachable from the Trips list.
  const [showNextStrip, setShowNextStrip] = useState(false);
  const [nextStripOpacity] = useState(() => new Animated.Value(0));
  const shownNextIdRef = useRef<string | null>(null);
  const nextTripId = nextTrip?.id ?? null;
  useEffect(() => {
    if (!nextTripId || !isFocused) return;
    if (shownNextIdRef.current === nextTripId) return; // already flashed this one
    shownNextIdRef.current = nextTripId;
    setShowNextStrip(true);
    nextStripOpacity.setValue(0);
    Animated.timing(nextStripOpacity, {
      toValue: 1,
      duration: 220,
      useNativeDriver: true,
    }).start();
    const hide = setTimeout(() => {
      Animated.timing(nextStripOpacity, {
        toValue: 0,
        duration: 300,
        useNativeDriver: true,
      }).start(({ finished }) => finished && setShowNextStrip(false));
    }, 4000);
    return () => clearTimeout(hide);
  }, [nextTripId, isFocused, nextStripOpacity]);

  const [text, setText] = useState("");
  const [replyingTo, setReplyingTo] = useState<TripReplyTarget | null>(null);
  const [editing, setEditing] = useState<{ id: string; original: string } | null>(null);
  // Re-read the keyboard when the composer's mode changes: Reply / Edit come
  // from a sheet that can hide the keyboard without telling this window.
  const composerPad = useComposerBottomPadding(replyingTo?.id ?? editing?.id ?? null);
  const [msgSheetFor, setMsgSheetFor] = useState<ChatMessage | null>(null);
  const [msgSheetAt, setMsgSheetAt] = useState(0);
  const [docSheetFor, setDocSheetFor] = useState<DriverDocument | null>(null);
  const [newMsgCount, setNewMsgCount] = useState(0);
  // Round jump-to-latest button, shown when scrolled up with no new-message
  // pill already offering the same jump.
  const [showScrollDown, setShowScrollDown] = useState(false);
  const listRef = useRef<FlatList>(null);
  // True while the list is within ~80px of the newest message: new messages
  // then just appear; scrolled further up, they bump the "↓ N new" pill.
  const nearBottomRef = useRef(true);

  // nearBottomRef must be declared BEFORE useTripChat so the hook receives
  // the real ref object (not undefined due to Babel var-hoisting).
  const {
    messages,
    isLoading: chatLoading,
    connected,
    loadOlder,
    loadingOlder,
    hasMore,
    sendMessage,
    editMessage,
    deleteMessage,
    removeDocument,
    markReadNow,
    typers,
    notifyTyping,
    notifyStopTyping,
  } = useTripChat(trip.id, {
    isFocused,
    nearBottomRef,
  });
  // `useTripChat` itself owns the `reaction_changed` listener since trip
  // messages live in its local state (not React Query). No extra hook needed.
  const { data: tripDocs = [] } = useTripDocuments(trip.id);
  // Every photo of this trip, oldest first (timeline order) — the gallery
  // flips through all of them, starting at the one tapped.
  const galleryPhotos = useMemo(
    () =>
      tripDocs
        .filter((d) => d.fileType === "PHOTO" && !d.deletedAt && d.signedUrl)
        // id breaks ties so an album flips in the same order as its grid.
        .sort(
          (a, b) =>
            new Date(a.createdAt).getTime() - new Date(b.createdAt).getTime() ||
            a.id.localeCompare(b.id),
        )
        .map((d) => ({ id: d.id, uri: d.signedUrl, thumbUri: d.thumbUrl, fileName: d.fileName })),
    [tripDocs],
  );
  const upload = useUploadDocuments();
  // Stored files + the ones still on their way from this phone.
  const uploadConversation = `trip:${trip.id}`;
  const shownDocs = useMergedUploads(tripDocs, uploadConversation, user?.id);
  const queryClient = useQueryClient();

  // Privacy: only the trip's current driver can write messages. Old drivers
  // get read-only access to their own historical chat.
  // While auth is still hydrating user can be null — keep the input visible
  // (server-side guard rejects the send anyway). Only hide once we *know*
  // the user is not the current driver.
  const isActiveDriver = !user || trip.driver?.id === user.id;
  const isCompanyActive = user?.company?.isActive !== false;

  // Unified timeline: messages + documents sorted by createdAt.
  // Files sent in one message (same batchId) are one "album" item: `data`
  // is its first file (position, reactions, ✓✓), `docs` all of them.
  type TimelineItem =
    | { kind: "msg"; data: ChatMessage }
    | { kind: "doc"; data: DriverDocument }
    | { kind: "album"; data: DriverDocument; docs: DriverDocument[] };

  const timeline: TimelineItem[] = useMemo(() => {
    const items: TimelineItem[] = [
      ...messages.map((m) => ({ kind: "msg" as const, data: m })),
      ...groupAlbums(shownDocs).map((g): TimelineItem =>
        g.length > 1
          ? { kind: "album", data: g[0], docs: g }
          : { kind: "doc", data: g[0] },
      ),
    ];
    items.sort(
      (a, b) =>
        new Date(a.data.createdAt).getTime() -
        new Date(b.data.createdAt).getTime(),
    );
    return items;
  }, [messages, shownDocs]);

  // A quoted file that belongs to an album reads "Album · N files".
  const albumSize = useMemo(() => albumSizes(tripDocs), [tripDocs]);
  const docLabel = useCallback(
    (d: { fileName: string; batchId?: string | null; fileType?: string }) => {
      if (d.fileType === "AUDIO") return `🎤 ${t("voice.message")}`;
      const count = d.batchId ? albumSize.get(d.batchId) : undefined;
      return count ? t("common.album", { count }) : d.fileName;
    },
    [albumSize, t],
  );

  // The list is inverted (newest at the bottom, like the DM and group chats):
  // it opens on the latest message by itself — no scroll-to-end chasing the
  // layout, images or keyboard — and older pages load at its top.
  const newestFirst = useMemo(() => [...timeline].reverse(), [timeline]);

  // Latest list in a ref so scrollToMessage can stay referentially stable
  // (empty deps) — otherwise it changes every render and busts memo on every
  // MessageBubble that receives it as onReplyJump.
  const newestFirstRef = useRef(newestFirst);
  const loadOlderRef = useRef(loadOlder);
  useEffect(() => {
    newestFirstRef.current = newestFirst;
    loadOlderRef.current = loadOlder;
  });
  const scrollRetries = useRef(0);
  const onScrollToIndexFailed = useCallback(
    (info: { index: number; averageItemLength: number }) =>
      retryScrollToIndex(listRef.current, info, scrollRetries),
    [],
  );

  // Jump to a replied-to message/document + briefly highlight it.
  const [highlightId, setHighlightId] = useState<string | null>(null);
  const [cardUserId, setCardUserId] = useState<string | null>(null);
  const scrollToMessage = useCallback((targetId?: string | null) => {
    if (!targetId) return;
    // Older than the loaded pages → load back until it's there.
    void revealInList({
      items: () => newestFirstRef.current,
      matches: (it) =>
        it.data.id === targetId ||
        (it.kind === "album" && it.docs.some((d) => d.id === targetId)),
      scrollTo: (index) => {
        listRef.current?.scrollToIndex({ index, animated: true, viewPosition: 0.5 });
        setHighlightId(targetId);
        setTimeout(() => setHighlightId((h) => (h === targetId ? null : h)), 1500);
      },
      loadOlder: () => loadOlderRef.current(),
    }).then((found) => {
      if (!found) Alert.alert("", t("chat.quotedNotFound"));
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Opened from a push → straight to that message.
  useFocusMessage(
    focusMessageId,
    newestFirst,
    (it, id) =>
      it.data.id === id ||
      (it.kind === "album" && it.docs.some((d) => d.id === id)),
    scrollToMessage,
  );

  // A new message at the bottom while the reader is scrolled up: bump the
  // "↓ N new" pill instead of yanking them down. Keyed on the newest item, so
  // older pages loading at the top don't count.
  const lastNewestIdRef = useRef<string | null>(null);
  const newestId = timeline[timeline.length - 1]?.data.id ?? null;
  useEffect(() => {
    const prev = lastNewestIdRef.current;
    lastNewestIdRef.current = newestId;
    if (prev !== null && newestId !== prev && !nearBottomRef.current) {
      setNewMsgCount((n) => n + 1);
    }
  }, [newestId]);

  const handleSend = () => {
    const trimmed = text.trim();
    if (!trimmed) return;

    if (editing) {
      if (trimmed !== editing.original.trim()) editMessage(editing.id, trimmed);
      setEditing(null);
      setText("");
      return;
    }

    const replyMsgId = replyingTo?.targetType === "msg" ? replyingTo.id : null;
    const replyDocId = replyingTo?.targetType === "doc" ? replyingTo.id : null;
    setText("");
    setReplyingTo(null);
    sendMessage(trimmed, {
      replyToId: replyMsgId,
      replyToDocumentId: replyDocId,
    });
    // Sending always pulls the user back down — they clearly want to see it.
    nearBottomRef.current = true;
    listRef.current?.scrollToOffset({ offset: 0, animated: true });
  };

  const [emojiOpen, setEmojiOpen] = useState(false);
  const [docsOpen, setDocsOpen] = useState(false);
  // Index into `galleryPhotos` of the photo open in the gallery, or null.
  const [galleryIndex, setGalleryIndex] = useState<number | null>(null);

  // ── Upload flow ─────────────────────────────────────────────────────────
  // Files show in the chat at once and upload in the background
  // (lib/upload-outbox); `prepare` (photo compression) runs inside the job.
  const sendDocs = (input: {
    files: UploadFileLocal[];
    prepare?: () => Promise<UploadFileLocal[]>;
    durationMs?: number | null;
    waveform?: string | null;
  }) => {
    if (!user) return;
    const tripId = trip.id;
    sendFiles<DriverDocument>({
      conversation: uploadConversation,
      files: input.files,
      prepare: input.prepare,
      meId: user.id,
      serverDocs: tripDocs,
      durationMs: input.durationMs,
      waveform: input.waveform,
      extra: {
        tripId,
        fileUrl: "",
        uploader: { id: user.id, firstName: user.firstName, lastName: user.lastName ?? null, role: user.role },
      },
      upload: (files, onProgress) =>
        upload.mutateAsync({
          tripId,
          files,
          durationMs: input.durationMs,
          waveform: input.waveform,
          onProgress,
        }),
      onSent: (real) =>
        queryClient.setQueryData<DriverDocument[]>(documentKeys.trip(tripId), (old) =>
          addToDocList(old, real),
        ),
      onError: (e) => Alert.alert(t("documents.uploadFailed"), uploadErrorText(e, t)),
    });
    nearBottomRef.current = true;
    listRef.current?.scrollToOffset({ offset: 0, animated: true });
  };

  const pickAndUpload = async (source: "camera" | "gallery" | "document") => {
    try {
      if (source === "camera") {
        const perm = await ImagePicker.requestCameraPermissionsAsync();
        if (!perm.granted) return;
        const r = await ImagePicker.launchCameraAsync({ quality: PICKER_QUALITY });
        if (r.canceled) return;
        sendDocs({ files: pickedPhotos(r.assets), prepare: () => compressPhotos(r.assets) });
      } else if (source === "gallery") {
        const perm = await ImagePicker.requestMediaLibraryPermissionsAsync();
        if (!perm.granted) return;
        const r = await ImagePicker.launchImageLibraryAsync({
          mediaTypes: ["images"],
          allowsMultipleSelection: true,
          quality: PICKER_QUALITY,
        });
        if (r.canceled) return;
        sendDocs({ files: pickedPhotos(r.assets), prepare: () => compressPhotos(r.assets) });
      } else {
        const r = await DocumentPicker.getDocumentAsync({
          multiple: true,
          copyToCacheDirectory: true,
          type: "*/*",
        });
        if (r.canceled) return;
        sendDocs({
          files: r.assets.map((a) => ({
            uri: a.uri,
            name: readableFileName(a.name),
            mimeType: a.mimeType ?? "application/octet-stream",
          })),
        });
      }
    } catch (e) {
      Alert.alert(t("documents.uploadFailed"), uploadErrorText(e, t));
    }
  };

  // Voice message: recorded in the composer, sent at once as its own bubble.
  const sendVoice = (file: VoiceFile, durationMs: number, waveform: string | null) => {
    sendDocs({
      files: [{ uri: file.uri, name: file.name, mimeType: file.mimeType }],
      durationMs,
      waveform,
    });
  };
  const voice = useVoiceRecorder(
    (file, durationMs, waveform) => sendVoice(file, durationMs, waveform),
  );

  const showUploadSheet = () => {
    Alert.alert(t("trip.attachSheet.title"), t("documents.uploadSheet.subtitle"), [
      { text: t("documents.uploadSheet.camera"), onPress: () => pickAndUpload("camera") },
      { text: t("documents.uploadSheet.gallery"), onPress: () => pickAndUpload("gallery") },
      { text: t("documents.uploadSheet.file"), onPress: () => pickAndUpload("document") },
      { text: t("common.cancel"), style: "cancel" },
    ], { cancelable: true }); // Android: a tap outside closes it
  };

  const handleOpenDoc = useCallback(
    async (doc: DriverDocument) => {
      // Photos open in the gallery (swipe / zoom); other files in the browser.
      const i = galleryPhotos.findIndex((p) => p.id === doc.id);
      if (i >= 0) {
        if (docsOpen) {
          // From the documents folder: iOS won't show a Modal while another
          // one is still closing — close it, then open.
          setDocsOpen(false);
          setTimeout(() => setGalleryIndex(i), 400);
        } else {
          setGalleryIndex(i);
        }
        return;
      }
      try {
        await openRemoteFile(doc);
      } catch (e) {
        Alert.alert(t("documents.cannotOpen"), (e as Error).message);
      }
    },
    [t, galleryPhotos, docsOpen, setDocsOpen, setGalleryIndex],
  );

  // Stable long-press handlers so memoized bubbles don't re-render every time
  // the parent re-renders (typing indicator, keyboard, new message, …).
  // The press time decides whether "Edit" is still offered (the clock is read
  // here, in the handler, not during render).
  const handleMsgLongPress = useCallback(
    (m: ChatMessage) => {
      setMsgSheetAt(Date.now());
      setMsgSheetFor(m);
    },
    [setMsgSheetAt, setMsgSheetFor],
  );
  const handleDocLongPress = useCallback(
    (d: DriverDocument) => setDocSheetFor(d),
    [setDocSheetFor],
  );

  // Row renderer — memoized so FlatList only re-runs it when one of these
  // deps actually changes. Combined with memo() on the bubbles below, an
  // unrelated parent re-render no longer touches any row.
  const renderTimelineItem = useCallback(
    ({ item }: { item: TimelineItem }) => {
      if (item.kind === "msg") {
        // System events (driver/manager changed) — Telegram-style centered
        // grey label, no avatar/bubble.
        if (item.data.isSystem) {
          return <SystemNotice text={item.data.content} />;
        }
        const isMe = item.data.senderId === user?.id;
        return (
          <MessageBubble
            message={item.data}
            isMe={isMe}
            currentUserId={user?.id}
            highlighted={item.data.id === highlightId}
            onLongPress={handleMsgLongPress}
            onReplyJump={scrollToMessage}
            onOpenUser={setCardUserId}
            docLabel={docLabel}
          />
        );
      }
      const isMe = item.data.uploadedBy === user?.id;
      if (item.kind === "album") {
        return (
          <AlbumBubble
            docs={item.docs}
            isMe={isMe}
            currentUserId={user?.id}
            highlighted={item.docs.some((d) => d.id === highlightId)}
            onOpen={handleOpenDoc}
            onLongPress={handleDocLongPress}
          />
        );
      }
      return (
        <DocBubble
          doc={item.data}
          isMe={isMe}
          currentUserId={user?.id}
          highlighted={item.data.id === highlightId}
          onOpen={handleOpenDoc}
          onLongPress={handleDocLongPress}
        />
      );
    },
    [
      user?.id,
      highlightId,
      handleMsgLongPress,
      handleDocLongPress,
      handleOpenDoc,
      scrollToMessage,
      docLabel,
      setCardUserId,
    ],
  );

  return (
    <View style={{ flex: 1 }}>
      {/* Trip info — collapses to make room for chat */}
      <TripInfoCard
        trip={trip}
        onRefresh={onRefresh}
        refreshing={refreshing}
        docsCount={
          tripDocs.filter(
            (d) => !d.deletedAt && d.signedUrl,
          ).length
        }
        onOpenDocs={() => setDocsOpen(true)}
      />

      {/* Pre-assigned upcoming trip — transient heads-up that auto-fades a
          few seconds after it appears (order stays in the Trips list). */}
      {showNextStrip && nextTrip && (
        <Animated.View style={{ opacity: nextStripOpacity }}>
          <Pressable
            onPress={() =>
              router.push({
                pathname: "/(driver)/trip",
                params: { tripId: nextTrip.id },
              })
            }
            style={({ pressed }) => [
              styles.nextStrip,
              { backgroundColor: c.card, borderLeftColor: c.mutedForeground, opacity: pressed ? 0.7 : 1 },
            ]}
          >
            <Ionicons name="arrow-forward" size={16} color={c.mutedForeground} />
            <View style={{ flex: 1 }}>
              <Text style={[styles.nextStripTitle, { color: c.foreground }]} numberOfLines={1}>
                {t("trip.nextTripLabel", { title: nextTrip.title })}
              </Text>
              <Text style={[styles.nextStripHint, { color: c.mutedForeground }]} numberOfLines={1}>
                {t("trip.nextTripHint")}
              </Text>
            </View>
            <Ionicons name="chevron-forward" size={16} color={c.mutedForeground} />
          </Pressable>
        </Animated.View>
      )}

      {/* Chat area */}
      <View style={[styles.chatWrap, { borderTopColor: c.border }]}>
        {/* Section label */}
        <View style={styles.chatLabel}>
          <Ionicons
            name="chatbubble-ellipses-outline"
            size={13}
            color={c.mutedForeground}
          />
          <Text style={[styles.chatLabelText, { color: c.mutedForeground }]}>
            {t("trip.chatLabel")}
          </Text>
          {/* Connection indicator */}
          <View
            style={[
              styles.dot,
              { backgroundColor: connected ? "#10B981" : "#f87171" },
            ]}
          />
          <Text
            style={[
              styles.chatLabelText,
              { color: connected ? "#10B981" : "#f87171" },
            ]}
          >
            {connected ? t("trip.online") : t("trip.connecting")}
          </Text>
        </View>

        {/* Timeline (messages + docs) */}
        {chatLoading ? (
          <View style={styles.center}>
            <ActivityIndicator size="small" color={c.primary} />
          </View>
        ) : timeline.length === 0 ? (
          // Pressable (not View) so tapping the empty chat area dismisses the
          // keyboard — a plain View wouldn't, unlike the list below.
          <Pressable style={styles.emptyChat} onPress={() => Keyboard.dismiss()}>
            <Text style={[styles.emptyChatText, { color: c.mutedForeground }]}>
              {t("chat.emptyChat")}
            </Text>
          </Pressable>
        ) : (
          <FlatList
            ref={listRef}
            data={newestFirst}
            inverted
            style={styles.messageListFlex}
            // stableKey: a sent file keeps its key when swapped for the stored one.
            keyExtractor={(item) =>
              item.kind === "msg" ? `m-${item.data.id}` : `d-${stableKey(item.data.id)}`
            }
            initialNumToRender={12}
            maxToRenderPerBatch={10}
            windowSize={11}
            removeClippedSubviews
            contentContainerStyle={styles.messageList}
            onScroll={(e) => {
              // Inverted: offset 0 is the newest message.
              const distanceFromBottom = e.nativeEvent.contentOffset.y;
              const wasNearBottom = nearBottomRef.current;
              nearBottomRef.current = distanceFromBottom < 80;
              setShowScrollDown(distanceFromBottom > 240);
              if (!wasNearBottom && nearBottomRef.current) {
                // User scrolled back to bottom — dismiss pill and ack messages
                setNewMsgCount(0);
                markReadNow();
              }
            }}
            // Inverted → the list's "end" is its visual top: pull the
            // previous page of history; the footer shows its spinner there.
            onEndReachedThreshold={0.3}
            onEndReached={() => {
              if (hasMore && !loadingOlder) void loadOlder();
            }}
            ListFooterComponent={
              loadingOlder ? (
                <View style={{ paddingVertical: Spacing.md }}>
                  <ActivityIndicator size="small" color={c.mutedForeground} />
                </View>
              ) : undefined
            }
            scrollEventThrottle={64}
            // iOS: prevent the list's gesture/inset behavior from swallowing
            // taps to the inputWrap below it. `handled` lets bubble taps still
            // dismiss the keyboard via parent handlers if needed.
            keyboardShouldPersistTaps="handled"
            // Tap on a message gap dismisses (via persistTaps=handled); a scroll
            // drag dismisses too.
            keyboardDismissMode="on-drag"
            automaticallyAdjustContentInsets={false}
            contentInsetAdjustmentBehavior="never"
            onScrollToIndexFailed={onScrollToIndexFailed}
            extraData={highlightId}
            renderItem={renderTimelineItem}
          />
        )}
        {/* "↓ N new" pill — absolute overlay at the bottom of chatWrap (just
            above where inputWrap begins as a sibling).  Constrained width so
            its absolute frame can't stretch the full parent and intercept
            taps meant for the input. */}
        {newMsgCount > 0 && (
          <Pressable
            style={[styles.scrollDownBtn, { backgroundColor: c.primary }]}
            onPress={() => {
              nearBottomRef.current = true;
              setNewMsgCount(0);
              markReadNow();
              listRef.current?.scrollToOffset({ offset: 0, animated: true });
            }}
          >
            <Ionicons name="chevron-down" size={16} color="#fff" />
            <Text style={styles.scrollDownText}>{t("trip.newCount", { count: newMsgCount })}</Text>
          </Pressable>
        )}
        {showScrollDown && newMsgCount === 0 && (
          <Pressable
            style={[
              styles.jumpDownFab,
              { backgroundColor: c.card, borderColor: c.border },
            ]}
            onPress={() => {
              setShowScrollDown(false);
              nearBottomRef.current = true;
              listRef.current?.scrollToOffset({ offset: 0, animated: true });
            }}
            hitSlop={8}
          >
            <Ionicons name="chevron-down" size={22} color={c.foreground} />
          </Pressable>
        )}
      </View>

      {/* Typing indicator — animated dots, matches direct-chat style on web.
          Only renders when the counterparty is actively typing; auto-clears
          after 4s if the stopTyping signal is lost. */}
      {typers.size > 0 && (
        <View style={[styles.typingRow, { backgroundColor: c.background }]}>
          <Text
            style={[styles.typingText, { color: c.mutedForeground }]}
            numberOfLines={1}
          >
            {Array.from(typers.values()).join(", ")}{" "}
            {typers.size === 1 ? t("chat.typingOne") : t("chat.typingMany")}
          </Text>
          <TypingDots color={c.mutedForeground} />
        </View>
      )}

      {/* Input bar — moved OUT of chatWrap so the FlatList's iOS scroll-content
          rect can never extend over the TextInput's hit area. paddingBottom
          always clears the safe area / Android nav bar so the input stays
          pinned to the very bottom on every device (the KAV lifts it above
          the keyboard when open). */}
      {trip?.deletedAt ? (
        <View
          style={[
            styles.inputWrap,
            {
              backgroundColor: c.card,
              borderTopColor: c.border,
              paddingBottom: composerPad,
              justifyContent: "center",
            },
          ]}
        >
          <Text style={[styles.inactiveNotice, { color: c.mutedForeground }]}>
            {trip.deletedBy
              ? t("trip.deletedBannerBy", { date: formatDate(trip.deletedAt), name: fullName(trip.deletedBy) })
              : t("trip.deletedBanner", { date: formatDate(trip.deletedAt) })}
          </Text>
        </View>
      ) : chatLocked ? (
        <View
          style={[
            styles.inputWrap,
            {
              backgroundColor: c.card,
              borderTopColor: c.border,
              paddingBottom: composerPad,
              justifyContent: "center",
            },
          ]}
        >
          <Text style={[styles.inactiveNotice, { color: c.mutedForeground }]}>
            {t("trip.queuedChatNotice")}
          </Text>
        </View>
      ) : !isCompanyActive ? (
        <View
          style={[
            styles.inputWrap,
            {
              backgroundColor: c.card,
              borderTopColor: c.border,
              paddingBottom: composerPad,
              justifyContent: "center",
            },
          ]}
        >
          <Text style={[styles.inactiveNotice, { color: c.mutedForeground }]}>
            {t("trip.companyDeactivatedNotice")}
          </Text>
        </View>
      ) : !isActiveDriver ? (
        <View
          style={[
            styles.inputWrap,
            {
              backgroundColor: c.card,
              borderTopColor: c.border,
              paddingBottom: composerPad,
              justifyContent: "center",
            },
          ]}
        >
          <Text style={[styles.inactiveNotice, { color: c.mutedForeground }]}>
            {t("trip.readOnlyNotice")}
          </Text>
        </View>
      ) : (
        <>
          {(replyingTo || editing) && (
            <View
              style={[
                styles.replyBanner,
                { backgroundColor: c.card, borderTopColor: c.border },
              ]}
            >
              <View style={[styles.replyBannerBar, { backgroundColor: c.primary }]} />
              <View style={{ flex: 1 }}>
                <Text
                  style={[styles.replyBannerTitle, { color: c.primary }]}
                  numberOfLines={1}
                >
                  {editing
                    ? t("chat.editingMessage")
                    : t("chat.replyTo", {
                        name: replyingTo?.senderName ?? t("chat.unknownSender"),
                      })}
                </Text>
                <Text
                  style={[styles.replyBannerText, { color: c.mutedForeground }]}
                  numberOfLines={1}
                >
                  {editing
                    ? editing.original
                    : replyingTo?.isDeleted
                    ? t("chat.deleted")
                    : replyingTo?.content}
                </Text>
              </View>
              <Pressable
                onPress={() => {
                  setReplyingTo(null);
                  if (editing) setText("");
                  setEditing(null);
                }}
                hitSlop={8}
                style={{ padding: 4 }}
              >
                <Ionicons name="close" size={18} color={c.mutedForeground} />
              </Pressable>
            </View>
          )}
          <View
            style={[
              styles.inputWrap,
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
          <Pressable
            onPress={showUploadSheet}
            hitSlop={6}
            style={({ pressed }) => [
              styles.iconBtn,
              { opacity: pressed ? 0.5 : 1 },
            ]}
          >
            <Ionicons name="attach" size={22} color={c.mutedForeground} />
          </Pressable>
          <Pressable
            onPress={() => void pickAndUpload("camera")}
            hitSlop={6}
            style={({ pressed }) => [
              styles.iconBtn,
              { opacity: pressed ? 0.5 : 1 },
            ]}
          >
            <Ionicons name="camera-outline" size={22} color={c.mutedForeground} />
          </Pressable>
          <Pressable
            onPress={() => {
              Keyboard.dismiss();
              setEmojiOpen(true);
            }}
            hitSlop={6}
            style={({ pressed }) => [
              styles.iconBtn,
              { opacity: pressed ? 0.6 : 1 },
            ]}
          >
            <Ionicons
              name="happy-outline"
              size={22}
              color={c.mutedForeground}
            />
          </Pressable>
          </>
        )}
          {/* Always mounted: unmounting it while the mic is held closed the keyboard,
              the composer jumped and the mic slid out from under the finger. */}
          <TextInput
            value={text}
            onChangeText={(v) => {
              setText(v);
              if (v.length > 0) notifyTyping();
              else notifyStopTyping();
            }}
            onBlur={notifyStopTyping}
            placeholder={t("chat.messagePlaceholder")}
            placeholderTextColor={c.mutedForeground}
            style={[
              styles.input,
              !text && styles.inputEmpty,
              { color: c.foreground, backgroundColor: c.muted },
            (voice.recording || voice.draft) && styles.inputHidden,
          ]}
            multiline
            maxLength={1000}
            returnKeyType="default"
            blurOnSubmit={false}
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
            disabled={!text.trim() || !connected}
            style={({ pressed }) => [
              styles.sendBtn,
              {
                backgroundColor: text.trim() && connected ? c.primary : c.muted,
                opacity: pressed ? 0.8 : 1,
              },
            ]}
          >
            <Ionicons name="send" size={16} color="#fff" />
          </Pressable>
        )}
          </View>
        </>
      )}

      <EmojiPickerSheet
        open={emojiOpen}
        onClose={() => setEmojiOpen(false)}
        onEmojiSelected={(e) => setText((prev) => prev + e.emoji)}
      />

      {/* Tap a sender's name → mini profile card */}
      <UserCardSheet userId={cardUserId} onClose={() => setCardUserId(null)} />

      {/* Long-press menu for a message — reply / copy / edit / delete */}
      <MessageActionsSheet
        visible={!!msgSheetFor}
        onClose={() => setMsgSheetFor(null)}
        actions={
          !msgSheetFor
            ? {}
            : {
                onReply: msgSheetFor.deletedAt
                  ? undefined
                  : () => {
                      const m = msgSheetFor;
                      setReplyingTo({
                        id: m.id,
                        targetType: "msg",
                        senderName: fullName(m.sender) || null,
                        content: m.content,
                        isDeleted: !!m.deletedAt,
                      });
                      setEditing(null);
                    },
                onCopy: () => Clipboard.setStringAsync(msgSheetFor.content),
                onEdit:
                  msgSheetFor.senderId === user?.id &&
                  !msgSheetFor.deletedAt &&
                  msgSheetAt - new Date(msgSheetFor.createdAt).getTime() <
                    EDIT_WINDOW_MS
                    ? () => {
                        const m = msgSheetFor;
                        setEditing({ id: m.id, original: m.content });
                        setText(m.content);
                        setReplyingTo(null);
                      }
                    : undefined,
                onDelete:
                  msgSheetFor.senderId === user?.id && !msgSheetFor.deletedAt
                    ? () => deleteMessage(msgSheetFor.id)
                    : undefined,
              }
        }
      />

      {/* Long-press menu for a document — reply + delete only */}
      <MessageActionsSheet
        visible={!!docSheetFor}
        onClose={() => setDocSheetFor(null)}
        actions={
          !docSheetFor
            ? {}
            : {
                onReply: () => {
                  const d = docSheetFor;
                  setReplyingTo({
                    id: d.id,
                    targetType: "doc",
                    senderName: d.uploader ? fullName(d.uploader) : null,
                    content: docLabel(d),
                    isDeleted: false,
                  });
                  setEditing(null);
                },
                onDelete:
                  docSheetFor.uploadedBy === user?.id
                    ? () => removeDocument(docSheetFor.id)
                    : undefined,
              }
        }
      />

      <TripDocsModal
        open={docsOpen}
        onClose={() => setDocsOpen(false)}
        docs={tripDocs}
        onUpload={showUploadSheet}
        uploading={upload.isPending}
        onOpenDoc={handleOpenDoc}
      />

      {/* Full-screen photo gallery: swipe, pinch / double-tap zoom */}
      <PhotoGallery
        photos={galleryPhotos}
        startIndex={galleryIndex}
        onClose={() => setGalleryIndex(null)}
      />
    </View>
  );
}

// ─── System notice (driver/manager changed) ───────────────────────────────

const SystemNotice = memo(function SystemNotice({ text }: { text: string }) {
  const { t } = useTranslation();
  const c = Colors[useColorScheme() ?? "light"];
  return (
    <View style={styles.systemRow}>
      <Text
        style={[
          styles.systemText,
          { color: c.mutedForeground, backgroundColor: c.muted },
        ]}
      >
        {systemMessageText(text, t)}
      </Text>
    </View>
  );
});

// ─── Message bubble ───────────────────────────────────────────────────────────

// Broadcasts are sent as "subject\n\nbody" (manager's "Розсилка" dialog). Show
// the subject line in bold so it reads as a heading in the driver's chat.
function splitBroadcastSubject(content: string): {
  subject: string | null;
  body: string;
} {
  const sep = content.indexOf("\n\n");
  if (sep <= 0) return { subject: null, body: content };
  return { subject: content.slice(0, sep), body: content.slice(sep + 2) };
}

const MessageBubble = memo(function MessageBubble({
  message,
  isMe,
  currentUserId,
  highlighted,
  onLongPress,
  onReplyJump,
  onOpenUser,
  docLabel,
}: {
  message: ChatMessage;
  isMe: boolean;
  currentUserId?: string;
  highlighted?: boolean;
  onLongPress?: (m: ChatMessage) => void;
  onReplyJump: (targetId: string) => void;
  onOpenUser?: (userId: string) => void;
  docLabel: (
    d: { fileName: string; batchId?: string | null; fileType?: string },
  ) => string;
}) {
  const { t } = useTranslation();
  const c = Colors[useColorScheme() ?? "light"];
  const isManager = message.sender.role !== "DRIVER";
  const roleIcon = roleBadgeIcon(message.sender.role);
  const isDeleted = !!message.deletedAt;
  const time = formatTime(message.createdAt, { hour: "2-digit", minute: "2-digit" });

  // Cluster sidekick — Trigger (mine / idle) + others' emojis inline.
  const sidekick =
    isDeleted || message.isSystem ? null : (
      <MessageReactionsCluster
        type="TRIP"
        targetId={message.id}
        reactions={message.reactions ?? []}
        currentUserId={currentUserId}
      />
    );

  return (
    <View
      style={[
        styles.bubbleRow,
        isMe ? styles.bubbleRowMe : styles.bubbleRowOther,
      ]}
    >
      {!isMe && (
        <View
          style={[
            styles.avatar,
            { backgroundColor: isManager ? c.primary : c.muted },
          ]}
        >
          <Ionicons
            name={roleIcon}
            size={12}
            color={isManager ? "#fff" : c.mutedForeground}
          />
        </View>
      )}
      <View style={styles.bubbleCol}>
        {!isMe && (
          <Pressable
            onPress={() => message.sender?.id && onOpenUser?.(message.sender.id)}
            hitSlop={4}
          >
            <Text style={[styles.bubbleSender, { color: c.mutedForeground }]}>
              {fullName(message.sender) ||
                (isManager ? t("nav.manager") : t("nav.driverFallback"))}
            </Text>
          </Pressable>
        )}
        <View style={styles.bubbleInlineRow}>
          {isMe && sidekick}
          <Pressable
            onLongPress={onLongPress ? () => onLongPress(message) : undefined}
            delayLongPress={350}
            style={[
              styles.bubble,
              isMe
                ? {
                    backgroundColor: c.primary,
                    borderBottomRightRadius: 4,
                    borderBottomLeftRadius: Radius.lg,
                  }
                : {
                    backgroundColor: c.card,
                    borderWidth: StyleSheet.hairlineWidth,
                    borderColor: c.border,
                    borderBottomLeftRadius: 4,
                  },
              highlighted && { borderWidth: 2, borderColor: c.primary },
            ]}
          >
            {isDeleted ? (
              // Soft-deleted → show a "message deleted" placeholder, like a
              // normal chat, instead of hiding the row (which left a gap).
              <Text
                style={[
                  styles.bubbleText,
                  {
                    color: isMe ? "rgba(255,255,255,0.75)" : c.mutedForeground,
                    fontStyle: "italic",
                  },
                ]}
              >
                {t("common.messageDeleted")}
              </Text>
            ) : (
              <>
                {message.replyTo && (
                  <MessageQuote
                    senderName={fullName(message.replyTo.sender)}
                    content={message.replyTo.content}
                    isDeleted={!!message.replyTo.deletedAt}
                    onPress={() => onReplyJump(message.replyTo!.id)}
                    variant={isMe ? "onPrimary" : "default"}
                  />
                )}
                {message.replyToDocument && (
                  <MessageQuote
                    kind="doc"
                    senderName={fullName(message.replyToDocument.uploader)}
                    fileName={docLabel(message.replyToDocument)}
                    content=""
                    isDeleted={!!message.replyToDocument.deletedAt}
                    onPress={() => onReplyJump(message.replyToDocument!.id)}
                    variant={isMe ? "onPrimary" : "default"}
                  />
                )}
                <LinkedText
                  style={[
                    styles.bubbleText,
                    { color: isMe ? "#fff" : c.foreground },
                  ]}
                  onPrimary={isMe}
                  onLongPress={onLongPress ? () => onLongPress(message) : undefined}
                  text={(() => {
                    const { subject, body } = splitBroadcastSubject(
                      message.content,
                    );
                    return subject === null ? message.content : "\n\n" + body;
                  })()}
                  lead={(() => {
                    const { subject } = splitBroadcastSubject(message.content);
                    return subject === null ? null : (
                      <Text style={{ fontWeight: "700" }}>{subject}</Text>
                    );
                  })()}
                />
              </>
            )}
          </Pressable>
          {!isMe && sidekick}
        </View>
        <View style={styles.bubbleMetaRow}>
          {message.editedAt && !isDeleted && (
            <Text style={[styles.bubbleTime, { color: c.mutedForeground, fontStyle: "italic" }]}>
              {t("chat.editedShort")}
            </Text>
          )}
          <Text style={[styles.bubbleTime, { color: c.mutedForeground }]}>
            {time}
          </Text>
          {isMe && !isDeleted && <OutboxMark msg={message} />}
          {isMe && !isDeleted && !message.pending && !message.failed && (
            <Text
              style={[
                styles.bubbleTick,
                { color: message.isRead ? c.primary : c.mutedForeground },
              ]}
            >
              {message.isRead ? "✓✓" : "✓"}
            </Text>
          )}
        </View>
      </View>
    </View>
  );
});

// ─── Trip docs modal (folder button → tabs) ─────────────────────────────────

type DocTab = "ALL" | "PHOTO" | "DOCUMENT" | "AUDIO";

function TripDocsModal({
  open,
  onClose,
  docs,
  onUpload,
  uploading,
  onOpenDoc,
}: {
  open: boolean;
  onClose: () => void;
  docs: DriverDocument[];
  onUpload: () => void;
  uploading: boolean;
  onOpenDoc: (d: DriverDocument) => void;
}) {
  const { t } = useTranslation();
  const c = Colors[useColorScheme() ?? "light"];
  const insets = useSafeAreaInsets();
  const [tab, setTab] = useState<DocTab>("ALL");

  // Deleted files (incl. ones gone from storage) can't be opened — hide them.
  const live = docs.filter((d) => !d.deletedAt && d.signedUrl);
  const photos = live.filter((d) => d.fileType === "PHOTO");
  const documents = live.filter((d) => d.fileType === "DOCUMENT");
  // Voice messages of the trip chat — they play right in the list.
  const audios = live.filter((d) => d.fileType === "AUDIO");
  const filtered =
    tab === "ALL"
      ? live
      : tab === "PHOTO"
        ? photos
        : tab === "AUDIO"
          ? audios
          : documents;
  const counts = {
    ALL: live.length,
    PHOTO: photos.length,
    DOCUMENT: documents.length,
    AUDIO: audios.length,
  };

  return (
    <Modal
      visible={open}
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
          <Pressable
            onPress={onClose}
            hitSlop={8}
            style={({ pressed }) => [
              { opacity: pressed ? 0.6 : 1, padding: 4 },
            ]}
          >
            <Ionicons name="close" size={24} color={c.foreground} />
          </Pressable>
          <Text style={[styles.docsTitle, { color: c.foreground }]}>
            {t("trip.docsTitle")}
          </Text>
          <Pressable
            onPress={onUpload}
            disabled={uploading}
            hitSlop={8}
            style={({ pressed }) => [
              styles.uploadBtn,
              {
                backgroundColor: c.primary,
                opacity: pressed || uploading ? 0.85 : 1,
              },
            ]}
          >
            {uploading ? (
              <ActivityIndicator size="small" color="#fff" />
            ) : (
              <Ionicons name="cloud-upload-outline" size={16} color="#fff" />
            )}
            <Text style={styles.uploadText}>{t("common.upload")}</Text>
          </Pressable>
        </View>

        {/* Tabs */}
        <View style={[styles.docsTabs, { borderBottomColor: c.border }]}>
          {(["ALL", "PHOTO", "DOCUMENT", "AUDIO"] as DocTab[]).map((tabKey) => {
            const active = tabKey === tab;
            const label =
              tabKey === "ALL"
                ? t("documents.tabs.all")
                : tabKey === "PHOTO"
                  ? t("documents.tabs.photos")
                  : tabKey === "AUDIO"
                    ? t("documents.tabs.audio")
                    : t("documents.tabs.documents");
            return (
              <Pressable
                key={tabKey}
                onPress={() => setTab(tabKey)}
                style={[
                  styles.docsTab,
                  active && {
                    borderBottomColor: c.primary,
                    borderBottomWidth: 2,
                  },
                ]}
              >
                <Text
                  style={[
                    styles.docsTabText,
                    {
                      color: active ? c.primary : c.mutedForeground,
                      fontWeight: active ? "700" : "500",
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
            <Text style={{ color: c.mutedForeground }}>{t("documents.nothingHere")}</Text>
          </View>
        ) : (
          <InsetFlatList bottomGap={Spacing.lg}
            data={filtered}
            keyExtractor={(d) => d.id}
            contentContainerStyle={{ padding: Spacing.lg, gap: Spacing.sm }}
            renderItem={({ item }) =>
              item.fileType === "AUDIO" ? (
                <AudioDocRow doc={item} />
              ) : (
              <Pressable
                onPress={() => onOpenDoc(item)}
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
                {item.fileType === "PHOTO" ? (
                  <DocThumb doc={item} style={styles.docRowThumb} />
                ) : (
                  <View
                    style={[
                      styles.docRowThumb,
                      {
                        backgroundColor: c.muted,
                        alignItems: "center",
                        justifyContent: "center",
                      },
                    ]}
                  >
                    <Ionicons
                      name="document-text-outline"
                      size={24}
                      color={c.mutedForeground}
                    />
                  </View>
                )}
                <View style={{ flex: 1 }}>
                  <Text
                    style={[styles.docFileName, { color: c.foreground }]}
                    numberOfLines={2}
                  >
                    {item.fileName}
                  </Text>
                  <Text
                    style={[styles.docFileMeta, { color: c.mutedForeground }]}
                  >
                    {formatDate(item.createdAt)}
                    {fullName(item.uploader) ? ` · ${fullName(item.uploader)}` : ""}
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

// ─── Doc bubble (inline file in chat timeline) ──────────────────────────────

const DocBubble = memo(function DocBubble({
  doc,
  isMe,
  currentUserId,
  highlighted,
  onOpen,
  onLongPress,
}: {
  doc: DriverDocument;
  isMe: boolean;
  currentUserId?: string;
  highlighted?: boolean;
  onOpen: (d: DriverDocument) => void;
  onLongPress?: (d: DriverDocument) => void;
}) {
  const { t } = useTranslation();
  const c = Colors[useColorScheme() ?? "light"];
  const isPhoto = doc.fileType === "PHOTO";
  const isAudio = doc.fileType === "AUDIO";
  const time = formatTime(doc.createdAt, { hour: "2-digit", minute: "2-digit" });
  const isManager = doc.uploader?.role !== "DRIVER";
  const roleIcon = roleBadgeIcon(doc.uploader?.role);
  const ext = doc.fileName.split(".").pop()?.toUpperCase() ?? "FILE";
  // Still on its way from this phone (lib/upload-outbox): no actions yet.
  const pending = isPendingDoc(doc);
  const sidekick = pending ? null : (
    <MessageReactionsCluster
      type="TRIP_DOC"
      targetId={doc.id}
      reactions={doc.reactions ?? []}
      currentUserId={currentUserId}
    />
  );

  // Deleted (or gone from storage — then signedUrl is ""): a plain
  // "File deleted" label, like the DM / group chats and the web.
  if (doc.deletedAt || !doc.signedUrl) {
    return (
      <View
        style={[
          styles.bubbleRow,
          isMe ? styles.bubbleRowMe : styles.bubbleRowOther,
        ]}
      >
        <View style={[styles.docDeleted, { backgroundColor: c.muted }]}>
          <Text style={[styles.docDeletedText, { color: c.mutedForeground }]}>
            {t("common.fileDeleted")}
          </Text>
        </View>
      </View>
    );
  }

  return (
    <View
      style={[
        styles.bubbleRow,
        isMe ? styles.bubbleRowMe : styles.bubbleRowOther,
      ]}
    >
      {!isMe && (
        <View
          style={[
            styles.avatar,
            { backgroundColor: isManager ? c.primary : c.muted },
          ]}
        >
          <Ionicons
            name={roleIcon}
            size={12}
            color={isManager ? "#fff" : c.mutedForeground}
          />
        </View>
      )}
      <View style={styles.bubbleCol}>
        {!isMe && (
          <Text style={[styles.bubbleSender, { color: c.mutedForeground }]}>
            {fullName(doc.uploader) ||
              (isManager ? t("nav.manager") : t("nav.driverFallback"))}
          </Text>
        )}
        <View style={[styles.bubbleInlineRow, styles.bubbleInlineRowDoc]}>
        {isMe && sidekick}
        <Pressable
          onPress={isAudio || pending ? undefined : () => onOpen(doc)}
          onLongPress={onLongPress && !pending ? () => onLongPress(doc) : undefined}
          delayLongPress={350}
          style={
            highlighted
              ? { borderWidth: 2, borderColor: c.primary, borderRadius: Radius.md }
              : undefined
          }
        >
          {isAudio ? (
            <View
              style={[
                styles.docBubble,
                { paddingHorizontal: 0, paddingVertical: 0 },
                isMe
                  ? { backgroundColor: c.primary }
                  : {
                      backgroundColor: c.card,
                      borderWidth: StyleSheet.hairlineWidth,
                      borderColor: c.border,
                    },
              ]}
            >
              <VoiceMessagePlayer
                uri={doc.signedUrl}
                durationMs={doc.durationMs}
            waveform={doc.waveform}
                isOwn={isMe}
              />
            </View>
          ) : isPhoto ? (
            <DocThumb doc={doc} style={styles.docThumb} />
          ) : (
            <View
              style={[
                styles.docBubble,
                isMe
                  ? { backgroundColor: c.primary }
                  : {
                      backgroundColor: c.card,
                      borderWidth: StyleSheet.hairlineWidth,
                      borderColor: c.border,
                    },
              ]}
            >
              <Ionicons
                name="document-text-outline"
                size={20}
                color={isMe ? "#fff" : c.foreground}
              />
              <View style={{ flex: 1 }}>
                <Text
                  style={[
                    styles.docFileName,
                    { color: isMe ? "#fff" : c.foreground },
                  ]}
                  numberOfLines={2}
                >
                  {doc.fileName}
                </Text>
                <Text
                  style={[
                    styles.docFileMeta,
                    {
                      color: isMe ? "rgba(255,255,255,0.7)" : c.mutedForeground,
                    },
                  ]}
                >
                  {ext}
                </Text>
              </View>
            </View>
          )}
          <UploadOverlay doc={doc} />
        </Pressable>
        {!isMe && sidekick}
        </View>
        <View style={styles.bubbleMetaRow}>
          <Text style={[styles.bubbleTime, { color: c.mutedForeground }]}>
            {time}
          </Text>
          {isMe && pending && <Ionicons name="time-outline" size={12} color={c.mutedForeground} />}
          {isMe && !pending && (
            <Text
              style={[
                styles.bubbleTick,
                { color: doc.isRead ? c.primary : c.mutedForeground },
              ]}
            >
              {doc.isRead ? "✓✓" : "✓"}
            </Text>
          )}
        </View>
      </View>
    </View>
  );
});

// ─── Album bubble (several files sent in one message) ───────────────────────

/**
 * Photo grid (+N), the other files under it, the caption once. Reactions and
 * ✓✓ belong to the first file; long press opens the album's actions (reply,
 * delete the whole album). Tapping a photo opens the gallery at it.
 */
const AlbumBubble = memo(function AlbumBubble({
  docs,
  isMe,
  currentUserId,
  highlighted,
  onOpen,
  onLongPress,
}: {
  docs: DriverDocument[];
  isMe: boolean;
  currentUserId?: string;
  highlighted?: boolean;
  onOpen: (d: DriverDocument) => void;
  onLongPress?: (d: DriverDocument) => void;
}) {
  const { t } = useTranslation();
  const c = Colors[useColorScheme() ?? "light"];
  const lead = docs[0];
  // Files can also be deleted one by one from the Documents screen.
  const live = docs.filter((d) => !d.deletedAt && d.signedUrl);
  const photos = live.filter((d) => d.fileType === "PHOTO");
  const files = live.filter((d) => d.fileType !== "PHOTO");
  const caption = lead.caption?.trim();
  const time = formatTime(lead.createdAt, { hour: "2-digit", minute: "2-digit" });
  const isManager = lead.uploader?.role !== "DRIVER";
  const roleIcon = roleBadgeIcon(lead.uploader?.role);
  // Still on its way from this phone (lib/upload-outbox): no actions yet.
  const pending = isPendingDoc(lead);
  const press = onLongPress && !pending ? () => onLongPress(lead) : undefined;
  const fg = isMe ? "#fff" : c.foreground;
  const sidekick = pending ? null : (
    <MessageReactionsCluster
      type="TRIP_DOC"
      targetId={lead.id}
      reactions={lead.reactions ?? []}
      currentUserId={currentUserId}
    />
  );

  return (
    <View
      style={[
        styles.bubbleRow,
        isMe ? styles.bubbleRowMe : styles.bubbleRowOther,
      ]}
    >
      {!isMe && (
        <View
          style={[
            styles.avatar,
            { backgroundColor: isManager ? c.primary : c.muted },
          ]}
        >
          <Ionicons
            name={roleIcon}
            size={12}
            color={isManager ? "#fff" : c.mutedForeground}
          />
        </View>
      )}
      <View style={styles.bubbleCol}>
        {!isMe && (
          <Text style={[styles.bubbleSender, { color: c.mutedForeground }]}>
            {fullName(lead.uploader) ||
              (isManager ? t("nav.manager") : t("nav.driverFallback"))}
          </Text>
        )}
        <View style={[styles.bubbleInlineRow, styles.bubbleInlineRowDoc]}>
          {isMe && live.length > 0 && sidekick}
          <View
            style={[
              styles.albumBubble,
              {
                backgroundColor: isMe ? c.primary : c.card,
                borderWidth: highlighted ? 2 : StyleSheet.hairlineWidth,
                borderColor: highlighted ? c.primary : c.border,
              },
            ]}
          >
            {live.length === 0 ? (
              <Pressable onLongPress={press} delayLongPress={350}>
                <Text style={[styles.albumDeleted, { color: isMe ? "rgba(255,255,255,0.8)" : c.mutedForeground }]}>
                  {t("common.fileDeleted")}
                </Text>
              </Pressable>
            ) : (
              <>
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
                    delayLongPress={350}
                    style={styles.docBubble}
                  >
                    <Ionicons name="document-text-outline" size={20} color={fg} />
                    <View style={{ flex: 1 }}>
                      <Text style={[styles.docFileName, { color: fg }]} numberOfLines={2}>
                        {d.fileName}
                      </Text>
                      <Text
                        style={[
                          styles.docFileMeta,
                          { color: isMe ? "rgba(255,255,255,0.7)" : c.mutedForeground },
                        ]}
                      >
                        {d.fileName.split(".").pop()?.toUpperCase() ?? "FILE"}
                      </Text>
                    </View>
                  </Pressable>
                ))}
                {!!caption && (
                  <Pressable onLongPress={press} delayLongPress={350}>
                    <LinkedText style={[styles.albumCaption, { color: fg }]} text={caption} onPrimary={isMe} onLongPress={press} />
                  </Pressable>
                )}
              </>
            )}
            <UploadOverlay doc={lead} />
          </View>
          {!isMe && live.length > 0 && sidekick}
        </View>
        <View style={styles.bubbleMetaRow}>
          <Text style={[styles.bubbleTime, { color: c.mutedForeground }]}>
            {time}
          </Text>
          {isMe && pending && <Ionicons name="time-outline" size={12} color={c.mutedForeground} />}
          {isMe && !pending && live.length > 0 && (
            <Text
              style={[
                styles.bubbleTick,
                { color: lead.isRead ? c.primary : c.mutedForeground },
              ]}
            >
              {lead.isRead ? "✓✓" : "✓"}
            </Text>
          )}
        </View>
      </View>
    </View>
  );
});

// ─── Trip info card (collapsible) ────────────────────────────────────────────

function TripInfoCard({
  trip,
  onRefresh,
  refreshing,
  docsCount,
  onOpenDocs,
}: {
  trip: Trip;
  onRefresh: () => void;
  refreshing: boolean;
  /** Trip files — the folder sits on the header row, next to the arrow. */
  docsCount: number;
  onOpenDocs: () => void;
}) {
  const c = Colors[useColorScheme() ?? "light"];
  const [collapsed, setCollapsed] = useState(true);
  // Cap the expanded stops list so a trip with many stops scrolls inside the
  // card instead of pushing the chat off-screen.
  const { height: windowHeight } = useWindowDimensions();

  return (
    <View
      style={[
        styles.card,
        // Soft muted fill so the trip/address panel reads as separate from
        // the chat below without a hard divider.
        { backgroundColor: c.muted, borderBottomColor: c.border },
      ]}
    >
      {/* Header row — tap to collapse */}
      <Pressable
        onPress={() => setCollapsed((v) => !v)}
        style={styles.cardHeader}
      >
        <View style={{ flex: 1 }}>
          <Text
            style={[styles.cardTitle, { color: c.foreground }]}
            numberOfLines={collapsed ? 1 : 2}
          >
            {trip.title}
          </Text>
          {trip.orderNumber ? (
            <Text style={[styles.cardSub, { color: c.mutedForeground }]}>
              #{trip.orderNumber}
            </Text>
          ) : null}
        </View>
        {/* Own press target: opens the trip files, doesn't fold the card. */}
        <Pressable
          onPress={onOpenDocs}
          hitSlop={8}
          style={({ pressed }) => [
            styles.folderBtn,
            { opacity: pressed ? 0.6 : 1 },
          ]}
        >
          <Ionicons name="folder-outline" size={18} color={c.mutedForeground} />
          <Text style={[styles.folderCount, { color: c.mutedForeground }]}>
            {docsCount}
          </Text>
        </Pressable>
        <View style={[styles.collapseBtn, { backgroundColor: c.primary + "1A", borderColor: c.primary + "40" }]}>
          <Ionicons
            name={collapsed ? "chevron-down" : "chevron-up"}
            size={22}
            color={c.primary}
          />
        </View>
      </Pressable>

      {!collapsed && (
        <ScrollView
          style={{ maxHeight: Math.round(windowHeight * 0.5) }}
          contentContainerStyle={{ paddingBottom: 4 }}
          showsVerticalScrollIndicator
          nestedScrollEnabled
        >
          {trip.stops.length > 0 && <StopsBlock stops={trip.stops} />}
          <ConditionsRow conditions={trip.conditions} />
          {trip.notes ? (
            <View style={[styles.notes, { borderTopColor: c.border }]}>
              <Text style={[styles.notesText, { color: "#dc2626" }]}>
                {trip.notes}
              </Text>
            </View>
          ) : null}
        </ScrollView>
      )}
    </View>
  );
}

// ─── Conditions ──────────────────────────────────────────────────────────────

const KNOWN_CONDITIONS = ["ADR", "TEMPERATURE", "PALLET_EXCHANGE", "STRAPS"];

/** Trip conditions as chips (ADR, temperature …); unknown keys are skipped. */
function ConditionsRow({ conditions }: { conditions?: string[] }) {
  const c = Colors[useColorScheme() ?? "light"];
  const { t } = useTranslation();
  const known = (conditions ?? []).filter((k) => KNOWN_CONDITIONS.includes(k));
  if (known.length === 0) return null;
  return (
    <View style={styles.conditionsRow}>
      {known.map((k) => (
        <View key={k} style={[styles.conditionChip, { borderColor: c.border, backgroundColor: c.muted }]}>
          <Text style={[styles.conditionText, { color: c.foreground }]}>
            {t(`trip.conditions.${k}`)}
          </Text>
        </View>
      ))}
    </View>
  );
}

// ─── Stops block ─────────────────────────────────────────────────────────────

async function copyToClipboard(value: string) {
  try {
    await Clipboard.setStringAsync(value);
  } catch {
    /* swallow — copy is a nice-to-have, never crash the chat for it */
  }
}

function openInMaps(coords: string) {
  const trimmed = coords.trim();
  if (!trimmed) return;
  // Apple Maps + Google Maps both honour `?q=lat,lng` — universal URL.
  const url = `https://www.google.com/maps?q=${encodeURIComponent(trimmed)}`;
  Linking.openURL(url).catch(() => {});
}

const STOP_COLOR: Record<StopType, string> = {
  LOADING: "#10B981",
  UNLOADING: "#EF4444",
  WAYPOINT: "#F59E0B",
  PARKING: "#6366F1",
  CROSSING: "#0EA5E9",
};

const STOP_ICON: Record<StopType, keyof typeof Ionicons.glyphMap> = {
  LOADING: "ellipse-outline",
  UNLOADING: "location",
  WAYPOINT: "flag-outline",
  PARKING: "bed-outline",
  CROSSING: "boat-outline",
};

/**
 * Адреси рейсу — та сама схема, що в застосунку менеджера: кожен стоп у
 * блоці, підфарбованому власним кольором, заголовок і чипи в тому ж кольорі,
 * сама адреса нейтральна. Завантаження і розвантаження неможливо переплутати
 * навіть боковим зором, а це рівно те, як водій дивиться в телефон.
 *
 * Від менеджерської версії лишаємо відмінність: кнопки копіювання і навігації.
 * Менеджер адресу читає, водій — копіює й веде по ній машину.
 */
function StopsBlock({ stops }: { stops: Trip["stops"] }) {
  const c = Colors[useColorScheme() ?? "light"];
  const { t } = useTranslation();
  const stopLabel = (s: Trip["stops"][number]) => {
    if (s.type === "LOADING") return t("trip.stops.loading");
    if (s.type === "UNLOADING") return t("trip.stops.unloading");
    if (s.type === "PARKING") {
      const parking = t("trip.stops.parking", "Паркінг");
      return s.name ? `${parking}: ${s.name}` : parking;
    }
    if (s.type === "CROSSING") return s.name || t("trip.stops.crossing", "Переправа");
    // WAYPOINT and any type a newer server adds: the neutral "extra stop".
    return s.name || t("trip.stops.waypoint", "Проміжна точка");
  };
  return (
    <View style={styles.stopsBlock}>
      {stops.map((s, i) => {
        const color = STOP_COLOR[s.type] ?? STOP_COLOR.WAYPOINT;
        const chipBorder = `${color}55`;
        const window = formatStopWindow(s);
        return (
          <View
            key={s.id}
            style={[styles.stopCard, { backgroundColor: `${color}18` }]}
          >
            <View style={styles.stopsHeader}>
              <Ionicons name={STOP_ICON[s.type] ?? STOP_ICON.WAYPOINT} size={14} color={color} />
              <Text style={[styles.stopsLabel, { color }]}>
                {stops.length > 1 ? `${i + 1}. ` : ""}
                {stopLabel(s)}
              </Text>
            </View>

            <View style={styles.stopRow}>
              {/* Тап по адресі копіює її. Іконка поруч — видима підказка, що
                  так можна; selectable перехопив би тап на Android. */}
              <Pressable
                onPress={() => s.address && copyToClipboard(s.address)}
                style={styles.stopAddressWrap}
                hitSlop={6}
              >
                {/* Whole address, never cut: warehouse, gate and ramp details
                    often sit at its end. The stops list scrolls if it's long. */}
                <Text style={[styles.stopAddress, { color: c.foreground }]}>
                  {s.address ?? "—"}
                </Text>
              </Pressable>
              {s.address ? (
                <Pressable
                  onPress={() => copyToClipboard(s.address!)}
                  hitSlop={10}
                  style={({ pressed }) => [
                    styles.addrCopyBtn,
                    { backgroundColor: pressed ? c.muted : "transparent" },
                  ]}
                >
                  <Ionicons name="copy-outline" size={18} color={color} />
                </Pressable>
              ) : null}
            </View>

            {s.ref || s.coords || window ? (
              <View style={styles.stopMetaRow}>
                {s.ref ? (
                  <Pressable
                    onPress={() => copyToClipboard(s.ref!)}
                    style={({ pressed }) => [
                      styles.metaChip,
                      {
                        borderColor: chipBorder,
                        backgroundColor: pressed ? c.muted : "transparent",
                      },
                    ]}
                    hitSlop={6}
                  >
                    <Text style={[styles.metaHash, { color }]}>#</Text>
                    <Text
                      style={[styles.metaText, { color: c.foreground }]}
                      numberOfLines={1}
                    >
                      {s.ref}
                    </Text>
                    <Ionicons name="copy-outline" size={14} color={color} />
                  </Pressable>
                ) : null}

                {s.coords ? (
                  <View style={[styles.metaChip, { borderColor: chipBorder }]}>
                    <Ionicons name="navigate-outline" size={14} color={color} />
                    <Text
                      style={[styles.metaText, { color: c.foreground }]}
                      numberOfLines={1}
                    >
                      {s.coords}
                    </Text>
                    <Pressable
                      onPress={() => copyToClipboard(s.coords!)}
                      hitSlop={10}
                      style={({ pressed }) => [
                        styles.metaActionBtn,
                        { backgroundColor: pressed ? c.muted : "transparent" },
                      ]}
                    >
                      <Ionicons name="copy-outline" size={14} color={color} />
                    </Pressable>
                    <Pressable
                      onPress={() => openInMaps(s.coords!)}
                      hitSlop={10}
                      style={({ pressed }) => [
                        styles.metaActionBtn,
                        { backgroundColor: pressed ? c.muted : "transparent" },
                      ]}
                    >
                      <Ionicons name="open-outline" size={14} color={color} />
                    </Pressable>
                  </View>
                ) : null}

                {window ? (
                  <View style={[styles.metaChip, { borderColor: chipBorder }]}>
                    <Ionicons name="time-outline" size={13} color={color} />
                    <Text style={[styles.metaText, { color: c.foreground }]}>
                      {window}
                    </Text>
                  </View>
                ) : null}
              </View>
            ) : null}
          </View>
        );
      })}
    </View>
  );
}

// ─── Header ──────────────────────────────────────────────────────────────────

function TripHeader({
  truck,
  status,
  onChangeStatus,
  canEditStatus,
}: {
  truck: string;
  status: TripStage;
  onChangeStatus: (s: TripStage) => void;
  canEditStatus: boolean;
}) {
  const c = Colors[useColorScheme() ?? "light"];
  const navigation =
    useNavigation<DrawerNavigationProp<Record<string, object | undefined>>>();
  const { top } = useSafeAreaInsets();
  return (
    <View
      style={[
        styles.header,
        {
          backgroundColor: c.card,
          borderBottomColor: c.border,
          paddingTop: top + Spacing.sm,
        },
      ]}
    >
      <View style={styles.row}>
        <Pressable
          onPress={() => navigation.openDrawer()}
          hitSlop={8}
          style={({ pressed }) => [
            styles.menuBtn,
            { opacity: pressed ? 0.6 : 1 },
          ]}
        >
          <Ionicons name="menu" size={24} color={c.foreground} />
        </Pressable>

        <View style={styles.truckBlock}>
          {truck ? (
            <>
              <MaterialCommunityIcons
                name="truck-outline"
                size={20}
                color={c.foreground}
              />
              <Text style={[styles.truck, { color: c.foreground }]}>
                {truck}
              </Text>
            </>
          ) : null}
          {/* Full notification bell — trip + DM unread, with a preview panel
              (same as the sidebar bell). */}
          <NotificationBell colors={c} />
        </View>

        <View style={{ flex: 1 }} />

        {canEditStatus ? (
          <StatusPicker value={status} onChange={onChangeStatus} />
        ) : (
          <View style={{ opacity: 0.5 }}>
            <StatusPicker value={status} onChange={() => {}} />
          </View>
        )}
      </View>
    </View>
  );
}

// ─── Styles ──────────────────────────────────────────────────────────────────

const styles = StyleSheet.create({
  header: {
    paddingBottom: Spacing.md,
    paddingHorizontal: Spacing.lg,
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
  row: { flexDirection: "row", alignItems: "center", gap: Spacing.md },
  menuBtn: { padding: 4 },
  truckBlock: { flexDirection: "row", alignItems: "center", gap: Spacing.xs },
  truck: { fontSize: 16, fontWeight: "700" },
  bellWrap: {
    position: "relative",
    width: 22,
    height: 22,
    alignItems: "center",
    justifyContent: "center",
  },
  bellBadge: {
    position: "absolute",
    top: -3,
    right: -4,
    minWidth: 14,
    height: 14,
    borderRadius: 7,
    backgroundColor: "#f87171",
    alignItems: "center",
    justifyContent: "center",
    paddingHorizontal: 2,
  },
  bellBadgeText: {
    color: "#fff",
    fontSize: 8,
    fontWeight: "700",
    lineHeight: 10,
  },

  center: { flex: 1, alignItems: "center", justifyContent: "center" },

  nextStrip: {
    flexDirection: "row",
    alignItems: "center",
    gap: Spacing.sm,
    marginHorizontal: Spacing.lg,
    marginTop: Spacing.sm,
    paddingVertical: 10,
    paddingHorizontal: Spacing.md,
    borderLeftWidth: 3,
    borderRadius: Radius.sm,
  },
  nextStripTitle: { fontSize: 13, fontWeight: "600" },
  nextStripHint: { fontSize: 11, marginTop: 1 },

  // Trip info card
  card: {
    borderBottomWidth: StyleSheet.hairlineWidth,
    paddingHorizontal: Spacing.lg,
    paddingVertical: Spacing.md,
    gap: Spacing.sm,
  },
  cardHeader: {
    flexDirection: "row",
    alignItems: "center",
    gap: Spacing.sm,
  },
  cardTitle: { fontSize: 15, fontWeight: "700" },
  cardSub: { fontSize: 12, fontFamily: "monospace", marginTop: 2 },

  stopsBlock: { gap: 8 },
  stopsHeader: { flexDirection: "row", alignItems: "center", gap: 5 },
  stopsLabel: {
    fontSize: 11,
    fontWeight: "700",
    textTransform: "uppercase",
    letterSpacing: 0.5,
  },
  stopCard: {
    gap: 6,
    borderRadius: 12,
    paddingHorizontal: 12,
    paddingVertical: 10,
  },
  stopRow: { flexDirection: "row", alignItems: "center", gap: 8 },
  stopAddressWrap: { flex: 1 },
  stopAddress: { fontSize: 13.5, fontWeight: "600", lineHeight: 18 },
  addrCopyBtn: {
    padding: 8,
    borderRadius: 8,
    alignItems: "center",
    justifyContent: "center",
  },
  stopMetaRow: { flexDirection: "row", flexWrap: "wrap", gap: 6 },
  metaHash: { fontSize: 12, fontWeight: "700" },
  metaChip: {
    flexDirection: "row",
    alignItems: "center",
    gap: 5,
    paddingHorizontal: 8,
    paddingVertical: 4,
    borderWidth: StyleSheet.hairlineWidth,
    borderRadius: 8,
    maxWidth: "100%",
  },
  metaActionBtn: {
    padding: 4,
    marginLeft: 2,
    borderRadius: 6,
  },
  collapseBtn: {
    width: 34,
    height: 34,
    borderRadius: 17,
    borderWidth: StyleSheet.hairlineWidth,
    alignItems: "center",
    justifyContent: "center",
    marginLeft: 8,
  },
  metaText: { fontSize: 13, fontFamily: "monospace" },

  notes: { paddingTop: Spacing.sm, borderTopWidth: StyleSheet.hairlineWidth },
  notesText: { fontSize: 12, fontStyle: "italic" },
  conditionsRow: { flexDirection: "row", flexWrap: "wrap", gap: 6, paddingVertical: Spacing.xs },
  conditionChip: {
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: 8,
    borderWidth: StyleSheet.hairlineWidth,
  },
  conditionText: { fontSize: 12, fontWeight: "600" },

  // Chat
  chatWrap: {
    flex: 1,
    borderTopWidth: StyleSheet.hairlineWidth,
  },
  chatLabel: {
    flexDirection: "row",
    alignItems: "center",
    gap: 5,
    paddingHorizontal: Spacing.lg,
    paddingVertical: Spacing.sm,
  },
  chatLabelText: {
    fontSize: 11,
    fontWeight: "700",
    textTransform: "uppercase",
    letterSpacing: 0.5,
  },
  dot: {
    width: 7,
    height: 7,
    borderRadius: 4,
    marginLeft: 4,
  },
  emptyChat: {
    flex: 1,
    alignItems: "center",
    justifyContent: "center",
    padding: Spacing.xl,
  },
  emptyChatText: { fontSize: 13, textAlign: "center" },
  // flex:1 constrains FlatList within chatWrap — without it, FlatList expands
  // to full content height, overflows the parent, and its scroll area swallows
  // all taps to the inputWrap below it (iOS) or pushes input off screen (Android)
  messageListFlex: { flex: 1 },
  jumpDownFab: {
    position: "absolute",
    right: 16,
    bottom: 16,
    width: 44,
    height: 44,
    borderRadius: 22,
    borderWidth: 1,
    alignItems: "center",
    justifyContent: "center",
    shadowColor: "#000",
    shadowOpacity: 0.15,
    shadowRadius: 4,
    shadowOffset: { width: 0, height: 2 },
    elevation: 3,
  },
  scrollDownBtn: {
    position: "absolute",
    alignSelf: "center",
    bottom: Spacing.md,
    flexDirection: "row",
    alignItems: "center",
    gap: 5,
    paddingHorizontal: 14,
    paddingVertical: 8,
    borderRadius: 20,
    // Without horizontal anchors Yoga can stretch an absolute frame to the
    // full parent width on iOS — give it a fixed minimum so the hit area
    // is exactly the pill content, never a hidden full-width row.
    minWidth: 90,
    justifyContent: "center",
    shadowColor: "#000",
    shadowOpacity: 0.2,
    shadowRadius: 6,
    shadowOffset: { width: 0, height: 3 },
    elevation: 5,
  },
  scrollDownText: { color: "#fff", fontSize: 12, fontWeight: "700" },
  messageList: {
    padding: Spacing.md,
    gap: Spacing.sm,
    paddingBottom: Spacing.lg,
  },

  // System notices (handover events, etc.)
  systemRow: {
    alignItems: "center",
    marginVertical: 6,
  },
  systemText: {
    fontSize: 11,
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: 999,
    overflow: "hidden",
  },
  inactiveNotice: {
    paddingHorizontal: 12,
    paddingVertical: 12,
    fontSize: 12,
    textAlign: "center",
  },
  typingRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 4,
    paddingHorizontal: Spacing.md,
    paddingVertical: 4,
  },
  typingText: {
    fontSize: 11,
  },

  // Bubbles
  bubbleRow: {
    flexDirection: "row",
    alignItems: "flex-end",
    gap: 6,
    marginBottom: 6,
  },
  bubbleRowMe: { justifyContent: "flex-end" },
  bubbleRowOther: { justifyContent: "flex-start" },
  bubbleCol: { maxWidth: "75%", gap: 2 },
  // Inline row that hosts the bubble + reactions trigger so the trigger
  // is vertically centred on the bubble (not on bubble + meta together).
  bubbleInlineRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
  },
  // Attachments vary in height (tall photos vs short file cards); pin the
  // reaction to the bubble's bottom edge so the gap reads the same for both.
  bubbleInlineRowDoc: { alignItems: "flex-end" },
  bubbleBarWrap: { marginTop: 3 },
  bubbleBarWrapMe: { alignItems: "flex-end" },
  avatar: {
    width: 24,
    height: 24,
    borderRadius: 12,
    alignItems: "center",
    justifyContent: "center",
    marginBottom: 14,
  },
  bubbleSender: { fontSize: 10, fontWeight: "600", paddingLeft: 4 },
  bubbleMetaRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 4,
    paddingLeft: 4,
  },
  bubbleTick: { fontSize: 10, fontWeight: "700" },
  bubble: {
    // Shrink next to the reaction trigger — maxWidth '100%' alone lets a long
    // message push the row past the screen edge.
    flexShrink: 1,
    paddingHorizontal: 12,
    paddingVertical: 8,
    borderRadius: Radius.lg,
  },
  bubbleText: { fontSize: 14, lineHeight: 20 },
  bubbleTime: { fontSize: 10 },

  // Input bar
  inputWrap: {
    flexDirection: "row",
    alignItems: "flex-end",
    gap: Spacing.sm,
    paddingHorizontal: Spacing.md,
    paddingVertical: Spacing.sm,
    borderTopWidth: StyleSheet.hairlineWidth,
  },
  replyBanner: {
    flexDirection: "row",
    alignItems: "center",
    gap: Spacing.sm,
    paddingHorizontal: Spacing.md,
    paddingVertical: Spacing.xs,
    borderTopWidth: StyleSheet.hairlineWidth,
  },
  replyBannerBar: { width: 2, alignSelf: "stretch", borderRadius: 1 },
  replyBannerTitle: { fontSize: 11, fontWeight: "600" },
  replyBannerText: { fontSize: 11, marginTop: 1 },
  // Android keeps a multiline input at its grown height after the text is
  // cleared; an empty composer is pinned back to one line.
  inputEmpty: { height: 38 },
  inputHidden: { position: 'absolute', width: 1, height: 1, opacity: 0 },
  input: {
    flex: 1,
    borderRadius: Radius.lg,
    paddingHorizontal: Spacing.md,
    paddingVertical: Platform.OS === "ios" ? 10 : 8,
    fontSize: 14,
    minHeight: 38,
    maxHeight: 100,
  },
  sendBtn: {
    width: 38,
    height: 38,
    borderRadius: 19,
    alignItems: "center",
    justifyContent: "center",
  },
  iconBtn: {
    width: 38,
    height: 38,
    alignItems: "center",
    justifyContent: "center",
  },
  folderBtn: {
    flexDirection: "row",
    alignItems: "center",
    gap: 4,
    paddingHorizontal: 6,
    paddingVertical: 2,
  },
  folderCount: { fontSize: 13, fontWeight: "600" },
  // TripDocsModal
  docsHeader: {
    flexDirection: "row",
    alignItems: "center",
    gap: Spacing.md,
    paddingHorizontal: Spacing.lg,
    paddingBottom: Spacing.md,
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
  docsTitle: { flex: 1, fontSize: 16, fontWeight: "700" },
  uploadBtn: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    paddingHorizontal: Spacing.md,
    paddingVertical: 8,
    borderRadius: Radius.md,
  },
  uploadText: { color: "#fff", fontSize: 13, fontWeight: "700" },
  docsTabs: {
    flexDirection: "row",
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
  docsTab: { flex: 1, paddingVertical: Spacing.md, alignItems: "center" },
  docsTabText: { fontSize: 13 },
  docRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: Spacing.md,
    padding: Spacing.sm,
    borderWidth: StyleSheet.hairlineWidth,
  },
  docRowThumb: { width: 56, height: 56, borderRadius: Radius.sm },
  // Doc bubble
  docBubble: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
    paddingHorizontal: 10,
    paddingVertical: 8,
    borderRadius: Radius.lg,
    minWidth: 160,
  },
  docThumb: {
    width: 160,
    height: 120,
    borderRadius: Radius.md,
  },
  docFileName: { fontSize: 13, fontWeight: "600" },
  docFileMeta: { fontSize: 10, marginTop: 2 },
  docDeleted: { borderRadius: Radius.lg, paddingHorizontal: 10, paddingVertical: 4 },
  docDeletedText: { fontSize: 12, fontStyle: "italic" },
  albumBubble: {
    borderRadius: Radius.md,
    overflow: "hidden",
    width: 240,
  },
  albumCaption: { fontSize: 14, paddingHorizontal: 10, paddingVertical: 8 },
  albumDeleted: { fontSize: 12, fontStyle: "italic", paddingHorizontal: 10, paddingVertical: 6 },
});
