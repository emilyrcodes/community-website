#!/usr/bin/env python3
"""Re-read GLB files and check them against the glTF 2.0 rules we rely on.

    python3 assets-3d/source/validate.py [file.glb ...]   (default: bench, lamp, ground)

Checks: GLB header/magic/version/length, chunk order/types/lengths/padding,
buffer length, bufferView ranges + 4-byte alignment, accessor ranges and
component alignment, POSITION min/max == actual data, index bounds,
unit normals, tangent handedness, finite UVs, COLOR_0 type/normalisation and
range, alphaMode / alphaCutoff, sampler wrap/filter enums, every referenced index
(mesh/material/texture/image/sampler/node/light/scene), PNG / JPEG MIME + signature,
extensions declared in extensionsUsed, node-graph cycles. Also reports
geometric QC: degenerate triangles, triangles whose winding disagrees with
their vertex normals (flipped faces), and open boundary edges after welding
(holes) per node. Exit code 1 on any error.
"""
import json
import math
import os
import struct
import sys

HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.dirname(HERE)
sys.path.insert(0, HERE)
from lib.png import png_info  # noqa: E402
from lib.jpeg import jpeg_info  # noqa: E402

CSIZE = {5120: 1, 5121: 1, 5122: 2, 5123: 2, 5125: 4, 5126: 4}
CFMT = {5120: 'b', 5121: 'B', 5122: 'h', 5123: 'H', 5125: 'I', 5126: 'f'}
NCOMP = {'SCALAR': 1, 'VEC2': 2, 'VEC3': 3, 'VEC4': 4, 'MAT4': 16}
KNOWN_EXT = {'KHR_lights_punctual', 'KHR_materials_emissive_strength', 'KHR_materials_unlit'}


