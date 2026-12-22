"""Lotus flowers (Nelumbo style), petal by petal: open, open-low, half-open, bud and a seed pod.

Every flower stands at the origin: y = 0 is the water, the bloom rests just above it and a short
stem goes down to y = -0.6. The open flower is about 1.0 in radius.
"""
import math
import random
from lib.geo import add, sub, mul, dot, cross, norm, smoothstep, mix, clamp
from lib.noise import perlin
from lib.shape import Mesh, tube, bake_ao

RAD = math.pi / 180
# petal texture: three petals side by side (centre s, half width), then a pure white strip for everything else
PETAL_S, PETAL_HALF, WHITE_UV = (0.16, 0.48, 0.80), 0.145, (0.985, 0.5)
# sRGB vertex tints for the parts that are not petals
STEM_TOP, STEM_LOW = (0.70, 0.85, 0.62), (0.56, 0.78, 0.68)
POD_SIDE, POD_TOP, POD_RIM = (0.76, 0.86, 0.52), (0.90, 0.92, 0.60), (0.95, 0.95, 0.70)
FILAMENT, ANTHER, ANTHER_TIP = (1.0, 0.975, 0.89), (1.0, 0.86, 0.56), (1.0, 0.98, 0.92)


def lerp3(a, b, t):
    return tuple(a[k] + (b[k] - a[k]) * t for k in range(3))


def width_profile(u, um, base, pinch):
    """Half width along the petal, 0..1: narrow claw, broad belly past the middle, tapering to a small point."""
    if u < um:
        return base + (1 - base) * math.sin(math.pi / 2 * u / um) ** 1.12
    t = (u - um) / (1 - um)
    return max(0.0, 1 - t ** 2.25) ** 0.80 * (1 - pinch * smoothstep(0.62, 1.0, t))


