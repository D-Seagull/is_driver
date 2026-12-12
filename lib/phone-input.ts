/**
 * The login phone field, as people actually fill it.
 *
 * App Store review pasted the full demo number over the prefilled "+48" and
 * got "+48+48500000000" → the backend said 400 and the app died on the error
 * path (2026-12-12). The field now keeps itself clean while typing/pasting
 * and the number is checked here before anything is sent.
 */

/** Digits and one leading "+". A later "+" starts the real number (paste). */
export function cleanPhoneInput(text: string): string {
  const kept = text.replace(/[^\d+]/g, '');
  const fromLastPlus = kept.slice(Math.max(0, kept.lastIndexOf('+')));
  // "+" only at the very start.
  return fromLastPlus.startsWith('+')
    ? `+${fromLastPlus.slice(1).replace(/\+/g, '')}`
    : fromLastPlus.replace(/\+/g, '');
}

/** Same rule as the backend DTO: optional "+", then 8–16 digits. */
export function isValidPhone(phone: string): boolean {
  return /^\+?\d{8,16}$/.test(phone);
}
