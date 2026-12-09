import { Ionicons } from '@expo/vector-icons';
import { File, Paths } from 'expo-file-system';
import { Image, type ImageLoadEventData } from 'expo-image';
import * as Sharing from 'expo-sharing';
import { memo, useCallback, useState } from 'react';
import { useTranslation } from 'react-i18next';
import {
  ActivityIndicator,
  Alert,
  Modal,
  Platform,
  Pressable,
  StatusBar,
  StyleSheet,
  Text,
  useWindowDimensions,
  View,
} from 'react-native';
import { GestureHandlerRootView } from 'react-native-gesture-handler';
import Animated, {
  interpolate,
  useAnimatedStyle,
  useSharedValue,
  withTiming,
} from 'react-native-reanimated';
import { SafeAreaProvider, useSafeAreaInsets } from 'react-native-safe-area-context';
import { scheduleOnRN } from 'react-native-worklets';
// Pure JS on top of gesture-handler + reanimated (no native code of its own),
// so it ships over the air.
import { fitContainer, Gallery, type VerticalPullOptions } from 'react-native-zoom-toolkit';

import { fullPhotoKey, thumbPhotoKey } from '@/components/doc-thumb';
import { Spacing } from '@/constants/theme';
import { localPreview } from '@/lib/upload-outbox';

export interface GalleryPhoto {
  id: string;
  uri: string;
  /** Small preview (already cached from the chat) — shown instantly while the
   *  full photo loads. Absent for photos uploaded before previews existed. */
  thumbUri?: string | null;
  /** Original name — keeps the right extension when saving / sharing. */
  fileName?: string;
}

type MediaLibraryLegacy = typeof import('expo-media-library/legacy');

/**
 * expo-media-library, loaded only when "Save" is tapped and never at import
 * time: its default ("Next") entry needs a native module Expo Go doesn't ship,
 * and a top-level import crashed the whole app on start. The `legacy` entry
 * (native `ExpoMediaLibrary`) exists in Expo Go and in our builds. null →
 * not available here; "Save" then explains instead of crashing.
 */
function loadMediaLibrary(): MediaLibraryLegacy | null {
  try {
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    return require('expo-media-library/legacy') as MediaLibraryLegacy;
  } catch {
    return null;
  }
}

/**
 * The photo as a local file (cache), downloaded once per photo — save and
 * share both need a file on the device, not a URL.
 */
