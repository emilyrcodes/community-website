"""Baseline JPEG encoder (standard library only) for large photographic textures.

glTF 2.0 allows image/png and image/jpeg. The lunar ground uses one unique (non-tiling)
texture full of grain, which PNG cannot compress; JPEG keeps it around a tenth of the size.

Grey (ch=1) or RGB (ch=3) -> YCbCr, chroma 4:4:4 or 4:2:0. One restart interval per MCU row,
so the rows are independent and are encoded in parallel.
"""
import math
import multiprocessing as mp
import struct

_ZZ = [0, 1, 8, 16, 9, 2, 3, 10, 17, 24, 32, 25, 18, 11, 4, 5, 12, 19, 26, 33, 40, 48, 41, 34, 27, 20, 13, 6, 7, 14, 21,
       28, 35, 42, 49, 56, 57, 50, 43, 36, 29, 22, 15, 23, 30, 37, 44, 51, 58, 59, 52, 45, 38, 31, 39, 46, 53, 60, 61,
       54, 47, 55, 62, 63]
_QL = [16, 11, 10, 16, 24, 40, 51, 61, 12, 12, 14, 19, 26, 58, 60, 55, 14, 13, 16, 24, 40, 57, 69, 56, 14, 17, 22, 29,
       51, 87, 80, 62, 18, 22, 37, 56, 68, 109, 103, 77, 24, 35, 55, 64, 81, 104, 113, 92, 49, 64, 78, 87, 103, 121,
       120, 101, 72, 92, 95, 98, 112, 100, 103, 99]
_QC = [17, 18, 24, 47, 99, 99, 99, 99, 18, 21, 26, 66, 99, 99, 99, 99, 24, 26, 56, 99, 99, 99, 99, 99, 47, 66] + [99] * 38
_DCL = ([0, 1, 5, 1, 1, 1, 1, 1, 1, 0, 0, 0, 0, 0, 0, 0], list(range(12)))
_DCC = ([0, 3, 1, 1, 1, 1, 1, 1, 1, 1, 1, 0, 0, 0, 0, 0], list(range(12)))
_ACL = ([0, 2, 1, 3, 3, 2, 4, 3, 5, 5, 4, 4, 0, 0, 1, 125], bytes.fromhex(
    '01020300041105122131410613516107227114328191a1082342b1c11552d1f02433627282090a161718191a25262728292a3435363738'
    '393a434445464748494a535455565758595a636465666768696a737475767778797a838485868788898a92939495969798999aa2a3a4a5'
    'a6a7a8a9aab2b3b4b5b6b7b8b9bac2c3c4c5c6c7c8c9cad2d3d4d5d6d7d8d9dae1e2e3e4e5e6e7e8e9eaf1f2f3f4f5f6f7f8f9fa'))
_ACC = ([0, 2, 1, 2, 4, 4, 3, 4, 7, 5, 4, 4, 0, 1, 2, 119], bytes.fromhex(
    '0001020311040521310612415107617113223281081442 91a1b1c109233352f0156272d10a162434e125f11718191a262728292a353637'
    '38393a434445464748494a535455565758595a636465666768696a737475767778797a82838485868788898a92939495969798999aa2a3'
    'a4a5a6a7a8a9aab2b3b4b5b6b7b8b9bac2c3c4c5c6c7c8c9cad2d3d4d5d6d7d8d9dae2e3e4e5e6e7e8e9eaf2f3f4f5f6f7f8f9fa'.replace(' ', '')))


def _codes(spec):
    out, code, k = {}, 0, 0
    for ln, n in enumerate(spec[0], 1):
        for _ in range(n):
            out[spec[1][k]] = (code, ln); code += 1; k += 1
        code <<= 1
    return out


def _qtable(base, q):
    s = 5000 / q if q < 50 else 200 - 2 * q
    return [max(1, min(255, int((b * s + 50) / 100))) for b in base]


_C = [math.cos(k * math.pi / 16) for k in range(8)]
_S = [1 / math.sqrt(8)] + [0.5] * 7


