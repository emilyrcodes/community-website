"""Procedural textures (sRGB JPEG): petal, lily pad (colour + normal) and a seamless lake-floor tile (colour + normal).

Images follow the glTF convention: uv (0, 0) is the first (top-left) pixel, so upload them without flipping.
Normal maps: red = lean along +u, green = lean along +v, blue = up (128 = none).
"""
import math
import multiprocessing as mp
import os
import random
import sys
from lib.geo import smoothstep, clamp
from lib.noise import perlin, fbm, hash01
from lib.jpeg import encode_jpeg
from lotus import PETAL_S, PETAL_HALF
import veins

PROCS = 4
PAD_SPAN = 1.08        # the pad texture shows -PAD_SPAN .. PAD_SPAN
BED_TILE = 2.6         # metres across one repeat of the floor texture


def mixc(a, b, t):
    return tuple(a[k] + (b[k] - a[k]) * t for k in range(3))


def put(row, c):
    for v in c:
        row.append(max(0, min(255, int(v * 255 + 0.5))))


def rows(fn, n):
    with mp.get_context('fork').Pool(PROCS) as p:
        return b''.join(p.map(fn, range(n), chunksize=8))


# ------------------------------------------------------------------ petal
PS = 1024


def _petal_row(y):
    t = (y + 0.5) / PS; u = clamp((t - 0.02) / 0.96); row = bytearray()
    WHITE, PALE, MID, TIP = (1.0, 0.988, 0.980), (1.0, 0.968, 0.972), (1.0, 0.925, 0.948), (0.990, 0.735, 0.835)
    for x in range(PS):
        s = (x + 0.5) / PS
        if s > 0.965:
            row += b'\xff\xff\xff'; continue
        k = 0 if s < 0.32 else 1 if s < 0.64 else 2
        v = (s - PETAL_S[k]) / PETAL_HALF; av = min(1.0, abs(v)); z = 13.7 * k
        blot = fbm(v * 1.6, u * 2.2, z, 3)
        # where the pink begins: a soft flame shape, further down at the edges
        q = u + 0.16 * av * av + 0.13 * blot + 0.035 * perlin(v * 9, u * 1.4, z + 5)
        c = mixc(WHITE, PALE, smoothstep(0.05, 0.40, q)); c = mixc(c, MID, smoothstep(0.38, 0.80, q)); c = mixc(c, TIP, smoothstep(0.76, 1.14, q))
        # fine lengthwise veins, wandering a little and fading in from the base
        w = v * 9.5 + 0.35 * perlin(v * 2.0, u * 2.4, z + 20) + 0.06 * perlin(v * 14, u * 9, z)
        a = abs(math.sin(math.pi * w)); vein = (1 - a) ** 5
        w2 = v * 19 + 0.5 * perlin(v * 3.0, u * 3.0, z + 40); vein2 = (1 - abs(math.sin(math.pi * w2))) ** 4 * smoothstep(0.25, 0.6, u)
        st = (0.55 + 0.45 * smoothstep(0.1, 0.7, u)) * (0.75 + 0.5 * perlin(v * 5, u * 5, z + 9))
        d = 0.055 * vein * st + 0.028 * vein2 * st
        silk = 0.012 * perlin(v * 42, u * 5, z + 60)                       # satin streaks between them
        c = (c[0] - d * 0.30 + silk, c[1] - d * 1.25 + silk, c[2] - d * 0.85 + silk)
        c = mixc(c, (1.0, 0.99, 0.975), 0.35 * math.exp(-(v / 0.045) ** 2) * smoothstep(0.95, 0.5, u))   # pale midrib
        c = mixc(c, (0.90, 0.955, 0.80), 0.55 * smoothstep(0.16, 0.0, u))                              # green blush at the foot
        c = mixc(c, (0.985, 0.77, 0.86), 0.30 * smoothstep(0.88, 1.0, av) * smoothstep(0.4, 0.9, u))   # rosy rim
        put(row, c)
    return bytes(row)


