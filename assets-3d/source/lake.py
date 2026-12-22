"""The lake itself: sculpted floor, rounded stones and soft water plants. Viewer side is +z, x to the right."""
import math
import random
from lib.geo import add, sub, mul, dot, cross, norm, smoothstep, mix, clamp
from lib.noise import perlin, fbm
from lib.shape import Mesh, tube
from lotus import lerp3
from textures import BED_TILE

X = 14.0
# big stones: x, z, radius, height of the top above the water (negative = submerged), squash
HERO = [(-2.62, 3.14, 0.40, 0.085, 0.60, 3), (-3.62, 3.02, 0.31, 0.040, 0.64, 3), (2.62, 2.98, 0.36, 0.070, 0.62, 3), (3.50, 2.88, 0.42, 0.095, 0.60, 3), (2.02, 3.42, 0.20, -0.040, 0.62, 2), (-2.05, 3.62, 0.19, -0.045, 0.60, 2),
        (-4.62, 3.12, 0.38, 0.075, 0.62, 3), (4.62, 3.10, 0.33, 0.045, 0.64, 3)]
# (all at z near 3, clear of the page's lily pads whatever the window's shape)


def floor(x, z):
    """Height of the lake floor (metres, water = 0)."""
    s = 4.0 - z                                                             # distance out from the shelf's inner edge
    y = -0.40 - 0.022 * max(0.0, s) - 0.55 * smoothstep(3.0, 12.0, s) - 1.95 * smoothstep(8.0, 32.0, s)
    y += 0.17 * smoothstep(4.0, 9.0, z)                                     # the beach side comes up to -0.25
    y += 0.13 * smoothstep(1.7, 4.2, abs(x) - 0.12 * s) * smoothstep(-3.0, 3.5, z)      # shoulders left and right in front
    k = 0.5 + 1.6 * smoothstep(0.0, 14.0, s)
    y += k * 0.085 * fbm(x * 0.33, z * 0.40, 2.0, 3)
    y += 0.022 * perlin(x * 1.1, z * 1.5, 7.0)
    y += 0.010 * math.sin(z * 9.0 + 2.2 * perlin(x * 0.5, z * 0.6, 4.0)) * smoothstep(-6.0, 1.0, z)    # broad sand ripples
    return min(-0.16, y)


def rows_z():
    z, step, out = 9.0, 0.50, []
    while z > -30.0:
        out.append(z)
        step = 0.42 if z > 6.2 else 0.17 if z > 0.5 else step * 1.035
        z -= step
    return out + [-30.0]


def bed(stones):
    M = Mesh('bed', 'bed'); N = 104
    xs = [X * math.copysign(abs(t) ** 1.30, t) for t in (2 * i / N - 1 for i in range(N + 1))]
    big = [(x, z, r) for x, z, r in stones if r > 0.10]
    ids = []
    for z in rows_z():
        row = []
        for x in xs:
            y = floor(x, z); deep = smoothstep(0.35, 2.6, -y)
            w = 0.10 * perlin(x * 0.45, z * 0.45, 11.0), 0.10 * perlin(x * 0.45, z * 0.45, 31.0)      # bends the repeat of the texture
            m = fbm(x * 0.5, z * 0.5, 6.0, 2)
            c = lerp3((1.0, 0.985, 0.965), (0.66, 0.90, 0.91), smoothstep(0.0, 0.75, deep)); c = lerp3(c, (0.55, 0.80, 0.88), smoothstep(0.6, 1.0, deep))
            c = lerp3(c, (0.80, 0.93, 0.86), clamp(m * 0.9)); c = lerp3(c, (0.93, 0.90, 0.97), clamp(-m * 0.9))
            ao = 1.0
            for a, b, r in big:
                d = math.hypot(a - x, b - z) / r
                if d < 1.9:
                    ao = min(ao, 0.66 + 0.34 * smoothstep(0.80, 1.7, d))
            row.append(M.vert((x, y, z), (x / BED_TILE + w[0], z / BED_TILE + w[1]), c, ao))
        ids.append(row)
    M.grid(ids)
    return M.normals()


