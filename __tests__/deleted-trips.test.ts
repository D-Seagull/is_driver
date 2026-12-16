import { describe, expect, it } from '@jest/globals';
import { lastFinishedTrip } from '../lib/no-trip';

const mk = (id: string, deletedAt: string | null, updatedAt: string) => ({
  id,
  status: 'DELIVERED',
  createdAt: '2026-12-01T00:00:00.000Z',
  updatedAt,
  deletedAt,
});

describe('deleted trips are never live', () => {
  it('lastFinishedTrip ignores a deleted delivered trip', () => {
    const trips = [
      mk('old', null, '2026-11-01T00:00:00.000Z'),
      mk('newer-deleted', '2026-12-06T00:00:00.000Z', '2026-12-05T00:00:00.000Z'),
    ];
    expect(lastFinishedTrip(trips)?.id).toBe('old');
  });
});
