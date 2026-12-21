/* Lake3D — the home hero's lake as a real 3D scene on one transparent WebGL2
   canvas, seen through a camera that swings toward the cursor.

   - The water is a true flat plane in perspective: every pixel shoots a ray from
     the camera, finds where it meets the lake, and bends it on moving waves to
     see what is mirrored there (sky, hills, sun). Waves too small to see far
     away turn into a softer shine, so the distance never flickers.
   - The wooded shore and two ranges of hills stand 57, 131 and 231 metres away,
     so they slide past each other at their true depths when the camera moves.
   - The sun's glitter on the water starts under the sun on the page (.sun-rig)
     and follows it, also while you drag it or scroll.
   - Lily pads float on the water; the lotus flowers are small 3D meshes built
     below (no model files to load). A click or tap on the water makes a ring.
   - Without WebGL2, or with Save-Data on, img/lake.svg stays as the fallback.
     With reduced motion the scene is drawn once and stands still. */
(function () {
  "use strict";

  const REDUCE = matchMedia("(prefers-reduced-motion: reduce)").matches;
  const SCENE = {
    eye: [0, 1.55, 11], target: [0, 1.88, -2], fov: 26,   // metres; fov vertical, in degrees
    swing: [2.3, 0.6],                                     // eye moves ±x, ±y metres with the cursor
    dolly: 3.2,                                            // glides this far out over the lake as you scroll
    minHalfWidth: 2.9, maxBack: 6,                         // narrow screens step back until this much shows
    maxPixels: 1.9e6,                                      // drawing size limit, for speed
    waves: 0.115,                                          // how choppy the lake is
    // Lily pads: fx = place across the view (-1 left edge … 1 right edge at that depth),
    // z = depth, r = radius in metres, flower = size of the lotus on it (0 = none)
    pads: [
      { fx: -0.70, z: 1.7, r: 0.62, flower: 0.40 }, { fx: -0.47, z: 0.6, r: 0.50, flower: 0 },
      { fx: -0.90, z: 0.2, r: 0.55, flower: 0 },    { fx: -0.62, z: -1.5, r: 0.60, flower: 0.36 },
      { fx: -0.36, z: -2.8, r: 0.52, flower: 0 },   { fx: -0.82, z: -4.2, r: 0.66, flower: 0 },
      { fx: 0.80, z: 1.0, r: 0.56, flower: 0 },     { fx: 0.62, z: -0.6, r: 0.62, flower: 0.38 },
      { fx: 0.90, z: -2.4, r: 0.60, flower: 0 },    { fx: 0.50, z: -4.0, r: 0.58, flower: 0 },
      { fx: 0.72, z: -6.2, r: 0.70, flower: 0.40 }, { fx: -0.54, z: -7.8, r: 0.75, flower: 0.42 },
    ],
  };

  // ------------------------------------------------------------------ small math
  const norm = (a) => { const l = Math.hypot(a[0], a[1], a[2]) || 1; return [a[0] / l, a[1] / l, a[2] / l]; };
  const sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
  const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];

  // ------------------------------------------------------------------ shaders
  const COMMON = `#version 300 es
  precision highp float;
  uniform vec3 uSun; uniform float uTime;
  vec3 toLin(vec3 c) { return pow(c, vec3(2.2)); }
  vec3 toScreen(vec3 c) { return pow(clamp(c, 0.0, 1.0), vec3(1.0 / 2.2)); }`;

  const QUAD_VS = `#version 300 es
  out vec2 v; void main() { v = vec2((gl_VertexID << 1) & 2, gl_VertexID & 2) * 2.0 - 1.0; gl_Position = vec4(v, 0.0, 1.0); }`;

  const LAKE_FS = COMMON + `
  in vec2 v; out vec4 o;
  uniform vec3 uEye, uRight, uUp, uFwd; uniform vec2 uTan; uniform float uPix, uWaves;
  uniform vec4 uPads[${SCENE.pads.length}]; uniform float uBloom[${SCENE.pads.length}];
  uniform vec4 uDrops[6];

  float hash(float n) { return fract(sin(n * 127.1) * 43758.5453); }
  float noise(float x) { float i = floor(x), f = fract(x); f = f * f * (3.0 - 2.0 * f); return mix(hash(i), hash(i + 1.0), f); }
  float hash2(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
  float noise2(vec2 p) { vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f);
    return mix(mix(hash2(i), hash2(i + vec2(1, 0)), f.x), mix(hash2(i + vec2(0, 1)), hash2(i + 1.0), f.x), f.y); }

  // The sky as the water sees it (matches the page's CSS sky).
  vec3 skyCol(float y) {
    vec3 low = toLin(vec3(0.88, 0.95, 0.965)), mid = toLin(vec3(0.80, 0.925, 0.975)), top = toLin(vec3(0.46, 0.755, 0.925));
    return mix(mix(low, mid, smoothstep(0.0, 0.13, y)), top, smoothstep(0.08, 0.62, y));
  }
  // Shore and hills: height of each range at x, in metres.
  float shoreH(float x) { return 1.0 + 1.3 * noise(x * 0.075 + 4.0) + 0.62 * noise(x * 0.36 + 9.0) + 0.40 * noise(x * 1.3) + 0.17 * noise(x * 3.6); }
  float hillH(float x) { return 2.6 + 5.6 * noise(x * 0.019 + 2.3) + 1.5 * noise(x * 0.071) + 0.22 * noise(x * 0.9); }
  float farH(float x) { return 5.0 + 12.5 * noise(x * 0.0105 + 7.7) + 2.8 * noise(x * 0.043); }

  // One range: colour in rgb, coverage in a. blur softens the outline (metres).
  vec4 range(vec3 p, vec3 d, float z, int k, float blur, float mirror) {
    if (d.z > -1e-3) return vec4(0.0);
    float t = (z - p.z) / d.z; vec2 q = p.xy + d.xy * t;
    float h = k == 0 ? shoreH(q.x) : k == 1 ? hillH(q.x) : farH(q.x);
    float a = smoothstep(-blur, blur, h - q.y), up = clamp(q.y / h, 0.0, 1.0);
    vec3 c;
    if (k == 0) {
      float tree = 0.0;                                                     // tree crowns of many sizes, lit from the sun's side
      if (mirror < 0.5) {
        vec2 w = q + (vec2(noise2(q * 1.9), noise2(q * 1.9 + 7.0)) - 0.5) * 0.62;
        for (int j = 0; j < 4; j++) {
          float sz = 0.62 + 0.42 * hash(float(j) + 2.0), cx = w.x / sz + float(j) * 0.37, side = fract(cx) < 0.5 ? -1.0 : 1.0;
          for (int n = 0; n < 2; n++) {                                     // this crown and the neighbour that may reach over it
            float id = floor(cx) + float(n) * side, r1 = hash(id + float(j) * 17.0), r2 = hash(id * 1.7 + float(j) * 29.0);
            vec2 e = vec2(cx - id - 0.5 + (r1 - 0.5) * 0.4, (w.y - h * (0.16 + 0.21 * float(j)) - 0.55 * (r2 - 0.5)) / sz);
            float ball = 1.0 - smoothstep(0.10, 0.60 + 0.14 * r1, length(e * vec2(1.0, 0.95 - 0.3 * r2)));
            tree = max(tree, ball * (0.55 + 0.55 * clamp(e.y * 1.2 - e.x * 0.7 + 0.4, 0.0, 1.0)) * (0.62 + 0.45 * r2));
          }
        }
      }
      else tree = 0.5;
      float fine = noise2(q * vec2(7.0, 8.0));
      c = mix(toLin(vec3(0.27, 0.47, 0.29)), toLin(vec3(0.66, 0.78, 0.38)), clamp(tree * 0.72 + up * 0.26 + (fine - 0.5) * 0.34, 0.0, 1.0));
      c = mix(toLin(vec3(0.95, 0.86, 0.68)), c, max(mirror, smoothstep(0.08, 0.24, q.y - 0.20 * noise(q.x * 0.4))));   // sandy edge
      c = mix(c, toLin(vec3(0.86, 0.94, 0.92)), 0.14);
    } else if (k == 1) {
      float m = noise2(vec2(q.x * 0.11, q.y * 0.24));
      c = mix(toLin(vec3(0.53, 0.70, 0.52)), toLin(vec3(0.75, 0.84, 0.60)), clamp(up + (m - 0.5) * 0.8, 0.0, 1.0));
      c = mix(c, toLin(vec3(0.82, 0.92, 0.93)), 0.42);
    } else c = mix(toLin(vec3(0.86, 0.93, 0.93)), toLin(vec3(0.66, 0.82, 0.87)), up);
    return vec4(c, a);
  }

  // Slope of the lake at p. Waves smaller than a pixel are dropped, and their
  // roughness is returned in z to widen the sun's shine instead.
  vec3 waves(vec2 p, vec2 dir, float across, float along) {
    vec2 g = vec2(0.0); float lost = 0.0, w = 1.0, f = 0.55, it = 0.0, sp = 0.85, sum = 0.0;
    vec2 q = p;
    for (int i = 0; i < 15; i++) {
      vec2 D = vec2(sin(it), cos(it)); D.x *= 0.75; D = normalize(D);
      float x = dot(D, q) * f + uTime * sp, e = exp(sin(x) - 1.0) * cos(x);
      float a = abs(dot(D, dir)), foot = f * (a * along + (1.0 - a) * across), keep = exp(-foot * foot * 0.55);
      g += D * e * f * w * keep; lost += f * f * w * w * 0.10 * (1.0 - keep * keep);
      q -= D * e * w * 0.16; sum += w;
      w *= 0.78; f *= 1.30; sp *= 1.085; it += 2.399;
    }
    // rings: from a click or tap, and a quiet drop now and then
    vec2 r = vec2(0.0);
    for (int i = 0; i < 6; i++) {
      vec4 k = uDrops[i]; if (k.w <= 0.0) continue;
      vec2 e = p - k.xy; float d = length(e) + 1e-3, R = k.z * 1.15, s = d - R;
      r += e / d * sin(s * 9.0) * exp(-s * s * 2.4) * k.w * exp(-k.z * 0.85) / (1.0 + along * 3.0);
    }
    return vec3(g / sum * uWaves * 6.0 + r * 0.30, lost / (sum * sum) * uWaves * uWaves * 36.0);
  }

  void main() {
    vec3 d = normalize(uFwd + uRight * v.x * uTan.x + uUp * v.y * uTan.y);
    float shoreY = uEye.y + d.y * ((-46.0 - uEye.z) / d.z);
    if (shoreY >= 0.0 || d.y >= 0.0) {                       // land and sky
      float pm = uPix;
      vec4 a = range(uEye, d, -220.0, 2, 231.0 * pm, 0.0), b = range(uEye, d, -120.0, 1, 131.0 * pm, 0.0), c = range(uEye, d, -46.0, 0, 57.0 * pm, 0.0);
      vec3 col = a.rgb; float al = a.a;
      col = mix(col, b.rgb, b.a); al = max(al, b.a); col = mix(col, c.rgb, c.a); al = max(al, c.a);
      o = vec4(toScreen(col) * al, al); return;
    }
    float t = -uEye.y / d.y; vec3 p = uEye + d * t;
    vec2 dir = normalize(d.xz);
    float across = t * uPix, along = across / max(0.02, -d.y);
    vec3 s = waves(p.xz, dir, across, along);
    vec3 N = normalize(vec3(-s.x, 1.0, -s.y));
    float cosv = max(0.0, dot(N, -d)), F = 0.03 + 0.97 * pow(1.0 - cosv, 5.0);
    F = min(F, 0.80);
    vec3 R = reflect(d, N); R.y = abs(R.y) + 0.004; R = normalize(R);
    // what is mirrored: sky, then the hills and the shore, softened by the ripples
    float soft = 0.55 + sqrt(s.z) * 26.0;
    vec3 ref = skyCol(R.y);
    vec4 h2 = range(p, R, -120.0, 1, 1.6 + soft * 2.6, 1.0), h1 = range(p, R, -46.0, 0, 0.7 + soft, 1.0);
    float hold = mix(0.10, 1.0, smoothstep(9.0, 34.0, t));               // close by, ripples break the mirrored hills up
    ref = mix(ref, h2.rgb, h2.a * 0.45 * hold); ref = mix(ref, h1.rgb, h1.a * 0.60 * hold);
    // the lake's own colour: clear turquoise near you, deeper and bluer further out
    float far = smoothstep(4.0, 46.0, t);
    vec3 body = mix(toLin(vec3(0.25, 0.735, 0.785)), toLin(vec3(0.27, 0.66, 0.83)), far);
    body *= 0.86 + 0.22 * noise2(p.xz * vec2(0.22, 0.5) + uTime * 0.05);
    body += toLin(vec3(0.45, 0.83, 0.74)) * clamp(dot(s.xy, -dir) * 1.1, 0.0, 0.45);   // light through the wave tops
    vec3 col = mix(body, ref, F);
    // the sun's glitter: how close this ripple is to the angle that mirrors the sun
    vec3 Hv = normalize(uSun - d); vec2 want = -Hv.xz / max(0.05, Hv.y), off = vec2(s.x, s.y) - want;
    float var = 0.0030 + s.z;
    float glint = exp(-dot(off, off) / (2.0 * var)) / (var * 150.0);
    // tiny sparkles that wink on and off inside the bright path
    vec2 cell = p.xz * vec2(9.0, 5.0); float sp = hash2(floor(cell)), tw = pow(max(0.0, sin(uTime * (1.5 + sp * 3.0) + sp * 40.0)), 12.0);
    glint += tw * step(0.55, sp) * smoothstep(0.42, 0.05, length(fract(cell) - 0.5)) * exp(-dot(want, want) * 26.0) * 2.4 / (1.0 + along * 14.0);
    col += toLin(vec3(1.0, 0.90, 0.66)) * min(2.2, glint) * (0.30 + 0.70 * F);
    col += toLin(vec3(1.0, 0.86, 0.58)) * 0.16 * exp(-dot(want, want) * 22.0);              // warm haze around it

    // lily pads
    for (int i = 0; i < ${SCENE.pads.length}; i++) {
      vec4 k = uPads[i]; vec2 e = p.xz - k.xy; float dd = length(e);
      if (dd > k.z * 1.7) continue;
      float an = atan(e.y, e.x) - k.w; an = mod(an + 3.14159, 6.28318) - 3.14159;
      float edge = k.z * (1.0 + 0.025 * sin(an * 9.0 + k.w * 7.0) + 0.02 * sin(an * 4.0 + k.w * 3.0));
      edge *= mix(0.12, 1.0, smoothstep(0.05, 0.22, abs(an)));             // the notch
      float px = max(fwidth(dd), along * 0.7) + 0.004;
      col *= 1.0 - 0.34 * smoothstep(edge * 1.22, edge * 0.95, dd);         // its shade on the water
      float in_ = smoothstep(px, -px, dd - edge); if (in_ <= 0.0) continue;
      float u = dd / k.z, vein = smoothstep(0.35, 1.0, abs(sin(an * 8.0))) ;
      vec3 leaf = mix(toLin(vec3(0.36, 0.60, 0.27)), toLin(vec3(0.60, 0.77, 0.34)), 0.25 + 0.5 * hash(float(i) + 3.0));
      leaf *= mix(1.16, 0.96, vein * smoothstep(0.05, 0.5, u)); leaf = mix(leaf, toLin(vec3(0.76, 0.84, 0.44)), smoothstep(0.84, 0.99, u) * 0.75);
      leaf *= 0.92 + 0.16 * noise2(e * 9.0 + k.xy);
      leaf += toLin(vec3(1.0, 0.95, 0.78)) * 0.10 * pow(clamp(dot(normalize(uSun.xz), normalize(e + 1e-3)) * 0.5 + 0.5, 0.0, 1.0), 2.0);
      if (uBloom[i] > 0.0) leaf *= 1.0 - 0.45 * smoothstep(uBloom[i] * 1.15, 0.0, dd);   // shade under the flower
      col = mix(col, leaf, in_);
    }
    o = vec4(toScreen(col), 1.0);
  }`;

  const FLOWER_VS = `#version 300 es
  layout(location = 0) in vec3 aP; layout(location = 1) in vec3 aN; layout(location = 2) in vec3 aC;
  uniform mat4 uVP; uniform vec4 uPlace; uniform vec3 uSway; out vec3 vN, vC, vP;
  void main() {
    float c = cos(uPlace.w), s = sin(uPlace.w); mat3 Y = mat3(c, 0, -s, 0, 1, 0, s, 0, c);
    vec3 p = Y * aP * uSway.z; p.x += uSway.x * p.y; p.z += uSway.y * p.y;
    vN = Y * aN; vC = aC; vP = p; gl_Position = uVP * vec4(p + vec3(uPlace.x, uPlace.y, uPlace.z), 1.0);
  }`;
  const FLOWER_FS = COMMON + `
  in vec3 vN, vC, vP; out vec4 o; uniform vec3 uEye;
  void main() {
    vec3 N = normalize(vN); if (!gl_FrontFacing) N = -N;
    float front = max(0.0, dot(N, uSun)), back = max(0.0, dot(-N, uSun)), sky = 0.5 + 0.5 * N.y;
    vec3 base = toLin(vC);
    vec3 c = base * (toLin(vec3(1.0, 0.95, 0.85)) * (0.62 * front + 0.52 * back) + toLin(vec3(0.86, 0.94, 1.0)) * (0.40 + 0.26 * sky));
    o = vec4(toScreen(c), 1.0);
  }`;

  // ------------------------------------------------------------------ a lotus, petal by petal
  function lotus() {
    const P = [], N = [], C = [], I = [];
    const mixc = (a, b, k) => a.map((x, i) => x + (b[i] - x) * k);
    const PALE = [1.0, 0.95, 0.93], PINK = [0.95, 0.50, 0.63], GOLD = [1.0, 0.80, 0.25], AMBER = [0.96, 0.62, 0.14];
    // tilt: how far the petal leans out from upright; bend: how much it curls back in along its length
    function petal(ang, r0, y0, len, wid, tilt, bend, cup, inner, outer) {
      const U = 9, W = 6, at = (u, w) => {
        let r = r0, y = y0; const st = 10;
        for (let i = 0; i < st; i++) { const a = tilt - bend * (u * (i + 0.5) / st); r += Math.sin(a) * len * u / st; y += Math.cos(a) * len * u / st; }
        const half = wid * Math.pow(Math.sin(Math.PI * Math.min(1, 0.10 + u * 0.90)), 0.72) * (1 - 0.15 * u), a = tilt - bend * u;
        const x = w * half, lift = cup * w * w * half;                 // the sides fold up toward the middle
        const rr = r - Math.cos(a) * lift, yy = y + Math.sin(a) * lift;
        return [Math.cos(ang) * rr - Math.sin(ang) * x, yy, Math.sin(ang) * rr + Math.cos(ang) * x];
      };
      const b = P.length / 3;
      for (let i = 0; i <= U; i++) for (let j = 0; j <= W; j++) {
        const u = i / U, w = j / W * 2 - 1, p = at(u, w), e = 0.01;
        const n = norm(cross(sub(at(Math.min(1, u + e), w), at(Math.max(0, u - e), w)), sub(at(u, w + e), at(u, w - e))));
        P.push(...p); N.push(...n); C.push(...mixc(inner, outer, Math.pow(u, 1.5) * (0.88 + 0.12 * Math.cos(w * 9))));
      }
      for (let i = 0; i < U; i++) for (let j = 0; j < W; j++) { const a = b + i * (W + 1) + j; I.push(a, a + 1, a + W + 1, a + 1, a + W + 2, a + W + 1); }
    }
    const ring = (n, off, ...a) => { for (let i = 0; i < n; i++) petal((i + off) / n * Math.PI * 2, ...a); };
    ring(9, 0.0, 0.10, 0.04, 0.98, 0.24, 1.42, 0.55, 0.55, PALE, PINK);
    ring(9, 0.5, 0.09, 0.07, 0.92, 0.24, 1.05, 0.60, 0.65, PALE, PINK);
    ring(7, 0.2, 0.07, 0.10, 0.82, 0.22, 0.68, 0.55, 0.75, PALE, mixc(PINK, PALE, 0.25));
    ring(18, 0.0, 0.05, 0.12, 0.30, 0.022, 0.62, 0.30, 0.2, AMBER, GOLD);
    ring(12, 0.3, 0.00, 0.10, 0.26, 0.05, 0.30, 0.20, 0.2, AMBER, GOLD);
    return { P: new Float32Array(P), N: new Float32Array(N), C: new Float32Array(C), I: new Uint16Array(I) };
  }

  // ------------------------------------------------------------------ the scene
  function Scene(host) {
    const canvas = document.createElement("canvas");
    canvas.className = "ground-gl"; canvas.setAttribute("aria-hidden", "true");
    const gl = canvas.getContext("webgl2", { alpha: true, premultipliedAlpha: true, antialias: true, powerPreference: "high-performance" });
    if (!gl) throw new Error("no WebGL2");
    host.appendChild(canvas);

    function program(vs, fs) {
      const p = gl.createProgram();
      [[gl.VERTEX_SHADER, vs], [gl.FRAGMENT_SHADER, fs]].forEach(([k, src]) => { const s = gl.createShader(k); gl.shaderSource(s, src); gl.compileShader(s); gl.attachShader(p, s);
        if (!gl.getShaderParameter(s, gl.COMPILE_STATUS) && !gl.isContextLost()) throw new Error(gl.getShaderInfoLog(s)); });
      gl.linkProgram(p); if (!gl.getProgramParameter(p, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(p));
      const u = {}; for (let i = 0, n = gl.getProgramParameter(p, gl.ACTIVE_UNIFORMS); i < n; i++) { const nm = gl.getActiveUniform(p, i).name.replace("[0]", ""); u[nm] = gl.getUniformLocation(p, nm); }
      return { p, u };
    }
    const lake = program(QUAD_VS, LAKE_FS), flower = program(FLOWER_VS, FLOWER_FS);
    const quad = gl.createVertexArray(), mesh = lotus(), vao = gl.createVertexArray();
    gl.bindVertexArray(vao);
    [mesh.P, mesh.N, mesh.C].forEach((a, i) => { gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer()); gl.bufferData(gl.ARRAY_BUFFER, a, gl.STATIC_DRAW); gl.enableVertexAttribArray(i); gl.vertexAttribPointer(i, 3, gl.FLOAT, false, 0, 0); });
    gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, gl.createBuffer()); gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, mesh.I, gl.STATIC_DRAW);
    gl.bindVertexArray(null);

    const tanH = Math.tan(SCENE.fov * Math.PI / 360);
    let lost = false, asp = 1, rest = SCENE.eye, pads = [], sized = false;
    function resize() {
      const cw = Math.max(1, canvas.clientWidth), ch = Math.max(1, canvas.clientHeight);
      let k = Math.min(window.devicePixelRatio || 1, 1.5); k = Math.min(k, Math.sqrt(SCENE.maxPixels / (cw * ch)));
      canvas.width = Math.max(2, Math.round(cw * k)); canvas.height = Math.max(2, Math.round(ch * k));
      asp = cw / ch;
      const dir = norm(sub(SCENE.eye, SCENE.target)), need = SCENE.minHalfWidth / (tanH * asp), have = SCENE.eye[2] - 1;
      const back = Math.min(SCENE.maxBack, Math.max(0, need - have));
      rest = [SCENE.eye[0], SCENE.eye[1] + back * 0.05, SCENE.eye[2] + back * dir[2]];
      pads = SCENE.pads.map((c, i) => Object.assign({ x: c.fx * (rest[2] - c.z) * tanH * asp, rot: (i * 2.399) % 6.283 }, c));
      sized = true;
    }

    // the camera for this pointer position and scroll progress
    let cam = null;
    function look(px, py, p) {
      const eye = [rest[0] + px * SCENE.swing[0], rest[1] - py * SCENE.swing[1], rest[2] - p * SCENE.dolly];
      const f = norm(sub([SCENE.target[0], SCENE.target[1], SCENE.target[2] - p * SCENE.dolly], eye)), r = norm(cross(f, [0, 1, 0]));
      cam = { eye, f, r, u: cross(r, f) }; return cam;
    }
    // the direction a point on the screen looks in (x, y in canvas -1 … 1)
    const ray = (x, y) => norm([0, 1, 2].map((i) => cam.f[i] + cam.r[i] * x * tanH * asp + cam.u[i] * y * tanH));

    const drops = []; let nextDrop = 2.5;
    function drop(x, z, s, t) { drops.push({ x, z, t, s }); if (drops.length > 6) drops.shift(); }

    const sunEl = document.querySelector(".sun-rig .hero-sun");
    let sun = norm([-0.4, 0.37, -1]);
    const t0 = performance.now();
    function render(px, py, p) {
      if (lost) return;
      if (!sized) resize();
      const T = REDUCE ? 8 : (performance.now() - t0) / 1000, c = look(px, py, p || 0), box = canvas.getBoundingClientRect();
      if (sunEl && box.height) {   // the page's sun, turned into a direction in the scene
        const s = sunEl.getBoundingClientRect();
        const d = ray(((s.left + s.width / 2 - box.left) / box.width) * 2 - 1, 1 - ((s.top + s.height / 2 - box.top) / box.height) * 2);
        sun = norm([d[0], Math.max(0.10, d[1]), d[2]]);
      }
      if (!REDUCE && T > nextDrop) { drop((Math.random() * 1.2 - 0.6) * 9 * tanH * asp, 1.5 - Math.random() * 7, 0.45, T); nextDrop = T + 3 + Math.random() * 3; }
      while (drops.length && T - drops[0].t > 6) drops.shift();

      gl.viewport(0, 0, canvas.width, canvas.height); gl.clearColor(0, 0, 0, 0); gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
      gl.disable(gl.DEPTH_TEST); gl.disable(gl.BLEND);
      let u = lake.u; gl.useProgram(lake.p);
      gl.uniform3fv(u.uEye, c.eye); gl.uniform3fv(u.uRight, c.r); gl.uniform3fv(u.uUp, c.u); gl.uniform3fv(u.uFwd, c.f);
      gl.uniform2f(u.uTan, tanH * asp, tanH); gl.uniform1f(u.uPix, 2 * tanH / canvas.height);
      gl.uniform1f(u.uTime, T); gl.uniform1f(u.uWaves, SCENE.waves); gl.uniform3fv(u.uSun, sun);
      const place = pads.map((q, i) => [q.x + Math.sin(T * 0.21 + i * 1.7) * 0.05, q.z + Math.cos(T * 0.17 + i * 2.3) * 0.05, q.r, q.rot + Math.sin(T * 0.11 + i) * 0.08]);
      gl.uniform4fv(u.uPads, place.flat()); gl.uniform1fv(u.uBloom, pads.map((q) => q.flower));
      const dr = []; for (let i = 0; i < 6; i++) { const k = drops[i]; dr.push(...(k ? [k.x, k.z, T - k.t, k.s * Math.min(1, (T - k.t) * 4)] : [0, 0, 0, 0])); }
      gl.uniform4fv(u.uDrops, dr);
      gl.bindVertexArray(quad); gl.drawArrays(gl.TRIANGLES, 0, 3);

      // the lotus flowers, standing on their pads
      const near = 0.5, farP = 60, e = c.eye, f = c.f, r = c.r, up = c.u, dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
      const sx = 1 / (tanH * asp), sy = 1 / tanH, A = (farP + near) / (near - farP), B = 2 * farP * near / (near - farP);
      const VP = [r[0] * sx, up[0] * sy, -f[0] * A, f[0], r[1] * sx, up[1] * sy, -f[1] * A, f[1], r[2] * sx, up[2] * sy, -f[2] * A, f[2],
        -dot(r, e) * sx, -dot(up, e) * sy, dot(f, e) * A + B, -dot(f, e)];
      gl.enable(gl.DEPTH_TEST); gl.useProgram(flower.p); u = flower.u;
      gl.uniformMatrix4fv(u.uVP, false, VP); gl.uniform3fv(u.uSun, sun);
      gl.bindVertexArray(vao);
      pads.forEach((q, i) => {
        if (!q.flower) return;
        gl.uniform4f(u.uPlace, place[i][0], 0.01 + Math.sin(T * 0.8 + i) * 0.006, place[i][1], q.rot);
        gl.uniform3f(u.uSway, Math.sin(T * 0.7 + i * 2) * 0.03, Math.cos(T * 0.6 + i) * 0.03, q.flower);
        gl.drawElements(gl.TRIANGLES, mesh.I.length, gl.UNSIGNED_SHORT, 0);
      });
      gl.bindVertexArray(null);
    }

    // A click or tap on the water drops a ring there.
    if (!REDUCE) window.addEventListener("pointerdown", (e) => {
      if (!cam || !e.target.closest || !e.target.closest(".hero-stage") || e.target.closest("a, button")) return;
      const b = canvas.getBoundingClientRect(), d = ray(((e.clientX - b.left) / b.width) * 2 - 1, 1 - ((e.clientY - b.top) / b.height) * 2);
      if (d[1] > -0.03) return;
      const t = -cam.eye[1] / d[1]; drop(cam.eye[0] + d[0] * t, cam.eye[2] + d[2] * t, 1, (performance.now() - t0) / 1000);
    }, { passive: true });
    canvas.addEventListener("webglcontextlost", (e) => { e.preventDefault(); lost = true; host.classList.remove("has-gl"); });
    return { canvas, render, relayout() { sized = false; }, get ready() { return !lost; } };
  }

  // ------------------------------------------------------------------ boot
  const api = { pose() { return false; } };
  window.Lake3D = api;
  const host = document.querySelector(".hero .ground");
  if (!host || !window.WebGL2RenderingContext) return;
  if (navigator.connection && navigator.connection.saveData) return;
  let scene, last = [0, 0, 0];
  try { scene = Scene(host); scene.render(0, 0, 0); }
  catch (e) { if (window.console) console.warn("Lake3D:", e.message || e); $drop(); return; }   // keep the drawn lake
  function $drop() { const c = host.querySelector(".ground-gl"); if (c) c.remove(); }
  host.classList.add("has-gl");
  if (window.ResizeObserver) new ResizeObserver(() => { scene.relayout(); scene.render(...last); }).observe(scene.canvas);
  // Called by js/app.js each frame with the shared camera (-1…1) and the hero's
  // scroll progress (0…1); true = the 3D lake is showing.
  api.pose = function (x, y, p) {
    if (!scene.ready) return false;
    last = [x, y, p || 0];
    if (!REDUCE) scene.render(x, y, p);
    return true;
  };
})();