# ------------------------------------------------------------------ stones
def icosphere(n):
    t = (1 + math.sqrt(5)) / 2
    V = [norm(v) for v in ((-1, t, 0), (1, t, 0), (-1, -t, 0), (1, -t, 0), (0, -1, t), (0, 1, t), (0, -1, -t), (0, 1, -t), (t, 0, -1), (t, 0, 1), (-t, 0, -1), (-t, 0, 1))]
    F = [(0, 11, 5), (0, 5, 1), (0, 1, 7), (0, 7, 10), (0, 10, 11), (1, 5, 9), (5, 11, 4), (11, 10, 2), (10, 7, 6), (7, 1, 8), (3, 9, 4), (3, 4, 2), (3, 2, 6), (3, 6, 8), (3, 8, 9), (4, 9, 5), (2, 4, 11), (6, 2, 10), (8, 6, 7), (9, 8, 1)]
    for _ in range(n):
        C = {}; G = []
        def m(a, b):
            k = (min(a, b), max(a, b))
            if k not in C:
                C[k] = len(V); V.append(norm(add(V[a], V[b])))
            return C[k]
        for a, b, c in F:
            x, y, z = m(a, b), m(b, c), m(c, a); G += [(a, x, z), (b, y, x), (c, z, y), (x, y, z)]
        F = G
    return V, F


STONE = [(0.85, 0.87, 0.91), (0.92, 0.90, 0.89), (0.94, 0.87, 0.89), (0.82, 0.89, 0.88), (0.88, 0.85, 0.94), (0.95, 0.94, 0.92), (0.80, 0.86, 0.90)]


def stone(M, x, z, r, top, squash, sub_, rng, sit=0.35):
    """One river stone. top=None rests it on the floor, else its top is at that height."""
    V, F = SPH[sub_]; sd = rng.uniform(0, 90); a = rng.uniform(0, 6.28); e = rng.uniform(0.72, 1.0); ca, sa = math.cos(a), math.sin(a)
    col = tuple(c * rng.uniform(0.95, 1.03) for c in rng.choice(STONE)); ph = rng.uniform(0, 6)
    h = r * squash
    cy = top - h * 0.98 if top is not None else floor(x, z) + h * (1 - 2 * sit * rng.uniform(0.6, 1.2))
    P = []; C = []; A = []; S = []
    for v in V:
        k = 1 + 0.20 * perlin(v[0] * 0.9 + sd, v[1] * 0.9, v[2] * 0.9) + (0.07 * perlin(v[0] * 2.3 + sd, v[1] * 2.3, v[2] * 2.3) + (0.018 * perlin(v[0] * 7 + sd, v[1] * 7, v[2] * 7) if sub_ > 1 else 0))
        # flatten towards a superellipsoid: river stones have broad faces
        q = (abs(v[0]) ** 2.5 + abs(v[1]) ** 2.5 + abs(v[2]) ** 2.5) ** (-1 / 2.5) * k
        S.append((v[0] * q * r, v[1] * q * h, v[2] * q * r * e))
    peak = max(p[1] for p in S)                                              # put the real top where it was asked for
    cy = top - peak if top is not None else min(cy, -0.10 - peak)              # the rest stay well under water
    for v, (px, py, pz) in zip(V, S):
        p = (x + px * ca - pz * sa, cy + py, z + px * sa + pz * ca); f = floor(p[0], p[2]); P.append(p)
        m = fbm(v[0] * 2.2 + sd, v[1] * 3.0, v[2] * 2.2, 3); s = perlin(v[0] * 15 + sd, v[1] * 15, v[2] * 15)
        c = tuple(x_ * (1 + 0.16 * m + 0.05 * s) for x_ in col)
        band = math.exp(-((v[1] * 0.8 + v[0] * 0.5 + 0.15 * m - 0.2 * math.sin(ph)) / 0.055) ** 2) if ph > 4 else 0
        c = lerp3(c, (0.98, 0.97, 0.96), 0.55 * band)
        if top is not None and top > 0:                                     # wet line, and a little moss low down
            wet = smoothstep(0.022, 0.002, p[1]); c = lerp3(c, mul(c, 0.88), wet)
            c = lerp3(c, (0.62, 0.76, 0.58), 0.22 * wet * smoothstep(-0.1, 0.3, m))
        c = lerp3(c, (0.66, 0.85, 0.82), 0.40 * smoothstep(-0.05, -0.9, p[1]))
        C.append(tuple(clamp(t) for t in c)); A.append(0.38 + 0.62 * smoothstep(-0.02, 0.75 * h + 0.02, p[1] - f))
    keep = [t for t in F if any(P[i][1] > floor(P[i][0], P[i][2]) - 0.012 for i in t)]
    use = {}
    for t in keep:
        for i in t:
            if i not in use:
                use[i] = M.vert(P[i], (0, 0), C[i], A[i])
        M.tri(*[use[i] for i in t])


