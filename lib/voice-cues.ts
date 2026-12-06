import { createAudioPlayer, type AudioPlayer } from 'expo-audio';

import { VOICE_CUE_ASSETS } from './voice-cue-assets';

/**
 * Cues for the hold-to-record mic: "pip-pip" when the recording starts, the
 * same two tones in REVERSE when the finger is lifted. Plain bundled assets
 * (`require`), so they ship over the air.
 *
 * One preloaded player per cue, rewound with seekTo(0) before each play.
 * The audio mode is left alone on purpose: the start cue plays before the
 * recorder switches the iOS session to record mode (which reroutes sound),
 * the stop cue after it is switched back — so neither lands in the take.
 */

/** Length of the cue (0.19 s) plus a little slack; recording waits this long. */
export const VOICE_CUE_MS = 210;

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
export async function playVoiceStartCue(): Promise<void> {
  await play('start');
  await new Promise<void>((resolve) => setTimeout(resolve, VOICE_CUE_MS));
}

/** Fire-and-forget end cue (the reversed start cue). */
export function playVoiceStopCue() {
  void play('stop');
}
