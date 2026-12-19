import { DataTexture, LinearFilter, NoColorSpace, RepeatWrapping, RGBAFormat } from "three";

export const NOISE_SIZE = 256;

let sharedBytes: Uint8Array | null = null;

function hashByte(x: number, y: number, seed: number): number {
  let h = (Math.imul(x, 374761393) + Math.imul(y, 668265263) + Math.imul(seed, 1442695041)) | 0;
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 24) & 255;
}

/**
 * Deterministic 256×256 RGBA value-noise bytes shared across textures.
 * R wraps at 256 (open noise, wet road, period >= 256); G/B/A wrap on X at
 * 32/64/128 so the horizon cumulus cylinder has seamless octaves in 1 tap.
 */
export function noiseBytes(): Uint8Array {
  if (sharedBytes) return sharedBytes;
  const data = new Uint8Array(NOISE_SIZE * NOISE_SIZE * 4);
  for (let y = 0; y < NOISE_SIZE; y += 1) {
    const ym = y & 255;
    for (let x = 0; x < NOISE_SIZE; x += 1) {
      const i = (y * NOISE_SIZE + x) * 4;
      data[i] = hashByte(x & 255, ym, 1);
      data[i + 1] = hashByte(x & 31, ym, 2);
      data[i + 2] = hashByte(x & 63, ym, 3);
      data[i + 3] = hashByte(x & 127, ym, 4);
    }
  }
  sharedBytes = data;
  return data;
}

/**
 * Creates an owned DataTexture handle over the shared immutable noise bytes.
 * Each caller disposes its own handle so unmounting NightScene never disposes
 * a texture held by the Hero scene.
 */
export function createNoiseTexture(): DataTexture {
  const texture = new DataTexture(noiseBytes(), NOISE_SIZE, NOISE_SIZE, RGBAFormat);
  texture.wrapS = RepeatWrapping;
  texture.wrapT = RepeatWrapping;
  texture.minFilter = LinearFilter;
  texture.magFilter = LinearFilter;
  texture.generateMipmaps = false;
  texture.colorSpace = NoColorSpace;
  texture.needsUpdate = true;
  return texture;
}