def validate(path):
    errs, warns, info = [], [], {}
    data = open(path, 'rb').read()
    E = errs.append
    magic, ver, total = struct.unpack_from('<III', data, 0)
    if magic != 0x46546C67: E('bad magic')
    if ver != 2: E('version %d != 2' % ver)
    if total != len(data): E('header length %d != file size %d' % (total, len(data)))
    jl, jt = struct.unpack_from('<II', data, 12)
    if jt != 0x4E4F534A: E('first chunk is not JSON')
    if jl % 4: E('JSON chunk length not 4-byte aligned')
    js = json.loads(data[20:20 + jl].decode('utf-8'))
    off = 20 + jl
    bl, bt = struct.unpack_from('<II', data, off)
    if bt != 0x004E4942: E('second chunk is not BIN')
    if bl % 4: E('BIN chunk length not 4-byte aligned')
    if off + 8 + bl != len(data): E('chunk lengths do not add up to file size')
    BIN = data[off + 8:off + 8 + bl]
    if js.get('asset', {}).get('version') != '2.0': E('asset.version != 2.0')
    if len(js.get('buffers', [])) != 1 or 'uri' in js['buffers'][0]: E('expected one embedded buffer')
    if js['buffers'][0]['byteLength'] > bl: E('buffer.byteLength exceeds BIN chunk')
    # extensions
    used = set(js.get('extensionsUsed', []))
    found = set(js.get('extensions', {}).keys())
    for coll in ('materials', 'nodes'):
        for o in js.get(coll, []):
            found |= set(o.get('extensions', {}).keys())
    if found - used: E('extensions used but not declared: %s' % sorted(found - used))
    if used - KNOWN_EXT: warns.append('unknown extensions declared: %s' % sorted(used - KNOWN_EXT))
    if js.get('extensionsRequired'): warns.append('extensionsRequired: %s' % js['extensionsRequired'])
    # bufferViews
    BV = js['bufferViews']
    for i, v in enumerate(BV):
        o = v.get('byteOffset', 0)
        if o % 4: E('bufferView %d offset not 4-byte aligned' % i)
        if o + v['byteLength'] > js['buffers'][0]['byteLength']: E('bufferView %d out of range' % i)
        if v.get('target') not in (None, 34962, 34963): E('bufferView %d bad target' % i)
    # accessors
    def read_acc(i):
        a = js['accessors'][i]
        v = BV[a['bufferView']]
        n = NCOMP[a['type']]; cs = CSIZE[a['componentType']]
        stride = v.get('byteStride', n * cs)
        o = v.get('byteOffset', 0) + a.get('byteOffset', 0)
        if o % cs: E('accessor %d not aligned to component size' % i)
        need = a.get('byteOffset', 0) + stride * (a['count'] - 1) + n * cs
        if need > v['byteLength']: E('accessor %d exceeds its bufferView' % i)
        vals = struct.unpack_from('<%d%s' % (a['count'] * n, CFMT[a['componentType']]), BIN, o)
        return [vals[k * n:(k + 1) * n] for k in range(a['count'])]
    for i, a in enumerate(js['accessors']):
        if a['bufferView'] >= len(BV): E('accessor %d bad bufferView' % i)
        if a['componentType'] not in CSIZE: E('accessor %d bad componentType' % i)
    # images / textures / samplers / materials
    for i, im in enumerate(js.get('images', [])):
        mime = im.get('mimeType')
        if mime not in ('image/png', 'image/jpeg'): E('image %d mimeType %s' % (i, mime))
        v = BV[im['bufferView']]
        blob = BIN[v.get('byteOffset', 0):v.get('byteOffset', 0) + v['byteLength']]
        try:
            if mime == 'image/jpeg':
                w, h, n = jpeg_info(blob); kind = 'JPEG %s' % {1: 'grey', 3: 'YCbCr'}.get(n, n)
            else:
                w, h, bd, ct = png_info(blob); kind = {2: 'RGB', 6: 'RGBA'}.get(ct, ct)
            info.setdefault('images', []).append('%s %dx%d %s %.0f KB' % (im.get('name'), w, h, kind, len(blob) / 1024))
        except ValueError as e:
            E('image %d: %s' % (i, e))
    for i, sm in enumerate(js.get('samplers', [])):
        if sm.get('wrapS', 10497) not in (33071, 33648, 10497) or sm.get('wrapT', 10497) not in (33071, 33648, 10497):
            E('sampler %d bad wrap' % i)
        if sm.get('minFilter', 9987) not in (9728, 9729, 9984, 9985, 9986, 9987): E('sampler %d bad minFilter' % i)
    for i, m in enumerate(js.get('materials', [])):
        am = m.get('alphaMode', 'OPAQUE')
        if am not in ('OPAQUE', 'MASK', 'BLEND'): E('material %d alphaMode %s' % (i, am))
        if 'alphaCutoff' in m and am != 'MASK': E('material %d alphaCutoff without MASK' % i)
    for i, t in enumerate(js.get('textures', [])):
        if t['source'] >= len(js.get('images', [])): E('texture %d bad image' % i)
        if 'sampler' in t and t['sampler'] >= len(js.get('samplers', [])): E('texture %d bad sampler' % i)
    ntex = len(js.get('textures', []))
    for i, m in enumerate(js.get('materials', [])):
        refs = []
        pb = m.get('pbrMetallicRoughness', {})
        for k in ('baseColorTexture', 'metallicRoughnessTexture'):
            if k in pb: refs.append(pb[k]['index'])
        for k in ('normalTexture', 'occlusionTexture', 'emissiveTexture'):
            if k in m: refs.append(m[k]['index'])
        for r in refs:
            if r >= ntex: E('material %d references missing texture %d' % (i, r))
    # meshes + geometric QC
    tri_total = vert_total = 0
    mesh_qc = {}
    for mi, me in enumerate(js['meshes']):
        q = mesh_qc.setdefault(mi, dict(degenerate=0, flipped=0, boundary=0, tris=0))
        for p in me['primitives']:
            at = p['attributes']
            if p.get('material', 0) >= len(js.get('materials', [])): E('mesh %d bad material' % mi)
            counts = {k: js['accessors'][v]['count'] for k, v in at.items()}
            if len(set(counts.values())) != 1: E('mesh %d attribute counts differ %s' % (mi, counts))
            pos = read_acc(at['POSITION'])
            a = js['accessors'][at['POSITION']]
            f32 = lambda x: struct.unpack('<f', struct.pack('<f', x))[0]
            mn = [min(p_[k] for p_ in pos) for k in range(3)]
            mx = [max(p_[k] for p_ in pos) for k in range(3)]
            if any(abs(f32(a['min'][k]) - mn[k]) > 1e-7 or abs(f32(a['max'][k]) - mx[k]) > 1e-7 for k in range(3)):
                E('mesh %d POSITION min/max do not match data' % mi)
            nrm = read_acc(at['NORMAL'])
            bad = sum(1 for n in nrm if abs(math.sqrt(sum(c * c for c in n)) - 1) > 1e-3)
            if bad: E('mesh %d: %d non-unit normals' % (mi, bad))
            if 'TANGENT' in at:
                tan = read_acc(at['TANGENT'])
                bad = sum(1 for t in tan if t[3] not in (1.0, -1.0) or abs(math.sqrt(sum(c * c for c in t[:3])) - 1) > 1e-3)
                if bad: E('mesh %d: %d invalid tangents' % (mi, bad))
            if 'COLOR_0' in at:
                ca = js['accessors'][at['COLOR_0']]
                if ca['type'] not in ('VEC3', 'VEC4'): E('mesh %d COLOR_0 type %s' % (mi, ca['type']))
                if ca['componentType'] == 5126:
                    cols = read_acc(at['COLOR_0'])
                    if any(c < 0 or c > 1 for t in cols for c in t): E('mesh %d COLOR_0 outside [0,1]' % mi)
                elif ca['componentType'] in (5121, 5123):
                    if not ca.get('normalized'): E('mesh %d COLOR_0 integer but not normalized' % mi)
                else:
                    E('mesh %d COLOR_0 componentType %d' % (mi, ca['componentType']))
            if 'TEXCOORD_0' in at:
                ua = js['accessors'][at['TEXCOORD_0']]
                if ua['componentType'] != 5126 and not (ua['componentType'] in (5121, 5123) and ua.get('normalized')):
                    E('mesh %d TEXCOORD_0 must be FLOAT or a normalized unsigned integer' % mi)
                uv = read_acc(at['TEXCOORD_0'])
                if any(not math.isfinite(c) for t in uv for c in t): E('mesh %d non-finite UVs' % mi)
            idx = [i[0] for i in read_acc(p['indices'])]
            if len(idx) % 3: E('mesh %d index count not multiple of 3' % mi)
            if max(idx) >= len(pos): E('mesh %d index out of range' % mi)
            tri_total += len(idx) // 3; vert_total += len(pos)
            q['tris'] += len(idx) // 3
            # welded edges for hole detection
            weld = {}
            wid = []
            for P in pos:
                k = (round(P[0] * 2e4), round(P[1] * 2e4), round(P[2] * 2e4))
                wid.append(weld.setdefault(k, len(weld)))
            edges = {}
            for t in range(0, len(idx), 3):
                a_, b_, c_ = idx[t], idx[t + 1], idx[t + 2]
                A, B, C = pos[a_], pos[b_], pos[c_]
                e1 = [B[k] - A[k] for k in range(3)]; e2 = [C[k] - A[k] for k in range(3)]
                fn = (e1[1] * e2[2] - e1[2] * e2[1], e1[2] * e2[0] - e1[0] * e2[2], e1[0] * e2[1] - e1[1] * e2[0])
                ar = math.sqrt(sum(c * c for c in fn))
                if ar < 1e-12:
                    q['degenerate'] += 1; continue
                vn = [nrm[a_][k] + nrm[b_][k] + nrm[c_][k] for k in range(3)]
                if sum(fn[k] * vn[k] for k in range(3)) < 0:
                    q['flipped'] += 1
                for u, v in ((a_, b_), (b_, c_), (c_, a_)):
                    e = (min(wid[u], wid[v]), max(wid[u], wid[v]))
                    edges[e] = edges.get(e, 0) + 1
            q['boundary'] += sum(1 for c in edges.values() if c == 1)
    # nodes / scene graph
    nodes = js['nodes']
    lights = js.get('extensions', {}).get('KHR_lights_punctual', {}).get('lights', [])
    seen = set()
    def walk(i, depth, T):
        if i in seen: E('node %d visited twice (cycle or shared child)' % i); return
        seen.add(i)
        n = nodes[i]
        t = n.get('translation', [0, 0, 0])
        T = [T[k] + t[k] for k in range(3)]
        if 'mesh' in n:
            if n['mesh'] >= len(js['meshes']): E('node %d bad mesh' % i)
            q = mesh_qc[n['mesh']]
            info.setdefault('nodes', []).append('%s%s  tris=%d  flipped=%d degenerate=%d open_edges=%d' % (
                '  ' * depth, n.get('name'), q['tris'], q['flipped'], q['degenerate'], q['boundary']))
            for p in js['meshes'][n['mesh']]['primitives']:
                a = js['accessors'][p['attributes']['POSITION']]
                for k in range(3):
                    bb_min[k] = min(bb_min[k], a['min'][k] + T[k]); bb_max[k] = max(bb_max[k], a['max'][k] + T[k])
        else:
            info.setdefault('nodes', []).append('%s%s%s' % ('  ' * depth, n.get('name'),
                                                          '  [KHR light]' if 'extensions' in n else ''))
        le = n.get('extensions', {}).get('KHR_lights_punctual')
        if le and le['light'] >= len(lights): E('node %d bad light' % i)
        for c in n.get('children', []):
            if c >= len(nodes): E('node %d bad child' % i)
            else: walk(c, depth + 1, T)
    bb_min = [1e9] * 3; bb_max = [-1e9] * 3
    for r in js['scenes'][js.get('scene', 0)]['nodes']:
        walk(r, 0, [0, 0, 0])
    if len(js['scenes'][0]['nodes']) != 1: warns.append('scene has %d root nodes' % len(js['scenes'][0]['nodes']))
    info['triangles'] = tri_total; info['vertices'] = vert_total
    info['bbox'] = 'x %.3f..%.3f  y %.3f..%.3f  z %.3f..%.3f m' % (bb_min[0], bb_max[0], bb_min[1], bb_max[1], bb_min[2], bb_max[2])
    info['size'] = 'W %.3f  H %.3f  D %.3f m' % (bb_max[0] - bb_min[0], bb_max[1] - bb_min[1], bb_max[2] - bb_min[2])
    info['file'] = '%.2f MB (JSON %d B, BIN %.2f MB)' % (len(data) / 1048576, jl, bl / 1048576)
    info['materials'] = [m['name'] for m in js['materials']]
    info['extensions'] = sorted(used)
    total_flip = sum(q['flipped'] for q in mesh_qc.values())
    total_deg = sum(q['degenerate'] for q in mesh_qc.values())
    if total_flip: E('%d triangles wind against their vertex normals' % total_flip)
    if total_deg: E('%d degenerate triangles' % total_deg)
    return errs, warns, info


def main(argv):
    files = argv or [os.path.join(ROOT, n, n + '.glb') for n in ('bench', 'lamp', 'ground')]
    ok = True
    for f in files:
        errs, warns, info = validate(f)
        print('== %s' % os.path.relpath(f, ROOT))
        for k in ('file', 'triangles', 'vertices', 'bbox', 'size', 'materials', 'extensions'):
            print('  %-11s %s' % (k, info[k]))
        print('  images:'); [print('    ' + s) for s in info.get('images', [])]
        print('  node tree:'); [print('    ' + s) for s in info.get('nodes', [])]
        for w in warns: print('  WARNING', w)
        for e in errs: print('  ERROR', e)
        print('  RESULT: %s' % ('PASS' if not errs else 'FAIL (%d errors)' % len(errs)))
        ok = ok and not errs
    sys.exit(0 if ok else 1)


if __name__ == '__main__':
    main(sys.argv[1:])
