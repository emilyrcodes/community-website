"""Moonlit sand-dune ground for the home hero (shared scene with bench + lamp).

Everything here is in metres, +Y up, the site camera looks toward -Z:
    eye (0, 1.55, 11) -> target (0, 1.0, -2), vertical FOV 30 deg,
    cursor parallax moves eye.x by +-1.4 m and eye.y by +-0.35 m.

Layout, front to back (screen heights are fractions of canvas height from the
bottom, at rest):
  * foreground lip    z ~ 5.8..6.8, crest 0.25 m (centre) .. 0.4 m (sides)
  * props band        x in [-7, 7], z in [-1.5, 3.5]: gently rolling (<= ~2.5 deg),
                      flattened to a level pad around the bench/lamp spots
  * brow              the band rolls over at z ~ -2.4 and falls away (~0.34)
  * mid dune ridge    crest z ~ -14  (~0.37)
  * far dune ridge    crest z ~ -31  (~0.40)
  * horizon ridge     crest z ~ -56  (~0.43)  -> silhouette against the sky
Ridge crest heights are *designed in screen space* (fraction of canvas height
at the rest camera) and converted to world heights, so the layering holds.

The mesh is a fan grid: columns follow rays x = s * W(z) that spread from just
behind the camera (uniform in view angle), rows are dense where silhouettes
and props are and sparse in hidden valleys -- a distance LOD baked into one
crack-free grid that is then cut into Near / Mid / Far meshes along rows.
"""
import bisect
import math
import random

from lib.geo import smoothstep, clamp, norm, cross, sub, dot
from lib.noise import perlin, hash01

# ------------------------------------------------------------------ site camera rig
EYE = (0.0, 1.55, 11.0)
TARGET = (0.0, 1.0, -2.0)
FOV_Y = 30.0
TAN_H = math.tan(math.radians(FOV_Y / 2))
_FWD = norm(sub(TARGET, EYE))
_RIGHT = norm(cross(_FWD, (0.0, 1.0, 0.0)))
_UP = cross(_RIGHT, _FWD)


def frac_of(y, z):
    """Screen height (0 = bottom, 1 = top) of a point at height y, depth z (rest camera)."""
    d = (0.0, y - EYE[1], z - EYE[2])
    return 0.5 + 0.5 * dot(d, _UP) / (dot(d, _FWD) * TAN_H)


def height_for_frac(f, z):
    """World height that appears at screen fraction f for a point at depth z."""
    nt = (2.0 * f - 1.0) * TAN_H
    dz = z - EYE[2]
    dy = dz * (nt * _FWD[2] - _UP[2]) / (_UP[1] - nt * _FWD[1])
    return EYE[1] + dy


# ------------------------------------------------------------------ placement
SPOTS = {  # name: (x, z) -- desktop and mobile prop positions used by the site
    'Bench_Spot': (-4.6, 1.2), 'Lamp_Spot': (4.8, 0.2),
    'Bench_Spot_Mobile': (-1.6, 2.5), 'Lamp_Spot_Mobile': (1.8, 1.5),
}
FLAT_R0, FLAT_R1 = 1.5, 3.2     # level pad radius / blend-out radius around each spot
TILE = 3.0                      # metres per repeat of the ripple normal map

# ------------------------------------------------------------------ dune ridges
def _waves(x, terms):
    return sum(a * math.sin(k * x + p) for a, k, p in terms)


RIDGES = [
    # z0/zw: crest position (meander), f0/fw: crest screen height (undulation)
    # r: crest rounding, Hf/Lf: concave windward face, kb: lee slope
    dict(name='mid', z0=-14.0, zw=[(3.2, 0.16, 0.5), (1.4, 0.37, -0.8)],
         f0=0.372, fw=[(0.014, 0.21, 0.4), (0.008, 0.47, 2.1), (0.004, 0.90, 0.7)],
         r=0.8, Hf=3.2, Lf=5.0, kb=0.62),
    dict(name='far', z0=-31.0, zw=[(4.5, 0.10, 1.3), (2.0, 0.26, 0.0)],
         f0=0.402, fw=[(0.016, 0.13, 1.9), (0.009, 0.31, 0.2), (0.004, 0.66, 2.8)],
         r=1.3, Hf=3.6, Lf=6.0, kb=0.60),
    dict(name='horizon', z0=-56.0, zw=[(5.0, 0.06, 2.0), (2.5, 0.15, 0.6)],
         f0=0.432, fw=[(0.012, 0.075, 0.8), (0.008, 0.17, 2.4), (0.003, 0.42, 1.1)],
         r=2.2, Hf=4.0, Lf=8.0, kb=0.55),
]


