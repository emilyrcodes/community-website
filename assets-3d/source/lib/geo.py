"""Small vector / curve toolkit (pure Python, no dependencies).

Vectors are plain tuples (x, y, z). Everything is in metres.
"""
import math

def add(a, b): return (a[0] + b[0], a[1] + b[1], a[2] + b[2])
def sub(a, b): return (a[0] - b[0], a[1] - b[1], a[2] - b[2])
def mul(a, s): return (a[0] * s, a[1] * s, a[2] * s)
def dot(a, b): return a[0] * b[0] + a[1] * b[1] + a[2] * b[2]
def cross(a, b): return (a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0])
def length(a): return math.sqrt(a[0] * a[0] + a[1] * a[1] + a[2] * a[2])
def lerp(a, b, t): return (a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t)

def norm(a):
    l = length(a)
    if l < 1e-20:
        return (0.0, 0.0, 0.0)
    return (a[0] / l, a[1] / l, a[2] / l)

def smoothstep(e0, e1, x):
    if e1 == e0:
        return 0.0 if x < e0 else 1.0
    t = (x - e0) / (e1 - e0)
    t = 0.0 if t < 0 else (1.0 if t > 1 else t)
    return t * t * (3 - 2 * t)

def clamp(x, a=0.0, b=1.0):
    return a if x < a else (b if x > b else x)

def mix(a, b, t):
    return a + (b - a) * t

def mix3(a, b, t):
    return (a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t)

def rot_axis(v, axis, ang):
    """Rodrigues rotation of v around unit axis."""
    c, s = math.cos(ang), math.sin(ang)
    d = dot(axis, v)
    cr = cross(axis, v)
    return (v[0] * c + cr[0] * s + axis[0] * d * (1 - c),
            v[1] * c + cr[1] * s + axis[1] * d * (1 - c),
            v[2] * c + cr[2] * s + axis[2] * d * (1 - c))

def srgb_to_linear(c):
    return c / 12.92 if c <= 0.04045 else ((c + 0.055) / 1.055) ** 2.4

def linear_to_srgb(c):
    c = 0.0 if c < 0 else (1.0 if c > 1 else c)
    return c * 12.92 if c <= 0.0031308 else 1.055 * c ** (1 / 2.4) - 0.055

def hex_lin(h):
    h = h.lstrip('#')
    return tuple(srgb_to_linear(int(h[i:i + 2], 16) / 255.0) for i in (0, 2, 4))

# ---------------------------------------------------------------- curves

def catmull_rom(pts, spacing=0.01, alpha=0.5, closed=False):
    """Centripetal Catmull-Rom spline through pts, resampled to ~spacing."""
    P = list(pts)
    if closed:
        P = [P[-1]] + P + [P[0], P[1]]
    else:
        P = [sub(mul(P[0], 2), P[1])] + P + [sub(mul(P[-1], 2), P[-2])]
    out = []
    for i in range(1, len(P) - 2):
        p0, p1, p2, p3 = P[i - 1], P[i], P[i + 1], P[i + 2]
        def tj(ti, a, b):
            return ti + max(length(sub(b, a)), 1e-9) ** alpha
        t0 = 0.0
        t1 = tj(t0, p0, p1)
        t2 = tj(t1, p1, p2)
        t3 = tj(t2, p2, p3)
        seg_len = length(sub(p2, p1))
        n = max(2, int(math.ceil(seg_len / spacing)))
        for k in range(n):
            t = t1 + (t2 - t1) * k / n
            a1 = add(mul(p0, (t1 - t) / (t1 - t0)), mul(p1, (t - t0) / (t1 - t0)))
            a2 = add(mul(p1, (t2 - t) / (t2 - t1)), mul(p2, (t - t1) / (t2 - t1)))
            a3 = add(mul(p2, (t3 - t) / (t3 - t2)), mul(p3, (t - t2) / (t3 - t2)))
            b1 = add(mul(a1, (t2 - t) / (t2 - t0)), mul(a2, (t - t0) / (t2 - t0)))
            b2 = add(mul(a2, (t3 - t) / (t3 - t1)), mul(a3, (t - t1) / (t3 - t1)))
            out.append(add(mul(b1, (t2 - t) / (t2 - t1)), mul(b2, (t - t1) / (t2 - t1))))
    if not closed:
        out.append(pts[-1])
    return out

def polyline_length(pts):
    return sum(length(sub(pts[i + 1], pts[i])) for i in range(len(pts) - 1))

def resample(pts, spacing):
    """Resample a polyline uniformly by arc length."""
    L = polyline_length(pts)
    n = max(2, int(round(L / spacing)) + 1)
    cum = [0.0]
    for i in range(len(pts) - 1):
        cum.append(cum[-1] + length(sub(pts[i + 1], pts[i])))
    out = []
    j = 0
    for k in range(n):
        s = L * k / (n - 1)
        while j < len(pts) - 2 and cum[j + 1] < s:
            j += 1
        seg = cum[j + 1] - cum[j]
        t = 0.0 if seg < 1e-12 else (s - cum[j]) / seg
        out.append(lerp(pts[j], pts[j + 1], min(max(t, 0.0), 1.0)))
    return out