def petal():
    return encode_jpeg(PS, PS, 3, rows(_petal_row, PS), 86, procs=PROCS)


# ------------------------------------------------------------------ lily pad
DS = 1024
_VH = None


def vein_height(n):
    """Ridge height 0..1 of the vein network on an n x n image of the pad."""
    H = [bytearray(0) for _ in range(0)]
    H = [[0.0] * n for _ in range(n)]
    k = n / (2 * PAD_SPAN)
    for x0, y0, x1, y1, w0, w1 in veins.segments():
        x0, y0, x1, y1 = [(c + PAD_SPAN) * k - 0.5 for c in (x0, y0, x1, y1)]
        dx, dy = x1 - x0, y1 - y0; L2 = dx * dx + dy * dy or 1e-9; m = max(w0, w1) * k * 2.2 + 1
        for j in range(max(0, int(min(y0, y1) - m)), min(n, int(max(y0, y1) + m) + 2)):
            row = H[j]
            for i in range(max(0, int(min(x0, x1) - m)), min(n, int(max(x0, x1) + m) + 2)):
                t = ((i - x0) * dx + (j - y0) * dy) / L2; t = 0.0 if t < 0 else 1.0 if t > 1 else t
                ex, ey = i - x0 - dx * t, j - y0 - dy * t; w = (w0 + (w1 - w0) * t) * k
                q = (ex * ex + ey * ey) / (w * w)
                if q < 5:
                    h = math.exp(-q * 1.1) * min(1.0, 0.35 + w / k / 0.012)
                    if h > row[i]:
                        row[i] = h
    return H


def _pad_h(x, y):
    """Fine relief between the veins (same units as the vein height)."""
    return 0.16 * fbm(x * 7, y * 7, 3.3, 2) + 0.10 * abs(perlin(x * 26, y * 26, 8.1)) + 0.035 * perlin(x * 70, y * 70, 1.0)


def _pad_row(j):
    y = ((j + 0.5) / DS * 2 - 1) * PAD_SPAN; row = bytearray()
    DEEP, LEAF, FRESH, VEIN = (0.400, 0.665, 0.475), (0.500, 0.750, 0.530), (0.640, 0.835, 0.600), (0.775, 0.905, 0.720)
    for i in range(DS):
        x = ((i + 0.5) / DS * 2 - 1) * PAD_SPAN; r = math.hypot(x, y)
        if r > 1.19:
            row += b'\xff\xff\xff'; continue
        v = _VH[j][i]; a = math.atan2(y, x)
        m = fbm(x * 2.4, y * 2.4, 1.7, 3); f = perlin(x * 17, y * 17, 4.4); s = perlin(math.cos(a) * 9, math.sin(a) * 9, r * 2.5)
        c = mixc(DEEP, LEAF, clamp(0.55 + 0.9 * m + 0.22 * f)); c = mixc(c, FRESH, clamp(0.18 + 0.42 * smoothstep(0.45, 0.95, r) + 0.30 * s + 0.35 * smoothstep(0.28, 0.0, r)))
        cell = abs(perlin(x * 26, y * 26, 8.1)); c = mixc(c, FRESH, 0.28 * smoothstep(0.10, 0.0, cell))   # tiny net veins
        c = mixc(c, VEIN, 0.80 * v)
        q = r + 0.030 * perlin(math.cos(a) * 3, math.sin(a) * 3, 7.7)                                     # the rim: paler, then a thin rosy edge
        c = mixc(c, (0.790, 0.905, 0.730), 0.60 * smoothstep(0.86, 0.975, q)); c = mixc(c, (0.965, 0.815, 0.840), 0.80 * smoothstep(0.965, 1.0, q))
        sp = perlin(x * 38, y * 38, 21.0); c = mixc(c, (0.72, 0.78, 0.60), 0.45 * smoothstep(0.62, 0.75, sp))  # a few freckles
        put(row, c)
    return bytes(row)