def ridge(R, x, z):
    zc = R['z0'] + _waves(x, R['zw'])
    hc = height_for_frac(R['f0'] + _waves(x, R['fw']), zc)
    t = z - zc
    tt = math.sqrt(t * t + R['r'] * R['r']) - R['r']
    if t >= 0.0:
        h = hc - R['Hf'] * (1.0 - math.exp(-tt / R['Lf']))
    else:
        h = hc - R['kb'] * tt
    return h, hc - h


def lip(x, z):
    Lz = 6.3 + 0.45 * math.sin(0.33 * x + 0.4) + 0.2 * math.sin(0.85 * x)
    Lh = 0.25 + 0.12 * smoothstep(2.0, 6.5, abs(x)) + 0.04 * math.sin(0.7 * x + 1.0)
    t = z - Lz
    w = 1.15 if t < 0 else 1.5
    return Lh * math.exp(-(t / w) ** 2)


def _plateau_raw(x, z):
    u = (0.028 * math.sin(0.47 * x + 0.29 * z + 0.4) + 0.022 * math.sin(0.26 * x - 0.55 * z + 1.3)
         + 0.012 * math.sin(0.83 * x + 0.20 * z + 2.2))
    # broad shoulders of sand just outside the props band, framing the sides
    u += 0.90 * math.exp(-((x + 14.0) / 3.0) ** 2 - ((z + 1.0) / 4.0) ** 2)
    u += 0.65 * math.exp(-((x - 14.0) / 3.0) ** 2 - ((z + 0.2) / 3.6) ** 2)
    u += lip(x, z)
    if z > 7.0:  # falls gently away under / behind the camera
        u -= 0.06 * (math.sqrt((z - 7.0) ** 2 + 4.0) - 2.0)
    return u


_SPOT_H = {k: _plateau_raw(*v) for k, v in SPOTS.items()}


def brow_z(x):
    return (-2.4 + 0.45 * math.sin(0.19 * x + 0.6) + 0.25 * math.sin(0.53 * x - 1.0)
            + 1.3 * smoothstep(8.0, 13.0, abs(x)))


def plateau(x, z):
    """Near field: lip + props band + brow roll-off. Returns (height, drop below brow)."""
    u = _plateau_raw(x, z)
    for k, (sx, sz) in SPOTS.items():
        d = math.hypot(x - sx, z - sz)
        if d < FLAT_R1:
            w = 1.0 - smoothstep(FLAT_R0, FLAT_R1, d)
            u += (_SPOT_H[k] - u) * w
    d = brow_z(x) - z
    drop = 0.0
    if d > 0.0:
        drop = 0.45 * (math.sqrt(d * d + 9.0) - 3.0)
    return u - drop, drop


def _smax(a, b, k=0.8):
    h = max(k - abs(a - b), 0.0) / k
    return max(a, b) + h * h * k * 0.25


def height(x, z):
    """Terrain height and 'drop' (depth below the crest of the dominant dune)."""
    h, drop = plateau(x, z)
    best = h
    for R in RIDGES:
        hr, dr = ridge(R, x, z)
        if hr > best:
            best, drop = hr, dr
        h = _smax(h, hr)
    return h, drop


def H(x, z):
    return height(x, z)[0]


# ------------------------------------------------------------------ texture mapping
def uv_of(x, z):
    """Tiling UVs (TILE m per repeat) with a gentle warp so ripples bend with the dunes."""
    wx = 0.8 * math.sin(0.17 * z + 0.05 * x) + 0.5 * math.sin(0.09 * x - 0.3)
    wz = 0.7 * math.sin(0.13 * x + 0.4) + 0.4 * math.sin(0.21 * z)
    return ((x + wx) / TILE, (z + wz) / TILE)


def frame_at(x, z, e=0.05):
    """Normal, tangent (glTF convention, w = handedness) and UV of the analytic surface."""
    hx = (H(x + e, z) - H(x - e, z)) / (2 * e)
    hz = (H(x, z + e) - H(x, z - e)) / (2 * e)
    return frame_from_slopes(x, z, hx, hz)


