/* Props3D — the home hero's ground, silver bench and street lamp as ONE 3D
   scene (assets-3d/ground, bench, lamp .glb) on one transparent WebGL2 canvas,
   seen through one camera that swings toward the cursor.

   - Same renderer as assets-3d/viewer: metallic-roughness PBR with normal and
     ORM maps, vertex colours (COLOR_0), alpha MASK and BLEND, a moon shadow
     map, contact shadows under the props, the lamp's warm point light (it
     lights the moon ground), bloom and ACES tone mapping. No libraries.
   - Unseen Studio's pan: the camera eye moves toward the pointer while it
     keeps looking at the same point, so the near crater rims, the props and the
     far ridges slide past each other at their true depths.
   - The bench and lamp are planted on the moon ground: their height is ray-cast from
     the ground mesh and their feet sink a couple of centimetres. Where they
     stand is worked out from the canvas shape (SCENE.props[].fx = how far
     out toward the edge of the view), so they stay in frame on any screen.
   - Until all three models are ready — or without WebGL2 / float render
     targets, or with Save-Data on — the SVG ground and the CSS bench and lamp
     stay as the fallback. With reduced motion the scene is drawn once.
   - Over http(s) the .glb files are fetched; opened from the folder (file://)
     the .glb.js copies are loaded instead (assets-3d/source/embed.py). */
