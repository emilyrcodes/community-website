"""Ground: dune terrain + details -> tiling sand textures -> ground/ground.glb

Textures (tile = ground.TILE metres, sampler REPEAT, seamless):
  ground_sand_normal_1024.png     wind ripples (~11 cm wavelength, asymmetric
                                  stoss/lee profile, meandering crests) + faint grain
  ground_sand_baseColor_512.png   near-white detail: heavy minerals in ripple
                                  troughs + speckle; multiplies the COLOR_0 sand tint
"""
import math
import multiprocessing as mp
import os
import time

import ground as G
from lib.geo import smoothstep, linear_to_srgb, clamp
from lib.gltf import GLB
from lib.noise import hash01
from lib.png import encode_png

REPEAT = 10497

# ------------------------------------------------------------------ periodic noise tables
_TABLES = {}


def _table(P, seed):
    k = (P, seed)
    if k not in _TABLES:
        _TABLES[k] = [[hash01(i, j, seed * 131 + P) * 2.0 - 1.0 for i in range(P)] for j in range(P)]
    return _TABLES[k]


def pnoise(u, v, P, seed):
    """Seamless value noise on the unit tile with P lattice cells (quintic fade)."""
    T = _table(P, seed)
    x, y = u * P, v * P
    ix, iy = int(math.floor(x)), int(math.floor(y))
    fx, fy = x - ix, y - iy
    ix %= P; iy %= P
    jx, jy = (ix + 1) % P, (iy + 1) % P
    ux = fx * fx * fx * (fx * (fx * 6 - 15) + 10)
    uy = fy * fy * fy * (fy * (fy * 6 - 15) + 10)
    a = T[iy][ix] + (T[iy][jx] - T[iy][ix]) * ux
    b = T[jy][ix] + (T[jy][jx] - T[jy][ix]) * ux
    return a + (b - a) * uy


K1, K2 = 21, 18            # ripple cycles per tile along u, v -> ~10.8 cm wavelength at 3 m
STOSS = 0.70               # fraction of the wavelength on the gentle (windward) side
RIPPLE_MM = 4.6            # crest-to-trough height
GRAIN_MM = 0.035           # per-texel grain (kept faint: it costs PNG size, and reads only up close)


def _profile(s):
    if s < STOSS:
        return 0.5 - 0.5 * math.cos(math.pi * s / STOSS)
    return 0.5 + 0.5 * math.cos(math.pi * (s - STOSS) / (1.0 - STOSS))


def ripple(u, v):
    """Returns (height in mm, trough weight 0..1) at tile coords u, v."""
    ph = K1 * u + K2 * v + 1.10 * pnoise(u, v, 4, 1) + 0.45 * pnoise(u, v, 9, 2) + 0.12 * pnoise(u, v, 23, 5)
    s = ph - math.floor(ph)
    p = _profile(s)
    amp = 0.62 + 0.38 * pnoise(u, v, 5, 3)
    amp *= 0.62 + 0.38 * smoothstep(-0.55, 0.25, pnoise(u, v, 13, 4))
    # a weak cross set (older ripples) breaks up the regularity
    ph2 = -7 * u + 31 * v + 0.6 * pnoise(u, v, 6, 6)
    p2 = 0.5 - 0.5 * math.cos(2 * math.pi * ph2)
    h = RIPPLE_MM * (amp * p + 0.10 * p2 * (1.0 - amp))
    return h, amp * (1.0 - p) ** 2


def _height_rows(args):
    size, y0, y1 = args
    out = []
    for py in range(y0, y1):
        v = (py + 0.5) / size
        row = []
        for px in range(size):
            u = (px + 0.5) / size
            h, tr = ripple(u, v)
            g = hash01(px, py, 77) - 0.5                     # grain
            row.append((h + GRAIN_MM * g, tr, g))
        out.append(row)
    return y0, out