async function toLocalFile(photo: GalleryPhoto): Promise<File> {
  // Sent from this phone in this session: the very file is still here.
  const sent = localPreview(photo.id);
  if (sent) {
    const file = new File(sent);
    if (file.exists) return file;
  }
  const name = (photo.fileName || `${photo.id}.jpg`).replace(/[\\/:*?"<>|]/g, '_');
  const file = new File(Paths.cache, `gallery-${photo.id}-${name}`);
  if (file.exists) return file;
  return File.downloadFileAsync(photo.uri, file);
}

const MAX_SCALE = 6;
/** Pull a photo this far (or flick it this fast) up / down to close. */
const PULL_CLOSE_DISTANCE = 120;
const PULL_CLOSE_VELOCITY = 900;

/**
 * Full-screen photo gallery: every photo of a chat, opened at the one tapped.
 * Telegram-style, on react-native-zoom-toolkit's Gallery:
 *  - swipe sideways to flip; at a zoomed photo's edge the swipe carries on to
 *    the next one;
 *  - pinch (towards the fingers) or double-tap to zoom, drag with momentum
 *    while zoomed — bounds are the photo itself, not the screen, so a portrait
 *    photo can't be dragged into its black bars;
 *  - pull up / down to close (the backdrop fades as you pull);
 *  - single tap hides / shows the controls. ✕ or Android back also closes.
 * Visible while `startIndex` isn't null.
 *
 * Same file in is-driver and is-manager — keep them in sync.
 */
export function PhotoGallery({
  photos,
  startIndex,
  onClose,
}: {
  photos: GalleryPhoto[];
  startIndex: number | null;
  onClose: () => void;
}) {
  const open = startIndex !== null && photos.length > 0;
  return (
    <Modal
      visible={open}
      transparent
      animationType="fade"
      statusBarTranslucent
      onRequestClose={onClose}
    >
      {/* A Modal is its own native root — gestures need their own root view. */}
      <GestureHandlerRootView style={styles.root}>
        {open && (
          // Remounted per opening: starts at the tapped photo, zoom and pull
          // state fresh.
          <GalleryBody
            key={`gallery-${startIndex}`}
            photos={photos}
            startIndex={Math.min(startIndex, photos.length - 1)}
            onClose={onClose}
          />
        )}
      </GestureHandlerRootView>
    </Modal>
  );
}

function GalleryBody({
  photos,
  startIndex,
  onClose,
}: {
  photos: GalleryPhoto[];
  startIndex: number;
  onClose: () => void;
}) {
  const [index, setIndex] = useState(startIndex);
  const [chrome, setChrome] = useState(true);
  // How far the photo is pulled up / down (px), and whether it's on its way out.
  const pull = useSharedValue(0);
  const closing = useSharedValue(0);

  const onVerticalPull = useCallback(
    ({ translateY, released, velocityY }: VerticalPullOptions) => {
      'worklet';
      pull.set(translateY);
      if (!released || closing.get()) return;
      if (
        Math.abs(translateY) > PULL_CLOSE_DISTANCE ||
        Math.abs(velocityY) > PULL_CLOSE_VELOCITY
      ) {
        closing.set(
          withTiming(1, { duration: 140 }, (done) => {
            if (done) scheduleOnRN(onClose);
          }),
        );
      }
    },
    [pull, closing, onClose],
  );

  const backdropStyle = useAnimatedStyle(() => ({
    opacity:
      interpolate(Math.abs(pull.value), [0, 300], [1, 0.35], 'clamp') * (1 - closing.value),
  }));
  const contentStyle = useAnimatedStyle(() => ({ opacity: 1 - closing.value }));
  const chromeStyle = useAnimatedStyle(() => ({
    opacity: interpolate(Math.abs(pull.value), [0, 80], [1, 0], 'clamp') * (1 - closing.value),
  }));

  const renderItem = useCallback((item: GalleryPhoto) => <GalleryPage photo={item} />, []);
  const toggleChrome = useCallback(() => setChrome((v) => !v), []);

  const current = photos[Math.min(index, photos.length - 1)];
  return (
    <>
      <Animated.View style={[StyleSheet.absoluteFill, styles.backdrop, backdropStyle]} />
      <Animated.View style={[styles.fill, contentStyle]}>
        <Gallery
          data={photos}
          initialIndex={startIndex}
          keyExtractor={(p) => p.id}
          renderItem={renderItem}
          maxScale={MAX_SCALE}
          windowSize={3}
          gap={16}
          // A tap near the edge should toggle the controls, not flip photos.
          tapOnEdgeToItem={false}
          onIndexChange={setIndex}
          onTap={toggleChrome}
          onVerticalPull={onVerticalPull}
        />
      </Animated.View>

      {/* A Modal is a separate native window on Android: insets read from the
          app's provider are 0 there, so the controls slid under the status
          bar. Its own provider measures this window. */}
      {chrome && (
        <Animated.View style={[StyleSheet.absoluteFill, chromeStyle]} pointerEvents="box-none">
          <SafeAreaProvider style={StyleSheet.absoluteFill} pointerEvents="box-none">
            <GalleryControls
              counter={`${Math.min(index, photos.length - 1) + 1} / ${photos.length}`}
              photo={current}
              onClose={onClose}
            />
          </SafeAreaProvider>
        </Animated.View>
      )}
    </>
  );
}

/**
 * Counter + ✕ on top, Save / Share at the bottom — kept clear of the status
 * bar, notch and gesture bar.
 */
function GalleryControls({
  counter,
  photo,
  onClose,
}: {
  counter: string;
  photo: GalleryPhoto | undefined;
  onClose: () => void;
}) {
  const { t } = useTranslation();
  const insets = useSafeAreaInsets();
  // Which action is running, and the photo last saved (shows "Saved ✓").
  const [busy, setBusy] = useState<'save' | 'share' | null>(null);
  const [savedId, setSavedId] = useState<string | null>(null);

  const save = async () => {
    if (!photo || busy) return;
    setBusy('save');
    try {
      const MediaLibrary = loadMediaLibrary();
      if (!MediaLibrary) {
        Alert.alert(t('gallery.saveFailed', 'Не вдалося зберегти фото'));
        return;
      }
      // Write-only: adding a photo doesn't need access to the whole library.
      const perm = await MediaLibrary.requestPermissionsAsync(true, ['photo']);
      if (!perm.granted) {
        Alert.alert(
          t('gallery.permissionTitle', 'Немає доступу до галереї'),
          t('gallery.permissionBody', 'Дозвольте збереження фото в налаштуваннях телефона.'),
        );
        return;
      }
      const file = await toLocalFile(photo);
      await MediaLibrary.saveToLibraryAsync(file.uri);
      setSavedId(photo.id);
    } catch (e) {
      Alert.alert(t('gallery.saveFailed', 'Не вдалося зберегти фото'), (e as Error).message);
    } finally {
      setBusy(null);
    }
  };

  const share = async () => {
    if (!photo || busy) return;
    setBusy('share');
    try {
      const file = await toLocalFile(photo);
      if (await Sharing.isAvailableAsync()) {
        await Sharing.shareAsync(file.uri, { dialogTitle: photo.fileName });
      }
    } catch (e) {
      Alert.alert(t('gallery.shareFailed', 'Не вдалося поділитися фото'), (e as Error).message);
    } finally {
      setBusy(null);
    }
  };

  const saved = !!photo && savedId === photo.id;
  // Belt and braces for Android: never above the status bar's own height.
  const top =
    Platform.OS === 'android'
      ? Math.max(insets.top, StatusBar.currentHeight ?? 0)
      : insets.top;
  return (
    <View style={StyleSheet.absoluteFill} pointerEvents="box-none">
      {/* White status-bar icons on the black backdrop. */}
      <StatusBar barStyle="light-content" />
      <Text style={[styles.counter, { top: top + Spacing.md }]}>{counter}</Text>
      <Pressable
        onPress={onClose}
        hitSlop={12}
        style={[styles.close, { top: top + Spacing.sm }]}
        accessibilityLabel="close"
      >
        <Ionicons name="close" size={30} color="#fff" />
      </Pressable>

      <View style={[styles.actions, { bottom: insets.bottom + Spacing.lg }]}>
        <Pressable
          onPress={save}
          disabled={!!busy || saved}
          style={({ pressed }) => [styles.action, { opacity: pressed ? 0.7 : 1 }]}
        >
          {busy === 'save' ? (
            <ActivityIndicator color="#fff" size="small" />
          ) : (
            <Ionicons name={saved ? 'checkmark' : 'download-outline'} size={20} color="#fff" />
          )}
          <Text style={styles.actionText}>
            {saved ? t('gallery.saved', 'Збережено') : t('gallery.save', 'Зберегти')}
          </Text>
        </Pressable>
        <Pressable
          onPress={share}
          disabled={!!busy}
          style={({ pressed }) => [styles.action, { opacity: pressed ? 0.7 : 1 }]}
        >
          {busy === 'share' ? (
            <ActivityIndicator color="#fff" size="small" />
          ) : (
            <Ionicons name="share-outline" size={20} color="#fff" />
          )}
          <Text style={styles.actionText}>{t('gallery.share', 'Поділитися')}</Text>
        </Pressable>
      </View>
    </View>
  );
}

/**
 * One page. The gallery zooms and bounds by the size of what renderItem
 * returns, so the box is the photo's own fitted size (from its pixel size,
 * known once it loads) — until then the whole screen, which looks the same
 * because the photo is drawn `contain` either way.
 *
 * Cached by document id, the same keys as the chat tiles
 * (components/doc-thumb), so the preview already on the phone shows at once
 * while the full photo loads over it. A photo sent from this phone shows
 * straight from its file (lib/upload-outbox).
 */
const GalleryPage = memo(function GalleryPage({ photo }: { photo: GalleryPhoto }) {
  const screen = useWindowDimensions();
  const [ratio, setRatio] = useState<number | null>(null);
  const sent = localPreview(photo.id);

  const onLoad = useCallback((e: ImageLoadEventData) => {
    const { width, height } = e.source;
    if (width > 0 && height > 0) setRatio(width / height);
  }, []);

  const box = ratio ? fitContainer(ratio, screen) : screen;
  return (
    <View style={{ width: box.width, height: box.height }}>
      <Image
        source={sent ? { uri: sent } : { uri: photo.uri, cacheKey: fullPhotoKey(photo.id) }}
        placeholder={
          photo.thumbUri ? { uri: photo.thumbUri, cacheKey: thumbPhotoKey(photo.id) } : undefined
        }
        placeholderContentFit="contain"
        cachePolicy="memory-disk"
        transition={150}
        style={StyleSheet.absoluteFill}
        contentFit="contain"
        onLoad={onLoad}
      />
    </View>
  );
});

const styles = StyleSheet.create({
  root: { flex: 1 },
  // Separate layer so it can fade while a photo is pulled away to close.
  backdrop: { backgroundColor: 'rgba(0,0,0,0.95)' },
  fill: { flex: 1 },
  counter: {
    position: 'absolute',
    left: Spacing.lg,
    color: 'rgba(255,255,255,0.85)',
    fontSize: 14,
  },
  close: { position: 'absolute', right: Spacing.lg },
  actions: {
    position: 'absolute',
    left: 0,
    right: 0,
    flexDirection: 'row',
    justifyContent: 'center',
    gap: Spacing.md,
  },
  action: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: Spacing.lg,
    paddingVertical: 10,
    borderRadius: 999,
    backgroundColor: 'rgba(255,255,255,0.18)',
  },
  actionText: { color: '#fff', fontSize: 14, fontWeight: '600' },
});
