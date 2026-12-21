"""Silver park bench -- parametric model, materials and export.

Design: classic park bench with silvered cast-aluminium ornamental side frames
(rear leg that sweeps up into the reclined back upright and ends in a back
scroll, front leg with a curled toe, armrest ending in a down-curling volute,
seat rail, arched lower stretcher), pale weathered silver-grey hardwood slats
(6 seat, 4 back), carriage bolts, a hidden centre brace and a steel tie rod.

Units: metres, +Y up, front faces +Z, origin = centre of the footprint on the
ground. Edit the PARAMETERS block and re-run `python3 build.py`.
"""
import math
import random

from lib.geo import (add, sub, mul, dot, cross, norm, length, lerp, catmull_rom, resample,
                     scroll2d, superellipse, rounded_rect, guard_points, place_point,
                     smoothstep, clamp, mix, mix3, hex_lin)
from lib.mesh import Surface, Node, sweep, lathe, mirror_x, circle2d, transform_surface
from lib.noise import perlin, fbm

# =============================================================== PARAMETERS
FRAME_X = 0.75            # centre plane of each cast side frame (|x|)
SEAT_HALF = 0.729         # seat slats stop at the frames' inner faces (legs pass outside)
BACK_HALF = 0.772         # back slats run across the uprights
ARM_GAP_Y = 0.640         # back slats leave a gap where the armrest meets the upright
SEAT_SLATS = 6
SEAT_SLAT_W, SEAT_SLAT_T = 0.064, 0.026     # width, thickness
BACK_SLATS = 4
BACK_SLAT_W, BACK_SLAT_T = 0.074, 0.024
SLAT_EDGE_R = 0.0062      # rounded slat edges
SLAT_SAG = 0.0016         # slats sag very slightly between the frames
REAR_B = 0.0235            # in-plane half depth of the back upright
RAIL_B = 0.0185            # in-plane half depth of the seat rail
SECTION_PTS = 20          # cross-section samples of cast members
PATH_SPACING = 0.014      # metres between rings along straight members
SEED = 11
ATLAS = 1024              # texture atlas size (px)
# ==========================================================================

rng = random.Random(SEED)


def to3(zy, x):
    return (x, zy[1], zy[0])


def build_path(ctrl, start_scroll=None, end_scroll=None, spacing=PATH_SPACING):
    """2D (z, y) path: Catmull-Rom through ctrl, optional scrolls at ends.
    scroll = (r0, turn, decay, sense)."""
    ctrl = [(p[0], p[1], 0.0) for p in ctrl]
    pts = catmull_rom(ctrl, spacing * 0.5)
    pts = resample(pts, spacing)
    to3d = lambda L: [(q[0], q[1], 0.0) for q in L]
    if end_scroll:
        d = norm((pts[-1][0] - pts[-2][0], pts[-1][1] - pts[-2][1], 0.0))
        sc = to3d(scroll2d(pts[-1][:2], (d[0], d[1]), *end_scroll, dtheta=0.09))
        pts = pts + resample([pts[-1]] + sc, spacing * 0.45)[1:]
    if start_scroll:
        d = norm((pts[0][0] - pts[1][0], pts[0][1] - pts[1][1], 0.0))
        sc = to3d(scroll2d(pts[0][:2], (d[0], d[1]), *start_scroll, dtheta=0.09))
        sc = resample([pts[0]] + sc, spacing * 0.45)[1:]
        pts = sc[::-1] + pts
    return pts


def path_t(pts):
    cum = [0.0]
    for i in range(len(pts) - 1):
        cum.append(cum[-1] + math.hypot(pts[i + 1][0] - pts[i][0], pts[i + 1][1] - pts[i][1]))
    return [c / cum[-1] for c in cum], cum[-1]


def member(name, pts2, x, a_fn, b_fn, n=2.7, caps=('dome', 'dome'), dx=0.0):
    """Cast member: superellipse section (a = half thickness along X,
    b = half depth in the frame plane) swept along a planar path."""
    path = [to3(p, x + dx) for p in pts2]
    base = superellipse(1.0, 1.0, n, SECTION_PTS)

    def sec(t, inset):
        a = a_fn(t); b = b_fn(t)
        return [(px * a, py * b) for (px, py) in base]

    def cap_len(t):
        return min(a_fn(t), b_fn(t)) * 0.95

    return sweep(path, sec, 'silver', name, plane_normal=(1.0, 0.0, 0.0),
                 cap_start=caps[0], cap_end=caps[1], cap_len=cap_len, cap_steps=5)


