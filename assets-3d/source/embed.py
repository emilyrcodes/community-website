#!/usr/bin/env python3
"""Wrap each GLB in a small script file so the site can load the models when
index.html is opened straight from the folder (file://), where browsers block
fetch(). js/props3d.js uses these only on file://; over http it fetches the GLB.

    python3 assets-3d/source/embed.py      # after build.py

Outputs: ../bench/bench.glb.js, ../lamp/lamp.glb.js, ../ground/ground.glb.js
    python3 assets-3d/source/embed.py ground   # just one
"""
import base64
import os

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))


NAMES = ('bench', 'lamp', 'ground')


def main(names=None):
    for name in (names or NAMES):
        src = os.path.join(ROOT, name, name + '.glb')
        dst = src + '.js'
        data = base64.b64encode(open(src, 'rb').read()).decode('ascii')
        with open(dst, 'w') as f:
            f.write('/* %s.glb as base64, for pages opened from file:// (made by source/embed.py) */\n' % name)
            f.write('(window.PROPS3D_GLB = window.PROPS3D_GLB || {})[%r] = "%s";\n' % (name, data))
        print('%s  %.2f MB' % (os.path.relpath(dst, ROOT), os.path.getsize(dst) / 1048576))


if __name__ == '__main__':
    import sys
    main([a for a in sys.argv[1:] if a in NAMES] or None)
