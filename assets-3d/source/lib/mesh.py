"""Procedural surface construction: rings, lathes, sweeps, caps.

A `Surface` is one UV chart: vertices with positions, normals and *local*
UV coordinates measured in metres (so texel density is uniform once the
chart is packed into the texture atlas). A `Node` groups surfaces into one
glTF node/mesh.
"""
import math
from .geo import add, sub, mul, dot, cross, norm, length, lerp, rot_axis


class Surface:
    def __init__(self, mat, name=''):
        self.mat = mat              # material key, e.g. 'silver', 'wood'
        self.name = name
        self.matinfo = {}           # extra per-surface data for texturing
        self.pos, self.nrm, self.luv, self.tris = [], [], [], []
        self.uv = None              # atlas UVs (filled by packer)
        self.tan = None             # tangents (x, y, z, w)
        self.curv = None            # per-vertex convexity (1/m)
        self.share = None           # surfaces with the same key share atlas space
        self.bake = True            # False -> uses another surface's texels

    def bounds_uv(self):
        us = [p[0] for p in self.luv]; vs = [p[1] for p in self.luv]
        return min(us), min(vs), max(us), max(vs)

    def area(self):
        a = 0.0
        P = self.pos
        for i, j, k in self.tris:
            a += 0.5 * length(cross(sub(P[j], P[i]), sub(P[k], P[i])))
        return a


class Node:
    def __init__(self, name, surfaces, pivot=(0.0, 0.0, 0.0), extras=None):
        self.name = name
        self.surfaces = surfaces
        self.pivot = pivot
        self.extras = extras or {}


# ------------------------------------------------------------------ rings

MAX_CHART_LEN = 0.42   # metres: long charts are split so they pack densely


