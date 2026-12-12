import { isAxiosError } from 'axios';

type T = (key: string, opts?: Record<string, unknown>) => string;

/**
 * The text to show for a failed API call — always a string.
 *
 * The backend's error body is not one shape: `message` can be a string, an
 * array (class-validator) or, once the i18n filter has translated it, an
 * object `{ message: string | string[] }`. Rendering that object in <Text>
 * crashed the app on iOS whenever sign-in failed (App Store rejection,
 * 2026-12-12). Untranslated keys ("errors.phoneFormat") go through i18n.
 */
export function apiErrorMessage(err: unknown, fallback: string, t?: T): string {
  if (!isAxiosError(err)) return fallback;
  const text = pickText((err.response?.data as { message?: unknown } | undefined)?.message);
  if (!text) return fallback;
  if (text.startsWith('errors.')) {
    return t ? t(`auth.${text}`, { defaultValue: fallback }) : fallback;
  }
  return text;
}

function pickText(value: unknown, depth = 0): string | null {
  if (typeof value === 'string') return value.trim() || null;
  if (Array.isArray(value)) return pickText(value[0], depth + 1);
  if (value && typeof value === 'object' && depth < 3) {
    return pickText((value as { message?: unknown }).message, depth + 1);
  }
  return null;
}
