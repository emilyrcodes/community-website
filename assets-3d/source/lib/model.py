"""Shared helpers: atlas textures -> PNG files + GLB assembly."""
import os
from .png import encode_png
from .gltf import GLB
from .export import surfaces_to_prims


def save_atlas(tex, tex_dir, prefix, log=print):
    """Encode the baked atlas maps to PNG; returns dict name -> png bytes."""
    size = tex['size']
    out = {}
    for key, fname in (('base', 'baseColor'), ('orm', 'occlusionRoughnessMetallic'), ('normal', 'normal')):
        png = encode_png(size, size, 3, tex[key])
        path = os.path.join(tex_dir, '%s_%s_%d.png' % (prefix, fname, size))
        with open(path, 'wb') as f:
            f.write(png)
        out[key] = png
        log('  wrote %s (%.0f KB)' % (os.path.relpath(path, os.path.dirname(tex_dir)), len(png) / 1024))
    return out


def atlas_material(g, name, pngs, prefix, extra=None):
    samp = g.sampler()
    ib = g.image(pngs['base'], prefix + '_baseColor')
    io = g.image(pngs['orm'], prefix + '_occlusionRoughnessMetallic')
    inn = g.image(pngs['normal'], prefix + '_normal')
    tb, to, tn = g.texture(ib, samp), g.texture(io, samp), g.texture(inn, samp)
    m = {'name': name,
         'pbrMetallicRoughness': {'baseColorTexture': {'index': tb}, 'baseColorFactor': [1, 1, 1, 1],
                                  'metallicFactor': 1.0, 'roughnessFactor': 1.0,
                                  'metallicRoughnessTexture': {'index': to}},
         'occlusionTexture': {'index': to, 'strength': 1.0},
         'normalTexture': {'index': tn, 'scale': 1.0}}
    if extra:
        m.update(extra)
    return g.material(m)


def add_nodes(g, root_name, nodes, matindex, root_extras=None, extra_children=()):
    children = []
    for n in nodes:
        mi = g.mesh(n.name, surfaces_to_prims(n.surfaces, n.pivot, matindex))
        nd = {'name': n.name, 'mesh': mi}
        if any(abs(c) > 0 for c in n.pivot):
            nd['translation'] = [round(c, 6) for c in n.pivot]
        if n.extras:
            nd['extras'] = n.extras
        children.append(g.node(nd))
    children += list(extra_children)
    root = {'name': root_name, 'children': children}
    if root_extras:
        root['extras'] = root_extras
    ri = g.node(root)
    g.j['scenes'][0]['nodes'] = [ri]
    g.j['scenes'][0]['name'] = root_name
    return ri
