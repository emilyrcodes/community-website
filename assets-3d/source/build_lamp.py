"""Lamp: geometry -> atlas bake -> glass textures -> lamp/lamp.glb"""
import math
import os

import lamp as L
from lib.bake import bake
from lib.export import stats
from lib.geo import linear_to_srgb, hex_lin, smoothstep, clamp
from lib.gltf import GLB
from lib.mesh import compute_tangents
from lib.model import save_atlas, atlas_material, add_nodes
from lib.noise import perlin, fbm
from lib.png import encode_png

GLASS_TEX = 256


def glass_textures(size):
    """Antique lantern glass: warm tint, slightly denser/grimier towards the
    frame, faint seeds; gentle 'wavy glass' normal map. Tileable in neither
    direction (each pane is UV 0..1)."""
    base = bytearray(size * size * 4)
    nrm = bytearray(size * size * 3)
    tint = (0xFF, 0xD9, 0xB4)
    h = [[0.0] * (size + 1) for _ in range(size + 1)]
    for y in range(size + 1):
        for x in range(size + 1):
            u, v = x / size, y / size
            h[y][x] = 0.6 * fbm(u * 3.0, v * 7.0, 0.5, 3) + 0.15 * perlin(u * 22, v * 30, 2.0)
    for y in range(size):
        for x in range(size):
            u, v = (x + 0.5) / size, (y + 0.5) / size
            e = min(u, 1 - u, v, 1 - v)
            grime = 1.0 - smoothstep(0.0, 0.10, e)
            low = smoothstep(0.65, 1.0, v)             # dust settles at the bottom
            seed = 1.0 if perlin(u * 90, v * 90, 7.0) > 0.62 else 0.0
            # glow of the bulb seen through the pane (bulb sits ~60% down the pane)
            gd = math.hypot((u - 0.5) * 1.3, (v - 0.60) * 1.0)
            glow = math.exp(-gd * gd * 7.0)
            a = 0.34 + 0.22 * grime + 0.08 * low + 0.05 * fbm(u * 6, v * 6, 3.0, 2) + 0.10 * seed + 0.22 * glow
            dark = (0.80 + 0.20 * glow) * (1.0 - 0.35 * grime - 0.12 * low)
            i = (y * size + x) * 4
            base[i] = int(tint[0] * dark); base[i + 1] = int(tint[1] * dark); base[i + 2] = int(tint[2] * dark)
            base[i + 3] = int(clamp(a) * 255)
            dx = (h[y][x + 1] - h[y][x]) * 2.2
            dy = (h[y][x] - h[y + 1][x]) * 2.2     # +Y (green) = image up
            l = math.sqrt(dx * dx + dy * dy + 1)
            j = (y * size + x) * 3
            nrm[j] = int((-dx / l * 0.5 + 0.5) * 255); nrm[j + 1] = int((-dy / l * 0.5 + 0.5) * 255)
            nrm[j + 2] = int((1 / l * 0.5 + 0.5) * 255)
    return encode_png(size, size, 4, base), encode_png(size, size, 3, nrm)


def build(root, atlas=None):
    size = atlas or L.ATLAS
    nodes = L.build_nodes()
    surfaces = [S for n in nodes for S in n.surfaces]
    tris, verts = stats(nodes)
    print('  %d nodes, %d surfaces, %d triangles, %d vertices' % (len(nodes), len(surfaces), tris, verts))
    atlas_surfs = [S for S in surfaces if S.mat in L.MATERIALS]
    opaque = [S for S in surfaces if S.mat != 'glass']
    tex = bake(atlas_surfs, L.MATERIALS, size, ao_surfaces=opaque, vox=0.008, rays=48, maxd=0.30, ground_w=0.6)
    for S in surfaces:
        if S.mat not in L.MATERIALS:
            compute_tangents(S)
    tex_dir = os.path.join(root, 'textures')
    pngs = save_atlas(tex, tex_dir, 'lamp')
    gbase, gnrm = glass_textures(GLASS_TEX)
    for name, data in (('lamp_glass_baseColorAlpha_%d.png' % GLASS_TEX, gbase), ('lamp_glass_normal_%d.png' % GLASS_TEX, gnrm)):
        with open(os.path.join(tex_dir, name), 'wb') as f:
            f.write(data)
        print('  wrote textures/%s (%.0f KB)' % (name, len(data) / 1024))
    g = GLB()
    iron = atlas_material(g, 'Lamp_Iron_Atlas', pngs, 'lamp')
    samp = g.sampler()
    tgb = g.texture(g.image(gbase, 'lamp_glass_baseColorAlpha'), samp)
    tgn = g.texture(g.image(gnrm, 'lamp_glass_normal'), samp)
    glass_emis = list(hex_lin('#FFD9B4'))
    # Glass is UNLIT (KHR_materials_unlit): a lit lantern's panes read as warm,
    # self-glowing glass, and an unlit material cannot be blown out by the point
    # light that sits 0.12-0.19 m behind it (any lit material would be).
    glass = g.material({
        'name': 'Lamp_Glass', 'alphaMode': 'BLEND', 'doubleSided': True,
        'pbrMetallicRoughness': {'baseColorFactor': [1, 1, 1, 1], 'baseColorTexture': {'index': tgb},
                                 'metallicFactor': 0.0, 'roughnessFactor': 0.14},
        'normalTexture': {'index': tgn, 'scale': 0.7},
        'extensions': {'KHR_materials_unlit': {}}})
    bulb = g.material({
        'name': 'Lamp_Bulb_Emissive',
        'pbrMetallicRoughness': {'baseColorFactor': [1.0, 0.96, 0.88, 1.0], 'metallicFactor': 0.0,
                                 'roughnessFactor': 0.45},
        'emissiveFactor': [round(c, 4) for c in hex_lin('#FFF1CF')],
        'extensions': {'KHR_materials_emissive_strength': {'emissiveStrength': 6.0}}})
    matindex = {'iron': iron, 'glass': glass, 'bulb': bulb}
    li = g.light({'name': 'Lamp_Light', 'type': 'point', 'color': list(L.LIGHT_COLOR),
                  'intensity': L.LIGHT_CANDELA, 'range': L.LIGHT_RANGE})
    light_node = g.node({'name': 'Lamp_Light', 'translation': [0.0, L.LIGHT_Y, 0.0],
                         'extensions': {'KHR_lights_punctual': {'light': li}},
                         'extras': {'animatable': True, 'note': 'warm point light at the bulb centre'}})
    add_nodes(g, 'Lamp', nodes, matindex, root_extras={
        'units': 'metres', 'up': '+Y', 'front': '+Z', 'pivot': 'centre of the base on the ground',
        'triangles': tris, 'vertices': verts}, extra_children=[light_node])
    data = g.to_bytes()
    os.makedirs(os.path.join(root, 'lamp'), exist_ok=True)
    with open(os.path.join(root, 'lamp', 'lamp.glb'), 'wb') as f:
        f.write(data)
    print('  wrote lamp/lamp.glb (%.2f MB)' % (len(data) / 1048576.0))
    return dict(triangles=tris, vertices=verts, bytes=len(data), texel_density=tex['texel_density'])
