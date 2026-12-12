/** Bundled cue files (kept apart so tests can stub them). */
export const VOICE_CUE_ASSETS = {
  start: require('../assets/sounds/voice-start.wav'),
  // The start cue's two notes in reverse order (G5 then C5), same timbre.
  stop: require('../assets/sounds/voice-stop.wav'),
} as const;
