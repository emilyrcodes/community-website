"""Deterministic 3D gradient (Perlin 'improved') noise and helpers."""
import math
import random

_rng = random.Random(1337)
_p = list(range(256))
_rng.shuffle(_p)
_P = _p + _p
_floor = math.floor


def _grad(h, x, y, z):
    h &= 15
    u = x if h < 8 else y
    v = y if h < 4 else (x if h in (12, 14) else z)
    return (u if (h & 1) == 0 else -u) + (v if (h & 2) == 0 else -v)


def perlin(x, y, z):
    """Gradient noise in roughly [-1, 1]."""
    P = _P
    fx, fy, fz = _floor(x), _floor(y), _floor(z)
    X, Y, Z = int(fx) & 255, int(fy) & 255, int(fz) & 255
    x -= fx; y -= fy; z -= fz
    u = x * x * x * (x * (x * 6 - 15) + 10)
    v = y * y * y * (y * (y * 6 - 15) + 10)
    w = z * z * z * (z * (z * 6 - 15) + 10)
    A = P[X] + Y; AA = P[A] + Z; AB = P[A + 1] + Z
    B = P[X + 1] + Y; BA = P[B] + Z; BB = P[B + 1] + Z
    g = _grad
    x1 = x - 1; y1 = y - 1; z1 = z - 1
    l1 = g(P[AA], x, y, z); l2 = g(P[BA], x1, y, z)
    a1 = l1 + u * (l2 - l1)
    l1 = g(P[AB], x, y1, z); l2 = g(P[BB], x1, y1, z)
    a2 = l1 + u * (l2 - l1)
    b1 = a1 + v * (a2 - a1)
    l1 = g(P[AA + 1], x, y, z1); l2 = g(P[BA + 1], x1, y, z1)
    a1 = l1 + u * (l2 - l1)
    l1 = g(P[AB + 1], x, y1, z1); l2 = g(P[BB + 1], x1, y1, z1)
    a2 = l1 + u * (l2 - l1)
    b2 = a1 + v * (a2 - a1)
    return b1 + w * (b2 - b1)


def fbm(x, y, z, octaves=4, lac=2.03, gain=0.5):
    s = 0.0; a = 1.0; norm = 0.0
    for _ in range(octaves):
        s += a * perlin(x, y, z)
        norm += a
        x *= lac; y *= lac; z *= lac
        a *= gain
        x += 17.31; y += 9.17; z += 3.71
    return s / norm


def ridged(x, y, z, octaves=3):
    s = 0.0; a = 1.0; norm = 0.0
    for _ in range(octaves):
        s += a * (1.0 - abs(perlin(x, y, z)))
        norm += a
        x *= 2.1; y *= 2.1; z *= 2.1
        a *= 0.5
    return s / norm


def hash01(*args):
    h = 2166136261
    for a in args:
        h = ((h ^ (int(a) & 0xffffffff)) * 16777619) & 0xffffffff
    h ^= h >> 13
    h = (h * 0x5bd1e995) & 0xffffffff
    h ^= h >> 15
    return h / 4294967295.0


def cells(x, y, z):
    """Worley F1 distance (unit cells) -- for pits and blooms."""
    fx, fy, fz = _floor(x), _floor(y), _floor(z)
    best = 9.0
    for dx in (-1, 0, 1):
        for dy in (-1, 0, 1):
            for dz in (-1, 0, 1):
                cx, cy, cz = fx + dx, fy + dy, fz + dz
                px = cx + hash01(cx, cy, cz, 1)
                py = cy + hash01(cx, cy, cz, 2)
                pz = cz + hash01(cx, cy, cz, 3)
                d = (px - x) ** 2 + (py - y) ** 2 + (pz - z) ** 2
                if d < best:
                    best = d
    return math.sqrt(best)