def _dct1(v):
    a, b, c, d, e, f, g, h = v
    s0, s1, s2, s3 = a + h, b + g, c + f, d + e
    d0, d1, d2, d3 = a - h, b - g, c - f, d - e
    t0, t1, t2, t3 = s0 + s3, s1 + s2, s0 - s3, s1 - s2
    _, c1, c2, c3, c4, c5, c6, c7 = _C
    return (0.35355339059327373 * (t0 + t1), 0.5 * (c1 * d0 + c3 * d1 + c5 * d2 + c7 * d3),
            0.5 * (c2 * t2 + c6 * t3), 0.5 * (c3 * d0 - c7 * d1 - c1 * d2 - c5 * d3),
            0.5 * c4 * (t0 - t1), 0.5 * (c5 * d0 - c1 * d1 + c7 * d2 + c3 * d3),
            0.5 * (c6 * t2 - c2 * t3), 0.5 * (c7 * d0 - c5 * d1 + c3 * d2 - c1 * d3))


_JOB = None


def _plane_row(planes, w, h, ch, data, y0, n, sub_):
    """Planes (Y, Cb, Cr) for MCU row starting at y0, edge-replicated; lists of rows of floats."""
    pw = (w + n - 1) // n * n
    Y, B, R = [], [], []
    for yy in range(y0, y0 + n):
        y = min(yy, h - 1)
        if ch == 1:
            r = [v - 128.0 for v in data[y * w:(y + 1) * w]]
            r += [r[-1]] * (pw - w)
            Y.append(r); continue
        row = data[y * w * 3:(y + 1) * w * 3]
        r, g, b = row[0::3], row[1::3], row[2::3]
        ly = [0.299 * p + 0.587 * q + 0.114 * s - 128.0 for p, q, s in zip(r, g, b)]
        lb = [-0.168736 * p - 0.331264 * q + 0.5 * s for p, q, s in zip(r, g, b)]
        lr = [0.5 * p - 0.418688 * q - 0.081312 * s for p, q, s in zip(r, g, b)]
        for L in (ly, lb, lr):
            L += [L[-1]] * (pw - w)
        Y.append(ly); B.append(lb); R.append(lr)
    if ch == 3 and sub_:
        def half(P):
            return [[(P[j][i] + P[j][i + 1] + P[j + 1][i] + P[j + 1][i + 1]) * 0.25 for i in range(0, pw, 2)]
                    for j in range(0, n, 2)]
        B, R = half(B), half(R)
    return pw, Y, B, R