class Petal:
    """A petal as a smooth surface at(u, v): u from base to tip, v from edge to edge (-1..1)."""

    def __init__(self, az, L, W, e0, e1, cup, r0=0.075, y0=0.07, bow=1.25, reflex=0.0, twist=0.0, sway=0.0,
                 roll=0.10, wave=0.03, um=0.57, base=0.26, pinch=0.30, seed=0.0):
        self.__dict__.update(locals())
        n = self.n = 40
        self.mid = [(r0, y0)]; self.el = []
        for i in range(n + 1):
            u = i / n
            self.el.append((e0 + (e1 - e0) * u ** bow - reflex * smoothstep(0.70, 1.0, u)) * RAD)
        for i in range(n):
            e = (self.el[i] + self.el[i + 1]) / 2; r, y = self.mid[-1]
            self.mid.append((r + math.cos(e) * L / n, y + math.sin(e) * L / n))

    def at(self, u, v):
        x = min(self.n - 1e-6, max(0.0, u * self.n)); i = int(x); f = x - i
        r = mix(self.mid[i][0], self.mid[i + 1][0], f); y = mix(self.mid[i][1], self.mid[i + 1][1], f)
        e = mix(self.el[i], self.el[i + 1], f)
        w = self.W * max(0.018, width_profile(u, self.um, self.base, self.pinch))
        # across: an arc (the spoon), whose edges relax outward a little
        A = self.cup * (0.55 + 0.45 * math.sin(math.pi * min(1.0, 0.12 + u * 0.95)))
        ph = v * A; R = w / A
        side = R * math.sin(ph); lift = R * (1 - math.cos(ph))
        av = abs(v)
        lift -= self.roll * w * smoothstep(0.62, 1.05, av) ** 2 * smoothstep(0.15, 0.5, u)
        lift += self.wave * w * 2.2 * v * av * perlin(u * 3.1 + self.seed, 3.7 if v > 0 else 9.1, self.seed * 1.7) * smoothstep(0.1, 0.5, u)
        lift -= 0.030 * w * math.exp(-(v / 0.10) ** 2) * smoothstep(1.0, 0.6, u)          # the midrib's shallow channel
        lift += 0.05 * self.W * perlin(u * 2.3 + self.seed * 3.0, v * 1.1, self.seed)     # no two petals quite alike
        tw = self.twist * RAD * u
        side, lift = side * math.cos(tw) - lift * math.sin(tw), side * math.sin(tw) + lift * math.cos(tw)
        side += self.sway * self.L * u * u
        rr = r - math.sin(e) * lift; yy = y + math.cos(e) * lift
        ca, sa = math.cos(self.az), math.sin(self.az)
        return (ca * rr - sa * side, yy, sa * rr + ca * side)

    def build(self, M, nu, vs, variant, tint, tint_base, lip=0.006):
        """Adds the petal; its front face is the inner (upper) side. The rim folds back by `lip`: a bright, thick-looking edge."""
        rows = []
        for i in range(nu + 1):
            t = i / nu; u = 1 - (1 - t) ** 1.30
            row = []
            c = lerp3(tint_base, tint, smoothstep(0.0, 0.34, u))
            pts = [self.at(u, v) for v in vs]
            s = lambda v: PETAL_S[variant] + v * PETAL_HALF
            if lip:
                e = 0.02
                n = norm(cross(sub(self.at(u, 0.3), self.at(u, -0.3)), sub(self.at(min(1, u + e), 0), self.at(max(0, u - e), 0))))
                h = sub(pts[0], pts[len(pts) // 2])
                k = min(lip * (0.2 + 0.8 * smoothstep(0.0, 0.25, u)), 0.45 * math.sqrt(dot(h, h)))    # never wider than the tip it folds from
                a = add(pts[0], add(mul(n, -k), mul(norm(sub(pts[1], pts[0])), k * 0.35)))
                b = add(pts[-1], add(mul(n, -k), mul(norm(sub(pts[-2], pts[-1])), k * 0.35)))
                row.append(M.vert(a, (s(-0.97), 0.02 + 0.96 * u), c))
            row += [M.vert(p, (s(v * 0.97), 0.02 + 0.96 * u), c) for p, v in zip(pts, vs)]
            if lip:
                row.append(M.vert(b, (s(0.97), 0.02 + 0.96 * u), c))
            rows.append(row)
        M.grid(rows)
        # close the tip in a fine point
        a, b = self.at(1.0, 0.0), self.at(0.97, 0.0); d = sub(a, b); last = rows[-1][1:-1] if lip else rows[-1]
        k = M.vert(add(a, mul(d, 0.60)), (PETAL_S[variant], 0.98), tint)
        for p, q in zip(last, last[1:]):
            M.tri(p, q, k)


COLS8 = (-1.0, -0.90, -0.66, -0.36, 0.0, 0.36, 0.66, 0.90, 1.0)
COLS7 = (-1.0, -0.84, -0.48, 0.0, 0.48, 0.84, 1.0)
COLS4 = (-1.0, -0.6, 0.0, 0.6, 1.0)


def stem(M, top, bend=(0.0, 0.0), r=0.026, sides=7, segs=5, bottom=-0.6, lean=(0.05, 0.02)):
    """Stem from under the water to height `top`. bend moves the top sideways; lean moves the foot."""
    path = []
    for i in range(segs + 1):
        y = mix(bottom, top, i / segs); t = max(0.0, y / top) if top > 0 else 0.0; d = max(0.0, y / bottom)
        path.append((bend[0] * t * t + lean[0] * d * d, y, bend[1] * t * t + lean[1] * d * d))
    tube(M, path, [r * (1.12 - 0.12 * i / segs) for i in range(segs + 1)], sides,
         lambda t: lerp3(STEM_LOW, STEM_TOP, smoothstep(0.45, 0.95, t)), WHITE_UV, cap_end=False)


def pod(M, y0, h, r_low, r_top, seeds, segs, rng, detail=2, side=POD_SIDE, top=POD_TOP, rim=POD_RIM, center=(0, 0), seedc=(0.86, 0.80, 0.52)):
    """The flat-topped seed head: a flaring cone, a rounded rim and a dished top with a seed in every pit."""
    cx, cz = center
    prof = [(r_low, 0.0, side), (mix(r_low, r_top, 0.42), h * 0.36, side), (mix(r_low, r_top, 0.86), h * 0.74, side),
            (r_top * 1.0, h * 0.93, lerp3(side, rim, 0.6)), (r_top * 0.985, h * 1.0, rim), (r_top * 0.90, h * 1.012, rim)]
    if detail < 2:
        prof = [prof[0], prof[2], prof[4]]
    rings = []
    lob = [1 + 0.035 * math.sin(3 * a + 1.0) + 0.02 * math.sin(7 * a) for a in (2 * math.pi * k / segs for k in range(segs))]
    for r, y, c in prof:
        k0 = y / h
        rings.append([M.vert((cx + r * mix(1, lob[k], k0) * math.cos(a), y0 + y, cz + r * mix(1, lob[k], k0) * math.sin(a)), WHITE_UV,
                             lerp3(c, mul(c, 0.92), 0.5 * (1 + math.cos(a * segs / 2)) if detail > 1 and k0 < 0.9 else 0))
                      for k, a in enumerate(2 * math.pi * k / segs for k in range(segs))])
    for i in range(1, 3 if detail > 1 else 1):                                          # the dish
        r = r_top * (0.62 if i == 1 else 0.30)
        rings.append([M.vert((cx + r * math.cos(2 * math.pi * k / segs), y0 + h * (0.985 if i == 1 else 0.965), cz + r * math.sin(2 * math.pi * k / segs)), WHITE_UV, top) for k in range(segs)])
    M.grid(rings, close=True, flip=True)
    M.fan(M.vert((cx, y0 + h * 0.96, cz), WHITE_UV, top), rings[-1], flip=True)
    if not seeds:
        return
    spots = [(0.0, 0.0)] + [(0.40, a * 2 * math.pi / 6 + 0.2) for a in range(6)] + [(0.76, a * 2 * math.pi / 11) for a in range(11)]
    for r, a in spots[:seeds]:
        r = r * r_top * rng.uniform(0.95, 1.05); a += rng.uniform(-0.06, 0.06)
        p = (cx + r * math.cos(a), y0 + h * (0.965 + 0.03 * min(1, r / r_top / 0.7)), cz + r * math.sin(a)); q = r_top * 0.115
        n = 7
        # raised lip of the pit, dark inside, and the seed's dome
        R = [[M.vert((p[0] + q * k * math.cos(2 * math.pi * j / n), p[1] + dy * q, p[2] + q * k * math.sin(2 * math.pi * j / n)), WHITE_UV, c) for j in range(n)]
             for k, dy, c in ((1.45, 0.0, top), (1.12, 0.34, rim), (0.80, 0.06, mul(top, 0.66)))]
        M.grid(R, close=True, flip=True)
        D = [[M.vert((p[0] + q * k * math.cos(2 * math.pi * j / n), p[1] + dy * q, p[2] + q * k * math.sin(2 * math.pi * j / n)), WHITE_UV, c) for j in range(n)]
             for k, dy, c in ((0.70, 0.02, mul(seedc, 0.85)), (0.56, 0.52, seedc))]
        M.grid(D, close=True, flip=True)
        M.fan(M.vert((p[0], p[1] + 0.72 * q, p[2]), WHITE_UV, lerp3(seedc, (1, 1, 1), 0.3)), D[-1], flip=True)


def stamens(M, n, rng, y0, height, r_in, r_out, low=False):
    """A dense ring of fine filaments that lean out round the pod, each with a plump anther and a pale tip."""
    for i in range(n):
        a = i * 2.399963 + rng.uniform(-0.12, 0.12); k = ((i * 0.618034) % 1.0) ** 0.8
        end = mix(r_in, r_out, k) * rng.uniform(0.96, 1.05); hh = height * rng.uniform(0.92, 1.08) * (1.06 - 0.30 * k); da = rng.uniform(-0.16, 0.16)
        def P(t):
            r = 0.072 + (end - 0.072) * (0.55 * t + 0.62 * t * t - 0.17 * t ** 4); b = a + da * t
            return (r * math.cos(b), y0 + hh * (t - 0.12 * t * t) / 0.88, r * math.sin(b))
        g = rng.uniform(0.95, 1.0); an = (ANTHER[0], ANTHER[1] * g, ANTHER[2] * g * g)
        if low:
            tube(M, [P(0.1), P(0.62), P(1.0)], [0.007, 0.012, 0.013], 3, lambda t: FILAMENT if t < 0.3 else an, WHITE_UV)
            continue
        tube(M, [P(0.05), P(0.67)], [0.0045, 0.0045], 3, FILAMENT, WHITE_UV, cap_end=False)
        tube(M, [P(0.64), P(0.72), P(0.92), P(1.0)], [0.0045, 0.0105, 0.0100, 0.0060], 3, lambda t: an if t < 0.9 else ANTHER_TIP, WHITE_UV)


def whorl(rng, n, off, spread=0.10, **k):
    """n petals round the axis; every parameter may be (value, plus-minus)."""
    out = []
    for i in range(n):
        q = {p: (v[0] + rng.uniform(-v[1], v[1]) if isinstance(v, tuple) else v) for p, v in k.items()}
        q['az'] = (i + off) * 2 * math.pi / n + rng.uniform(-spread, spread); q['seed'] = rng.uniform(1, 60)
        q['twist'] = rng.uniform(-9, 9); q['sway'] = rng.uniform(-0.045, 0.045)
        out.append(q)
    return out


def petal_mesh(M, petals, nu, vs, rng, lip):
    for i, (q, layer) in enumerate(petals):
        g = rng.uniform(0.965, 1.0); warm = rng.uniform(-0.012, 0.012)
        tint = (min(1, g + 0.01), g - 0.008 + warm, g - 0.004 - warm)
        base = lerp3(tint, (0.93, 0.98, 0.86), 0.75 if layer == 0 else 0.45 if layer == 1 else 0.2)
        Petal(**q).build(M, nu, vs, rng.randrange(3), tint, base, lip)


def open_petals(seed=7):
    rng = random.Random(seed); P = []
    a = whorl(rng, 6, 0.0, 0.13, L=(0.94, 0.03), W=(0.235, 0.012), e0=(3, 3), e1=(17, 5), cup=(0.62, 0.08), y0=0.060, bow=1.5, reflex=(5, 8), roll=0.16, wave=0.10)
    a[1].update(e0=9, e1=-7, bow=1.1, reflex=-16, cup=0.50); a[4].update(e0=8, e1=-5, bow=1.0, reflex=-20, cup=0.46, L=0.90)
    P += [(q, 0) for q in a]
    P += [(q, 1) for q in whorl(rng, 7, 0.35, 0.10, L=(0.92, 0.035), W=(0.262, 0.012), e0=(14, 3), e1=(40, 5), cup=(0.80, 0.07), y0=0.070, bow=1.35, reflex=(6, 6), roll=0.14, wave=0.08)]
    P += [(q, 2) for q in whorl(rng, 7, 0.05, 0.09, L=(0.83, 0.03), W=(0.250, 0.012), e0=(27, 3), e1=(60, 5), cup=(0.92, 0.07), y0=0.080, bow=1.2, reflex=(6, 6), roll=0.12, wave=0.07)]
    P += [(q, 3) for q in whorl(rng, 6, 0.40, 0.10, L=(0.69, 0.03), W=(0.205, 0.010), e0=(38, 3), e1=(70, 5), cup=(0.95, 0.08), y0=0.088, bow=1.1, reflex=(8, 6), roll=0.10, wave=0.07)]
    P += [(q, 4) for q in whorl(rng, 4, 0.15, 0.16, L=(0.54, 0.04), W=(0.138, 0.012), e0=(38, 2), e1=(82, 4), cup=(0.70, 0.08), r0=0.095, y0=0.088, bow=0.95, reflex=(10, 6), roll=0.06, wave=0.08)]
    return P


def receptacle(M, sides, y=0.082):
    """The stem widens into a small cup that holds the petals."""
    prof = ((0.028, y - 0.062), (0.046, y - 0.040), (0.074, y - 0.018), (0.090, y))
    M.grid([[M.vert((r * math.cos(2 * math.pi * k / sides), h, r * math.sin(2 * math.pi * k / sides)), WHITE_UV, lerp3(STEM_TOP, (0.94, 0.98, 0.89), (r - 0.028) / 0.062)) for k in range(sides)] for r, h in prof], close=True, flip=True)


def assemble(name, P, seed, nu, cols, lip, heart, rays=48):
    M = Mesh(name, 'petal'); petal_mesh(M, P, nu, cols, random.Random(seed), lip)
    H = Mesh(); heart(H)
    bake_ao(M, rays, 0.50, floor=0.50, blockers=[H], power=0.9)        # petals let light through: only a soft shade between them
    bake_ao(H, rays, 0.35, floor=0.66, blockers=[M], two_sided=False)
    if lip:                                                            # the folded rim hides itself: take the shade of its neighbour
        n = len(cols) + 2; per = (nu + 1) * n + 1
        for f in range(0, len(M.pos), per):
            for i in range(nu + 1):
                k = f + i * n; M.ao[k] = M.ao[k + 1] = M.ao[k + 2]; M.ao[k + n - 1] = M.ao[k + n - 2] = M.ao[k + n - 3]
            M.ao[f + per - 1] = M.ao[f + nu * n + n // 2]
    M.append(H)
    return M


def lotus_open(low=False):
    def heart(M):
        rng = random.Random(11)
        pod(M, 0.085, 0.235, 0.062, 0.140, 0 if low else 18, 10 if low else 20, rng, 1 if low else 2)
        stamens(M, 38 if low else 118, rng, 0.085, 0.270, 0.160, 0.242, low)
        stem(M, 0.045, r=0.028, sides=5 if low else 7, segs=2 if low else 4); receptacle(M, 6 if low else 10)
    if low:
        return assemble('lotusOpenLow', open_petals(), 11, 8, COLS4, 0, heart, 32)
    return assemble('lotusOpen', open_petals(), 11, 18, COLS7, 0.006, heart)


def lotus_half():
    rng = random.Random(23); P = []
    a = whorl(rng, 5, 0.0, 0.14, L=(0.84, 0.03), W=(0.240, 0.012), e0=(12, 4), e1=(50, 7), cup=(0.80, 0.08), y0=0.055, bow=1.0, reflex=(10, 8), roll=0.14, wave=0.09)
    a[2].update(e0=8, e1=14, reflex=-8, cup=0.6)
    P += [(q, 0) for q in a]
    P += [(q, 1) for q in whorl(rng, 6, 0.4, 0.10, L=(0.90, 0.03), W=(0.265, 0.010), e0=(26, 3), e1=(86, 5), cup=(0.98, 0.06), y0=0.065, bow=0.75, reflex=(4, 8), roll=0.10, wave=0.06)]
    P += [(q, 2) for q in whorl(rng, 6, 0.1, 0.08, L=(0.88, 0.03), W=(0.255, 0.010), e0=(38, 3), e1=(97, 5), cup=(1.10, 0.06), y0=0.075, bow=0.70, reflex=(0, 6), roll=0.08, wave=0.05)]
    P += [(q, 3) for q in whorl(rng, 5, 0.3, 0.12, L=(0.78, 0.04), W=(0.215, 0.010), e0=(52, 3), e1=(102, 4), cup=(1.15, 0.08), y0=0.080, bow=0.70, reflex=(0, 6), roll=0.05, wave=0.05)]
    def heart(M):
        r = random.Random(4); pod(M, 0.08, 0.20, 0.058, 0.115, 0, 12, r, 1)
        stamens(M, 40, r, 0.080, 0.25, 0.135, 0.19); stem(M, 0.045, r=0.027, segs=4); receptacle(M, 10)
    return assemble('lotusHalf', P, 23, 17, COLS7, 0.006, heart)


def lotus_bud():
    """A closed bud: overlapping petals wound round an egg that ends in a point, on a slightly bent stem."""
    M = Mesh('lotusBud', 'petal'); rng = random.Random(5)
    H, RAD0, Y0 = 0.62, 0.185, 0.34                                    # bud length, widest radius, foot height
    def prof(u):
        t = u / 0.40 if u < 0.40 else (u - 0.40) / 0.60
        return RAD0 * (0.30 + 0.70 * math.sin(math.pi / 2 * t) ** 0.9 if u < 0.40 else (1 - t ** 1.75) ** 0.92 + 0.02 * (1 - t))
    bend = (0.12, 0.03); tilt = 13 * RAD
    def place(p):                                                      # lean the egg the way the stem bends
        x, y, z = p; y -= 0.0
        x, y = x * math.cos(tilt) + y * math.sin(tilt), -x * math.sin(tilt) + y * math.cos(tilt)
        return (x + bend[0], y + Y0, z + bend[1])
    # (turn, distance from the core, how far up it reaches, half width in radians)
    order = [(k, 0.000, 1.0, 1.22) for k in (0, 1, 2)] + [(k + 0.5, 0.017, 0.975, 1.12) for k in (0, 1, 2)] + [(k + 0.18, 0.034, 0.90, 0.92) for k in (0, 1, 2)] + [(0.72, 0.047, 0.55, 0.66), (2.25, 0.047, 0.46, 0.60)]
    # a closed core, so the tip shows more petals and never daylight
    core = []; cs = 12
    for i in range(12):
        u = 0.30 + 0.695 * i / 11
        core.append([M.vert(place((math.cos(a) * prof(u) * 0.985, u * H, math.sin(a) * prof(u) * 0.985)), (PETAL_S[1] + 0.8 * PETAL_HALF * math.sin(a * 2), 0.10 + 0.84 * u), (0.97, 0.955, 0.97)) for a in (2 * math.pi * j / cs for j in range(cs))])
    M.grid(core, close=True, flip=True); M.fan(M.vert(place((0, H * 1.005, 0)), (PETAL_S[1], 0.96), (0.97, 0.955, 0.97)), core[-1], flip=True)
    for n, (k, off, top, half) in enumerate(order):
        az = k * 2 * math.pi / 3 + rng.uniform(-0.06, 0.06); var = rng.randrange(3); outer = n >= 9
        g = rng.uniform(0.97, 1.0); tint = (g, g - 0.01, g); base = lerp3(tint, (0.86, 0.96, 0.78), 0.9 if outer else 0.6)
        if outer:
            tint = lerp3(tint, (0.96, 0.98, 0.93), 0.5)
        rows = []; nu = 14 if outer else 18
        for i in range(nu + 1):
            t = i / nu; u = 1 - (1 - t) ** 1.3; row = []; uu = u * top
            w = half * max(0.012, width_profile(u, 0.42, 0.60, 0.10)); close = 1 - 0.80 * smoothstep(0.62, 1.0, uu)
            for v in COLS8:
                a = az + v * w + 0.50 * uu * uu                           # petals wind gently round the bud
                lift = off + 0.0055 * v * smoothstep(0, 0.25, u) + 0.004 * smoothstep(0.75, 1.0, abs(v)) + (0.020 if outer else 0.006) * smoothstep(0.75, 1.0, u)
                r = prof(uu) + lift * (0.25 + 0.75 * smoothstep(0, 0.18, u)) * close
                row.append(M.vert(place((math.cos(a) * r, uu * H, math.sin(a) * r)), (PETAL_S[var] + v * 0.97 * PETAL_HALF, 0.10 + 0.88 * u), lerp3(base, tint, smoothstep(0.05, 0.5, u))))
            rows.append(row)
        M.grid(rows, flip=True)                                        # the outside is the front here
    # the stem runs up into the bud
    path = [(-0.03, -0.6, -0.01), (0.0, -0.3, 0.0), (0.005, 0.0, 0.0), (0.03, 0.14, 0.008), (0.07, 0.26, 0.018), (0.100, 0.325, 0.025), (bend[0] - 0.001, Y0 + 0.012, bend[1])]
    tube(M, path, [0.026, 0.025, 0.024, 0.023, 0.025, 0.036, 0.050], 9, lambda t: lerp3(STEM_LOW, STEM_TOP, smoothstep(0.35, 0.8, t)), WHITE_UV)
    bake_ao(M, 48, 0.3, floor=0.66, two_sided=False)
    return M


def seed_pod():
    M = Mesh('seedPod', 'petal'); rng = random.Random(31)
    pod(M, 0.0, 0.26, 0.050, 0.215, 18, 24, rng, 2, side=(0.72, 0.80, 0.56), top=(0.82, 0.86, 0.62), rim=(0.90, 0.92, 0.72), seedc=(0.62, 0.72, 0.50))
    tl = 16 * RAD
    M.pos = [(x * math.cos(tl) + y * math.sin(tl) + 0.10, -x * math.sin(tl) + y * math.cos(tl) + 0.50, z + 0.02) for x, y, z in M.pos]
    path = [(-0.03, -0.6, 0.0), (0.0, -0.25, 0.0), (0.0, 0.05, 0.0), (0.012, 0.25, 0.004), (0.045, 0.40, 0.012), (0.102, 0.512, 0.02)]
    tube(M, path, [0.026, 0.025, 0.024, 0.023, 0.026, 0.046], 9, lambda t: lerp3(STEM_LOW, STEM_TOP, smoothstep(0.4, 0.8, t)), WHITE_UV)
    bake_ao(M, 48, 0.35, floor=0.55, two_sided=False)
    return M
