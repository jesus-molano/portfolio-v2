import { describe, expect, it } from "vitest";
import { BLADE, DYING_RAY, DYING_RAY_BOX, dyingRayPlane, HUB, RAYS, silhouetteBandAlpha } from "./pwc";

describe("pwc silhouetteBandAlpha", () => {
  it("computes zero distance inside the shape and exact distance outside", () => {
    const w = 21;
    const h = 21;
    const alpha = new Uint8Array(w * h);
    // Filled square [7..13, 7..13]
    for (let y = 7; y <= 13; y += 1) {
      for (let x = 7; x <= 13; x += 1) alpha[y * w + x] = 255;
    }
    const { outer, inner } = silhouetteBandAlpha(alpha, w, h);
    // Center is deep inside: distToInside = 0, distToOutside = 4^2 = 16
    expect(outer[10 * w + 10]).toBe(0);
    expect(inner[10 * w + 10]).toBe(16);
    // 3 px outside the right edge: distToInside = 3^2 = 9, distToOutside = 0
    expect(outer[10 * w + 16]).toBe(9);
    expect(inner[10 * w + 16]).toBe(0);
    // Interior overlap region has no boundary stroke (distance to outside > 2)
    expect(Math.sqrt(inner[10 * w + 10])).toBeGreaterThan(3);
  });
});

describe("DYING_RAY_BOX and dyingRayPlane", () => {
  it("covers the dying ray endpoints within BLADE bounds and shrinks texture area by >90%", () => {
    const [angle] = RAYS[DYING_RAY];
    for (const r of [70, 300]) {
      const ex = HUB.x + Math.sin(angle) * r;
      const ey = HUB.y - Math.cos(angle) * r;
      expect(ex).toBeGreaterThan(DYING_RAY_BOX.x);
      expect(ex).toBeLessThan(DYING_RAY_BOX.x + DYING_RAY_BOX.w);
      expect(ey).toBeGreaterThan(DYING_RAY_BOX.y);
      expect(ey).toBeLessThan(DYING_RAY_BOX.y + DYING_RAY_BOX.h);
    }
    expect(DYING_RAY_BOX.x).toBeGreaterThanOrEqual(0);
    expect(DYING_RAY_BOX.y).toBeGreaterThanOrEqual(0);
    expect(DYING_RAY_BOX.x + DYING_RAY_BOX.w).toBeLessThanOrEqual(BLADE.w);
    expect(DYING_RAY_BOX.y + DYING_RAY_BOX.h).toBeLessThanOrEqual(BLADE.h);
    expect((DYING_RAY_BOX.w * DYING_RAY_BOX.h) / (BLADE.w * BLADE.h)).toBeLessThan(0.1);
  });

  it("maps DYING_RAY_BOX proportionally inside PLANE coordinates", () => {
    const plane = { w: 3.4, h: 20 };
    const rect = dyingRayPlane(plane);
    expect(rect.w).toBeCloseTo((DYING_RAY_BOX.w / BLADE.w) * plane.w, 6);
    expect(rect.h).toBeCloseTo((DYING_RAY_BOX.h / BLADE.h) * plane.h, 6);
    expect(rect.x - rect.w / 2).toBeGreaterThanOrEqual(-plane.w / 2 - 1e-6);
    expect(rect.x + rect.w / 2).toBeLessThanOrEqual(plane.w / 2 + 1e-6);
    expect(rect.y - rect.h / 2).toBeGreaterThanOrEqual(-plane.h / 2 - 1e-6);
    expect(rect.y + rect.h / 2).toBeLessThanOrEqual(plane.h / 2 + 1e-6);
  });
});
