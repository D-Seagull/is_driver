/**
 * The InteractionManager stand-in itself, free of react-native so unit tests
 * can load it. `interaction-manager-shim.ts` installs it on the real module.
 *
 * Same surface as the removed API: the callback runs on the next tick (no
 * interaction tracking — nothing in the app relies on it).
 */
type Task = (() => unknown) | { run: () => unknown } | null | undefined;

function runTask(task: Task) {
  if (!task) return;
  if (typeof task === 'function') task();
  else task.run();
}

export const interactionManagerStandIn = {
  runAfterInteractions(task?: Task) {
    let cancelled = false;
    const promise = new Promise<void>((resolve) => {
      setTimeout(() => {
        if (!cancelled) runTask(task);
        resolve();
      }, 0);
    });
    return {
      then: promise.then.bind(promise),
      done: () => undefined,
      cancel: () => {
        cancelled = true;
      },
    };
  },
  createInteractionHandle: () => 0,
  clearInteractionHandle: (_handle: number) => undefined,
  setDeadline: (_deadline: number) => undefined,
};

function hasInteractionManager(target: Record<string, unknown>) {
  try {
    return !!target.InteractionManager;
  } catch {
    // dev build: the getter throws "InteractionManager has been removed"
    return false;
  }
}

/**
 * Puts the stand-in on `target` (the `react-native` module object) unless a
 * working InteractionManager is already there. Returns whether it installed.
 */
export function installInteractionManager(target: Record<string, unknown>): boolean {
  if (hasInteractionManager(target)) return false;
  try {
    Object.defineProperty(target, 'InteractionManager', {
      configurable: true,
      enumerable: true,
      value: interactionManagerStandIn,
    });
    return true;
  } catch (e) {
    console.warn('[interaction-manager-shim] could not install', e);
    return false;
  }
}
