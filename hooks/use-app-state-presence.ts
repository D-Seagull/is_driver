import { useEffect } from 'react';
import { AppState, AppStateStatus } from 'react-native';

import { ensureSocketAlive, getSocket, probeSocketLiveness } from '@/lib/socket';

/**
 * Tracks foreground/background and tells the server, so it knows when to
 * fall through to push notifications. The socket itself can survive a few
 * seconds of background on iOS, which would otherwise look "online".
 */
export function useAppStatePresence() {
  useEffect(() => {
    // Коли пішли у фон — щоб на поверненні знати, чи фон був довгим.
    let backgroundedAt = 0;

    const emit = (state: string | null | undefined) => {
      const sock = getSocket();
      if (state === 'active') {
        // Після ДОВГОГО фону мобільний сокет часто «замерзає» (connected===true,
        // але транспорт мертвий) і сам не оживає — форсуємо свіжий реконект, щоб
        // presence-точки й live-події (tripUpdated, статуси) повернулись до життя.
        const longBg = backgroundedAt > 0 && Date.now() - backgroundedAt > 20_000;
        backgroundedAt = 0;
        if (!sock.connected) {
          sock.connect();
        } else if (longBg) {
          sock.disconnect();
          sock.connect();
        } else {
          sock.emit('appActive', { pulse: true });
          // Short background (a quick lock) — the socket may still be a
          // zombie. Probe it now (it also re-asks presence) instead of waiting
          // up to a minute for the watchdog.
          probeSocketLiveness();
        }
      } else {
        backgroundedAt = Date.now();
        if (sock.connected) sock.emit('appBackground');
      }
    };

    // Emit current state immediately so the server knows we're foreground
    // right after mount.
    emit(AppState.currentState);

    const sub = AppState.addEventListener('change', emit);

    // Foreground watchdog — a socket can freeze WITHOUT any app-state change
    // (left open on a desk, brief network drop). While foregrounded, poll the
    // socket's liveness and force a reconnect if the packet stream went quiet,
    // so realtime never silently dies until a manual reload.
    let watchdog: ReturnType<typeof setInterval> | null = null;
    const startWatchdog = () => {
      if (watchdog) return;
      watchdog = setInterval(() => {
        if (AppState.currentState !== 'active') return;
        ensureSocketAlive();
        // Foreground pulse: the server counts the phone as "on screen" (and
        // holds back chat pushes) only while these keep coming, so a lost
        // appBackground — phone locked mid-send — can't mute pushes for good.
        const sock = getSocket();
        if (sock.connected) sock.emit('appActive', { pulse: true });
      }, 15_000);
    };
    const stopWatchdog = () => {
      if (watchdog) {
        clearInterval(watchdog);
        watchdog = null;
      }
    };
    const onAppStateWatch = (state: AppStateStatus) => {
      if (state === 'active') startWatchdog();
      else stopWatchdog();
    };
    if (AppState.currentState === 'active') startWatchdog();
    const watchSub = AppState.addEventListener('change', onAppStateWatch);

    // Also flip to active whenever the socket (re)connects — the server's
    // per-socket flag resets to true on connect, but if we reconnected while
    // backgrounded we want to be honest.
    const sock = getSocket();
    const onConnect = () => emit(AppState.currentState);
    sock.on('connect', onConnect);

    return () => {
      sub.remove();
      watchSub.remove();
      stopWatchdog();
      sock.off('connect', onConnect);
    };
  }, []);
}
