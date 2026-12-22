"""Hand-written glTF 2.0 binary (.glb) writer.

Conformance notes:
  * every bufferView starts on a 4-byte boundary; the BIN chunk is padded with
    zeros and the JSON chunk with spaces to multiples of 4 bytes;
  * POSITION accessors carry exact min/max; vertex attributes use FLOAT,
    indices UNSIGNED_SHORT (or UNSIGNED_INT above 65535 vertices);
  * vertex bufferViews have target ARRAY_BUFFER (34962), index views
    ELEMENT_ARRAY_BUFFER (34963); image views have no target;
  * used extensions are listed in extensionsUsed.
"""
import json
import struct

FLOAT, USHORT, UINT = 5126, 5123, 5125
ARRAY_BUFFER, ELEMENT_ARRAY_BUFFER = 34962, 34963


class GLB:
    def __init__(self, generator='assets-3d procedural generator'):
        self.j = {'asset': {'version': '2.0', 'generator': generator},
                  'scene': 0, 'scenes': [{'nodes': []}], 'nodes': [], 'meshes': [],
                  'materials': [], 'accessors': [], 'bufferViews': [], 'buffers': [{}]}
        self.bin = bytearray()
        self.ext_used = set()

    def _align(self):
        while len(self.bin) % 4:
            self.bin.append(0)

    def view(self, data, target=None, stride=None):
        self._align()
        v = {'buffer': 0, 'byteOffset': len(self.bin), 'byteLength': len(data)}
        if target:
            v['target'] = target
        if stride:
            v['byteStride'] = stride
        self.bin += data
        self.j['bufferViews'].append(v)
        return len(self.j['bufferViews']) - 1

    def accessor(self, view, ctype, count, atype, mn=None, mx=None):
        a = {'bufferView': view, 'componentType': ctype, 'count': count, 'type': atype}
        if mn is not None:
            a['min'] = mn; a['max'] = mx
        self.j['accessors'].append(a)
        return len(self.j['accessors']) - 1

    def vec_accessor(self, rows, atype, with_bounds=False):
        n = len(rows[0])
        flat = [c for r in rows for c in r]
        data = struct.pack('<%df' % len(flat), *flat)
        v = self.view(data, ARRAY_BUFFER)
        mn = mx = None
        if with_bounds:
            # bounds of the float32-rounded values, as validators expect
            f32 = struct.unpack('<%df' % len(flat), data)
            mn = [min(f32[i::n]) for i in range(n)]
            mx = [max(f32[i::n]) for i in range(n)]
        return self.accessor(v, FLOAT, len(rows), atype, mn, mx)

    def color_accessor(self, rows):
        """COLOR_0 as normalized UNSIGNED_BYTE VEC4 (linear RGB, alpha 1); 4-byte aligned."""
        data = bytearray()
        for r in rows:
            c = [max(0, min(255, int(round(v * 255.0)))) for v in r[:3]]
            data += bytes(c + [255])
        v = self.view(bytes(data), ARRAY_BUFFER)
        a = {'bufferView': v, 'componentType': 5121, 'normalized': True, 'count': len(rows), 'type': 'VEC4'}
        self.j['accessors'].append(a)
        return len(self.j['accessors']) - 1

    def uv16_accessor(self, rows):
        """TEXCOORD_0 in [0, 1] as normalized UNSIGNED_SHORT VEC2 (core glTF; half the size of FLOAT)."""
        flat = [max(0, min(65535, int(round(c * 65535.0)))) for r in rows for c in r]
        v = self.view(struct.pack('<%dH' % len(flat), *flat), ARRAY_BUFFER)
        self.j['accessors'].append({'bufferView': v, 'componentType': USHORT, 'normalized': True,
                                    'count': len(rows), 'type': 'VEC2'})
        return len(self.j['accessors']) - 1

    def index_accessor(self, idx, nverts):
        if nverts < 65536:
            data = struct.pack('<%dH' % len(idx), *idx); ct = USHORT
        else:
            data = struct.pack('<%dI' % len(idx), *idx); ct = UINT
        v = self.view(data, ELEMENT_ARRAY_BUFFER)
        return self.accessor(v, ct, len(idx), 'SCALAR', [min(idx)], [max(idx)])

    def image(self, data, name, mime='image/png'):
        v = self.view(data)
        self.j.setdefault('images', []).append({'name': name, 'bufferView': v, 'mimeType': mime})
        return len(self.j['images']) - 1

    def sampler(self, wrap=33071):
        self.j.setdefault('samplers', []).append(
            {'magFilter': 9729, 'minFilter': 9987, 'wrapS': wrap, 'wrapT': wrap})
        return len(self.j['samplers']) - 1

    def texture(self, image, sampler, name=None):
        t = {'source': image, 'sampler': sampler}
        if name:
            t['name'] = name
        self.j.setdefault('textures', []).append(t)
        return len(self.j['textures']) - 1

    def material(self, m):
        for k in m.get('extensions', {}):
            self.ext_used.add(k)
        self.j['materials'].append(m)
        return len(self.j['materials']) - 1

    def mesh(self, name, prims):
        """prims: list of dicts with pos, nrm, tan, uv, idx, material."""
        out = []
        for p in prims:
            attrs = {'POSITION': self.vec_accessor(p['pos'], 'VEC3', True),
                     'NORMAL': self.vec_accessor(p['nrm'], 'VEC3')}
            if p.get('tan'):
                attrs['TANGENT'] = self.vec_accessor(p['tan'], 'VEC4')
            if p.get('uv'):
                attrs['TEXCOORD_0'] = self.uv16_accessor(p['uv']) if p.get('uv16') else self.vec_accessor(p['uv'], 'VEC2')
            if p.get('col'):
                attrs['COLOR_0'] = self.color_accessor(p['col'])
            out.append({'attributes': attrs, 'indices': self.index_accessor(p['idx'], len(p['pos'])),
                        'material': p['material'], 'mode': 4})
        self.j['meshes'].append({'name': name, 'primitives': out})
        return len(self.j['meshes']) - 1

    def node(self, n):
        for k in n.get('extensions', {}):
            self.ext_used.add(k)
        self.j['nodes'].append(n)
        return len(self.j['nodes']) - 1

    def light(self, l):
        ext = self.j.setdefault('extensions', {}).setdefault('KHR_lights_punctual', {'lights': []})
        ext['lights'].append(l)
        self.ext_used.add('KHR_lights_punctual')
        return len(ext['lights']) - 1

    def to_bytes(self):
        self._align()
        self.j['buffers'][0]['byteLength'] = len(self.bin)
        if self.ext_used:
            self.j['extensionsUsed'] = sorted(self.ext_used)
        for k in ('images', 'samplers', 'textures'):
            if k in self.j and not self.j[k]:
                del self.j[k]
        js = json.dumps(self.j, separators=(',', ':')).encode('utf-8')
        while len(js) % 4:
            js += b' '
        total = 12 + 8 + len(js) + 8 + len(self.bin)
        out = struct.pack('<III', 0x46546C67, 2, total)
        out += struct.pack('<II', len(js), 0x4E4F534A) + js
        out += struct.pack('<II', len(self.bin), 0x004E4942) + bytes(self.bin)
        return out
