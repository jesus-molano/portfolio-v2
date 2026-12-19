import { describe, expect, it } from "vitest";
import { buildGrainTile } from "./noisePattern";

describe("buildGrainTile", () => {
  it("is deterministic for a given seed", () => {
    expect(buildGrainTile(16, 42)).toEqual(buildGrainTile(16, 42));
  });

  it("produces balanced white and black monochrome pixels centered near zero", () => {
    const data = buildGrainTile(64, 4099);
    let whiteCount = 0;
    let blackCount = 0;
    let signedSum = 0;
    const pixels = data.length / 4;
    for (let i = 0; i < data.length; i += 4) {
      expect(data[i]).toBe(data[i + 1]);
      expect(data[i + 1]).toBe(data[i + 2]);
      expect(data[i] === 0 || data[i] === 255).toBe(true);
      if (data[i] === 255) {
        whiteCount += 1;
        signedSum += data[i + 3];
      } else {
        blackCount += 1;
        signedSum -= data[i + 3];
      }
    }
    expect(whiteCount).toBeGreaterThan(pixels * 0.42);
    expect(blackCount).toBeGreaterThan(pixels * 0.42);
    expect(Math.abs(signedSum / pixels)).toBeLessThan(12);
  });
});
