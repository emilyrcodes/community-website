"""Victorian street lamp -- parametric model, materials and export data.

Design: stepped, fluted cast-iron base; tapered fluted pole with collars;
ladder (cross) bar with ball ends; flared capital with four C-scroll brackets
under a four-sided lantern that widens towards the top; framed glass panes;
frosted bulb on a socket; pyramidal cap with drip eave, crown and finial.
Dark pewter-blue paint over cast iron with silver edge wear and faint rust
bloom in crevices. Warm emissive glass/bulb + a KHR_lights_punctual point light.

Units: metres, +Y up, front faces +Z, origin = centre of the base on the ground.
"""
import math

from lib.geo import (add, sub, mul, dot, cross, norm, length, catmull_rom, resample, scroll2d,
                     superellipse, fillet_polyline2d, guard_points, smoothstep, clamp, mix3, hex_lin,
                     rot_axis)
from lib.mesh import Surface, Node, sweep, lathe, transform_surface, circle2d
from lib.noise import perlin, fbm

# =============================================================== PARAMETERS
ROUND_SEGS = 48           # angular samples of plain round lathes
FLUTE_SEGS = 96           # angular samples where flutes are cut
BASE_FLUTES, POLE_FLUTES = 16, 12
SQUARE_N, SQUARE_SEGS = 9.0, 48     # superellipse exponent / samples for square parts
LANTERN_Y0, LANTERN_Y1 = 2.705, 3.112   # glass zone
LANTERN_HW0, LANTERN_HW1 = 0.128, 0.190  # lantern half-width at bottom / top
LIGHT_Y = 2.868           # bulb centre = point-light position
LIGHT_CANDELA = 40.0      # KHR_lights_punctual intensity (cd)
LIGHT_RANGE = 14.0
LIGHT_COLOR = (1.0, 0.72, 0.46)   # warm ~2700-3000 K, nudged to the site's peach
ATLAS = 1024
# ==========================================================================


def arc(cx, cy, r, a0, a1, n):
    return [(cx + r * math.cos(a0 + (a1 - a0) * k / n), cy + r * math.sin(a0 + (a1 - a0) * k / n))
            for k in range(n + 1)]


def prof(points, fillet=0.0025, segs=2, guard=0.003):
    """Profile polyline (r, y) with small round-overs on every corner."""
    p = fillet_polyline2d(points, fillet, segs, min_turn=0.75)
    p = guard_points(p, guard, closed=False, min_len=0.03)
    # remove near-duplicates
    out = [p[0]]
    for q in p[1:]:
        if math.hypot(q[0] - out[-1][0], q[1] - out[-1][1]) > 2e-4:
            out.append(q)
    return out


def square_section():
    return superellipse(1.0, 1.0, SQUARE_N, SQUARE_SEGS)


def flute_fn(nflutes, depth, ranges):
    """radial(i, x, z): concave semicircular flutes with lands; ranges maps
    profile index -> depth weight (0..1)."""
    def f(i, x, z):
        w = ranges(i)
        if w <= 0:
            return 1.0
        th = math.atan2(z, x)
        ph = (th * nflutes / (2 * math.pi)) % 1.0
        d = abs(ph - 0.5) * 2.0          # 0 at groove centre, 1 at the land
        g = math.sqrt(max(0.0, 1.0 - (d / 0.78) ** 2)) if d < 0.78 else 0.0
        return 1.0 - depth * w * g
    return f


def window(prof_pts, y0, y1, soft):
    ys = [p[1] for p in prof_pts]
    def w(i):
        y = ys[i]
        return smoothstep(y0, y0 + soft, y) * (1.0 - smoothstep(y1 - soft, y1, y))
    return w


def rot_y_surface(S, ang):
    c, s = math.cos(ang), math.sin(ang)
    f = lambda p: (p[0] * c + p[2] * s, p[1], -p[0] * s + p[2] * c)
    return transform_surface(S, f, f)


def copy_surface(S):
    C = Surface(S.mat, S.name)
    C.pos = list(S.pos); C.nrm = list(S.nrm); C.luv = list(S.luv); C.tris = list(S.tris)
    C.matinfo = dict(S.matinfo)
    return C