SPH = [icosphere(k) for k in range(4)]


def stones():
    M = Mesh('stones', None); rng = random.Random(44); put = []
    def free(x, z, r):
        return all((a - x) ** 2 + (b - z) ** 2 > (0.86 * (q + r)) ** 2 for a, b, q in put)
    for x, z, r, top, sq, s in HERO:
        put.append((x, z, r)); stone(M, x, z, r, top, sq, s, rng)
    n = 0
    while n < 34:                                                            # larger rounded stones, mostly towards the sides
        z = rng.uniform(-10.0, 5.0); half = 0.9 + (11 - z) * 0.54; x = rng.choice((-1, 1)) * half * rng.random() ** 0.55; r = rng.uniform(0.10, 0.30)
        if abs(x) < 0.5 or not free(x, z, r):
            continue
        put.append((x, z, r)); stone(M, x, z, r, None, rng.uniform(0.5, 0.75), 2, rng); n += 1
    n = 0
    seeds = [p for p in put]
    while n < 150:                                                           # smooth pebbles, gathered round the big ones
        if rng.random() < 0.65:
            a, b, q = rng.choice(seeds); d = q + rng.uniform(0.02, 0.55); t = rng.uniform(0, 6.28); x, z = a + d * math.cos(t), b + d * math.sin(t)
        else:
            z = rng.uniform(-4.0, 5.4); x = rng.uniform(-1, 1) * (0.9 + (11 - z) * 0.50)
        r = rng.uniform(0.030, 0.085)
        if not free(x, z, r):
            continue
        put.append((x, z, r)); stone(M, x, z, r, None, rng.uniform(0.5, 0.8), 1, rng, 0.28); n += 1
    return M.normals(), put


