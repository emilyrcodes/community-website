#!/usr/bin/env python3
"""Rebuilds every model, texture and package file. Standard library only, same result every time.

    python3 assets-3d/source/build.py              everything
    python3 assets-3d/source/build.py --models     keep the textures already in assets-3d/textures
"""
import os
import sys
import time

HERE = os.path.dirname(os.path.abspath(__file__)); ROOT = os.path.dirname(HERE); SITE = os.path.dirname(ROOT)
sys.path.insert(0, HERE); sys.dont_write_bytecode = True
import textures, lotus, pads, lake, pack  # noqa: E402
from lib.shape import Mesh  # noqa: E402


def main():
    t0 = time.time(); td = os.path.join(ROOT, 'textures'); print('textures')
    if '--models' not in sys.argv:
        for w in ('petal', 'pad', 'bed'):
            textures.make(w, td)
    tex = {k: open(os.path.join(td, k + '.jpg'), 'rb').read() for k in ('petal', 'pad', 'padNormal', 'bed', 'bedNormal')}
    print('models')
    st, put = lake.stones()
    F = [lotus.lotus_open(), lotus.lotus_open(True), lotus.lotus_half(), lotus.lotus_bud(), lotus.seed_pod()]
    P = [p.build() for p in pads.PADS]
    L = [lake.bed(put), st, lake.weeds(put)]
    for M in F + P + L:
        pack.reorder(M)
    pack.write_js(F + P + L, tex, os.path.join(SITE, 'js', 'lake-models.js'), os.path.join(ROOT, 'lake-models.tmp'))
    pack.write_glb('Lotus', [(M, (i * 2.2 - 4.4, 0, 0), 0.55, True) for i, M in enumerate(F)], tex, os.path.join(ROOT, 'lotus.glb'))
    pack.write_glb('LilyPads', [(M, (i * 2.3 - 2.3, 0, 0), 0.5, False) for i, M in enumerate(P)], tex, os.path.join(ROOT, 'pads.glb'))
    pack.write_glb('Lake', [(L[0], (0, 0, 0), 0.9, False), (L[1], (0, 0, 0), 0.7, False), (L[2], (0, 0, 0), 0.71, True)], tex, os.path.join(ROOT, 'lake.glb'))
    print('done in %.0f s' % (time.time() - t0))


if __name__ == '__main__':
    main()