def frame_from_slopes(x, z, hx, hz):
    N = norm((-hx, 1.0, -hz))
    e = 0.01
    u0, v0 = uv_of(x, z)
    ux, vx = uv_of(x + e, z); uz, vz = uv_of(x, z + e)
    a, b = (ux - u0) / e, (uz - u0) / e      # du/dx, du/dz
    c, d = (vx - v0) / e, (vz - v0) / e      # dv/dx, dv/dz
    det = a * d - b * c
    # inverse jacobian: dx/du = d/det, dz/du = -c/det, dx/dv = -b/det, dz/dv = a/det
    Px, Pz = (1.0, hx, 0.0), (0.0, hz, 1.0)
    dPdu = tuple(Px[k] * (d / det) + Pz[k] * (-c / det) for k in range(3))
    dPdv = tuple(Px[k] * (-b / det) + Pz[k] * (a / det) for k in range(3))
    T = norm(sub(dPdu, tuple(N[k] * dot(N, dPdu) for k in range(3))))
    Bup = (-dPdv[0], -dPdv[1], -dPdv[2])
    w = 1.0 if dot(cross(N, T), Bup) >= 0 else -1.0
    return N, (T[0], T[1], T[2], w), (u0, v0)


# ------------------------------------------------------------------ vertex colour (linear)
SAND = (0.60, 0.50, 0.33)          # linear albedo: flat sand reads ~#A9A59E, lit crests ~#C9C4BA under the hero moon
SAND_LOW = (0.16, 0.16, 0.165)     # sheltered sand low on dune faces / troughs (lighting turns it navy)


def sand_color(x, z, h, drop):
    n1 = perlin(x * 0.075 + 3.1, z * 0.075 - 1.7, 0.31)            # broad patches
    n2 = perlin(x * 0.42 + z * 0.10, z * 0.16 - x * 0.05, 1.73)       # wind streaks
    n3 = perlin(x * 1.9, z * 1.9, 4.2)                                # small mottling
    v = 1.0 + 0.075 * n1 + 0.045 * n2 + 0.03 * n3
    # Each dune layer is lit at its crest and shades down into its trough. The band is
    # sized in *screen* terms (a fixed share of the sliver the hero camera sees of each
    # layer), so the near, far and horizon ridges separate like the SVG art did.
    D = max(2.0, EYE[2] - z)
    band = 0.02 * D
    low = smoothstep(0.0, band, drop) ** 0.85 * 0.8 + 0.2 * smoothstep(band, 4.0 * band, drop)
    crest = (1.0 - smoothstep(0.0, 0.35 * band, drop)) if drop > 0.0 else 0.0
    if drop == 0.0 and 3.0 < z < 7.5:   # the trough just behind the foreground lip
        lz = 6.3 + 0.45 * math.sin(0.33 * x + 0.4) + 0.2 * math.sin(0.85 * x)
        if z < lz:
            low = 0.35 * (1.0 - lip(x, z) / max(lip(x, lz), 1e-3)) * smoothstep(3.0, 4.6, z)
    base = tuple(SAND[k] + (SAND_LOW[k] - SAND[k]) * low for k in range(3))
    if -2.0 < z < 5.0 and drop == 0.0:  # tiny hollows in the band hold darker, damper sand
        v *= 1.0 + 0.7 * clamp(h, -0.06, 0.06)
    warm = 0.02 * n1
    c = (base[0] * v * (1 + warm + 0.10 * crest), base[1] * v * (1 + 0.10 * crest), base[2] * v * (1 - warm + 0.08 * crest))
    return tuple(clamp(ci, 0.0, 1.0) for ci in c)


# ------------------------------------------------------------------ baked sky occlusion
# Horizon-based sky visibility from a raster of the height field, stored in the
# vertex colour so hollows, the feet of dune faces and the trough behind the lip
# read darker under the (ambient-heavy) night light.
_HM = None
HM_X0, HM_Z0, HM_STEP = -96.0, -76.0, 0.3
AO_DIRS = 16


def _hm_row(j):
    z = HM_Z0 + j * HM_STEP
    nx = int((96.0 - HM_X0) / HM_STEP) + 1
    return j, [H(HM_X0 + i * HM_STEP, z) for i in range(nx)]


def _hm_build(procs):
    import multiprocessing as mp
    nz = int((23.0 - HM_Z0) / HM_STEP) + 1
    rows = [None] * nz
    with mp.get_context('fork').Pool(procs) as pool:
        for j, r in pool.imap_unordered(_hm_row, range(nz), chunksize=8):
            rows[j] = r
    return rows


def _hm(x, z):
    fx = (x - HM_X0) / HM_STEP; fz = (z - HM_Z0) / HM_STEP
    i = int(fx); j = int(fz)
    if i < 0 or j < 0 or j + 1 >= len(_HM) or i + 1 >= len(_HM[0]):
        return -50.0
    tx, tz = fx - i, fz - j
    r0, r1 = _HM[j], _HM[j + 1]
    a = r0[i] + (r0[i + 1] - r0[i]) * tx
    b = r1[i] + (r1[i + 1] - r1[i]) * tx
    return a + (b - a) * tz


