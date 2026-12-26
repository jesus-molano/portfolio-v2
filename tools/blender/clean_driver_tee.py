"""Clean residual MakeHuman logo text and maroon neck rib in driver.glb's tee texture.

Reads tools/models/source/makehuman-driver/driver.glb, extracts the embedded
`tee` WebP image, cleans:
  1. The residual "MAKE" / circle print on the front chest and "MAKEHUMAN" /
     circle print on the back panel by restoring the local navy/cream Breton
     stripe phase from clean horizontal bands.
  2. The maroon neck rib on both front and back collars, recolouring it to
     clean navy matching the stripes.

By default writes the cleaned image back into driver.glb (updating the
bufferView and BIN chunk padding cleanly) unless --dry-run is given.

Usage:
  python3 tools/blender/clean_driver_tee.py [--preview /tmp/tee-after.png] [--dry-run]
"""

import argparse
import io
import json
import os
import struct

import numpy as np
from PIL import Image

REPO = os.path.abspath(os.path.join(os.path.dirname(__file__), "..", ".."))
DRIVER_GLB = os.path.join(REPO, "tools/models/source/makehuman-driver/driver.glb")

# Exact shirt UV print zones in the 1024x1024 atlas (top-down image rows).
# In this texture, navy stripes are ~17-32 RGB and cream stripes are ~215 RGB
# (p99 ~222); MakeHuman's "MAKE" text/ring is blue-grey (~120-165) and "HUMAN"
# + Vitruvian figure are pure white (~236) printed only on cream bands.
FRONT_CLEAN = (198, 120, 274, 168)  # "MAKE" + ring + icon on chest (inside armpit bend)
BACK_CLEAN = (454, 116, 626, 206)   # "MAKE HUMAN" + ring + icon on back (inside shoulder bends)


def read_glb(path):
    raw = open(path, "rb").read()
    magic, version, total = struct.unpack_from("<III", raw, 0)
    if magic != 0x46546C67 or version != 2:
        raise SystemExit(f"not a glTF 2.0 binary: {path}")
    json_len, json_type = struct.unpack_from("<II", raw, 12)
    if json_type != 0x4E4F534A:
        raise SystemExit("expected JSON chunk")
    doc = json.loads(raw[20 : 20 + json_len].decode("utf-8"))
    bin_off = 20 + json_len
    bin_len, bin_type = struct.unpack_from("<II", raw, bin_off)
    if bin_type != 0x004E4942:
        raise SystemExit("expected BIN chunk")
    blob = raw[bin_off + 8 : bin_off + 8 + bin_len]
    return doc, blob


def write_glb(path, doc, blob):
    json_bytes = json.dumps(doc, separators=(",", ":"), ensure_ascii=False).encode("utf-8")
    while len(json_bytes) % 4 != 0:
        json_bytes += b" "
    bin_bytes = bytearray(blob)
    while len(bin_bytes) % 4 != 0:
        bin_bytes.append(0)
    total = 12 + 8 + len(json_bytes) + 8 + len(bin_bytes)
    header = struct.pack("<III", 0x46546C67, 2, total)
    out = (
        header
        + struct.pack("<II", len(json_bytes), 0x4E4F534A)
        + json_bytes
        + struct.pack("<II", len(bin_bytes), 0x004E4942)
        + bytes(bin_bytes)
    )
    with open(path, "wb") as fh:
        fh.write(out)


def _clean_stripe_box(
    out: np.ndarray,
    box: tuple[int, int, int, int],
    navy_col: np.ndarray,
    cream_col: np.ndarray,
    median_width: int = 21,
) -> None:
    """Restore crisp Breton stripes inside a logo box, preserving curved stripe geometry.

    Because the logo ink is either mid-grey (~120-165) or pure white (~236)
    while real stripes are pure navy (~20) or cream (~215), thresholding at
    luminance 175 rejects logo strokes on navy bands, and a wide horizontal
    median fills the thin vertical letter/ring cutouts on cream bands without
    flattening the shoulder wave.
    """
    from numpy.lib.stride_tricks import sliding_window_view

    x0, y0, x1, y1 = box
    region = out[y0:y1, x0:x1]
    fg = region.max(axis=2) >= 12.0
    lum = region.mean(axis=2)
    # Continuous soft mask separates cream stripes (>175) from navy and mid-grey ink.
    is_cream = np.clip((lum - 160.0) / 30.0, 0.0, 1.0)
    # Pad using surrounding clean shirt pixels (not just the box edge) so edges join seamlessly.
    pad = median_width // 2
    ext_x0 = max(0, x0 - pad)
    ext_x1 = min(out.shape[1], x1 + pad)
    ext_lum = out[y0:y1, ext_x0:ext_x1].mean(axis=2)
    ext_fg = out[y0:y1, ext_x0:ext_x1].max(axis=2) >= 12.0
    ext_cream = np.clip((ext_lum - 160.0) / 30.0, 0.0, 1.0)
    # Replace background outside the shirt island with nearest valid row sample to avoid edge pull.
    left_pad = pad - (x0 - ext_x0)
    right_pad = pad - (ext_x1 - x1)
    padded = np.pad(ext_cream, ((0, 0), (left_pad, right_pad)), mode="edge")
    # Run median only over foreground pixels by filling background slots with row median.
    ext_padded_fg = np.pad(ext_fg, ((0, 0), (left_pad, right_pad)), mode="constant", constant_values=False)
    # Sliding window median along the stripe direction (axis=1).
    win = sliding_window_view(padded, median_width, axis=1)
    med = np.median(win, axis=-1)
    # Blend only where pixels actually carry logo ink (overbright white or mid-grey far from both tones)
    # plus a 1px feather around replaced pixels so clean slanted stripe edges stay untouched.
    d_navy = np.linalg.norm(region - navy_col, axis=2)
    d_cream = np.linalg.norm(region - cream_col, axis=2)
    is_overbright = lum > 220.0
    is_midgrey = (lum > 46.0) & (lum < 200.0) & (d_navy > 38.0) & (d_cream > 32.0)
    dirty = fg & (is_overbright | is_midgrey)
    # Grow dirty mask by 1 px to clean anti-aliased ink fringes.
    grown = dirty.copy()
    grown[1:] |= dirty[:-1]
    grown[:-1] |= dirty[1:]
    grown[:, 1:] |= dirty[:, :-1]
    grown[:, :-1] |= dirty[:, 1:]
    replace = fg & grown & ext_padded_fg[:, pad : pad + (x1 - x0)]
    # Paint using canonical navy/cream tones matched through the median stripe curve.
    stripe_rgb = navy_col[None, None, :] * (1.0 - med[..., None]) + cream_col[None, None, :] * med[..., None]
    region[replace] = stripe_rgb[replace]


