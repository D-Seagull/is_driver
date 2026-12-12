import { describe, it, expect } from '@jest/globals';

import { cleanPhoneInput, isValidPhone } from '@/lib/phone-input';

describe('login phone field', () => {
  it.each([
    ['+48+48500000000', '+48500000000'], // pasted over the prefilled +48
    ['+48+48 500 000 000', '+48500000000'],
    ['+48 500-000 (000)', '+48500000000'],
    ['+48500000000', '+48500000000'],
    ['48500000000', '48500000000'],
    ['+48abc', '+48'],
    ['', ''],
  ])('%p → %p', (input, out) => {
    expect(cleanPhoneInput(input)).toBe(out);
  });

  it('validates like the backend', () => {
    expect(isValidPhone('+48500000000')).toBe(true);
    expect(isValidPhone('+48')).toBe(false);
    expect(isValidPhone('+48+48500000000')).toBe(false);
    expect(isValidPhone('+12345678901234567')).toBe(false);
  });
});
