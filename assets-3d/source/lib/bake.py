"""Texture-atlas packing and procedural PBR baking.

Pipeline (per model):
  1. pack()      - every Surface is a chart with local UVs in metres; charts are
                   shelf-packed into a square atlas at one uniform texel density.
  2. Voxel AO    - opaque geometry is voxelised; ambient occlusion is ray-marched
                   (cosine-weighted hemisphere, plus the ground plane) for every
                   texel of a quarter-resolution atlas, then dilated.
  3. Materials   - each covered texel is rasterised (position, normal, tangent
                   frame, convexity, AO) and handed to its material, which returns
                   base colour, roughness, metalness, micro-occlusion and a height;
                   the tangent-space normal is derived from the 3D height gradient
                   along the *same* tangent frame written to the glTF file.
  4. Dilation    - gutters are flood-filled so mip-maps do not bleed.
Work is spread over all CPU cores with fork()ed worker processes.
"""
import math
import os
import random
import multiprocessing as mp
from array import array

from .geo import add, sub, mul, dot, cross, norm, length, linear_to_srgb
from .mesh import compute_tangents, compute_curvature

# ---------------------------------------------------------------- packing

def pack(surfaces, size, pad=8):
    charts = []
    seen = {}
    for S in surfaces:
        if S.share is not None and S.share in seen:
            continue
        if S.share is not None:
            seen[S.share] = S
        u0, v0, u1, v1 = S.bounds_uv()
        charts.append([S, u0, v0, max(u1 - u0, 1e-4), max(v1 - v0, 1e-4)])

    def try_pack(scale):
        placements = []
        items = []
        for c in charts:
            S, u0, v0, w, h = c
            pw, ph = w * scale + 2 * pad, h * scale + 2 * pad
            rot = ph > pw
            if rot:
                pw, ph = ph, pw
            items.append((ph, pw, rot, c))
        items.sort(key=lambda t: -t[0])
        x = y = 0.0
        shelf_h = 0.0
        for ph, pw, rot, c in items:
            if pw > size:
                return None
            if x + pw > size:
                y += shelf_h; x = 0.0; shelf_h = 0.0
            if y + ph > size:
                return None
            placements.append((c, x, y, rot))
            x += math.ceil(pw)
            shelf_h = max(shelf_h, math.ceil(ph))
        return placements

    lo, hi = 1.0, 20000.0
    best = None
    for _ in range(40):
        mid = (lo + hi) / 2
        p = try_pack(mid)
        if p is None:
            hi = mid
        else:
            lo = mid; best = (mid, p)
    scale, placements = best
    place = {}
    for (c, x, y, rot) in placements:
        S, u0, v0, w, h = c
        place[id(S)] = (x, y, rot, u0, v0, w, h)
        if S.share is not None:
            place[S.share] = place[id(S)]
    for S in surfaces:
        key = S.share if S.share is not None else id(S)
        x, y, rot, u0, v0, w, h = place[key]
        uv = []
        for (u, v) in S.luv:
            lu, lv = (u - u0) * scale, (v - v0) * scale
            if rot:
                px, py = x + pad + lv, y + pad + (w * scale - lu)
            else:
                px, py = x + pad + lu, y + pad + lv
            uv.append((px / size, py / size))
        S.uv = uv
    return scale  # pixels per metre


# ---------------------------------------------------------------- voxel AO

class Voxels:
    def __init__(self, surfaces, vox=0.01, margin=0.4):
        xs = [p[0] for S in surfaces for p in S.pos]
        ys = [p[1] for S in surfaces for p in S.pos]
        zs = [p[2] for S in surfaces for p in S.pos]
        self.o = (min(xs) - margin, min(0.0, min(ys)) - 0.02, min(zs) - margin)
        self.v = vox
        self.nx = int((max(xs) + margin - self.o[0]) / vox) + 1
        self.ny = int((max(ys) + margin - self.o[1]) / vox) + 1
        self.nz = int((max(zs) + margin - self.o[2]) / vox) + 1
        self.g = bytearray(self.nx * self.ny * self.nz)
        g, o, nx, ny = self.g, self.o, self.nx, self.ny
        h = vox * 0.5
        for S in surfaces:
            P = S.pos
            for a, b, c in S.tris:
                A, B, C = P[a], P[b], P[c]
                e = max(length(sub(B, A)), length(sub(C, A)), length(sub(C, B)))
                n = max(1, int(math.ceil(e / h)))
                for i in range(n + 1):
                    for j in range(n + 1 - i):
                        u, w = i / n, j / n
                        x = A[0] + (B[0] - A[0]) * u + (C[0] - A[0]) * w
                        y = A[1] + (B[1] - A[1]) * u + (C[1] - A[1]) * w
                        z = A[2] + (B[2] - A[2]) * u + (C[2] - A[2]) * w
                        ix = int((x - o[0]) / vox); iy = int((y - o[1]) / vox); iz = int((z - o[2]) / vox)
                        g[(iz * ny + iy) * nx + ix] = 1


