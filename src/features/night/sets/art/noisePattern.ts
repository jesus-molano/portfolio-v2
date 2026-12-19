import { createRandom } from "@/features/hero/scene/world";

const TILE_SIZE = 128;

/**
 * Generates a tileable monochrome grain buffer centered around zero net
 * luminance change: positive grain samples draw white at alpha proportional
 * to amplitude, negative samples draw black. Returning raw RGBA bytes lets
 * pure unit tests verify distribution without a DOM canvas.
 */
export function buildGrainTile(size = TILE_SIZE, seed = 4099): Uint8ClampedArray {
  const random = createRandom(seed);
  const data = new Uint8ClampedArray(size * size * 4);
  for (let i = 0; i < data.length; i += 4) {
    const delta = random() * 2 - 1;
    const tone = delta >= 0 ? 255 : 0;
    data[i] = tone;
    data[i + 1] = tone;
    data[i + 2] = tone;
    data[i + 3] = Math.round(Math.abs(delta) * 255);
  }
  return data;
}

const cachedPatterns = new WeakMap<CanvasRenderingContext2D, CanvasPattern | null>();
let cachedTile: HTMLCanvasElement | null = null;

function getGrainTile(): HTMLCanvasElement | null {
  if (typeof document === "undefined") return null;
  if (cachedTile) return cachedTile;
  const canvas = document.createElement("canvas");
  canvas.width = TILE_SIZE;
  canvas.height = TILE_SIZE;
  const ctx = canvas.getContext("2d");
  if (!ctx) return null;
  const bytes = buildGrainTile(TILE_SIZE);
  const image = ctx.createImageData(TILE_SIZE, TILE_SIZE);
  image.data.set(bytes);
  ctx.putImageData(image, 0, 0);
  cachedTile = canvas;
  return canvas;
}

/**
 * Composites cached monochrome grain over (x, y, w, h) without getImageData
 * readback. Uses `source-atop` so transparent pixels (alpha 0) on torn
 * posters stay completely transparent instead of turning grey.
 */
export function applyGrainPattern(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  random: () => number,
  alpha: number,
): void {
  if (w <= 0 || h <= 0 || alpha <= 0) return;
  let pattern = cachedPatterns.get(ctx);
  if (pattern === undefined) {
    const tile = getGrainTile();
    pattern = tile ? ctx.createPattern(tile, "repeat") : null;
    cachedPatterns.set(ctx, pattern);
  }
  if (!pattern) return;
  const ox = Math.floor(random() * TILE_SIZE);
  const oy = Math.floor(random() * TILE_SIZE);
  ctx.save();
  ctx.globalCompositeOperation = "source-atop";
  ctx.globalAlpha = Math.min(1, alpha);
  ctx.translate(-ox, -oy);
  ctx.fillStyle = pattern;
  ctx.fillRect(x + ox, y + oy, w, h);
  ctx.restore();
}
