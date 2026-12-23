import { describe, expect, it, jest } from '@jest/globals';

import { GUIDES, guideDoc, splitGuides } from '@/lib/guides';

jest.mock('@/lib/config', () => ({ WEB_URL: 'https://web.test' }));

describe('driver guides', () => {
  it("puts the app's language first and lists the rest once", () => {
    const { own, others } = splitGuides('pl');
    expect(own.locale).toBe('pl');
    expect(others.map((g) => g.locale)).toEqual(['uk', 'en', 'lt', 'ru']);
    expect(others).toHaveLength(GUIDES.length - 1);
  });

  it('falls back to English', () => {
    expect(splitGuides('de').own.locale).toBe('en');
  });

  it('builds the PDF address and a cache id that changes daily', () => {
    const a = guideDoc('uk', new Date(2026, 11, 23));
    const b = guideDoc('uk', new Date(2026, 11, 24));
    expect(a.signedUrl).toBe('https://web.test/guides/is-driver-uk.pdf');
    expect(a.id).not.toBe(b.id);
  });
});
