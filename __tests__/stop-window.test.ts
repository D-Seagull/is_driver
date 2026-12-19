import { describe, expect, it } from '@jest/globals';
import { formatStopWindow } from '../lib/format';

describe('formatStopWindow', () => {
  it('prints a day window', () => {
    expect(
      formatStopWindow({ windowDate: '2026-12-20', windowStart: '08:00', windowEnd: '16:00' }),
    ).toBe('20.12 · 08:00–16:00');
  });

  it('prints both dates when the window runs overnight', () => {
    expect(
      formatStopWindow({
        windowDate: '2026-12-20',
        windowStart: '18:00',
        windowEnd: '06:00',
        windowEndDate: '2026-12-21',
      }),
    ).toBe('20.12 18:00 – 21.12 06:00');
  });

  it('ignores an end date equal to the start date', () => {
    expect(
      formatStopWindow({
        windowDate: '2026-12-20',
        windowStart: '08:00',
        windowEnd: '10:00',
        windowEndDate: '2026-12-20',
      }),
    ).toBe('20.12 · 08:00–10:00');
  });
});
