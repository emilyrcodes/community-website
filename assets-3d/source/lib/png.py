"""Minimal PNG encoder / header reader (zlib + struct only)."""
import struct
import zlib


def _chunk(tag, data):
    c = struct.pack('>I', len(data)) + tag + data
    return c + struct.pack('>I', zlib.crc32(tag + data) & 0xffffffff)


def encode_png(w, h, ch, data, level=9):
    """data: bytes/bytearray of length w*h*ch (row-major, top row first).
    ch: 1 (grey), 2 (grey+alpha), 3 (RGB) or 4 (RGBA). Uses Paeth filtering."""
    ctype = {1: 0, 2: 4, 3: 2, 4: 6}[ch]
    stride = w * ch
    raw = bytearray()
    prev = bytearray(stride)
    for y in range(h):
        row = data[y * stride:(y + 1) * stride]
        out = bytearray(stride)
        if y == 0:
            # Sub filter
            for i in range(stride):
                a = row[i - ch] if i >= ch else 0
                out[i] = (row[i] - a) & 255
            raw.append(1)
        else:
            for i in range(stride):
                a = row[i - ch] if i >= ch else 0
                b = prev[i]
                c = prev[i - ch] if i >= ch else 0
                p = a + b - c
                pa = p - a if p > a else a - p
                pb = p - b if p > b else b - p
                pc = p - c if p > c else c - p
                pr = a if (pa <= pb and pa <= pc) else (b if pb <= pc else c)
                out[i] = (row[i] - pr) & 255
            raw.append(4)
        raw += out
        prev = row
    ihdr = struct.pack('>IIBBBBB', w, h, 8, ctype, 0, 0, 0)
    return (b'\x89PNG\r\n\x1a\n' + _chunk(b'IHDR', ihdr) +
            _chunk(b'IDAT', zlib.compress(bytes(raw), level)) + _chunk(b'IEND', b''))


def png_info(blob):
    """Return (width, height, bit_depth, color_type) or raise ValueError."""
    if blob[:8] != b'\x89PNG\r\n\x1a\n':
        raise ValueError('not a PNG')
    if blob[12:16] != b'IHDR':
        raise ValueError('missing IHDR')
    w, h, bd, ct = struct.unpack('>IIBB', blob[16:26])
    return w, h, bd, ct
