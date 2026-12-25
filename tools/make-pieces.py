"""Generate THE GETAWAY city piece set.

Every piece is drawn at 2x tile size (128 px for a 43 px tile) with hard edges
and flat fills, so it stays sharp when the board is drawn at phone size.
Road pieces connect by neighbour: the caller picks the piece from the grid.
"""
from PIL import Image, ImageDraw, ImageFilter
import numpy as np, os, math

S = 128                    # 2x a 43 px tile
OUT = '/tmp/gw/phaser/public/assets/pieces'
os.makedirs(OUT, exist_ok=True)
rng = np.random.default_rng(4)

ASPHALT = (26, 32, 42)
ASPHALT2 = (31, 38, 49)
PAINT = (232, 240, 246)
KERB = (108, 128, 142)
KERB_DARK = (44, 58, 70)
SIDEWALK = (52, 62, 74)
ROOF = (58, 68, 78)
ROOF_DARK = (36, 44, 52)
PARAPET = (128, 156, 172)


def asphalt_tile(size=S, seed=0):
    r = np.random.default_rng(seed)
    a = np.zeros((size, size, 3), np.float32)
    a[..., 0] = ASPHALT[0]; a[..., 1] = ASPHALT[1]; a[..., 2] = ASPHALT[2]
    grain = r.normal(0, 5.5, (size, size, 1)).repeat(3, axis=2)
    a += grain
    img = Image.fromarray(np.clip(a, 0, 255).astype(np.uint8), 'RGB').convert('RGBA')
    return img


