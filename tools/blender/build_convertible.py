"""Build an original, brand-free GT convertible GLB for Vice Afterglow.

Sculpted retro-modern Miami GT roadster (~20k triangles) crafted procedurally
in Blender 5.3.1, replacing the 1,671-triangle Poly by Google model:
- smooth rounded nose cone and tail wrap (no flat caps);
- continuous sculpted shoulder line, flared wheel arches with tucked dark
  arch liners, hood power bulge, front air dam, side skirts and sculpted
  recessed diffuser with quad chrome exhaust tips;
- seamless open cockpit aligned to driverPose.ts (DRIVER_SEAT,
  TARGETS.handR/handL), cowl flush under the raked windshield, curved
  dashboard with backlit gauges, sculpted bucket seats, brushed roll hoops
  seated cleanly into the rear tonneau bulkhead, speedster humps, and an
  integrated ducktail lip;
- flush 3D headlight pods, wrap-around ruby taillight bar, wing mirrors,
  flush door handles, and a clean AFTRGLW pastel license plate;
- deep-dish 5-twin-spoke alloy rims mapped onto UV_RIM for wheelBlur.ts,
  with rounded radial tyres resting on y = 0.

Exact runtime contract (Car.tsx, CarNight.tsx, driverPose.ts, Road.tsx,
wheelBlur.ts, render_finale_car.py):
- Object names (zero rotation on export): body, wheel_front_l, wheel_front_r,
  wheel_rear_l, wheel_rear_r (tyres resting on y = 0, outer radius 0.856).
- Material names: Paint, Glass, Trim, Rim, Tyre.
- Single packed RGBA atlas (ConvertibleAtlas): alpha 0.5 marks tintable paint,
  0.25 marks emissive lamps, 1.0 keeps atlas colour (plate, grille, rim, trim).

Blender axes (Z-up, exported with export_yup=True):
  front = -Y, rear = +Y, driver (left side) = +X, up = +Z.
In Car.tsx (scale = 0.45, rotation-y = PI):
  world_x = -0.45 * bx, world_y = 0.45 * bz, world_z = 0.45 * by.

Usage:
  blender -b -P tools/blender/build_convertible.py -- <out.glb> [--preview <dir>]
"""

import argparse
import math
import os
import sys

import bpy
import bmesh
import numpy as np
from mathutils import Matrix, Vector
from PIL import Image, ImageDraw, ImageFont

# ------------------------------------------------------------------ contract
WHEEL_RADIUS = 0.856
FRONT_Y = -3.31
REAR_Y = 3.18
TRACK_X = 1.60
TYRE_WIDTH = 0.56
RIM_RADIUS = 0.55

PAINT_ALPHA = 128   # ~0.502: tinted by uPaint in Car.tsx
LAMP_ALPHA = 64     # ~0.251: emissive in Car.tsx (red stays red, pale turns warm)
KEEP_ALPHA = 255    # 1.0: keeps its own colour (plate, grille, trim, rim)

ATLAS_SIZE = 1024

UV_PAINT = (16, 16, 480, 480)
UV_TAIL = (520, 16, 760, 160)
UV_HEAD = (780, 16, 1008, 160)
UV_PLATE = (520, 184, 1008, 412)
UV_GRILLE = (16, 520, 248, 744)
UV_CHROME = (264, 520, 496, 744)
UV_TRIM = (16, 760, 248, 1008)
UV_DASH = (264, 760, 496, 1008)
UV_RIM = (520, 520, 1008, 1008)


def px_to_uv(box, u=0.5, v=0.5):
    x0, y0, x1, y1 = box
    px = x0 + u * (x1 - x0)
    py = y0 + v * (y1 - y0)
    return (px / ATLAS_SIZE, 1.0 - py / ATLAS_SIZE)


def load_font(size):
    for path in (
        "/usr/share/fonts/TTF/DejaVuSans-Bold.ttf",
        "/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf",
        "/usr/share/fonts/liberation/LiberationSans-Bold.ttf",
    ):
        if os.path.exists(path):
            return ImageFont.truetype(path, size)
    return ImageFont.load_default()


