import { afterEach, describe, expect, it, jest } from '@jest/globals';

import { rewindAfterFinish } from '@/lib/voice-playback';

// Android (expo-audio 58): after didJustFinish the player stays in "play",
// so a bare seekTo(0) started the voice message over — it looped.
describe('rewindAfterFinish', () => {
  afterEach(() => {
    jest.restoreAllMocks();
  });

  it('pauses BEFORE seeking back to 0', () => {
    const calls: string[] = [];
    const player = {
      pause: jest.fn(() => {
        calls.push('pause');
      }),
      seekTo: jest.fn((s: number) => {
        calls.push(`seekTo(${s})`);
        return Promise.resolve();
      }),
    };
    rewindAfterFinish(player);
    expect(calls).toEqual(['pause', 'seekTo(0)']);
    expect(player.pause).toHaveBeenCalledTimes(1);
    expect(player.seekTo).toHaveBeenCalledTimes(1);
  });

  it('never calls play()', () => {
    const play = jest.fn();
    rewindAfterFinish({ pause: () => undefined, seekTo: () => Promise.resolve(), play } as never);
    expect(play).not.toHaveBeenCalled();
  });
});