def share_copies(protos, key, angles):
    """Rotated copies around Y that reuse the prototype's atlas space."""
    out = []
    for k, ang in enumerate(angles):
        for j, P in enumerate(protos):
            C = copy_surface(P)
            rot_y_surface(C, ang)
            C.share = '%s_%d' % (key, j)
            C.bake = (k == 0)
            out.append(C)
    return out


# ---------------------------------------------------------------- parts

def base_parts():
    """Three lathes: plinth (round), fluted bell (dense), upper mouldings.
    Each join sits on a horizontal ledge so the different angular
    resolutions never leave a visible seam."""
    pl = [(0.0, 0.0), (0.238, 0.0), (0.240, 0.036), (0.226, 0.040), (0.226, 0.056), (0.214, 0.060)]
    pl += arc(0.214, 0.072, 0.012, -math.pi / 2, math.pi / 2, 6)[1:]           # torus bead
    pl += [(0.206, 0.086), (0.206, 0.096), (0.185, 0.096), (0.0, 0.096)]
    plinth = lathe(prof(pl, 0.0025, 2), 'iron', 'base_plinth', segs=ROUND_SEGS + 8)
    bell = []
    for k in range(0, 15):
        t = k / 14.0
        r = 0.2035 - 0.0875 * (1 - (1 - t) ** 2.2)
        bell.append((r, 0.096 + 0.404 * t))
    rad = flute_fn(BASE_FLUTES, 0.10, window(bell, 0.11, 0.49, 0.06))
    bell_s = lathe([(0.0, bell[0][1])] + bell + [(0.0, bell[-1][1])], 'iron', 'base_bell',
                   section=circle2d(FLUTE_SEGS), radial=lambda i, x, z: rad(max(0, i - 0), x, z))
    up = [(0.0, 0.500), (0.100, 0.500), (0.124, 0.500)]
    up += arc(0.124, 0.513, 0.013, -math.pi / 2, math.pi / 2, 6)[1:]
    up += [(0.112, 0.530), (0.098, 0.548), (0.090, 0.575), (0.090, 0.590)]
    up += arc(0.092, 0.600, 0.010, -math.pi / 2, math.pi / 2, 5)[1:]
    up += [(0.084, 0.612), (0.082, 0.660), (0.088, 0.664)]
    up += arc(0.088, 0.674, 0.010, -math.pi / 2, math.pi / 2, 5)[1:]
    up += [(0.078, 0.690), (0.070, 0.715), (0.064, 0.760), (0.0628, 0.790), (0.0, 0.790)]
    upper = lathe(prof(up, 0.0025, 2), 'iron', 'base_upper', segs=ROUND_SEGS)
    return plinth + bell_s + upper


def pole_parts():
    y0, y1 = 0.74, 2.42
    pts = []
    ys = [0.74, 0.80, 0.85, 0.87, 0.89, 0.91, 0.93, 0.95, 0.97, 1.15, 1.35, 1.55, 1.71, 1.73, 1.75,
          1.77, 1.79, 1.81, 1.83, 1.85, 2.10, 2.42]
    for y in ys:
        t = (y - y0) / (y1 - y0)
        r = 0.0622 - 0.0162 * t
        pts.append((r, y))
    ys = [p[1] for p in pts]
    pts = [(0.0, y0)] + pts + [(0.0, y1)]
    rad = flute_fn(POLE_FLUTES, 0.075, lambda i: smoothstep(0.86, 0.96, ys[i]) * (1 - smoothstep(1.72, 1.84, ys[i])))
    surf = lathe(pts, 'iron', 'pole', section=circle2d(POLE_FLUTES * 6), radial=rad)
    # collars: mid-pole collar and the stack below the ladder bar
    def collar(yc, r, h):
        q = [(r * 0.80, yc - h), (r * 0.92, yc - h * 0.8)]
        q += arc(r * 0.92, yc - h * 0.4, h * 0.4, -math.pi / 2, math.pi / 2, 5)[1:]
        q += [(r * 0.86, yc + h * 0.05)]
        q += arc(r * 0.95, yc + h * 0.45, h * 0.4, -math.pi / 2, math.pi / 2, 5)[1:]
        q += [(r * 0.80, yc + h), (0.0, yc + h)]
        q = [(0.0, yc - h)] + q
        return lathe(prof(q, 0.0015, 2, 0.002), 'iron', 'collar', segs=ROUND_SEGS)
    out = surf
    out += collar(1.90, 0.070, 0.035)
    out += collar(2.27, 0.064, 0.032)
    return out