(function () {
  "use strict";

  const REDUCE = matchMedia("(prefers-reduced-motion: reduce)").matches;
  const SCENE = {
    ground: "assets-3d/ground/ground.glb?v=3",
    props: [
      // fxNarrow (optional): fx on portrait screens (phones), where the title fills the middle
      // fx: share of the half-width of the view (at the prop's depth) from the centre;
      // half: the prop's own half-width in metres (after scale), so it is never cut off at the edge;
      // scale: drawn size (1 = the model's real size)
      { url: "assets-3d/bench/bench.glb", side: -1, fx: 0.56, fxNarrow: 0.42, z: 3.3, yaw: 0.26, sink: 0.014, half: 1.0, scale: 1.22 },
      { url: "assets-3d/lamp/lamp.glb", side: 1, fx: 0.74, fxNarrow: 0.95, z: 1.4, yaw: -0.42, sink: 0.02, half: 0.42, scale: 1 },
    ],
    eye: [0, 1.55, 11], target: [0, 1.0, -2], fov: 26,     // fov: vertical, degrees, over the bottom `frame` share of the canvas
    frame: 0.66 / 0.92,                                     // the canvas is taller than the view (css .ground-gl) so the lamp's glow is never cut off
    swing: [2.3, 0.6],                                      // eye moves ±x, ±y metres with the cursor
    minHalfWidth: 2.9,                                      // narrow screens: pull back until this much shows…
    maxBack: 6,                                             // …but no further than this (the moon ground ends at z = +22)
    hide: [],                                               // names of ground nodes to leave out, e.g. "Ground_Stones"
    look: { moonI: 1.9, rimI: 0.7, env: 1.0, exposure: 1.25, bloom: 0.45, lampK: 1.1 },
    fog: { color: [0.020, 0.028, 0.060], start: 22, end: 200 },
    bottomFade: 0.16, bottomColor: [9 / 255, 23 / 255, 49 / 255],  // fades into the page navy (#091731)
  };
  const MOON = norm([-0.55, 0.62, 0.56]);  // from the hero moon (upper left, in front)
  const RIM = norm([0.7, 0.35, -0.6]);

  // ------------------------------------------------------------------ math
  function norm(a) { const l = Math.hypot(a[0], a[1], a[2]) || 1; return [a[0] / l, a[1] / l, a[2] / l]; }
  const V = {
    sub: (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]], add: (a, b) => [a[0] + b[0], a[1] + b[1], a[2] + b[2]],
    dot: (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2],
    cross: (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]],
    scale: (a, s) => [a[0] * s, a[1] * s, a[2] * s],
  };
  const M4 = {
    ident() { return new Float32Array([1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1]); },
    mul(a, b) { const o = new Float32Array(16);
      for (let c = 0; c < 4; c++) for (let r = 0; r < 4; r++) {
        let s = 0; for (let k = 0; k < 4; k++) s += a[k * 4 + r] * b[c * 4 + k]; o[c * 4 + r] = s; }
      return o; },
    persp(fovy, asp, n, f) { const t = 1 / Math.tan(fovy / 2), o = new Float32Array(16);
      o[0] = t / asp; o[5] = t; o[10] = (f + n) / (n - f); o[11] = -1; o[14] = 2 * f * n / (n - f); return o; },
    ortho(l, r, b, t, n, f) { const o = M4.ident();
      o[0] = 2 / (r - l); o[5] = 2 / (t - b); o[10] = -2 / (f - n);
      o[12] = -(r + l) / (r - l); o[13] = -(t + b) / (t - b); o[14] = -(f + n) / (f - n); return o; },
    lookAt(e, c, up) { const z = norm(V.sub(e, c)), x = norm(V.cross(up, z)), y = V.cross(z, x);
      return new Float32Array([x[0], y[0], z[0], 0, x[1], y[1], z[1], 0, x[2], y[2], z[2], 0,
        -V.dot(x, e), -V.dot(y, e), -V.dot(z, e), 1]); },
    trs(t, q, s) { const [x, y, z, w] = q, o = new Float32Array(16);
      o[0] = (1 - 2 * (y * y + z * z)) * s[0]; o[1] = 2 * (x * y + z * w) * s[0]; o[2] = 2 * (x * z - y * w) * s[0];
      o[4] = 2 * (x * y - z * w) * s[1]; o[5] = (1 - 2 * (x * x + z * z)) * s[1]; o[6] = 2 * (y * z + x * w) * s[1];
      o[8] = 2 * (x * z + y * w) * s[2]; o[9] = 2 * (y * z - x * w) * s[2]; o[10] = (1 - 2 * (x * x + y * y)) * s[2];
      o[12] = t[0]; o[13] = t[1]; o[14] = t[2]; o[15] = 1; return o; },
    yawAt(p, yaw) { const c = Math.cos(yaw), s = Math.sin(yaw);
      return new Float32Array([c, 0, -s, 0, 0, 1, 0, 0, s, 0, c, 0, p[0], p[1], p[2], 1]); },
    normalMat(m) {
      const a = m[0], b = m[1], c = m[2], d = m[4], e = m[5], f = m[6], g = m[8], h = m[9], i = m[10];
      const A = e * i - f * h, B = -(d * i - f * g), C = d * h - e * g, det = a * A + b * B + c * C;
      return new Float32Array([A / det, B / det, C / det,
        -(b * i - c * h) / det, (a * i - c * g) / det, -(a * h - b * g) / det,
        (b * f - c * e) / det, -(a * f - c * d) / det, (a * e - b * d) / det]); },
    apply(m, p) { return [m[0] * p[0] + m[4] * p[1] + m[8] * p[2] + m[12], m[1] * p[0] + m[5] * p[1] + m[9] * p[2] + m[13],
      m[2] * p[0] + m[6] * p[1] + m[10] * p[2] + m[14]]; },
  };

  // ------------------------------------------------------------------ shaders
  const PBR_VS = `#version 300 es
layout(location=0) in vec3 aPos; layout(location=1) in vec3 aNrm;
layout(location=2) in vec4 aTan; layout(location=3) in vec2 aUV; layout(location=4) in vec4 aCol;
uniform mat4 uModel, uVP, uLightVP; uniform mat3 uNM;
out vec3 vPos; out vec3 vN; out vec4 vT; out vec2 vUV; out vec4 vSh; out vec4 vCol;
void main(){
  vec4 w = uModel * vec4(aPos, 1.0);
  vPos = w.xyz; vN = normalize(uNM * aNrm);
  vT = vec4(normalize(mat3(uModel) * aTan.xyz), aTan.w);
  vUV = aUV; vSh = uLightVP * w; vCol = aCol;
  gl_Position = uVP * w;
}`;
  const PBR_FS = `#version 300 es
precision highp float; precision highp sampler2DShadow;
in vec3 vPos; in vec3 vN; in vec4 vT; in vec2 vUV; in vec4 vSh; in vec4 vCol;
uniform sampler2D tBase, tORM, tNrm, tEmis, tCont; uniform sampler2DShadow tShadow;
uniform bool uHasBase, uHasORM, uHasNrm, uHasTan, uHasEmisTex, uHasOcc, uBlend, uDouble, uUnlit, uRecv;
uniform float uCutoff;
uniform vec4 uBaseF; uniform float uMetal, uRough, uNScale, uOccS, uEmisS; uniform vec3 uEmis;
uniform vec3 uCam, uMoonDir, uMoonCol, uRimDir, uRimCol, uFogCol; uniform vec2 uFog;
uniform int uNPL; uniform vec3 uPLPos[4]; uniform vec3 uPLCol[4]; uniform float uPLRange[4];
uniform float uEnvI, uContPad; uniform mat4 uContVP; uniform vec2 uShadowTexel;
out vec4 frag;
const float PI = 3.14159265;
vec3 sky(vec3 d){
  float y = d.y;
  vec3 zen = vec3(0.030, 0.045, 0.095), hor = vec3(0.120, 0.140, 0.215), gnd = vec3(0.012, 0.014, 0.022);
  vec3 c = y > 0.0 ? mix(hor, zen, pow(clamp(y, 0.0, 1.0), 0.55)) : mix(hor * 0.45, gnd, pow(clamp(-y, 0.0, 1.0), 0.35));
  c += vec3(0.95, 1.00, 1.12) * smoothstep(0.62, 0.90, dot(d, normalize(vec3(-0.45, 0.80, 0.40))));
  c += vec3(0.26, 0.30, 0.40) * smoothstep(0.62, 0.95, dot(d, normalize(vec3(0.65, 0.45, -0.60))));
  c += vec3(0.07, 0.055, 0.045) * exp(-abs(y - 0.03) * 22.0) * (0.6 + 0.4 * d.x);
  return c;
}
vec3 skyIrr(vec3 n){
  vec3 up = vec3(0.070, 0.085, 0.140), dn = vec3(0.016, 0.018, 0.028);
  return mix(dn, up, 0.5 + 0.5 * n.y) + vec3(0.06, 0.066, 0.08) * max(dot(n, normalize(vec3(-0.45, 0.80, 0.40))), 0.0);
}
vec3 envSpec(vec3 R, float r){
  vec3 c = mix(sky(R), skyIrr(R) * 1.1, smoothstep(0.0, 0.85, r));
  float e = mix(1800.0, 6.0, sqrt(r));
  c += uMoonCol * pow(max(dot(R, uMoonDir), 0.0), e) * (e + 2.0) / (2.0 * PI) * 0.006;
  return c;
}
vec2 dfgApprox(float NoV, float r){
  vec4 c0 = vec4(-1.0, -0.0275, -0.572, 0.022), c1 = vec4(1.0, 0.0425, 1.04, -0.04);
  vec4 rr = r * c0 + c1; float a004 = min(rr.x * rr.x, exp2(-9.28 * NoV)) * rr.x + rr.y;
  return vec2(-1.04, 1.04) * a004 + rr.zw;
}
float D_GGX(float NoH, float a){ float a2 = a * a; float d = NoH * NoH * (a2 - 1.0) + 1.0; return a2 / (PI * d * d); }
float V_SmithC(float NoV, float NoL, float a){ float a2 = a * a;
  float gv = NoL * sqrt(NoV * NoV * (1.0 - a2) + a2), gl = NoV * sqrt(NoL * NoL * (1.0 - a2) + a2);
  return 0.5 / max(gv + gl, 1e-5); }
vec3 F_Schlick(vec3 f0, float VoH){ return f0 + (1.0 - f0) * pow(1.0 - VoH, 5.0); }
vec3 brdf(vec3 N, vec3 V, vec3 L, vec3 base, float metal, float rough){
  vec3 H = normalize(V + L);
  float NoL = max(dot(N, L), 0.0), NoV = max(dot(N, V), 1e-4), NoH = max(dot(N, H), 0.0), VoH = max(dot(V, H), 0.0);
  float a = max(rough * rough, 0.002);
  vec3 f0 = mix(vec3(0.04), base, metal);
  vec3 F = F_Schlick(f0, VoH);
  vec3 spec = D_GGX(NoH, a) * V_SmithC(NoV, NoL, a) * F;
  vec3 diff = (1.0 - F) * (1.0 - metal) * base / PI;
  return (diff + spec) * NoL;
}
float shadowAt(vec3 N){
  vec3 p = vSh.xyz / vSh.w * 0.5 + 0.5;
  if (p.x < 0.0 || p.x > 1.0 || p.y < 0.0 || p.y > 1.0 || p.z > 1.0) return 1.0;
  float bias = 0.0006 + 0.0012 * (1.0 - max(dot(N, uMoonDir), 0.0));
  float s = 0.0;
  for (int i = -2; i <= 2; i++) for (int j = -2; j <= 2; j++)
    s += texture(tShadow, vec3(p.xy + vec2(i, j) * uShadowTexel * 1.25, p.z - bias));
  return s / 25.0;
}
// darkening on the ground right under a prop: the contact map holds the height
// of the lowest prop geometry above each point (seen from below)
float contactAO(){
  // away from the props every sample falls outside the map and adds nothing,
  // so skip the 16 reads there (most of the moon ground) — same result, far cheaper
  vec4 c0 = uContVP * vec4(vPos, 1.0); vec2 uv0 = c0.xy / c0.w * 0.5 + 0.5;
  if (uv0.x < -uContPad || uv0.x > 1.0 + uContPad || uv0.y < -uContPad || uv0.y > 1.0 + uContPad) return 1.0;
  float occ = 0.0;
  for (int i = 0; i < 16; i++) {
    float a = float(i) * 2.39996, rr = 0.025 + 0.22 * sqrt(float(i) / 16.0);
    vec3 q = vPos + vec3(cos(a) * rr, 0.0, sin(a) * rr);
    vec4 c = uContVP * vec4(q, 1.0); vec2 uv = c.xy / c.w * 0.5 + 0.5;
    if (uv.x < 0.0 || uv.x > 1.0 || uv.y < 0.0 || uv.y > 1.0) continue;
    float h = texture(tCont, uv).r - vPos.y;
    occ += (1.0 - smoothstep(0.0, 0.55, h)) * (1.0 - rr * 2.2);
  }
  return clamp(1.0 - occ / 16.0 * 1.3, 0.0, 1.0);
}
void main(){
  vec4 base = uBaseF * vCol; float metal = uMetal, rough = uRough, occ = 1.0;
  if (uHasBase) base *= texture(tBase, vUV);
  if (uCutoff >= 0.0 && base.a < uCutoff) discard;
  if (uHasORM) { vec3 orm = texture(tORM, vUV).rgb; rough *= orm.g; metal *= orm.b; if (uHasOcc) occ = 1.0 + uOccS * (orm.r - 1.0); }
  vec3 N = normalize(vN);
  if (uDouble && !gl_FrontFacing) N = -N;
  if (uHasNrm && uHasTan) {
    vec3 T = normalize(vT.xyz - N * dot(N, vT.xyz)); vec3 B = cross(N, T) * vT.w;
    if (uDouble && !gl_FrontFacing) { T = -T; B = -B; }
    vec3 tn = texture(tNrm, vUV).xyz * 2.0 - 1.0; tn.xy *= uNScale;
    N = normalize(T * tn.x + B * tn.y + N * tn.z);
  }
  if (uUnlit) {
    frag = uBlend ? vec4(base.rgb * base.a, base.a) : vec4(base.rgb, 1.0);
    return;
  }
  vec3 V = normalize(uCam - vPos);
  float sh = shadowAt(N);
  if (uRecv) occ *= contactAO();
  vec3 col = brdf(N, V, uMoonDir, base.rgb, metal, rough) * uMoonCol * sh * mix(1.0, occ, 0.6);
  col += brdf(N, V, uRimDir, base.rgb, metal, rough) * uRimCol;
  for (int i = 0; i < 4; i++) {
    if (i >= uNPL) break;
    vec3 Lv = uPLPos[i] - vPos; float d2 = dot(Lv, Lv), d = sqrt(d2);
    float win = pow(clamp(1.0 - pow(d / uPLRange[i], 4.0), 0.0, 1.0), 2.0);
    col += brdf(N, V, Lv / d, base.rgb, metal, rough) * uPLCol[i] * win / max(d2, 1e-4);
  }
  float NoV = max(dot(N, V), 1e-4);
  vec3 f0 = mix(vec3(0.04), base.rgb, metal);
  vec2 ab = dfgApprox(NoV, rough);
  vec3 R = reflect(-V, N);
  float specOcc = clamp(pow(NoV + occ, exp2(-16.0 * rough - 1.0)) - 1.0 + occ, 0.0, 1.0);
  vec3 amb = (1.0 - metal) * base.rgb * skyIrr(N) * occ + envSpec(R, rough) * (f0 * ab.x + ab.y) * specOcc;
  col += amb * uEnvI;
  vec3 em = uEmis * uEmisS; if (uHasEmisTex) em *= texture(tEmis, vUV).rgb;
  col += em;
  float fog = smoothstep(uFog.x, uFog.y, length(uCam - vPos));
  col = mix(col, uFogCol, fog);
  float alpha = uBlend ? base.a : 1.0;
  frag = vec4(col * alpha, alpha);
}`;
  const DEPTH_VS = `#version 300 es
layout(location=0) in vec3 aPos; uniform mat4 uModel, uVP; out float vY;
void main(){ vec4 w = uModel * vec4(aPos, 1.0); vY = w.y; gl_Position = uVP * w; }`;
  const DEPTH_FS = `#version 300 es
precision highp float; in float vY; out vec4 frag; void main(){ frag = vec4(vY, 0.0, 0.0, 1.0); }`;
  const QUAD_VS = `#version 300 es
const vec2 P[3] = vec2[3](vec2(-1,-1), vec2(3,-1), vec2(-1,3));
out vec2 vUV; void main(){ vec2 p = P[gl_VertexID]; vUV = p * 0.5 + 0.5; gl_Position = vec4(p, 0, 1); }`;
  const DOWN_FS = `#version 300 es
precision highp float; in vec2 vUV; uniform sampler2D tSrc; uniform vec2 uTexel; uniform float uFirst; out vec4 frag;
void main(){
  vec3 c = vec3(0);
  c += texture(tSrc, vUV + uTexel * vec2(-1, -1)).rgb; c += texture(tSrc, vUV + uTexel * vec2(1, -1)).rgb;
  c += texture(tSrc, vUV + uTexel * vec2(-1, 1)).rgb; c += texture(tSrc, vUV + uTexel * vec2(1, 1)).rgb;
  c *= 0.25;
  if (uFirst > 0.5) { float l = max(max(c.r, c.g), c.b); c *= max(l - 1.8, 0.0) / max(l, 1e-4); }
  frag = vec4(c, 1.0);
}`;
  const UP_FS = `#version 300 es
precision highp float; in vec2 vUV; uniform sampler2D tSrc; uniform vec2 uTexel; out vec4 frag;
void main(){
  vec3 c = vec3(0);
  c += texture(tSrc, vUV + uTexel * vec2(-1, 0)).rgb * 2.0; c += texture(tSrc, vUV + uTexel * vec2(1, 0)).rgb * 2.0;
  c += texture(tSrc, vUV + uTexel * vec2(0, -1)).rgb * 2.0; c += texture(tSrc, vUV + uTexel * vec2(0, 1)).rgb * 2.0;
  c += texture(tSrc, vUV + uTexel * vec2(-1, -1)).rgb; c += texture(tSrc, vUV + uTexel * vec2(1, -1)).rgb;
  c += texture(tSrc, vUV + uTexel * vec2(-1, 1)).rgb; c += texture(tSrc, vUV + uTexel * vec2(1, 1)).rgb;
  c += texture(tSrc, vUV).rgb * 4.0;
  frag = vec4(c / 16.0, 1.0);
}`;
  // Tone-maps the un-premultiplied colour and re-premultiplies so edges stay
  // clean on the page; bloom is added as pure light; the bottom of the canvas
  // fades into the navy of the page below the hero.
  const FINAL_FS = `#version 300 es
precision highp float; in vec2 vUV; uniform sampler2D tHDR, tBloom; uniform float uExposure, uBloom, uBottom; uniform vec3 uBottomCol;
out vec4 frag;
vec3 aces(vec3 x){ return clamp((x * (2.51 * x + 0.03)) / (x * (2.43 * x + 0.59) + 0.14), 0.0, 1.0); }
vec3 srgb(vec3 c){ return mix(c * 12.92, 1.055 * pow(c, vec3(1.0 / 2.4)) - 0.055, step(0.0031308, c)); }
void main(){
  vec4 h = texture(tHDR, vUV);
  vec3 u = h.a > 0.002 ? h.rgb / h.a : vec3(0.0);
  vec3 c = srgb(aces(u * uExposure));
  c = mix(c, uBottomCol, (1.0 - smoothstep(0.0, uBottom, vUV.y)) * 0.92);
  vec3 glow = srgb(aces(texture(tBloom, vUV).rgb * uBloom * uExposure));
  frag = vec4(min(c * h.a + glow * (1.0 - h.a * 0.5), vec3(1.0)), h.a);
}`;

  // ------------------------------------------------------------------ model bytes
  // Over http(s) the .glb is fetched. Opened straight from the folder (file://)
  // browsers block fetch(), so the same model is loaded from its .glb.js twin,
  // a script that holds it as base64 (made by assets-3d/source/embed.py).
  // url may end in ?v=N, so returning visitors get a changed model instead of a cached one
  function getBytes(url) {
    if (location.protocol !== "file:") {
      return fetch(url).then((res) => { if (!res.ok) throw new Error(url + " " + res.status); return res.arrayBuffer(); });
    }
    const [path, ver] = url.split("?"), key = path.split("/").pop().replace(/\.glb$/, "");
    return new Promise((resolve, reject) => {
      const s = document.createElement("script");
      s.src = path + ".js" + (ver ? "?" + ver : ""); s.async = true;
      s.onerror = () => reject(new Error("could not load " + s.src));
      s.onload = () => {
        const store = window.PROPS3D_GLB || {}, b64 = store[key];
        if (!b64) { reject(new Error("no model data in " + s.src)); return; }
        delete store[key]; s.remove();
        const bin = atob(b64), out = new Uint8Array(bin.length);
        for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
        resolve(out.buffer);
      };
      document.head.appendChild(s);
    });
  }

  // ------------------------------------------------------------------ the scene
  const CT = { 5120: Int8Array, 5121: Uint8Array, 5122: Int16Array, 5123: Uint16Array, 5125: Uint32Array, 5126: Float32Array };
  const NC = { SCALAR: 1, VEC2: 2, VEC3: 3, VEC4: 4, MAT4: 16 };

  function Scene(host) {
    const canvas = document.createElement("canvas");
    canvas.className = "ground-gl"; canvas.setAttribute("aria-hidden", "true");
    host.appendChild(canvas);
    const gl = canvas.getContext("webgl2", { alpha: true, premultipliedAlpha: true, antialias: false, powerPreference: "high-performance" });
    if (!gl || !gl.getExtension("EXT_color_buffer_float")) { canvas.remove(); throw new Error("WebGL2 float targets unavailable"); }
    const aniso = gl.getExtension("EXT_texture_filter_anisotropic");

    function compile(vs, fs) {
      const p = gl.createProgram();
      for (const [type, src] of [[gl.VERTEX_SHADER, vs], [gl.FRAGMENT_SHADER, fs]]) {
        const s = gl.createShader(type); gl.shaderSource(s, src); gl.compileShader(s);
        if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(s));
        gl.attachShader(p, s);
      }
      gl.linkProgram(p);
      if (!gl.getProgramParameter(p, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(p));
      const u = {}; const n = gl.getProgramParameter(p, gl.ACTIVE_UNIFORMS);
      for (let i = 0; i < n; i++) { const info = gl.getActiveUniform(p, i); u[info.name.replace(/\[0\]$/, "")] = gl.getUniformLocation(p, info.name); }
      return { p, u };
    }
    const progPBR = compile(PBR_VS, PBR_FS), progDepth = compile(DEPTH_VS, DEPTH_FS);
    const progDown = compile(QUAD_VS, DOWN_FS), progUp = compile(QUAD_VS, UP_FS), progFinal = compile(QUAD_VS, FINAL_FS);

    function mkTex(w, h, fmt, type, ifmt, filter) {
      const t = gl.createTexture(); gl.bindTexture(gl.TEXTURE_2D, t);
      gl.texImage2D(gl.TEXTURE_2D, 0, ifmt, w, h, 0, fmt, type, null);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, filter); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, filter);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
      return t;
    }
    function mkFBO(tex, depthTex) {
      const f = gl.createFramebuffer(); gl.bindFramebuffer(gl.FRAMEBUFFER, f);
      if (tex) gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, tex, 0);
      if (depthTex) gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.DEPTH_ATTACHMENT, gl.TEXTURE_2D, depthTex, 0);
      return f;
    }

    // ---- GLB → draws (keeps CPU copies of positions/indices when asked, for ray casts)
    async function loadGLB(url, keepCPU) {
      const buf = await getBytes(url);
      const dv = new DataView(buf);
      if (dv.getUint32(0, true) !== 0x46546C67 || dv.getUint32(4, true) !== 2) throw new Error("not a glTF 2 GLB: " + url);
      const jl = dv.getUint32(12, true);
      const json = JSON.parse(new TextDecoder().decode(new Uint8Array(buf, 20, jl)));
      const bl = dv.getUint32(20 + jl, true);
      const bin = new Uint8Array(buf, 28 + jl, bl);
      const view = (i) => { const v = json.bufferViews[i]; return new Uint8Array(bin.buffer, bin.byteOffset + (v.byteOffset || 0), v.byteLength); };
      const accessor = (i) => { const a = json.accessors[i]; const v = json.bufferViews[a.bufferView];
        const T = CT[a.componentType], n = NC[a.type];
        return new T(bin.buffer, bin.byteOffset + (v.byteOffset || 0) + (a.byteOffset || 0), a.count * n); };
      const images = await Promise.all((json.images || []).map((im) => {
        const blob = new Blob([view(im.bufferView)], { type: im.mimeType });
        // the options keep texture data exact; older Safari rejects them, so retry plain
        return createImageBitmap(blob, { colorSpaceConversion: "none", premultiplyAlpha: "none", imageOrientation: "none" })
          .catch(() => createImageBitmap(blob));
      }));
      const texCache = new Map();
      const getTex = (ti, srgb) => {
        const key = ti + (srgb ? "s" : "l"); if (texCache.has(key)) return texCache.get(key);
        const td = json.textures[ti], sd = (json.samplers || [])[td.sampler] || {};
        const t = gl.createTexture(); gl.bindTexture(gl.TEXTURE_2D, t);
        gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, false);
        gl.texImage2D(gl.TEXTURE_2D, 0, srgb ? gl.SRGB8_ALPHA8 : gl.RGBA8, gl.RGBA, gl.UNSIGNED_BYTE, images[td.source]);
        gl.generateMipmap(gl.TEXTURE_2D);
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, sd.minFilter || gl.LINEAR_MIPMAP_LINEAR);
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, sd.magFilter || gl.LINEAR);
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, sd.wrapS || gl.REPEAT);
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, sd.wrapT || gl.REPEAT);
        if (aniso) gl.texParameterf(gl.TEXTURE_2D, aniso.TEXTURE_MAX_ANISOTROPY_EXT, 8);
        texCache.set(key, t); return t;
      };
      const materials = (json.materials || []).map((m) => {
        const pb = m.pbrMetallicRoughness || {}, ext = m.extensions || {};
        return {
          name: m.name || "", baseF: pb.baseColorFactor || [1, 1, 1, 1],
          metal: pb.metallicFactor ?? 1, rough: pb.roughnessFactor ?? 1,
          base: pb.baseColorTexture ? getTex(pb.baseColorTexture.index, true) : null,
          orm: pb.metallicRoughnessTexture ? getTex(pb.metallicRoughnessTexture.index, false) : null,
          occ: !!m.occlusionTexture, occS: m.occlusionTexture ? (m.occlusionTexture.strength ?? 1) : 1,
          nrm: m.normalTexture ? getTex(m.normalTexture.index, false) : null, nScale: m.normalTexture ? (m.normalTexture.scale ?? 1) : 1,
          emis: m.emissiveFactor || [0, 0, 0], emisS: (ext.KHR_materials_emissive_strength || {}).emissiveStrength ?? 1,
          emisTex: m.emissiveTexture ? getTex(m.emissiveTexture.index, true) : null,
          blend: m.alphaMode === "BLEND", cutoff: m.alphaMode === "MASK" ? (m.alphaCutoff ?? 0.5) : -1,
          double: !!m.doubleSided, unlit: !!ext.KHR_materials_unlit,
        };
      });
      const meshes = json.meshes.map((me) => me.primitives.map((pr) => {
        const vao = gl.createVertexArray(); gl.bindVertexArray(vao);
        let hasTan = false, bmin = [0, 0, 0], bmax = [0, 0, 0], cpuPos = null;
        for (const [name, loc] of [["POSITION", 0], ["NORMAL", 1], ["TANGENT", 2], ["TEXCOORD_0", 3], ["COLOR_0", 4]]) {
          const ai = pr.attributes[name];
          if (ai === undefined) {
            gl.disableVertexAttribArray(loc);
            if (loc === 4) gl.vertexAttrib4f(4, 1, 1, 1, 1);
            continue;
          }
          const a = json.accessors[ai], data = accessor(ai);
          if (name === "TANGENT") hasTan = true;
          if (name === "POSITION") { bmin = a.min; bmax = a.max; if (keepCPU) cpuPos = data; }
          const b = gl.createBuffer(); gl.bindBuffer(gl.ARRAY_BUFFER, b); gl.bufferData(gl.ARRAY_BUFFER, data, gl.STATIC_DRAW);
          gl.enableVertexAttribArray(loc);
          gl.vertexAttribPointer(loc, NC[a.type], a.componentType, a.componentType !== 5126 && (a.normalized || name === "COLOR_0"), 0, 0);
          if (name === "COLOR_0" && NC[a.type] === 3) gl.vertexAttrib4f(4, 1, 1, 1, 1);
        }
        const ia = json.accessors[pr.indices], idx = accessor(pr.indices);
        const ib = gl.createBuffer(); gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, ib); gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, idx, gl.STATIC_DRAW);
        gl.bindVertexArray(null);
        return { vao, count: ia.count, type: ia.componentType, mat: materials[pr.material ?? 0], hasTan, bmin, bmax,
          cpu: keepCPU ? { pos: cpuPos, idx } : null };
      }));
      const lights = ((json.extensions || {}).KHR_lights_punctual || {}).lights || [];
      const draws = [], plights = [], spots = {};
      const walk = (ni, parent) => {
        const n = json.nodes[ni];
        const local = n.matrix ? new Float32Array(n.matrix) : M4.trs(n.translation || [0, 0, 0], n.rotation || [0, 0, 0, 1], n.scale || [1, 1, 1]);
        const world = M4.mul(parent, local);
        if (n.name) spots[n.name] = [world[12], world[13], world[14]];
        if (n.mesh !== undefined) for (const p of meshes[n.mesh]) draws.push({ prim: p, local: world, name: n.name || "" });
        const le = (n.extensions || {}).KHR_lights_punctual;
        if (le) { const L = lights[le.light]; if ((L.type || "point") === "point") plights.push({ p: [world[12], world[13], world[14]], color: L.color || [1, 1, 1], intensity: L.intensity ?? 1, range: L.range || 1e3 }); }
        for (const c of n.children || []) walk(c, world);
      };
      for (const r of json.scenes[json.scene || 0].nodes) walk(r, M4.ident());
      let mn = [1e9, 1e9, 1e9], mx = [-1e9, -1e9, -1e9];
      for (const d of draws) for (let i = 0; i < 8; i++) {
        const p = M4.apply(d.local, [i & 1 ? d.prim.bmax[0] : d.prim.bmin[0], i & 2 ? d.prim.bmax[1] : d.prim.bmin[1], i & 4 ? d.prim.bmax[2] : d.prim.bmin[2]]);
        for (let k = 0; k < 3; k++) { mn[k] = Math.min(mn[k], p[k]); mx[k] = Math.max(mx[k], p[k]); }
      }
      return { draws, plights, spots, mn, mx };
    }

    // Height of the moon ground at (x, z): a vertical ray against the ground triangles
    function groundY(ground, x, z) {
      let best = -1e9;
      for (const d of ground.draws) {
        const c = d.prim.cpu; if (!c || !/^Ground_(Near|Mid|Far)$/.test(d.name)) continue;   // terrain only, not the rocks
        const P = c.pos, I = c.idx, M = d.local;
        for (let t = 0; t < I.length; t += 3) {
          const a = M4.apply(M, [P[I[t] * 3], P[I[t] * 3 + 1], P[I[t] * 3 + 2]]);
          const b = M4.apply(M, [P[I[t + 1] * 3], P[I[t + 1] * 3 + 1], P[I[t + 1] * 3 + 2]]);
          const e = M4.apply(M, [P[I[t + 2] * 3], P[I[t + 2] * 3 + 1], P[I[t + 2] * 3 + 2]]);
          if (x < Math.min(a[0], b[0], e[0]) || x > Math.max(a[0], b[0], e[0]) || z < Math.min(a[2], b[2], e[2]) || z > Math.max(a[2], b[2], e[2])) continue;
          const den = (b[2] - e[2]) * (a[0] - e[0]) + (e[0] - b[0]) * (a[2] - e[2]);
          if (Math.abs(den) < 1e-12) continue;
          const w1 = ((b[2] - e[2]) * (x - e[0]) + (e[0] - b[0]) * (z - e[2])) / den;
          const w2 = ((e[2] - a[2]) * (x - e[0]) + (a[0] - e[0]) * (z - e[2])) / den, w3 = 1 - w1 - w2;
          if (w1 < -1e-6 || w2 < -1e-6 || w3 < -1e-6) continue;
          best = Math.max(best, w1 * a[1] + w2 * b[1] + w3 * e[1]);
        }
      }
      return best > -1e8 ? best : 0;
    }

    // ---- shadow + contact maps (redrawn only when the props move to a new layout)
    const SH = 2048, CN = 768;
    const shadowTex = gl.createTexture(); gl.bindTexture(gl.TEXTURE_2D, shadowTex);
    gl.texStorage2D(gl.TEXTURE_2D, 1, gl.DEPTH_COMPONENT24, SH, SH);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_COMPARE_MODE, gl.COMPARE_REF_TO_TEXTURE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    const shadowFBO = mkFBO(null, shadowTex);
    const contTex = mkTex(CN, CN, gl.RED, gl.FLOAT, gl.R32F, gl.NEAREST);
    const contDepth = gl.createRenderbuffer(); gl.bindRenderbuffer(gl.RENDERBUFFER, contDepth);
    gl.renderbufferStorage(gl.RENDERBUFFER, gl.DEPTH_COMPONENT24, CN, CN);
    const contFBO = mkFBO(contTex); gl.framebufferRenderbuffer(gl.FRAMEBUFFER, gl.DEPTH_ATTACHMENT, gl.RENDERBUFFER, contDepth);
    let lightVP = M4.ident(), contVP = M4.ident(), contPad = 0;
    function drawDepth(VP, list) {
      gl.useProgram(progDepth.p); gl.uniformMatrix4fv(progDepth.u.uVP, false, VP);
      for (const o of list) {
        gl.uniformMatrix4fv(progDepth.u.uModel, false, o.M);
        gl.bindVertexArray(o.prim.vao); gl.drawElements(gl.TRIANGLES, o.prim.count, o.prim.type, 0);
      }
    }
    function bake(propDraws, mn, mx) {
      const ctr = V.scale(V.add(mn, mx), 0.5);
      const rad = Math.hypot(mx[0] - mn[0], mx[1] - mn[1], mx[2] - mn[2]) * 0.5 + 0.6;
      lightVP = M4.mul(M4.ortho(-rad, rad, -rad, rad, 0.1, rad * 8), M4.lookAt(V.add(ctr, V.scale(MOON, rad * 3)), ctr, [0, 1, 0]));
      gl.bindFramebuffer(gl.FRAMEBUFFER, shadowFBO); gl.viewport(0, 0, SH, SH);
      gl.enable(gl.DEPTH_TEST); gl.depthMask(true); gl.clear(gl.DEPTH_BUFFER_BIT); gl.disable(gl.CULL_FACE);
      gl.colorMask(false, false, false, false); drawDepth(lightVP, propDraws); gl.colorMask(true, true, true, true);
      const ext = Math.max(mx[0] - mn[0], mx[2] - mn[2]) * 0.5 + 0.8;
      contPad = 0.26 / (2 * ext);   // the widest sample offset (0.245 m) in map units
      contVP = M4.mul(M4.ortho(-ext, ext, -ext, ext, 0.01, 60), M4.lookAt([ctr[0], mn[1] - 20, ctr[2]], [ctr[0], 0, ctr[2]], [0, 0, -1]));
      gl.bindFramebuffer(gl.FRAMEBUFFER, contFBO); gl.viewport(0, 0, CN, CN);
      gl.clearColor(1000, 0, 0, 1); gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
      drawDepth(contVP, propDraws);
    }

    // ---- size-dependent targets
    let W = 0, H = 0, msFBO, hdrFBO, hdrTex, bloom = [];
    const gone = [];
    function resize() {
      const dpr = Math.min(window.devicePixelRatio || 1, 1.5);
      let w = Math.max(2, Math.round(canvas.clientWidth * dpr)), h = Math.max(2, Math.round(canvas.clientHeight * dpr));
      const cap = 3e6 / (w * h); if (cap < 1) { w = Math.round(w * Math.sqrt(cap)); h = Math.round(h * Math.sqrt(cap)); }
      if (w === W && h === H) return false;
      W = w; H = h; canvas.width = w; canvas.height = h;
      while (gone.length) { const [kind, o] = gone.pop(); gl["delete" + kind](o); }
      const samples = Math.min(4, gl.getParameter(gl.MAX_SAMPLES));
      msFBO = gl.createFramebuffer(); gl.bindFramebuffer(gl.FRAMEBUFFER, msFBO);
      const msColor = gl.createRenderbuffer(); gl.bindRenderbuffer(gl.RENDERBUFFER, msColor);
      gl.renderbufferStorageMultisample(gl.RENDERBUFFER, samples, gl.RGBA16F, w, h);
      gl.framebufferRenderbuffer(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.RENDERBUFFER, msColor);
      const msDepth = gl.createRenderbuffer(); gl.bindRenderbuffer(gl.RENDERBUFFER, msDepth);
      gl.renderbufferStorageMultisample(gl.RENDERBUFFER, samples, gl.DEPTH_COMPONENT24, w, h);
      gl.framebufferRenderbuffer(gl.FRAMEBUFFER, gl.DEPTH_ATTACHMENT, gl.RENDERBUFFER, msDepth);
      hdrTex = mkTex(w, h, gl.RGBA, gl.HALF_FLOAT, gl.RGBA16F, gl.LINEAR); hdrFBO = mkFBO(hdrTex);
      gone.push(["Framebuffer", msFBO], ["Renderbuffer", msColor], ["Renderbuffer", msDepth], ["Texture", hdrTex], ["Framebuffer", hdrFBO]);
      bloom = []; let bw = w, bh = h;
      for (let i = 0; i < 5; i++) { bw = Math.max(1, bw >> 1); bh = Math.max(1, bh >> 1);
        const t = mkTex(bw, bh, gl.RGBA, gl.HALF_FLOAT, gl.RGBA16F, gl.LINEAR), f = mkFBO(t);
        bloom.push({ t, f, w: bw, h: bh }); gone.push(["Texture", t], ["Framebuffer", f]); }
      return true;
    }

    // ---- layout: camera rest pose for this canvas shape, and where the props stand
    let ground = null, props = [], all = [], opaque = [], blend = [], lights = [], lay = null;
    const tanH = Math.tan(SCENE.fov * Math.PI / 360);
    function layout() {
      const asp = canvas.clientWidth / Math.max(1, canvas.clientHeight * SCENE.frame);
      const eye0 = SCENE.eye.slice(), tgt = SCENE.target;
      // narrow screens: step back along the view line until enough ground shows
      const dir = norm(V.sub(eye0, tgt)), zRef = Math.min(...SCENE.props.map((p) => p.z));
      const need = SCENE.minHalfWidth / (tanH * asp), have = eye0[2] - zRef;
      const back = Math.min(SCENE.maxBack, Math.max(0, need - have) / Math.max(0.2, dir[2]));
      const eye = V.add(eye0, V.scale(dir, back));
      all = []; opaque = []; blend = []; lights = [];
      let mn = [1e9, 1e9, 1e9], mx = [-1e9, -1e9, -1e9];
      const propDraws = [];
      SCENE.props.forEach((cfg, i) => {
        const m = props[i], halfW = (eye[2] - cfg.z) * tanH * asp;
        // out toward the edge, but never so far that the prop leaves the view
        const fx = asp < 1 && cfg.fxNarrow != null ? cfg.fxNarrow : cfg.fx;
        const x = cfg.side * Math.max(0, Math.min(fx * halfW, halfW - cfg.half - 0.12));
        const y = groundY(ground, x, cfg.z) - cfg.sink;
        const R = M4.mul(M4.yawAt([x, y, cfg.z], cfg.yaw), M4.trs([0, 0, 0], [0, 0, 0, 1], [cfg.scale, cfg.scale, cfg.scale]));
        for (const d of m.draws) { const o = { prim: d.prim, M: M4.mul(R, d.local) }; all.push(o); propDraws.push(o); }
        for (const L of m.plights) { const p = M4.apply(R, L.p); lights.push({ p, c: V.scale(L.color, L.intensity * 0.30 * SCENE.look.lampK), r: L.range }); }
        for (let k = 0; k < 3; k++) { mn[k] = Math.min(mn[k], M4.apply(R, m.mn)[k], M4.apply(R, m.mx)[k]); mx[k] = Math.max(mx[k], M4.apply(R, m.mn)[k], M4.apply(R, m.mx)[k]); }
      });
      for (const d of ground.draws) if (!SCENE.hide.includes(d.name)) all.push({ prim: d.prim, M: d.local, recv: true });
      opaque = all.filter((o) => !o.prim.mat.blend); blend = all.filter((o) => o.prim.mat.blend);
      bake(propDraws.filter((o) => !o.prim.mat.blend), mn, mx);
      lay = { asp, eye, tgt };
    }

    function drawPrim(o) {
      const u = progPBR.u, mat = o.prim.mat;
      gl.uniformMatrix4fv(u.uModel, false, o.M);
      gl.uniformMatrix3fv(u.uNM, false, o.NM || (o.NM = M4.normalMat(o.M)));
      const bind = (unit, tex, name) => { gl.activeTexture(gl.TEXTURE0 + unit); gl.bindTexture(gl.TEXTURE_2D, tex); gl.uniform1i(u[name], unit); };
      gl.uniform1i(u.uHasBase, mat.base ? 1 : 0); if (mat.base) bind(0, mat.base, "tBase");
      gl.uniform1i(u.uHasORM, mat.orm ? 1 : 0); if (mat.orm) bind(1, mat.orm, "tORM");
      gl.uniform1i(u.uHasNrm, mat.nrm ? 1 : 0); if (mat.nrm) bind(2, mat.nrm, "tNrm");
      gl.uniform1i(u.uHasEmisTex, mat.emisTex ? 1 : 0); if (mat.emisTex) bind(3, mat.emisTex, "tEmis");
      gl.uniform1i(u.uHasOcc, mat.occ ? 1 : 0); gl.uniform1i(u.uHasTan, o.prim.hasTan ? 1 : 0);
      gl.uniform4fv(u.uBaseF, mat.baseF); gl.uniform1f(u.uMetal, mat.metal); gl.uniform1f(u.uRough, mat.rough);
      gl.uniform1f(u.uNScale, mat.nScale); gl.uniform1f(u.uOccS, mat.occS);
      gl.uniform3fv(u.uEmis, mat.emis); gl.uniform1f(u.uEmisS, mat.emisS);
      gl.uniform1i(u.uBlend, mat.blend ? 1 : 0); gl.uniform1i(u.uDouble, mat.double ? 1 : 0);
      gl.uniform1i(u.uUnlit, mat.unlit ? 1 : 0); gl.uniform1f(u.uCutoff, mat.cutoff);
      gl.uniform1i(u.uRecv, o.recv ? 1 : 0);
      gl.bindVertexArray(o.prim.vao);
      gl.drawElements(gl.TRIANGLES, o.prim.count, o.prim.type, 0);
    }

    const halo = document.createElement("div");
    halo.className = "gl-halo"; halo.setAttribute("aria-hidden", "true");
    host.appendChild(halo);

    let last = null;
    function render(px, py, force) {
      if (!ground) return;
      const sized = resize();
      if (sized || !lay) layout();
      if (!force && !sized && last && Math.abs(last[0] - px) < 1e-4 && Math.abs(last[1] - py) < 1e-4) return;
      last = [px, py];
      const eye = V.add(lay.eye, [px * SCENE.swing[0], -py * SCENE.swing[1], 0]);
      // the view fills the bottom `frame` of the canvas; the space above is spare room for glow
      const f = SCENE.frame, shift = M4.ident(); shift[5] = f; shift[13] = f - 1;
      const proj = M4.mul(shift, M4.persp(SCENE.fov * Math.PI / 180, lay.asp, 0.3, 260));
      const VP = M4.mul(proj, M4.lookAt(eye, lay.tgt, [0, 1, 0]));
      const L = SCENE.look;

      gl.bindFramebuffer(gl.FRAMEBUFFER, msFBO); gl.viewport(0, 0, W, H);
      gl.clearColor(0, 0, 0, 0); gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
      gl.enable(gl.DEPTH_TEST); gl.depthMask(true);
      const u = progPBR.u;
      gl.useProgram(progPBR.p);
      gl.uniformMatrix4fv(u.uVP, false, VP); gl.uniformMatrix4fv(u.uLightVP, false, lightVP); gl.uniformMatrix4fv(u.uContVP, false, contVP);
      gl.uniform3fv(u.uCam, eye);
      gl.uniform3fv(u.uMoonDir, MOON); gl.uniform3fv(u.uMoonCol, V.scale([0.78, 0.85, 1.0], L.moonI));
      gl.uniform3fv(u.uRimDir, RIM); gl.uniform3fv(u.uRimCol, V.scale([0.40, 0.48, 0.70], L.rimI));
      gl.uniform1f(u.uEnvI, L.env); gl.uniform1f(u.uContPad, contPad);
      gl.uniform3fv(u.uFogCol, SCENE.fog.color); gl.uniform2f(u.uFog, SCENE.fog.start, SCENE.fog.end);
      gl.uniform2f(u.uShadowTexel, 1 / SH, 1 / SH);
      gl.activeTexture(gl.TEXTURE5); gl.bindTexture(gl.TEXTURE_2D, shadowTex); gl.uniform1i(u.tShadow, 5);
      gl.activeTexture(gl.TEXTURE6); gl.bindTexture(gl.TEXTURE_2D, contTex); gl.uniform1i(u.tCont, 6);
      const pl = lights.slice(0, 4);
      gl.uniform1i(u.uNPL, pl.length);
      if (pl.length) {
        gl.uniform3fv(u.uPLPos, pl.flatMap((l) => l.p)); gl.uniform3fv(u.uPLCol, pl.flatMap((l) => l.c));
        gl.uniform1fv(u.uPLRange, pl.map((l) => l.r));
      }
      gl.cullFace(gl.BACK);
      for (const o of opaque) { if (o.prim.mat.double) gl.disable(gl.CULL_FACE); else gl.enable(gl.CULL_FACE); drawPrim(o); }
      // glass, back to front
      const order = blend.map((o) => { const d = V.sub([o.M[12], o.M[13], o.M[14]], eye); return [V.dot(d, d), o]; }).sort((a, b) => b[0] - a[0]);
      gl.enable(gl.BLEND); gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA); gl.depthMask(false); gl.enable(gl.CULL_FACE);
      for (const [, o] of order) {
        if (o.prim.mat.double) { gl.cullFace(gl.FRONT); drawPrim(o); gl.cullFace(gl.BACK); }
        drawPrim(o);
      }
      gl.depthMask(true); gl.disable(gl.BLEND);
      // resolve, bloom, tone map
      gl.bindFramebuffer(gl.READ_FRAMEBUFFER, msFBO); gl.bindFramebuffer(gl.DRAW_FRAMEBUFFER, hdrFBO);
      gl.blitFramebuffer(0, 0, W, H, 0, 0, W, H, gl.COLOR_BUFFER_BIT, gl.NEAREST);
      gl.disable(gl.DEPTH_TEST); gl.disable(gl.CULL_FACE);
      let src = hdrTex, sw = W, shh = H;
      gl.useProgram(progDown.p);
      for (let i = 0; i < bloom.length; i++) {
        const b = bloom[i]; gl.bindFramebuffer(gl.FRAMEBUFFER, b.f); gl.viewport(0, 0, b.w, b.h);
        gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D, src); gl.uniform1i(progDown.u.tSrc, 0);
        gl.uniform2f(progDown.u.uTexel, 0.5 / sw, 0.5 / shh); gl.uniform1f(progDown.u.uFirst, i === 0 ? 1 : 0);
        gl.drawArrays(gl.TRIANGLES, 0, 3); src = b.t; sw = b.w; shh = b.h;
      }
      gl.useProgram(progUp.p); gl.enable(gl.BLEND); gl.blendFunc(gl.ONE, gl.ONE);
      for (let i = bloom.length - 1; i > 0; i--) {
        const s = bloom[i], d = bloom[i - 1]; gl.bindFramebuffer(gl.FRAMEBUFFER, d.f); gl.viewport(0, 0, d.w, d.h);
        gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D, s.t); gl.uniform1i(progUp.u.tSrc, 0);
        gl.uniform2f(progUp.u.uTexel, 1 / s.w, 1 / s.h); gl.drawArrays(gl.TRIANGLES, 0, 3);
      }
      gl.disable(gl.BLEND);
      gl.bindFramebuffer(gl.FRAMEBUFFER, null); gl.viewport(0, 0, W, H);
      gl.clearColor(0, 0, 0, 0); gl.clear(gl.COLOR_BUFFER_BIT);
      gl.useProgram(progFinal.p);
      gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D, hdrTex); gl.uniform1i(progFinal.u.tHDR, 0);
      gl.activeTexture(gl.TEXTURE1); gl.bindTexture(gl.TEXTURE_2D, bloom[0].t); gl.uniform1i(progFinal.u.tBloom, 1);
      gl.uniform1f(progFinal.u.uExposure, L.exposure); gl.uniform1f(progFinal.u.uBloom, L.bloom);
      gl.uniform1f(progFinal.u.uBottom, SCENE.bottomFade * SCENE.frame); gl.uniform3fv(progFinal.u.uBottomCol, SCENE.bottomColor);
      gl.drawArrays(gl.TRIANGLES, 0, 3);
      // soft CSS glow kept centred on the lantern
      if (lights.length) {
        const p = lights[0].p, c = M4.apply(VP, p), w = VP[3] * p[0] + VP[7] * p[1] + VP[11] * p[2] + VP[15];
        halo.style.left = (canvas.offsetLeft + (c[0] / w * 0.5 + 0.5) * canvas.clientWidth).toFixed(1) + "px";
        halo.style.top = (canvas.offsetTop + (0.5 - c[1] / w * 0.5) * canvas.clientHeight).toFixed(1) + "px";
      }
    }

    async function load() {
      const [g, ...ps] = await Promise.all([loadGLB(SCENE.ground, true), ...SCENE.props.map((p) => loadGLB(p.url, false))]);
      props = ps; ground = g;
    }

    canvas.addEventListener("webglcontextlost", (e) => { e.preventDefault(); ground = null; host.classList.remove("has-gl"); document.documentElement.classList.remove("has-gl-ground"); });
    return { canvas, load, render, relayout() { lay = null; }, get ready() { return !!ground; } };
  }

  // ------------------------------------------------------------------ boot
  const api = { pose() { return false; } };
  window.Props3D = api;
  const host = document.querySelector(".hero .ground");
  if (!host || !host.querySelector(".ground-box") || !window.WebGL2RenderingContext || !window.createImageBitmap) return;
  if (navigator.connection && navigator.connection.saveData) return;

  let scene;
  try { scene = Scene(host); } catch (e) { return; }   // keep the SVG ground and CSS props
  let px = 0, py = 0;
  scene.load().then(() => {
    scene.render(px, py, true);
    host.classList.add("has-gl");
    document.documentElement.classList.add("has-gl-ground");
  }).catch((e) => { if (window.console) console.warn("Props3D:", e.message || e); });
  if (window.ResizeObserver) new ResizeObserver(() => { scene.relayout(); scene.render(px, py, true); }).observe(scene.canvas);
  // Called by js/app.js each frame with the shared camera (-1…1); true = the 3D scene is showing.
  api.pose = function (x, y) {
    if (!scene.ready) return false;
    if (REDUCE) return true;
    px = x; py = y; scene.render(x, y, false);
    return true;
  };
})();
