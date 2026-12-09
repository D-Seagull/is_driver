import { createAudioPlayer, type AudioPlayer } from 'expo-audio';

import { VOICE_CUE_ASSETS } from './voice-cue-assets';

/**
 * Cues for the hold-to-record mic: two soft marimba notes when the recording
 * starts, the same notes in REVERSE when the finger is lifted. Each file opens
 * with 60 ms of silence: iOS drops the first sound while it wakes the audio
 * session, so the cue used to start halfway through. Plain bundled assets
 * (`require`), so they ship over the air.
 *
 * One preloaded player per cue: paused, rewound with seekTo(0), played. The
 * pause matters on Android, where a player stays in "play" after it ends
 * (same as the voice-message loop bug) — rewinding it then raced play().
 * The recorder prepares the mic and switches the iOS session to record
 * mode BEFORE the start cue (record mode still plays through the speaker),
 * then records only once the cue has finished; the stop cue plays after
 * the session is switched back — so neither lands in the take.
 */

/**
 * The start cue is waited out by the player's own "finished" event, NOT a
 * fixed timer. A fixed 240 ms (the file's length) counted from the play()
 * call, but on iOS sound starts only once the session wakes up — so the
 * timer ran out mid-cue, the recorder switched the session to record mode
 * and chopped the tail off. This is only the safety net if no event comes.
 */
export const VOICE_CUE_MAX_MS = 1000;
/** After the cue ends: let the last audio buffer drain before record mode. */
export const VOICE_CUE_TAIL_MS = 20;

type Cue = 'start' | 'stop';
const players: Partial<Record<Cue, AudioPlayer>> = {};

function getPlayer(cue: Cue): AudioPlayer | null {
  const existing = players[cue];
  if (existing) return existing;
  try {
    const p = createAudioPlayer(VOICE_CUE_ASSETS[cue]);
    players[cue] = p;
    return p;
  } catch (e) {
    console.warn(`[voice-cue] ${cue} player failed`, e);
    return null;
  }
}

async function play(cue: Cue) {
  try {
    const p = getPlayer(cue);
    if (!p) return;
    p.pause();
    await p.seekTo(0);
    p.play();
  } catch (e) {
    console.warn(`[voice-cue] play ${cue} failed`, e);
  }
}

/** Preloads both players so the first hold has no extra delay. */
export function preloadVoiceCues() {
  getPlayer('start');
  getPlayer('stop');
}

/** Plays the start cue; resolves once it has finished (recording may begin). */
export function playVoiceStartCue(): Promise<void> {
  return new Promise<void>((resolve) => {
    let settled = false;
    let sub: { remove: () => void } | undefined;
    const done = () => {
      if (settled) return;
      settled = true;
      clearTimeout(fallback);
      sub?.remove();
      setTimeout(resolve, VOICE_CUE_TAIL_MS);
    };
    const fallback = setTimeout(done, VOICE_CUE_MAX_MS);
    const p = getPlayer('start');
    if (!p) {
      done();
      return;
    }
    try {
      sub = p.addListener('playbackStatusUpdate', (s) => {
        if (s.didJustFinish) done();
      });
    } catch {
      // No events from this player: the fallback still ends the wait.
    }
    try {
      p.pause();
    } catch {
      // nothing to pause
    }
    p.seekTo(0)
      .then(() => p.play())
      .catch((e) => {
        console.warn('[voice-cue] play start failed', e);
        done();
      });
  });
}

/** Fire-and-forget end cue (the reversed start cue). */
export function playVoiceStopCue() {
  void play('stop');
}
