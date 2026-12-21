"""Ground: lunar surface -> one unique texture set + mesh -> ground/ground.glb

Textures (not tiling; laid out on the fan grid of ground.py, so texels follow the hero view):
  ground_moon_baseColor_2048x1536.jpg   regolith albedo x baked moon shadow x sky occlusion
  ground_moon_normal_2048x1536.jpg      everything finer than the mesh: craters down to ~3 cm, clods, grain

    python3 build.py ground               full quality (about a minute)
    python3 build.py ground --atlas 1024  half-size textures, for quick looks
"""
import bisect
import math
import multiprocessing as mp
import os
import time
from array import array

import ground as G
from lib.geo import smoothstep, linear_to_srgb, clamp
from lib.gltf import GLB
from lib.jpeg import encode_jpeg
from lib.noise import hash01, perlin

CLAMP = 33071
PROCS = max(1, min(6, os.cpu_count() or 2))

# ------------------------------------------------------------------ look
ALBEDO = (0.092, 0.092, 0.0905)      # linear albedo of flat mature regolith
FRESH_TINT = (1.0, 1.01, 1.035)     # fresh ejecta: brighter and a touch cooler
SHADOW_FLOOR = 0.17                 # what is left of the colour in full baked shadow
SUN_ELEV = 0.54                     # tangent of the shadow-casting elevation (true value 0.79)
PENUMBRA = 0.11
SMALL_CUT = 0.20
CAVITY = 0.30                       # crevices darker, grain tops lighter
AO_POW = 1.5
QUALITY = {'baseColor': 78, 'normal': 80}

_S = {}         # arrays shared with forked workers


# ------------------------------------------------------------------ pass 1: relief at texel resolution
def _relief_job(rows):
    tw, zs, dens, cr = _S['tw'], _S['zs'], _S['dens'], _S['craters']
    z0, z1 = zs[rows[0]], zs[rows[-1]]
    near = [c for c in cr if c.z + c.aext * c.R > z0 and c.z - c.aext * c.R < z1]
    out = []
    for j in rows:
        z = zs[j]
        w = G.W(z)
        xs = [s * w for s in _S['ss']]
        pitch = max(1.0 / dens[j], 2 * G.S_LIN / tw * w) * 0.8
        h, alb, dr, sm = G.relief_row(z, xs, [c for c in near if abs(c.z - z) < c.aext * c.R], pitch)
        out.append((j, array('d', h).tobytes(), array('f', alb).tobytes(), array('f', dr).tobytes(),
                    array('f', sm).tobytes()))
    return out


# ------------------------------------------------------------------ pass 2: moon shadow and sky occlusion (half size)
def _sampler():
    """height(x, z) on the shadow height field; tables make the fan mapping cheap."""
    H, hw, hh = _S['HS'], _S['hw'], _S['hh']
    vt, st, sn = _S['vtab'], _S['stab'], _S['sn']
    sqrt = math.sqrt
    zf, smax = G.Z_FAR, G.S_MAX

    def f(x, z):
        a = (z - zf) * 50.0
        if a < 0 or a >= 4849:
            return -99.0
        i = int(a)
        v = vt[i] + (vt[i + 1] - vt[i]) * (a - i)
        s = (x / sqrt((11.0 - z) * (11.0 - z) + 16.0) + smax) * sn
        if s < 0 or s >= 8191:
            return -99.0
        i = int(s)
        u = st[i] + (st[i + 1] - st[i]) * (s - i)
        iu, iv = int(u), int(v)
        if iu < 0 or iv < 0 or iu >= hw - 1 or iv >= hh - 1:
            return -99.0
        fu, fv = u - iu, v - iv
        r0, r1 = H[iv], H[iv + 1]
        p, q = r0[iu], r1[iu]
        p += (r0[iu + 1] - p) * fu
        q += (r1[iu + 1] - q) * fu
        return p + (q - p) * fv
    return f


