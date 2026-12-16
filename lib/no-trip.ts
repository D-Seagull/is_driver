/**
 * Pure helpers for the chat of a truck with no trip in progress: the one-line
 * "Рейсу немає · Останній: …" status and the DM shown under it (with the
 * driver in is-manager, with the truck's manager in is-driver).
 * Kept identical in is-manager/src/lib and is-driver/lib.
 */

/**
 * The truck's most recent finished trip — the newest DELIVERED one by
 * `updatedAt`. A delivered trip is not edited any more, so its `updatedAt`
 * is the moment it was marked delivered (the API has no separate
 * deliveredAt). Null when the truck has never finished a trip.
 */
export function lastFinishedTrip<
  T extends { status: string; updatedAt?: string | null; createdAt?: string | null; deletedAt?: string | null },
>(trips: T[] | undefined | null): T | null {
  let best: T | null = null;
  let bestAt = -Infinity;
  for (const trip of trips ?? []) {
    if (trip.status !== 'DELIVERED' || trip.deletedAt) continue;
    const at = Date.parse(trip.updatedAt || trip.createdAt || '');
    const time = Number.isNaN(at) ? -Infinity : at;
    if (best === null || time > bestAt) {
      best = trip;
      bestAt = time;
    }
  }
  return best;
}

/** "DD.MM" in local time; "DD.MM.YY" when it is not the current year. */
export function formatDayMonth(iso: string | null | undefined, now: Date = new Date()): string {
  if (!iso) return '';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  const dd = String(d.getDate()).padStart(2, '0');
  const mm = String(d.getMonth() + 1).padStart(2, '0');
  if (d.getFullYear() === now.getFullYear()) return `${dd}.${mm}`;
  return `${dd}.${mm}.${String(d.getFullYear()).slice(-2)}`;
}

/** "DE 112, Berlin → ES 112, Madrid" → "DE 112 → ES 112" (as in the web lists). */
export function shortenTripTitle(title: string): string {
  const [from, to] = title.split(' → ');
  const shortFrom = from?.split(',')[0]?.trim() ?? from ?? '';
  const shortTo = to?.split(',')[0]?.trim() ?? to ?? '';
  return to ? `${shortFrom} → ${shortTo}` : shortFrom;
}

/**
 * Who the chat's built-in DM is with — only while no trip chat is shown.
 * Null keeps the old placeholder: a trip is open, nobody to write to, or it
 * would be yourself.
 */
export function noTripDmPeer({
  hasTrip,
  peerId,
  meId,
}: {
  hasTrip: boolean;
  peerId: string | null | undefined;
  meId: string | null | undefined;
}): string | null {
  if (hasTrip || !peerId) return null;
  if (meId && peerId === meId) return null;
  return peerId;
}
