"""Small mesh container + modelling helpers: grids, tubes, blobs, normals, ray-cast ambient occlusion."""
import math
import multiprocessing as mp
from .geo import add, sub, mul, dot, cross, norm

WHITE = (1.0, 1.0, 1.0)


class Mesh:
    """pos (xyz), uv, col (sRGB tint 0..1), ao (0..1), tris. Front faces are counter-clockwise."""

    def __init__(self, name='', texture=None):
        self.name, self.texture = name, texture
        self.pos, self.uv, self.col, self.ao, self.tris, self.nrm = [], [], [], [], [], None

    def vert(self, p, uv=(0.0, 0.0), col=WHITE, ao=1.0):
        self.pos.append(p); self.uv.append(uv); self.col.append(col); self.ao.append(ao)
        return len(self.pos) - 1

    def tri(self, a, b, c):
        if a != b and b != c and a != c:
            self.tris.append((a, b, c))

    def grid(self, ids, close=False, flip=False):
        """ids[row][col]: front side faces (d/dcol) x (d/drow) unless flip."""
        for i in range(len(ids) - 1):
            A, B = ids[i], ids[i + 1]
            n = len(A)
            for j in range(n if close else n - 1):
                k = (j + 1) % n
                a, b, c, d = A[j], A[k], B[k], B[j]
                if flip:
                    a, b, c, d = d, c, b, a
                # split along the shorter diagonal: smoother shading on curved sheets
                P = self.pos
                if _d2(P[a], P[c]) <= _d2(P[b], P[d]):
                    self.tri(a, b, c); self.tri(a, c, d)
                else:
                    self.tri(a, b, d); self.tri(b, c, d)

    def fan(self, center, ring, flip=False):
        n = len(ring)
        for j in range(n):
            a, b = ring[j], ring[(j + 1) % n]
            self.tri(center, b, a) if flip else self.tri(center, a, b)

    def append(self, o):
        b = len(self.pos)
        self.pos += o.pos; self.uv += o.uv; self.col += o.col; self.ao += o.ao
        self.tris += [(a + b, c + b, d + b) for a, c, d in o.tris]
        if o.nrm and (self.nrm is not None or b == 0):
            self.nrm = (self.nrm or []) + o.nrm
        return self

    def normals(self):
        """Angle-weighted smooth vertex normals."""
        N = [[0.0, 0.0, 0.0] for _ in self.pos]
        P = self.pos
        for t in self.tris:
            p = [P[i] for i in t]
            n = cross(sub(p[1], p[0]), sub(p[2], p[0]))
            l = math.sqrt(dot(n, n))
            if l < 1e-14:
                continue
            n = mul(n, 1 / l)
            for k in range(3):
                e, f = sub(p[(k + 1) % 3], p[k]), sub(p[(k + 2) % 3], p[k])
                d = dot(e, f) / (math.sqrt(dot(e, e) * dot(f, f)) or 1e-20)
                w = math.acos(max(-1.0, min(1.0, d)))
                q = N[t[k]]
                q[0] += n[0] * w; q[1] += n[1] * w; q[2] += n[2] * w
        self.nrm = [norm(q) if dot(q, q) > 1e-16 else (0.0, 1.0, 0.0) for q in N]
        return self

    def bounds(self):
        return [[min(p[k] for p in self.pos) for k in range(3)], [max(p[k] for p in self.pos) for k in range(3)]]


def _d2(a, b):
    return (a[0] - b[0]) ** 2 + (a[1] - b[1]) ** 2 + (a[2] - b[2]) ** 2


def tube(M, path, radii, sides, col, uv, cap_end=True, squash=1.0, cap_start=False, phase=0.0):
    """Round tube along path. col: colour or fn(t). Returns ring ids."""
    n = len(path)
    ref = None
    rings = []
    for i, p in enumerate(path):
        t = norm(sub(path[min(n - 1, i + 1)], path[max(0, i - 1)]))
        if ref is None:
            ref = (1.0, 0.0, 0.0) if abs(t[0]) < 0.8 else (0.0, 0.0, 1.0)
        u = norm(sub(ref, mul(t, dot(ref, t)))); ref = u
        v = cross(t, u)
        c = col(i / (n - 1)) if callable(col) else col
        r = radii[i]
        rings.append([M.vert(add(p, add(mul(u, math.cos(a) * r), mul(v, math.sin(a) * r * squash))), uv, c)
                      for a in (phase + 2 * math.pi * k / sides for k in range(sides))])
    M.grid(rings, close=True)
    if cap_end:
        t = norm(sub(path[-1], path[-2])); c = col(1.0) if callable(col) else col
        M.fan(M.vert(add(path[-1], mul(t, radii[-1] * 0.7)), uv, c), rings[-1])
    if cap_start:
        t = norm(sub(path[0], path[1])); c = col(0.0) if callable(col) else col
        M.fan(M.vert(add(path[0], mul(t, radii[0] * 0.7)), uv, c), rings[0], flip=True)
    return rings


