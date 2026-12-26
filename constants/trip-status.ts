/**
 * Trip status — mirrors `TripStatus` enum in is-fleet-backend/prisma/schema.prisma.
 * Keep in sync if the backend enum changes.
 */

export type TripStatus =
  | 'ASSIGNED'
  | 'ACCEPTED'
  | 'ON_WAY'
  | 'ON_SITE'
  | 'LOADED'
  | 'DELIVERED';

/**
 * What people see and pick as a trip's status. The server keeps one ON_SITE
 * plus `atUnloading` (a new enum value would break apps already installed),
 * so "at loading" and "at unloading" are two stages of that one status.
 * Labels: tripStatus.<stage>; ON_SITE alone reads "at loading".
 */
export type TripStage = TripStatus | 'ON_SITE_UNLOADING';

/** Every stage in the order of the way — the status menus. */
export const TRIP_STAGES: TripStage[] = [
  'ASSIGNED',
  'ACCEPTED',
  'ON_WAY',
  'ON_SITE',
  'LOADED',
  'ON_SITE_UNLOADING',
  'DELIVERED',
];

export function tripStage(trip: { status: TripStatus; atUnloading?: boolean }): TripStage {
  return trip.status === 'ON_SITE' && trip.atUnloading ? 'ON_SITE_UNLOADING' : trip.status;
}

/** A picked stage → the fields the API takes. */
export function stageFields(stage: TripStage): { status: TripStatus; atUnloading: boolean } {
  return stage === 'ON_SITE_UNLOADING'
    ? { status: 'ON_SITE', atUnloading: true }
    : { status: stage, atUnloading: false };
}

// Tailwind ~500/600 palette ported from web TRIP_STATUS_COLORS.
export const TRIP_STATUS_COLORS: Record<TripStage, { bg: string; fg: string; border: string }> = {
  ASSIGNED: { bg: 'rgba(59,130,246,0.12)', fg: '#2563EB', border: 'rgba(59,130,246,0.3)' },
  ACCEPTED: { bg: 'rgba(16,185,129,0.12)', fg: '#059669', border: 'rgba(16,185,129,0.3)' },
  ON_WAY: { bg: 'rgba(234,179,8,0.15)', fg: '#A16207', border: 'rgba(234,179,8,0.35)' },
  ON_SITE: { bg: 'rgba(249,115,22,0.12)', fg: '#C2410C', border: 'rgba(249,115,22,0.3)' },
  ON_SITE_UNLOADING: { bg: 'rgba(249,115,22,0.12)', fg: '#C2410C', border: 'rgba(249,115,22,0.3)' },
  LOADED: { bg: 'rgba(168,85,247,0.12)', fg: '#9333EA', border: 'rgba(168,85,247,0.3)' },
  DELIVERED: { bg: 'rgba(107,114,128,0.12)', fg: '#4B5563', border: 'rgba(107,114,128,0.3)' },
};
