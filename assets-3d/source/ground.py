"""Lunar surface for the home hero (shared scene with bench + lamp): layout and height field.

Metres, +Y up, the site camera looks toward -Z:
    eye (0, 1.55, 11) -> target (0, 1.0, -2), vertical FOV 26 deg,
    the cursor swings eye.x by +-2.3 m and eye.y by +-0.6 m.

Front to back:
  * foreground        z 22 .. 5        under / behind the bottom fade; seen on phones
  * cratered plain    z 5 .. -2.6      bench and lamp stand here, on two dead-level zones
  * brow              z ~ -2.6         the plain rolls over and falls away
  * mid / far / horizon ridges, crests at z ~ -14 / -31 / -56
Ridge crests are designed in SCREEN space (share of the view height at the rest camera) and
converted to world heights, so the horizon stays put when parameters change.

Everything on the ground is a function on the fan grid (s, z), x = s * W(z): columns are rays
from the camera, rows are dense where the camera looks. The mesh and the unique, non-tiling
texture both live on that grid, so texel density follows the screen.
"""
import bisect
import math
import random

from lib.geo import smoothstep, clamp, norm, cross, sub, dot
from lib.noise import perlin, hash01

# ------------------------------------------------------------------ site camera rig
EYE = (0.0, 1.55, 11.0)
TARGET = (0.0, 1.0, -2.0)
FOV_Y = 26.0
SWING = (2.3 * 1.16, 0.6 * 1.16)        # cursor swing plus idle sway
MAX_BACK = 6.0                          # narrow screens step back along the view line
TAN_H = math.tan(math.radians(FOV_Y / 2))
_FWD = norm(sub(TARGET, EYE))
_RIGHT = norm(cross(_FWD, (0.0, 1.0, 0.0)))
_UP = cross(_RIGHT, _FWD)
MOON = norm((-0.55, 0.62, 0.56))        # the renderer's key light (js/props3d.js)


def frac_of(y, z):
    """Screen height (0 = bottom, 1 = top of the view) of a point at height y, depth z."""
    d = (0.0, y - EYE[1], z - EYE[2])
    return 0.5 + 0.5 * dot(d, _UP) / (dot(d, _FWD) * TAN_H)


def height_for_frac(f, z):
    nt = (2.0 * f - 1.0) * TAN_H
    dz = z - EYE[2]
    return EYE[1] + dz * (nt * _FWD[2] - _UP[2]) / (_UP[1] - nt * _FWD[1])


# ------------------------------------------------------------------ placement
SPOTS = {  # name: (x, z) -- where the site puts the props
    'Bench_Spot': (-2.4, 3.3), 'Lamp_Spot': (4.0, 1.4),
    'Bench_Spot_Mobile': (-1.3, 3.3), 'Lamp_Spot_Mobile': (1.6, 1.4),
}
# Level zones (x0, x1, z0, z1): bench footprint and the lamp's track across screen shapes.
ZONES = [(-4.4, 0.1, 2.6, 4.0), (1.0, 5.7, 1.0, 1.8)]
ZONE_PAD = 0.16                         # kept level beyond the zone, so no mesh triangle straddles its edge
ZONE_BLEND = 0.55
PIT_MAX = 0.095                         # the largest crater radius allowed inside a zone


def zone_dist(x, z):
    best = 1e9
    for x0, x1, z0, z1 in ZONES:
        dx = x0 - x if x < x0 else (x - x1 if x > x1 else 0.0)
        dz = z0 - z if z < z0 else (z - z1 if z > z1 else 0.0)
        d = math.hypot(dx, dz)
        if d < best:
            best = d
    return max(0.0, best - ZONE_PAD)


def zone_mask(x, z):
    """0 on the level zones, 1 on free ground."""
    if z > 5.2 or z < -0.2:
        return 1.0
    return smoothstep(0.0, ZONE_BLEND, zone_dist(x, z))


# ------------------------------------------------------------------ large forms
def _waves(x, terms):
    return sum(a * math.sin(k * x + p) for a, k, p in terms)


RIDGES = [
    # z0/zw: crest position (meander), f0/fw: crest screen height (undulation),
    # r: crest rounding, Hf/Lf: concave face toward the camera, kb: far slope
    dict(z0=-14.0, zw=[(2.4, 0.16, 0.5), (1.0, 0.37, -0.8)],
         f0=0.360, fw=[(0.017, 0.24, 2.6), (0.008, 0.52, 2.1), (0.004, 1.10, 0.7)], r=0.9, Hf=3.2, Lf=5.0, kb=0.60),
    dict(z0=-31.0, zw=[(3.6, 0.10, 1.3), (1.6, 0.26, 0.0)],
         f0=0.392, fw=[(0.013, 0.15, 0.6), (0.007, 0.33, 0.2), (0.003, 0.75, 2.8)], r=1.6, Hf=4.4, Lf=6.5, kb=0.58),
    dict(z0=-56.0, zw=[(4.0, 0.06, 2.0), (2.0, 0.15, 0.6)],
         f0=0.426, fw=[(0.009, 0.085, 0.8), (0.006, 0.19, 2.4), (0.003, 0.47, 1.1)], r=3.0, Hf=6.0, Lf=9.0, kb=0.52),
]


def brow_z(x):
    return -2.75 + 0.45 * math.sin(0.19 * x + 0.6) + 0.30 * math.sin(0.61 * x - 1.0)


