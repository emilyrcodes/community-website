"""Three lily pads of radius 1 (closed shells: veined top, soft rim, rosy underside) with a V notch along +x."""
import math
import random
from lib.geo import add, sub, mul, dot, cross, norm, smoothstep, mix, clamp
from lib.noise import perlin
from lib.shape import Mesh, bake_ao
from lotus import stem, lerp3
from textures import PAD_SPAN
import veins

WHITE_UV = (0.012, 0.012)                     # corner of the pad texture that is pure white
UNDER, UNDER_RIM = (0.96, 0.87, 0.92), (1.0, 0.88, 0.915)      # dusty rose and mauve
RHO = (0.05, 0.14, 0.26, 0.39, 0.52, 0.64, 0.74, 0.82, 0.885, 0.935, 0.972, 1.0)
GAP = (2 * math.pi - 2 * veins.EDGE) / (veins.PRIMARIES - 1)


class Pad:
    def __init__(self, name, seed, notch, wave, dish, curls, rim, nibble=(), tint=(1, 1, 1), lobes=(0.015, 0.035), drops=0, cols=88):
        self.__dict__.update(locals())

    def outline(self, th):
        """Radius at angle th: a circle with slow bumps, rounded lobes at the notch and an optional nibble."""
        s = self.seed
        R = 0.985 + 0.030 * perlin(math.cos(th) * 1.3 + s, math.sin(th) * 1.3, s) + 0.012 * perlin(math.cos(th) * 4 + s, math.sin(th) * 4, 2.0)
        e = min(th - self.notch[0] - self.notch[1], 2 * math.pi - self.notch[0] - self.notch[1] - th)
        t = clamp(e / 0.42); R *= 1 - 0.20 * (1 - t) ** 2.6
        for a, w, d in self.nibble:
            q = (th - a) / w
            if abs(q) < 1:
                R -= d * math.sqrt(1 - q * q) * (1 + 0.18 * math.sin(q * 11))
        return R

    def curl(self, th):
        """How steeply the rim turns up here (radians)."""
        k = self.rim * (0.65 + 0.9 * perlin(math.cos(th) * 1.7 + self.seed * 2, math.sin(th) * 1.7, 5.0))
        for a, w, h in self.curls:
            d = math.atan2(math.sin(th - a), math.cos(th - a)) / w
            k += h * math.exp(-d * d)
        return max(-0.05, k)

    def column(self, f):
        """Points of the top surface along one radius; f = 0..1 round the pad from lobe to lobe."""
        n = 48; out = []; kth = None
        h1 = self.notch[0] + self.notch[1]; thr = h1 + (2 * math.pi - 2 * h1) * f
        R, K = self.outline(thr), self.curl(thr); r = y = 0.0; prev = 0.0; P = []
        for i in range(n + 1):
            rho = i / n
            if i:
                ph = K * smoothstep(0.66, 1.02, (rho + prev) / 2) ** 1.4
                r += math.cos(ph) * R / n; y += math.sin(ph) * R / n
            P.append((r, y)); prev = rho
        for rho in RHO:
            x = rho * n; i = min(n - 1, int(x)); q = x - i
            r = mix(P[i][0], P[i + 1][0], q); y = mix(P[i][1], P[i + 1][1], q)
            hh = self.notch[0] + self.notch[1] * rho * rho; th = hh + (2 * math.pi - 2 * hh) * f
            y += 0.013 + self.dish * rho * rho - 0.004 * smoothstep(0.25, 0.0, rho)
            y += self.wave * smoothstep(0.35, 1.0, rho) ** 1.5 * (perlin(math.cos(th) * 2.6 + self.seed, math.sin(th) * 2.6, 9.0) + 0.45 * perlin(math.cos(th) * 6, math.sin(th) * 6, self.seed))
            # tissue rises to each main vein and sags softly between them
            y += 0.0065 * math.cos(2 * math.pi * (th - veins.EDGE) / GAP) * smoothstep(0.04, 0.25, rho) * smoothstep(0.88, 0.60, rho)
            y += self.lobes[0] * math.exp(-(f / 0.05) ** 2) * rho + self.lobes[1] * math.exp(-((1 - f) / 0.05) ** 2) * rho
            y = max(y, 0.011)
            out.append(((r * math.cos(th), y, r * math.sin(th)), rho, th))
        return out

    def build(self):
        M = Mesh(self.name, 'pad'); rng = random.Random(self.seed); n = self.cols
        cols = [self.column(j / n) for j in range(n + 1)]
        uv = lambda rho, th: (0.5 + 0.5 * rho * math.cos(th) / PAD_SPAN, 0.5 + 0.5 * rho * math.sin(th) / PAD_SPAN)
        def tint(rho, th):
            g = 1 + 0.05 * perlin(math.cos(th) * 1.5 * rho + 3, math.sin(th) * 1.5 * rho, self.seed) - 0.03
            return tuple(clamp(c * g) for c in self.tint)
        # top: rows go outward, columns go round; clockwise from above, so flip
        T = [[M.vert(cols[j][i][0], uv(*cols[j][i][1:]), tint(*cols[j][i][1:])) for j in range(n + 1)] for i in range(len(RHO))]
        c0 = M.vert((0.0, 0.009, 0.0), (0.5, 0.5), self.tint)
        M.grid(T)
        for j in range(n):
            M.tri(c0, T[0][j + 1], T[0][j])
        # underside: the same sheet, a little below and inside
        thick = lambda rho: mix(0.016, 0.0055, smoothstep(0.5, 1.0, rho))
        U = []
        top = Mesh(); top.pos, top.tris = M.pos, M.tris; top.normals()
        for i, rho in enumerate(RHO):
            row = []
            for j in range(n + 1):
                p = M.pos[T[i][j]]; m = top.nrm[T[i][j]]
                row.append(M.vert(add(p, mul(m, -thick(rho))), WHITE_UV, lerp3(UNDER, UNDER_RIM, smoothstep(0.70, 1.0, rho) * 0.9), 0.95))
            U.append(row)
        c1 = M.vert((0.0, -0.008, 0.0), WHITE_UV, UNDER, 0.95)
        M.grid(U, flip=True)
        for j in range(n):
            M.tri(c1, U[0][j], U[0][j + 1])
        # rim: top edge -> rounded middle -> under edge, all the way round the outline, notch included
        loop_t = [c0] + [T[i][0] for i in range(len(RHO))] + T[-1][1:] + [T[i][n] for i in range(len(RHO) - 2, -1, -1)]
        loop_u = [c1] + [U[i][0] for i in range(len(RHO))] + U[-1][1:] + [U[i][n] for i in range(len(RHO) - 2, -1, -1)]
        k = len(loop_t); mid = []; mid2 = []
        for q in range(k):
            a, b = M.pos[loop_t[q]], M.pos[loop_u[q]]; m = mul(add(a, b), 0.5)
            p0, p1 = M.pos[loop_t[q - 1]], M.pos[loop_t[(q + 1) % k]]; t = sub(p1, p0); o = norm((-t[2], 0, t[0]))
            o = mul(o, -1); m = add(m, mul(o, 0.0025 if q else 0.0))
            mid.append(M.vert(m, M.uv[loop_t[q]], M.col[loop_t[q]], 1.0)); mid2.append(M.vert(m, WHITE_UV, lerp3(M.col[loop_u[q]], UNDER_RIM, 0.8), 1.0))
        M.grid([loop_t, mid], close=True); M.grid([mid2, loop_u], close=True)
        under = {i for row in U for i in row} | set(mid2)
        stem(M, 0.0, r=0.022, sides=7, segs=4, lean=(0.10, 0.05))
        self.first_drop = len(M.pos)
        for _ in range(self.drops):
            self.drop(M, cols, rng)
        bake_ao(M, 48, 0.5, eps=0.003, two_sided=False, floor=0.70)
        # Underside normals lean outward instead of straight down, so the rim seen from the low
        # camera takes light from the sky and stays a soft rose rather than a dark outline.
        for i in under:
            x, y, z = M.pos[i]; r = math.hypot(x, z) or 1.0; n = M.nrm[i]
            k = smoothstep(0.35, 0.75, r)
            M.nrm[i] = norm(lerp3(n, (n[0] * 0.5 + x / r, min(-0.10, n[1] * 0.16), n[2] * 0.5 + z / r), k)) if k else n
        for i in range(self.first_drop, len(M.ao)):
            M.ao[i] = 1.0
        return M

    def drop(self, M, cols, rng):
        """A dew drop: a small flattened dome resting on the leaf."""
        j = rng.randrange(6, self.cols - 6); i = rng.randrange(2, 8); t = rng.random()
        a, b = cols[j][i][0], cols[j][i + 1][0]; c = tuple(mix(a[k], b[k], t) for k in range(3)); r = rng.uniform(0.013, 0.034)
        N = 9; rings = []
        for q, h, col in ((1.0, -0.15, (0.55, 0.78, 0.62)), (1.04, 0.22, (0.74, 0.90, 0.80)), (0.80, 0.62, (0.92, 0.985, 0.97)), (0.42, 0.84, (1, 1, 1))):
            rings.append([M.vert((c[0] + r * q * math.cos(2 * math.pi * s / N), c[1] + r * h * 0.8, c[2] + r * q * math.sin(2 * math.pi * s / N)), WHITE_UV, col) for s in range(N)])
        M.grid(rings, close=True, flip=True)
        M.fan(M.vert((c[0], c[1] + r * 0.72, c[2]), WHITE_UV, (1, 1, 1)), rings[-1], flip=True)


PADS = [
    Pad('padA', 4, (0.07, 0.06), 0.020, 0.014, [(2.5, 0.55, 0.55), (4.6, 0.7, 0.35)], 0.22, drops=9, tint=(0.985, 1.0, 0.975)),
    Pad('padB', 9, (0.11, 0.12), 0.034, 0.024, [(1.5, 0.42, 1.15), (3.9, 0.8, 0.40)], 0.34, tint=(0.94, 0.985, 0.985), lobes=(0.05, 0.02)),
    Pad('padC', 15, (0.03, 0.045), 0.026, 0.010, [(5.0, 0.6, 0.60)], 0.18, nibble=[(2.05, 0.115, 0.10), (2.27, 0.07, 0.045)], tint=(1.0, 0.985, 0.95), lobes=(0.012, 0.045)),
]


def make(name):
    return next(p for p in PADS if p.name == name).build()