def build_atlas():
    """Generate the 1024x1024 RGBA ConvertibleAtlas as a packed Blender Image."""
    img = Image.new("RGBA", (ATLAS_SIZE, ATLAS_SIZE), (36, 30, 50, KEEP_ALPHA))
    draw = ImageDraw.Draw(img)

    # 1. Neutral paint swatch (smooth panel shading variation for subtle richness).
    x0, y0, x1, y1 = UV_PAINT
    for y in range(y0, y1):
        t = (y - y0) / max(1, y1 - y0 - 1)
        val = int(208 + 28 * (1.0 - t) - 16 * math.sin(t * math.pi))
        draw.line([(x0, y), (x1 - 1, y)], fill=(val, val, val, PAINT_ALPHA))

    # 2. Taillight housing: rich ruby crimson with crisp horizontal light-bar segments.
    x0, y0, x1, y1 = UV_TAIL
    draw.rectangle([x0, y0, x1, y1], fill=(120, 12, 24, LAMP_ALPHA))
    bar_h = (y1 - y0) // 6
    for cy in (y0 + bar_h * 2, y0 + bar_h * 4):
        draw.rounded_rectangle(
            [x0 + 10, cy - bar_h // 2 + 2, x1 - 10, cy + bar_h // 2 - 2],
            radius=12,
            fill=(255, 34, 58, LAMP_ALPHA),
        )
    draw.rectangle([x0 + 6, y0 + 6, x1 - 6, y0 + 14], fill=(230, 42, 62, LAMP_ALPHA))

    # 3. Headlight housing: twin warm-white LED projector rings.
    x0, y0, x1, y1 = UV_HEAD
    draw.rectangle([x0, y0, x1, y1], fill=(208, 206, 202, LAMP_ALPHA))
    cx, cy = (x0 + x1) // 2, (y0 + y1) // 2
    for rx in (-54, 50):
        draw.ellipse([cx + rx - 38, cy - 38, cx + rx + 38, cy + 38], fill=(255, 244, 224, LAMP_ALPHA))
        draw.ellipse([cx + rx - 22, cy - 22, cx + rx + 22, cy + 22], fill=(255, 253, 245, LAMP_ALPHA))
    draw.rounded_rectangle([x0 + 12, y1 - 24, x1 - 12, y1 - 10], radius=6, fill=(255, 246, 220, LAMP_ALPHA))

    # 4. License plate: pastel sunset Florida-inspired AFTRGLW plate (no trademarks).
    x0, y0, x1, y1 = UV_PLATE
    pw, ph = x1 - x0, y1 - y0
    for y in range(y0, y1):
        t = (y - y0) / max(1, ph - 1)
        r = int(250 - 16 * t)
        g = int(238 - 44 * t)
        b = int(246 - 20 * t)
        draw.line([(x0, y), (x1 - 1, y)], fill=(r, g, b, KEEP_ALPHA))
    draw.rectangle([x0, y1 - 36, x1, y1], fill=(255, 162, 132, KEEP_ALPHA))
    draw.rectangle([x0, y0, x1, y0 + 28], fill=(54, 34, 88, KEEP_ALPHA))
    draw.rectangle([x0 + 6, y0 + 6, x1 - 6, y1 - 6], outline=(54, 34, 88, KEEP_ALPHA), width=6)
    draw.text(((x0 + x1) // 2, y0 + 14), "VICE COAST", fill=(255, 216, 168, KEEP_ALPHA), font=load_font(18), anchor="mm")
    draw.text(((x0 + x1) // 2, (y0 + y1) // 2 + 8), "AFTRGLW", fill=(36, 20, 64, KEEP_ALPHA), font=load_font(92), anchor="mm")

    # 5. Front grille / diffuser mesh.
    x0, y0, x1, y1 = UV_GRILLE
    draw.rectangle([x0, y0, x1, y1], fill=(18, 14, 26, KEEP_ALPHA))
    for y in range(y0 + 10, y1 - 6, 20):
        draw.rectangle([x0 + 8, y, x1 - 8, y + 5], fill=(44, 38, 58, KEEP_ALPHA))
    for x in range(x0 + 18, x1 - 6, 26):
        draw.rectangle([x, y0 + 8, x + 4, y1 - 8], fill=(34, 28, 46, KEEP_ALPHA))

    # 6. Brushed chrome / exhaust metal.
    x0, y0, x1, y1 = UV_CHROME
    for y in range(y0, y1):
        t = (y - y0) / max(1, y1 - y0 - 1)
        val = int(198 + 44 * math.sin(t * math.pi))
        draw.line([(x0, y), (x1 - 1, y)], fill=(val, val, min(255, val + 6), KEEP_ALPHA))

    # 7. Interior leather / dark violet-charcoal trim with fine grain and subtle stitching.
    x0, y0, x1, y1 = UV_TRIM
    rng = np.random.default_rng(1986)
    grain = rng.integers(-5, 6, size=(y1 - y0, x1 - x0), dtype=np.int16)
    trim_arr = np.zeros((y1 - y0, x1 - x0, 4), dtype=np.uint8)
    trim_arr[..., 0] = np.clip(40 + grain, 0, 255)
    trim_arr[..., 1] = np.clip(32 + grain, 0, 255)
    trim_arr[..., 2] = np.clip(56 + grain, 0, 255)
    trim_arr[..., 3] = KEEP_ALPHA
    img.paste(Image.fromarray(trim_arr, "RGBA"), (x0, y0))
    for y in range(y0 + 28, y1, 44):
        draw.line([(x0, y), (x1 - 1, y)], fill=(66, 52, 86, KEEP_ALPHA), width=2)

    # 8. Dashboard cluster with warm amber / pink / cyan dials.
    x0, y0, x1, y1 = UV_DASH
    draw.rectangle([x0, y0, x1, y1], fill=(22, 16, 34, KEEP_ALPHA))
    dcy = (y0 + y1) // 2
    for dx, rad, col in ((-68, 38, (255, 198, 128)), (0, 46, (255, 120, 186)), (70, 32, (25, 230, 255))):
        dcx = (x0 + x1) // 2 + dx
        draw.ellipse([dcx - rad, dcy - rad, dcx + rad, dcy + rad], fill=(14, 9, 26, KEEP_ALPHA), outline=(*col, KEEP_ALPHA), width=5)
        ang = math.radians(-135 + (dx + 70) * 1.1)
        draw.line([dcx, dcy, dcx + math.cos(ang) * (rad - 10), dcy + math.sin(ang) * (rad - 10)], fill=(255, 235, 210, KEEP_ALPHA), width=4)

    # 9. Deep-dish 5-twin-spoke alloy rim disc for wheelBlur.ts.
    x0, y0, x1, y1 = UV_RIM
    rcx, rcy = (x0 + x1) / 2.0, (y0 + y1) / 2.0
    rr = (x1 - x0) * 0.48
    draw.rectangle([x0, y0, x1, y1], fill=(32, 26, 44, KEEP_ALPHA))
    draw.ellipse([rcx - rr, rcy - rr, rcx + rr, rcy + rr], fill=(228, 226, 238, KEEP_ALPHA))
    draw.ellipse([rcx - rr * 0.86, rcy - rr * 0.86, rcx + rr * 0.86, rcy + rr * 0.86], fill=(30, 24, 42, KEEP_ALPHA))
    draw.ellipse([rcx - rr * 0.68, rcy - rr * 0.68, rcx + rr * 0.68, rcy + rr * 0.68], fill=(120, 118, 134, KEEP_ALPHA))
    draw.ellipse([rcx - rr * 0.36, rcy - rr * 0.36, rcx + rr * 0.36, rcy + rr * 0.36], fill=(38, 32, 52, KEEP_ALPHA))
    for i in range(5):
        a = i * 2 * math.pi / 5.0
        for off in (-0.11, 0.11):
            pts = [
                (rcx + math.cos(a + off - 0.06) * rr * 0.20, rcy + math.sin(a + off - 0.06) * rr * 0.20),
                (rcx + math.cos(a + off - 0.045) * rr * 0.88, rcy + math.sin(a + off - 0.045) * rr * 0.88),
                (rcx + math.cos(a + off + 0.045) * rr * 0.88, rcy + math.sin(a + off + 0.045) * rr * 0.88),
                (rcx + math.cos(a + off + 0.06) * rr * 0.20, rcy + math.sin(a + off + 0.06) * rr * 0.20),
            ]
            draw.polygon(pts, fill=(216, 214, 228, KEEP_ALPHA))
    draw.ellipse([rcx - rr * 0.23, rcy - rr * 0.23, rcx + rr * 0.23, rcy + rr * 0.23], fill=(196, 192, 210, KEEP_ALPHA))
    draw.ellipse([rcx - rr * 0.10, rcy - rr * 0.10, rcx + rr * 0.10, rcy + rr * 0.10], fill=(42, 32, 64, KEEP_ALPHA))
    for i in range(5):
        a = i * 2 * math.pi / 5.0 + math.pi / 5.0
        lx = rcx + math.cos(a) * rr * 0.165
        ly = rcy + math.sin(a) * rr * 0.165
        draw.ellipse([lx - 5, ly - 5, lx + 5, ly + 5], fill=(88, 84, 102, KEEP_ALPHA))

    arr = np.asarray(img, dtype=np.float32) / 255.0
    bl_img = bpy.data.images.new("ConvertibleAtlas", width=ATLAS_SIZE, height=ATLAS_SIZE, alpha=True)
    bl_img.alpha_mode = "CHANNEL_PACKED"
    bl_img.pixels.foreach_set(np.ascontiguousarray(arr[::-1]).ravel())
    bl_img.update()
    bl_img.pack()
    return bl_img


# ------------------------------------------------------------------ materials
def make_materials(atlas):
    names = ["Paint", "Glass", "Trim", "Rim", "Tyre"]
    mats = {}
    for name in names:
        mat = bpy.data.materials.new(name)
        bsdf = mat.node_tree.nodes["Principled BSDF"]
        if name in ("Paint", "Trim", "Rim"):
            tex = mat.node_tree.nodes.new("ShaderNodeTexImage")
            tex.image = atlas
            mat.node_tree.links.new(tex.outputs["Color"], bsdf.inputs["Base Color"])
        if name == "Paint":
            bsdf.inputs["Metallic"].default_value = 0.05
            bsdf.inputs["Roughness"].default_value = 0.45
            bsdf.inputs["Coat Weight"].default_value = 1.0
            bsdf.inputs["Coat Roughness"].default_value = 0.05
        elif name == "Glass":
            bsdf.inputs["Base Color"].default_value = (0.78, 0.85, 1.0, 1.0)
            bsdf.inputs["Roughness"].default_value = 0.03
            bsdf.inputs["Alpha"].default_value = 0.22
        elif name == "Rim":
            bsdf.inputs["Metallic"].default_value = 0.85
            bsdf.inputs["Roughness"].default_value = 0.22
        elif name == "Tyre":
            bsdf.inputs["Base Color"].default_value = (0.04, 0.03, 0.06, 1.0)
            bsdf.inputs["Roughness"].default_value = 0.92
        else:
            bsdf.inputs["Metallic"].default_value = 0.12
            bsdf.inputs["Roughness"].default_value = 0.65
        mats[name] = mat
    return mats, names


# ------------------------------------------------------------------ bmesh helpers
def assign_box_uv(uv_layer, faces, box):
    for f in faces:
        for loop in f.loops:
            co = loop.vert.co
            u = 0.18 + 0.64 * (0.5 + 0.5 * math.sin(co.x * 0.43 + co.y * 0.27))
            v = 0.18 + 0.64 * (0.5 + 0.5 * math.cos(co.y * 0.31 + co.z * 0.41))
            loop[uv_layer].uv = px_to_uv(box, u, v)


def assign_planar_uv(uv_layer, faces, box, axis_u, axis_v, range_u, range_v, flip_u=False):
    u0, u1 = range_u
    v0, v1 = range_v
    for f in faces:
        for loop in f.loops:
            co = loop.vert.co
            su = max(0.0, min(1.0, (co[axis_u] - u0) / max(1e-6, u1 - u0)))
            if flip_u:
                su = 1.0 - su
            sv = max(0.0, min(1.0, (co[axis_v] - v0) / max(1e-6, v1 - v0)))
            loop[uv_layer].uv = px_to_uv(box, su, 1.0 - sv)


def add_bevelled_box(bm, uv_layer, center, size, rot=None, mat_idx=0, uv_box=UV_TRIM, bevel=0.04, segs=2):
    before_faces = set(bm.faces)
    m = Matrix.Translation(center)
    if rot is not None:
        m = m @ rot.to_4x4()
    m = m @ Matrix.Diagonal((size[0], size[1], size[2], 1.0))
    ret = bmesh.ops.create_cube(bm, size=1.0, matrix=m)
    vert_set = set(ret["verts"])
    edges = [e for e in bm.edges if e.verts[0] in vert_set and e.verts[1] in vert_set]
    safe_bevel = min(bevel, min(size) * 0.28)
    if safe_bevel > 0 and segs > 0:
        bmesh.ops.bevel(bm, geom=edges, offset=safe_bevel, segments=segs, profile=0.5, affect="EDGES", clamp_overlap=True)
    # Assign material and UVs to every face added by create_cube and bevel (including corner faces).
    faces = [f for f in bm.faces if f not in before_faces and f.is_valid]
    for f in faces:
        f.material_index = mat_idx
        f.smooth = True
    assign_box_uv(uv_layer, faces, uv_box)
    return faces


def add_tube(bm, uv_layer, points, radii, sides=14, mat_idx=0, uv_box=UV_TRIM, cap_ends=True, closed=False):
    """Sweep a circular cross-section along points using parallel transport (twist-free)."""
    pts = [Vector(p) for p in points]
    n = len(pts)
    tangents = []
    for i in range(n):
        if closed:
            t = pts[(i + 1) % n] - pts[(i - 1) % n]
        elif i == 0:
            t = pts[1] - pts[0]
        elif i == n - 1:
            t = pts[-1] - pts[-2]
        else:
            t = pts[i + 1] - pts[i - 1]
        tangents.append(t.normalized())

    # Initial frame perpendicular to tangents[0].
    t0 = tangents[0]
    seed = Vector((0, 1, 0)) if abs(t0.y) < 0.85 else Vector((1, 0, 0))
    normal = (seed - t0 * seed.dot(t0)).normalized()
    rings = []
    for i in range(n):
        t = tangents[i]
        if i > 0:
            rot = tangents[i - 1].rotation_difference(t)
            normal = (rot @ normal).normalized()
            normal = (normal - t * normal.dot(t)).normalized()
        binormal = t.cross(normal).normalized()
        r = radii[i] if isinstance(radii, (list, tuple)) else radii
        ring = []
        for s in range(sides):
            ang = 2 * math.pi * s / sides
            ring.append(bm.verts.new(pts[i] + (normal * math.cos(ang) + binormal * math.sin(ang)) * r))
        rings.append(ring)

    faces = []
    count = n if closed else n - 1
    for i in range(count):
        r0, r1 = rings[i], rings[(i + 1) % n]
        for s in range(sides):
            sn = (s + 1) % sides
            f = bm.faces.new((r0[s], r0[sn], r1[sn], r1[s]))
            f.material_index = mat_idx
            f.smooth = True
            faces.append(f)
    if cap_ends and not closed:
        for ring, flip in ((rings[0], True), (rings[-1], False)):
            verts = list(reversed(ring)) if flip else ring
            f = bm.faces.new(verts)
            f.material_index = mat_idx
            f.smooth = False
            faces.append(f)
    assign_box_uv(uv_layer, faces, uv_box)
    return faces


# ------------------------------------------------------------------ bodywork
def smoothstep(a, b, x):
    span = b - a
    if abs(span) < 1e-6:
        return 0.0
    t = max(0.0, min(1.0, (x - a) / span))
    return t * t * (3.0 - 2.0 * t)


def arch_cut(y, center_y, radius=0.98):
    dy = abs(y - center_y)
    if dy >= radius:
        return 0.0
    return math.sqrt(max(0.0, radius * radius - dy * dy))


def body_station(y):
    """Smooth roadster planform & elevation at longitudinal y (-5.06 front .. +5.06 rear)."""
    # Rounded nose & tail planform taper (full enough at the tail for the taillight fascia).
    front_u = max(0.0, min(1.0, (y - (-5.06)) / 1.45))
    rear_u = max(0.0, min(1.0, (5.06 - y) / 1.10))
    front_taper = math.sqrt(max(0.02, 1.0 - (1.0 - front_u) ** 2.4))
    rear_taper = math.sqrt(max(0.02, 1.0 - (1.0 - rear_u) ** 2.2))
    haunch = 0.14 * math.exp(-((y - REAR_Y) / 1.3) ** 2) + 0.10 * math.exp(-((y - FRONT_Y) / 1.2) ** 2)
    half_w = (1.92 + haunch) * (0.50 + 0.50 * front_taper) * (0.78 + 0.22 * rear_taper)
    rocker_w = half_w - 0.12

    # Smooth floor lifting gracefully into front splitter and rear diffuser.
    floor_z = 0.44 + 0.16 * smoothstep(-4.4, -5.06, y) + 0.22 * smoothstep(4.25, 5.06, y)
    arch_h = max(arch_cut(y, FRONT_Y, 0.96), arch_cut(y, REAR_Y, 0.98))
    side_low_z = max(floor_z, WHEEL_RADIUS + arch_h * 0.98) if arch_h > 0.02 else floor_z

    # Low sculpted GT nose (kept proud over the front tyre) rising to beltline, door dip, then ducktail.
    nose_drop = smoothstep(-2.40, -5.06, y)
    nose_lip = smoothstep(-4.50, -5.06, y)
    front_crest = 0.09 * math.exp(-((y - FRONT_Y) / 1.05) ** 2)
    tail_rise = smoothstep(1.30, 4.90, y)
    ducktail = 0.16 * smoothstep(4.05, 4.92, y) - 0.22 * smoothstep(4.88, 5.06, y)
    belt_z = 2.02 - 0.40 * nose_drop - 0.36 * nose_lip + front_crest + 0.18 * tail_rise + ducktail
    # Soft door dip where driver's left arm rests (world y = 0.94 => bz = 2.09).
    if -1.0 <= y <= 1.2:
        belt_z -= 0.06 * math.sin(smoothstep(-1.0, 1.2, y) * math.pi)
    belt_z = max(belt_z, side_low_z + 0.11)
    shoulder_z = max(side_low_z + 0.05, belt_z - 0.24)
    hood_crown = 0.14 * (1.0 - smoothstep(-1.65, -4.75, y)) * smoothstep(-5.06, -4.25, y)
    center_z = belt_z + 0.07 + hood_crown
    return half_w, rocker_w, floor_z, side_low_z, shoulder_z, belt_z, center_z


def build_body_shell(bm, uv_layer, mat_paint, mat_trim):
    """Loft a continuous outer roadster shell with rounded ends & seamless open cockpit."""
    ys = sorted(set(
        [round(-5.04 + i * 0.19, 3) for i in range(54)]
        + [-5.06, -4.96, -4.82, -4.60, -1.70, -1.52, -1.25, -0.75, 0.0, 0.85, 1.48, 1.65, 1.92, 4.78, 4.94, 5.06]
        + [FRONT_Y - 0.98, FRONT_Y - 0.70, FRONT_Y - 0.35, FRONT_Y, FRONT_Y + 0.35, FRONT_Y + 0.70, FRONT_Y + 0.98]
        + [REAR_Y - 0.99, REAR_Y - 0.70, REAR_Y - 0.35, REAR_Y, REAR_Y + 0.35, REAR_Y + 0.70, REAR_Y + 0.99]
    ))
    cockpit_y0, cockpit_y1 = -1.50, 1.60
    rings = []

    def profile(y, hw, rw, fz, slz, sz, bz, cz):
        # Smooth opening ramp right at windshield cowl and rear bulkhead.
        in_open = smoothstep(cockpit_y0 - 0.12, cockpit_y0 + 0.12, y) * (1.0 - smoothstep(cockpit_y1 - 0.12, cockpit_y1 + 0.12, y))
        hump = math.exp(-((y - 2.38) / 0.72) ** 2) * (1.0 - in_open)
        arch_f = max(arch_cut(y, FRONT_Y, 1.04), arch_cut(y, REAR_Y, 1.06))
        flare = 0.07 * arch_f
        # Tuck bottom floor edge inboard of tyres over wheel arches so no paint sheet covers the wheels.
        arch_tuck = smoothstep(0.0, 0.30, arch_f)
        chassis_x = rw * (1.0 - arch_tuck) + 1.08 * arch_tuck
        inner_sill_x = min(hw - 0.24, 1.54)
        inner_wall_x = min(hw - 0.34, 1.44)
        tub_floor = 0.56
        top_outer_l = bz + (0.02 if in_open > 0.3 else 0.03)
        top_inner_l = bz - 0.04 * in_open + 0.16 * hump
        # Flatten rear crown slightly so the ducktail arcs cleanly instead of peaking at x=0.
        top_q = (0.62 * bz + 0.38 * cz + 0.02) * (1.0 - in_open) + tub_floor * in_open
        top_mid = (0.35 * bz + 0.65 * cz) * (1.0 - in_open) + (tub_floor - 0.02) * in_open
        mid_side = 0.5 * (slz + sz)
        # Blend the under-fender lip smoothly up into the arch opening.
        lower_outer_z = (fz + 0.06) + (slz - (fz + 0.06)) * arch_tuck
        return [
            (chassis_x * 0.75, y, fz),
            (chassis_x, y, lower_outer_z),
            (hw + flare, y, slz),
            (hw + 0.04 + flare * 0.5, y, mid_side),
            (hw + 0.01, y, sz),
            (hw - 0.10, y, max(sz + 0.04, bz - 0.03)),
            (inner_sill_x, y, top_outer_l),
            (inner_wall_x, y, top_inner_l),
            (0.76, y, top_q),
            (0.0, y, top_mid),
            (-0.76, y, top_q),
            (-inner_wall_x, y, top_inner_l),
            (-inner_sill_x, y, top_outer_l),
            (-(hw - 0.10), y, max(sz + 0.04, bz - 0.03)),
            (-(hw + 0.01), y, sz),
            (-(hw + 0.04 + flare * 0.5), y, mid_side),
            (-(hw + flare), y, slz),
            (-chassis_x, y, lower_outer_z),
            (-chassis_x * 0.75, y, fz),
        ]

    for y in ys:
        rings.append([bm.verts.new(p) for p in profile(y, *body_station(y))])

    m = len(rings[0])
    paint_faces = []
    trim_faces = []
    for i in range(len(rings) - 1):
        y_mid = 0.5 * (ys[i] + ys[i + 1])
        in_tub = cockpit_y0 < y_mid < cockpit_y1
        r0, r1 = rings[i], rings[i + 1]
        for j in range(m):
            jn = (j + 1) % m
            f = bm.faces.new((r0[j], r1[j], r1[jn], r0[jn]))
            f.smooth = True
            if in_tub and 7 <= j <= 11:
                f.material_index = mat_trim
                trim_faces.append(f)
            elif j == m - 1:
                f.material_index = mat_trim
                trim_faces.append(f)
            else:
                f.material_index = mat_paint
                paint_faces.append(f)

    # Rounded front & rear nose/tail caps (smooth fan toward rounded bumper apex!).
    for ring, is_rear in ((rings[0], False), (rings[-1], True)):
        y_apex = 5.14 if is_rear else -5.16
        z_apex = 1.25 if is_rear else 0.96
        center = bm.verts.new((0.0, y_apex, z_apex))
        for j in range(m):
            jn = (j + 1) % m
            tri = (center, ring[j], ring[jn]) if is_rear else (center, ring[jn], ring[j])
            f = bm.faces.new(tri)
            f.material_index = mat_paint
            f.smooth = True
            paint_faces.append(f)

    assign_box_uv(uv_layer, paint_faces, UV_PAINT)
    assign_box_uv(uv_layer, trim_faces, UV_TRIM)

    # Dark recessed wheel-well arch liners strictly INSIDE the body fenders (never poking out!).
    for cy in (FRONT_Y, REAR_Y):
        for side in (-1, 1):
            liner_faces = []
            segs = 18
            inner_r = 0.915
            x_out = side * 1.88
            x_in = side * 1.08
            prev_pair = None
            for s in range(segs + 1):
                ang = math.pi * s / segs
                py = cy - math.cos(ang) * inner_r
                pz = WHEEL_RADIUS + math.sin(ang) * inner_r * 0.99
                vo = bm.verts.new((x_out, py, pz))
                vi = bm.verts.new((x_in, py, pz))
                if prev_pair is not None:
                    quad = (prev_pair[0], vo, vi, prev_pair[1]) if side > 0 else (prev_pair[1], vi, vo, prev_pair[0])
                    f = bm.faces.new(quad)
                    f.material_index = mat_trim
                    f.smooth = True
                    liner_faces.append(f)
                prev_pair = (vo, vi)
            assign_box_uv(uv_layer, liner_faces, UV_GRILLE)
            # Dark flat inner wheel-well wall blocking see-through across the axle.
            wall_verts = [
                bm.verts.new((x_in, cy - math.cos(math.pi * s / segs) * inner_r, WHEEL_RADIUS + math.sin(math.pi * s / segs) * inner_r * 0.99))
                for s in range(segs + 1)
            ]
            wall_verts.append(bm.verts.new((x_in, cy + inner_r, 0.48)))
            wall_verts.append(bm.verts.new((x_in, cy - inner_r, 0.48)))
            wf = bm.faces.new(wall_verts if side > 0 else list(reversed(wall_verts)))
            wf.material_index = mat_trim
            wf.smooth = False
            assign_box_uv(uv_layer, [wf], UV_GRILLE)


def build_exterior_details(bm, uv_layer, mat_paint, mat_trim, mat_glass):
    # Flush front chin splitter & wide low grille intake embedded into the rounded nose.
    add_bevelled_box(bm, uv_layer, (0, -4.92, 0.54), (2.78, 0.56, 0.12), mat_idx=mat_trim, uv_box=UV_GRILLE, bevel=0.05, segs=2)
    add_bevelled_box(bm, uv_layer, (0, -5.04, 0.88), (2.06, 0.24, 0.28), mat_idx=mat_trim, uv_box=UV_GRILLE, bevel=0.04, segs=2)
    # Sleek side rocker skirts flush between the front and rear wheel arches.
    for side in (-1, 1):
        add_bevelled_box(bm, uv_layer, (side * 1.84, -0.05, 0.49), (0.18, 4.10, 0.13), mat_idx=mat_trim, uv_box=UV_GRILLE, bevel=0.03, segs=2)
        # Subtle GT side fender vent tucked cleanly on the outer flank.
        add_bevelled_box(bm, uv_layer, (side * 1.98, -1.78, 1.24), (0.06, 0.72, 0.18), mat_idx=mat_trim, uv_box=UV_GRILLE, bevel=0.02, segs=1)

    # Recessed rear diffuser + quad chrome exhaust tips.
    add_bevelled_box(bm, uv_layer, (0, 4.96, 0.74), (2.70, 0.34, 0.34), mat_idx=mat_trim, uv_box=UV_GRILLE, bevel=0.05, segs=2)
    for fx in (-0.82, -0.41, 0.0, 0.41, 0.82):
        add_bevelled_box(bm, uv_layer, (fx, 5.10, 0.71), (0.05, 0.14, 0.26), mat_idx=mat_trim, uv_box=UV_GRILLE, bevel=0.01, segs=1)
    for side in (-1, 1):
        for off in (-0.15, 0.15):
            ex = side * (1.02 + off)
            add_tube(bm, uv_layer, [(ex, 4.78, 0.71), (ex, 5.16, 0.71)], 0.088, sides=14, mat_idx=mat_trim, uv_box=UV_CHROME, cap_ends=True)

    # Sleek flush front headlight pods tucked proud along the rounded nose slope.
    for side in (-1, 1):
        rot_h = Matrix.Rotation(math.radians(side * 16), 3, "Z") @ Matrix.Rotation(math.radians(16), 3, "X")
        add_bevelled_box(bm, uv_layer, (side * 0.96, -4.88, 1.38), (0.70, 0.24, 0.16), rot=rot_h, mat_idx=mat_trim, uv_box=UV_GRILLE, bevel=0.03, segs=2)
        faces = add_bevelled_box(bm, uv_layer, (side * 0.98, -4.98, 1.40), (0.60, 0.14, 0.12), rot=rot_h, mat_idx=mat_paint, uv_box=UV_HEAD, bevel=0.02, segs=2)
        assign_planar_uv(uv_layer, faces, UV_HEAD, 0, 2, (side * 0.98 - 0.30, side * 0.98 + 0.30), (1.34, 1.46))

    # Flush wide wrap-around rear taillight fascia (aligned with tail cap & Road.tsx TAIL_LIGHT).
    add_bevelled_box(bm, uv_layer, (0, 4.94, 1.88), (2.94, 0.30, 0.34), mat_idx=mat_trim, uv_box=UV_GRILLE, bevel=0.04, segs=1)
    strip_faces = add_bevelled_box(bm, uv_layer, (0, 5.06, 1.89), (1.96, 0.09, 0.085), mat_idx=mat_paint, uv_box=UV_TAIL, bevel=0.02, segs=1)
    assign_planar_uv(uv_layer, strip_faces, UV_TAIL, 0, 2, (-0.98, 0.98), (1.84, 1.94))
    for side in (-1, 1):
        rot_t = Matrix.Rotation(math.radians(side * -10), 3, "Z")
        faces = add_bevelled_box(bm, uv_layer, (side * 1.12, 5.03, 1.88), (0.72, 0.14, 0.25), rot=rot_t, mat_idx=mat_paint, uv_box=UV_TAIL, bevel=0.03, segs=1)
        assign_planar_uv(uv_layer, faces, UV_TAIL, 0, 2, (side * 1.12 - 0.36, side * 1.12 + 0.36), (1.75, 2.01))

    # Clean rear AFTRGLW license plate seated flush in the rounded tail fascia.
    add_bevelled_box(bm, uv_layer, (0, 5.07, 1.36), (1.16, 0.12, 0.56), mat_idx=mat_trim, uv_box=UV_CHROME, bevel=0.02, segs=1)
    pverts = [
        bm.verts.new((-0.54, 5.14, 1.11)),
        bm.verts.new((0.54, 5.14, 1.11)),
        bm.verts.new((0.54, 5.14, 1.61)),
        bm.verts.new((-0.54, 5.14, 1.61)),
    ]
    pf = bm.faces.new(pverts)
    pf.normal_update()
    if pf.normal.y < 0:
        pf.normal_flip()
    pf.material_index = mat_paint
    pf.smooth = False
    for loop in pf.loops:
        co = loop.vert.co
        loop[uv_layer].uv = px_to_uv(UV_PLATE, (0.54 - co.x) / 1.08, (1.63 - co.z) / 0.50)

    # Aerodynamic wing mirrors & flush chrome door handles.
    for side in (-1, 1):
        add_bevelled_box(bm, uv_layer, (side * 1.93, -0.95, 2.04), (0.28, 0.13, 0.08), rot=Matrix.Rotation(math.radians(side * -18), 3, "Z"), mat_idx=mat_paint, uv_box=UV_PAINT, bevel=0.03, segs=1)
        add_bevelled_box(bm, uv_layer, (side * 2.11, -0.88, 2.12), (0.38, 0.22, 0.17), rot=Matrix.Rotation(math.radians(side * -12), 3, "Z"), mat_idx=mat_paint, uv_box=UV_PAINT, bevel=0.05, segs=2)
        add_bevelled_box(bm, uv_layer, (side * 1.91, 0.80, 1.76), (0.05, 0.42, 0.07), mat_idx=mat_trim, uv_box=UV_CHROME, bevel=0.02, segs=1)

    # Sleek raked windshield frame (twist-free parallel-transport tubes) & glass.
    frame_pts = [
        Vector((1.58, -1.52, 1.98)),
        Vector((1.44, -0.96, 2.48)),
        Vector((1.24, -0.36, 2.94)),
        Vector((0.62, -0.24, 3.01)),
        Vector((0.0, -0.21, 3.03)),
        Vector((-0.62, -0.24, 3.01)),
        Vector((-1.24, -0.36, 2.94)),
        Vector((-1.44, -0.96, 2.48)),
        Vector((-1.58, -1.52, 1.98)),
    ]
    add_tube(bm, uv_layer, frame_pts, 0.075, sides=12, mat_idx=mat_trim, uv_box=UV_TRIM, cap_ends=True)

    # Gently curved windshield glass pane fitted tightly inside the frame.
    bot = [Vector((1.55, -1.50, 1.99)), Vector((0.78, -1.66, 2.02)), Vector((0.0, -1.71, 2.03)), Vector((-0.78, -1.66, 2.02)), Vector((-1.55, -1.50, 1.99))]
    top = [Vector((1.23, -0.37, 2.93)), Vector((0.62, -0.25, 3.00)), Vector((0.0, -0.22, 3.02)), Vector((-0.62, -0.25, 3.00)), Vector((-1.23, -0.37, 2.93))]
    bv = [bm.verts.new(p) for p in bot]
    tv = [bm.verts.new(p) for p in top]
    glass_faces = []
    for i in range(4):
        gf = bm.faces.new((bv[i], bv[i + 1], tv[i + 1], tv[i]))
        gf.material_index = mat_glass
        gf.smooth = True
        glass_faces.append(gf)
    assign_box_uv(uv_layer, glass_faces, UV_CHROME)

    # Interior rear-view mirror mounted on header rail.
    add_bevelled_box(bm, uv_layer, (0.0, -0.28, 2.86), (0.05, 0.12, 0.16), mat_idx=mat_trim, uv_box=UV_TRIM, bevel=0.01, segs=1)
    add_bevelled_box(bm, uv_layer, (0.0, -0.31, 2.74), (0.46, 0.08, 0.13), mat_idx=mat_trim, uv_box=UV_TRIM, bevel=0.02, segs=1)


def build_interior(bm, uv_layer, mat_trim):
    """Open cockpit aligned to driverPose.ts (driver sits at +X, facing -Y)."""
    # Rear tonneau bulkhead tucked beneath the painted deck while roll hoops emerge cleanly.
    add_bevelled_box(bm, uv_layer, (0.0, 1.66, 1.24), (3.06, 0.40, 1.24), mat_idx=mat_trim, uv_box=UV_TRIM, bevel=0.08, segs=2)

    # Center console tunnel & armrest + shifter.
    add_bevelled_box(bm, uv_layer, (0.0, 0.10, 1.00), (0.56, 3.05, 0.86), mat_idx=mat_trim, uv_box=UV_TRIM, bevel=0.08, segs=2)
    add_bevelled_box(bm, uv_layer, (0.0, -0.66, 1.54), (0.12, 0.12, 0.34), rot=Matrix.Rotation(math.radians(-10), 3, "X"), mat_idx=mat_trim, uv_box=UV_CHROME, bevel=0.02, segs=1)
    add_bevelled_box(bm, uv_layer, (0.0, -0.63, 1.76), (0.15, 0.15, 0.15), mat_idx=mat_trim, uv_box=UV_CHROME, bevel=0.05, segs=2)

    # Curved dashboard cowl seamlessly meeting windshield base (y = -1.52).
    add_bevelled_box(bm, uv_layer, (0.0, -1.24, 1.78), (3.08, 0.78, 0.54), mat_idx=mat_trim, uv_box=UV_TRIM, bevel=0.11, segs=2)
    add_bevelled_box(bm, uv_layer, (0.82, -1.16, 2.08), (0.94, 0.52, 0.22), mat_idx=mat_trim, uv_box=UV_TRIM, bevel=0.07, segs=2)
    dial_faces = add_bevelled_box(bm, uv_layer, (0.82, -0.89, 1.96), (0.80, 0.06, 0.22), mat_idx=mat_trim, uv_box=UV_DASH, bevel=0.01, segs=1)
    assign_planar_uv(uv_layer, dial_faces, UV_DASH, 0, 2, (0.42, 1.22), (1.85, 2.07))

    # Twin contoured sport bucket seats (cushion top z=1.20 => world y=0.54, backrest front ~y=0.76..0.98).
    for side in (-1, 1):
        sx = side * 0.86
        add_bevelled_box(bm, uv_layer, (sx, 0.24, 0.99), (1.02, 1.08, 0.36), rot=Matrix.Rotation(math.radians(6), 3, "X"), mat_idx=mat_trim, uv_box=UV_TRIM, bevel=0.10, segs=2)
        for bx in (-0.45, 0.45):
            add_bevelled_box(bm, uv_layer, (sx + bx, 0.26, 1.18), (0.19, 0.96, 0.28), rot=Matrix.Rotation(math.radians(6), 3, "X"), mat_idx=mat_trim, uv_box=UV_TRIM, bevel=0.07, segs=2)
        add_bevelled_box(bm, uv_layer, (sx, 0.95, 1.88), (0.94, 0.28, 1.32), rot=Matrix.Rotation(math.radians(16), 3, "X"), mat_idx=mat_trim, uv_box=UV_TRIM, bevel=0.10, segs=2)
        for bx in (-0.41, 0.41):
            add_bevelled_box(bm, uv_layer, (sx + bx, 0.86, 1.86), (0.19, 0.30, 1.16), rot=Matrix.Rotation(math.radians(16), 3, "X"), mat_idx=mat_trim, uv_box=UV_TRIM, bevel=0.07, segs=2)
        add_bevelled_box(bm, uv_layer, (sx, 1.13, 2.58), (0.56, 0.24, 0.40), rot=Matrix.Rotation(math.radians(14), 3, "X"), mat_idx=mat_trim, uv_box=UV_TRIM, bevel=0.09, segs=2)
        for px in (-0.13, 0.13):
            add_tube(bm, uv_layer, [(sx + px, 1.04, 2.30), (sx + px, 1.12, 2.54)], 0.028, sides=8, mat_idx=mat_trim, uv_box=UV_CHROME)

        # Twist-free brushed-metal roll hoop anchored squarely into the rear bulkhead/deck!
        hoop_pts = []
        for k in range(13):
            a = math.pi * k / 12.0
            hoop_pts.append((sx + math.cos(a) * 0.36, 1.66, 1.98 + math.sin(a) * 0.82))
        add_tube(bm, uv_layer, hoop_pts, 0.064, sides=12, mat_idx=mat_trim, uv_box=UV_CHROME, cap_ends=False)

    # Steering wheel aligned to driverPose.ts TARGETS.handR (-0.20, 0.97, -0.18) -> Blender (+0.44, -0.40, 2.16).
    sw_center = Vector((0.78, -0.40, 1.84))
    sw_tilt = Matrix.Rotation(math.radians(-20), 3, "X")
    segs = 32
    sw_r = 0.46
    ring_pts = [sw_center + sw_tilt @ Vector((math.cos(2 * math.pi * i / segs) * sw_r, 0.0, math.sin(2 * math.pi * i / segs) * sw_r)) for i in range(segs)]
    add_tube(bm, uv_layer, ring_pts, 0.050, sides=10, mat_idx=mat_trim, uv_box=UV_TRIM, closed=True)
    add_tube(bm, uv_layer, [sw_center + sw_tilt @ Vector((0, -0.60, 0)), sw_center], 0.11, sides=10, mat_idx=mat_trim, uv_box=UV_TRIM)
    add_bevelled_box(bm, uv_layer, sw_center, (0.28, 0.10, 0.24), rot=sw_tilt, mat_idx=mat_trim, uv_box=UV_TRIM, bevel=0.05, segs=2)
    for ang_deg in (180, 0, -90):
        a = math.radians(ang_deg)
        spoke_end = sw_center + sw_tilt @ Vector((math.cos(a) * sw_r, 0.0, math.sin(a) * sw_r))
        add_tube(bm, uv_layer, [sw_center, spoke_end], 0.04, sides=8, mat_idx=mat_trim, uv_box=UV_CHROME)


def build_body_object(mats, mat_names):
    bm = bmesh.new()
    uv_layer = bm.loops.layers.uv.new("UVMap")
    mat_paint = mat_names.index("Paint")
    mat_glass = mat_names.index("Glass")
    mat_trim = mat_names.index("Trim")

    build_body_shell(bm, uv_layer, mat_paint, mat_trim)
    build_exterior_details(bm, uv_layer, mat_paint, mat_trim, mat_glass)
    build_interior(bm, uv_layer, mat_trim)

    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    # Mark crease edges over 46 deg sharp so WeightedNormal keeps smooth flanks crisp.
    sharp_limit = math.radians(46.0)
    for edge in bm.edges:
        if len(edge.link_faces) == 2:
            angle = edge.calc_face_angle(0.0)
            edge.smooth = angle < sharp_limit
    mesh = bpy.data.meshes.new("body")
    bm.to_mesh(mesh)
    bm.free()
    for name in mat_names:
        mesh.materials.append(mats[name])
    obj = bpy.data.objects.new("body", mesh)
    wn = obj.modifiers.new("WeightedNormal", "WEIGHTED_NORMAL")
    wn.keep_sharp = True
    bpy.context.scene.collection.objects.link(obj)
    return obj


# ------------------------------------------------------------------ wheels
def build_wheel_object(name, location, side, mats, mat_names):
    bm = bmesh.new()
    uv_layer = bm.loops.layers.uv.new("UVMap")
    mat_rim = mat_names.index("Rim")
    mat_tyre = mat_names.index("Tyre")

    half_w = TYRE_WIDTH / 2.0
    tyre_profile = [
        (-half_w + 0.04, RIM_RADIUS),
        (-half_w, RIM_RADIUS + 0.08),
        (-half_w - 0.02, RIM_RADIUS + 0.17),
        (-half_w + 0.02, WHEEL_RADIUS - 0.05),
        (-half_w + 0.09, WHEEL_RADIUS),
        (half_w - 0.09, WHEEL_RADIUS),
        (half_w - 0.02, WHEEL_RADIUS - 0.05),
        (half_w + 0.02, RIM_RADIUS + 0.17),
        (half_w, RIM_RADIUS + 0.08),
        (half_w - 0.04, RIM_RADIUS),
    ]
    segs = 32
    rings = []
    for s in range(segs):
        ang = 2 * math.pi * s / segs
        cy, cz = math.cos(ang), math.sin(ang)
        rings.append([bm.verts.new((px, cy * pr, cz * pr)) for px, pr in tyre_profile])
    tyre_faces = []
    p_len = len(tyre_profile)
    for s in range(segs):
        r0, r1 = rings[s], rings[(s + 1) % segs]
        for j in range(p_len):
            jn = (j + 1) % p_len
            f = bm.faces.new((r0[j], r1[j], r1[jn], r0[jn]))
            f.material_index = mat_tyre
            f.smooth = True
            tyre_faces.append(f)
    assign_box_uv(uv_layer, tyre_faces, UV_GRILLE)

    x_face = side * (half_w - 0.08)
    rim_faces = []
    center_v = bm.verts.new((x_face - side * 0.04, 0.0, 0.0))
    ring_out = [bm.verts.new((x_face, math.cos(2 * math.pi * s / segs) * RIM_RADIUS, math.sin(2 * math.pi * s / segs) * RIM_RADIUS)) for s in range(segs)]
    for s in range(segs):
        sn = (s + 1) % segs
        tri = (center_v, ring_out[s], ring_out[sn]) if side > 0 else (center_v, ring_out[sn], ring_out[s])
        f = bm.faces.new(tri)
        f.material_index = mat_rim
        f.smooth = False
        rim_faces.append(f)
    for f in rim_faces:
        for loop in f.loops:
            co = loop.vert.co
            u = 0.5 + (co.y / RIM_RADIUS) * 0.46
            v = 0.5 + (co.z / RIM_RADIUS) * 0.46
            loop[uv_layer].uv = px_to_uv(UV_RIM, u, v)

    barrel_pts = [
        (side * (half_w + 0.01), RIM_RADIUS + 0.02),
        (side * (half_w - 0.02), RIM_RADIUS + 0.01),
        (x_face, RIM_RADIUS * 0.90),
        (-side * (half_w - 0.08), RIM_RADIUS * 0.90),
    ]
    b_rings = [[bm.verts.new((px, math.cos(2 * math.pi * s / segs) * pr, math.sin(2 * math.pi * s / segs) * pr)) for px, pr in barrel_pts] for s in range(segs)]
    barrel_faces = []
    for s in range(segs):
        r0, r1 = b_rings[s], b_rings[(s + 1) % segs]
        for j in range(len(barrel_pts) - 1):
            quad = (r0[j], r1[j], r1[j + 1], r0[j + 1]) if side > 0 else (r0[j], r0[j + 1], r1[j + 1], r1[j])
            f = bm.faces.new(quad)
            f.material_index = mat_rim
            f.smooth = True
            barrel_faces.append(f)
    # Keep barrel UVs strictly on the polished rim lip ring so rimUvCircle stays exact.
    for f in barrel_faces:
        for loop in f.loops:
            co = loop.vert.co
            ln = max(1e-6, math.hypot(co.y, co.z))
            loop[uv_layer].uv = px_to_uv(UV_RIM, 0.5 + (co.y / ln) * 0.455, 0.5 + (co.z / ln) * 0.455)

    # Sculpted 3D 5-twin-spoke alloy arms proud of the rim disc (mapped into UV_RIM for wheelBlur).
    spoke_x = side * (half_w - 0.045)
    for i in range(5):
        base_ang = i * 2 * math.pi / 5.0
        for off in (-0.11, 0.11):
            ang = base_ang + off
            r_in, r_out = RIM_RADIUS * 0.24, RIM_RADIUS * 0.90
            r_mid = 0.5 * (r_in + r_out)
            cy = math.cos(ang) * r_mid
            cz = math.sin(ang) * r_mid
            rot_s = Matrix.Rotation(ang, 3, "X")
            s_faces = add_bevelled_box(
                bm,
                uv_layer,
                (spoke_x, cy, cz),
                (0.055, r_out - r_in, 0.058),
                rot=rot_s,
                mat_idx=mat_rim,
                uv_box=UV_RIM,
                bevel=0.012,
                segs=1,
            )
            for f in s_faces:
                for loop in f.loops:
                    co = loop.vert.co
                    loop[uv_layer].uv = px_to_uv(
                        UV_RIM,
                        0.5 + (co.y / RIM_RADIUS) * 0.455,
                        0.5 + (co.z / RIM_RADIUS) * 0.455,
                    )

    # Raised machined center hub cap.
    hub_faces = add_tube(
        bm,
        uv_layer,
        [(spoke_x - side * 0.04, 0.0, 0.0), (spoke_x + side * 0.045, 0.0, 0.0)],
        RIM_RADIUS * 0.22,
        sides=18,
        mat_idx=mat_rim,
        uv_box=UV_RIM,
        cap_ends=True,
    )
    for f in hub_faces:
        for loop in f.loops:
            co = loop.vert.co
            loop[uv_layer].uv = px_to_uv(
                UV_RIM,
                0.5 + (co.y / RIM_RADIUS) * 0.455,
                0.5 + (co.z / RIM_RADIUS) * 0.455,
            )

    for f in bm.faces:
        if f.material_index == mat_rim:
            f.smooth = True
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    mesh = bpy.data.meshes.new(name)
    bm.to_mesh(mesh)
    bm.free()
    for m_name in mat_names:
        mesh.materials.append(mats[m_name])
    obj = bpy.data.objects.new(name, mesh)
    obj.location = location
    bpy.context.scene.collection.objects.link(obj)
    return obj


# ------------------------------------------------------------------ preview render
def render_previews(out_dir):
    os.makedirs(out_dir, exist_ok=True)
    scene = bpy.context.scene
    scene.render.engine = "CYCLES"
    scene.cycles.device = "CPU"
    scene.cycles.samples = 24
    scene.cycles.use_denoising = True
    scene.cycles.denoiser = "OPENIMAGEDENOISE"
    scene.render.resolution_x = 960
    scene.render.resolution_y = 540
    scene.view_settings.view_transform = "Khronos PBR Neutral"
    world = bpy.data.worlds.new("preview_world")
    bg = world.node_tree.nodes["Background"]
    bg.inputs["Color"].default_value = (0.72, 0.45, 0.62, 1.0)
    bg.inputs["Strength"].default_value = 0.85
    scene.world = world

    sun_data = bpy.data.lights.new("sun", "SUN")
    sun_data.energy = 3.8
    sun_data.color = (1.0, 0.82, 0.64)
    sun = bpy.data.objects.new("sun", sun_data)
    sun.rotation_euler = (math.radians(52), math.radians(15), math.radians(-35))
    scene.collection.objects.link(sun)

    bpy.ops.mesh.primitive_plane_add(size=40, location=(0, 0, 0))
    ground = bpy.context.active_object
    gm = bpy.data.materials.new("ground")
    gm.node_tree.nodes["Principled BSDF"].inputs["Base Color"].default_value = (0.09, 0.06, 0.14, 1.0)
    gm.node_tree.nodes["Principled BSDF"].inputs["Roughness"].default_value = 0.35
    ground.data.materials.append(gm)

    # Preview tint + lamp glow approximating Car.tsx shader.
    paint_mat = bpy.data.materials["Paint"]
    nt = paint_mat.node_tree
    bsdf = nt.nodes["Principled BSDF"]
    tex = next(n for n in nt.nodes if n.bl_idname == "ShaderNodeTexImage")
    mix = nt.nodes.new("ShaderNodeMix")
    mix.data_type = "RGBA"
    mix.blend_type = "MULTIPLY"
    mix.inputs["Factor"].default_value = 0.92
    mix.inputs["B"].default_value = (0.015, 0.045, 0.36, 1.0)
    a = tex.outputs["Alpha"]
    lo = nt.nodes.new("ShaderNodeMath"); lo.operation = "SUBTRACT"; lo.inputs[0].default_value = 1.0; nt.links.new(a, lo.inputs[1])
    lo2 = nt.nodes.new("ShaderNodeMath"); lo2.operation = "MULTIPLY"; lo2.inputs[1].default_value = 2.0; nt.links.new(lo.outputs[0], lo2.inputs[0])
    hi = nt.nodes.new("ShaderNodeMath"); hi.operation = "SUBTRACT"; hi.inputs[1].default_value = 0.25; nt.links.new(a, hi.inputs[0])
    hi2 = nt.nodes.new("ShaderNodeMath"); hi2.operation = "MULTIPLY"; hi2.inputs[1].default_value = 4.0; nt.links.new(hi.outputs[0], hi2.inputs[0])
    pm = nt.nodes.new("ShaderNodeMath"); pm.operation = "MINIMUM"; pm.use_clamp = True; nt.links.new(lo2.outputs[0], pm.inputs[0]); nt.links.new(hi2.outputs[0], pm.inputs[1])
    nt.links.new(pm.outputs[0], mix.inputs["Factor"])
    nt.links.new(tex.outputs["Color"], mix.inputs["A"])
    nt.links.new(mix.outputs["Result"], bsdf.inputs["Base Color"])

    cam_data = bpy.data.cameras.new("cam")
    cam_data.lens = 42.0
    cam = bpy.data.objects.new("cam", cam_data)
    scene.collection.objects.link(cam)
    scene.camera = cam

    views = {
        "rear34": ((6.2, 10.6, 3.2), (0.0, 0.4, 1.25)),
        "front34": ((6.6, -10.8, 2.7), (0.0, -0.3, 1.15)),
        "side": ((11.2, 0.0, 2.0), (0.0, 0.0, 1.15)),
        "cockpit": ((2.6, 4.4, 3.9), (0.5, -0.6, 1.6)),
    }
    for name, (loc, tgt) in views.items():
        cam.location = loc
        direction = (Vector(tgt) - Vector(loc)).normalized()
        cam.rotation_euler = direction.to_track_quat("-Z", "Y").to_euler()
        scene.render.filepath = os.path.join(out_dir, f"{name}.png")
        bpy.ops.render.render(write_still=True)
        print("PREVIEW", scene.render.filepath)


def main():
    argv = sys.argv[sys.argv.index("--") + 1 :] if "--" in sys.argv else sys.argv[1:]
    parser = argparse.ArgumentParser()
    parser.add_argument("output")
    parser.add_argument("--preview", default=None)
    args = parser.parse_args(argv)

    bpy.ops.wm.read_factory_settings(use_empty=True)
    atlas = build_atlas()
    mats, mat_names = make_materials(atlas)
    body = build_body_object(mats, mat_names)
    wheels = [
        build_wheel_object("wheel_front_l", (TRACK_X, FRONT_Y, WHEEL_RADIUS), 1, mats, mat_names),
        build_wheel_object("wheel_front_r", (-TRACK_X, FRONT_Y, WHEEL_RADIUS), -1, mats, mat_names),
        build_wheel_object("wheel_rear_l", (TRACK_X, REAR_Y, WHEEL_RADIUS), 1, mats, mat_names),
        build_wheel_object("wheel_rear_r", (-TRACK_X, REAR_Y, WHEEL_RADIUS), -1, mats, mat_names),
    ]

    total_tris = 0
    for obj in [body] + wheels:
        deps = bpy.context.evaluated_depsgraph_get()
        ev = obj.evaluated_get(deps)
        me = ev.to_mesh()
        me.calc_loop_triangles()
        tris = len(me.loop_triangles)
        total_tris += tris
        print(f"MESH {obj.name}: {tris} tris")
        ev.to_mesh_clear()
    print(f"TOTAL TRIS: {total_tris}")

    os.makedirs(os.path.dirname(os.path.abspath(args.output)), exist_ok=True)
    bpy.ops.object.select_all(action="DESELECT")
    for obj in [body] + wheels:
        obj.select_set(True)
    bpy.ops.export_scene.gltf(
        filepath=args.output,
        export_format="GLB",
        use_selection=True,
        export_yup=True,
        export_apply=True,
        export_image_format="WEBP",
    )
    print("EXPORTED", args.output)

    if args.preview:
        render_previews(args.preview)


if __name__ == "__main__":
    main()