def _ray_dirs(n, seed=7):
    rng = random.Random(seed)
    out = []
    for k in range(n):
        # stratified cosine-weighted hemisphere (z up)
        u1 = (k + rng.random()) / n
        u2 = rng.random()
        r = math.sqrt(u1); phi = 2 * math.pi * ((k * 0.618034) % 1.0 + u2 / n)
        out.append((r * math.cos(phi), r * math.sin(phi), math.sqrt(max(0.0, 1 - u1))))
    return out


def ao_at(VX, P, N, dirs, maxd, ground_w, rot):
    o, v, nx, ny, nz, g = VX.o, VX.v, VX.nx, VX.ny, VX.nz, VX.g
    ref = (0.0, 1.0, 0.0) if abs(N[1]) < 0.9 else (1.0, 0.0, 0.0)
    T = norm(cross(ref, N)); B = cross(N, T)
    c, s = math.cos(rot), math.sin(rot)
    sx = P[0] + N[0] * v * 1.6; sy = P[1] + N[1] * v * 1.6; sz = P[2] + N[2] * v * 1.6
    occ = 0.0
    step = v * 0.9
    for (dx0, dy0, dz0) in dirs:
        dx1 = dx0 * c - dy0 * s; dy1 = dx0 * s + dy0 * c
        dx = T[0] * dx1 + B[0] * dy1 + N[0] * dz0
        dy = T[1] * dx1 + B[1] * dy1 + N[1] * dz0
        dz = T[2] * dx1 + B[2] * dy1 + N[2] * dz0
        tg = maxd * 2
        if dy < -1e-4:
            tg = -(sy) / dy
        t = step * 0.5
        hit = -1.0
        while t < maxd:
            if t > tg:
                break
            ix = int((sx + dx * t - o[0]) / v)
            iy = int((sy + dy * t - o[1]) / v)
            iz = int((sz + dz * t - o[2]) / v)
            if 0 <= ix < nx and 0 <= iy < ny and 0 <= iz < nz:
                if g[(iz * ny + iy) * nx + ix]:
                    hit = t; break
            t += step * (1.0 + t * 6.0)
        if hit >= 0:
            f = hit / maxd
            occ += 1.0 - f * f
        elif tg < maxd:
            f = tg / maxd
            occ += ground_w * (1.0 - f * f)
    return 1.0 - occ / len(dirs)


# ---------------------------------------------------------------- raster

def raster_chart(S, size, fn):
    """Call fn(px, py, tri_index, b0, b1, b2) for each texel centre covered."""
    U = S.uv
    for ti, (a, b, c) in enumerate(S.tris):
        ax, ay = U[a][0] * size, U[a][1] * size
        bx, by = U[b][0] * size, U[b][1] * size
        cx, cy = U[c][0] * size, U[c][1] * size
        den = (by - cy) * (ax - cx) + (cx - bx) * (ay - cy)
        if abs(den) < 1e-12:
            continue
        x0 = max(0, int(math.floor(min(ax, bx, cx) - 0.5)))
        x1 = min(size - 1, int(math.ceil(max(ax, bx, cx) + 0.5)))
        y0 = max(0, int(math.floor(min(ay, by, cy) - 0.5)))
        y1 = min(size - 1, int(math.ceil(max(ay, by, cy) + 0.5)))
        inv = 1.0 / den
        eps = -1e-6
        for py in range(y0, y1 + 1):
            yc = py + 0.5
            for px in range(x0, x1 + 1):
                xc = px + 0.5
                w0 = ((by - cy) * (xc - cx) + (cx - bx) * (yc - cy)) * inv
                if w0 < eps: continue
                w1 = ((cy - ay) * (xc - cx) + (ax - cx) * (yc - cy)) * inv
                if w1 < eps: continue
                w2 = 1.0 - w0 - w1
                if w2 < eps: continue
                fn(px, py, ti, w0, w1, w2)