def _encode_row(y0):
    w, h, ch, data, ql, qc, sub_ = _JOB
    dl, al, dc_, ac_ = _codes(_DCL), _codes(_ACL), _codes(_DCC), _codes(_ACC)
    n = 16 if (ch == 3 and sub_) else 8
    pw, Y, B, R = _plane_row(None, w, h, ch, data, y0, n, sub_)
    acc, nb = 0, 0
    out = bytearray()
    pred = [0, 0, 0]

    def block(P, by, bx, q, ci, dct, act):
        nonlocal acc, nb
        rows = [_dct1(P[by + k][bx:bx + 8]) for k in range(8)]
        cols = [_dct1(c) for c in zip(*rows)]      # cols[u][v]
        z = [0] * 64
        last = 0
        for k in range(64):
            p = _ZZ[k]
            v = cols[p & 7][p >> 3] / q[p]
            iv = int(v + 0.5) if v >= 0 else -int(0.5 - v)
            if iv:
                z[k] = iv; last = k
        diff = z[0] - pred[ci]; pred[ci] = z[0]
        s = abs(diff).bit_length()
        c, l = dct[s]
        acc = (acc << l) | c; nb += l
        if s:
            acc = (acc << s) | (diff if diff > 0 else diff + (1 << s) - 1); nb += s
        run = 0
        for k in range(1, last + 1):
            v = z[k]
            if v == 0:
                run += 1; continue
            while run > 15:
                c, l = act[0xF0]; acc = (acc << l) | c; nb += l; run -= 16
            s = abs(v).bit_length()
            c, l = act[(run << 4) | s]
            acc = (((acc << l) | c) << s) | (v if v > 0 else v + (1 << s) - 1); nb += l + s
            run = 0
        if last < 63:
            c, l = act[0]; acc = (acc << l) | c; nb += l
        while nb >= 8:
            b = (acc >> (nb - 8)) & 255
            out.append(b)
            if b == 255:
                out.append(0)
            nb -= 8
        acc &= (1 << nb) - 1

    for mx in range(0, pw, n):
        if n == 16:
            for by in (0, 8):
                for bx in (0, 8):
                    block(Y, by, mx + bx, ql, 0, dl, al)
            block(B, 0, mx // 2, qc, 1, dc_, ac_); block(R, 0, mx // 2, qc, 2, dc_, ac_)
        else:
            block(Y, 0, mx, ql, 0, dl, al)
            if ch == 3:
                block(B, 0, mx, qc, 1, dc_, ac_); block(R, 0, mx, qc, 2, dc_, ac_)
    if nb:
        b = ((acc << (8 - nb)) | ((1 << (8 - nb)) - 1)) & 255
        out.append(b)
        if b == 255:
            out.append(0)
    return bytes(out)


def encode_jpeg(w, h, ch, data, quality=85, subsample=True, flat_chroma_q=False, procs=6):
    """flat_chroma_q=True quantises chroma like luma (use for normal maps, whose 'colour' is signal)."""
    global _JOB
    ql = _qtable(_QL, quality)
    qc = ql if flat_chroma_q else _qtable(_QC, quality)
    sub_ = subsample and ch == 3
    _JOB = (w, h, ch, data, ql, qc, sub_)
    n = 16 if sub_ else 8
    with mp.get_context('fork').Pool(procs) as pool:
        segs = pool.map(_encode_row, range(0, h, n), chunksize=2)
    seg = lambda m, d: struct.pack('>BBH', 255, m, len(d) + 2) + d
    o = b'\xff\xd8' + seg(0xE0, b'JFIF\0\x01\x01\0\0\x01\0\x01\0\0')
    o += seg(0xDB, b'\0' + bytes(ql[p] for p in _ZZ))
    if ch == 3:
        o += seg(0xDB, b'\1' + bytes(qc[p] for p in _ZZ))
    comps = [(1, 0x22 if sub_ else 0x11, 0)] + ([(2, 0x11, 1), (3, 0x11, 1)] if ch == 3 else [])
    o += seg(0xC0, struct.pack('>BHHB', 8, h, w, len(comps)) + b''.join(bytes(c) for c in comps))
    for tag, spec in ((0x00, _DCL), (0x10, _ACL)) + (((0x01, _DCC), (0x11, _ACC)) if ch == 3 else ()):
        o += seg(0xC4, bytes([tag]) + bytes(spec[0]) + bytes(spec[1]))
    o += seg(0xDD, struct.pack('>H', (w + n - 1) // n))
    o += seg(0xDA, bytes([len(comps)]) + b''.join(bytes([c[0], 0x11 if c[2] else 0]) for c in comps) + b'\0\x3f\0')
    for k, s in enumerate(segs):
        o += s
        if k + 1 < len(segs):
            o += bytes([255, 0xD0 + k % 8])
    return o + b'\xff\xd9'


def jpeg_info(blob):
    """(width, height, components) or raise ValueError."""
    if blob[:3] != b'\xff\xd8\xff' or blob[-2:] != b'\xff\xd9':
        raise ValueError('not a complete JPEG')
    p = 2
    while p < len(blob):
        if blob[p] != 255:
            raise ValueError('bad JPEG marker')
        m, ln = blob[p + 1], struct.unpack('>H', blob[p + 2:p + 4])[0]
        if m == 0xC0:
            _, h, w, n = struct.unpack('>BHHB', blob[p + 4:p + 10])
            return w, h, n
        if m == 0xDA:
            break
        p += 2 + ln
    raise ValueError('no baseline frame header')