def taper(a0, a1, t0=0.0, t1=1.0, ease=True):
    def f(t):
        u = clamp((t - t0) / (t1 - t0)) if t1 > t0 else (1.0 if t >= t0 else 0.0)
        if ease:
            u = u * u * (3 - 2 * u)
        return a0 + (a1 - a0) * u
    return f


def chain(*segs):
    """Piecewise taper: segs = (t_end, fn) ...; fn evaluated on global t."""
    def f(t):
        for t_end, fn in segs:
            if t <= t_end:
                return fn(t)
        return segs[-1][1](t)
    return f


# ---------------------------------------------------------------- frame paths
REAR_CTRL = [(-0.300, 0.0175), (-0.272, 0.0185), (-0.250, 0.034), (-0.236, 0.085), (-0.226, 0.17),
             (-0.219, 0.27), (-0.218, 0.36), (-0.226, 0.45), (-0.247, 0.55), (-0.279, 0.65),
             (-0.311, 0.745), (-0.333, 0.815)]
FRONT_CTRL = [(0.296, 0.0175), (0.268, 0.0185), (0.249, 0.036), (0.241, 0.10), (0.237, 0.22),
              (0.238, 0.35), (0.243, 0.45), (0.251, 0.53), (0.257, 0.567)]
ARM_CTRL = [(-0.286, 0.632), (-0.20, 0.641), (-0.06, 0.646), (0.08, 0.644), (0.19, 0.636), (0.252, 0.624)]
RAIL_CTRL = [(0.282, 0.389), (0.262, 0.393), (0.17, 0.396), (0.04, 0.390), (-0.09, 0.385), (-0.170, 0.385),
             (-0.222, 0.392)]
STRETCH_CTRL = [(0.238, 0.142), (0.13, 0.163), (0.0, 0.171), (-0.12, 0.163), (-0.220, 0.142)]


def frame_paths():
    rear = build_path(REAR_CTRL, start_scroll=(0.020, 1.15 * math.pi, 0.25, -1),
                      end_scroll=(0.052, 1.72 * math.pi, 0.26, 1))
    front = build_path(FRONT_CTRL, start_scroll=(0.020, 1.15 * math.pi, 0.25, 1))
    arm = build_path(ARM_CTRL, end_scroll=(0.046, 1.78 * math.pi, 0.24, -1))
    rail = build_path(RAIL_CTRL)
    stretch = build_path(STRETCH_CTRL)
    return dict(rear=rear, front=front, arm=arm, rail=rail, stretch=stretch)


def frame_surfaces(x, P):
    """Left frame at plane x (negative). Returns list of surfaces."""
    out = []
    # rear leg + back upright: toe curl -> leg -> recline -> back scroll
    t, L = path_t(P['rear'])
    toe_end = 0.075 / L
    scroll_start = 1.0 - 0.36 / L
    a = chain((toe_end, taper(0.0085, 0.0172, 0.0, toe_end)),
              (scroll_start, taper(0.0172, 0.0155, toe_end, scroll_start)),
              (1.0, taper(0.0155, 0.0112, scroll_start, 1.0)))
    b = chain((toe_end, taper(0.0068, 0.0215, 0.0, toe_end)),
              (0.45, taper(0.0215, REAR_B, toe_end, 0.45)),
              (scroll_start, taper(REAR_B, 0.0195, 0.45, scroll_start)),
              (1.0, taper(0.0195, 0.0095, scroll_start, 1.0)))
    out += member('rear', P['rear'], x, a, b, n=3.0)
    # front leg
    t, L = path_t(P['front'])
    toe_end = 0.075 / L
    a = chain((toe_end, taper(0.0085, 0.0172, 0.0, toe_end)), (1.0, taper(0.0172, 0.0160, toe_end, 1.0)))
    b = chain((toe_end, taper(0.0068, 0.0215, 0.0, toe_end)), (1.0, taper(0.0215, 0.0190, toe_end, 1.0)))
    out += member('front', P['front'], x, a, b, n=3.0)
    # armrest with front volute
    t, L = path_t(P['arm'])
    vs = 1.0 - 0.30 / L
    a = chain((vs, taper(0.0250, 0.0290, 0.0, vs)), (1.0, taper(0.0290, 0.0165, vs, 1.0)))
    b = chain((vs, taper(0.0130, 0.0140, 0.0, vs)), (1.0, taper(0.0140, 0.0105, vs, 1.0)))
    out += member('arm', P['arm'], x, a, b, n=2.8, dx=-0.007 if x < 0 else 0.007)
    # seat rail and arched stretcher
    out += member('rail', P['rail'], x, lambda t: 0.0195, taper(0.0150, RAIL_B, 0.0, 0.25), n=3.2,
                  dx=0.008 if x < 0 else -0.008)
    out += member('stretch', P['stretch'], x, lambda t: 0.0120, lambda t: 0.0128, n=2.8)
    return out


