import { afterEach, beforeEach, describe, expect, it, jest } from '@jest/globals';

import { playVoiceStartCue, playVoiceStopCue, VOICE_CUE_MS } from '@/lib/voice-cues';

const seekTo = jest.fn<(seconds: number) => Promise<void>>(() => Promise.resolve());
const play = jest.fn();
const createAudioPlayer = jest.fn((_asset?: unknown) => ({ seekTo, play }));

jest.mock('expo-audio', () => ({
  createAudioPlayer: (a: unknown) => mockCreate(a),
}));
const mockCreate = (a: unknown) => createAudioPlayer(a);

describe('voice cues', () => {
  beforeEach(() => {
    jest.useFakeTimers();
    seekTo.mockClear();
    play.mockClear();
  });
  afterEach(() => {
    jest.useRealTimers();
  });

  it('start cue plays and resolves only after the cue length', async () => {
    let done = false;
    const p = playVoiceStartCue().then(() => {
      done = true;
    });
    await Promise.resolve();
    await Promise.resolve();
    expect(play).toHaveBeenCalledTimes(1);
    jest.advanceTimersByTime(VOICE_CUE_MS - 1);
    await Promise.resolve();
    expect(done).toBe(false);
    jest.advanceTimersByTime(1);
    await p;
    expect(done).toBe(true);
  });

  it('rewinds before every play and reuses one player per cue', async () => {
    playVoiceStopCue();
    await Promise.resolve();
    await Promise.resolve();
    playVoiceStopCue();
    await Promise.resolve();
    await Promise.resolve();
    expect(seekTo).toHaveBeenCalledWith(0);
    expect(play).toHaveBeenCalledTimes(2);
    // start + stop at most
    expect(createAudioPlayer.mock.calls.length).toBeLessThanOrEqual(2);
  });

  it('keeps the recording flow alive when the player throws', async () => {
    seekTo.mockRejectedValueOnce(new Error('boom'));
    const warn = jest.spyOn(console, 'warn').mockImplementation(() => undefined);
    const p = playVoiceStartCue();
    await Promise.resolve();
    await Promise.resolve();
    jest.advanceTimersByTime(VOICE_CUE_MS);
    await expect(p).resolves.toBeUndefined();
    warn.mockRestore();
  });
});
