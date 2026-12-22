#!/usr/bin/env python3
"""Pictures of the models, through the viewer in headless Chrome (macOS).

    CDP_PORT=9700 python3 render.py OUTDIR NAME WxH '{"m": "lotusOpen", "yaw": 20}' [NAME WxH JSON ...]
"""
import base64, json, os, shutil, socket, struct, subprocess, sys, tempfile, time, urllib.request

CHROME = '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome'
PAGE = 'file://' + os.path.join(os.path.dirname(os.path.dirname(os.path.abspath(__file__))), 'viewer', 'index.html')


class Tab:
    """Just enough WebSocket for the DevTools protocol."""
    def __init__(self, url):
        hp, path = url.split('://', 1)[1].split('/', 1); h, p = hp.split(':'); self.s = socket.create_connection((h, int(p))); self.b = b''; self.n = 0
        self.s.sendall(('GET /%s HTTP/1.1\r\nHost: %s\r\nUpgrade: websocket\r\nConnection: Upgrade\r\nSec-WebSocket-Key: %s\r\nSec-WebSocket-Version: 13\r\n\r\n' % (path, hp, base64.b64encode(os.urandom(16)).decode())).encode())
        while b'\r\n\r\n' not in self.b: self.b += self.s.recv(4096)
        self.b = self.b.split(b'\r\n\r\n', 1)[1]

    def take(self, n):
        while len(self.b) < n: self.b += self.s.recv(1 << 20)
        d, self.b = self.b[:n], self.b[n:]; return d

    def call(self, method, **params):
        self.n += 1; d = json.dumps(dict(id=self.n, method=method, params=params)).encode(); m = os.urandom(4); n = len(d)
        h = bytes([0x81, 0x80 | n]) if n < 126 else struct.pack('>BBH', 0x81, 254, n) if n < 65536 else struct.pack('>BBQ', 0x81, 255, n)
        self.s.sendall(h + m + bytes(c ^ m[i % 4] for i, c in enumerate(d)))
        while True:
            msg = b''; fin = 0
            while not fin:
                a, n = self.take(2); fin = a & 128; n &= 127
                if n == 126: n = struct.unpack('>H', self.take(2))[0]
                elif n == 127: n = struct.unpack('>Q', self.take(8))[0]
                msg += self.take(n)
            r = json.loads(msg)
            if r.get('id') == self.n: return r.get('result', r)
            if r.get('method') == 'Runtime.exceptionThrown': print('PAGE ERROR', r['params']['exceptionDetails'].get('exception', {}).get('description', '')[:400])


def main(out, *jobs):
    port = os.environ.get('CDP_PORT', '9700'); prof = tempfile.mkdtemp(prefix='lakeviewer')
    proc = subprocess.Popen([CHROME, '--headless=new', '--remote-debugging-port=' + port, '--user-data-dir=' + prof, '--hide-scrollbars', '--use-angle=metal', 'about:blank'], stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
    try:
        for _ in range(60):
            try: tabs = json.load(urllib.request.urlopen('http://127.0.0.1:%s/json' % port)); break
            except OSError: time.sleep(0.2)
        t = Tab([x for x in tabs if x['type'] == 'page'][0]['webSocketDebuggerUrl']); t.call('Runtime.enable'); t.call('Page.enable')
        t.call('Emulation.setDeviceMetricsOverride', width=900, height=700, deviceScaleFactor=1, mobile=False)
        t.call('Page.navigate', url=PAGE + '#bare=1' + os.environ.get('HASH', '')); time.sleep(1.5)
        print('decode ms', t.call('Runtime.evaluate', expression='viewer.loaded.then(() => viewer.decode)', awaitPromise=True, returnByValue=True)['result'].get('value'))
        for name, size, js in zip(jobs[::3], jobs[1::3], jobs[2::3]):
            w, h = map(int, size.split('x')); t.call('Emulation.setDeviceMetricsOverride', width=w, height=h, deviceScaleFactor=1, mobile=False); time.sleep(0.3)
            r = t.call('Runtime.evaluate', expression='viewer.set(%s)' % js)
            if 'exceptionDetails' in r: print(r['exceptionDetails'])
            time.sleep(0.3); d = t.call('Page.captureScreenshot', format='jpeg', quality=int(os.environ.get('QUALITY', '86')))['data']
            with open(os.path.join(out, name + '.jpg'), 'wb') as f: f.write(base64.b64decode(d))
    finally:
        proc.terminate(); proc.wait(); shutil.rmtree(prof, ignore_errors=True)


if __name__ == '__main__':
    main(*sys.argv[1:])