def _interp(S, ti, w0, w1, w2):
    a, b, c = S.tris[ti]
    Pa, Pb, Pc = S.pos[a], S.pos[b], S.pos[c]
    P = (Pa[0] * w0 + Pb[0] * w1 + Pc[0] * w2, Pa[1] * w0 + Pb[1] * w1 + Pc[1] * w2,
         Pa[2] * w0 + Pb[2] * w1 + Pc[2] * w2)
    Na, Nb, Nc = S.nrm[a], S.nrm[b], S.nrm[c]
    N = norm((Na[0] * w0 + Nb[0] * w1 + Nc[0] * w2, Na[1] * w0 + Nb[1] * w1 + Nc[1] * w2,
              Na[2] * w0 + Nb[2] * w1 + Nc[2] * w2))
    return P, N


# ---------------------------------------------------------------- workers

_G = {}


def _ao_job(ci):
    S = _G['charts'][ci]
    size = _G['lo_size']
    VX = _G['vox']
    dirs = _G['dirs']
    maxd = _G['maxd']; gw = _G['ground_w']
    out = []

    def fn(px, py, ti, w0, w1, w2):
        P, N = _interp(S, ti, w0, w1, w2)
        rot = ((px * 73856093) ^ (py * 19349663)) % 6283 / 1000.0
        out.append((py * size + px, ao_at(VX, P, N, dirs, maxd, gw, rot)))
    raster_chart(S, size, fn)
    return out


def _sample_ao(u, v):
    size = _G['lo_size']; A = _G['ao_lo']
    x = u * size - 0.5; y = v * size - 0.5
    x0 = int(math.floor(x)); y0 = int(math.floor(y))
    fx = x - x0; fy = y - y0
    def at(i, j):
        i = 0 if i < 0 else (size - 1 if i >= size else i)
        j = 0 if j < 0 else (size - 1 if j >= size else j)
        return A[j * size + i]
    return ((at(x0, y0) * (1 - fx) + at(x0 + 1, y0) * fx) * (1 - fy) +
            (at(x0, y0 + 1) * (1 - fx) + at(x0 + 1, y0 + 1) * fx) * fy)


def _mat_job(ci):
    S = _G['charts'][ci]
    size = _G['size']
    mats = _G['mats']
    eps = _G['texel_m']
    M = mats[S.mat]
    info = S.matinfo
    out = []
    seen = set()

    def fn(px, py, ti, w0, w1, w2):
        idx = py * size + px
        if idx in seen:
            return
        seen.add(idx)
        a, b, c = S.tris[ti]
        P, N = _interp(S, ti, w0, w1, w2)
        Ta, Tb, Tc = S.tan[a], S.tan[b], S.tan[c]
        T = (Ta[0] * w0 + Tb[0] * w1 + Tc[0] * w2, Ta[1] * w0 + Tb[1] * w1 + Tc[1] * w2,
             Ta[2] * w0 + Tb[2] * w1 + Tc[2] * w2)
        T = sub(T, mul(N, dot(N, T)))
        T = norm(T)
        if T == (0.0, 0.0, 0.0):
            T = norm(cross((0.0, 1.0, 0.0), N)) or (1.0, 0.0, 0.0)
        B = mul(cross(N, T), Ta[3])
        K = S.curv[a] * w0 + S.curv[b] * w1 + S.curv[c] * w2
        u = (px + 0.5) / size; v = (py + 0.5) / size
        ao = _sample_ao(u, v)
        h0 = M.height(P, N, info)
        ht = M.height(add(P, mul(T, eps)), N, info)
        hb = M.height(add(P, mul(B, eps)), N, info)
        k = M.normal_strength
        nx = -(ht - h0) / eps * k; ny = -(hb - h0) / eps * k
        inv = 1.0 / math.sqrt(nx * nx + ny * ny + 1.0)
        nts = (nx * inv, ny * inv, inv)
        col, rough, metal, occ = M.shade(P, N, K, ao, h0, info)
        out.append((idx,
                    int(linear_to_srgb(col[0]) * 255 + 0.5), int(linear_to_srgb(col[1]) * 255 + 0.5),
                    int(linear_to_srgb(col[2]) * 255 + 0.5),
                    int(max(0.0, min(1.0, occ)) * 255 + 0.5), int(max(0.0, min(1.0, rough)) * 255 + 0.5),
                    int(max(0.0, min(1.0, metal)) * 255 + 0.5),
                    int((nts[0] * 0.5 + 0.5) * 255 + 0.5), int((nts[1] * 0.5 + 0.5) * 255 + 0.5),
                    int((nts[2] * 0.5 + 0.5) * 255 + 0.5)))
    raster_chart(S, size, fn)
    return out