def macro(x, z):
    """Smooth landform. Returns (height, drop below the crest of the visible layer)."""
    u = (0.045 * math.sin(0.47 * x + 0.29 * z + 0.4) + 0.035 * math.sin(0.26 * x - 0.55 * z + 1.3)
         + 0.020 * math.sin(0.93 * x + 0.50 * z + 2.2))
    # broad, low shoulders beside the plain frame the sides when the camera swings
    u += 0.55 * math.exp(-((x + 11.5) / 3.2) ** 2 - ((z + 0.8) / 3.6) ** 2)
    u += 0.45 * math.exp(-((x - 12.0) / 3.4) ** 2 - ((z + 0.4) / 3.4) ** 2)
    u *= zone_mask(x, z)
    if z > 6.5:
        u -= 0.06 * (math.sqrt((z - 6.5) ** 2 + 4.0) - 2.0)
    d = brow_z(x) - z
    drop = 0.0
    if d > 0.0:
        drop = 0.45 * (math.sqrt(d * d + 9.0) - 3.0)
    h = u - drop
    if z > -5.0:
        return h, drop
    best = h
    for R in RIDGES:
        zc = R['z0'] + _waves(x, R['zw'])
        hc = height_for_frac(R['f0'] + _waves(x, R['fw']), zc)
        t = z - zc
        tt = math.sqrt(t * t + R['r'] * R['r']) - R['r']
        hr = hc - (R['Hf'] * (1.0 - math.exp(-tt / R['Lf'])) if t >= 0.0 else R['kb'] * tt)
        if hr > best:
            best, drop = hr, hc - hr
        q = max(0.8 - abs(h - hr), 0.0) / 0.8
        h = max(h, hr) + q * q * 0.2
    return h, drop


# ------------------------------------------------------------------ fan grid
S_LIN, S_POW, S_EXP = 0.62, 1.43, 9     # s(q) = lin*q + pow*q^9, q in [-1, 1]: dense centre, coarse skirts
S_MAX = S_LIN + S_POW
Z_FAR, Z_NEAR = -75.0, 22.0


def W(z):
    return math.sqrt((EYE[2] - z) ** 2 + 16.0)


def s_of_q(q):
    return S_LIN * q + S_POW * q ** S_EXP


def q_of_s(s):
    a = abs(s)
    lo, hi = 0.0, 1.0
    for _ in range(40):
        m = 0.5 * (lo + hi)
        if s_of_q(m) < a:
            lo = m
        else:
            hi = m
    return math.copysign(0.5 * (lo + hi), s)


class Density:
    """Monotone map z -> cumulative rows, from a piecewise-linear density (rows per metre)."""

    def __init__(self, knots, step=0.02):
        self.step = step
        n = int(round((Z_NEAR - Z_FAR) / step))
        zs = [k[0] for k in knots]
        self.cum = [0.0]
        for i in range(n):
            z = Z_FAR + (i + 0.5) * step
            k = max(0, min(len(knots) - 2, bisect.bisect_right(zs, z) - 1))
            (z0, d0), (z1, d1) = knots[k], knots[k + 1]
            self.cum.append(self.cum[-1] + (d0 + (d1 - d0) * (z - z0) / (z1 - z0)) * step)
        self.total = self.cum[-1]

    def v(self, z):
        """0 at the far edge, 1 at the near edge."""
        t = clamp((z - Z_FAR) / self.step, 0.0, len(self.cum) - 1.0001)
        i = int(t)
        return (self.cum[i] + (self.cum[i + 1] - self.cum[i]) * (t - i)) / self.total

    def z(self, v):
        c = v * self.total
        i = max(0, min(len(self.cum) - 2, bisect.bisect_right(self.cum, c) - 1))
        d = self.cum[i + 1] - self.cum[i]
        return Z_FAR + (i + ((c - self.cum[i]) / d if d else 0.0)) * self.step


TEX_V = Density([(-75, 1.5), (-65, 3), (-61, 9), (-50, 9), (-46, 3), (-39, 4), (-36, 14), (-25, 14), (-22, 11), (-19, 11),
                 (-17, 27), (-10.5, 27), (-8.5, 9), (-6, 16), (-3.8, 50), (-1, 68), (1, 92), (2.2, 124), (4.2, 128),
                 (5.6, 100), (7, 55), (9, 32), (12, 18), (15, 6), (22, 4)])
MESH_V = Density([(-75, .4), (-65, .5), (-61, 1.0), (-50, 1.0), (-46, .5), (-39, .6), (-36, 1.5), (-26, 1.5), (-23, .8),
                  (-19, 1.2), (-17, 3.4), (-10.5, 3.4), (-8.5, 1.4), (-5.6, 2.2), (-4.2, 8.5), (-2, 11.5), (1, 12.5),
                  (4, 14.0), (5.5, 13), (7, 5.0), (10, 1.6), (22, .6)])
NCOL, NROW = 182, 252
SPLITS = {'Ground_Near': (Z_NEAR, -6.0), 'Ground_Mid': (-6.0, -22.0), 'Ground_Far': (-22.0, Z_FAR)}


def uv_of(x, z):
    return 0.5 + 0.5 * q_of_s(x / W(z)), TEX_V.v(z)


# ------------------------------------------------------------------ craters
NT = 96     # angular samples of rim outline and ray pattern