def _shade_job(rows):
    f = _sampler()
    HS, H0, zs, ss, hw = _S['HS'], _S['H0'], _S['hzs'], _S['hss'], _S['hw']
    dens = _S['hdens']
    lx, lz = G.MOON[0], G.MOON[2]
    l = math.hypot(lx, lz); lx /= l; lz /= l
    dirs = [(math.cos(a), math.sin(a)) for a in ((k + 0.5) * math.pi / 5 for k in range(10))]
    lo, hi = SUN_ELEV - PENUMBRA, SUN_ELEV + PENUMBRA
    out = []
    for j in rows:
        z = zs[j]
        w = G.W(z)
        t0 = max(1.2 / dens[j], 2.5 * G.S_LIN / hw * w, 0.012)
        ts, t = [], t0
        tmax = 1.6 if z > -5 else 14.0
        while t < tmax:
            ts.append(t); t *= 1.24
        ats, t = [], t0 * 1.1
        while t < tmax * 1.6:
            ats.append(t); t *= 1.62
        sh, ao = array('f'), array('f')
        row = H0[j]
        for i in range(hw):
            x, y = ss[i] * w, row[i]
            if abs(ss[i]) > 1.15:                      # coarse skirts are never on screen
                sh.append(1.0); ao.append(1.0); continue
            y0 = y + 0.0015
            best = 0.0
            for t in ts:
                e = (f(x + lx * t, z + lz * t) - y0) / t
                if e > best:
                    best = e
                    if best > hi:
                        break
            sh.append(1.0 if best <= lo else 0.0 if best >= hi else 1.0 - smoothstep(lo, hi, best))
            acc = 0.0
            for dx, dz in dirs:
                b = 0.0
                for t in ats:
                    e = (f(x + dx * t, z + dz * t) - y0) / t
                    if e > b:
                        b = e
                acc += 1.0 / (1.0 + b * b)
            ao.append(acc / len(dirs))
        out.append((j, sh.tobytes(), ao.tobytes()))
    return out