def _grid(size, procs):
    step = max(1, size // (procs * 4))
    jobs = [(size, y, min(size, y + step)) for y in range(0, size, step)]
    rows = [None] * size
    with mp.get_context('fork').Pool(procs) as pool:
        for y0, block in pool.imap_unordered(_height_rows, jobs):
            for k, r in enumerate(block):
                rows[y0 + k] = r
    return rows


def sand_textures(tex_dir, nsize=1024, bsize=512):
    procs = max(1, (os.cpu_count() or 2))
    t0 = time.time()
    rows = _grid(nsize, procs)
    texel = G.TILE * 1000.0 / nsize                         # mm per texel
    nbytes = bytearray(nsize * nsize * 3)
    for y in range(nsize):
        r0, r1, r2 = rows[(y - 1) % nsize], rows[y], rows[(y + 1) % nsize]
        for x in range(nsize):
            dhdx = (r1[(x + 1) % nsize][0] - r1[(x - 1) % nsize][0]) / (2 * texel)
            dhdy = (r2[x][0] - r0[x][0]) / (2 * texel)          # +y = image down = +v
            # tangent space: x along +u, y along image-up (-v)  ->  n = (-dh/du, +dh/dv, 1)
            nx, ny, nz = -dhdx, dhdy, 1.0
            l = math.sqrt(nx * nx + ny * ny + 1.0)
            o = (y * nsize + x) * 3
            nbytes[o] = int(round((nx / l * 0.5 + 0.5) * 255))
            nbytes[o + 1] = int(round((ny / l * 0.5 + 0.5) * 255))
            nbytes[o + 2] = int(round((nz / l * 0.5 + 0.5) * 255))
    npng = encode_png(nsize, nsize, 3, nbytes)
    # base colour detail at bsize: average the matching normal-res texels
    f = nsize // bsize
    bbytes = bytearray(bsize * bsize * 3)
    for y in range(bsize):
        for x in range(bsize):
            tr = 0.0; g = 0.0
            for dy in range(f):
                for dx in range(f):
                    c = rows[y * f + dy][x * f + dx]
                    tr += c[1]; g += c[2]
            tr /= f * f; g /= f * f
            sp = hash01(x, y, 991)
            val = 0.975 - 0.11 * tr + 0.05 * g - (0.05 if sp > 0.985 else 0.0)
            s = linear_to_srgb(clamp(val, 0.0, 1.0))
            o = (y * bsize + x) * 3
            q = int(round(s * 255))
            bbytes[o] = q; bbytes[o + 1] = q; bbytes[o + 2] = int(round(linear_to_srgb(clamp(val * 0.995)) * 255))
    bpng = encode_png(bsize, bsize, 3, bbytes)
    paths = {}
    for name, png, sz in (('normal', npng, nsize), ('baseColor', bpng, bsize)):
        path = os.path.join(tex_dir, 'ground_sand_%s_%d.png' % (name, sz))
        with open(path, 'wb') as fh:
            fh.write(png)
        paths[name] = path
        print('  wrote textures/%s (%.0f KB)' % (os.path.basename(path), len(png) / 1024))
    print('  sand textures in %.1fs (%.2f mm/texel normal, tile %.1f m)' % (time.time() - t0, texel, G.TILE))
    return npng, bpng


# ------------------------------------------------------------------ QC helpers
def layer_report(T):
    """Screen heights of the silhouettes along the frame at the rest camera."""
    lines = []
    for f_x in (-0.9, -0.5, 0.0, 0.5, 0.9):
        # ray through screen column f_x (ndc, aspect 2.8) at increasing heights; record terrain silhouettes
        asp = 2.8
        prev_hit, edges = True, []
        for k in range(0, 600):
            fy = 0.25 + k * 0.0005
            hit = _ray_hits(f_x * asp, 2 * fy - 1, G.EYE)
            if prev_hit and not hit:
                edges.append(fy)
            prev_hit = hit
        lines.append('    x_ndc %+.1f: ground silhouette top at %.3f of canvas height' % (f_x, edges[-1] if edges else -1))
    return lines


def _ray(ndc_x, ndc_y, eye, target=G.TARGET):
    f = G.norm(G.sub(target, eye))
    r = G.norm(G.cross(f, (0.0, 1.0, 0.0)))
    u = G.cross(r, f)
    d = tuple(f[k] + r[k] * ndc_x * G.TAN_H + u[k] * ndc_y * G.TAN_H for k in range(3))
    return G.norm(d)


def _inside(x, z):
    return -75.0 <= z <= 22.0 and abs(x) <= G.COLS[-1] * G.W(z)


def _ray_hits(ndc_x, ndc_y, eye, target=G.TARGET, want_point=False):
    d = _ray(ndc_x, ndc_y, eye, target)
    t = 0.3
    while t < 160.0:
        p = (eye[0] + d[0] * t, eye[1] + d[1] * t, eye[2] + d[2] * t)
        if not _inside(p[0], p[2]):
            if p[2] < -75.0 or p[1] > 4.0:
                return (None if want_point else False)
            return ('GAP', p) if want_point else 'GAP'
        if p[1] <= G.H(p[0], p[2]):
            return p if want_point else True
        t += max(0.02, t * 0.004)
    return None if want_point else False


def coverage_report():
    """Every frame edge below the skyline must hit terrain inside the mesh extent."""
    bad = []
    for asp in (2.4, 2.8, 3.2):
        for ex in (-1.4, 0.0, 1.4):
            for ey in (-0.35, 0.0, 0.35):
                eye = (ex, G.EYE[1] + ey, G.EYE[2])
                for k in range(41):  # bottom edge
                    r = _ray_hits(-asp + 2 * asp * k / 40, -1.0, eye)
                    if r is not True:
                        bad.append(('bottom', asp, ex, ey, k, r))
                for side in (-asp, asp):  # side edges, bottom 30 %
                    for k in range(13):
                        r = _ray_hits(side, -1.0 + 0.6 * k / 12, eye)
                        if r is not True:
                            bad.append(('side', asp, ex, ey, k, r))
    return bad


def slope_report(T):
    worst, worst_at = 0.0, None
    for j in range(T.nr - 1):
        for i in range(T.nc - 1):
            for tri in T.tris(j, i):
                A, B, C = (T.P[r][c] for r, c in tri)
                cx, cz = (A[0] + B[0] + C[0]) / 3, (A[2] + B[2] + C[2]) / 3
                if -7.0 <= cx <= 7.0 and -1.5 <= cz <= 3.5:
                    n = G.norm(G.cross(G.sub(B, A), G.sub(C, A)))
                    ang = math.degrees(math.acos(max(-1.0, min(1.0, n[1]))))
                    if ang > worst:
                        worst, worst_at = ang, (round(cx, 2), round(cz, 2))
    return worst, worst_at


# ------------------------------------------------------------------ build
def build(root, atlas=None):
    t0 = time.time()
    T = G.Terrain()
    print('  terrain grid %d rows x %d cols (%.1fs)' % (T.nr, T.nc, time.time() - t0))
    terr = T.build_surfaces()
    st = G.stones(T)
    gr = G.grass(T)
    fp = G.footprints(T)
    npng, bpng = sand_textures(os.path.join(root, 'textures'))

    g = GLB()
    samp = g.sampler(REPEAT)
    ib = g.image(bpng, 'ground_sand_baseColor'); inn = g.image(npng, 'ground_sand_normal')
    tb = g.texture(ib, samp, 'ground_sand_baseColor'); tn = g.texture(inn, samp, 'ground_sand_normal')
    m_sand = g.material({'name': 'Ground_Sand',
                         'pbrMetallicRoughness': {'baseColorTexture': {'index': tb}, 'baseColorFactor': [1, 1, 1, 1],
                                                  'metallicFactor': 0.0, 'roughnessFactor': 0.93},
                         'normalTexture': {'index': tn, 'scale': 1.0}})
    m_stone = g.material({'name': 'Ground_Stone',
                          'pbrMetallicRoughness': {'baseColorFactor': [1, 1, 1, 1], 'metallicFactor': 0.0,
                                                   'roughnessFactor': 0.74}})
    m_grass = g.material({'name': 'Ground_Grass', 'doubleSided': True,
                          'pbrMetallicRoughness': {'baseColorFactor': [1, 1, 1, 1], 'metallicFactor': 0.0,
                                                   'roughnessFactor': 0.68}})
    children, counts = [], {}

    def add(name, prim, extras=None):
        mi = g.mesh(name, [prim])
        nd = {'name': name, 'mesh': mi}
        if extras:
            nd['extras'] = extras
        children.append(g.node(nd))
        counts[name] = (len(prim['idx']) // 3, len(prim['pos']))

    for name in ('Ground_Near', 'Ground_Mid', 'Ground_Far'):
        pos, nrm, tan, uv, col, idx = terr[name]
        add(name, dict(pos=pos, nrm=nrm, tan=tan, uv=uv, col=col, idx=idx, material=m_sand))
    pos, nrm, tan, col, idx = st
    add('Ground_Stones', dict(pos=pos, nrm=nrm, col=col, idx=idx, material=m_stone))
    pos, nrm, tan, col, idx = gr
    add('Ground_Grass', dict(pos=pos, nrm=nrm, col=col, idx=idx, material=m_grass))
    pos, nrm, tan, uv, col, idx, nprints = fp
    add('Ground_Footprints', dict(pos=pos, nrm=nrm, tan=tan, uv=uv, col=col, idx=idx, material=m_sand),
        extras={'note': 'overlay 4 mm above the sand; trail to the desktop bench spot - hide on mobile',
                'prints': nprints})
    spots = {}
    for name, (sx, sz) in G.SPOTS.items():
        y = T.mesh_height(sx, sz)
        spots[name] = [sx, round(y, 4), sz]
        children.append(g.node({'name': name, 'translation': [sx, round(y, 4), sz],
                                'extras': {'role': 'prop placement (ground height of the GLB mesh at x, z)'}}))
    tris = sum(c[0] for c in counts.values()); verts = sum(c[1] for c in counts.values())
    ri = g.node({'name': 'Ground', 'children': children, 'extras': {
        'units': 'metres', 'up': '+Y', 'camera_looks': '-Z',
        'designed_for_camera': {'eye': list(G.EYE), 'target': list(G.TARGET), 'fov_y_deg': G.FOV_Y,
                                'parallax': {'eye_x': 1.4, 'eye_y': 0.35}},
        'props_band': {'x': [-7, 7], 'z': [-1.5, 3.5]}, 'spots': spots,
        'ripple_tile_m': G.TILE, 'recommended_clip': [0.1, 200.0],
        'triangles': tris, 'vertices': verts}})
    g.j['scenes'][0]['nodes'] = [ri]
    g.j['scenes'][0]['name'] = 'Ground'
    data = g.to_bytes()
    os.makedirs(os.path.join(root, 'ground'), exist_ok=True)
    path = os.path.join(root, 'ground', 'ground.glb')
    with open(path, 'wb') as f:
        f.write(data)
    print('  wrote ground/ground.glb (%.2f MB), %d triangles, %d vertices' % (len(data) / 1048576.0, tris, verts))
    for k, (t, v) in counts.items():
        print('    %-18s %6d tris %6d verts' % (k, t, v))
    for k, v in spots.items():
        print('    %-18s %s' % (k, v))
    w, at = slope_report(T)
    print('  props band max slope %.2f deg at %s' % (w, at))
    lip_c = [G.lip(x, 6.3) for x in (-6, -3, 0, 3, 6)]
    print('  lip crest heights at x=-6,-3,0,3,6: %s' % ', '.join('%.2f' % v for v in lip_c))
    for line in layer_report(T):
        print(line)
    bad = coverage_report()
    print('  coverage: %s' % ('OK (no gaps for aspect 2.4-3.2, eye +-1.4 / +-0.35)' if not bad else '%d FAILURES e.g. %s' % (len(bad), bad[:3])))
    return dict(triangles=tris, vertices=verts, bytes=len(data), spots=spots)
