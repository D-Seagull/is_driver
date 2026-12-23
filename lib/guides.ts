import { WEB_URL } from '@/lib/config';
import type { AppLocale } from '@/lib/i18n';

/** Driver guide languages, in display order, with their native names. */
export const GUIDES: { locale: AppLocale; label: string }[] = [
  { locale: 'uk', label: 'Українська' },
  { locale: 'en', label: 'English' },
  { locale: 'pl', label: 'Polski' },
  { locale: 'lt', label: 'Lietuvių' },
  { locale: 'ru', label: 'Русский' },
];

/** The guide in the app's language first; English when there is none. */
export function splitGuides(language: string) {
  const own =
    GUIDES.find((g) => g.locale === language) ??
    GUIDES.find((g) => g.locale === 'en')!;
  return { own, others: GUIDES.filter((g) => g !== own) };
}

/**
 * The PDFs live in the web app's `public/guides`, so a corrected guide needs a
 * web deploy, not an app release. The id carries the day: Android keeps opened
 * files in the cache by id, and a fixed one would show the old guide forever.
 */
export function guideDoc(locale: AppLocale, now = new Date()) {
  const day = [now.getFullYear(), now.getMonth() + 1, now.getDate()].join('-');
  return {
    id: `guide-${day}`,
    signedUrl: `${WEB_URL}/guides/is-driver-${locale}.pdf`,
    fileName: `is-driver-${locale}.pdf`,
  };
}