# ---------------------------------------------------------------- slats

def frame_on_path(pts2, s_target, offset):
    """Point on 2D path at arc length s_target, offset along its left normal.
    Returns (point2, tangent2, normal2)."""
    cum = 0.0
    for i in range(len(pts2) - 1):
        a, b = pts2[i], pts2[i + 1]
        seg = math.hypot(b[0] - a[0], b[1] - a[1])
        if cum + seg >= s_target or i == len(pts2) - 2:
            f = clamp((s_target - cum) / seg)
            p = (a[0] + (b[0] - a[0]) * f, a[1] + (b[1] - a[1]) * f)
            tg = ((b[0] - a[0]) / seg, (b[1] - a[1]) / seg)
            nm = (-tg[1], tg[0])
            return (p[0] + nm[0] * offset, p[1] + nm[1] * offset), tg, nm
        cum += seg


def slat(name, center2, width_dir2, thick_dir2, w, th, seed, half):
    """Rounded hardwood slat running along X."""
    jit = lambda s: (rng.random() - 0.5) * s
    c = (0.0, center2[1] + jit(0.0006), center2[0] + jit(0.0006))
    ang = jit(0.006)
    ca, sa = math.cos(ang), math.sin(ang)
    wd = (0.0, width_dir2[1] * ca - thick_dir2[1] * sa, width_dir2[0] * ca - thick_dir2[0] * sa)
    td = (0.0, width_dir2[1] * sa + thick_dir2[1] * ca, width_dir2[0] * sa + thick_dir2[0] * ca)
    n = 11
    path = []
    for i in range(n):
        x = -half + 2 * half * i / (n - 1)
        u = x / half
        sag = -SLAT_SAG * (1 - u * u)
        path.append(add(add((x, c[1], c[2]), mul(td, sag)), mul(wd, 0.0004 * math.sin(u * 2.1 + seed))))
    sec_cache = {}

    def sec(t, inset):
        key = round(inset, 6)
        if key not in sec_cache:
            r = max(0.0012, SLAT_EDGE_R - inset)
            pts = rounded_rect(w / 2 - inset, th / 2 - inset, r, 4)
            pts = guard_points(pts, 0.004)
            sec_cache[key] = pts
        return sec_cache[key]

    # sweep with U = width direction, V = cross(T, U)
    surfs = sweep(path, sec, 'wood', name, plane_normal=wd, cap_start='flat', cap_end='flat',
                  cap_len=0.0032, cap_steps=3)
    for S in surfs:
        S.matinfo = {'o': c, 'ex': (1.0, 0.0, 0.0), 'ey': td, 'ez': wd, 'seed': seed}
    return surfs, c, wd, td


def carriage_bolt(origin, up, side):
    """Domed carriage-bolt head (lathe) sitting on a slat face."""
    prof = [(0.0, 0.0046), (0.0030, 0.00445), (0.0055, 0.0039), (0.0074, 0.0029), (0.0086, 0.0017),
            (0.0091, 0.0008), (0.0092, 0.0001), (0.0089, -0.0010), (0.0, -0.0010)]
    surfs = lathe(prof, 'bolt', 'bolt', segs=20)
    ez = norm(cross(side, up))
    for S in surfs:
        transform_surface(S, lambda p: place_point(p, origin, side, up, ez),
                          lambda d: place_point(d, (0, 0, 0), side, up, ez))
    return surfs


