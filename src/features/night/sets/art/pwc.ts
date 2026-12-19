import { createRandom } from "@/features/hero/scene/world";
import { fonts, makeCanvas } from "../../artCanvas";
import { withInkCentred } from "./ink";

/**
 * PwC's blade sign: deep-violet enamel, a cyan double border tube, P, W and
 * C stacked in pink outline neon (our type, never the firm's mark), each
 * tube with a white-hot core, and a stepped deco crown with a sunburst fan.
 * One ray is dying: it is drawn dim here, with orange electrode ends, and
 * struck by its own overlay (PwcSet) when the board is armed.
 */
export const BLADE = { w: 440, h: 2600, metresW: 3.4, metresH: 20 } as const;

const PINK = "#ff5fb4";
const CYAN = "#3be8ff";
const SODIUM = "#ffc46b";
const ENAMEL = "#1c0d33";

function tube(ctx: CanvasRenderingContext2D, color: string, width: number, path: () => void) {
  ctx.save();
  ctx.lineJoin = "round";
  ctx.lineCap = "round";
  ctx.strokeStyle = color;
  ctx.shadowColor = color;
  ctx.shadowBlur = width * 3;
  ctx.lineWidth = width;
  path();
  ctx.stroke();
  ctx.shadowBlur = 0;
  ctx.strokeStyle = "rgba(255, 245, 250, 0.9)";
  ctx.lineWidth = width * 0.38;
  path();
  ctx.stroke();
  ctx.restore();
}

const EDT_INF = 1e12;

/** 1D exact squared Euclidean distance transform (Felzenszwalb-Huttenlocher). */
function edt1d(f: Float32Array, n: number, v: Int32Array, z: Float32Array, d: Float32Array) {
  let k = 0;
  v[0] = 0;
  z[0] = -EDT_INF;
  z[1] = EDT_INF;
  for (let q = 1; q < n; q += 1) {
    let s = (f[q] + q * q - (f[v[k]] + v[k] * v[k])) / (2 * q - 2 * v[k]);
    while (s <= z[k]) {
      k -= 1;
      s = (f[q] + q * q - (f[v[k]] + v[k] * v[k])) / (2 * q - 2 * v[k]);
    }
    k += 1;
    v[k] = q;
    z[k] = s;
    z[k + 1] = EDT_INF;
  }
  k = 0;
  for (let q = 0; q < n; q += 1) {
    while (z[k + 1] < q) k += 1;
    const dx = q - v[k];
    d[q] = dx * dx + f[v[k]];
  }
}

/** 2D exact squared Euclidean distance transform over a w×h grid in place. */
function edt2d(grid: Float32Array, w: number, h: number) {
  const maxDim = Math.max(w, h);
  const f = new Float32Array(maxDim);
  const d = new Float32Array(maxDim);
  const v = new Int32Array(maxDim);
  const z = new Float32Array(maxDim + 1);
  for (let x = 0; x < w; x += 1) {
    for (let y = 0; y < h; y += 1) f[y] = grid[y * w + x];
    edt1d(f, h, v, z, d);
    for (let y = 0; y < h; y += 1) grid[y * w + x] = d[y];
  }
  for (let y = 0; y < h; y += 1) {
    const row = y * w;
    for (let x = 0; x < w; x += 1) f[x] = grid[row + x];
    edt1d(f, w, v, z, d);
    for (let x = 0; x < w; x += 1) grid[row + x] = d[x];
  }
}

/**
 * Exact 2D squared Euclidean distances to the nearest opaque (`outer`) and
 * transparent (`inner`) pixels of an alpha mask (0..255). Callers compute
 * multiple band radii from one EDT pass so overlapping strokes yield one
 * clean outer tube with no inner seams. Pure, tested in pwc.test.ts.
 */