class Crater:
    __slots__ = ('x', 'z', 'R', 'age', 'fresh', 'd', 'hr', 'p', 'k', 'ff', 'peak', 'terr', 'er', 'ext', 'aext',
                 'rf', 'ray', 'cx', 'cz')

    def __init__(self, x, z, R, age, seed=0, depth=1.0, rim=1.0, floor=1.0, peak=0.0, terr=0.0, rays=1.0, shape=None):
        self.x, self.z, self.R, self.age = x, z, R, age
        self.fresh = f = (1.0 - age) ** 1.6
        a = age ** 0.8
        self.d = R * (0.46 + (0.13 - 0.46) * a) * depth * (1.0 + 0.2 * smoothstep(0.3, 0.1, R))
        self.hr = R * (0.140 + (0.024 - 0.140) * a) * rim
        self.p = 2.5 - 0.5 * a
        self.k = R * (0.035 + 0.26 * a)
        self.ff = floor                    # share of the bowl depth kept (flat floor below it)
        self.peak, self.terr = peak, terr
        self.er = 0.92 - 0.35 * a          # how much older relief it wipes out
        self.ext = 2.6
        self.aext = 5.0 if f > 0.25 and rays > 0 else 2.6
        self.rf = self.ray = None
        if R > PIT_MAX:                    # irregular outline + rays, tabulated by angle
            rng = random.Random(int(seed) * 7919 + 13)
            sh = shape if shape is not None else 0.055 + 0.05 * rng.random()
            har = [(n, sh * rng.gauss(0, 1) / n ** 0.75, rng.uniform(0, 6.283)) for n in (2, 3, 4, 5, 7, 9, 13)]
            self.rf = [1.0 / (1.0 + sum(a_ * math.sin(n * 2 * math.pi * i / NT + p_) for n, a_, p_ in har))
                       for i in range(NT)]
            if self.aext > 3:
                ry = []
                for i in range(NT):
                    t = 2 * math.pi * i / NT
                    c_, s_ = math.cos(t), math.sin(t)
                    v = perlin(c_ * 2.6 + seed * 1.7, s_ * 2.6, 0.5) * 0.7 + perlin(c_ * 6.5, s_ * 6.5 + seed * 0.9, 3.5) * 0.7
                    ry.append(rays * clamp(0.16 + 1.9 * v, 0.0, 1.0))
                self.ray = ry


# Hand-placed craters around the level zones: (x, z, R, age, options)
HERO = [
    # behind: the wide one with a central peak and slumped terraces, then a sharp neighbour
    (0.60, -0.95, 1.70, 0.26, dict(depth=0.60, rim=1.10, floor=0.72, peak=0.27, terr=0.45, seed=11, shape=0.045)),
    (3.75, -1.05, 0.95, 0.10, dict(depth=0.90, rim=1.10, seed=12)),
    # between bench and lamp, in front: the brightest, freshest one
    (2.05, 3.22, 0.80, 0.04, dict(depth=1.12, rim=1.15, seed=13, rays=1.7)),
    (3.95, 3.35, 0.46, 0.35, dict(seed=14)),
    (3.10, 4.75, 0.62, 0.62, dict(seed=15)),
    (1.50, 2.24, 0.21, 0.15, dict(seed=70)), (0.62, 1.42, 0.15, 0.05, dict(seed=71)), (3.30, 2.26, 0.17, 0.30, dict(seed=72)),
    (0.62, 2.62, 0.24, 0.40, dict(seed=73)), (-2.45, 4.50, 0.23, 0.10, dict(seed=74)), (-0.55, 4.62, 0.30, 0.25, dict(seed=75)),
    (-3.52, 2.02, 0.22, 0.12, dict(seed=76)), (0.90, 3.95, 0.20, 0.08, dict(seed=77)), (0.10, 1.55, 0.27, 0.30, dict(seed=78)),
    (-0.95, 1.95, 0.19, 0.10, dict(seed=79)), (4.95, 2.45, 0.27, 0.12, dict(seed=80)), (2.95, 0.42, 0.24, 0.10, dict(seed=81)),
    (4.55, 0.25, 0.34, 0.30, dict(seed=82)), (-3.60, -0.35, 0.40, 0.15, dict(seed=83)), (-0.10, -2.75, 0.45, 0.2, dict(seed=84)),
    # left of the bench
    (-4.55, 1.05, 1.02, 0.22, dict(depth=0.85, rim=1.1, seed=16)),
    (-4.60, 4.95, 0.42, 0.12, dict(seed=17)),
    (-6.05, 3.10, 0.72, 0.58, dict(seed=18)),
    # behind the bench, seen under and beside it
    (-1.85, 0.95, 0.78, 0.45, dict(depth=0.9, seed=19)),
    (-2.75, -1.35, 0.95, 0.55, dict(seed=20)),
    # worn giants that overlap and shape the plain
    (-6.90, -1.10, 1.90, 0.66, dict(depth=0.9, seed=21, floor=0.75)),
    (6.60, -0.95, 1.70, 0.52, dict(depth=0.9, seed=22, floor=0.8)),
    (7.60, 3.10, 1.25, 0.40, dict(seed=23)),
    (-0.40, 6.30, 1.10, 0.70, dict(seed=24)),
    (-3.60, 6.60, 0.80, 0.30, dict(seed=25)),
    (1.60, 8.30, 1.30, 0.45, dict(seed=26, floor=0.8)),
    # these bite into the brow so its line is broken
    (-4.55, -3.05, 1.35, 0.32, dict(rim=1.35, seed=27)),
    (2.10, -3.55, 1.20, 0.42, dict(rim=1.4, seed=28)),
    (5.90, -3.60, 1.50, 0.28, dict(rim=1.4, seed=29)),
    (-9.30, -3.20, 1.70, 0.35, dict(rim=1.3, seed=30)),
    (9.80, -2.90, 1.60, 0.45, dict(rim=1.3, seed=31)),
    # ridges: notches in the crest lines and bowls on the faces turned to the camera
    (-5.2, -11.8, 2.1, 0.25, dict(rim=1.3, seed=40)), (3.6, -12.4, 1.7, 0.35, dict(rim=1.3, seed=41)),
    (9.6, -13.2, 2.4, 0.30, dict(rim=1.3, seed=42)), (-12.0, -13.0, 2.3, 0.40, dict(rim=1.3, seed=43)),
    (-0.8, -10.6, 1.1, 0.15, dict(seed=44)), (6.6, -10.4, 1.2, 0.5, dict(seed=45)),
    (-9.0, -30.0, 4.4, 0.25, dict(rim=1.2, seed=50)), (6.5, -29.0, 3.6, 0.35, dict(rim=1.3, seed=51)),
    (19.0, -31.0, 4.6, 0.30, dict(rim=1.2, seed=52)), (-22.0, -30.0, 4.2, 0.45, dict(rim=1.2, seed=53)),
    (-3.0, -51.0, 4.2, 0.30, dict(rim=1.1, seed=60)), (15.0, -51.5, 5.0, 0.35, dict(depth=0.8, seed=61)),
    (-20.0, -51.5, 4.8, 0.30, dict(depth=0.8, seed=62)), (32.0, -56.0, 6.0, 0.4, dict(rim=1.1, seed=63)),
    (-36.0, -55.0, 6.5, 0.4, dict(rim=1.1, seed=64)),
]
CRATER_C = 0.040        # cumulative count per m2: N(>R) = C * R^-2