def ladder_bar():
    y = 2.355
    half = 0.33
    path = [(-half + 2 * half * k / 16, y, 0.0) for k in range(17)]
    sec = lambda t, inset: [(math.cos(a) * 0.0125, math.sin(a) * 0.0125) for a in
                            [2 * math.pi * k / 18 for k in range(18)]]
    bar = sweep(path, sec, 'iron', 'ladderbar', up=(0, 1, 0), cap_start='flat', cap_end='flat', cap_len=0.002, cap_steps=2)
    # central boss
    boss = lathe(prof([(0.0, y - 0.035), (0.040, y - 0.035), (0.060, y - 0.030), (0.064, y - 0.012), (0.064, y + 0.012),
                       (0.060, y + 0.030), (0.040, y + 0.036), (0.0, y + 0.036)], 0.006, 4), 'iron', 'boss', segs=ROUND_SEGS)
    # ball ends (neck + ball), built along +Y then laid along X
    ball = [(0.0, 0.0), (0.0135, 0.0), (0.0150, 0.006), (0.0128, 0.012)]
    ball += [(0.026 * math.sin(a), 0.036 - 0.026 * math.cos(a)) for a in
             [math.pi * k / 14 for k in range(1, 15)]]
    ball[-1] = (0.0, 0.062)
    proto = lathe(prof(ball, 0.002, 2, 0.002), 'iron', 'ballend', segs=28)
    ends = []
    for sgn in (1, -1):
        for P in proto:
            C = copy_surface(P)
            ex, ey, ez = (0.0, -sgn, 0.0), (sgn, 0.0, 0.0), (0.0, 0.0, 1.0)
            f = lambda p, ex=ex, ey=ey, ez=ez, sgn=sgn: (sgn * (half - 0.004) + ex[0] * p[0] + ey[0] * p[1],
                                                       y + ex[1] * p[0] + ey[1] * p[1], p[2])
            g = lambda d, ex=ex, ey=ey: (ex[0] * d[0] + ey[0] * d[1], ex[1] * d[0] + ey[1] * d[1], d[2])
            transform_surface(C, f, g)
            C.share = 'ball_%d' % proto.index(P)
            C.bake = sgn == 1
            ends.append(C)
    return bar + boss + ends


def capital():
    pts = [(0.0, 2.40), (0.0485, 2.40), (0.056, 2.415), (0.060, 2.43)]
    pts += arc(0.062, 2.445, 0.012, -math.pi / 2, math.pi / 2, 5)[1:]
    pts += [(0.054, 2.47), (0.052, 2.53), (0.058, 2.545)]
    pts += arc(0.060, 2.556, 0.010, -math.pi / 2, math.pi / 2, 5)[1:]
    # flared cup
    for k in range(1, 9):
        t = k / 8.0
        pts.append((0.056 + 0.050 * t ** 2.0, 2.566 + 0.074 * t))
    pts += [(0.112, 2.642), (0.112, 2.650), (0.0, 2.650)]
    return lathe(prof(pts, 0.002, 3), 'iron', 'capital', segs=ROUND_SEGS)