export function silhouetteBandAlpha(
  alpha: Uint8Array | Uint8ClampedArray,
  w: number,
  h: number,
): { outer: Float32Array; inner: Float32Array } {
  const n = w * h;
  const distToInside = new Float32Array(n);
  const distToOutside = new Float32Array(n);
  for (let i = 0; i < n; i += 1) {
    const inside = alpha[i] >= 128;
    distToInside[i] = inside ? 0 : EDT_INF;
    distToOutside[i] = inside ? EDT_INF : 0;
  }
  edt2d(distToInside, w, h);
  edt2d(distToOutside, w, h);
  return { outer: distToInside, inner: distToOutside };
}

/** Writes a tinted silhouette band from precomputed squared distances (1 px smooth edge). */
function paintBand(
  out: Uint8ClampedArray,
  distToInside: Float32Array,
  distToOutside: Float32Array,
  radius: number,
  rgb: readonly [number, number, number],
  maxAlpha: number,
) {
  const rOutMax = radius + 0.5;
  const rInMin = Math.max(0, radius - 0.5);
  const rOutMaxSq = rOutMax * rOutMax;
  for (let i = 0; i < distToInside.length; i += 1) {
    const dOutSq = distToInside[i];
    const dInSq = distToOutside[i];
    let coverage = 0;
    if (dOutSq === 0) {
      // Inside pixel: keep pixels within `radius` of the nearest outside pixel.
      const d = Math.sqrt(dInSq);
      coverage = d <= rInMin ? 1 : d >= rOutMax ? 0 : rOutMax - d;
    } else if (dOutSq <= rOutMaxSq) {
      // Outside pixel: keep pixels within `radius` of the nearest inside pixel.
      const d = Math.sqrt(dOutSq);
      coverage = d <= rInMin ? 1 : rOutMax - d;
    }
    if (coverage <= 0) continue;
    const idx = i * 4;
    out[idx] = rgb[0];
    out[idx + 1] = rgb[1];
    out[idx + 2] = rgb[2];
    out[idx + 3] = Math.round(coverage * maxAlpha * 255);
  }
}

/** A glyph in outline neon, from its filled mask via one exact EDT pass (no 48x drawImage blits). */
function neonOutline(ctx: CanvasRenderingContext2D, w: number, h: number, y: number, draw: (mask: CanvasRenderingContext2D) => void) {
  const ch = Math.ceil(h);
  const [, m] = makeCanvas(w, ch);
  m.fillStyle = "#fff";
  draw(m);
  const full = m.getImageData(0, 0, w, ch);
  const fullData = full.data;
  // Restrict EDT to the tight non-zero alpha bounding box padded for the 8 px tube.
  const pad = 12;
  let x0 = w;
  let y0 = ch;
  let x1 = -1;
  let y1 = -1;
  for (let py = 0; py < ch; py += 1) {
    const row = py * w * 4;
    for (let px = 0; px < w; px += 1) {
      if (fullData[row + px * 4 + 3] > 0) {
        if (px < x0) x0 = px;
        if (px > x1) x1 = px;
        if (py < y0) y0 = py;
        if (py > y1) y1 = py;
      }
    }
  }
  if (x1 < x0) return;
  x0 = Math.max(0, x0 - pad);
  y0 = Math.max(0, y0 - pad);
  x1 = Math.min(w - 1, x1 + pad);
  y1 = Math.min(ch - 1, y1 + pad);
  const bw = x1 - x0 + 1;
  const bh = y1 - y0 + 1;
  const alpha = new Uint8Array(bw * bh);
  for (let py = 0; py < bh; py += 1) {
    const srcRow = (y0 + py) * w * 4 + x0 * 4;
    const dstRow = py * bw;
    for (let px = 0; px < bw; px += 1) {
      alpha[dstRow + px] = fullData[srcRow + px * 4 + 3];
    }
  }
  const { outer, inner } = silhouetteBandAlpha(alpha, bw, bh);
  const [tubeCanvas, tc] = makeCanvas(bw, bh);
  const tubeImg = tc.createImageData(bw, bh);
  paintBand(tubeImg.data, outer, inner, 8, [255, 95, 180], 1);
  tc.putImageData(tubeImg, 0, 0);

  const coreImg = tc.createImageData(bw, bh);
  paintBand(coreImg.data, outer, inner, 2.5, [255, 240, 248], 0.95);
  const [coreCanvas, cc] = makeCanvas(bw, bh);
  cc.putImageData(coreImg, 0, 0);

  ctx.save();
  ctx.shadowColor = PINK;
  ctx.shadowBlur = 34;
  ctx.drawImage(tubeCanvas, x0, y + y0);
  ctx.shadowBlur = 0;
  ctx.drawImage(coreCanvas, x0, y + y0);
  ctx.restore();
}

