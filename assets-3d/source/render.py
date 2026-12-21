#!/usr/bin/env python3
"""Headless preview renders + load test through the WebGL2 viewer.

    python3 assets-3d/source/render.py [bench|lamp|both|all] [--only NAME]

Starts a local static server on 127.0.0.1:8766 for the assets-3d folder, drives
Google Chrome (headless, ANGLE/Metal GPU) through the DevTools protocol, and
writes JPEG renders to ../renders/. Also prints load stats, GL errors, console
errors and a frame-time benchmark. Requires Google Chrome; no other deps.
"""
import base64
import functools
import http.server
import json
import os
import socket
import struct
import subprocess
import sys
import threading
import time
import urllib.request

HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.dirname(HERE)
OUT = os.path.join(ROOT, 'renders')
CHROME = '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome'
PORT, DBG = 8766, 9339
W, H = 1600, 1000


class WS:
    def __init__(self, url):
        rest = url.split('://', 1)[1]
        hostport, path = rest.split('/', 1)
        host, port = hostport.split(':')
        self.s = socket.create_connection((host, int(port)))
        key = base64.b64encode(os.urandom(16)).decode()
        self.s.sendall(('GET /%s HTTP/1.1\r\nHost: %s\r\nUpgrade: websocket\r\nConnection: Upgrade\r\n'
                        'Sec-WebSocket-Key: %s\r\nSec-WebSocket-Version: 13\r\n\r\n' % (path, hostport, key)).encode())
        buf = b''
        while b'\r\n\r\n' not in buf:
            buf += self.s.recv(4096)
        self.buf = buf.split(b'\r\n\r\n', 1)[1]
        self.id = 0
        self.console = []

    def _recv(self, n):
        while len(self.buf) < n:
            self.buf += self.s.recv(1 << 20)
        d, self.buf = self.buf[:n], self.buf[n:]
        return d

    def send(self, obj):
        data = json.dumps(obj).encode()
        hdr = bytearray([0x81])
        n = len(data)
        if n < 126:
            hdr.append(0x80 | n)
        elif n < 65536:
            hdr.append(0x80 | 126); hdr += struct.pack('>H', n)
        else:
            hdr.append(0x80 | 127); hdr += struct.pack('>Q', n)
        mask = os.urandom(4)
        hdr += mask
        self.s.sendall(bytes(hdr) + bytes(b ^ mask[i % 4] for i, b in enumerate(data)))

    def recv(self):
        msg = b''
        while True:
            b1, b2 = self._recv(2)
            n = b2 & 0x7f
            if n == 126:
                n = struct.unpack('>H', self._recv(2))[0]
            elif n == 127:
                n = struct.unpack('>Q', self._recv(8))[0]
            msg += self._recv(n)
            if b1 & 0x80:
                return json.loads(msg)

    def call(self, method, **params):
        self.id += 1
        i = self.id
        self.send({'id': i, 'method': method, 'params': params})
        while True:
            m = self.recv()
            if m.get('id') == i:
                return m.get('result', m.get('error'))
            meth = m.get('method')
            if meth == 'Runtime.exceptionThrown':
                self.console.append('EXCEPTION ' + m['params']['exceptionDetails'].get('exception', {}).get('description', '')[:300])
            elif meth == 'Runtime.consoleAPICalled' and m['params']['type'] in ('error', 'warning'):
                self.console.append(m['params']['type'] + ' ' + str([a.get('value') or a.get('description') for a in m['params']['args']]))
            elif meth == 'Log.entryAdded' and m['params']['entry']['level'] in ('error', 'warning'):
                self.console.append('log ' + m['params']['entry'].get('text', '')[:300])


def ev(ws, expr):
    r = ws.call('Runtime.evaluate', expression=expr, awaitPromise=True, returnByValue=True)
    if 'exceptionDetails' in r:
        raise RuntimeError(r['exceptionDetails'])
    return r.get('result', {}).get('value')


def serve():
    handler = functools.partial(http.server.SimpleHTTPRequestHandler, directory=ROOT)

    class Quiet(handler.func):
        def log_message(self, *a):
            pass

        def end_headers(self):
            self.send_header('Cache-Control', 'no-store')
            super().end_headers()
    srv = http.server.ThreadingHTTPServer(('127.0.0.1', PORT), functools.partial(Quiet, directory=ROOT))
    threading.Thread(target=srv.serve_forever, daemon=True).start()
    return srv