def make_craters(rmin_of, seed=5):
    """Hero craters + a random power-law population, oldest first. rmin_of(z) = smallest
    radius worth drawing at depth z (follows the texel size, so the count stays bounded)."""
    out = [Crater(x, z, R, age, **o) for x, z, R, age, o in HERO]
    big = [(c.x, c.z, c.R) for c in out]
    rng = random.Random(seed)
    z, n = Z_FAR + 1, 1000
    while z < 14.0:
        dist = EYE[2] - z
        dzs = max(0.4, 0.05 * abs(dist))
        zm = z + dzs / 2
        rmin, rmax = rmin_of(zm), max(0.16, 0.050 * max(dist, 4.0))
        half = 1.05 * W(zm)
        cnt = CRATER_C * (0.62 if zm < -20 else 1.0) * 2 * half * dzs * (rmin ** -2 - rmax ** -2)
        cnt = int(cnt) + (1 if rng.random() < cnt - int(cnt) else 0)
        for _ in range(cnt):
            R = (rmin ** -2 - rng.random() * (rmin ** -2 - rmax ** -2)) ** -0.5
            x, zz = rng.uniform(-half, half), z + rng.random() * dzs
            age = rng.random() ** (0.36 if zm < -20 else 0.52)
            n += 1
            if R > PIT_MAX and zone_dist(x, zz) < 1.25 * R:
                continue
            if R > 0.12 and any(math.hypot(x - a, zz - b) < r * 0.75 + R for a, b, r in big if r > R):
                age = max(age, 0.35)
                if rng.random() < 0.6:
                    continue
            out.append(Crater(x, zz, R, age, seed=n))
        z += dzs
    for x0, x1, z0, z1 in ZONES:        # the level zones get shallow pits only, drawn in the texture
        for _ in range(int(9 * (x1 - x0) * (z1 - z0))):
            R = 0.030 / (rng.random() ** 0.55 + 0.33)
            n += 1
            out.append(Crater(rng.uniform(x0 - .1, x1 + .1), rng.uniform(z0 - .1, z1 + .1), R, rng.uniform(0.05, 0.8), seed=n, depth=0.8))
    out.sort(key=lambda c: -c.age)
    return out


def _bake_tex(row_z, xs, craters, hL, hS, alb, rough):
    """Stamp craters on one row (ascending xs). hL: relief removed on the level zones,
    hS: pits small enough to stay; alb: albedo gain; rough: fresh-ejecta roughness."""
    lo, hi = bisect.bisect_left, bisect.bisect_right
    sqrt, atan2 = math.sqrt, math.atan2
    kA = NT / (2 * math.pi)
    for c in craters:
        dz = row_z - c.z
        R = c.R
        e = c.aext * R
        if dz >= e or dz <= -e:
            continue
        hw = sqrt(e * e - dz * dz)
        i0, i1 = lo(xs, c.x - hw), hi(xs, c.x + hw)
        if i0 >= i1:
            continue
        iR, dz2, cx = 1.0 / R, dz * dz, c.x
        d, hr, p, k, er, f = c.d, c.hr, c.p, c.k, c.er, c.fresh
        dh = d + hr
        rf, ray = c.rf, c.ray
        fl = -d * c.ff
        flk = 0.25 * d
        H = hL if rf else hS
        peak, terr = c.peak * R, c.terr
        oldd = 0.07 * c.age
        for i in range(i0, i1):
            dx = xs[i] - cx
            r = sqrt(dx * dx + dz2) * iR
            if rf:
                t = atan2(dz, dx) * kA
                if t < 0:
                    t += NT
                it = int(t); ft = t - it
                it %= NT; i2 = (it + 1) % NT
                r *= rf[it] + (rf[i2] - rf[it]) * ft
            if r < 2.6:
                a = dh * r ** p - d if r > 0.02 else -d
                if terr and 0.45 < r < 1.0:          # slumped terraces
                    w_ = (r - 0.45) / 0.55
                    a += terr * 0.055 * R * math.sin(w_ * 15.7 + 1.2 * math.sin(3 * dx * iR)) * (1 - w_) * 2 * w_ ** 0.5
                if c.ff < 1.0:                        # flat floor
                    q = flk - abs(a - fl)
                    a = (a if a > fl else fl) + (q * q / flk * 0.25 if q > 0 else 0.0)
                if peak and r < 0.6:
                    px, pz = dx * iR, dz * iR
                    q = math.exp(-((px * px + pz * pz * 1.3) / 0.075) ** 1.3)
                    q *= 0.70 + 0.22 * math.sin(9 * px + 1.3) * math.cos(8 * pz + 4 * px) + 0.12 * math.sin(21 * px - 15 * pz)
                    a += peak * q
                    rough[i] += 0.8 * q
                rr = r if r > 0.3 else 0.3
                g = (2.6 - rr) * 0.625
                b = hr * g * g / (rr * sqrt(rr))
                q = k - abs(a - b)
                h = (a if a < b else b) - (q * q / k * 0.25 if q > 0 else 0.0)
                if r < 1.35:
                    w_ = 1.0 if r < 0.85 else 1.0 - (r - 0.85) * 2.0
                    w_ *= er
                    hS[i] *= 1.0 - w_                 # wipes fine relief only: large forms simply add up
                    H[i] += h
                    rough[i] *= 1.0 - w_
                    alb[i] *= 1.0 - 0.7 * w_
                else:
                    H[i] += h
                if r < 1.0:
                    alb[i] += f * (0.08 + 0.48 * r * r * r) - oldd * (1 - r)
                    rough[i] += f * r
            if f > 0.12 and r >= 1.0:
                g = 1.0 / (r * r)
                if ray:
                    ed = (5.0 - r) * 0.25
                    if ed > 0:
                        y = ray[it] + (ray[i2] - ray[it]) * ft
                        g = (0.55 * g + 1.25 * y / r) * ed
                    else:
                        g = 0.0
                    alb[i] += f * g
                    rough[i] += f * g * 0.9
                elif r < 2.6:
                    g *= (2.6 - r) * 0.625
                    alb[i] += 0.52 * f * g
                    rough[i] += 0.8 * f * g


