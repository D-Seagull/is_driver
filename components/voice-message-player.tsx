import { Ionicons } from '@expo/vector-icons';
import {
  setAudioModeAsync,
  useAudioPlayer,
  useAudioPlayerStatus,
} from 'expo-audio';
import { useEffect, useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { type GestureResponderEvent, Pressable, StyleSheet, Text, View } from 'react-native';

import { Colors } from '@/constants/theme';
import { useColorScheme } from '@/hooks/use-color-scheme';
import {
  formatClock,
  parseWaveform,
  placeholderWaveform,
  resampleBars,
} from '@/lib/waveform';
import { rewindAfterFinish } from '@/lib/voice-playback';

// One voice message at a time: the one playing is paused when another starts.
let pauseCurrent: (() => void) | null = null;

const SPEEDS = [1, 1.5, 2] as const;

// Bars have a FIXED width; how many fit follows the measured width. Stretching
// a fixed count with flex made ~1.7 px bars that the screen rounded to 1 or
// 2 px at random — the ragged look.
const BAR_W = 3;
const BAR_GAP = 2;
const STEP = BAR_W + BAR_GAP;
const THUMB = 10;

interface Props {
  uri: string;
  /** Length from the server — a recorded file's own header can't be trusted. */
  durationMs?: number | null;
  /** Loudness bars from the server ("12,40,…"); older messages have none. */
  waveform?: string | null;
  /** Own message: drawn on the primary bubble, so light on dark. */
  isOwn: boolean;
  /**
   * The composer's preview: takes the parent's width and fits ONE line
   * (time and speed beside the wave, not under it) so it stays inside the
   * rounded input pill.
   */
  compact?: boolean;
}

/**
 * Voice message: play / pause, the waveform with a thumb (tap or drag to
 * seek), the time and a 1× / 1.5× / 2× toggle.
 *
 * The native player is created only on the first tap — a long chat holds
 * many of these, and an idle one must cost nothing.
 */
export function VoiceMessagePlayer(props: Props) {
  const [armed, setArmed] = useState(false);
  if (!armed) return <PlayerView {...props} onPlay={() => setArmed(true)} />;
  return <LivePlayer {...props} />;
}

function LivePlayer({ uri, durationMs, waveform, isOwn, compact }: Props) {
  const player = useAudioPlayer(uri);
  const status = useAudioPlayerStatus(player);
  const [speedIdx, setSpeedIdx] = useState(0);

  useEffect(() => {
    // Plays through the silent switch; stops whichever one was playing.
    void setAudioModeAsync({ playsInSilentMode: true }).catch(() => undefined);
    pauseCurrent?.();
    pauseCurrent = () => player.pause();
    player.play();
    return () => {
      if (pauseCurrent) pauseCurrent = null;
    };
  }, [player]);

  // Played to the end → paused and back to the start (see rewindAfterFinish:
  // a bare seekTo(0) looped the message on Android).
  useEffect(() => {
    if (status.didJustFinish) rewindAfterFinish(player);
  }, [status.didJustFinish, player]);

  const totalMs =
    durationMs || (Number.isFinite(status.duration) ? status.duration * 1000 : 0);
  const currentMs = status.currentTime * 1000;

  const toggle = () => {
    if (status.playing) {
      player.pause();
      return;
    }
    if (pauseCurrent) pauseCurrent();
    pauseCurrent = () => player.pause();
    player.setPlaybackRate(SPEEDS[speedIdx]);
    player.play();
  };

  const cycleSpeed = () => {
    const next = (speedIdx + 1) % SPEEDS.length;
    setSpeedIdx(next);
    player.setPlaybackRate(SPEEDS[next]);
  };

  return (
    <PlayerView
      uri={uri}
      durationMs={durationMs}
      waveform={waveform}
      isOwn={isOwn}
      compact={compact}
      playing={status.playing}
      currentMs={currentMs}
      totalMs={totalMs}
      speed={SPEEDS[speedIdx]}
      onPlay={toggle}
      onSeek={(ratio) => {
        if (totalMs) void player.seekTo((ratio * totalMs) / 1000);
      }}
      onSpeed={cycleSpeed}
    />
  );
}

/** The drawing — shared by the idle (no player yet) and the live state. */
function PlayerView({
  isOwn,
  durationMs,
  waveform,
  compact = false,
  playing = false,
  currentMs = 0,
  totalMs,
  speed = 1,
  onPlay,
  onSeek,
  onSpeed,
}: Props & {
  playing?: boolean;
  currentMs?: number;
  totalMs?: number;
  speed?: number;
  onPlay: () => void;
  onSeek?: (ratio: number) => void;
  onSpeed?: () => void;
}) {
  const { t } = useTranslation();
  const scheme = useColorScheme() ?? 'light';
  const c = Colors[scheme];
  const [waveWidth, setWaveWidth] = useState(0);
  // While a finger drags along the wave: where it is (0…1), drawn at once;
  // the player seeks on release.
  const [dragRatio, setDragRatio] = useState<number | null>(null);

  const waveH = compact ? 22 : 24;
  const count = waveWidth > 0 ? Math.max(1, Math.floor((waveWidth + BAR_GAP) / STEP)) : 0;
  const drawnW = Math.max(0, count * STEP - BAR_GAP);
  const bars = useMemo(
    () => resampleBars(parseWaveform(waveform) ?? placeholderWaveform(), count),
    [waveform, count],
  );

  const total = totalMs ?? durationMs ?? 0;
  const progress = dragRatio ?? (total ? Math.min(1, currentMs / total) : 0);
  const playedBars = progress * count;
  const started = playing || currentMs > 0 || dragRatio !== null;
  const showThumb = !!onSeek && started && drawnW > 0;

  const fg = isOwn ? c.primaryForeground : c.foreground;
  const muted = isOwn ? `${c.primaryForeground}B3` : c.mutedForeground;
  const track = isOwn ? `${c.primaryForeground}55` : `${c.primary}40`;
  const fill = isOwn ? c.primaryForeground : c.primary;

  const shownMs = dragRatio !== null ? dragRatio * total : currentMs;
  const timeText = started
    ? `${formatClock(shownMs)} / ${formatClock(total)}`
    : formatClock(total);

  const ratioAt = (e: GestureResponderEvent) =>
    drawnW > 0 ? Math.min(1, Math.max(0, e.nativeEvent.locationX / drawnW)) : 0;

  const wave = (
    <View
      style={[styles.wave, compact && styles.waveCompact, { height: waveH }]}
      onLayout={(e) => setWaveWidth(e.nativeEvent.layout.width)}
      hitSlop={{ top: 8, bottom: 8 }}
      onStartShouldSetResponder={() => !!onSeek}
      onResponderGrant={(e) => setDragRatio(ratioAt(e))}
      onResponderMove={(e) => setDragRatio(ratioAt(e))}
      onResponderRelease={(e) => {
        const r = ratioAt(e);
        setDragRatio(null);
        onSeek?.(r);
      }}
      onResponderTerminate={() => setDragRatio(null)}
    >
      {/* pointerEvents none: locationX must be measured on the wave itself,
          never on whichever bar the finger happens to land on. */}
      <View pointerEvents="none" style={[styles.bars, { height: waveH }]}>
        {bars.map((v, i) => (
          <View
            key={i}
            style={{
              width: BAR_W,
              marginRight: i < bars.length - 1 ? BAR_GAP : 0,
              height: Math.round(3 + (v / 100) * (waveH - 3)),
              borderRadius: BAR_W / 2,
              backgroundColor: i < playedBars ? fill : track,
            }}
          />
        ))}
      </View>
      {showThumb && (
        <View
          pointerEvents="none"
          style={[
            styles.thumb,
            {
              left: Math.min(drawnW, Math.max(0, progress * drawnW)) - THUMB / 2,
              top: (waveH - THUMB) / 2,
              backgroundColor: fill,
            },
          ]}
        />
      )}
    </View>
  );

  const speedBtn = (
    <Pressable onPress={onSpeed} disabled={!onSpeed} hitSlop={10}>
      <Text style={[styles.speed, { color: onSpeed ? fg : muted }]}>{speed}×</Text>
    </Pressable>
  );

  return (
    <View style={[styles.row, compact && styles.rowCompact]}>
      <Pressable
        onPress={onPlay}
        accessibilityLabel={playing ? t('voice.pause') : t('voice.play')}
        style={[
          styles.playBtn,
          compact && styles.playBtnCompact,
          { backgroundColor: isOwn ? `${c.primaryForeground}33` : `${c.primary}1A` },
        ]}
      >
        <Ionicons
          name={playing ? 'pause' : 'play'}
          size={compact ? 16 : 18}
          color={isOwn ? c.primaryForeground : c.primary}
          style={playing ? undefined : { marginLeft: 2 }}
        />
      </Pressable>
      {compact ? (
        <>
          {wave}
          <Text style={[styles.time, { color: muted }]} numberOfLines={1}>
            {formatClock(started ? shownMs : total)}
          </Text>
          {speedBtn}
        </>
      ) : (
        <View style={styles.mid}>
          {wave}
          <View style={styles.meta}>
            <Text style={[styles.time, { color: muted }]} numberOfLines={1}>
              {timeText}
            </Text>
            {speedBtn}
          </View>
        </View>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    paddingHorizontal: 12,
    paddingVertical: 8,
    width: 250,
  },
  rowCompact: {
    width: undefined,
    flex: 1,
    gap: 8,
    paddingLeft: 4,
    paddingRight: 12,
    paddingVertical: 4,
  },
  playBtn: {
    width: 36,
    height: 36,
    borderRadius: 18,
    alignItems: 'center',
    justifyContent: 'center',
  },
  playBtnCompact: { width: 30, height: 30, borderRadius: 15 },
  mid: { flex: 1, gap: 3 },
  wave: { justifyContent: 'center' },
  waveCompact: { flex: 1 },
  bars: { flexDirection: 'row', alignItems: 'center' },
  thumb: { position: 'absolute', width: THUMB, height: THUMB, borderRadius: THUMB / 2 },
  meta: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  time: { fontSize: 11, fontVariant: ['tabular-nums'] },
  speed: { fontSize: 11, fontWeight: '700', minWidth: 24, textAlign: 'right' },
});