def bracket_proto():
    """C-scroll bracket in the diagonal plane (built for direction +X+Z)."""
    ctrl = [(0.072, 2.488), (0.098, 2.505), (0.130, 2.535), (0.155, 2.575), (0.166, 2.615), (0.166, 2.655)]
    c3 = [(p[0], p[1], 0.0) for p in ctrl]
    pts = resample(catmull_rom(c3, 0.004), 0.015)
    d = norm((pts[0][0] - pts[1][0], pts[0][1] - pts[1][1], 0.0))
    sc = scroll2d(pts[0][:2], (d[0], d[1]), 0.024, 1.55 * math.pi, 0.18, 1, dtheta=0.09)
    sc = resample([pts[0]] + [(q[0], q[1], 0.0) for q in sc], 0.0085)[1:]
    pts = sc[::-1] + pts
    dx, dz = math.sqrt(0.5), math.sqrt(0.5)
    path = [(dx * p[0], p[1], dz * p[0]) for p in pts]
    pn = (-dz, 0.0, dx)
    cum = [0.0]
    for i in range(len(pts) - 1):
        cum.append(cum[-1] + math.hypot(pts[i + 1][0] - pts[i][0], pts[i + 1][1] - pts[i][1]))
    L = cum[-1]
    base = superellipse(1.0, 1.0, 3.0, 14)
    def sec(t, inset):
        a = 0.0062
        b = 0.0065 + 0.0045 * smoothstep(0.0, 0.45, t)
        return [(x * a, y * b) for x, y in base]
    return sweep(path, sec, 'iron', 'bracket', plane_normal=pn, cap_start='dome', cap_end='dome',
                 cap_len=lambda t: 0.006)


def lantern_frame():
    sq = square_section()
    out = []
    # bottom tray (square)
    tray = [(0.0, 2.646), (0.108, 2.646), (0.130, 2.652), (0.139, 2.662)]
    tray += arc(0.139, 2.671, 0.009, -math.pi / 2, math.pi / 2, 5)[1:]
    tray += [(0.133, 2.686), (0.131, 2.698), (0.122, 2.706), (0.0, 2.706)]
    out += lathe(prof(tray, 0.0018, 2, 0.002), 'iron', 'tray', section=sq)
    # corner posts (shared atlas space)
    inset = 0.93
    p0 = (LANTERN_HW0 * inset, 2.690, LANTERN_HW0 * inset)
    p1 = (LANTERN_HW1 * inset, 3.128, LANTERN_HW1 * inset)
    path = [add(p0, mul(sub(p1, p0), k / 10.0)) for k in range(11)]
    base = superellipse(1.0, 1.0, 3.2, 16)
    base12 = superellipse(1.0, 1.0, 3.2, 12)
    post = sweep(path, lambda t, i: [(x * (0.0085 - i), y * (0.0085 - i)) for x, y in base], 'iron', 'post',
                 up=(0.0, 0.0, 1.0), cap_start='flat', cap_end='flat', cap_len=0.002, cap_steps=2)
    out += share_copies(post, 'post', [0.0, math.pi / 2, math.pi, 1.5 * math.pi])
    # pane retaining strips: thin bars along the bottom and top of each pane
    strips = []
    for (y, hw) in ((2.712, LANTERN_HW0 * inset), (3.104, LANTERN_HW1 * inset)):
        pth = [(-hw + 2 * hw * k / 4, y, hw) for k in range(5)]
        strips += sweep(pth, lambda t, i: [(x * (0.0055 - i), yy * (0.0048 - i)) for x, yy in base12], 'iron', 'strip',
                        plane_normal=(0.0, 0.0, 1.0), cap_start='flat', cap_end='flat', cap_len=0.0015, cap_steps=2)
    out += share_copies(strips, 'strip', [0.0, math.pi / 2, math.pi, 1.5 * math.pi])
    # lamp socket
    sock = [(0.0, 2.706), (0.030, 2.706), (0.030, 2.716), (0.022, 2.722), (0.021, 2.772),
            (0.027, 2.778), (0.027, 2.800), (0.016, 2.806), (0.0, 2.806)]
    out += lathe(prof(sock, 0.0015, 2, 0.002), 'iron', 'socket', segs=40)
    return out