# ------------------------------------------------------------------ regolith noise
def _gtab(seed, n=256):
    rng = random.Random(seed)
    out = []
    for _ in range(n * 4):
        a = rng.uniform(0, 2 * math.pi)
        out.append((math.cos(a), math.sin(a)))
    return out


_GT = _gtab(99)
_PT = list(range(256)); random.Random(4).shuffle(_PT); _PT = _PT * 3


def noise_row(xs, z, lam, seed):
    """2-D gradient noise (about -1..1) along a row, on a lattice of pitch lam rotated by the seed."""
    a = seed * 2.399963 + 0.4
    f = 1.0 / lam
    ca, sa = math.cos(a) * f, math.sin(a) * f
    ox, oy = -z * sa + seed * 37.17, z * ca + seed * 11.93
    PT, GT = _PT, _GT
    lx = ly = None
    out = []
    for x in xs:
        u, v = x * ca + ox, x * sa + oy
        iu, iv = int(u // 1), int(v // 1)
        if iu != lx or iv != ly:
            lx, ly = iu, iv
            X, Y = iu & 255, iv & 255
            A, B = PT[X] + Y, PT[X + 1] + Y
            g00x, g00y = GT[PT[A & 511]]; g01x, g01y = GT[PT[(A + 1) & 511]]
            g10x, g10y = GT[PT[B & 511]]; g11x, g11y = GT[PT[(B + 1) & 511]]
        u -= iu; v -= iv
        su = u * u * (3 - 2 * u); sv = v * v * (3 - 2 * v)
        a0 = g00x * u + g00y * v; a1 = g01x * u + g01y * (v - 1)
        b0 = g10x * (u - 1) + g10y * v; b1 = g11x * (u - 1) + g11y * (v - 1)
        a0 += sv * (a1 - a0); b0 += sv * (b1 - b0)
        out.append(1.5 * (a0 + su * (b0 - a0)))
    return out


def clod_row(out, xs, z, cell, share, gain, rough, seed):
    """Add loose clods and grains: at most one low dome per cell of a rotated grid, of random size."""
    a = seed * 2.399963 + 1.1
    f = 1.0 / cell
    ca, sa = math.cos(a) * f, math.sin(a) * f
    ox, oy = -z * sa + seed * 53.31, z * ca + seed * 17.77
    PT = _PT
    lx = ly = None
    on = False
    for i, x in enumerate(xs):
        u, v = x * ca + ox, x * sa + oy
        iu, iv = int(u // 1), int(v // 1)
        if iu != lx or iv != ly:
            lx, ly = iu, iv
            k = PT[(PT[iu & 255] + iv) & 511]
            q = PT[k + 1] / 255.0
            on = q < share * (0.35 + 1.3 * PT[(PT[(iu >> 3) & 255] + (iv >> 3)) & 511] / 255.0 + 1.1 * min(rough[i], 1.2))
            if on:
                r = 0.13 + 0.32 * (PT[k + 7] / 255.0) ** 2.2
                m = 1 - 2 * r
                pu, pv = r + m * PT[k + 19] / 255.0, r + m * PT[k + 41] / 255.0
                ir2, hh = 1.0 / (r * r), gain * r * cell
                e = 0.55 + 0.9 * PT[k + 53] / 255.0     # longer than wide, skewed, uneven outline
                sk, ph, bump = PT[k + 67] / 128.0 - 1.0, PT[k + 71] * 0.0246, 0.35
        if on:
            du, dv = u - iu - pu, v - iv - pv
            q = 1.0 - (du * du * e + dv * dv / e + sk * du * dv) * ir2 * (1.0 + bump * math.sin(ph + 9.0 * du / r) * math.cos(7.0 * dv / r))
            if q > 0:                                 # soft-edged, so no ring is drawn round it
                out[i] += hh * q * q * (3.0 - 2.0 * q)


# (wavelength m, amplitude m)
OCTAVES = [(2.3, 0.050), (1.05, 0.026), (0.47, 0.0125), (0.21, 0.0070), (0.105, 0.0042), (0.052, 0.0026),
           (0.026, 0.0015), (0.0135, 0.0008)]
# (cell m, share of cells filled, dome height / radius)
CLODS = [(0.115, 0.07, 0.85), (0.058, 0.15, 0.9), (0.030, 0.26, 0.9)]
MESH_LAM = 0.45         # octaves at least this long are real geometry


def relief_row(z, xs, craters, pitch, lam_min=0.0, far_gain=True):
    """Full relief on one row. pitch = local sample spacing (m): finer detail is left out.
    Returns (height, albedo gain, drop below the layer crest, the small-scale part of the height)."""
    n = len(xs)
    hL, hS, alb, rough = [0.0] * n, [0.0] * n, [0.0] * n, [0.0] * n
    _bake_tex(z, xs, craters, hL, hS, alb, rough)
    near = -0.2 < z < 5.2
    mask = [zone_mask(x, z) for x in xs] if near else None
    dist = max(4.0, EYE[2] - z)
    for k, (lam, amp) in enumerate(OCTAVES):
        if lam < lam_min or lam < 2.4 * pitch or (lam < 0.08 and z > 9.5):
            continue
        fade = smoothstep(2.4 * pitch, 4.0 * pitch, lam)
        nz = noise_row(xs, z, lam, k + 1)
        am = amp * fade
        if lam >= MESH_LAM:
            if mask:
                hL = [h + am * v for h, v in zip(hL, nz)]
            else:
                hS = [h + am * v for h, v in zip(hS, nz)]
        else:
            hS = [h + am * v * (0.75 + 1.3 * (r if r < 1.4 else 1.4)) for h, v, r in zip(hS, nz, rough)]
    if lam_min == 0.0 and -7.0 < z < 9.5:
        for k, (cell, share, gain) in enumerate(CLODS):
            if cell * 0.22 > 0.8 * pitch:
                clod_row(hS, xs, z, cell, share, gain, rough, k + 3)
    if far_gain and z < -7.0:       # larger swells on the far hills, in proportion to distance
        g = 0.0105 * dist * (1.0 if z > -20 else 0.70 if z > -42 else 0.42)
        for j, lam in enumerate((0.22 * dist, 0.10 * dist, 0.045 * dist)):
            nz = noise_row(xs, z, lam, 20 + j)
            am = g * (1.0, 0.42, 0.18)[j]
            hS = [h + am * v for h, v in zip(hS, nz)]
    mc = [macro(x, z) for x in xs]
    if mask:
        h = [m[0] + a * w + b for m, a, w, b in zip(mc, hL, mask, hS)]
    else:
        h = [m[0] + a + b for m, a, b in zip(mc, hL, hS)]
    return h, alb, [m[1] for m in mc], hS


# ------------------------------------------------------------------ mesh
def _mesh_row(args):
    z, xs, pitch = args
    cr = [c for c in _MC if c.R > 1.5 * pitch and c.R > PIT_MAX and abs(c.z - z) < c.ext * c.R]
    h, _, dr, _ = relief_row(z, xs, cr, pitch, lam_min=MESH_LAM)
    return h, dr


_MC = None


class Terrain:
    """The fan-grid mesh: P[row][col], rows from z = +22 to -75."""

    def __init__(self, craters, pool):
        self.rows = [MESH_V.z(1.0 - j / NROW) for j in range(NROW + 1)]
        self.rows[0], self.rows[-1] = Z_NEAR, Z_FAR
        self.cols = [s_of_q(-1 + 2 * i / NCOL) for i in range(NCOL + 1)]
        self.nr, self.nc = NROW + 1, NCOL + 1
        jobs = [(z, [s * W(z) for s in self.cols], self._pitch(j)) for j, z in enumerate(self.rows)]
        mids = []
        cm = [(a + b) / 2 for a, b in zip(self.cols, self.cols[1:])]
        for j in range(NROW):
            z = (self.rows[j] + self.rows[j + 1]) / 2
            mids.append((z, [s * W(z) for s in cm], self._pitch(j)))
        res = pool.map(_mesh_row, jobs + mids, chunksize=6)
        self.P = [[(x, h, jobs[j][0]) for x, h in zip(jobs[j][1], res[j][0])] for j in range(self.nr)]
        self.diag = []
        for j in range(NROW):       # split each quad along the diagonal that fits the surface best
            hc = res[self.nr + j][0]
            a, b = self.P[j], self.P[j + 1]
            self.diag.append([0 if abs((a[i][1] + b[i + 1][1]) / 2 - hc[i]) <= abs((a[i + 1][1] + b[i][1]) / 2 - hc[i])
                              else 1 for i in range(NCOL)])
        self._normals()

    def _pitch(self, j):
        a, b = max(0, j - 1), min(NROW, j + 1)
        return max((self.rows[a] - self.rows[b]) / (b - a), 2 * S_LIN / NCOL * W(self.rows[j]))

    def _normals(self):
        self.N = []
        for j in range(self.nr):
            j0, j1 = max(0, j - 1), min(self.nr - 1, j + 1)
            row = []
            for i in range(self.nc):
                i0, i1 = max(0, i - 1), min(self.nc - 1, i + 1)
                a, b = self.P[j][i0], self.P[j][i1]
                hx = (b[1] - a[1]) / (b[0] - a[0])
                c, d = self.P[j0][i], self.P[j1][i]
                hz = ((d[1] - c[1]) - hx * (d[0] - c[0])) / (d[2] - c[2])
                row.append(norm((-hx, 1.0, -hz)))
            self.N.append(row)

    def tris(self, j, i):
        """Two triangles (CCW seen from +Y) of quad (j, i) as (row, col) pairs."""
        a, b, c, d = (j, i), (j, i + 1), (j + 1, i), (j + 1, i + 1)
        return [(a, b, d), (a, d, c)] if self.diag[j][i] == 0 else [(a, b, c), (b, d, c)]

    def mesh_height(self, x, z):
        """Height of the triangulated surface (what a ray cast on the GLB returns)."""
        j = max(0, min(NROW - 1, bisect.bisect_right([-r for r in self.rows], -z) - 1))
        t = (z - self.rows[j]) / (self.rows[j + 1] - self.rows[j])
        wz = W(self.rows[j]) + (W(self.rows[j + 1]) - W(self.rows[j])) * t
        i = max(0, min(NCOL - 1, bisect.bisect_right(self.cols, x / wz) - 1))
        for jj, ii in ((j, i), (j, i - 1), (j, i + 1)):
            if 0 <= ii < NCOL:
                for tri in self.tris(jj, ii):
                    A, B, C = (self.P[r][c] for r, c in tri)
                    l = _bary(x, z, A, B, C)
                    if l and min(l) >= -1e-6:
                        return l[0] * A[1] + l[1] * B[1] + l[2] * C[1]
        return self.P[j][i][1]

    def surfaces(self):
        """{name: (pos, nrm, tan, uv, idx)} for the three terrain nodes."""
        out = {}
        near = lambda z: min(range(self.nr), key=lambda j: abs(self.rows[j] - z))
        u = [i / NCOL for i in range(self.nc)]
        for name, (z0, z1) in SPLITS.items():
            j0, j1 = near(z0), near(z1)
            pos, nrm, tan, uv, idx = [], [], [], [], []
            for j in range(j0, j1 + 1):
                v = TEX_V.v(self.rows[j])
                for i in range(self.nc):
                    N = self.N[j][i]
                    l = math.hypot(N[0], N[1])
                    pos.append(self.P[j][i]); nrm.append(N)
                    tan.append((N[1] / l, -N[0] / l, 0.0, 1.0)); uv.append((u[i], v))
            for j in range(j0, j1):
                for i in range(NCOL):
                    for tri in self.tris(j, i):
                        idx += [(r - j0) * self.nc + c for r, c in tri]
            out[name] = (pos, nrm, tan, uv, idx)
        return out


def _bary(x, z, A, B, C):
    d = (B[2] - C[2]) * (A[0] - C[0]) + (C[0] - B[0]) * (A[2] - C[2])
    if abs(d) < 1e-14:
        return None
    l0 = ((B[2] - C[2]) * (x - C[0]) + (C[0] - B[0]) * (z - C[2])) / d
    l1 = ((C[2] - A[2]) * (x - C[0]) + (A[0] - C[0]) * (z - C[2])) / d
    return (l0, l1, 1.0 - l0 - l1)


# ------------------------------------------------------------------ rocks
def _polytope(planes):
    """Faces of the convex body {p : n.p <= d}; returns [(plane index, [points])], CCW from outside."""
    B = 2.0
    faces = []
    for ax in range(3):
        for sg in (-1, 1):
            u, v = (ax + 1) % 3, (ax + 2) % 3
            f = []
            for a, b in ((-B, -B), (B, -B), (B, B), (-B, B)):
                p = [0.0, 0.0, 0.0]; p[ax] = sg * B; p[u] = a; p[v] = b
                f.append(tuple(p))
            faces.append((-1, f if sg > 0 else f[::-1]))
    for k, (n, d) in enumerate(planes):
        new, cut = [], []
        for id_, f in faces:
            out = []
            for i, p in enumerate(f):
                q = f[(i + 1) % len(f)]
                dp, dq = dot(n, p) - d, dot(n, q) - d
                if dp <= 0:
                    out.append(p)
                if (dp < 0 < dq) or (dq < 0 < dp):
                    t = dp / (dp - dq)
                    c = tuple(p[m] + (q[m] - p[m]) * t for m in range(3))
                    out.append(c); cut.append(c)
            if len(out) >= 3:
                new.append((id_, out))
        if len(cut) >= 3:
            c0 = tuple(sum(p[m] for p in cut) / len(cut) for m in range(3))
            e1 = norm(sub(cut[0], c0)); e2 = cross(n, e1)
            cut.sort(key=lambda p: math.atan2(dot(sub(p, c0), e2), dot(sub(p, c0), e1)))
            uniq = [p for i, p in enumerate(cut) if math.dist(p, cut[i - 1]) > 0.02]
            if len(uniq) >= 3:
                new.append((k, uniq))
        faces = new
    return faces


HERO_ROCKS = [  # x, z, size (longest radius m) -- composed around the hero craters, clear of the props
    (1.02, 2.62, 0.115), (3.02, 2.78, 0.15), (2.86, 3.86, 0.085), (1.28, 4.05, 0.07), (2.35, 2.42, 0.06),
    (-3.62, 1.72, 0.17), (-3.45, 0.42, 0.10), (-5.35, 0.12, 0.13), (-5.62, 1.75, 0.09), (-3.52, 4.30, 0.08),
    (2.55, -0.05, 0.16), (5.62, 0.22, 0.19), (5.30, -0.30, 0.10), (2.52, -1.75, 0.13), (-0.95, -1.75, 0.15),
    (-1.10, 0.05, 0.10), (6.55, 2.70, 0.19), (5.35, 2.72, 0.09), (-6.35, 2.05, 0.20), (0.62, 0.62, 0.075),
    (-3.3, -2.4, 0.24), (4.9, -2.55, 0.22), (1.3, -2.55, 0.17), (-7.8, 0.9, 0.26), (8.3, 0.6, 0.28),
]


def place_rocks(craters, seed=77):
    """[(x, z, size, seed)]: hero boulders, blocks thrown around fresh craters, loose scatter."""
    rng = random.Random(seed)
    out = [(x, z, s, 100 + i) for i, (x, z, s) in enumerate(HERO_ROCKS)]

    def try_add(x, z, s):
        if abs(x) > 1.0 * W(z) or zone_dist(x, z) < 0.10 + 1.5 * s:
            return
        if -3.4 < x < 0.5 and 4.0 < z < 9 and s > 0.05:       # nothing tall in front of the bench
            return
        if any(math.hypot(x - a, z - b) < 0.9 * (s + c) for a, b, c, _ in out):
            return
        out.append((x, z, s, 1000 + len(out)))

    for c in craters:
        if c.fresh > 0.40 and c.R > 0.40 and c.z > -13 and abs(c.x) < 0.62 * W(c.z):
            scale = c.R * (0.9 if c.z > -7 else 1.0)
            for _ in range(int(4 + 9 * c.fresh)):
                t, r = rng.uniform(0, 6.283), c.R * (0.92 + 1.5 * rng.random() ** 1.8)
                try_add(c.x + r * math.cos(t), c.z + r * math.sin(t), scale * 0.030 / (rng.random() ** 0.55 + 0.16))
    for _ in range(64):
        z = 6.5 - 11.5 * rng.random() ** 0.9
        try_add(rng.uniform(-0.85, 0.85) * W(z), z, min(0.12, 0.017 / (rng.random() ** 0.6 + 0.07)))
    for _ in range(9):
        z = rng.uniform(-17, -9)
        try_add(rng.uniform(-0.8, 0.8) * W(z), z, 0.10 / (rng.random() ** 0.6 + 0.22))
    return out


class Rock:
    """An angular block: a convex body cut by random planes, squashed, tilted and part buried."""

    def __init__(self, x, z, size, seed, ground_y):
        for chip in (1.0, 0.5, 0.0):                      # chip less if a thin facet would fold over
            self._build(x, z, size, seed, ground_y, chip)
            bad = self._folded()
            if not bad:
                return
        self.idx = [i for t in range(0, len(self.idx), 3) if t not in bad for i in self.idx[t:t + 3]]

    def _folded(self):
        """Triangles (index offsets) that face against, or almost edge-on to, their vertex normals."""
        P, N, I = self.pos, self.nrm, self.idx
        bad = set()
        for t in range(0, len(I), 3):
            a, b, c = I[t:t + 3]
            n = [N[a][m] + N[b][m] + N[c][m] for m in range(3)]
            f = cross(sub(P[b], P[a]), sub(P[c], P[a]))
            if dot(f, n) <= 0.15 * math.sqrt(dot(f, f)) or math.sqrt(dot(f, f)) < 1e-5 * self.size ** 2:
                bad.add(t)
        return bad

    def _build(self, x, z, size, seed, ground_y, chip):
        rng = random.Random(seed * 7919)
        self.x, self.z, self.size = x, z, size
        px = size * 1286 / max(3.0, EYE[2] - z)           # screen size decides the facet count
        ax, ay, az = size, size * rng.uniform(0.72, 0.98), size * rng.uniform(0.70, 0.95)
        planes = [(norm((rng.uniform(-.35, .35), 1.0, rng.uniform(-.35, .35))), rng.uniform(0.55, 0.85))]
        want = 20 if px > 14 else (13 if px > 6 else 8)
        while len(planes) < want:
            n = norm((rng.gauss(0, 1), rng.gauss(0, 1), rng.gauss(0, 1)))
            if all(dot(n, m) < 0.88 for m, _ in planes):
                planes.append((n, rng.uniform(0.66, 0.98)))
            elif rng.random() < 0.05:
                want -= 1
        yaw, tilt = rng.uniform(0, 6.283), rng.uniform(-0.3, 0.3)
        cy, sy, ct, st = math.cos(yaw), math.sin(yaw), math.cos(tilt), math.sin(tilt)
        lift = ground_y + ay * rng.uniform(-0.22, 0.08)

        def rot(p):
            x_, y_ = p[0] * ct - p[1] * st, p[0] * st + p[1] * ct
            return (x_ * cy - p[2] * sy, y_, x_ * sy + p[2] * cy)
        self.pos, self.nrm, self.idx = [], [], []
        for _, f in _polytope(planes):
            P = [rot((min(1.25, max(-1.25, p[0])) * ax, min(1.25, max(-1.25, p[1])) * ay, min(1.25, max(-1.25, p[2])) * az))
                 for p in f]
            if max(p[1] for p in P) + lift < ground_y - 0.02 * size:
                continue
            nn = [0.0, 0.0, 0.0]                          # Newell normal
            for i, p in enumerate(P):
                q = P[(i + 1) % len(P)]
                nn[0] += (p[1] - q[1]) * (p[2] + q[2]); nn[1] += (p[2] - q[2]) * (p[0] + q[0]); nn[2] += (p[0] - q[0]) * (p[1] + q[1])
            if math.sqrt(dot(nn, nn)) < 1e-4 * size * size:
                continue
            n = norm(tuple(nn))
            b0 = len(self.pos)
            tris = [(0, i, i + 1) for i in range(1, len(P) - 1)
                    if math.sqrt(dot(*(cross(sub(P[i], P[0]), sub(P[i + 1], P[0])),) * 2)) > 2e-4 * size * size]
            if not tris:
                continue
            V, key = list(P), {}
            if px > 15:                                   # chipped surface on blocks big enough to show it
                def mid(i, k):
                    kk = (min(i, k), max(i, k))
                    if kk not in key:
                        key[kk] = len(V)
                        V.append(tuple((V[i][m] + V[k][m]) / 2 for m in range(3)))
                    return key[kk]
                tris = [t for i, j, k in tris for a_, b_, c_ in ((mid(i, j), mid(j, k), mid(k, i)),)
                        for t in ((i, a_, c_), (j, b_, a_), (k, c_, b_), (a_, b_, c_))]
                k_ = 1.0 / size
                V = [tuple(c * (1 + chip * 0.19 * perlin(p[0] * 2.1 * k_ + seed, p[1] * 2.1 * k_, p[2] * 2.1 * k_)
                                + chip * 0.13 * perlin(p[0] * 5 * k_, p[1] * 5 * k_ + seed, p[2] * 5 * k_)) for c in p) for p in V]
            acc = [[0.0, 0.0, 0.0] for _ in V]
            for t in tris:
                c = cross(sub(V[t[1]], V[t[0]]), sub(V[t[2]], V[t[0]]))
                for i in t:
                    for m in range(3):
                        acc[i][m] += c[m]
            for p, c in zip(V, acc):                      # each facet keeps its own edge, slightly rounded
                r, c = norm(p), norm(tuple(c))
                self.pos.append((p[0] + x, p[1] + lift, p[2] + z))
                self.nrm.append(norm(tuple(c[m] + 0.30 * r[m] for m in range(3))))
            for t in tris:
                self.idx += [b0 + i for i in t]
        self.ground, self.ay = ground_y, ay
        self.tone = rng.uniform(0.80, 1.20)
        self.top = max(p[1] for p in self.pos)
        self.rad = max(math.hypot(p[0] - x, p[2] - z) for p in self.pos)