def hex_nut(origin, axis_out):
    """Hex nut + washer + rod end (axis along +-X)."""
    hexs = []
    for i in range(36):
        th = 2 * math.pi * i / 36
        k = math.cos(math.pi / 6) / math.cos(((th + math.pi / 6) % (math.pi / 3)) - math.pi / 6)
        # soften corners a little
        k = 1.0 + (k - 1.0) * 0.86
        hexs.append((math.cos(th) * k, math.sin(th) * k))
    nut = lathe([(0.0, 0.0), (0.0100, 0.0), (0.0118, 0.0012), (0.0125, 0.0024), (0.0125, 0.0096),
                 (0.0118, 0.0108), (0.0100, 0.0120), (0.0, 0.0120)], 'silver', 'nut', section=hexs)
    washer = lathe([(0.0, 0.0), (0.0158, 0.0), (0.0162, 0.0008), (0.0158, 0.0018), (0.0, 0.0018)],
                   'silver', 'washer', segs=32)
    tip = lathe([(0.0, 0.0), (0.0068, 0.0), (0.0068, 0.0156), (0.0060, 0.0170), (0.0040, 0.0178), (0.0, 0.0181)],
                'silver', 'rodend', segs=20)
    for S in nut:
        transform_surface(S, lambda p: (p[0], p[1] + 0.0018, p[2]), lambda d: d)
    out = nut + washer + tip
    sx = 1.0 if axis_out > 0 else -1.0
    # local +Y -> world +-X
    ex = (0.0, -sx, 0.0) if sx > 0 else (0.0, 1.0, 0.0)
    ey = (sx, 0.0, 0.0)
    ez = norm(cross(ex, ey))
    for S in out:
        transform_surface(S, lambda p: place_point(p, origin, ex, ey, ez),
                          lambda d: place_point(d, (0, 0, 0), ex, ey, ez))
    return out


