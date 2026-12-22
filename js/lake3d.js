/* Lake3D — the home hero's lake as a real 3D scene on one transparent WebGL2
   canvas, seen through a camera that swings toward the cursor.

   - The water answers the cursor the way unseen.co's does: a small fluid
     simulation runs on the lake's surface. Moving the pointer over the water
     pushes it along (a soft, wide wake that swirls and melts away) and lifts
     low waves that spread out from the path. Lily pads bob as they pass.
   - The flowers, lily pads, lake floor and stones are 3D models from
     js/lake-models.js (made in assets-3d). The floor is seen through the water,
     bent by the ripples, and the flowers are mirrored in it.
   - The far water melts into the page's own sky; the sun's glitter starts under
     the sun on the page (.sun-rig) and follows it, also while you drag it.
   - Without WebGL2, or with Save-Data on, img/lake.svg stays as the fallback.
     With reduced motion the scene is drawn once and stands still. */
(function () {
  "use strict";

  const REDUCE = matchMedia("(prefers-reduced-motion: reduce)").matches;
  const PINK = [1.0, 0.945, 0.97], LILAC = [0.88, 0.86, 1.0], CREAM = [1.0, 0.985, 0.94];
  const SCENE = {
    eye: [0, 1.55, 11], target: [0, 1.88, -2], fov: 26,   // metres; fov vertical, in degrees
    swing: [2.3, 0.6],                                     // eye moves ±x, ±y metres with the cursor
    dolly: 3.2,                                            // glides this far out over the lake as you scroll
    minHalfWidth: 2.9, maxBack: 6,                         // narrow screens step back until this much shows
    maxPixels: 1.9e6,                                      // drawing size limit, for speed
    lean: 0.22,                           // how far open flowers tip toward the viewer (radians)
    waves: 0.050,                                          // the lake's own gentle swell
    // The cursor's ripple. push: how hard it shoves the water; radius: width of the wake in metres;
    // calm: how fast the wake dies away; speed / fade: how fast the waves spread and settle;
    // bend, lift: how strongly wake and waves tilt the surface
    ripple: { push: 0.95, radius: 0.27, calm: 1.25, speed: 1.30, fade: 0.80, bend: 0.075, lift: 1.7 },
    pool: { width: 22, depth: 21, near: 3.5, cell: 0.056 }, // the part of the lake the simulation covers, starting `near` metres ahead of the eye
    // Lily pads: fx = place across the view (-1 left edge … 1 right edge at that depth), z = depth,
    // r = radius in metres, pad = model. flower = model on it, size, tint (turn and lean vary by themselves)
    pads: [
      { fx: -0.66, z: 1.9, r: 0.66, pad: "padA", flower: "lotusOpen", size: 0.52, tint: PINK },
      { fx: -0.40, z: 0.8, r: 0.50, pad: "padB" },
      { fx: -0.93, z: 0.4, r: 0.58, pad: "padC", flower: "lotusBud", size: 0.46, tint: PINK, dx: -0.30 },
      { fx: -0.60, z: -1.7, r: 0.62, pad: "padC", flower: "lotusHalf", size: 0.46, tint: LILAC },
      { fx: -0.33, z: -3.2, r: 0.52, pad: "padA" },
      { fx: -0.84, z: -4.4, r: 0.70, pad: "padB", flower: "lotusOpen", size: 0.52, tint: CREAM },
      { fx: 0.84, z: 1.5, r: 0.60, pad: "padB" },
      { fx: 0.60, z: 0.0, r: 0.66, pad: "padA", flower: "lotusOpen", size: 0.50, tint: LILAC },
      { fx: 0.92, z: -2.2, r: 0.62, pad: "padC", flower: "lotusHalf", size: 0.44, tint: PINK },
      { fx: 0.46, z: -4.2, r: 0.56, pad: "padB", flower: "lotusBud", size: 0.44, tint: LILAC, dx: 0.28 },
      { fx: 0.72, z: -6.6, r: 0.74, pad: "padA", flower: "lotusOpen", size: 0.56, tint: PINK },
      { fx: -0.52, z: -8.2, r: 0.78, pad: "padC", flower: "lotusOpen", size: 0.58, tint: PINK },
      { fx: 0.20, z: -9.6, r: 0.70, pad: "padB" },
    ],
  };
  const NP = SCENE.pads.length;

  // ------------------------------------------------------------------ small math
  const norm = (a) => { const l = Math.hypot(a[0], a[1], a[2]) || 1; return [a[0] / l, a[1] / l, a[2] / l]; };
  const sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
  const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
  const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];

  // ------------------------------------------------------------------ shaders
  const HEAD = `#version 300 es
  precision highp float;`;
  const COMMON = HEAD + `
  uniform vec3 uSun; uniform float uTime;
  vec3 toLin(vec3 c) { return pow(c, vec3(2.2)); }
  vec3 toScreen(vec3 c) { return pow(clamp(c, 0.0, 1.0), vec3(1.0 / 2.2)); }`;
  const QUAD_VS = `#version 300 es
  out vec2 v; void main() { v = vec2((gl_VertexID << 1) & 2, gl_VertexID & 2) * 2.0 - 1.0; gl_Position = vec4(v, 0.0, 1.0); }`;

  // ---- the simulation. uv 0…1 covers SCENE.pool; velocities are in metres per second.
  const SIM = HEAD + `
  in vec2 v; out vec4 o; uniform vec2 uPx, uSize; uniform float uDt;
  uniform vec4 uSeg; uniform vec2 uPush; uniform float uRad;   // the pointer's path this step, its velocity, its width
  float near(vec2 p) { vec2 a = uSeg.xy, b = uSeg.zw - a; float k = clamp(dot(p - a, b) / max(1e-6, dot(b, b)), 0.0, 1.0); vec2 e = p - a - b * k; return exp(-dot(e, e) / (uRad * uRad)); }`;
  const FLOW_FS = SIM + `
  uniform sampler2D uVel; uniform float uCalm;
  void main() {
    vec2 uv = v * 0.5 + 0.5, u = texture(uVel, uv).xy;
    u = texture(uVel, uv - u * uDt / uSize).xy * exp(-uCalm * uDt);
    float k = near(uv * uSize); u = mix(u, uPush, k * min(1.0, length(uPush) * 0.9) * 0.55);
    o = vec4(u, 0.0, 1.0);
  }`;
  const DIV_FS = SIM + `
  uniform sampler2D uVel;
  void main() { vec2 uv = v * 0.5 + 0.5;
    float d = texture(uVel, uv + vec2(uPx.x, 0)).x - texture(uVel, uv - vec2(uPx.x, 0)).x + texture(uVel, uv + vec2(0, uPx.y)).y - texture(uVel, uv - vec2(0, uPx.y)).y;
    o = vec4(d * 0.5, 0, 0, 1); }`;
  const PRESS_FS = SIM + `
  uniform sampler2D uPre, uDiv;
  void main() { vec2 uv = v * 0.5 + 0.5;
    float s = texture(uPre, uv + vec2(uPx.x, 0)).x + texture(uPre, uv - vec2(uPx.x, 0)).x + texture(uPre, uv + vec2(0, uPx.y)).x + texture(uPre, uv - vec2(0, uPx.y)).x;
    o = vec4((s - texture(uDiv, uv).x) * 0.25, 0, 0, 1); }`;
  const PROJ_FS = SIM + `
  uniform sampler2D uVel, uPre;
  void main() { vec2 uv = v * 0.5 + 0.5, u = texture(uVel, uv).xy;
    u -= 0.5 * vec2(texture(uPre, uv + vec2(uPx.x, 0)).x - texture(uPre, uv - vec2(uPx.x, 0)).x, texture(uPre, uv + vec2(0, uPx.y)).x - texture(uPre, uv - vec2(0, uPx.y)).x);
    vec2 e = min(uv, 1.0 - uv); u *= smoothstep(0.0, 0.03, min(e.x, e.y)); o = vec4(u, 0, 1); }`;
  // Height of the surface (x) and how fast it is moving (y).
  const WAVE_FS = SIM + `
  uniform sampler2D uWave, uVel; uniform float uC2, uFade; uniform vec4 uDrop;
  void main() {
    vec2 uv = v * 0.5 + 0.5, s = texture(uWave, uv).xy;
    float l = texture(uWave, uv + vec2(uPx.x, 0)).x + texture(uWave, uv - vec2(uPx.x, 0)).x + texture(uWave, uv + vec2(0, uPx.y)).x + texture(uWave, uv - vec2(0, uPx.y)).x;
    float l2 = texture(uWave, uv + uPx).x + texture(uWave, uv - uPx).x + texture(uWave, uv + vec2(uPx.x, -uPx.y)).x + texture(uWave, uv + vec2(-uPx.x, uPx.y)).x;
    float lap = (l * 4.0 + l2 - 20.0 * s.x) / 6.0;
    s.y += lap * uC2; s.y *= exp(-uFade * uDt); 
    // the pointer piles water up in front of it and leaves a hollow behind
    vec2 p = uv * uSize, a = uSeg.zw - p; float sp = length(uPush);
    if (sp > 0.01) { float k = near(p); s.y += k * clamp(-dot(a, uPush / sp) / uRad, -1.0, 1.0) * min(sp, 3.0) * uDt * 0.9; }
    if (uDrop.w > 0.0) { vec2 e = p - uDrop.xy; float q = dot(e, e) / (uDrop.z * uDrop.z); s.y -= uDrop.w * (1.0 - q) * exp(-q); }
    s.x += s.y * uDt; s.x *= 1.0 - 0.35 * uDt;
    vec2 e = min(uv, 1.0 - uv); s *= smoothstep(0.0, 0.05, min(e.x, e.y));
    o = vec4(s, 0, 1);
  }`;

  // ---- the water
  const LAKE_FS = COMMON + `
  in vec2 v; out vec4 o;
  uniform vec3 uEye, uRight, uUp, uFwd; uniform vec2 uTan, uRes; uniform float uPix, uWaves, uBend, uLift, uSim;
  uniform vec4 uPads[${NP}], uPool; uniform vec2 uCell;
  uniform sampler2D uWave, uVel, uBed, uMirror;

  float hash2(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
  float noise2(vec2 p) { vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f);
    return mix(mix(hash2(i), hash2(i + vec2(1, 0)), f.x), mix(hash2(i + vec2(0, 1)), hash2(i + 1.0), f.x), f.y); }

  // The sky as the water sees it (matches the page's CSS sky), with soft clouds to mirror.
  vec3 skyCol(vec3 r) {
    float y = r.y;
    vec3 c = mix(toLin(vec3(0.985, 0.87, 0.925)), toLin(vec3(0.905, 0.84, 0.965)), smoothstep(0.02, 0.16, y));
    c = mix(c, toLin(vec3(0.785, 0.84, 0.985)), smoothstep(0.12, 0.34, y));
    c = mix(c, toLin(vec3(0.62, 0.83, 0.975)), smoothstep(0.30, 0.75, y));
    vec2 q = r.xz / (y + 0.22); float n = noise2(q * vec2(1.1, 0.9) + uTime * 0.012) * 0.62 + noise2(q * 2.6 + 9.0) * 0.38;
    return mix(c, vec3(1.0, 0.975, 0.985), smoothstep(0.50, 0.80, n) * 0.55 * smoothstep(0.02, 0.2, y));
  }

  // Slope of the lake at p. Waves smaller than a pixel are dropped, and their
  // roughness is returned in z to widen the sun's shine instead.
  vec3 waves(vec2 p, vec2 dir, float across, float along) {
    vec2 g = vec2(0.0); float lost = 0.0, w = 1.0, f = 0.50, it = 0.0, sp = 0.70, sum = 0.0;
    vec2 q = p;
    for (int i = 0; i < 12; i++) {
      vec2 D = vec2(sin(it), cos(it)); D.x *= 0.45; D = normalize(D);     // long crests lying across the view
      float x = dot(D, q) * f + uTime * sp, e = exp(sin(x) - 1.0) * cos(x);
      float a = abs(dot(D, dir)), foot = f * (a * along + (1.0 - a) * across), keep = exp(-foot * foot * 0.55);
      g += D * e * f * w * keep; lost += f * f * w * w * 0.10 * (1.0 - keep * keep);
      q -= D * e * w * 0.16; sum += w;
      w *= 0.74; f *= 1.31; sp *= 1.085; it += 2.399;
    }
    return vec3(g / sum * uWaves * 6.0, lost / (sum * sum) * uWaves * uWaves * 36.0);
  }

  void main() {
    vec3 d = normalize(uFwd + uRight * v.x * uTan.x + uUp * v.y * uTan.y);
    if (d.y > -0.0015) { o = vec4(0.0); return; }
    float t = -uEye.y / d.y; vec3 p = uEye + d * t;
    vec2 dir = normalize(d.xz);
    float across = t * uPix, along = across / max(0.02, -d.y);
    vec3 s = waves(p.xz, dir, across, along);
    // the cursor's ripple, from the simulation
    vec2 uv = (p.xz - uPool.xy) / uPool.zw, wake = vec2(0.0); float lift = 0.0;
    if (uSim > 0.5 && all(greaterThan(uv, vec2(0.0))) && all(lessThan(uv, vec2(1.0)))) {
      vec2 px = uCell / uPool.zw; vec2 rim = min(uv, 1.0 - uv); float soft = smoothstep(0.0, 0.06, min(rim.x, rim.y)) / (1.0 + along * along * 5.0);
      vec2 gh = vec2(texture(uWave, uv + vec2(px.x, 0)).x - texture(uWave, uv - vec2(px.x, 0)).x, texture(uWave, uv + vec2(0, px.y)).x - texture(uWave, uv - vec2(0, px.y)).x) / (2.0 * uCell);
      vec2 u = texture(uVel, uv).xy;
      wake = (gh * uLift + u * uBend) * soft; wake *= 1.0 / (1.0 + length(wake) * 1.1); lift = texture(uWave, uv).x * soft;
    }
    s.xy += wake;
    vec3 N = normalize(vec3(-s.x, 1.0, -s.y));
    float cosv = clamp(dot(N, -d), 0.0, 1.0), F = 0.10 + 0.90 * pow(1.0 - cosv, 3.6);
    vec3 R = reflect(d, N); R.y = abs(R.y) + 0.004; R = normalize(R);
    vec3 ref = skyCol(R);
    // how far this ripple shifts what is seen in and through the water, on the screen
    vec2 sc = gl_FragCoord.xy / uRes, off = vec2(dot(s.xy, uRight.xz), dot(s.xy, dir) * 0.6) * min(1.0, 7.0 / t);
    vec4 mir = texture(uMirror, sc + off * vec2(0.16, 0.30));
    ref = ref * (1.0 - mir.a * 0.92) + toLin(mir.rgb / max(mir.a, 1e-3)) * mir.a * 0.92;
    // the lake's own colour: clear mint near you, periwinkle further out
    vec3 body = mix(toLin(vec3(0.63, 0.89, 0.86)), toLin(vec3(0.66, 0.80, 0.955)), smoothstep(5.0, 30.0, t));
    body = mix(body, toLin(vec3(0.80, 0.76, 0.96)), 0.45 * noise2(p.xz * vec2(0.16, 0.30) + uTime * 0.03));
    vec4 bed = texture(uBed, sc + off * vec2(0.13, 0.20));
    vec3 under = mix(body, toLin(bed.rgb), bed.a * (1.0 - smoothstep(8.0, 24.0, t)));
    vec3 col = mix(under, ref, F);
    // light catches the front of each ripple, and its back falls into soft shade
    float face = dot(wake, -dir) + dot(wake, uRight.xz) * 0.35;
    col = mix(col, vec3(1.0, 0.97, 0.99), clamp(face * 1.5, 0.0, 0.55));
    col = mix(col, col * toLin(vec3(0.70, 0.72, 0.93)), clamp(-face * 1.8, 0.0, 0.55));
    // the sun's glitter: how close this ripple is to the angle that mirrors the sun
    vec3 Hv = normalize(uSun - d); vec2 want = -Hv.xz / max(0.05, Hv.y), miss = s.xy - want;
    float var = 0.0022 + s.z;
    float glint = exp(-dot(miss, miss) / (2.0 * var)) / (var * 210.0);
    vec2 cell = p.xz * vec2(9.0, 5.0); float sp = hash2(floor(cell)), tw = pow(max(0.0, sin(uTime * (1.5 + sp * 3.0) + sp * 40.0)), 12.0);
    glint += tw * step(0.55, sp) * smoothstep(0.42, 0.05, length(fract(cell) - 0.5)) * exp(-dot(want, want) * 26.0) * 2.4 / (1.0 + along * 14.0);
    col += toLin(vec3(1.0, 0.94, 0.90)) * min(1.6, glint) * (0.25 + 0.75 * F);
    // soft shade the lily pads cast on the water
    for (int i = 0; i < ${NP}; i++) { vec2 e = p.xz - uPads[i].xy - vec2(0.04, 0.10); float r = uPads[i].z; col *= 1.0 - 0.30 * smoothstep(r * 1.28, r * 0.80, length(e)); }
    // far water melts into the sky behind the canvas
    float al = smoothstep(0.0015, 0.050, -d.y);
    o = vec4(toScreen(col) * al, al);
  }`;

  // ---- the models: flowers, pads, lake floor and stones
  const MODEL_VS = `#version 300 es
  precision highp float;
  layout(location = 0) in vec3 aP; layout(location = 1) in vec3 aN; layout(location = 2) in vec2 aT; layout(location = 3) in vec4 aC;
  uniform mat4 uVP; uniform vec4 uPlace, uPool; uniform vec3 uSway; uniform vec2 uCell; uniform float uFlip, uSim, uFloat, uLean; uniform sampler2D uWave;
  out vec3 vN, vP, vL; out vec2 vT; out vec4 vC;
  void main() {
    float c = cos(uPlace.w), s = sin(uPlace.w); mat3 Y = mat3(c, 0, -s, 0, 1, 0, s, 0, c);
    float lc = cos(uLean), ls = sin(uLean); mat3 X = mat3(1, 0, 0, 0, lc, ls, 0, -ls, lc);   // flowers lean toward the viewer
    vec3 p = X * Y * aP * uSway.z, n = X * Y * aN; vL = aP * uSway.z;
    float up = max(0.0, p.y); p.x += uSway.x * up; p.z += uSway.y * up;
    p += uPlace.xyz;
    if (uFloat > 0.0 && uSim > 0.5) {                    // ride on the ripples, tilting with them
      vec2 uv = (uPlace.xz - uPool.xy) / uPool.zw, k = 5.0 * uCell / uPool.zw;
      float h = textureLod(uWave, uv, 0.0).x;
      vec2 g = vec2(textureLod(uWave, uv + vec2(k.x, 0), 0.0).x - textureLod(uWave, uv - vec2(k.x, 0), 0.0).x, textureLod(uWave, uv + vec2(0, k.y), 0.0).x - textureLod(uWave, uv - vec2(0, k.y), 0.0).x) / (10.0 * uCell);
      g = clamp(g, -0.045, 0.045); vec2 e = p.xz - uPlace.xz;   // small, so stems stay under water
      p.y += (clamp(h * 0.35, -0.012, 0.028) + dot(g, e)) * uFloat; p.xz -= g * max(0.0, p.y) * uFloat * 1.3;
    }
    vP = p; vN = n; vT = aT; vC = aC;
    if (p.y < 0.0) p.y *= 0.75;                          // water makes the floor look nearer
    p.y *= uFlip; gl_Position = uVP * vec4(p, 1.0);
  }`;
  const MODEL_FS = COMMON + `
  in vec3 vN, vP, vL; in vec2 vT; in vec4 vC; out vec4 o;
  uniform vec3 uEye, uTint; uniform float uHas, uHasN, uClip, uKind, uShade; uniform sampler2D uTex, uNrm;
  vec3 bump(vec3 N) {                                     // normal map without stored tangents
    vec3 dp1 = dFdx(vP), dp2 = dFdy(vP); vec2 d1 = dFdx(vT), d2 = dFdy(vT);
    vec3 a = cross(dp2, N), b = cross(N, dp1), T = a * d1.x + b * d2.x, B = a * d1.y + b * d2.y;
    float k = inversesqrt(max(1e-12, max(dot(T, T), dot(B, B)))); vec3 m = texture(uNrm, vT).xyz * 2.0 - 1.0;
    return normalize(T * k * m.x + B * k * m.y + N * max(0.2, m.z));
  }
  float caustic(vec2 p) {                                 // light the ripples focus on the lake floor
    vec2 q = p * 2.1; float a = uTime * 0.55, c = 0.0;
    for (int i = 0; i < 3; i++) { float f = float(i); q += vec2(sin(q.y * 1.3 + a + f * 1.7), cos(q.x * 1.2 - a * 0.9 + f * 2.3)) * 0.55; c += pow(1.0 - abs(sin(q.x + q.y * 0.6 + f)), 7.0); }
    return c / 3.0;
  }
  void main() {
    if (uClip * vP.y < 0.0) discard;
    vec3 N = normalize(vN); if (uKind < 0.5 && !gl_FrontFacing) N = -N;
    if (uHasN > 0.5) N = bump(N);
    vec4 tx = uHas > 0.5 ? texture(uTex, vT) : vec4(1.0);
    float petal = uKind < 0.5 ? step(vT.x, 0.955) : 0.0;          // the rest of a flower: stem, seed pod, golden stamens
    vec3 base = toLin(tx.rgb * vC.rgb) * mix(vec3(1.0), toLin(uTint), petal); float ao = vC.a;
    if (uKind < 0.5) { base = mix(base, toLin(mix(vec3(1.0, 0.95, 0.98), uTint, 0.5)), 0.25 * petal); ao = mix(ao, 1.0, 0.35); }   // pastel petals
    else if (uKind < 1.5) base = mix(base, toLin(vec3(0.74, 0.93, 0.83)), 0.30);                                       // minty pads
    vec3 V = normalize(uEye - vP), L = normalize(uSun + vec3(0.0, 0.55, 0.55));      // the sun, softened toward the viewer
    float front = max(0.0, dot(N, L)), back = max(0.0, dot(-N, uSun)), sky = 0.5 + 0.5 * N.y;
    vec3 light = toLin(vec3(1.0, 0.96, 0.95)) * 0.74 * front + mix(toLin(vec3(0.93, 0.85, 0.95)), toLin(vec3(0.88, 0.95, 1.0)), sky) * 0.56 * mix(0.45, 1.0, ao);
    vec3 c;
    if (uKind < 0.5) {                                    // petals: thin, so light glows through them
      c = base * light + base * base * toLin(vec3(1.0, 0.90, 0.92)) * 0.55 * back * mix(0.5, 1.0, ao);
      c += vec3(1.0) * 0.07 * pow(1.0 - max(0.0, dot(N, V)), 3.0);
    } else if (uKind < 1.5) {                             // pads: waxy
      c = base * light; vec3 H = normalize(L + V);
      c += vec3(0.95, 1.0, 1.0) * 0.16 * pow(max(0.0, dot(N, H)), 38.0);
      c *= 1.0 - 0.50 * smoothstep(uShade * 1.2, uShade * 0.1, length(vL.xz)) * step(0.001, uShade);
    } else c = base * light;
    float a = 1.0;
    if (vP.y < 0.0) {                                     // under water: caustics, then the water's own tint with depth
      float dp = -vP.y; c *= 0.90 + 0.75 * caustic(vP.xz) * exp(-dp * 1.3);
      float path = dp * 1.9; vec3 water = toLin(vec3(0.60, 0.88, 0.86)); c = mix(water, c, exp(-path * vec3(1.05, 0.62, 0.66)));
      a = exp(-path * 0.42); if (uKind > 1.5) a *= smoothstep(8.9, 7.0, vP.z);   // the floor fades out before its near edge
    }
    o = vec4(toScreen(c), 1.0) * vec4(vec3(1.0), 1.0); if (uClip < 0.0) o.a = a;
  }`;

  // ------------------------------------------------------------------ the scene
  function Scene(host) {
    const M = window.LakeModels;
    const canvas = document.createElement("canvas");
    canvas.className = "ground-gl"; canvas.setAttribute("aria-hidden", "true");
    const gl = canvas.getContext("webgl2", { alpha: true, premultipliedAlpha: true, antialias: true, powerPreference: "high-performance" });
    if (!gl) throw new Error("no WebGL2");
    if (!M) throw new Error("js/lake-models.js is missing");
    host.appendChild(canvas);

    function program(vs, fs) {
      const p = gl.createProgram();
      [[gl.VERTEX_SHADER, vs], [gl.FRAGMENT_SHADER, fs]].forEach(([k, src]) => { const s = gl.createShader(k); gl.shaderSource(s, src); gl.compileShader(s); gl.attachShader(p, s);
        if (!gl.getShaderParameter(s, gl.COMPILE_STATUS) && !gl.isContextLost()) throw new Error(gl.getShaderInfoLog(s)); });
      gl.linkProgram(p); if (!gl.getProgramParameter(p, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(p));
      const u = {}; let unit = 0; gl.useProgram(p);
      for (let i = 0, n = gl.getProgramParameter(p, gl.ACTIVE_UNIFORMS); i < n; i++) {
        const a = gl.getActiveUniform(p, i), nm = a.name.replace("[0]", ""); u[nm] = gl.getUniformLocation(p, nm);
        if (a.type === gl.SAMPLER_2D) { gl.uniform1i(u[nm], unit); u["$" + nm] = unit++; }
      }
      return { p, u };
    }
    const lake = program(QUAD_VS, LAKE_FS), model = program(MODEL_VS, MODEL_FS), quad = gl.createVertexArray();
    const bind = (pr, name, tex) => { gl.activeTexture(gl.TEXTURE0 + pr.u["$" + name]); gl.bindTexture(gl.TEXTURE_2D, tex); };

    // ---- models and their textures
    const blank = gl.createTexture(); gl.bindTexture(gl.TEXTURE_2D, blank); gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, 1, 1, 0, gl.RGBA, gl.UNSIGNED_BYTE, new Uint8Array([255, 255, 255, 255]));
    const aniso = gl.getExtension("EXT_texture_filter_anisotropic"), tex = {};
    let still = 0;
    Object.keys(M.textures || {}).forEach((k) => {
      const im = new Image(), t = { id: blank }; tex[k] = t; still++;
      im.onload = () => {
        if (gl.isContextLost()) return;
        const id = gl.createTexture(); gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D, id);
        gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, im); gl.generateMipmap(gl.TEXTURE_2D);
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR);
        if (aniso) gl.texParameterf(gl.TEXTURE_2D, aniso.TEXTURE_MAX_ANISOTROPY_EXT, 8);
        t.id = id; if (!--still && REDUCE) render(0, 0, 0);
      };
      im.src = M.textures[k];
    });
    const meshes = {};
    function mesh(name) {
      if (name in meshes) return meshes[name];
      const m = M.names.includes(name) && M.mesh(name); if (!m) return (meshes[name] = null);
      const vao = gl.createVertexArray(); gl.bindVertexArray(vao);
      const at = (i, data, n, type, nz) => { gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer()); gl.bufferData(gl.ARRAY_BUFFER, data, gl.STATIC_DRAW); gl.enableVertexAttribArray(i); gl.vertexAttribPointer(i, n, type, nz, 0, 0); };
      at(0, m.position, 3, gl.FLOAT, false); at(1, m.normal, 3, gl.FLOAT, false); at(2, m.uv, 2, gl.FLOAT, false); at(3, m.color, 4, gl.UNSIGNED_BYTE, true);
      gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, gl.createBuffer()); gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, m.index, gl.STATIC_DRAW); gl.bindVertexArray(null);
      return (meshes[name] = { vao, n: m.index.length, type: m.index instanceof Uint32Array ? gl.UNSIGNED_INT : gl.UNSIGNED_SHORT, tex: m.texture });
    }
    const FLOOR = M.names.filter((n) => /^(bed|stones|weeds|pebbles)/.test(n));
    FLOOR.concat(SCENE.pads.map((q) => q.pad), SCENE.pads.map((q) => q.flower).filter(Boolean)).forEach(mesh);

    // ---- drawing targets
    function target(w, h, float, depth) {
      const id = gl.createTexture(); gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D, id);
      if (float) gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA16F, w, h, 0, gl.RGBA, gl.HALF_FLOAT, null);
      else gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, w, h, 0, gl.RGBA, gl.UNSIGNED_BYTE, null);
      [[gl.TEXTURE_MIN_FILTER, gl.LINEAR], [gl.TEXTURE_MAG_FILTER, gl.LINEAR], [gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE], [gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE]].forEach(([k, val]) => gl.texParameteri(gl.TEXTURE_2D, k, val));
      const fb = gl.createFramebuffer(); gl.bindFramebuffer(gl.FRAMEBUFFER, fb); gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, id, 0);
      let rb = null; if (depth) { rb = gl.createRenderbuffer(); gl.bindRenderbuffer(gl.RENDERBUFFER, rb); gl.renderbufferStorage(gl.RENDERBUFFER, gl.DEPTH_COMPONENT24, w, h); gl.framebufferRenderbuffer(gl.FRAMEBUFFER, gl.DEPTH_ATTACHMENT, gl.RENDERBUFFER, rb); }
      const ok = gl.checkFramebufferStatus(gl.FRAMEBUFFER) === gl.FRAMEBUFFER_COMPLETE;
      gl.clearColor(0, 0, 0, 0); gl.clear(gl.COLOR_BUFFER_BIT); gl.bindFramebuffer(gl.FRAMEBUFFER, null);
      return { id, fb, rb, w, h, ok, free() { gl.deleteTexture(id); gl.deleteFramebuffer(fb); if (rb) gl.deleteRenderbuffer(rb); } };
    }
    const pair = (w, h) => { const p = { a: target(w, h, true), b: target(w, h, true), flip() { const t = p.a; p.a = p.b; p.b = t; } }; return p; };

    // ---- the simulation: flow (velocity, on a coarser grid) and waves (height)
    const RIP = SCENE.ripple, size = [SCENE.pool.width, SCENE.pool.depth], POOL = { x: [-size[0] / 2], z: [0], cell: SCENE.pool.cell };
    let sim = null;
    if (!REDUCE && (gl.getExtension("EXT_color_buffer_float") || gl.getExtension("EXT_color_buffer_half_float"))) {
      const w = Math.round(size[0] / POOL.cell), h = Math.round(size[1] / POOL.cell), w2 = w >> 1, h2 = h >> 1;
      const s = { w, h, w2, h2, wave: pair(w, h), vel: pair(w2, h2), pre: pair(w2, h2), div: target(w2, h2, true) };
      if (s.div.ok && s.wave.a.ok) { sim = s; s.flow = program(QUAD_VS, FLOW_FS); s.dv = program(QUAD_VS, DIV_FS); s.press = program(QUAD_VS, PRESS_FS); s.proj = program(QUAD_VS, PROJ_FS); s.waves = program(QUAD_VS, WAVE_FS); }
    }
    let quiet = 99;                       // seconds since the water was last touched
    const drops = [];                     // rings waiting to be dropped: [x, z, radius, strength]
    const seg = [0, 0, 0, 0]; let push = [0, 0];
    function pass(pr, to, w, h, dt, set) {
      gl.useProgram(pr.p); gl.bindFramebuffer(gl.FRAMEBUFFER, to.fb); gl.viewport(0, 0, w, h); const u = pr.u;
      if (u.uPx) gl.uniform2f(u.uPx, 1 / w, 1 / h); if (u.uSize) gl.uniform2fv(u.uSize, size); if (u.uDt) gl.uniform1f(u.uDt, dt);
      if (u.uSeg) gl.uniform4fv(u.uSeg, seg); if (u.uPush) gl.uniform2fv(u.uPush, push); if (u.uRad) gl.uniform1f(u.uRad, RIP.radius);
      set(u); gl.drawArrays(gl.TRIANGLES, 0, 3);
    }
    function step(dt) {
      const s = sim; gl.disable(gl.DEPTH_TEST); gl.disable(gl.BLEND); gl.bindVertexArray(quad);
      pass(s.flow, s.vel.b, s.w2, s.h2, dt, (u) => { bind(s.flow, "uVel", s.vel.a.id); gl.uniform1f(u.uCalm, RIP.calm); }); s.vel.flip();
      pass(s.dv, s.div, s.w2, s.h2, dt, () => bind(s.dv, "uVel", s.vel.a.id));
      for (let i = 0; i < 8; i++) { pass(s.press, s.pre.b, s.w2, s.h2, dt, () => { bind(s.press, "uPre", s.pre.a.id); bind(s.press, "uDiv", s.div.id); }); s.pre.flip(); }
      pass(s.proj, s.vel.b, s.w2, s.h2, dt, () => { bind(s.proj, "uVel", s.vel.a.id); bind(s.proj, "uPre", s.pre.a.id); }); s.vel.flip();
      const k = drops.shift() || [0, 0, 1, 0];
      pass(s.waves, s.wave.b, s.w, s.h, dt, (u) => { bind(s.waves, "uWave", s.wave.a.id); bind(s.waves, "uVel", s.vel.a.id);
        gl.uniform1f(u.uC2, RIP.speed * RIP.speed * dt / (POOL.cell * POOL.cell)); gl.uniform1f(u.uFade, RIP.fade); gl.uniform4fv(u.uDrop, k); }); s.wave.flip();
    }

    const tanH = Math.tan(SCENE.fov * Math.PI / 360);
    let lost = false, asp = 1, rest = SCENE.eye, pads = [], sized = false, bed = null, mirror = null;
    function resize() {
      const cw = Math.max(1, canvas.clientWidth), ch = Math.max(1, canvas.clientHeight);
      let k = Math.min(window.devicePixelRatio || 1, 1.5); k = Math.min(k, Math.sqrt(SCENE.maxPixels / (cw * ch)));
      canvas.width = Math.max(2, Math.round(cw * k)); canvas.height = Math.max(2, Math.round(ch * k));
      asp = cw / ch;
      const dir = norm(sub(SCENE.eye, SCENE.target)), need = SCENE.minHalfWidth / (tanH * asp), have = SCENE.eye[2] - 1;
      const back = Math.min(SCENE.maxBack, Math.max(0, need - have));
      rest = [SCENE.eye[0], SCENE.eye[1] + back * 0.05, SCENE.eye[2] + back * dir[2]];
      POOL.z[0] = rest[2] - SCENE.pool.near - size[1];
      const small = asp < 0.9 ? 0.82 : 1;                  // slightly smaller plants on phones
      pads = SCENE.pads.map((c, i) => Object.assign({}, c, { x: c.fx * (rest[2] - c.z) * tanH * asp, rot: (i * 2.399) % 6.283, r: c.r * small, size: (c.size || 0) * small }));
      if (bed) { bed.free(); mirror.free(); }
      const bw = Math.max(2, Math.round(canvas.width * 0.6)), bh = Math.max(2, Math.round(canvas.height * 0.6));
      bed = target(bw, bh, false, true); mirror = target(bw, bh, false, true);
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
    // where a point of the page touches the water, in metres from the pool's corner (null: not on the water)
    function onWater(cx, cy, b) {
      if (!cam || cx < b.left || cx > b.right || cy > b.bottom || cy < b.top) return null;
      const d = ray(((cx - b.left) / b.width) * 2 - 1, 1 - ((cy - b.top) / b.height) * 2); if (d[1] > -0.03) return null;
      const t = -cam.eye[1] / d[1]; return [cam.eye[0] + d[0] * t - POOL.x[0], cam.eye[2] + d[2] * t - POOL.z[0]];
    }

    const sunEl = document.querySelector(".sun-rig .hero-sun");
    let sun = norm([-0.4, 0.37, -1]);
    const t0 = performance.now();
    let mx = -1, my = -1, was = null, before = t0, nextDrop = 2.5, bank = 0;

    function drawModel(name, place, sway, o) {
      const m = mesh(name); if (!m) return; const u = model.u, t = m.tex && tex[m.tex], n = m.tex && tex[m.tex + "Normal"];
      gl.uniform4fv(u.uPlace, place); gl.uniform3fv(u.uSway, sway); gl.uniform3fv(u.uTint, o.tint || [1, 1, 1]);
      gl.uniform1f(u.uKind, o.kind); gl.uniform1f(u.uShade, o.shade || 0); gl.uniform1f(u.uFloat, o.float || 0); gl.uniform1f(u.uLean, o.lean || 0);
      gl.uniform1f(u.uHas, t ? 1 : 0); gl.uniform1f(u.uHasN, n && n.id !== blank ? 1 : 0);
      bind(model, "uTex", t ? t.id : blank); bind(model, "uNrm", n ? n.id : blank);
      gl.bindVertexArray(m.vao); gl.drawElements(gl.TRIANGLES, m.n, m.type, 0);
    }

    function render(px, py, p) {
      if (lost) return;
      if (!sized) resize();
      const now = performance.now(), T = REDUCE ? 8 : (now - t0) / 1000, box = canvas.getBoundingClientRect(), c = look(px, py, p || 0);
      const dt = Math.min(0.05, (now - before) / 1000); before = now;
      if (sunEl && box.height) {   // the page's sun, turned into a direction in the scene
        const s = sunEl.getBoundingClientRect();
        const d = ray(((s.left + s.width / 2 - box.left) / box.width) * 2 - 1, 1 - ((s.top + s.height / 2 - box.top) / box.height) * 2);
        sun = norm([d[0], Math.max(0.10, d[1]), d[2]]);
      }

      // The pointer pushes the water along its path since the last frame.
      if (sim) {
        const at = mx < 0 ? null : onWater(mx, my, box);
        if (at && was) {
          const dx = at[0] - was[0], dz = at[1] - was[1], L = Math.hypot(dx, dz);
          if (L > 0.004) {
            const v = Math.min(3.2, L / Math.max(dt, 0.008) * RIP.push * 0.42);
            seg[0] = was[0]; seg[1] = was[1]; seg[2] = at[0]; seg[3] = at[1]; push = [dx / L * v, dz / L * v]; quiet = 0;
          } else push = [0, 0];
        } else push = [0, 0];
        was = at;
        if (T > nextDrop) { drops.push([(Math.random() * 1.2 - 0.6) * 9 * tanH * asp - POOL.x[0], 1.5 - Math.random() * 7 - POOL.z[0], 0.16, 0.16]); quiet = 0; nextDrop = T + 4 + Math.random() * 4; }
        if (drops.length) quiet = 0;
        if (quiet < 7) { bank = Math.min(bank + dt, 0.034); let n = 0; while (bank >= 0.0082 && n++ < 4) { step(1 / 120); bank -= 1 / 120; } }
        quiet += dt;
      }

      const e = c.eye, f = c.f, r = c.r, up = c.u, near = 0.5, farP = 70;
      const sx = 1 / (tanH * asp), sy = 1 / tanH, A = (farP + near) / (near - farP), B = 2 * farP * near / (near - farP);
      const VP = [r[0] * sx, up[0] * sy, -f[0] * A, f[0], r[1] * sx, up[1] * sy, -f[1] * A, f[1], r[2] * sx, up[2] * sy, -f[2] * A, f[2],
        -dot(r, e) * sx, -dot(up, e) * sy, dot(f, e) * A + B, -dot(f, e)];
      const pool = [POOL.x[0], POOL.z[0], size[0], size[1]], hasSim = sim ? 1 : 0;
      const place = pads.map((q, i) => [q.x + Math.sin(T * 0.21 + i * 1.7) * 0.05, 0.012, q.z + Math.cos(T * 0.17 + i * 2.3) * 0.05, q.rot + Math.sin(T * 0.11 + i) * 0.08]);
      const ready = () => {
        gl.useProgram(model.p); const u = model.u; gl.uniformMatrix4fv(u.uVP, false, VP); gl.uniform3fv(u.uSun, sun); gl.uniform3fv(u.uEye, e); gl.uniform1f(u.uTime, T);
        gl.uniform4fv(u.uPool, pool); gl.uniform2f(u.uCell, POOL.cell, POOL.cell); gl.uniform1f(u.uSim, hasSim); bind(model, "uWave", sim ? sim.wave.a.id : blank);
        gl.enable(gl.DEPTH_TEST); gl.disable(gl.BLEND);
      };
      const floor = () => FLOOR.forEach((n) => drawModel(n, [0, 0, 0, 0], [0, 0, 1], { kind: 2 }));
      const leaves = () => pads.forEach((q, i) => drawModel(q.pad, place[i], [0, 0, q.r], { kind: 1, float: 1, shade: q.flower && !q.dx ? q.size * 0.9 : 0 }));
      const flowers = () => pads.forEach((q, i) => {
        if (!q.flower) return;
        const open = q.flower === "lotusOpen";
        drawModel(open && q.z < -4 && mesh("lotusOpenLow") ? "lotusOpenLow" : q.flower, [place[i][0] + (q.dx || 0), open ? 0.065 : 0.03, place[i][2] + (q.dx ? 0.12 : 0), q.rot * 1.7 + 0.6], [Math.sin(T * 0.7 + i * 2) * 0.03, Math.cos(T * 0.6 + i) * 0.03, q.size], { kind: 0, float: 1, tint: q.tint, lean: open ? SCENE.lean : 0 });
      });

      // 1. what lies under the water   2. what is mirrored in it
      gl.clearColor(0, 0, 0, 0); ready();
      gl.bindFramebuffer(gl.FRAMEBUFFER, bed.fb); gl.viewport(0, 0, bed.w, bed.h); gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
      gl.uniform1f(model.u.uFlip, 1); gl.uniform1f(model.u.uClip, -1); floor(); leaves(); flowers();
      gl.bindFramebuffer(gl.FRAMEBUFFER, mirror.fb); gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
      gl.uniform1f(model.u.uFlip, -1); gl.uniform1f(model.u.uClip, 1); flowers(); if (mesh("stones")) drawModel("stones", [0, 0, 0, 0], [0, 0, 1], { kind: 2 });

      // 3. the water itself
      gl.bindFramebuffer(gl.FRAMEBUFFER, null); gl.viewport(0, 0, canvas.width, canvas.height); gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
      gl.disable(gl.DEPTH_TEST); gl.useProgram(lake.p); const u = lake.u;
      gl.uniform3fv(u.uEye, e); gl.uniform3fv(u.uRight, r); gl.uniform3fv(u.uUp, up); gl.uniform3fv(u.uFwd, f);
      gl.uniform2f(u.uTan, tanH * asp, tanH); gl.uniform1f(u.uPix, 2 * tanH / canvas.height); gl.uniform2f(u.uRes, canvas.width, canvas.height);
      gl.uniform1f(u.uTime, T); gl.uniform1f(u.uWaves, SCENE.waves); gl.uniform3fv(u.uSun, sun);
      gl.uniform4fv(u.uPads, place.map((q, i) => [q[0], q[2], pads[i].r, 0]).flat());
      gl.uniform4fv(u.uPool, pool); gl.uniform2f(u.uCell, POOL.cell, POOL.cell); gl.uniform1f(u.uSim, hasSim); gl.uniform1f(u.uBend, RIP.bend); gl.uniform1f(u.uLift, RIP.lift);
      bind(lake, "uWave", sim ? sim.wave.a.id : blank); bind(lake, "uVel", sim ? sim.vel.a.id : blank); bind(lake, "uBed", bed.id); bind(lake, "uMirror", mirror.id);
      gl.bindVertexArray(quad); gl.drawArrays(gl.TRIANGLES, 0, 3);

      // 4. everything above it
      bind(lake, "uBed", blank); bind(lake, "uMirror", blank);
      ready(); gl.uniform1f(model.u.uFlip, 1); gl.uniform1f(model.u.uClip, 1); if (mesh("stones")) drawModel("stones", [0, 0, 0, 0], [0, 0, 1], { kind: 2 }); leaves(); flowers();
      gl.bindVertexArray(null);
    }

    if (sim) {
      window.addEventListener("pointermove", (e) => { mx = e.clientX; my = e.clientY; }, { passive: true });
      document.addEventListener("mouseout", (e) => { if (!e.relatedTarget) { mx = -1; was = null; } });
      ["pointerup", "pointercancel"].forEach((n) => window.addEventListener(n, (e) => { if (e.pointerType !== "mouse") { mx = -1; was = null; } }, { passive: true }));
      // A click or tap on the water drops a ring there.
      window.addEventListener("pointerdown", (e) => {
        if (e.pointerType !== "mouse") { was = null; mx = e.clientX; my = e.clientY; }
        if (!e.target.closest || !e.target.closest(".hero-stage") || e.target.closest("a, button")) return;
        const at = onWater(e.clientX, e.clientY, canvas.getBoundingClientRect()); if (at) drops.push([at[0], at[1], 0.22, 0.55]);
      }, { passive: true });
    }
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