def ring_surface(rings, centers, mat, name='', pole_start=None, pole_end=None,
                 split_ratio=1.7, closed=True, max_len=None):
    """Build surfaces from a list of rings (each a list of M 3D points).

    Rings are connected with quads; optional pole points close either end
    with a triangle fan. `centers` (one per ring) are used to orient the
    winding so normals point away from the centre line. Normals are
    area-weighted face normals accumulated over the welded grid (smooth
    everywhere, including across the UV seam). If the ring perimeter varies
    by more than `split_ratio` along the surface, it is split into several
    UV charts (normals stay continuous).
    """
    R = len(rings)
    M = len(rings[0])
    # ---- welded grid indexing: ring j, point i -> j*M + i ; poles after
    W = [p for ring in rings for p in ring]
    ps_idx = pe_idx = None
    if pole_start is not None:
        ps_idx = len(W); W.append(pole_start)
    if pole_end is not None:
        pe_idx = len(W); W.append(pole_end)
    faces = []
    ncol = M if closed else M - 1
    for j in range(R - 1):
        for i in range(ncol):
            i2 = (i + 1) % M
            a, b, c, d = j * M + i, j * M + i2, (j + 1) * M + i2, (j + 1) * M + i
            faces.append((a, b, c)); faces.append((a, c, d))
    if ps_idx is not None:
        for i in range(ncol):
            faces.append((ps_idx, (i + 1) % M, i))
    if pe_idx is not None:
        base = (R - 1) * M
        for i in range(ncol):
            faces.append((pe_idx, base + i, base + (i + 1) % M))
    # ---- orientation test
    s = 0.0
    for (a, b, c) in faces[: 2 * ncol * max(1, R - 1)]:
        fn = cross(sub(W[b], W[a]), sub(W[c], W[a]))
        j = min(a // M, R - 1) if a < R * M else 0
        out = sub(W[a], centers[j])
        s += dot(fn, out)
    flip = s < 0
    if flip:
        faces = [(a, c, b) for (a, b, c) in faces]
    # ---- smooth normals
    acc = [[0.0, 0.0, 0.0] for _ in W]
    for (a, b, c) in faces:
        fn = cross(sub(W[b], W[a]), sub(W[c], W[a]))
        for v in (a, b, c):
            n = acc[v]; n[0] += fn[0]; n[1] += fn[1]; n[2] += fn[2]
    WN = [norm(tuple(n)) for n in acc]
    # ---- perimeters and v coordinates
    def ring_perim(ring):
        L = 0.0
        for i in range(ncol):
            L += length(sub(ring[(i + 1) % M], ring[i]))
        return L
    per = [ring_perim(r) for r in rings]
    vcoord = [0.0]
    for j in range(1, R):
        d = sum(length(sub(rings[j][i], rings[j - 1][i])) for i in range(M)) / M
        vcoord.append(vcoord[-1] + max(d, 1e-6))
    v_ps = v_pe = None
    if ps_idx is not None:
        d = sum(length(sub(rings[0][i], pole_start)) for i in range(M)) / M
        v_ps = -d
    if pe_idx is not None:
        d = sum(length(sub(rings[-1][i], pole_end)) for i in range(M)) / M
        v_pe = vcoord[-1] + d
    # ---- split rows into chart groups by perimeter ratio
    groups = []
    start = 0
    lo = hi = max(per[0], 1e-6)
    max_len = max_len or MAX_CHART_LEN
    for j in range(1, R):
        p = max(per[j], 1e-6)
        nlo, nhi = min(lo, p), max(hi, p)
        if (nhi / nlo > split_ratio or vcoord[j] - vcoord[start] > max_len) and j - start >= 1:
            groups.append((start, j))
            start = j
            lo = hi = p
        else:
            lo, hi = nlo, nhi
    groups.append((start, R - 1))
    surfaces = []
    for gi, (j0, j1) in enumerate(groups):
        S = Surface(mat, name)
        pmax = max(per[j0:j1 + 1])
        has_ps = ps_idx is not None and j0 == 0
        has_pe = pe_idx is not None and j1 == R - 1
        vbase = v_ps if has_ps else vcoord[j0]
        local = {}
        cols = M + 1 if closed else M
        for j in range(j0, j1 + 1):
            ring = rings[j]
            sacc = 0.0
            for i in range(cols):
                ii = i % M
                if i > 0:
                    sacc += length(sub(ring[ii], ring[(i - 1) % M]))
                local[(j, i)] = len(S.pos)
                S.pos.append(ring[ii]); S.nrm.append(WN[j * M + ii])
                S.luv.append((sacc - per[j] * 0.5 + pmax * 0.5, vcoord[j] - vbase))
        for j in range(j0, j1):
            for i in range(cols - 1):
                a, b = local[(j, i)], local[(j, i + 1)]
                c, d = local[(j + 1, i + 1)], local[(j + 1, i)]
                if flip:
                    S.tris.append((a, c, b)); S.tris.append((a, d, c))
                else:
                    S.tris.append((a, b, c)); S.tris.append((a, c, d))
        if has_ps:
            pv = len(S.pos)
            S.pos.append(pole_start); S.nrm.append(WN[ps_idx]); S.luv.append((pmax * 0.5, 0.0))
            for i in range(cols - 1):
                a, b = local[(j0, i)], local[(j0, i + 1)]
                S.tris.append((pv, a, b) if flip else (pv, b, a))
        if has_pe:
            pv = len(S.pos)
            S.pos.append(pole_end); S.nrm.append(WN[pe_idx]); S.luv.append((pmax * 0.5, v_pe - vbase))
            for i in range(cols - 1):
                a, b = local[(j1, i)], local[(j1, i + 1)]
                S.tris.append((pv, b, a) if flip else (pv, a, b))
        surfaces.append(S)
    return surfaces


# ------------------------------------------------------------------ lathe

def circle2d(m):
    return [(math.cos(2 * math.pi * i / m), math.sin(2 * math.pi * i / m)) for i in range(m)]


def lathe(profile, mat, name='', segs=48, section=None, center=(0.0, 0.0, 0.0),
          radial=None, split_ratio=1.7, yrot=0.0):
    """Revolve a profile [(r, y), ...] around the vertical axis through center.

    section: closed list of unit 2D points (default: circle with `segs`
    samples) -- use a superellipse for square-ish 'lathes' (lantern, cap).
    radial(i, x, z) -> multiplier lets callers add flutes/reeding.
    Profile points with r == 0 at either end become fan poles.
    """
    sec = section or circle2d(segs)
    if yrot:
        c, s = math.cos(yrot), math.sin(yrot)
        sec = [(x * c - z * s, x * s + z * c) for x, z in sec]
    prof = list(profile)
    ps = pe = None
    cx, cy, cz = center
    if prof[0][0] <= 1e-7:
        ps = (cx, cy + prof[0][1], cz); prof = prof[1:]
    if prof[-1][0] <= 1e-7:
        pe = (cx, cy + prof[-1][1], cz); prof = prof[:-1]
    rings, centers = [], []
    for i, (r, y) in enumerate(prof):
        ring = []
        for (x, z) in sec:
            k = radial(i, x, z) if radial else 1.0
            ring.append((cx + x * r * k, cy + y, cz - z * r * k))
        rings.append(ring)
        centers.append((cx, cy + y, cz))
    return ring_surface(rings, centers, mat, name, ps, pe, split_ratio=split_ratio)


# ------------------------------------------------------------------ sweep

def path_tangents(pts):
    n = len(pts)
    T = []
    for i in range(n):
        a = pts[max(i - 1, 0)]; b = pts[min(i + 1, n - 1)]
        T.append(norm(sub(b, a)))
    return T


def rmf_frames(pts, up):
    """Rotation-minimising frames (double reflection). Returns (T, U, V)."""
    T = path_tangents(pts)
    U = [norm(sub(up, mul(T[0], dot(up, T[0]))))]
    for i in range(len(pts) - 1):
        v1 = sub(pts[i + 1], pts[i])
        c1 = dot(v1, v1)
        if c1 < 1e-20:
            U.append(U[-1]); continue
        rL = sub(U[i], mul(v1, 2 * dot(v1, U[i]) / c1))
        tL = sub(T[i], mul(v1, 2 * dot(v1, T[i]) / c1))
        v2 = sub(T[i + 1], tL)
        c2 = dot(v2, v2)
        if c2 < 1e-20:
            U.append(norm(rL)); continue
        U.append(norm(sub(rL, mul(v2, 2 * dot(v2, rL) / c2))))
    V = [norm(cross(T[i], U[i])) for i in range(len(pts))]
    return T, U, V


def sweep(path, section_fn, mat, name='', plane_normal=None, up=(0, 1, 0),
          cap_start=None, cap_end=None, cap_len=None, cap_steps=4, split_ratio=1.9):
    """Sweep a closed cross-section along a 3D path.

    section_fn(t, inset) -> closed list of 2D points (same count for all t),
    t in [0, 1] by arc length; x maps to the frame's U axis, y to V.
    plane_normal: for planar paths, U is fixed to this vector (no twist).
    cap_start / cap_end: None | 'dome' | 'flat'. cap_len(t_end) gives the
    dome depth or bevel radius.
    """
    n = len(path)
    if plane_normal is not None:
        T = path_tangents(path)
        U = [plane_normal] * n
        V = [norm(cross(T[i], plane_normal)) for i in range(n)]
    else:
        T, U, V = rmf_frames(path, up)
    cum = [0.0]
    for i in range(n - 1):
        cum.append(cum[-1] + length(sub(path[i + 1], path[i])))
    L = cum[-1]

    def ring_at(c, u, v, sec, scale=1.0):
        return [add(c, add(mul(u, x * scale), mul(v, y * scale))) for (x, y) in sec]

    rings, centers = [], []
    pole_s = pole_e = None

    def cap_rings(end):
        i = 0 if end == 's' else n - 1
        t = 0.0 if end == 's' else 1.0
        kind = cap_start if end == 's' else cap_end
        sgn = -1.0 if end == 's' else 1.0
        d = cap_len(t) if callable(cap_len) else (cap_len or 0.01)
        c, tg, u, v = path[i], T[i], U[i], V[i]
        out_r, out_c = [], []
        if kind == 'dome':
            sec = section_fn(t, 0.0)
            for k in range(1, cap_steps):
                ph = (math.pi / 2) * k / cap_steps
                cc = add(c, mul(tg, sgn * d * math.sin(ph)))
                out_r.append(ring_at(cc, u, v, sec, math.cos(ph))); out_c.append(cc)
            pole = add(c, mul(tg, sgn * d))
        else:  # flat with rounded bevel of radius d
            for k in range(1, cap_steps + 1):
                ph = (math.pi / 2) * k / cap_steps
                cc = add(c, mul(tg, sgn * d * math.sin(ph)))
                sec = section_fn(t, d * (1 - math.cos(ph)))
                out_r.append(ring_at(cc, u, v, sec)); out_c.append(cc)
            pole = add(c, mul(tg, sgn * d))
        return out_r, out_c, pole

    if cap_start:
        cr, cc, pole_s = cap_rings('s')
        rings += cr[::-1]; centers += cc[::-1]
    for i in range(n):
        t = cum[i] / L if L > 0 else 0.0
        rings.append(ring_at(path[i], U[i], V[i], section_fn(t, 0.0)))
        centers.append(path[i])
    if cap_end:
        cr, cc, pole_e = cap_rings('e')
        rings += cr; centers += cc
    return ring_surface(rings, centers, mat, name, pole_s, pole_e, split_ratio=split_ratio)


# ------------------------------------------------------------------ misc

def transform_surface(S, fn_pos, fn_dir, flip=False):
    """Apply a transform to a surface in place. fn_dir maps normals."""
    S.pos = [fn_pos(p) for p in S.pos]
    S.nrm = [norm(fn_dir(n)) for n in S.nrm]
    if flip:
        S.tris = [(a, c, b) for (a, b, c) in S.tris]
    return S


def mirror_x(S, share_key):
    """Return a mirrored (x -> -x) copy that shares atlas space with S."""
    M = Surface(S.mat, S.name)
    M.matinfo = dict(S.matinfo)
    M.pos = [(-p[0], p[1], p[2]) for p in S.pos]
    M.nrm = [(-n[0], n[1], n[2]) for n in S.nrm]
    M.luv = list(S.luv)
    M.tris = [(a, c, b) for (a, b, c) in S.tris]
    S.share = share_key
    M.share = share_key
    M.bake = False
    return M


def compute_curvature(S, weld=1e-5):
    """Per-vertex convexity estimate (1/m): >0 convex edge, <0 crevice."""
    key = {}
    wid = []
    for p in S.pos:
        k = (round(p[0] / weld), round(p[1] / weld), round(p[2] / weld))
        if k not in key:
            key[k] = len(key)
        wid.append(key[k])
    nw = len(key)
    P = [None] * nw; N = [[0.0, 0.0, 0.0] for _ in range(nw)]
    for i, w in enumerate(wid):
        P[w] = S.pos[i]
        n = S.nrm[i]; N[w][0] += n[0]; N[w][1] += n[1]; N[w][2] += n[2]
    N = [norm(tuple(n)) for n in N]
    nb = [set() for _ in range(nw)]
    for a, b, c in S.tris:
        a, b, c = wid[a], wid[b], wid[c]
        nb[a].add(b); nb[a].add(c); nb[b].add(a); nb[b].add(c); nb[c].add(a); nb[c].add(b)
    K = [0.0] * nw
    for w in range(nw):
        s = 0.0; cnt = 0
        for o in nb[w]:
            d = sub(P[o], P[w]); dd = dot(d, d)
            if dd < 1e-14: continue
            s += dot(sub(N[o], N[w]), d) / dd
            cnt += 1
        K[w] = s / cnt if cnt else 0.0
    S.curv = [K[w] for w in wid]


def compute_tangents(S):
    """Per-vertex tangents from atlas UVs. B is aligned with 'image up'
    (decreasing v), w = handedness so that B = cross(N, T) * w."""
    P, U = S.pos, S.uv
    tacc = [[0.0, 0.0, 0.0] for _ in P]
    bacc = [[0.0, 0.0, 0.0] for _ in P]
    for a, b, c in S.tris:
        e1 = sub(P[b], P[a]); e2 = sub(P[c], P[a])
        du1, dv1 = U[b][0] - U[a][0], U[b][1] - U[a][1]
        du2, dv2 = U[c][0] - U[a][0], U[c][1] - U[a][1]
        det = du1 * dv2 - du2 * dv1
        if abs(det) < 1e-14:
            continue
        r = 1.0 / det
        t = mul(sub(mul(e1, dv2), mul(e2, dv1)), r)      # dP/du
        bv = mul(sub(mul(e2, du1), mul(e1, du2)), r)     # dP/dv
        area = 0.5 * length(cross(e1, e2))
        tn = norm(t); bn = norm(bv)
        for v in (a, b, c):
            tacc[v][0] += tn[0] * area; tacc[v][1] += tn[1] * area; tacc[v][2] += tn[2] * area
            bacc[v][0] -= bn[0] * area; bacc[v][1] -= bn[1] * area; bacc[v][2] -= bn[2] * area
    out = []
    for i, n in enumerate(S.nrm):
        t = tuple(tacc[i])
        t = sub(t, mul(n, dot(n, t)))
        if length(t) < 1e-12:
            # fallback: any vector perpendicular to n
            ref = (1.0, 0.0, 0.0) if abs(n[0]) < 0.9 else (0.0, 1.0, 0.0)
            t = sub(ref, mul(n, dot(n, ref)))
        t = norm(t)
        w = 1.0 if dot(cross(n, t), tuple(bacc[i])) >= 0 else -1.0
        out.append((t[0], t[1], t[2], w))
    S.tan = out