def build_nodes():
    P = frame_paths()
    nodes = []
    # ---- side frames (right is a mirror sharing UV space)
    left = frame_surfaces(-FRAME_X, P)
    right = [mirror_x(S, 'frame_%d' % i) for i, S in enumerate(left)]
    nodes.append(Node('Bench_Frame_L', left, pivot=(-FRAME_X, 0.0, 0.0)))
    nodes.append(Node('Bench_Frame_R', right, pivot=(FRAME_X, 0.0, 0.0)))
    # ---- seat slats along the rail top
    rail = P['rail']
    rail_b = RAIL_B
    _, Lr = path_t(rail)
    usable0, usable1 = 0.010, Lr - 0.035
    span = usable1 - usable0
    gap = (span - SEAT_SLATS * SEAT_SLAT_W) / (SEAT_SLATS - 1)
    bolt_proto = None
    for k in range(SEAT_SLATS):
        s = usable0 + SEAT_SLAT_W / 2 + k * (SEAT_SLAT_W + gap)
        p2, tg, nm = frame_on_path(rail, s, 0.0)
        if nm[1] < 0:
            nm = (-nm[0], -nm[1])
        off = rail_b + SEAT_SLAT_T / 2 + 0.0004
        p2 = (p2[0] + nm[0] * off, p2[1] + nm[1] * off)
        surfs, c, wd, td = slat('Bench_SeatSlat_%02d' % (k + 1), p2, tg, nm, SEAT_SLAT_W, SEAT_SLAT_T,
                                seed=k * 7 + 3, half=SEAT_HALF)
        bolts = []
        for sx in (-1, 1):
            o = add((sx * (SEAT_HALF - 0.014), c[1], c[2]), mul(td, SEAT_SLAT_T / 2 - 0.0004))
            bolts += carriage_bolt(o, td, (1.0, 0.0, 0.0))
        nodes.append(Node('Bench_SeatSlat_%02d' % (k + 1), surfs + bolts, pivot=c))
    # ---- back slats on the front face of the back uprights
    rear = P['rear']
    t, Lrear = path_t(rear)
    # locate arc length where the upright passes y = 0.47 and y = 0.84
    cum = [tt * Lrear for tt in t]
    def s_at_y(yv):
        for i in range(len(rear) - 1):
            if rear[i][1] <= yv < rear[i + 1][1] and rear[i][0] < -0.2:
                return cum[i]
        return cum[-1]
    s_arm = s_at_y(ARM_GAP_Y)
    g, arm_gap = 0.022, 0.062
    centres = []
    for k in range(BACK_SLATS // 2):
        off = arm_gap / 2 + BACK_SLAT_W / 2 + k * (BACK_SLAT_W + g)
        centres += [s_arm - off, s_arm + off]
    centres.sort()
    for k, s in enumerate(centres):
        # the upright's in-plane half depth here (~0.019) + half slat
        p2, tg, nm = frame_on_path(rear, s, 0.0)
        if nm[0] < 0:
            nm = (-nm[0], -nm[1])
        p2 = (p2[0] + nm[0] * (REAR_B - 0.0005 + BACK_SLAT_T / 2), p2[1] + nm[1] * (REAR_B - 0.0005 + BACK_SLAT_T / 2))
        surfs, c, wd, td = slat('Bench_BackSlat_%02d' % (k + 1), p2, tg, nm, BACK_SLAT_W, BACK_SLAT_T,
                                seed=k * 5 + 41, half=BACK_HALF)
        bolts = []
        for sx in (-1, 1):
            o = add((sx * FRAME_X, c[1], c[2]), mul(td, BACK_SLAT_T / 2 - 0.0004))
            bolts += carriage_bolt(o, td, (1.0, 0.0, 0.0))
        nodes.append(Node('Bench_BackSlat_%02d' % (k + 1), surfs + bolts, pivot=c))
    # ---- centre brace (under the seat, behind the back): rail + upright
    brace_ctrl = [(0.215, 0.387), (0.17, 0.388), (0.04, 0.382), (-0.09, 0.377), (-0.175, 0.379),
                  (-0.214, 0.40), (-0.222, 0.45), (-0.243, 0.55), (-0.275, 0.65), (-0.307, 0.745), (-0.327, 0.80)]
    brace = build_path(brace_ctrl)
    nodes.append(Node('Bench_CenterBrace',
                      member('brace', brace, 0.0, lambda t: 0.0075, lambda t: 0.0135, n=3.0), pivot=(0.0, 0.38, 0.0)))
    # ---- tie rod through the stretcher arches, with nuts outside the frames
    rod_y, rod_z = 0.171, 0.0
    rod = sweep([(-FRAME_X - 0.006 + i * 2 * (FRAME_X + 0.006) / 12, rod_y, rod_z) for i in range(13)],
                lambda t, i: [(math.cos(a) * 0.0068, math.sin(a) * 0.0068) for a in
                              [2 * math.pi * k / 16 for k in range(16)]],
                'bolt', 'rod', up=(0, 1, 0), cap_start='flat', cap_end='flat', cap_len=0.002, cap_steps=2)
    nuts = hex_nut((FRAME_X + 0.0108, rod_y, rod_z), 1) + hex_nut((-FRAME_X - 0.0108, rod_y, rod_z), -1)
    nodes.append(Node('Bench_TieRod', rod + nuts, pivot=(0.0, rod_y, rod_z)))
    # bolts share one chart
    first = True
    for n in nodes:
        for S in n.surfaces:
            if S.mat == 'bolt':
                S.share = 'bolt'
                S.bake = first
                first = False
    return nodes


# ================================================================ materials
SILVER = hex_lin('#DCE1E9')
SILVER_BRIGHT = hex_lin('#EEF1F6')
TARNISH = hex_lin('#5C6370')
WOOD_BASE = hex_lin('#B1AA9C')
WOOD_LATE = hex_lin('#887F72')
WOOD_DIRT = hex_lin('#3E3C38')
WOOD_EDGE = hex_lin('#CDC6B7')


class SilverMetal:
    """Silvered cast aluminium: bright satin metal, subtle casting texture,
    polished convex edges, tarnish and grime collecting in crevices."""
    normal_strength = 1.0

    def __init__(self, rough=0.21):
        self.rough = rough

    def height(self, P, N, info):
        x, y, z = P
        h = 0.00010 * fbm(x * 70, y * 70, z * 70, 3)
        h += 0.000035 * perlin(x * 330 + 5.1, y * 330, z * 330)
        p = perlin(x * 260 + 11.0, y * 260, z * 260)
        if p > 0.62:
            h -= 0.00008 * min(1.0, (p - 0.62) / 0.12)
        return h

    def shade(self, P, N, K, ao, h, info):
        x, y, z = P
        edge = smoothstep(55.0, 190.0, K)
        cav = smoothstep(-15.0, -120.0, K)
        blot = fbm(x * 9 + 3, y * 9, z * 9, 3)
        tarn = clamp((1.0 - ao) * 1.0 + cav * 0.45 + blot * 0.10 - 0.12)
        pit = clamp(-h / 0.00009)
        col = mix3(SILVER, TARNISH, tarn * 0.75)
        col = mix3(col, SILVER_BRIGHT, edge * 0.55 * (1 - tarn))
        col = mix3(col, TARNISH, pit * 0.25)
        v = 0.97 + 0.05 * perlin(x * 40, y * 40 + 2, z * 40)
        col = (col[0] * v, col[1] * v, col[2] * v)
        rough = self.rough + 0.04 * blot + tarn * 0.20 - edge * 0.05 + pit * 0.15
        metal = 1.0 - 0.15 * tarn
        occ = ao * (1.0 - 0.25 * pit)
        return col, rough, metal, occ


class Wood:
    """Weathered hardwood slats gone silver-grey: growth rings with raised
    latewood (eroded earlywood), fibre streaks, fine checks, lighter worn
    edges and grime in occluded areas."""
    normal_strength = 1.0

    def _local(self, P, info):
        d = sub(P, info['o'])
        return dot(d, info['ex']), dot(d, info['ey']), dot(d, info['ez'])

    _pith = {}

    def _rings(self, lx, ly, lz, seed):
        if seed not in self._pith:
            r0 = random.Random(seed)
            self._pith[seed] = (-0.10 - r0.random() * 0.22, (r0.random() - 0.5) * 0.12)
        cy, cz = self._pith[seed]
        w = 0.0035 * fbm(lx * 1.1 + seed, ly * 9, lz * 9, 2) + 0.0008 * perlin(lx * 9, ly * 40 + seed, lz * 40)
        r = math.sqrt((ly - cy) ** 2 + (lz - cz) ** 2) + w
        ph = (r * 320.0) % 1.0
        late = smoothstep(0.60, 0.80, ph) * (1.0 - smoothstep(0.86, 0.98, ph))
        return late

    def height(self, P, N, info):
        lx, ly, lz = self._local(P, info)
        s = info['seed']
        late = self._rings(lx, ly, lz, s)
        fib = perlin(lx * 18 + s, ly * 330, lz * 330)
        h = 0.00026 * late + 0.00007 * fib
        c = abs(perlin(lx * 3.5 + s * 3.1, ly * 95, lz * 95))
        m = fbm(lx * 2.2 + s, 1.3, s * 0.7, 2)
        if c < 0.035 and m > 0.15:
            h -= 0.00045 * (1.0 - c / 0.035) * min(1.0, (m - 0.15) * 5)
        return h

    def shade(self, P, N, K, ao, h, info):
        lx, ly, lz = self._local(P, info)
        s = info['seed']
        late = self._rings(lx, ly, lz, s)
        fib = perlin(lx * 18 + s, ly * 330, lz * 330)
        crack = clamp(-h / 0.0003)
        tint = 1.0 + 0.05 * math.sin(s * 12.9898)
        warm = 0.012 * math.sin(s * 78.233)
        blot = fbm(lx * 3 + s, ly * 25, lz * 25, 3)
        col = mix3(WOOD_BASE, WOOD_LATE, late * 0.42 + 0.05 * blot + 0.12 * max(0.0, fib))
        f = 1.0 + 0.07 * fib
        col = (col[0] * f * tint * (1 + warm), col[1] * f * tint, col[2] * f * tint * (1 - warm))
        edge = smoothstep(50.0, 160.0, K)
        col = mix3(col, WOOD_EDGE, edge * 0.45)
        grime = clamp((1.0 - ao) * 1.5 + 0.2 * blot - 0.1)
        col = mix3(col, WOOD_DIRT, grime * 0.55 + crack * 0.6)
        rough = 0.74 - 0.07 * late + 0.05 * fib + 0.1 * crack - edge * 0.08
        occ = ao * (1.0 - 0.5 * crack)
        return col, rough, 0.0, occ


MATERIALS = {'silver': SilverMetal(), 'bolt': SilverMetal(0.33), 'wood': Wood()}