/** The fan rays of the crown, from a hub at the top of the blade: [angle, colour]. */
export const RAYS: [number, string][] = [-62, -40, -20, 0, 20, 40, 62].map((deg, i) => [
  (deg * Math.PI) / 180,
  i % 2 ? SODIUM : PINK,
]);
/** The ray that flickers. */
export const DYING_RAY = 4;
export const HUB = { x: BLADE.w / 2, y: 470 } as const;
const RAY_FROM = 70;
const RAY_TO = 300;

function rayPath(ctx: CanvasRenderingContext2D, angle: number) {
  return () => {
    ctx.beginPath();
    ctx.moveTo(HUB.x + Math.sin(angle) * RAY_FROM, HUB.y - Math.cos(angle) * RAY_FROM);
    ctx.lineTo(HUB.x + Math.sin(angle) * RAY_TO, HUB.y - Math.cos(angle) * RAY_TO);
  };
}

export function paintBlade(letters: readonly string[]): HTMLCanvasElement {
  const { w, h } = BLADE;
  const [canvas, ctx] = makeCanvas(w, h);
  ctx.clearRect(0, 0, w, h);
  // The crown: stepped deco tiers (transparent around them).
  ctx.fillStyle = ENAMEL;
  const steps = [
    [40, 520, w - 80, 2080],
    [90, 470, w - 180, 60],
    [140, 430, w - 280, 50],
  ];
  for (const [x, y, sw, sh] of steps) ctx.fillRect(x, y, sw, sh);
  // The fan behind the crown.
  RAYS.forEach(([angle, color], i) => {
    if (i === DYING_RAY) {
      ctx.save();
      ctx.globalAlpha = 0.35;
      tube(ctx, color, 14, rayPath(ctx, angle));
      ctx.restore();
      // Its electrode ends still glow orange.
      for (const r of [RAY_FROM, RAY_TO]) {
        ctx.fillStyle = "#ff8a3c";
        ctx.shadowColor = "#ff8a3c";
        ctx.shadowBlur = 16;
        ctx.beginPath();
        ctx.arc(HUB.x + Math.sin(angle) * r, HUB.y - Math.cos(angle) * r, 9, 0, Math.PI * 2);
        ctx.fill();
        ctx.shadowBlur = 0;
      }
      return;
    }
    tube(ctx, color, 14, rayPath(ctx, angle));
  });
  // Cyan double border round the blade.
  for (const inset of [22, 46]) {
    tube(ctx, CYAN, 10, () => {
      ctx.beginPath();
      ctx.roundRect(40 + inset, 520 + inset, w - 80 - inset * 2, 2080 - inset * 2, 26);
    });
  }
  // P, W, C stacked, pink outline neon. The tube follows the letter's
  // outline as one shape: a font built of overlapping strokes would
  // otherwise show its overlaps as tubes across the stems.
  const family = fonts.display();
  const cell = 2080 / letters.length;
  letters.forEach((letter, i) => {
    const size = Math.min(cell * 0.72, (w - 160) * 1.05);
    const cy = 520 + cell * (i + 0.5);
    neonOutline(ctx, w, cell, 520 + cell * i, (mask) => {
      mask.font = `800 ${size}px ${family}`;
      mask.textAlign = "center";
      mask.textBaseline = "middle";
      mask.fillText(letter, w / 2, cy - (520 + cell * i));
    });
  });
  return canvas;
}