def clean_tee_image(img: Image.Image) -> Image.Image:
    arr = np.asarray(img.convert("RGB"), dtype=np.float32)
    h, w, _ = arr.shape
    if (w, h) != (1024, 1024):
        raise SystemExit(f"unexpected tee size: {(w, h)}")

    # Sample canonical stripe colours from a clean mid-shirt band.
    sample = arr[260:340, 80:280]
    lum_s = sample.mean(axis=2)
    navy_col = np.median(sample[lum_s < 50], axis=0)
    cream_col = np.median(sample[lum_s > 200], axis=0)

    out = arr.copy()

    # 1. Recolour maroon neck rib (upper shirt half only, leaving jeans untouched).
    shirt = out[:110, :650]
    r, g, b = shirt[..., 0], shirt[..., 1], shirt[..., 2]
    is_maroon = (r - g > 14.0) & (r > 35.0) & (b < r + 5.0) & ((r + g + b) > 55.0)
    shirt[is_maroon] = navy_col

    # 2. Clean front chest and back shoulder logos while preserving stripe curvature.
    #    Use a narrower median on the right chest where the stripes turn toward the armpit.
    _clean_stripe_box(out, FRONT_CLEAN, navy_col, cream_col, median_width=13)
    _clean_stripe_box(out, BACK_CLEAN, navy_col, cream_col, median_width=25)
    # Remove any isolated low-contrast edge speck left by "MAKE" inside the back panel
    # by running a second tight pass only on the small mid-text rectangle.
    _clean_stripe_box(out, (460, 148, 526, 170), navy_col, cream_col, median_width=17)

    return Image.fromarray(np.clip(np.round(out), 0, 255).astype(np.uint8), "RGB")


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("--preview", default=None)
    parser.add_argument("--dry-run", action="store_true")
    args = parser.parse_args()

    doc, blob = read_glb(DRIVER_GLB)
    tee_img = next((im for im in doc.get("images", []) if im.get("name") == "tee"), None)
    if tee_img is None:
        raise SystemExit("no 'tee' image in driver.glb")
    bv = doc["bufferViews"][tee_img["bufferView"]]
    offset = bv.get("byteOffset", 0)
    length = bv["byteLength"]
    old_bytes = blob[offset : offset + length]

    src = Image.open(io.BytesIO(old_bytes))
    cleaned = clean_tee_image(src)
    if args.preview:
        cleaned.save(args.preview)
        print("PREVIEW", args.preview)
    if args.dry_run:
        return

    buf = io.BytesIO()
    cleaned.save(buf, "WEBP", quality=92, method=6)
    new_bytes = buf.getvalue()
    # Rebuild BIN chunk updating only tee's slice and shifting subsequent bufferViews cleanly.
    delta = len(new_bytes) - length
    new_blob = blob[:offset] + new_bytes + blob[offset + length :]
    # Align delta to 4 bytes so every following bufferView stays 4-byte aligned.
    pad = (4 - (len(new_bytes) % 4)) % 4
    if pad:
        new_blob = blob[:offset] + new_bytes + (b"\x00" * pad) + blob[offset + length :]
    shift = (len(new_bytes) + pad) - length
    bv["byteLength"] = len(new_bytes)
    for other_idx, other_bv in enumerate(doc["bufferViews"]):
        if other_idx == tee_img["bufferView"]:
            continue
        other_off = other_bv.get("byteOffset", 0)
        if other_off >= offset + length:
            other_bv["byteOffset"] = other_off + shift
    doc["buffers"][0]["byteLength"] = len(new_blob)
    write_glb(DRIVER_GLB, doc, new_blob)
    print(f"UPDATED {DRIVER_GLB}: tee {length} -> {len(new_bytes)} bytes")


if __name__ == "__main__":
    main()
