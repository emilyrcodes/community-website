#!/usr/bin/env python3
"""Rebuild the bench, lamp and ground assets (GLB + textures) from source.

    python3 assets-3d/source/build.py              # all three, full quality
    python3 assets-3d/source/build.py bench        # one model
    python3 assets-3d/source/build.py --atlas 512  # faster preview bake

Outputs: ../bench/bench.glb, ../lamp/lamp.glb, ../ground/ground.glb, ../textures/*.png
(+ the *.glb.js file:// copies written by embed.py)
Pure Python 3.8+ standard library; uses all CPU cores for baking.
"""
import os
import sys
import time

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)
ROOT = os.path.dirname(HERE)


def main(argv):
    which = [a for a in argv if not a.startswith('--')] or ['bench', 'lamp', 'ground']
    atlas = None
    if '--atlas' in argv:
        atlas = int(argv[argv.index('--atlas') + 1])
        which = [w for w in which if w != str(atlas)]
    os.makedirs(os.path.join(ROOT, 'textures'), exist_ok=True)
    for w in which:
        t0 = time.time()
        print('== building %s' % w)
        if w == 'bench':
            import build_bench as m
        elif w == 'lamp':
            import build_lamp as m
        elif w == 'ground':
            import build_ground as m
        else:
            raise SystemExit('unknown model %r' % w)
        m.build(ROOT, atlas)
        print('== %s done in %.1fs' % (w, time.time() - t0))
    import embed
    embed.main(which)  # refresh the file:// copies of what was rebuilt (*.glb.js)


if __name__ == '__main__':
    main(sys.argv[1:])