# name: (scene, camera, settings)
VIEWS = {
    'bench': [
        ('bench_front', dict(yaw=0.0, pitch=0.10, dist=3.5, target=[0, 0.43, 0])),
        ('bench_threequarter_left', dict(yaw=-0.72, pitch=0.16, dist=3.6, target=[0, 0.42, 0])),
        ('bench_threequarter_right', dict(yaw=0.72, pitch=0.16, dist=3.6, target=[0, 0.42, 0])),
        ('bench_side', dict(yaw=1.5708, pitch=0.06, dist=3.4, target=[0, 0.44, 0])),
        ('bench_back', dict(yaw=3.1416 - 0.5, pitch=0.18, dist=3.6, target=[0, 0.44, 0])),
        ('bench_high_threequarter', dict(yaw=0.62, pitch=0.62, dist=3.7, target=[0, 0.36, 0])),
        ('bench_detail_armrest', dict(yaw=0.95, pitch=0.30, dist=0.95, target=[0.76, 0.56, 0.12], fov=28)),
        ('bench_detail_foot', dict(yaw=1.15, pitch=0.22, dist=0.85, target=[0.75, 0.12, 0.05], fov=28)),
    ],
    'lamp': [
        ('lamp_front', dict(yaw=0.0, pitch=0.05, dist=8.6, target=[0, 1.78, 0])),
        ('lamp_threequarter_left', dict(yaw=-0.78, pitch=0.08, dist=8.6, target=[0, 1.78, 0])),
        ('lamp_threequarter_right', dict(yaw=0.78, pitch=0.08, dist=8.6, target=[0, 1.78, 0])),
        ('lamp_side', dict(yaw=1.5708, pitch=0.05, dist=8.6, target=[0, 1.78, 0])),
        ('lamp_back', dict(yaw=3.1416, pitch=0.08, dist=8.6, target=[0, 1.78, 0])),
        ('lamp_high_threequarter', dict(yaw=0.6, pitch=0.5, dist=8.8, target=[0, 1.65, 0])),
        ('lamp_detail_lantern', dict(yaw=0.55, pitch=0.12, dist=1.9, target=[0, 3.02, 0], fov=30)),
        ('lamp_detail_base', dict(yaw=0.5, pitch=0.25, dist=2.4, target=[0, 0.42, 0], fov=30)),
    ],
    'both': [
        ('together_night', dict(yaw=0.32, pitch=0.08, dist=9.2, target=[0.2, 1.55, 0])),
        ('together_night_low', dict(yaw=-0.55, pitch=0.05, dist=5.2, target=[0.0, 0.85, 0.1])),
    ],
    # ground / hero scenes: explicit eye + target (the site's camera rig); 'size' = canvas px
    'ground': [
        ('ground_hero_rest', dict(eye=[0, 1.55, 11], target=[0, 1.0, -2], fov=26, size=(1680, 694))),
        ('ground_overview', dict(eye=[-7, 7.5, 13], target=[0.3, -0.6, -2.5], fov=44, size=(1600, 1000))),
        ('ground_detail_fresh_crater', dict(eye=[0.9, 1.5, 6.6], target=[2.05, -0.1, 3.0], fov=34, size=(1600, 1000))),
        ('ground_detail_regolith', dict(eye=[-3.4, 0.9, 4.6], target=[-4.6, 0.0, 1.2], fov=36, size=(1600, 1000))),
        ('ground_detail_central_peak', dict(eye=[1.4, 2.4, 4.4], target=[0.6, -0.2, -1.0], fov=36, size=(1600, 1000))),
    ],
    'hero': [
        ('hero_desktop_2.4x1', dict(eye=[0, 1.55, 11], target=[0, 1.0, -2], fov=26, size=(1680, 694), haze=0.35)),
        ('hero_parallax_left_up_3.4x1', dict(eye=[-2.3, 2.15, 11], target=[0, 1.0, -2], fov=26, size=(2040, 600), haze=0.35)),
        ('hero_parallax_right_down_3.4x1', dict(eye=[2.3, 0.95, 11], target=[0, 1.0, -2], fov=26, size=(2040, 600), haze=0.35)),
        ('hero_bench_feet_on_regolith', dict(spot='Bench_Spot', eye_rel=[1.9, 0.42, 1.5], target_rel=[0.72, 0.09, 0.1], fov=30, size=(1600, 1000))),
        ('hero_lamp_base_on_regolith', dict(spot='Lamp_Spot', eye_rel=[-1.3, 0.75, 1.9], target_rel=[0.0, 0.35, 0.0], fov=34, size=(1600, 1000))),
    ],
    'hero_mobile': [
        ('hero_mobile_0.7x1', dict(eye=[0, 1.80, 17], target=[0, 1.0, -2], fov=26, size=(700, 1000), haze=0.35)),
    ],
}


