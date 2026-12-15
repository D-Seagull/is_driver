import { describe, expect, it } from '@jest/globals';
import {
  formatDayMonth,
  lastFinishedTrip,
  noTripDmPeer,
  shortenTripTitle,
} from "@/lib/no-trip";

const trip = (id: string, status: string, updatedAt: string) => ({
  id,
  status,
  updatedAt,
  createdAt: "2026-01-01T00:00:00.000Z",
});

describe("lastFinishedTrip", () => {
  it("picks the most recently delivered trip", () => {
    const trips = [
      trip("a", "DELIVERED", "2026-11-20T10:00:00.000Z"),
      trip("b", "DELIVERED", "2026-12-01T08:00:00.000Z"),
      trip("c", "DELIVERED", "2026-11-28T08:00:00.000Z"),
    ];
    expect(lastFinishedTrip(trips)?.id).toBe("b");
  });

  it("ignores trips that are not finished", () => {
    const trips = [
      trip("open", "ON_WAY", "2026-12-10T08:00:00.000Z"),
      trip("done", "DELIVERED", "2026-12-01T08:00:00.000Z"),
    ];
    expect(lastFinishedTrip(trips)?.id).toBe("done");
  });

  it("is null without any finished trip", () => {
    expect(lastFinishedTrip([])).toBeNull();
    expect(lastFinishedTrip(undefined)).toBeNull();
    expect(lastFinishedTrip([trip("x", "ASSIGNED", "2026-12-01")])).toBeNull();
  });
});

describe("formatDayMonth", () => {
  const now = new Date(2026, 11, 15);
  it("shows day.month within the current year", () => {
    expect(formatDayMonth(new Date(2026, 11, 1, 12).toISOString(), now)).toBe(
      "01.12",
    );
  });
  it("adds the year for an older date", () => {
    expect(formatDayMonth(new Date(2025, 2, 9, 12).toISOString(), now)).toBe(
      "09.03.25",
    );
  });
  it("is empty for a broken date", () => {
    expect(formatDayMonth("not a date", now)).toBe("");
  });
});

describe("noTripDmPeer", () => {
  it("returns the peer when no trip chat is shown", () => {
    expect(noTripDmPeer({ hasTrip: false, peerId: "d1", meId: "m1" })).toBe(
      "d1",
    );
  });
  it("keeps the trip chat when a trip is shown", () => {
    expect(
      noTripDmPeer({ hasTrip: true, peerId: "d1", meId: "m1" }),
    ).toBeNull();
  });
  it("has nobody to write to without a peer", () => {
    expect(noTripDmPeer({ hasTrip: false, peerId: null, meId: "m1" })).toBeNull();
    expect(
      noTripDmPeer({ hasTrip: false, peerId: undefined, meId: "m1" }),
    ).toBeNull();
  });
  it("never opens a DM with yourself", () => {
    expect(noTripDmPeer({ hasTrip: false, peerId: "m1", meId: "m1" })).toBeNull();
  });
});

describe("shortenTripTitle", () => {
  it("keeps only the postcodes of both ends", () => {
    expect(shortenTripTitle("DE 112, Berlin → ES 112, Madrid")).toBe(
      "DE 112 → ES 112",
    );
  });
  it("copes with a one-ended title", () => {
    expect(shortenTripTitle("DE 112, Berlin")).toBe("DE 112");
  });
});
