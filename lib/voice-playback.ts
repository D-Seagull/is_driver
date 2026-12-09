/** What rewinding needs from an expo-audio player. */
export interface RewindablePlayer {
  pause(): void;
  seekTo(seconds: number): unknown;
}

/**
 * Played to the end → back to the start, ready to play again — paused
 * first: on Android the player stays in "play" after the end, so a bare
 * seekTo(0) started the message over (it looped).
 */
export function rewindAfterFinish(player: RewindablePlayer): void {
  player.pause();
  void player.seekTo(0);
}