def _ao_one(p):
    x, y, z = p
    acc = 0.0
    for k in range(AO_DIRS):
        a = (k + 0.5) / AO_DIRS * 2 * math.pi
        dx, dz = math.cos(a), math.sin(a)
        best = 0.0
        t = 0.3
        while t < 28.0:
            e = (_hm(x + dx * t, z + dz * t) - y - 0.01) / t
            if e > best:
                best = e
            t *= 1.22
        c2 = 1.0 / (1.0 + best * best)          # cos^2 of the horizon elevation
        acc += c2
    return acc / AO_DIRS


def _ao_chunk(pts):
    return [_ao_one(p) for p in pts]


def bake_sky_visibility(points):
    import multiprocessing as mp
    import os as _os
    global _HM
    procs = max(1, _os.cpu_count() or 2)
    if _HM is None:
        _HM = _hm_build(procs)
    n = max(1, len(points) // (procs * 8))
    chunks = [points[i:i + n] for i in range(0, len(points), n)]
    out = []
    with mp.get_context('fork').Pool(procs) as pool:
        for r in pool.map(_ao_chunk, chunks):
            out += r
    return out


def occlusion_tint(vis):
    """Sky visibility -> colour multiplier (stylised: deepens troughs, keeps open sand at 1)."""
    return 1.0 - 0.9 * (1.0 - vis ** 3)


# ------------------------------------------------------------------ fan grid
THETA_IN, THETA_OUT = math.radians(42.0), math.radians(64.0)
NCOL_IN, NCOL_OUT = 150, 8      # dense inside the hero frustum (+-40.6 deg at 3.2:1), coarse skirts outside


def W(z):
    return math.sqrt((EYE[2] - z) ** 2 + 4.0 ** 2)


_TH = ([-THETA_OUT + (THETA_OUT - THETA_IN) * i / NCOL_OUT for i in range(NCOL_OUT)]
       + [-THETA_IN + 2 * THETA_IN * i / NCOL_IN for i in range(NCOL_IN + 1)]
       + [THETA_IN + (THETA_OUT - THETA_IN) * (i + 1) / NCOL_OUT for i in range(NCOL_OUT)])
COLS = [math.tan(t) for t in _TH]
NCOL = len(COLS) - 1

ROW_BANDS = [  # (z_start, z_end, target spacing) front -> back
    (22.0, 11.0, 1.10), (11.0, 8.5, 0.30), (8.5, 4.0, 0.17), (4.0, -1.5, 0.26),
    (-1.5, -6.5, 0.24), (-6.5, -9.0, 0.90), (-9.0, -20.0, 0.40), (-20.0, -24.0, 1.40),
    (-24.0, -38.0, 0.62), (-38.0, -46.0, 2.00), (-46.0, -66.0, 0.95), (-66.0, -75.0, 3.00),
]
SPLITS = {'Ground_Near': (22.0, -6.5), 'Ground_Mid': (-6.5, -24.0), 'Ground_Far': (-24.0, -75.0)}


def make_rows():
    rows = [ROW_BANDS[0][0]]
    for z0, z1, dz in ROW_BANDS:
        n = max(1, int(round((z0 - z1) / dz)))
        rows += [z0 + (z1 - z0) * k / n for k in range(1, n + 1)]
    return rows


class Terrain:
    def __init__(self):
        self.rows = make_rows()                       # descending z
        self.nr, self.nc = len(self.rows), len(COLS)
        self.P = [[None] * self.nc for _ in range(self.nr)]
        self.drop = [[0.0] * self.nc for _ in range(self.nr)]
        for j, z in enumerate(self.rows):
            w = W(z)
            for i, s in enumerate(COLS):
                x = s * w
                h, dr = height(x, z)
                self.P[j][i] = (x, h, z)
                self.drop[j][i] = dr
        # per-quad diagonal: pick the split that best matches the true surface
        self.diag = [[0] * (self.nc - 1) for _ in range(self.nr - 1)]
        for j in range(self.nr - 1):
            for i in range(self.nc - 1):
                a, b, c, d = self.P[j][i], self.P[j][i + 1], self.P[j + 1][i], self.P[j + 1][i + 1]
                cx = (a[0] + b[0] + c[0] + d[0]) / 4; cz = (a[2] + b[2] + c[2] + d[2]) / 4
                hc = H(cx, cz)
                e0 = abs((a[1] + d[1]) / 2 - hc)  # diagonal a-d
                e1 = abs((b[1] + c[1]) / 2 - hc)  # diagonal b-c
                self.diag[j][i] = 0 if e0 <= e1 else 1

    def spacing(self, j, i):
        z = self.rows[j]
        dz = abs(self.rows[min(j + 1, self.nr - 1)] - self.rows[max(j - 1, 0)]) / 2
        dx = abs(COLS[min(i + 1, self.nc - 1)] - COLS[max(i - 1, 0)]) / 2 * W(z)
        return dx, dz

    def tris(self, j, i):
        """Two triangles (CCW seen from +Y) of quad (j, i) as index pairs (row, col)."""
        a, b, c, d = (j, i), (j, i + 1), (j + 1, i), (j + 1, i + 1)
        # rows go toward -z, columns toward +x: (a, b, c) is CCW seen from +Y
        if self.diag[j][i] == 0:
            return [(a, b, d), (a, d, c)]
        return [(a, b, c), (b, d, c)]

    def mesh_height(self, x, z):
        """Height of the triangulated surface (what a raycast on the GLB returns)."""
        rows = self.rows
        # rows are descending; find j with rows[j] >= z >= rows[j+1]
        neg = [-r for r in rows]
        j = bisect.bisect_right(neg, -z) - 1
        j = max(0, min(self.nr - 2, j))
        t = (z - rows[j]) / (rows[j + 1] - rows[j])
        wz = W(rows[j]) + (W(rows[j + 1]) - W(rows[j])) * t
        s = x / wz
        i = max(0, min(self.nc - 2, bisect.bisect_right(COLS, s) - 1))
        for tri in self.tris(j, i):
            A, B, C = (self.P[r][c] for r, c in tri)
            l = _bary(x, z, A, B, C)
            if l and min(l) >= -1e-6:
                return l[0] * A[1] + l[1] * B[1] + l[2] * C[1]
        A, B, C = (self.P[r][c] for r, c in self.tris(j, i)[0])
        l = _bary(x, z, A, B, C)
        return l[0] * A[1] + l[1] * B[1] + l[2] * C[1]

    def build_surfaces(self):
        """{name: (pos, nrm, tan, uv, col, idx)} for the three terrain meshes."""
        out = {}
        frames = {}
        flat = [self.P[j][i] for j in range(self.nr) for i in range(self.nc)]
        vis = bake_sky_visibility(flat)
        self.vis = {(j, i): vis[j * self.nc + i] for j in range(self.nr) for i in range(self.nc)}
        for j in range(self.nr):
            for i in range(self.nc):
                x, h, z = self.P[j][i]
                dx, dz = self.spacing(j, i)
                ex, ez = max(0.03, dx * 0.5), max(0.03, dz * 0.5)
                hx = (H(x + ex, z) - H(x - ex, z)) / (2 * ex)
                hz = (H(x, z + ez) - H(x, z - ez)) / (2 * ez)
                N, T, UV = frame_from_slopes(x, z, hx, hz)
                o = occlusion_tint(self.vis[(j, i)])
                frames[(j, i)] = (N, T, UV, tuple(c * o for c in sand_color(x, z, h, self.drop[j][i])))
        for name, (z0, z1) in SPLITS.items():
            j0 = self.rows.index(z0); j1 = self.rows.index(z1)
            pos, nrm, tan, uv, col, idx = [], [], [], [], [], []
            vid = {}
            for j in range(j0, j1 + 1):
                for i in range(self.nc):
                    vid[(j, i)] = len(pos)
                    N, T, UV, C = frames[(j, i)]
                    pos.append(self.P[j][i]); nrm.append(N); tan.append(T); uv.append(UV); col.append(C)
            for j in range(j0, j1):
                for i in range(self.nc - 1):
                    for tri in self.tris(j, i):
                        idx += [vid[v] for v in tri]
            out[name] = (pos, nrm, tan, uv, col, idx)
        return out


def _bary(x, z, A, B, C):
    d = (B[2] - C[2]) * (A[0] - C[0]) + (C[0] - B[0]) * (A[2] - C[2])
    if abs(d) < 1e-14:
        return None
    l0 = ((B[2] - C[2]) * (x - C[0]) + (C[0] - B[0]) * (z - C[2])) / d
    l1 = ((C[2] - A[2]) * (x - C[0]) + (A[0] - C[0]) * (z - C[2])) / d
    return (l0, l1, 1.0 - l0 - l1)


# ------------------------------------------------------------------ details
def _icosphere(sub_n):
    t = (1 + 5 ** 0.5) / 2
    V = [norm(v) for v in [(-1, t, 0), (1, t, 0), (-1, -t, 0), (1, -t, 0), (0, -1, t), (0, 1, t), (0, -1, -t),
                           (0, 1, -t), (t, 0, -1), (t, 0, 1), (-t, 0, -1), (-t, 0, 1)]]
    F = [(0, 11, 5), (0, 5, 1), (0, 1, 7), (0, 7, 10), (0, 10, 11), (1, 5, 9), (5, 11, 4), (11, 10, 2), (10, 7, 6),
         (7, 1, 8), (3, 9, 4), (3, 4, 2), (3, 2, 6), (3, 6, 8), (3, 8, 9), (4, 9, 5), (2, 4, 11), (6, 2, 10),
         (8, 6, 7), (9, 8, 1)]
    for _ in range(sub_n):
        cache = {}
        def mid(a, b):
            k = (min(a, b), max(a, b))
            if k not in cache:
                cache[k] = len(V)
                V.append(norm(tuple((V[a][c] + V[b][c]) / 2 for c in range(3))))
            return cache[k]
        nf = []
        for a, b, c in F:
            ab, bc, ca = mid(a, b), mid(b, c), mid(c, a)
            nf += [(a, ab, ca), (b, bc, ab), (c, ca, bc), (ab, bc, ca)]
        F = nf
    return V, F


def _smooth_normals(pos, idx):
    acc = [[0.0, 0.0, 0.0] for _ in pos]
    for t in range(0, len(idx), 3):
        a, b, c = idx[t], idx[t + 1], idx[t + 2]
        n = cross(sub(pos[b], pos[a]), sub(pos[c], pos[a]))
        for v in (a, b, c):
            for k in range(3):
                acc[v][k] += n[k]
    return [norm(tuple(n)) for n in acc]


def _planar_tangents(nrm):
    out = []
    for N in nrm:
        ref = (1.0, 0.0, 0.0) if abs(N[0]) < 0.9 else (0.0, 0.0, 1.0)
        T = norm(sub(ref, tuple(N[k] * dot(N, ref) for k in range(3))))
        out.append((T[0], T[1], T[2], 1.0))
    return out


STONES = [  # x, z, size (longest radius, m), seed -- kept clear of all four prop spots
    (-6.4, 2.7, 0.11, 1), (-6.05, 3.05, 0.055, 2), (-8.3, 0.3, 0.14, 3), (-3.0, 4.35, 0.075, 4),
    (2.95, 3.35, 0.12, 5), (3.3, 3.7, 0.06, 6), (6.7, 1.9, 0.085, 7), (7.5, -0.7, 0.15, 8),
    (-0.9, -1.15, 0.065, 9), (5.6, 6.1, 0.11, 10), (-4.2, 6.7, 0.095, 11), (0.7, 5.2, 0.05, 12),
]


def stones(T):
    pos, nrm, col, idx, vt = [], [], [], [], []
    V0, F0 = _icosphere(2)
    for (sx, sz, size, seed) in STONES:
        rng = random.Random(seed * 7919)
        ax, ay, az = size, size * rng.uniform(0.45, 0.65), size * rng.uniform(0.62, 0.85)
        yaw = rng.uniform(0, math.pi * 2)
        cy, syw = math.cos(yaw), math.sin(yaw)
        base = len(pos)
        gy = T.mesh_height(sx, sz)
        tint = rng.uniform(0.85, 1.15)
        tilt = 0.12 * rng.uniform(-1, 1)
        loc = []
        for v in V0:
            n = (1.0 + 0.24 * perlin(v[0] * 1.6 + seed, v[1] * 1.6, v[2] * 1.6)
                 + 0.07 * perlin(v[0] * 4.5 + seed, v[1] * 4.5, v[2] * 4.5) + 0.02 * perlin(v[0] * 12, v[1] * 12 + seed, v[2] * 12))
            p = (v[0] * ax * n, v[1] * ay * n, v[2] * az * n)
            # weathered, flattened top facet and a slight tilt
            if p[1] > 0.72 * ay:
                p = (p[0], 0.72 * ay + (p[1] - 0.72 * ay) * 0.45, p[2])
            p = (p[0], p[1] + tilt * p[0], p[2])
            if p[1] < -0.15 * ay:  # flat-ish underside
                p = (p[0], -0.15 * ay + (p[1] + 0.15 * ay) * 0.3, p[2])
            loc.append(p)
        for p in loc:
            x = p[0] * cy - p[2] * syw
            z = p[0] * syw + p[2] * cy
            pos.append((sx + x, gy - ay * 0.22 + p[1], sz + z))
            vt.append(tint)
        idx += [base + i for f in F0 for i in f]
    nrm = _smooth_normals(pos, idx)
    for k, (p, N) in enumerate(zip(pos, nrm)):
        stone = (0.085, 0.080, 0.075)
        g = 1.0 + 0.22 * perlin(p[0] * 30, p[1] * 30, p[2] * 30) + 0.1 * perlin(p[0] * 90, p[1] * 90, p[2] * 90)
        dust = smoothstep(0.7, 0.98, N[1]) * 0.18
        c = tuple(clamp((stone[m] * g * vt[k]) * (1 - dust) + SAND[m] * 0.8 * dust) for m in range(3))
        col.append(c)
    return pos, nrm, _planar_tangents(nrm), col, idx


TUFTS = [  # x, z, blades, height (m), seed
    (-7.6, 1.4, 24, 0.46, 1), (-8.9, -0.4, 28, 0.58, 2), (7.9, 2.2, 22, 0.44, 3), (9.2, 0.1, 26, 0.54, 4),
    (-6.7, -2.65, 20, 0.40, 5), (6.95, -2.45, 18, 0.36, 6), (-10.6, -1.5, 26, 0.55, 7),
    (-3.45, 6.35, 16, 0.30, 8), (3.85, 6.05, 18, 0.34, 9), (2.95, 6.6, 10, 0.24, 10),
]


def grass(T):
    pos, nrm, col, idx = [], [], [], []
    for (tx, tz, nb, ht, seed) in TUFTS:
        rng = random.Random(seed * 104729)
        for b in range(nb):
            phi = rng.uniform(0, 2 * math.pi)
            r = 0.07 * math.sqrt(rng.random())
            bx, bz = tx + r * math.cos(phi), tz + r * math.sin(phi)
            by = T.mesh_height(bx, bz) - 0.02
            lean = rng.uniform(0.15, 0.6) * (0.6 + r / 0.07 * 0.4)
            # lean outward, with a shared downwind push toward +x
            dx, dz = math.cos(phi) * math.sin(lean) + 0.12, math.sin(phi) * math.sin(lean)
            L = ht * rng.uniform(0.55, 1.0)
            droop = rng.uniform(0.05, 0.35)
            wid = rng.uniform(0.005, 0.008)
            side = norm((-dz, 0.0, dx)) if abs(dx) + abs(dz) > 1e-3 else (1.0, 0.0, 0.0)
            twist = rng.uniform(-0.6, 0.6)
            dry = rng.random()
            segs = 4
            pts = []
            for k in range(segs + 1):
                t = k / segs
                hor = L * t
                pts.append((bx + dx * hor * (1 + droop * t), by + L * t * math.cos(lean) * (1 - droop * t * t), bz + dz * hor * (1 + droop * t)))
            base = len(pos)
            for k, p in enumerate(pts):
                t = k / segs
                w = wid * (1 - t) ** 0.8
                a = twist * t
                sv = (side[0] * math.cos(a), math.sin(a) * 0.5, side[2] * math.cos(a))
                if k == segs:
                    pos.append(p)
                else:
                    pos.append((p[0] - sv[0] * w, p[1] - sv[1] * w, p[2] - sv[2] * w))
                    pos.append((p[0] + sv[0] * w, p[1] + sv[1] * w, p[2] + sv[2] * w))
                stem = (0.22, 0.20, 0.16)
                straw = (0.55, 0.50, 0.37) if dry > 0.3 else (0.42, 0.42, 0.32)
                c = tuple(stem[m] + (straw[m] - stem[m]) * smoothstep(0.0, 0.6, t) for m in range(3))
                col.append(c)
                if k < segs:
                    col.append(c)
            for k in range(segs - 1):
                a0, a1, b0, b1 = base + 2 * k, base + 2 * k + 1, base + 2 * k + 2, base + 2 * k + 3
                idx += [a0, a1, b1, a0, b1, b0]
            a0, a1, tip = base + 2 * (segs - 1), base + 2 * (segs - 1) + 1, base + 2 * segs
            idx += [a0, a1, tip]
    # per-vertex normals from the (consistent) winding
    nrm = _smooth_normals(pos, idx)
    return pos, nrm, _planar_tangents(nrm), col, idx


FOOT_PATH = [(-2.25, 8.3), (-2.55, 6.6), (-3.2, 4.6), (-3.9, 3.0), (-4.45, 2.15)]


def _print_depth(l, w):
    """0..1 dish of a soft-soled shoe print (local l along heading, w across)."""
    eh = 1.0 - ((l + 0.085) / 0.058) ** 2 - (w / 0.044) ** 2
    ef = 1.0 - ((l - 0.050) / 0.088) ** 2 - ((w - 0.004) / 0.052) ** 2
    e = max(eh, ef)
    return smoothstep(0.0, 0.45, e)


def footprints(T):
    """Faint, wind-softened footprints leading over the lip to the bench (desktop spot).
    Thin overlay patches 4 mm above the sand; the dent is carried by bent normals and
    slightly darker vertex colour, so they read at hero distance without cutting the terrain."""
    from lib.geo import catmull_rom, resample
    path = resample(catmull_rom([(p[0], 0.0, p[1]) for p in FOOT_PATH], 0.02), 0.01)
    # cumulative length
    cum = [0.0]
    for a, b in zip(path, path[1:]):
        cum.append(cum[-1] + math.hypot(b[0] - a[0], b[2] - a[2]))
    total = cum[-1]
    prints = []
    s, k, left = 0.25, 0, True
    while s < total - 0.2:
        while cum[k + 1] < s:
            k += 1
        a, b = path[k], path[k + 1]
        t = (s - cum[k]) / max(cum[k + 1] - cum[k], 1e-9)
        cx, cz = a[0] + (b[0] - a[0]) * t, a[2] + (b[2] - a[2]) * t
        hx, hz = norm((b[0] - a[0], 0.0, b[2] - a[2]))[0], norm((b[0] - a[0], 0.0, b[2] - a[2]))[2]
        off = 0.095 if left else -0.095
        px, pz = cx + (-hz) * off, cz + hx * off
        prints.append((px, pz, math.atan2(hx, hz), 1.0 if left else -1.0, 0.55 + 0.45 * smoothstep(0.0, 2.5, s)))
        s += 0.37
        left = not left
    # last pair: standing in front of the bench, toes toward the camera
    ex, ez = FOOT_PATH[-1]
    prints.append((ex - 0.11, ez + 0.08, 0.15, -1.0, 1.0))
    prints.append((ex + 0.11, ez + 0.10, -0.1, 1.0, 1.0))
    pos, nrm, tan, uv, col, idx = [], [], [], [], [], []
    NL, NW = 13, 7
    for (px, pz, head, mirror, strength) in prints:
        ch, sh = math.cos(head), math.sin(head)
        base = len(pos)
        for a in range(NL):
            for b in range(NW):
                l = -0.17 + 0.34 * a / (NL - 1)
                w = -0.08 + 0.16 * b / (NW - 1)
                # local -> world (heading = angle from +z toward +x)
                x = px + sh * l + ch * w * mirror
                z = pz + ch * l - sh * w * mirror
                y = T.mesh_height(x, z) + 0.004
                e = 0.004
                g_l = (_print_depth(l + e, w) - _print_depth(l - e, w)) / (2 * e)
                g_w = (_print_depth(l, w + e) - _print_depth(l, w - e)) / (2 * e)
                depth = 0.010 * strength
                # gradient of the fake height (-depth * d) in world x/z
                gx = -depth * (g_l * sh + g_w * ch * mirror)
                gz = -depth * (g_l * ch - g_w * sh * mirror)
                N0, T0, UV = frame_at(x, z)
                N = norm((N0[0] - gx * 2.2, N0[1], N0[2] - gz * 2.2))
                Tv = norm(sub(T0[:3], tuple(N[m] * dot(N, T0[:3]) for m in range(3))))
                d = _print_depth(l, w)
                h0, dr = height(x, z)
                c0 = tuple(c * occlusion_tint(_ao_one((x, h0, z))) for c in sand_color(x, z, h0, dr))
                c = tuple(c0[m] * (1.0 - 0.13 * d * strength) for m in range(3))
                pos.append((x, y, z)); nrm.append(N); tan.append((Tv[0], Tv[1], Tv[2], T0[3])); uv.append(UV); col.append(c)
        for a in range(NL - 1):
            for b in range(NW - 1):
                v00 = base + a * NW + b; v01 = v00 + 1; v10 = v00 + NW; v11 = v10 + 1
                idx += [v00, v01, v11, v00, v11, v10]
    # make winding CCW from above whatever the mirror sign
    fixed = []
    for t in range(0, len(idx), 3):
        a, b, c = idx[t:t + 3]
        n = cross(sub(pos[b], pos[a]), sub(pos[c], pos[a]))
        fixed += [a, b, c] if n[1] > 0 else [a, c, b]
    return pos, nrm, tan, uv, col, fixed, len(prints)
