"""Bench: geometry -> atlas bake -> textures -> bench/bench.glb"""
import json
import os

import bench as B
from lib.bake import bake
from lib.export import stats
from lib.gltf import GLB
from lib.model import save_atlas, atlas_material, add_nodes


def build(root, atlas=None):
    size = atlas or B.ATLAS
    nodes = B.build_nodes()
    surfaces = [S for n in nodes for S in n.surfaces]
    tris, verts = stats(nodes)
    print('  %d nodes, %d surfaces, %d triangles, %d vertices' % (len(nodes), len(surfaces), tris, verts))
    tex = bake(surfaces, B.MATERIALS, size, vox=0.008, rays=48, maxd=0.30, ground_w=0.6)
    pngs = save_atlas(tex, os.path.join(root, 'textures'), 'bench', )
    g = GLB()
    mi = atlas_material(g, 'Bench_Atlas', pngs, 'bench')
    matindex = {'silver': mi, 'bolt': mi, 'wood': mi}
    add_nodes(g, 'Bench', nodes, matindex, root_extras={
        'units': 'metres', 'up': '+Y', 'front': '+Z', 'pivot': 'centre of footprint on the ground',
        'triangles': tris, 'vertices': verts})
    data = g.to_bytes()
    os.makedirs(os.path.join(root, 'bench'), exist_ok=True)
    path = os.path.join(root, 'bench', 'bench.glb')
    with open(path, 'wb') as f:
        f.write(data)
    print('  wrote bench/bench.glb (%.2f MB)' % (len(data) / 1048576.0))
    return dict(triangles=tris, vertices=verts, bytes=len(data), texel_density=tex['texel_density'])