/** Tight canvas box round the dying ray including its tube glow. */
export const DYING_RAY_BOX = (() => {
  const [angle] = RAYS[DYING_RAY];
  const x0 = HUB.x + Math.sin(angle) * RAY_FROM;
  const y0 = HUB.y - Math.cos(angle) * RAY_FROM;
  const x1 = HUB.x + Math.sin(angle) * RAY_TO;
  const y1 = HUB.y - Math.cos(angle) * RAY_TO;
  const pad = 64;
  const minX = Math.max(0, Math.floor(Math.min(x0, x1) - pad));
  const minY = Math.max(0, Math.floor(Math.min(y0, y1) - pad));
  const maxX = Math.min(BLADE.w, Math.ceil(Math.max(x0, x1) + pad));
  const maxY = Math.min(BLADE.h, Math.ceil(Math.max(y0, y1) + pad));
  return { x: minX, y: minY, w: maxX - minX, h: maxY - minY } as const;
})();

/** Local plane rectangle matching DYING_RAY_BOX inside the blade's plane. */
export function dyingRayPlane(plane: { w: number; h: number }): { x: number; y: number; w: number; h: number } {
  const { x, y, w, h } = DYING_RAY_BOX;
  return {
    x: ((x + w / 2) / BLADE.w - 0.5) * plane.w,
    y: (0.5 - (y + h / 2) / BLADE.h) * plane.h,
    w: (w / BLADE.w) * plane.w,
    h: (h / BLADE.h) * plane.h,
  };
}

/** The dying ray alone, cropped to DYING_RAY_BOX: an additive overlay over the blade. */
export function paintDyingRay(): HTMLCanvasElement {
  const [canvas, ctx] = makeCanvas(DYING_RAY_BOX.w, DYING_RAY_BOX.h);
  ctx.clearRect(0, 0, DYING_RAY_BOX.w, DYING_RAY_BOX.h);
  ctx.translate(-DYING_RAY_BOX.x, -DYING_RAY_BOX.y);
  const [angle, color] = RAYS[DYING_RAY];
  tube(ctx, color, 14, rayPath(ctx, angle));
  return canvas;
}

/**
 * The marquee under the blade and the lobby's sign, in rows of one atlas:
 * the role in neon over enamel, a lit readerboard of changeable letters
 * with what the hotel has on this season (the Bono Cultural), and the
 * check-in sign over the lobby with the years. Few words, big, in our type, centred on their measured ink.
 */
export const MARQUEE = { w: 1024, h: 1024 } as const;
export const MARQUEE_ROWS = {
  fascia: [0, 0, 1024, 280],
  reader: [0, 300, 1024, 260],
  checkIn: [0, 580, 1024, 128],
} as const;

type MarqueeCopy = { crossbar: readonly string[]; plaques: readonly string[]; door: string };