# ------------------------------------------------------------------ pass 3: texels
def _texel_job(rows):
    tw, th, zs, ss, H, A, D = (_S[k] for k in ('tw', 'th', 'zs', 'ss', 'H', 'A', 'D'))
    SH, AO, hw, hh, T = _S['SH'], _S['AO'], _S['hw'], _S['hh'], _S['T']
    ci, cf = _S['ci'], _S['cf']
    rows_neg = [-r for r in T.rows]
    lut = _S['srgb']
    sqrt = math.sqrt
    out = []
    for j in rows:
        z = zs[j]
        w = G.W(z)
        dw = -(G.EYE[2] - z) / w                       # dW/dz
        j0, j1 = max(0, j - 1), min(th - 1, j + 1)
        r0, r, r1 = H[j0], H[j], H[j1]
        idz = 1.0 / (zs[j1] - zs[j0])
        J = max(0, min(G.NROW - 1, bisect.bisect_right(rows_neg, -z) - 1))
        ft = (z - T.rows[J]) / (T.rows[J + 1] - T.rows[J])
        Na, Nb, dg = T.N[J], T.N[J + 1], T.diag[J]
        # half-size shading, bilinear
        y = min(max(j * 0.5 - 0.25, 0.0), hh - 1.001)
        y0 = int(y); fy = y - y0
        s0, s1, a0, a1 = SH[y0], SH[y0 + 1], AO[y0], AO[y0 + 1]
        dist = max(4.0, G.EYE[2] - z)
        band = 0.022 * dist
        cvk = 2.2 * (0.25 + 0.75 * smoothstep(-5.0, 1.0, z)) / (G.S_LIN * 2 / tw * w + (zs[j1] - zs[j0]) * 0.5)
        xs = [s * w for s in ss]
        patch = G.noise_row(xs, z, 3.7, 51) if z > -7 else G.noise_row(xs, z, 0.38 * dist, 51)
        fine = G.noise_row(xs, z, 0.55 if z > -7 else 0.055 * dist, 52)
        nb, bb = bytearray(tw * 3), bytearray(tw * 3)
        drop, alb = D[j], A[j]
        for i in range(tw):
            # true normal of the full relief
            ia, ib = i - 1 if i else 0, i + 1 if i < tw - 1 else i
            hs = (r[ib] - r[ia]) / (ss[ib] - ss[ia])
            hx = hs / w
            hz = (r1[i] - r0[i]) * idz - hs * ss[i] * dw / w
            l = 1.0 / sqrt(hx * hx + hz * hz + 1.0)
            fx, fyy, fz = -hx * l, l, -hz * l
            # the normal the rasteriser will interpolate across the mesh triangle here
            I, fs = ci[i], cf[i]
            a, b, c, d = Na[I], Na[I + 1], Nb[I], Nb[I + 1]
            if dg[I] == 0:
                if fs >= ft: wa, wb, wc, wd = 1 - fs, fs - ft, 0.0, ft
                else: wa, wb, wc, wd = 1 - ft, 0.0, ft - fs, fs
            elif fs + ft <= 1: wa, wb, wc, wd = 1 - fs - ft, fs, ft, 0.0
            else: wa, wb, wc, wd = 0.0, 1 - ft, 1 - fs, fs + ft - 1
            nx = a[0] * wa + b[0] * wb + c[0] * wc + d[0] * wd
            ny = a[1] * wa + b[1] * wb + c[1] * wc + d[1] * wd
            nz = a[2] * wa + b[2] * wb + c[2] * wc + d[2] * wd
            l = 1.0 / sqrt(nx * nx + ny * ny + nz * nz)
            nx *= l; ny *= l; nz *= l
            l = 1.0 / sqrt(nx * nx + ny * ny)
            tx, ty = ny * l, -nx * l                    # T = (tx, ty, 0), B = N x T
            tnx = fx * tx + fyy * ty
            tny = fx * (-nz * ty) + fyy * (nz * tx) + fz * (nx * ty - ny * tx)
            tnz = fx * nx + fyy * ny + fz * nz
            o = i * 3
            nb[o] = int(tnx * 127.5 + 128.0); nb[o + 1] = int(tny * 127.5 + 128.0)
            nb[o + 2] = int((tnz if tnz > 0 else 0.0) * 127.5 + 128.0) if tnz < 0.999 else 255
            # colour
            x = i * 0.5 - 0.25
            x = 0.0 if x < 0 else (hw - 1.001 if x > hw - 1.001 else x)
            x0 = int(x); f = x - x0
            p = s0[x0] + (s0[x0 + 1] - s0[x0]) * f; q = s1[x0] + (s1[x0 + 1] - s1[x0]) * f
            sh = p + (q - p) * fy
            p = a0[x0] + (a0[x0 + 1] - a0[x0]) * f; q = a1[x0] + (a1[x0 + 1] - a1[x0]) * f
            ao = p + (q - p) * fy
            al = alb[i]
            cv = (4 * r[i] - r[ia] - r[ib] - r0[i] - r1[i]) * cvk * CAVITY
            cv = -0.40 if cv < -0.40 else 0.30 if cv > 0.30 else cv
            v = 1.0 + cv + 0.13 * patch[i] + 0.07 * fine[i] + 0.20 * (hash01(i, j, 5) - 0.5)
            sp = hash01(i, j, 9)
            if sp > 0.992: v *= 1.28
            elif sp < 0.012: v *= 0.78
            v *= 1.0 + (al if al > -0.3 else -0.3)
            dr = drop[i]
            if dr > 0.0:                               # hills: crests catch the light, feet sink away
                v *= 1.0 - 0.34 * smoothstep(0.0, 3.0 * band, dr)
            v *= (SHADOW_FLOOR + (1 - SHADOW_FLOOR) * sh) * ao ** AO_POW
            fr = al if al < 1 else 1.0
            fr = fr if fr > 0 else 0.0
            for k in range(3):
                c_ = v * ALBEDO[k] * (1 + (FRESH_TINT[k] - 1) * fr)
                q = int(c_ * 4095)
                bb[o + k] = lut[q if q < 4095 else 4095]
        out.append((j, bytes(nb), bytes(bb)))
    return out


