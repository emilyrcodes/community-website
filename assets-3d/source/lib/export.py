"""Turn Nodes/Surfaces into a GLB (one root node, one child node per part)."""
from .gltf import GLB


def surfaces_to_prims(surfaces, pivot, matindex):
    by_mat = {}
    for S in surfaces:
        by_mat.setdefault(matindex[S.mat], []).append(S)
    prims = []
    for mat, group in by_mat.items():
        pos, nrm, tan, uv, idx = [], [], [], [], []
        for S in group:
            base = len(pos)
            pos += [(p[0] - pivot[0], p[1] - pivot[1], p[2] - pivot[2]) for p in S.pos]
            nrm += S.nrm
            tan += S.tan
            uv += S.uv
            for t in S.tris:
                idx += [t[0] + base, t[1] + base, t[2] + base]
        prims.append(dict(pos=pos, nrm=nrm, tan=tan, uv=uv, idx=idx, material=mat))
    return prims


def stats(nodes):
    tris = sum(len(S.tris) for n in nodes for S in n.surfaces)
    verts = sum(len(S.pos) for n in nodes for S in n.surfaces)
    return tris, verts