def road_piece(kind, seed=0):
    """kind: ns, ew, ne, nw, se, sw, tnes, tnew, tnsw, tsew, cross, dead"""
    img = asphalt_tile(S, seed)
    d = ImageDraw.Draw(img)
    w = max(2, S // 16)          # paint width
    mid = S // 2
    kerb_w = max(3, S // 14)

    arms = {
        'ns': {'n', 's'}, 'ew': {'e', 'w'},
        'ne': {'n', 'e'}, 'nw': {'n', 'w'}, 'se': {'s', 'e'}, 'sw': {'s', 'w'},
        'tnes': {'n', 'e', 's'}, 'tnew': {'n', 'e', 'w'}, 'tnsw': {'n', 's', 'w'}, 'tsew': {'s', 'e', 'w'},
        'cross': {'n', 'e', 's', 'w'}, 'dead': {'n'},
    }[kind]

    # kerbs on every side that is not an arm
    if 'n' not in arms: d.rectangle([0, 0, S, kerb_w], fill=KERB)
    if 's' not in arms: d.rectangle([0, S - kerb_w, S, S], fill=KERB)
    if 'w' not in arms: d.rectangle([0, 0, kerb_w, S], fill=KERB)
    if 'e' not in arms: d.rectangle([S - kerb_w, 0, S, S], fill=KERB)
    # kerb shadow just inside the paint
    if 'n' not in arms: d.rectangle([0, kerb_w, S, kerb_w + 2], fill=KERB_DARK)
    if 's' not in arms: d.rectangle([0, S - kerb_w - 2, S, S - kerb_w], fill=KERB_DARK)
    if 'w' not in arms: d.rectangle([kerb_w, 0, kerb_w + 2, S], fill=KERB_DARK)
    if 'e' not in arms: d.rectangle([S - kerb_w - 2, 0, S - kerb_w, S], fill=KERB_DARK)

    # centre dashes along the arms
    dash, gap = S // 4, S // 6
    if 'n' in arms and 's' in arms:
        y = 0
        while y < S:
            d.rectangle([mid - w // 2, y, mid + w // 2, min(S, y + dash)], fill=PAINT)
            y += dash + gap
    elif 'n' in arms:
        d.rectangle([mid - w // 2, 0, mid + w // 2, S // 2], fill=PAINT)
    elif 's' in arms:
        d.rectangle([mid - w // 2, S // 2, mid + w // 2, S], fill=PAINT)
    if 'e' in arms and 'w' in arms:
        x = 0
        while x < S:
            d.rectangle([x, mid - w // 2, min(S, x + dash), mid + w // 2], fill=PAINT)
            x += dash + gap
    elif 'w' in arms:
        d.rectangle([0, mid - w // 2, S // 2, mid + w // 2], fill=PAINT)
    elif 'e' in arms:
        d.rectangle([S // 2, mid - w // 2, S, mid + w // 2], fill=PAINT)

    # edge lines on the arms, stopping short of the junction
    if 'n' in arms:
        d.rectangle([kerb_w + 4, 0, kerb_w + 4 + w, S // 2 - 8], fill=PAINT)
        d.rectangle([S - kerb_w - 4 - w, 0, S - kerb_w - 4, S // 2 - 8], fill=PAINT)
    if 's' in arms:
        d.rectangle([kerb_w + 4, S // 2 + 8, kerb_w + 4 + w, S], fill=PAINT)
        d.rectangle([S - kerb_w - 4 - w, S // 2 + 8, S - kerb_w - 4, S], fill=PAINT)
    if 'w' in arms:
        d.rectangle([0, kerb_w + 4, S // 2 - 8, kerb_w + 4 + w], fill=PAINT)
        d.rectangle([0, S - kerb_w - 4 - w, S // 2 - 8, S - kerb_w - 4], fill=PAINT)
    if 'e' in arms:
        d.rectangle([S // 2 + 8, kerb_w + 4, S, kerb_w + 4 + w], fill=PAINT)
        d.rectangle([S // 2 + 8, S - kerb_w - 4 - w, S, S - kerb_w - 4], fill=PAINT)
    return img


def crosswalk(axis):
    """Zebra overlay for a junction approach. axis: 'n','s','e','w'."""
    img = Image.new('RGBA', (S, S), (0, 0, 0, 0))
    d = ImageDraw.Draw(img)
    bars, bw = 5, S // 14
    span = S * 0.62
    if axis in 'ns':
        y0 = 0 if axis == 'n' else S - span
        for i in range(bars):
            x = S * 0.19 + i * (S * 0.62 / bars)
            d.rectangle([x, y0, x + bw, y0 + span], fill=PAINT + (235,))
    else:
        x0 = 0 if axis == 'w' else S - span
        for i in range(bars):
            y = S * 0.19 + i * (S * 0.62 / bars)
            d.rectangle([x0, y, x0 + span, y + bw], fill=PAINT + (235,))
    return img


def block_piece(w_cells, h_cells, seed=0, notch=None):
    """A building footprint of w_cells x h_cells tiles with a parapet and roof kit."""
    W, H = S * w_cells, S * h_cells
    img = Image.new('RGBA', (W, H), (0, 0, 0, 0))
    d = ImageDraw.Draw(img)
    pad = max(3, S // 12)
    d.rectangle([pad, pad, W - pad, H - pad], fill=ROOF_DARK)          # wall shadow
    d.rectangle([pad, pad, W - pad - 4, H - pad - 4], fill=ROOF)       # roof
    d.rectangle([pad, pad, W - pad - 4, H - pad - 4], outline=PARAPET, width=max(2, S // 22))
    d.rectangle([pad, pad, W - pad - 4, pad + max(3, S // 18)], fill=PARAPET)  # lit parapet top
    r = np.random.default_rng(seed)
    # rooftop kit: vents, a tank, a skylight
    for _ in range(max(2, w_cells * h_cells)):
        kx = int(r.integers(pad + 10, W - pad - 40))
        ky = int(r.integers(pad + 10, H - pad - 40))
        kw = int(r.integers(S // 6, S // 3))
        kind = int(r.integers(0, 3))
        if kind == 0:
            d.rectangle([kx, ky, kx + kw, ky + kw // 2], fill=(30, 38, 46))
            d.rectangle([kx, ky, kx + kw, ky + max(2, kw // 8)], fill=(96, 122, 138))
        elif kind == 1:
            d.ellipse([kx, ky, kx + kw // 2, ky + kw // 2], fill=(44, 56, 66), outline=(120, 148, 164))
        else:
            d.rectangle([kx, ky, kx + kw, ky + kw // 2], fill=(18, 24, 30))
            d.rectangle([kx + 3, ky + 3, kx + kw - 3, ky + kw // 2 - 3], fill=(120, 200, 220, 180))
    return img


def prop(name):
    img = Image.new('RGBA', (S // 2, S // 2), (0, 0, 0, 0))
    d = ImageDraw.Draw(img)
    s = S // 2
    if name == 'car':
        d.rectangle([s * 0.12, s * 0.3, s * 0.88, s * 0.7], fill=(10, 14, 20, 255))
        d.rectangle([s * 0.22, s * 0.36, s * 0.78, s * 0.64], fill=(30, 40, 52, 255))
        d.rectangle([s * 0.28, s * 0.4, s * 0.72, s * 0.5], fill=(120, 170, 190, 150))
        d.rectangle([s * 0.84, s * 0.34, s * 0.88, s * 0.44], fill=(255, 90, 100, 220))
        d.rectangle([s * 0.12, s * 0.34, s * 0.16, s * 0.44], fill=(255, 230, 180, 200))
    elif name == 'bin':
        d.rectangle([s * 0.3, s * 0.3, s * 0.7, s * 0.7], fill=(38, 50, 60, 255))
        d.rectangle([s * 0.3, s * 0.3, s * 0.7, s * 0.42], fill=(96, 126, 144, 200))
    elif name == 'barrier':
        d.rectangle([s * 0.1, s * 0.42, s * 0.9, s * 0.58], fill=(200, 90, 42, 255))
        d.rectangle([s * 0.4, s * 0.42, s * 0.6, s * 0.58], fill=(232, 238, 242, 220))
    elif name == 'plant':
        d.ellipse([s * 0.22, s * 0.22, s * 0.78, s * 0.78], fill=(28, 58, 44, 255))
        d.ellipse([s * 0.3, s * 0.3, s * 0.62, s * 0.62], fill=(48, 92, 66, 220))
    elif name == 'barrel':
        d.ellipse([s * 0.28, s * 0.28, s * 0.72, s * 0.72], fill=(28, 34, 42, 255))
        d.ellipse([s * 0.4, s * 0.4, s * 0.6, s * 0.6], fill=(255, 150, 70, 230))
    elif name == 'trafficlight':
        d.rectangle([s * 0.42, s * 0.2, s * 0.58, s * 0.8], fill=(12, 18, 24, 255))
        d.ellipse([s * 0.44, s * 0.24, s * 0.56, s * 0.36], fill=(255, 90, 100, 240))
        d.ellipse([s * 0.44, s * 0.42, s * 0.56, s * 0.54], fill=(255, 190, 90, 160))
        d.ellipse([s * 0.44, s * 0.6, s * 0.56, s * 0.72], fill=(110, 220, 160, 160))
    elif name == 'streetlight':
        d.rectangle([s * 0.46, s * 0.2, s * 0.54, s * 0.9], fill=(14, 20, 26, 255))
        d.ellipse([s * 0.36, s * 0.12, s * 0.64, s * 0.3], fill=(255, 226, 170, 240))
    elif name == 'billboard':
        d.rectangle([s * 0.08, s * 0.22, s * 0.92, s * 0.66], fill=(16, 22, 30, 255))
        d.rectangle([s * 0.12, s * 0.26, s * 0.88, s * 0.62], fill=(40, 200, 220, 90))
        d.rectangle([s * 0.12, s * 0.26, s * 0.88, s * 0.32], fill=(220, 80, 220, 180))
    return img


pieces = {}
for kind in ['ns', 'ew', 'ne', 'nw', 'se', 'sw', 'tnes', 'tnew', 'tnsw', 'tsew', 'cross', 'dead']:
    pieces[f'road_{kind}'] = road_piece(kind)
for axis in ['n', 's', 'e', 'w']:
    pieces[f'cross_{axis}'] = crosswalk(axis)
pieces['block_1x1'] = block_piece(1, 1, seed=1)
pieces['block_2x2'] = block_piece(2, 2, seed=2)
pieces['block_2x1'] = block_piece(2, 1, seed=3)
pieces['block_1x2'] = block_piece(1, 2, seed=4)
for name in ['car', 'bin', 'barrier', 'plant', 'barrel', 'trafficlight', 'streetlight', 'billboard']:
    pieces[f'prop_{name}'] = prop(name)

total = 0
for name, img in pieces.items():
    path = f'{OUT}/{name}.webp'
    img.save(path, 'WEBP', quality=88, method=6)
    total += os.path.getsize(path)
print('pieces', len(pieces), 'total', total // 1024, 'KB')

# contact sheet for review
cell = 128
cols = 8
rows = (len(pieces) + cols - 1) // cols
sheet = Image.new('RGB', (cols * cell, rows * cell), (8, 10, 14))
for i, (name, img) in enumerate(pieces.items()):
    thumb = img.copy()
    thumb.thumbnail((cell - 8, cell - 8))
    sheet.paste(thumb, ((i % cols) * cell + 4, (i // cols) * cell + 4), thumb)
sheet.resize((cols * cell, rows * cell)).save('/downloads/pieces-sheet.png')
print('sheet saved')