def cap_parts():
    sq = square_section()
    pts = [(0.0, 3.112), (0.180, 3.112), (0.194, 3.116), (0.199, 3.124), (0.199, 3.140),
           (0.206, 3.144), (0.234, 3.152), (0.241, 3.160), (0.240, 3.168), (0.232, 3.174)]
    for k in range(1, 11):
        t = k / 10.0
        r = 0.232 - 0.176 * (1 - (1 - t) ** 1.7)
        pts.append((r, 3.174 + 0.205 * t))
    pts += [(0.050, 3.382), (0.0, 3.382)]
    roof = lathe(prof(pts, 0.002, 3), 'iron', 'roof', section=sq)
    cr = [(0.0, 3.376), (0.046, 3.376), (0.054, 3.384)]
    cr += arc(0.054, 3.392, 0.008, -math.pi / 2, math.pi / 2, 5)[1:]
    cr += [(0.042, 3.405), (0.034, 3.420), (0.016, 3.428), (0.012, 3.440)]
    cr += [(0.032 * math.sin(a), 3.4715 - 0.032 * math.cos(a)) for a in [math.pi * k / 12 for k in range(1, 12)]]
    cr += [(0.012, 3.505), (0.010, 3.512), (0.016, 3.518), (0.010, 3.526), (0.006, 3.548), (0.0, 3.566)]
    crown = lathe(prof(cr, 0.0015, 2, 0.002), 'iron', 'finial', segs=36)
    # small ball finials at the four eave corners
    ball = [(0.0, 0.0), (0.006, 0.0), (0.005, 0.006)]
    ball += [(0.012 * math.sin(a), 0.018 - 0.012 * math.cos(a)) for a in [math.pi * k / 10 for k in range(1, 11)]]
    ball[-1] = (0.0, 0.030)
    hw = 0.226
    pb = lathe(prof(ball, 0.0012, 2, 0.0015), 'iron', 'eaveball', segs=16)
    for P in pb:
        transform_surface(P, lambda p: (p[0] + hw * 0.86, p[1] + 3.166, p[2] + hw * 0.86), lambda d: d)
    corners = share_copies(pb, 'eaveball', [0.0, math.pi / 2, math.pi, 1.5 * math.pi])
    return roof + crown + corners


def glass_panes():
    """Four tapered panes (UV 0..1 each), set just inside the corner posts."""
    surfs = []
    inset = 0.93
    y0, y1 = 2.712, 3.104
    t0 = (y0 - LANTERN_Y0) / (LANTERN_Y1 - LANTERN_Y0)
    for k in range(4):
        S = Surface('glass', 'pane')
        nx, ny = 6, 8
        for j in range(ny + 1):
            v = j / ny
            y = y1 + (y0 - y1) * v           # v = 0 at the top (glTF image top)
            hw = (LANTERN_HW0 + (LANTERN_HW1 - LANTERN_HW0) * (y - LANTERN_Y0) / (LANTERN_Y1 - LANTERN_Y0)) * inset
            for i in range(nx + 1):
                u = i / nx
                S.pos.append((-hw + 2 * hw * u, y, hw - 0.003))
                S.luv.append((u, v))
        tilt = norm((0.0, -(LANTERN_HW1 - LANTERN_HW0) * inset, (LANTERN_Y1 - LANTERN_Y0)))
        S.nrm = [tilt] * len(S.pos)
        for j in range(ny):
            for i in range(nx):
                a = j * (nx + 1) + i
                S.tris += [(a, a + nx + 2, a + 1), (a, a + nx + 1, a + nx + 2)]
        rot_y_surface(S, k * math.pi / 2)
        S.uv = list(S.luv)
        S.bake = False
        surfs.append(S)
    return surfs


def bulb():
    pts = [(0.0, 2.800), (0.010, 2.802), (0.016, 2.812), (0.028, 2.826), (0.038, 2.842),
           (0.0425, 2.860), (0.0430, 2.876), (0.0405, 2.892), (0.034, 2.906), (0.024, 2.918),
           (0.012, 2.926), (0.0, 2.929)]
    s = lathe(pts, 'bulb', 'bulb', segs=40)
    for S in s:
        S.bake = False
        S.uv = [(0.5, 0.5)] * len(S.pos)
    return s


