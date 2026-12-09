import { afterEach, beforeEach, describe, expect, it, jest } from '@jest/globals';

import {
  installInteractionManager,
  interactionManagerStandIn,
} from '@/lib/interaction-manager-polyfill';

// RN 0.88 dropped InteractionManager; rn-emoji-keyboard 1.7 still calls
// InteractionManager.runAfterInteractions → crash opening the emoji picker.
describe('InteractionManager shim', () => {
  beforeEach(() => {
    jest.useFakeTimers();
  });
  afterEach(() => {
    jest.useRealTimers();
  });

  it('installs on a release-like module (export missing)', () => {
    const rn: Record<string, unknown> = {};
    expect(installInteractionManager(rn)).toBe(true);
    expect(rn.InteractionManager).toBe(interactionManagerStandIn);
  });

  it('replaces the dev getter that throws "has been removed"', () => {
    const rn: Record<string, unknown> = {};
    Object.defineProperty(rn, 'InteractionManager', {
      configurable: true,
      get() {
        throw new Error('InteractionManager has been removed from react-native core.');
      },
    });
    expect(installInteractionManager(rn)).toBe(true);
    expect(() => rn.InteractionManager).not.toThrow();
    expect(rn.InteractionManager).toBe(interactionManagerStandIn);
  });

  it('leaves a working InteractionManager alone', () => {
    const real = { runAfterInteractions: () => undefined };
    const rn: Record<string, unknown> = { InteractionManager: real };
    expect(installInteractionManager(rn)).toBe(false);
    expect(rn.InteractionManager).toBe(real);
  });

  it('runAfterInteractions runs a function or { run } task on the next tick', async () => {
    const fn = jest.fn();
    const run = jest.fn();
    const a = interactionManagerStandIn.runAfterInteractions(fn);
    const b = interactionManagerStandIn.runAfterInteractions({ run });
    expect(fn).not.toHaveBeenCalled();
    jest.runAllTimers();
    await a;
    await b;
    expect(fn).toHaveBeenCalledTimes(1);
    expect(run).toHaveBeenCalledTimes(1);
  });

  it('cancel() stops a pending task, and an empty task is fine', async () => {
    const fn = jest.fn();
    const handle = interactionManagerStandIn.runAfterInteractions(fn);
    handle.cancel();
    const empty = interactionManagerStandIn.runAfterInteractions();
    jest.runAllTimers();
    await handle;
    await empty;
    expect(fn).not.toHaveBeenCalled();
  });

  it('keeps the rest of the old surface callable', () => {
    expect(interactionManagerStandIn.createInteractionHandle()).toBe(0);
    expect(() => interactionManagerStandIn.clearInteractionHandle(0)).not.toThrow();
    expect(() => interactionManagerStandIn.setDeadline(10)).not.toThrow();
  });
});