def _nrm_row(j):
    n = _NN; row = bytearray(); H = _NH
    U, C, D = H[max(0, j - 1)] if not _NW else H[(j - 1) % n], H[j], H[min(n - 1, j + 1)] if not _NW else H[(j + 1) % n]
    for i in range(n):
        a, b = ((i - 1) % n, (i + 1) % n) if _NW else (max(0, i - 1), min(n - 1, i + 1))
        nx, ny = (C[a] - C[b]) * _NK, (U[i] - D[i]) * _NK; l = 1 / math.sqrt(nx * nx + ny * ny + 1)
        put(row, (nx * l * 0.5 + 0.5, ny * l * 0.5 + 0.5, l * 0.5 + 0.5))
    return bytes(row)


def normal_map(H, strength, wrap, quality):
    global _NH, _NN, _NK, _NW
    _NH, _NN, _NK, _NW = H, len(H), strength, wrap
    return encode_jpeg(_NN, _NN, 3, rows(_nrm_row, _NN), quality, flat_chroma_q=True, procs=PROCS)


def pad():
    global _VH
    _VH = vein_height(DS)
    return encode_jpeg(DS, DS, 3, rows(_pad_row, DS), 84, procs=PROCS)


def pad_normal():
    n = 768; H = vein_height(n)
    for j in range(n):
        y = ((j + 0.5) / n * 2 - 1) * PAD_SPAN
        for i in range(n):
            x = ((i + 0.5) / n * 2 - 1) * PAD_SPAN; r = math.hypot(x, y)
            H[j][i] = 0.0 if r > 1.19 else (H[j][i] * 0.9 + _pad_h(x, y)) * smoothstep(1.16, 1.02, r)
    return normal_map(H, 1.25, False, 80)


# ------------------------------------------------------------------ lake floor (tiles seamlessly)
def pnoise(x, y, period, seed):
    """Gradient noise that repeats every `period` cells."""
    fx, fy = math.floor(x), math.floor(y); x -= fx; y -= fy
    def g(i, j, dx, dy):
        a = hash01((fx + i) % period, (fy + j) % period, seed) * 6.2831853
        return math.cos(a) * dx + math.sin(a) * dy
    u = x * x * x * (x * (x * 6 - 15) + 10); v = y * y * y * (y * (y * 6 - 15) + 10)
    a = g(0, 0, x, y); a += u * (g(1, 0, x - 1, y) - a); b = g(0, 1, x, y - 1); b += u * (g(1, 1, x - 1, y - 1) - b)
    return 1.5 * (a + v * (b - a))


BS = 1024
PEBBLES = [(0.93, 0.91, 0.88), (0.86, 0.87, 0.91), (0.93, 0.85, 0.85), (0.83, 0.89, 0.85), (0.80, 0.85, 0.90), (0.88, 0.84, 0.92), (0.97, 0.95, 0.92), (0.76, 0.81, 0.84)]
_BH = _BP = None


def _bed_h_row(j):
    y = (j + 0.5) / BS; out = []
    for i in range(BS):
        x = (i + 0.5) / BS
        w = 0.75 * pnoise(x * 3, y * 3, 3, 1) + 0.28 * pnoise(x * 7, y * 7, 7, 2)
        ph = 9 * y + w; s = ph - math.floor(ph)
        rip = (s / 0.68) if s < 0.68 else (1 - s) / 0.32; rip = rip * rip * (3 - 2 * rip)      # long slope, short slope
        amp = 0.55 + 0.6 * pnoise(x * 4, y * 4, 4, 3)
        out.append((0.62 * amp * rip + 0.18 * pnoise(x * 24, y * 24, 24, 4) + 0.05 * pnoise(x * 150, y * 150, 150, 5), rip))
    return out