def _run(pool_fn, n, step):
    jobs = [list(range(a, min(n, a + step))) for a in range(0, n, step)]
    with mp.get_context('fork').Pool(PROCS) as pool:
        for block in pool.imap_unordered(pool_fn, jobs):
            for r in block:
                yield r


def _arr(t, b):
    a = array(t); a.frombytes(b); return a


# ------------------------------------------------------------------ QC
def slope_report(T):
    """Steepest mesh triangle and height range inside each level zone."""
    out = []
    for x0, x1, z0, z1 in G.ZONES:
        worst, ys = 0.0, []
        for j in range(G.NROW):
            if T.rows[j + 1] > z1 or T.rows[j] < z0:
                continue
            for i in range(G.NCOL):
                for tri in T.tris(j, i):
                    A, B, C = (T.P[r][c] for r, c in tri)
                    cx, cz = (A[0] + B[0] + C[0]) / 3, (A[2] + B[2] + C[2]) / 3
                    if x0 <= cx <= x1 and z0 <= cz <= z1:
                        n = G.norm(G.cross(G.sub(B, A), G.sub(C, A)))
                        worst = max(worst, math.degrees(math.acos(min(1.0, n[1]))))
                        ys += [A[1], B[1], C[1]]
        out.append((worst, min(ys), max(ys)))
    return out


def _ray(nx, ny, eye):
    f = G.norm(G.sub(G.TARGET, eye))
    r = G.norm(G.cross(f, (0.0, 1.0, 0.0)))
    u = G.cross(r, f)
    return G.norm(tuple(f[k] + r[k] * nx * G.TAN_H + u[k] * ny * G.TAN_H for k in range(3)))


def _hit(T, nx, ny, eye):
    """True (terrain), False (sky) or 'GAP' (leaves the mesh footprint while still low)."""
    d = _ray(nx, ny, eye)
    t = 0.5
    while t < 170.0:
        x, y, z = eye[0] + d[0] * t, eye[1] + d[1] * t, eye[2] + d[2] * t
        if z < G.Z_FAR or y > 5.0:
            return False
        if z > G.Z_NEAR or abs(x) > G.S_MAX * G.W(z):
            return 'GAP'
        if y < 1.0 and y <= T.mesh_height(x, z):
            return True
        t += max(0.03, t * 0.006)
    return False


def rest_eye(aspect):
    """The site's rest eye for a canvas shape (js/props3d.js layout())."""
    d = G.norm(G.sub(G.EYE, G.TARGET))
    need = 2.9 / (G.TAN_H * aspect)
    back = min(G.MAX_BACK, max(0.0, need - (G.EYE[2] - 1.4)) / max(0.2, d[2]))
    return tuple(G.EYE[k] + d[k] * back for k in range(3))


def _cov_job(a):
    asp, ex, ey = a
    T = _S['T']
    e = rest_eye(asp)
    eye = (e[0] + ex, e[1] + ey, e[2])
    bad = []
    for k in range(25):
        if _hit(T, -asp + 2 * asp * k / 24, -1.0, eye) is not True:
            bad.append(('bottom', asp, ex, ey, k))
    for side in (-asp, asp):
        for k in range(13):                            # from the bottom corner up to just under the skyline
            if _hit(T, side, -1.0 + 0.62 * k / 12, eye) is not True:
                bad.append(('side', asp, ex, ey, side, k))
    return bad


def _sky_job(fx):
    T = _S['T']
    fy, top = 0.34, 0.0
    while fy < 0.50:
        if _hit(T, fx * 2.42, 2 * fy - 1, G.EYE) is True:
            top = fy
        fy += 0.002
    return fx, top