export function paintMarquee(copy: MarqueeCopy): HTMLCanvasElement {
  const [canvas, ctx] = makeCanvas(MARQUEE.w, MARQUEE.h);
  ctx.fillStyle = "#000";
  ctx.fillRect(0, 0, MARQUEE.w, MARQUEE.h);

  // The fascia: enamel, a cyan border tube, the role in pink script over spaced cyan caps.
  {
    const [x, y, w, h] = MARQUEE_ROWS.fascia;
    ctx.fillStyle = ENAMEL;
    ctx.fillRect(x, y, w, h);
    tube(ctx, CYAN, 8, () => {
      ctx.beginPath();
      ctx.roundRect(x + 22, y + 20, w - 44, h - 40, 18);
    });
    ctx.font = `400 150px ${fonts.script()}`;
    withInkCentred(ctx, copy.crossbar[0], w / 2, y + 112, w - 160, (tx, ty) => {
      ctx.lineJoin = "round";
      ctx.strokeStyle = PINK;
      ctx.shadowColor = PINK;
      ctx.shadowBlur = 28;
      ctx.lineWidth = 12;
      ctx.strokeText(copy.crossbar[0], tx, ty);
      ctx.shadowBlur = 0;
      ctx.fillStyle = "#fff2f8";
      ctx.fillText(copy.crossbar[0], tx, ty);
    });
    ctx.font = `700 58px ${fonts.mono()}`;
    const caps = copy.crossbar[1].split("").join(" ");
    withInkCentred(ctx, caps, w / 2, y + 214, w - 140, (tx, ty) => {
      ctx.fillStyle = "#c9f6ff";
      ctx.shadowColor = CYAN;
      ctx.shadowBlur = 14;
      ctx.fillText(caps, tx, ty);
      ctx.shadowBlur = 0;
    });
  }

  // The readerboard: a lit milk panel in a dark frame, two tracks of changeable letters.
  {
    const [x, y, w, h] = MARQUEE_ROWS.reader;
    ctx.fillStyle = "#1c1030";
    ctx.fillRect(x, y, w, h);
    const g = ctx.createLinearGradient(0, y, 0, y + h);
    g.addColorStop(0, "#efe0c0");
    g.addColorStop(0.5, "#f6ead0");
    g.addColorStop(1, "#e4d0aa");
    ctx.fillStyle = g;
    ctx.fillRect(x + 16, y + 14, w - 32, h - 28);
    const rows = [y + 14 + (h - 28) * 0.24, y + 14 + (h - 28) * 0.7];
    // The tracks the letters hang on.
    ctx.fillStyle = "rgba(90, 70, 90, 0.35)";
    for (const ry of rows) {
      ctx.fillRect(x + 16, ry - 52, w - 32, 3);
      ctx.fillRect(x + 16, ry + 50, w - 32, 3);
    }
    const random = createRandom(2023);
    // A small heading track over the one bill in big letters: what the hotel has on this season.
    copy.plaques.slice(0, 2).forEach((line, row) => {
      ctx.font = `400 ${row === 0 ? 72 : 112}px ${fonts.condensed()}`;
      withInkCentred(ctx, line, w / 2, rows[row], w - 90, (tx, ty) => {
        // Letter by letter, each a hair off true, as a hand on a ladder hangs them.
        let pen = tx;
        for (const letter of line) {
          const advance = ctx.measureText(letter).width;
          ctx.save();
          ctx.translate(pen + advance / 2, ty - 36);
          ctx.rotate((random() - 0.5) * 0.03);
          ctx.fillStyle = "#24122e";
          ctx.fillText(letter, -advance / 2, 36 + (random() - 0.5) * 3);
          ctx.restore();
          pen += advance + 4;
        }
      });
    });
  }

  // The lobby's sign: the years as a hotel's check-in and check-out, sodium neon on enamel.
  {
    const [x, y, w, h] = MARQUEE_ROWS.checkIn;
    ctx.fillStyle = ENAMEL;
    ctx.fillRect(x, y, w, h);
    ctx.fillStyle = "rgba(255, 196, 107, 0.5)";
    ctx.fillRect(x + 14, y + 12, w - 28, 3);
    ctx.fillRect(x + 14, y + h - 15, w - 28, 3);
    ctx.font = `800 70px ${fonts.display()}`;
    const text = copy.door;
    withInkCentred(ctx, text, w / 2, y + h / 2, w - 120, (tx, ty) => {
      ctx.lineJoin = "round";
      ctx.strokeStyle = SODIUM;
      ctx.shadowColor = SODIUM;
      ctx.shadowBlur = 18;
      ctx.lineWidth = 6;
      ctx.strokeText(text, tx, ty);
      ctx.shadowBlur = 0;
      ctx.fillStyle = "#ffdcae";
      ctx.fillText(text, tx, ty);
    });
    // Deco chevrons at the ends.
    for (const side of [-1, 1]) {
      const cx = side < 0 ? x + 34 : x + w - 34;
      tube(ctx, PINK, 5, () => {
        ctx.beginPath();
        for (let i = 0; i < 2; i += 1) {
          ctx.moveTo(cx - side * (8 + i * 12), y + 40);
          ctx.lineTo(cx + side * (4 - i * 12), y + h / 2);
          ctx.lineTo(cx - side * (8 + i * 12), y + h - 40);
        }
      });
    }
  }
  return canvas;
}