# ---------------------------------------------------------------- ambient occlusion
class BVH:
    def __init__(self, pos, tris, leaf=4):
        T = []
        for a, b, c in tris:
            p, q, r = pos[a], pos[b], pos[c]
            lo = [min(p[k], q[k], r[k]) for k in range(3)]; hi = [max(p[k], q[k], r[k]) for k in range(3)]
            T.append((lo, hi, [(lo[k] + hi[k]) / 2 for k in range(3)], p + sub(q, p) + sub(r, p)))
        self.nodes = []
        self._build(T, leaf)

    def _build(self, T, leaf):
        lo = [min(t[0][k] for t in T) for k in range(3)]; hi = [max(t[1][k] for t in T) for k in range(3)]
        i = len(self.nodes); self.nodes.append(None)
        if len(T) <= leaf:
            self.nodes[i] = (lo[0], lo[1], lo[2], hi[0], hi[1], hi[2], [t[3] for t in T], 0)
        else:
            ax = max(range(3), key=lambda k: hi[k] - lo[k])
            T.sort(key=lambda t: t[2][ax]); m = len(T) // 2
            self._build(T[:m], leaf); r = len(self.nodes); self._build(T[m:], leaf)
            self.nodes[i] = (lo[0], lo[1], lo[2], hi[0], hi[1], hi[2], None, r)

    def hit(self, o, d, tmax):
        ox, oy, oz = o; dx, dy, dz = d
        ix = 1 / dx if dx else 1e30; iy = 1 / dy if dy else 1e30; iz = 1 / dz if dz else 1e30
        N = self.nodes; st = [0]
        while st:
            i = st.pop(); n = N[i]
            a = (n[0] - ox) * ix; b = (n[3] - ox) * ix
            if a > b: a, b = b, a
            c = (n[1] - oy) * iy; e = (n[4] - oy) * iy
            if c > e: c, e = e, c
            if c > a: a = c
            if e < b: b = e
            c = (n[2] - oz) * iz; e = (n[5] - oz) * iz
            if c > e: c, e = e, c
            if c > a: a = c
            if e < b: b = e
            if a > b or b < 0 or a > tmax:
                continue
            if n[6] is None:
                st.append(n[7]); st.append(i + 1); continue
            for px, py, pz, ex, ey, ez, fx, fy, fz in n[6]:
                hx = dy * fz - dz * fy; hy = dz * fx - dx * fz; hz = dx * fy - dy * fx
                det = ex * hx + ey * hy + ez * hz
                if -1e-12 < det < 1e-12:
                    continue
                inv = 1 / det; sx = ox - px; sy = oy - py; sz = oz - pz
                u = (sx * hx + sy * hy + sz * hz) * inv
                if u < 0 or u > 1:
                    continue
                qx = sy * ez - sz * ey; qy = sz * ex - sx * ez; qz = sx * ey - sy * ex
                v = (dx * qx + dy * qy + dz * qz) * inv
                if v < 0 or u + v > 1:
                    continue
                if 1e-6 < (fx * qx + fy * qy + fz * qz) * inv < tmax:
                    return True
        return False


_J = None


def _ao_job(r):
    bvh, pos, nrm, dirs, eps, two = _J
    out = []
    for i in range(*r):
        p, n = pos[i], nrm[i]; s = w = 0.0
        for d, L, k in dirs:
            c = d[0] * n[0] + d[1] * n[1] + d[2] * n[2]
            if c < 0:
                if not two:
                    continue
                e, c = -eps, -c
            else:
                e = eps
            if c < 0.06:
                continue
            c *= k; w += c
            if not bvh.hit((p[0] + n[0] * e, p[1] + n[1] * e, p[2] + n[2] * e), d, L):
                s += c
        out.append(s / w if w else 1.0)
    return out


def bake_ao(M, rays=64, maxd=0.7, eps=0.004, two_sided=True, blockers=None, floor=0.0, power=1.0, procs=4, up=0.5):
    """Vertex AO by ray casting. two_sided: averages both sides (petals are thin sheets).
    Ray lengths vary, which gives a soft fall-off; directions are shared, so neighbours agree."""
    global _J
    if M.nrm is None:
        M.normals()
    pos, tris = list(M.pos), list(M.tris)
    for b in blockers or ():
        k = len(pos); pos += b.pos; tris += [(x + k, y + k, z + k) for x, y, z in b.tris]
    g = math.pi * (3 - math.sqrt(5)); dirs = []
    for i in range(rays):
        y = 1 - 2 * (i + 0.5) / rays; r = math.sqrt(1 - y * y)
        dirs.append(((r * math.cos(i * g), y, r * math.sin(i * g)), maxd * (0.25 + 0.75 * ((i * 0.618034) % 1.0)), 1 - up + up * (y * 0.5 + 0.5) * 2))
    _J = (BVH(pos, tris), M.pos, M.nrm, dirs, eps, two_sided)
    n = len(M.pos); step = max(1, n // (procs * 6) + 1)
    jobs = [(a, min(n, a + step)) for a in range(0, n, step)]
    if procs > 1:
        with mp.get_context('fork').Pool(procs) as pool:
            res = pool.map(_ao_job, jobs, chunksize=1)
    else:
        res = [_ao_job(j) for j in jobs]
    ao = [x for r in res for x in r]
    M.ao = [M.ao[i] * (floor + (1 - floor) * ao[i] ** power) for i in range(n)]
    return M