def main(argv):
    which = [a for a in argv if not a.startswith('--') and a in VIEWS] or ['bench', 'lamp', 'both', 'ground', 'hero', 'hero_mobile']
    only = argv[argv.index('--only') + 1] if '--only' in argv else None
    debug = int(argv[argv.index('--debug') + 1]) if '--debug' in argv else 0
    os.makedirs(OUT, exist_ok=True)
    srv = serve()
    prof = os.environ.get('RENDER_PROFILE', os.path.join('/tmp', 'assets3d-chrome-profile'))
    p = subprocess.Popen([CHROME, '--headless=new', '--remote-debugging-port=%d' % DBG, '--user-data-dir=%s' % prof,
                          '--window-size=%d,%d' % (W, H), '--hide-scrollbars', '--use-angle=metal',
                          '--enable-gpu', '--ignore-gpu-blocklist', 'about:blank'],
                         stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
    try:
        for _ in range(100):
            try:
                tabs = json.load(urllib.request.urlopen('http://127.0.0.1:%d/json' % DBG))
                break
            except Exception:
                time.sleep(0.1)
        t = [t for t in tabs if t['type'] == 'page'][0]
        ws = WS(t['webSocketDebuggerUrl'])
        ws.call('Runtime.enable'); ws.call('Page.enable'); ws.call('Log.enable')
        ws.call('Emulation.setDeviceMetricsOverride', width=W, height=H, deviceScaleFactor=1, mobile=False)
        report = {}
        for scene in which:
            ws.call('Emulation.setDeviceMetricsOverride', width=W, height=H, deviceScaleFactor=1, mobile=False)
            ws.call('Page.navigate', url='http://127.0.0.1:%d/viewer/index.html?scene=%s&clean=1' % (PORT, scene))
            time.sleep(0.5)
            ok = ev(ws, 'window.viewerReady')
            info = ev(ws, 'viewer.info()')
            ev(ws, 'viewer.set({debug:%d})' % debug)
            ms = ev(ws, 'viewer.benchmark(30)')
            errs = ev(ws, 'viewer.glErrors()')
            report[scene] = dict(ready=ok, info=info, frame_ms=round(ms, 2), gl_errors=errs)
            print('[%s] ready=%s frame=%.2f ms gl_errors=%s' % (scene, ok, ms, errs))
            for m in info:
                print('   %s  tris=%d  draws=%d  lights=%d  %.2f MB' % (m['url'], m['tris'], m['draws'], m['lights'], m['bytes'] / 1048576))
            for name, cam in VIEWS[scene]:
                if only and only not in name:
                    continue
                cam = dict(cam)
                cam.setdefault('fov', 30)
                size = cam.pop('size', (W, H))
                haze = cam.pop('haze', 0)
                ws.call('Emulation.setDeviceMetricsOverride', width=size[0], height=size[1], deviceScaleFactor=1, mobile=False)
                if 'spot' in cam:
                    sp = ev(ws, 'viewer.spot(%s)' % json.dumps(cam.pop('spot')))
                    cam['eye'] = [sp[k] + v for k, v in enumerate(cam.pop('eye_rel'))]
                    cam['target'] = [sp[k] + v for k, v in enumerate(cam.pop('target_rel'))]
                ev(ws, 'viewer.set({haze:%s})' % haze)
                ev(ws, 'viewer.setCam(%s)' % json.dumps(cam))
                time.sleep(0.15)
                r = ws.call('Page.captureScreenshot', format='jpeg', quality=92)
                suffix = '' if not debug else '_debug%d' % debug
                path = os.path.join(OUT, name + suffix + '.jpg')
                with open(path, 'wb') as f:
                    f.write(base64.b64decode(r['data']))
                print('   wrote renders/%s' % os.path.basename(path))
        if ws.console:
            print('console messages:'); [print('  ', c) for c in ws.console]
        else:
            print('console: no errors or warnings')
        with open(os.path.join(OUT, 'viewer_report.json'), 'w') as f:
            json.dump(dict(report=report, console=ws.console), f, indent=1)
    finally:
        p.terminate()
        srv.shutdown()


if __name__ == '__main__':
    main(sys.argv[1:])
