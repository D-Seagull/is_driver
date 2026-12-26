import { describe, expect, it } from '@jest/globals';
import { TRIP_STAGES, stageFields, tripStage } from '../constants/trip-status';

describe("trip stage", () => {
  it("splits ON_SITE by the place, and only ON_SITE", () => {
    expect(tripStage({ status: "ON_SITE" })).toBe("ON_SITE");
    expect(tripStage({ status: "ON_SITE", atUnloading: true })).toBe("ON_SITE_UNLOADING");
    expect(tripStage({ status: "LOADED", atUnloading: true })).toBe("LOADED");
  });

  it("round-trips every stage through the API fields", () => {
    for (const s of TRIP_STAGES) expect(tripStage(stageFields(s))).toBe(s);
  });
});
