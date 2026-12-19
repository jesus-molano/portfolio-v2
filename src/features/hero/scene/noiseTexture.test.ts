import { LinearFilter, NoColorSpace, RepeatWrapping } from "three";
import { describe, expect, it } from "vitest";
import { createNoiseTexture, NOISE_SIZE, noiseBytes } from "./noiseTexture";

describe("noiseTexture", () => {
  it("produces deterministic 256×256 RGBA bytes with balanced channel means", () => {
    const bytes = noiseBytes();
    expect(bytes.length).toBe(NOISE_SIZE * NOISE_SIZE * 4);
    expect(noiseBytes()).toBe(bytes);

    const pixels = NOISE_SIZE * NOISE_SIZE;
    for (let ch = 0; ch < 4; ch += 1) {
      let sum = 0;
      for (let p = 0; p < pixels; p += 1) sum += bytes[p * 4 + ch];
      const mean = sum / pixels;
      expect(Math.abs(mean - 127.5)).toBeLessThanOrEqual(6);
    }
  });

  it("wraps G/B/A exactly on X at 32/64/128 while R stays non-periodic below 256", () => {
    const bytes = noiseBytes();
    const at = (x: number, y: number, ch: number) => bytes[(y * NOISE_SIZE + x) * 4 + ch];

    let rDiff32 = 0;
    let rDiff64 = 0;
    let rDiff128 = 0;
    for (let y = 0; y < NOISE_SIZE; y += 1) {
      for (let x = 0; x < NOISE_SIZE; x += 1) {
        expect(at(x, y, 1)).toBe(at((x + 32) & 255, y, 1));
        expect(at(x, y, 2)).toBe(at((x + 64) & 255, y, 2));
        expect(at(x, y, 3)).toBe(at((x + 128) & 255, y, 3));
        if (at(x, y, 0) !== at((x + 32) & 255, y, 0)) rDiff32 += 1;
        if (at(x, y, 0) !== at((x + 64) & 255, y, 0)) rDiff64 += 1;
        if (at(x, y, 0) !== at((x + 128) & 255, y, 0)) rDiff128 += 1;
      }
    }
    expect(rDiff32).toBeGreaterThan(0);
    expect(rDiff64).toBeGreaterThan(0);
    expect(rDiff128).toBeGreaterThan(0);
  });

  it("returns distinct DataTexture handles sharing the immutable byte buffer", () => {
    const a = createNoiseTexture();
    const b = createNoiseTexture();
    expect(a).not.toBe(b);
    expect(a.image.data).toBe(b.image.data);
    expect(a.image.data).toBe(noiseBytes());
    expect(a.wrapS).toBe(RepeatWrapping);
    expect(a.wrapT).toBe(RepeatWrapping);
    expect(a.minFilter).toBe(LinearFilter);
    expect(a.magFilter).toBe(LinearFilter);
    expect(a.generateMipmaps).toBe(false);
    expect(a.colorSpace).toBe(NoColorSpace);
    a.dispose();
    b.dispose();
  });
});