def build_nodes():
    nodes = [
        Node('Lamp_Base', base_parts()),
        Node('Lamp_Pole', pole_parts(), pivot=(0.0, 0.80, 0.0)),
        Node('Lamp_LadderBar', ladder_bar(), pivot=(0.0, 2.355, 0.0)),
        Node('Lamp_Capital', capital() + share_copies(bracket_proto(), 'bracket',
                                                       [0.0, math.pi / 2, math.pi, 1.5 * math.pi]),
             pivot=(0.0, 2.40, 0.0)),
        Node('Lamp_Lantern_Frame', lantern_frame(), pivot=(0.0, LANTERN_Y0, 0.0)),
        Node('Lamp_Lantern_Glass', glass_panes(), pivot=(0.0, LANTERN_Y0, 0.0)),
        Node('Lamp_Bulb', bulb(), pivot=(0.0, LIGHT_Y, 0.0)),
        Node('Lamp_Cap', cap_parts(), pivot=(0.0, 3.112, 0.0)),
    ]
    return nodes


# ================================================================ materials
PAINT = hex_lin('#272D3B')
PAINT_LIGHT = hex_lin('#3A4254')
BARE = hex_lin('#AEB8CC')
RUST = hex_lin('#5B3E2E')


class PaintedIron:
    """Dark pewter-blue satin paint over cast iron. Convex edges are worn
    back to silver metal; crevices collect grime and a faint rust bloom;
    the casting has gentle undulation, orange-peel paint and fine pits."""
    normal_strength = 1.0

    def height(self, P, N, info):
        x, y, z = P
        h = 0.00012 * fbm(x * 55, y * 55, z * 55, 3)
        h += 0.00004 * perlin(x * 300 + 3.3, y * 300, z * 300)     # orange peel
        p = perlin(x * 240 + 7.0, y * 240, z * 240)
        if p > 0.55:
            h -= 0.00010 * min(1.0, (p - 0.55) / 0.15)
        return h

    def shade(self, P, N, K, ao, h, info):
        x, y, z = P
        edge = smoothstep(70.0, 230.0, K)
        wn = fbm(x * 30 + 1.7, y * 30, z * 30, 3)
        wear = clamp(edge * (0.55 + 0.9 * wn) - 0.15)
        # hands and ladders wear the lower base and the ladder bar more
        wear = clamp(wear + 0.25 * edge * (1 - smoothstep(0.3, 1.2, y)))
        # the lantern interior is sheltered: no handling wear behind the glass
        if 2.69 < y < 3.13 and abs(x) < 0.2 and abs(z) < 0.2:
            wear *= 0.12
        cav = smoothstep(-20.0, -140.0, K)
        rn = fbm(x * 14 + 9, y * 14, z * 14, 3)
        rust = clamp(((1.0 - ao) * 1.6 + cav * 0.7 - 0.55) * 1.6 + (rn - 0.1) * 0.8) * 0.65
        mott = fbm(x * 6 + 2, y * 6, z * 6, 3)
        col = mix3(PAINT, PAINT_LIGHT, clamp(0.4 + 0.3 * mott))
        col = mix3(col, RUST, rust * 0.55)
        col = mix3(col, BARE, wear)
        pit = clamp(-h / 0.0001)
        col = mix3(col, hex_lin('#1A1E2A'), pit * 0.4)
        rough = 0.40 + 0.05 * mott + rust * 0.3 - wear * 0.12 + pit * 0.2
        metal = mix_f(0.32 * (1.0 - rust), 1.0, wear)
        if 2.69 < y < 3.13 and abs(x) < 0.2 and abs(z) < 0.2:
            # sheltered lantern parts: matte, slightly sooty paint (a hot bulb
            # 10-20 cm away would otherwise produce hard specular glints)
            rough = max(rough, 0.72); metal *= 0.25
        occ = ao * (1.0 - 0.2 * pit)
        return col, rough, metal, occ


def mix_f(a, b, t):
    return a + (b - a) * t


MATERIALS = {'iron': PaintedIron()}