# ------------------------------------------------------------------ water plants
def weeds(put):
    M = Mesh('weeds', None); rng = random.Random(77)
    PAL = [((0.46, 0.70, 0.56), (0.70, 0.88, 0.66)), ((0.44, 0.70, 0.68), (0.66, 0.88, 0.82)), ((0.58, 0.62, 0.74), (0.80, 0.78, 0.92)), ((0.52, 0.72, 0.50), (0.80, 0.90, 0.68))]
    big = [p for p in put if p[2] > 0.1]
    def spot():
        while True:
            z = rng.uniform(-9.5, 4.2) if rng.random() < 0.8 else rng.uniform(0.0, 4.4); half = 1.0 + (11 - z) * 0.54
            x = rng.choice((-1, 1)) * half * (0.25 + 0.75 * rng.random() ** 0.6)
            if all(math.hypot(a - x, b - z) > q * 0.95 for a, b, q in big):
                return x, z
    for c in range(46):                                                      # ribbon grass
        cx, cz = spot(); lo, hi = PAL[rng.choice((0, 0, 1, 1, 2, 3))]; depth = -floor(cx, cz); n = rng.randrange(11, 19)
        for i in range(n):
            a = rng.uniform(0, 6.28); d = rng.uniform(0, 0.13); x, z = cx + d * math.cos(a), cz + d * math.sin(a); y0 = floor(x, z) - 0.02
            L = min(rng.uniform(0.45, 1.15) * depth, 1.25); w = rng.uniform(0.006, 0.0115) * (1 + 0.3 * depth)
            lean = rng.uniform(0.15, 0.55); da = a + rng.uniform(-0.5, 0.5); cur = rng.uniform(0.25, 0.8); fa = rng.uniform(0, 6.28); fx, fz = math.cos(fa), math.sin(fa)
            S = 6; rows = []
            for s in range(S + 1):
                t = s / S; b = lean * t + 0.35 * t * t
                p = [x + L * (b * math.cos(da) * 0.55 + cur * t * t * 0.45), y0 + L * (t - 0.22 * t * t * cur), z + L * b * math.sin(da) * 0.55 + 0.02 * math.sin(t * 7 + a)]
                p[1] = min(p[1], -0.045 - 0.02 * (1 - t))
                ww = w * (0.65 + 0.5 * math.sin(math.pi * min(1, 0.15 + t * 0.75))) * (1 - smoothstep(0.72, 1.0, t) * 0.93)
                ca = lerp3(lo, hi, smoothstep(0.05, 0.9, t)); ao = 0.40 + 0.60 * smoothstep(0.0, 0.55, t)
                rows.append([M.vert((p[0] - fx * ww, p[1], p[2] - fz * ww), (0, 0), ca, ao), M.vert((p[0] + fx * ww, p[1], p[2] + fz * ww), (0, 0), lerp3(ca, hi, 0.3), ao)])
            M.grid(rows)
    for c in range(15):                                                      # leafy sprigs
        cx, cz = spot(); lo, hi = PAL[rng.choice((0, 1, 2, 3))]
        for i in range(3):
            x, z = cx + rng.uniform(-0.09, 0.09), cz + rng.uniform(-0.09, 0.09); y0 = floor(x, z) - 0.02; H = min(-y0 - 0.08, rng.uniform(0.25, 0.60)); a = rng.uniform(0, 6.28)
            path = [(x + 0.10 * H * t * t * math.cos(a) + 0.12 * H * t * t, y0 + H * t, z + 0.10 * H * t * math.sin(a)) for t in (0, 0.35, 0.7, 1.0)]
            tube(M, path, [0.006, 0.005, 0.004, 0.002], 3, lambda t: lerp3(lo, hi, t * 0.6), (0, 0), cap_end=False)
            for k in range(11):
                t = 0.16 + 0.84 * k / 10; p = tuple(mix(path[0][q], path[3][q], t) for q in range(3)); p = (x + (0.10 * math.cos(a) + 0.12) * H * t * t, p[1], p[2])
                b = a + k * 2.4; l = 0.075 * (1.15 - 0.6 * t) * rng.uniform(0.85, 1.15); w = l * 0.30; dx, dz = math.cos(b), math.sin(b)
                col = lerp3(lo, hi, 0.25 + 0.75 * t); q = [M.vert(p, (0, 0), lerp3(lo, hi, 0.3 * t), 0.7)]
                for s, ww, up in ((0.55, w, 0.42), (1.0, w * 0.12, 0.50)):
                    for g in (-1, 1):
                        q.append(M.vert((p[0] + dx * l * s - dz * ww * g, p[1] + l * up, p[2] + dz * l * s + dx * ww * g), (0, 0), col, 0.92))
                M.tri(q[0], q[2], q[1]); M.tri(q[1], q[2], q[4]); M.tri(q[1], q[4], q[3])
    return M.normals()