def scroll2d(start, direction, r0, turn, decay, sense, dtheta=0.12):
    """Logarithmic-spiral scroll in 2D, tangent-continuous with `direction`.

    start: (x, y); direction: unit (dx, dy); r0: starting radius of curvature;
    turn: total turned angle (rad); decay: radius shrink rate per radian;
    sense: +1 turns counter-clockwise, -1 clockwise. Returns list of (x, y)
    excluding the start point.
    """
    x, y = start
    dx, dy = direction
    th = 0.0
    out = []
    while th < turn - 1e-9:
        d = min(dtheta, turn - th)
        r = r0 * math.exp(-decay * (th + d * 0.5))
        ds = r * d
        a = sense * d
        # advance along an arc of angle d (midpoint rule)
        ca, sa = math.cos(a * 0.5), math.sin(a * 0.5)
        mx, my = dx * ca - dy * sa, dx * sa + dy * ca
        x += mx * ds
        y += my * ds
        ca, sa = math.cos(a), math.sin(a)
        dx, dy = dx * ca - dy * sa, dx * sa + dy * ca
        th += d
        out.append((x, y))
    return out

def fillet_polyline2d(pts, radii, segs=4, min_turn=0.0):
    """Round the interior corners of a 2D open polyline with arcs.

    radii[i] is the fillet radius at pts[i] (ends ignored). Returns points.
    """
    out = [pts[0]]
    for i in range(1, len(pts) - 1):
        r = radii[i] if isinstance(radii, (list, tuple)) else radii
        p0, p1, p2 = pts[i - 1], pts[i], pts[i + 1]
        if r <= 0:
            out.append(p1)
            continue
        v1 = (p0[0] - p1[0], p0[1] - p1[1])
        v2 = (p2[0] - p1[0], p2[1] - p1[1])
        l1 = math.hypot(*v1); l2 = math.hypot(*v2)
        v1 = (v1[0] / l1, v1[1] / l1); v2 = (v2[0] / l2, v2[1] / l2)
        cosang = max(-1.0, min(1.0, v1[0] * v2[0] + v1[1] * v2[1]))
        ang = math.acos(cosang)
        if ang > math.pi - min_turn or ang < 1e-3:
            out.append(p1)
            continue
        d = r / math.tan(ang / 2)
        d = min(d, l1 * 0.49, l2 * 0.49)
        r_eff = d * math.tan(ang / 2)
        a = (p1[0] + v1[0] * d, p1[1] + v1[1] * d)
        b = (p1[0] + v2[0] * d, p1[1] + v2[1] * d)
        bis = (v1[0] + v2[0], v1[1] + v2[1])
        bl = math.hypot(*bis)
        bis = (bis[0] / bl, bis[1] / bl)
        hd = r_eff / math.sin(ang / 2)
        c = (p1[0] + bis[0] * hd, p1[1] + bis[1] * hd)
        a0 = math.atan2(a[1] - c[1], a[0] - c[0])
        a1 = math.atan2(b[1] - c[1], b[0] - c[0])
        da = a1 - a0
        while da > math.pi: da -= 2 * math.pi
        while da < -math.pi: da += 2 * math.pi
        for k in range(segs + 1):
            t = a0 + da * k / segs
            out.append((c[0] + math.cos(t) * r_eff, c[1] + math.sin(t) * r_eff))
    out.append(pts[-1])
    return out

def rounded_rect(hw, hh, r, seg=4):
    """Closed CCW rounded rectangle (half-width hw, half-height hh)."""
    r = max(1e-5, min(r, hw - 1e-5, hh - 1e-5))
    pts = []
    corners = [(hw - r, hh - r, 0.0), (-hw + r, hh - r, math.pi / 2),
               (-hw + r, -hh + r, math.pi), (hw - r, -hh + r, 1.5 * math.pi)]
    for cx, cy, a0 in corners:
        for k in range(seg + 1):
            a = a0 + (math.pi / 2) * k / seg
            pts.append((cx + r * math.cos(a), cy + r * math.sin(a)))
    return pts

def superellipse(a, b, n, m):
    """Closed CCW superellipse |x/a|^n + |y/b|^n = 1 with m samples."""
    pts = []
    for i in range(m):
        t = 2 * math.pi * i / m
        c, s = math.cos(t), math.sin(t)
        x = a * math.copysign(abs(c) ** (2.0 / n), c)
        y = b * math.copysign(abs(s) ** (2.0 / n), s)
        pts.append((x, y))
    return pts

def ring_radius_superellipse(theta, n, rot=0.0):
    """Polar radius of a unit superellipse (|x|^n+|y|^n=1) at angle theta."""
    t = theta - rot
    c, s = abs(math.cos(t)), abs(math.sin(t))
    return (c ** n + s ** n) ** (-1.0 / n)

def guard_points(pts, d, closed=True, min_len=0.0):
    """Insert extra points at distance d from both ends of every straight run
    longer than 3*d. Keeps per-vertex curvature (edge-wear masks) tight to the
    real edges instead of smearing across wide flat faces."""
    out = []
    n = len(pts)
    m = n if closed else n - 1
    for i in range(m):
        a = pts[i]; b = pts[(i + 1) % n]
        out.append(a)
        L = math.hypot(b[0] - a[0], b[1] - a[1]) if len(a) == 2 else length(sub(b, a))
        if L > max(3 * d, min_len):
            for t in (d / L, 1 - d / L):
                out.append(tuple(a[k] + (b[k] - a[k]) * t for k in range(len(a))))
    if not closed:
        out.append(pts[-1])
    return out

def place_point(p, o, ex, ey, ez):
    return (o[0] + ex[0] * p[0] + ey[0] * p[1] + ez[0] * p[2],
            o[1] + ex[1] * p[0] + ey[1] * p[1] + ez[1] * p[2],
            o[2] + ex[2] * p[0] + ey[2] * p[1] + ez[2] * p[2])