def _dilate(buffers, mask, size, ch, passes):
    """Grow covered texels outward into gutters (buffers: list of bytearrays)."""
    for _ in range(passes):
        new = []
        for y in range(size):
            row = y * size
            for x in range(size):
                i = row + x
                if mask[i]:
                    continue
                for (dx, dy) in ((1, 0), (-1, 0), (0, 1), (0, -1), (1, 1), (-1, -1), (1, -1), (-1, 1)):
                    xx, yy = x + dx, y + dy
                    if 0 <= xx < size and 0 <= yy < size and mask[yy * size + xx]:
                        new.append((i, yy * size + xx)); break
        if not new:
            break
        for i, j in new:
            for buf, c in zip(buffers, ch):
                buf[i * c:(i + 1) * c] = buf[j * c:(j + 1) * c]
            mask[i] = 1


def _dilate_float(A, mask, size, passes):
    for _ in range(passes):
        new = []
        for y in range(size):
            for x in range(size):
                i = y * size + x
                if mask[i]:
                    continue
                s = 0.0; n = 0
                for (dx, dy) in ((1, 0), (-1, 0), (0, 1), (0, -1)):
                    xx, yy = x + dx, y + dy
                    if 0 <= xx < size and 0 <= yy < size and mask[yy * size + xx]:
                        s += A[yy * size + xx]; n += 1
                if n:
                    new.append((i, s / n))
        if not new:
            break
        for i, val in new:
            A[i] = val; mask[i] = 1


def bake(surfaces, mats, size, ao_surfaces=None, vox=0.01, rays=40, maxd=0.35,
         ground_w=0.55, pad=8, workers=None, log=print):
    """Pack, bake and return dict with 'base', 'orm', 'normal' (RGB bytearrays)."""
    import time
    t0 = time.time()
    texel_density = pack(surfaces, size, pad)
    log('  atlas %dpx: %.0f px/m (%.2f mm/texel)' % (size, texel_density, 1000.0 / texel_density))
    for S in surfaces:
        compute_curvature(S)
        compute_tangents(S)
    charts = [S for S in surfaces if S.bake]
    VX = Voxels(ao_surfaces or surfaces, vox)
    log('  voxels %dx%dx%d (%.1fs)' % (VX.nx, VX.ny, VX.nz, time.time() - t0))
    lo = size // 4
    _G.clear()
    _G.update(charts=charts, lo_size=lo, vox=VX, dirs=_ray_dirs(rays), maxd=maxd,
              ground_w=ground_w, size=size, mats=mats, texel_m=1.0 / texel_density)
    order = sorted(range(len(charts)), key=lambda i: -charts[i].area())
    ctx = mp.get_context('fork')
    nw = workers or os.cpu_count() or 4
    ao_lo = array('f', [1.0]) * (lo * lo)
    mask = bytearray(lo * lo)
    with ctx.Pool(nw) as pool:
        for res in pool.imap_unordered(_ao_job, order):
            for idx, val in res:
                ao_lo[idx] = val; mask[idx] = 1
    _dilate_float(ao_lo, mask, lo, 6)
    log('  AO baked (%.1fs)' % (time.time() - t0))
    _G['ao_lo'] = ao_lo
    base = bytearray(size * size * 3)
    orm = bytearray(size * size * 3)
    nrm = bytearray(size * size * 3)
    fmask = bytearray(size * size)
    with ctx.Pool(nw) as pool:
        for res in pool.imap_unordered(_mat_job, order):
            for t in res:
                i = t[0] * 3
                base[i:i + 3] = bytes(t[1:4]); orm[i:i + 3] = bytes(t[4:7]); nrm[i:i + 3] = bytes(t[7:10])
                fmask[t[0]] = 1
    log('  materials baked (%.1fs)' % (time.time() - t0))
    cover = sum(fmask) / float(size * size)
    _dilate([base, orm, nrm], fmask, size, (3, 3, 3), pad + 2)
    # fill the rest with neutral values (keeps PNGs small and mips sane)
    nb = bytes((90, 92, 96)); no = bytes((255, 180, 0)); nn = bytes((128, 128, 255))
    for i in range(size * size):
        if not fmask[i]:
            base[i * 3:i * 3 + 3] = nb; orm[i * 3:i * 3 + 3] = no; nrm[i * 3:i * 3 + 3] = nn
    log('  dilated (%.1fs), coverage %.0f%%' % (time.time() - t0, cover * 100))
    return dict(base=base, orm=orm, normal=nrm, size=size, texel_density=texel_density,
                coverage=cover)