def _bed_row(j):
    row = bytearray(); y = (j + 0.5) / BS
    LOW, SAND, CREST = (0.760, 0.865, 0.845), (0.880, 0.930, 0.895), (0.965, 0.970, 0.935)
    for i in range(BS):
        x = (i + 0.5) / BS; h, rip = _BH[j][i]; p = _BP.get(j * BS + i)
        g = pnoise(x * 190, y * 190, 190, 7); m = pnoise(x * 5, y * 5, 5, 8)
        c = mixc(LOW, SAND, clamp(0.35 + 0.8 * rip + 0.5 * m)); c = mixc(c, CREST, clamp(rip * 0.7 + 0.5 * m - 0.1)); k = 1 + 0.055 * g
        if p:
            hh, col, sh, cov = p
            c = mixc(mixc(c, (0.50, 0.66, 0.68), 0.55 * sh), mixc(col, (1, 1, 1), 0.25 * hh) if cov else c, cov)
            k = mix1(k, 0.90 + 0.12 * hh + 0.07 * pnoise(x * 60, y * 60, 60, 9), cov)
        put(row, (c[0] * k, c[1] * k, c[2] * k))
    return bytes(row)


def mix1(a, b, t):
    return a + (b - a) * t


def _bed_fields():
    global _BH, _BP
    with mp.get_context('fork').Pool(PROCS) as p:
        _BH = p.map(_bed_h_row, range(BS), chunksize=8)
    rng = random.Random(12); _BP = {}; placed = []
    while len(placed) < 210:
        r = 5 + 16 * rng.random() ** 3.2; x, y = rng.random() * BS, rng.random() * BS
        # they gather in loose drifts
        if pnoise(x / BS * 3, y / BS * 3, 3, 1) + rng.uniform(-0.45, 0.45) < 0.10:
            continue
        ok = True
        for a, b, q in placed:
            dx = abs(a - x); dy = abs(b - y); dx = min(dx, BS - dx); dy = min(dy, BS - dy)
            if dx * dx + dy * dy < (q + r) ** 2 * 1.05:
                ok = False; break
        if not ok:
            continue
        placed.append((x, y, r)); a = rng.random() * 3.14; e = rng.uniform(0.66, 0.95); col = rng.choice(PEBBLES); col = tuple(c * rng.uniform(0.94, 1.0) for c in col); sd = rng.random() * 50
        R = int(r * 1.7) + 2; ca, sa = math.cos(a), math.sin(a)
        for j in range(-R, R + 1):
            for i in range(-R, R + 1):
                u, v = (i * ca + j * sa) / r, (-i * sa + j * ca) / (r * e); d = math.hypot(u, v); th = math.atan2(v, u)
                d /= 1 + 0.07 * math.sin(2 * th + sd) + 0.05 * math.sin(3 * th + sd * 2)
                if d > 1.6:
                    continue
                k = ((int(y) + j) % BS) * BS + (int(x) + i) % BS
                h = math.sqrt(max(0.0, 1 - d ** 2.4)); cov = smoothstep(1.04, 0.92, d); sh = smoothstep(1.55, 0.95, d)
                o = _BP.get(k)
                if not o or o[3] < cov or (cov == 0 and o[2] < sh):
                    _BP[k] = (h, col, sh, cov)


def bed():
    _bed_fields()
    img = encode_jpeg(BS, BS, 3, rows(_bed_row, BS), 78, procs=PROCS)
    n = 512; H = []
    for j in range(n):
        r = []
        for i in range(n):
            t = 0.0
            for a in (0, 1):
                for b in (0, 1):
                    jj, ii = j * 2 + a, i * 2 + b; h = _BH[jj][ii][0]; p = _BP.get(jj * BS + ii)
                    t += mix1(h, 0.5 + 1.1 * p[0], p[3]) if p else h
            r.append(t / 4)
        H.append(r)
    return img, normal_map(H, 1.6, True, 78)


def make(which, out):
    os.makedirs(out, exist_ok=True)
    if which == 'petal':
        res = {'petal': petal()}
    elif which == 'pad':
        res = {'pad': pad(), 'padNormal': pad_normal()}
    else:
        a, b = bed(); res = {'bed': a, 'bedNormal': b}
    for k, v in res.items():
        with open(os.path.join(out, k + '.jpg'), 'wb') as f:
            f.write(v)
        print('  %s.jpg %.0f KB' % (k, len(v) / 1024))


if __name__ == '__main__':
    make(sys.argv[1], sys.argv[2])
