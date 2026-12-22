"""The lily pad's vein network, in pad space (unit disc in x/z, notch along +x). Shared by texture and geometry."""
import math
import random

PRIMARIES = 19
EDGE = 0.20            # angle of the first and last vein from the notch's axis


def primary_angles():
    return [EDGE + (2 * math.pi - 2 * EDGE) * i / (PRIMARIES - 1) for i in range(PRIMARIES)]


def segments():
    """[(x0, z0, x1, z1, w0, w1)] - tapering vein pieces. Main veins fork twice on the way to the rim."""
    rng = random.Random(3); out = []
    gap = (2 * math.pi - 2 * EDGE) / (PRIMARIES - 1)

    def run(r0, a0, r1, a1, w0, w1, n):
        P = []
        for i in range(n + 1):
            t = i / n; r = r0 + (r1 - r0) * t; a = a0 + (a1 - a0) * (t * (1.6 - 0.6 * t)) + 0.010 * math.sin(math.pi * t) * math.sin(a0 * 9)
            P.append((r * math.cos(a), r * math.sin(a), w0 + (w1 - w0) * t))
        for p, q in zip(P, P[1:]):
            out.append((p[0], p[1], q[0], q[1], p[2], q[2]))

    for a in primary_angles():
        f = rng.uniform(0.46, 0.62); a1 = a + rng.uniform(-0.02, 0.02)
        run(0.0, a, f, a1, 0.0150, 0.0098, 6)
        for s in (-1, 1):
            g = rng.uniform(0.74, 0.86); a2 = a1 + s * gap * rng.uniform(0.17, 0.26)
            run(f, a1, g, a2, 0.0088, 0.0062, 4)
            for q in (-1, 1):
                run(g, a2, rng.uniform(0.95, 0.985), a2 + q * gap * rng.uniform(0.09, 0.15), 0.0056, 0.0030, 3)
        # small side veins that link neighbours
        for r in (0.30, 0.42):
            s = rng.choice((-1, 1)); rr = r * rng.uniform(0.9, 1.15)
            run(rr, a, rr + 0.13, a + s * gap * 0.42, 0.0048, 0.0022, 3)
    return out