# ------------------------------------------------------------------ build
def build(root, atlas=None):
    t0 = time.time()
    tw = atlas or 2048
    th = tw * 3 // 4
    log = lambda s: print('  [%5.1fs] %s' % (time.time() - t0, s), flush=True)
    zs = [G.TEX_V.z((j + 0.5) / th) for j in range(th)]
    ss = [G.s_of_q(-1 + 2 * (i + 0.5) / tw) for i in range(tw)]
    dens = [2.0 / (zs[min(th - 1, j + 1)] - zs[max(0, j - 1)]) for j in range(th)]

    def rmin_of(z):
        j = int(clamp(G.TEX_V.v(z), 0, 0.999) * th)
        return max(0.013, 1.45 / dens[j], 2.0 * 2 * G.S_LIN / tw * G.W(z))
    craters = G.make_craters(rmin_of)
    log('%d craters (%d with R > 0.3 m)' % (len(craters), sum(c.R > 0.3 for c in craters)))

    G._MC = craters
    with mp.get_context('fork').Pool(PROCS) as pool:
        T = G.Terrain(craters, pool)
    log('mesh %d x %d' % (T.nr, T.nc))

    _S.update(tw=tw, th=th, zs=zs, ss=ss, dens=dens, craters=craters, T=T)
    H, A, D, M = ([None] * th for _ in range(4))
    for j, h, a, d, m in _run(_relief_job, th, 24):
        H[j], A[j], D[j], M[j] = _arr('d', h), _arr('f', a), _arr('f', d), _arr('f', m)
    log('relief %d x %d' % (tw, th))

    # rocks sit on the mesh and cast into the baked shading
    rocks = [G.Rock(x, z, s, sd, T.mesh_height(x, z)) for x, z, s, sd in G.place_rocks(craters)]
    hw, hh = tw // 2, th // 2
    # small pits cast with part of their depth, or they would fill with black at this resolution
    half = lambda F, j, i: (F[2 * j][2 * i] + F[2 * j][2 * i + 1] + F[2 * j + 1][2 * i] + F[2 * j + 1][2 * i + 1]) * 0.25
    H0 = [array('d', [half(H, j, i) - cut * half(M, j, i) for i in range(hw)])
          for j in range(hh) for cut in (0.50 + (SMALL_CUT - 0.50) * smoothstep(-6.0, 0.5, zs[2 * j]),)]
    HS = [array('d', r) for r in H0]
    hzs = [(zs[2 * j] + zs[2 * j + 1]) / 2 for j in range(hh)]
    hss = [(ss[2 * i] + ss[2 * i + 1]) / 2 for i in range(hw)]
    for rk in rocks:
        for j in range(bisect.bisect_left(hzs, rk.z - rk.rad), bisect.bisect_right(hzs, rk.z + rk.rad)):
            w = G.W(hzs[j])
            for i in range(bisect.bisect_left(hss, (rk.x - rk.rad) / w), bisect.bisect_right(hss, (rk.x + rk.rad) / w)):
                q = ((hss[i] * w - rk.x) ** 2 + (hzs[j] - rk.z) ** 2) / (rk.rad * 0.92) ** 2
                if q < 1:
                    HS[j][i] = max(HS[j][i], rk.ground + (rk.top - rk.ground) * (1 - q) ** 0.35)
    _S.update(H=H, A=A, D=D, H0=H0, HS=HS, hw=hw, hh=hh, hzs=hzs, hss=hss, hdens=[d / 2 for d in dens],
              vtab=[G.TEX_V.v(G.Z_FAR + k * 0.02) * hh - 0.5 for k in range(4852)],
              stab=[(0.5 + 0.5 * G.q_of_s(-G.S_MAX + 2 * G.S_MAX * k / 8191)) * hw - 0.5 for k in range(8193)],
              sn=8191 / (2 * G.S_MAX))
    SH, AO = [None] * hh, [None] * hh
    for j, s, a in _run(_shade_job, hh, 8):
        SH[j], AO[j] = _arr('f', s), _arr('f', a)
    log('moon shadow + sky occlusion %d x %d' % (hw, hh))

    ci, cf = [], []
    for i in range(tw):
        q = (i + 0.5) / tw * G.NCOL
        I = min(G.NCOL - 1, int(q))
        ci.append(I); cf.append((ss[i] - T.cols[I]) / (T.cols[I + 1] - T.cols[I]))
    _S.update(SH=SH, AO=AO, ci=ci, cf=cf,
              srgb=[int(round(linear_to_srgb(k / 4095) * 255)) for k in range(4096)])
    nrm, base = [None] * th, [None] * th
    for j, n, b in _run(_texel_job, th, 16):
        nrm[j], base[j] = n, b
    log('texels')
    jb = encode_jpeg(tw, th, 3, b''.join(base), QUALITY['baseColor'], subsample=True, procs=PROCS)
    jn = encode_jpeg(tw, th, 3, b''.join(nrm), QUALITY['normal'], subsample=False, flat_chroma_q=True, procs=PROCS)
    for nm, dat in (('baseColor', jb), ('normal', jn)):
        fn = 'ground_moon_%s_%dx%d.jpg' % (nm, tw, th)
        with open(os.path.join(root, 'textures', fn), 'wb') as fh:
            fh.write(dat)
        log('wrote textures/%s (%.0f KB)' % (fn, len(dat) / 1024))

    # rock colours: brighter than the soil, dusted on top, dark where they meet the ground, in the terrain's shadow
    f = _sampler()
    pos, rn, col, idx = [], [], [], []
    for rk in rocks:
        u, v = G.uv_of(rk.x, rk.z)
        jj, ii = min(hh - 1, int(v * hh)), min(hw - 1, int(u * hw))
        # shadow from the terrain at the rock's middle (not its own)
        y, lx, lz, best, t = (rk.ground + rk.top) / 2, -0.7007, 0.7134, 0.0, rk.rad * 1.6
        while t < 6:
            best = max(best, (f(rk.x + lx * t, rk.z + lz * t) - y) / t); t *= 1.25
        sh = 1 - smoothstep(SUN_ELEV - 0.15, SUN_ELEV + 0.15, best)
        far = 1.0 - 0.30 * smoothstep(0, 0.066 * max(4, 11 - rk.z), D[min(th - 1, 2 * jj)][min(tw - 1, 2 * ii)])
        b0 = len(pos)
        for p, n in zip(rk.pos, rk.nrm):
            g = 1 + 0.30 * perlin(p[0] * 17, p[1] * 17, p[2] * 17) + 0.22 * perlin(p[0] * 64, p[1] * 64, p[2] * 64)
            hgt = (p[1] - rk.ground) / max(0.4 * rk.size, 1e-3)
            cont = 0.52 + 0.48 * smoothstep(-0.10, 0.9, hgt)
            dust = smoothstep(0.55, 0.95, n[1]) * 0.45
            tone = rk.tone * 1.22 * g * (1 - dust) + 1.05 * dust
            m = tone * cont * far * (0.35 + 0.65 * sh)
            pos.append(p); rn.append(n); col.append(tuple(clamp(a * m) for a in (ALBEDO[0] * 1.01, ALBEDO[1], ALBEDO[2] * 0.985)))
        idx += [b0 + k for k in rk.idx]

    g = GLB()
    samp = g.sampler(CLAMP)
    ib, inn = g.image(jb, 'ground_moon_baseColor', 'image/jpeg'), g.image(jn, 'ground_moon_normal', 'image/jpeg')
    tb, tn = g.texture(ib, samp, 'ground_moon_baseColor'), g.texture(inn, samp, 'ground_moon_normal')
    m_reg = g.material({'name': 'Ground_Regolith',
                        'pbrMetallicRoughness': {'baseColorTexture': {'index': tb}, 'baseColorFactor': [1, 1, 1, 1],
                                                 'metallicFactor': 0.0, 'roughnessFactor': 1.0},
                        'normalTexture': {'index': tn, 'scale': 1.0}})
    m_rock = g.material({'name': 'Ground_Rock',
                         'pbrMetallicRoughness': {'baseColorFactor': [1, 1, 1, 1], 'metallicFactor': 0.0,
                                                  'roughnessFactor': 0.92}})
    children, counts = [], {}

    def add(name, prim):
        children.append(g.node({'name': name, 'mesh': g.mesh(name, [prim])}))
        counts[name] = (len(prim['idx']) // 3, len(prim['pos']))
    for name, (p, n, t, uv, ix) in T.surfaces().items():
        add(name, dict(pos=p, nrm=n, tan=t, uv=uv, uv16=True, idx=ix, material=m_reg))
    add('Ground_Stones', dict(pos=pos, nrm=rn, col=col, idx=idx, material=m_rock))
    spots = {}
    for name, (sx, sz) in G.SPOTS.items():
        y = round(T.mesh_height(sx, sz), 4)
        spots[name] = [sx, y, sz]
        children.append(g.node({'name': name, 'translation': [sx, y, sz],
                                'extras': {'role': 'prop placement (ground height of the GLB mesh at x, z)'}}))
    tris = sum(c[0] for c in counts.values()); verts = sum(c[1] for c in counts.values())
    ri = g.node({'name': 'Ground', 'children': children, 'extras': {
        'units': 'metres', 'up': '+Y', 'camera_looks': '-Z',
        'designed_for_camera': {'eye': list(G.EYE), 'target': list(G.TARGET), 'fov_y_deg': G.FOV_Y,
                                'swing': {'eye_x': 2.3, 'eye_y': 0.6}, 'max_step_back': G.MAX_BACK},
        'level_zones_x0_x1_z0_z1': [list(z) for z in G.ZONES], 'spots': spots,
        'baked_moon_direction': [round(c, 4) for c in G.MOON], 'triangles': tris, 'vertices': verts}})
    g.j['scenes'][0]['nodes'] = [ri]
    g.j['scenes'][0]['name'] = 'Ground'
    data = g.to_bytes()
    os.makedirs(os.path.join(root, 'ground'), exist_ok=True)
    with open(os.path.join(root, 'ground', 'ground.glb'), 'wb') as fh:
        fh.write(data)
    log('wrote ground/ground.glb (%.2f MB), %d triangles, %d vertices, %d rocks' % (len(data) / 1048576, tris, verts, len(rocks)))
    for k, (t, v) in counts.items():
        print('    %-14s %6d tris %6d verts' % (k, t, v))
    for k, v in spots.items():
        print('    %-18s %s' % (k, v))
    for nm, (w, a, b) in zip(('bench', 'lamp'), slope_report(T)):
        print('  %s zone: steepest triangle %.2f deg, height %.1f .. %.1f mm' % (nm, w, a * 1000, b * 1000))
    with mp.get_context('fork').Pool(PROCS) as pool:
        sky = pool.map(_sky_job, (-0.95, -0.6, -0.3, 0.0, 0.3, 0.6, 0.95))
        print('  skyline (share of view height) ' + '  '.join('%+.2f: %.3f' % s for s in sky))
        cases = [(a, ex, ey) for a in (0.6, 0.8, 1.0, 1.6, 2.4, 3.4)
                 for ex in (-G.SWING[0], 0, G.SWING[0]) for ey in (-G.SWING[1], 0, G.SWING[1])]
        bad = [b for r in pool.map(_cov_job, cases) for b in r]
    print('  coverage: %s' % ('OK, no gaps (aspect 0.6-3.4, eye +-%.2f / +-%.2f, pull-back included)' % G.SWING
                              if not bad else '%d FAILURES e.g. %s' % (len(bad), bad[:4])))
    log('checks done')
    return dict(triangles=tris, vertices=verts, bytes=len(data), spots=spots)
