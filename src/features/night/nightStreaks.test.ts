import { describe, expect, it } from "vitest";
import { SETS } from "./sets/registry";
import { WET_ROAD_LIGHTS } from "./shaders/wetRoad";

describe("night street streaks", () => {
  it("never defines more wet-road streaks than WET_ROAD_LIGHTS supports", () => {
    for (const [index, set] of SETS.entries()) {
      expect(set.streaks.length, `set ${index}`).toBeLessThanOrEqual(WET_ROAD_LIGHTS);
    }
  });
});
