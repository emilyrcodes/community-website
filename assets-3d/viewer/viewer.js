/* Self-contained WebGL2 glTF 2.0 (.glb) test viewer -- no external libraries.
 *
 * - parses GLB (JSON + BIN chunks), node TRS hierarchy, meshes/primitives,
 *   embedded PNG textures (decoded with createImageBitmap), samplers;
 * - metallic-roughness PBR: GGX / Smith-correlated / Schlick, normal maps with
 *   the file's TANGENT attribute, occlusion (indirect only), emissive with
 *   KHR_materials_emissive_strength, alphaMode BLEND / MASK, doubleSided,
 *   COLOR_0 vertex colours (FLOAT or normalized UNSIGNED_BYTE/SHORT);
 * - KHR_lights_punctual point lights (candela, inverse-square, range window);
 * - cool moon key light with a PCF shadow map, procedural navy sky used for
 *   diffuse and specular ambient (split-sum style), contact occlusion on the
 *   ground from a bottom-up depth map, HDR + bloom, ACES tone mapping, sRGB.
 *
 * URL parameters: ?scene=bench|lamp|both|ground|hero|hero_mobile&clean=1&yaw=..&pitch=..&dist=..&fov=..
 * The ground/hero scenes use the site's camera rig (explicit eye/target) and
 * treat the terrain as a receiver: it is left out of the scene bounds used to
 * fit the moon shadow map and of the contact pass, and the contact occlusion is
 * measured relative to the terrain height instead of y = 0.
 * Script API (used by the headless render driver): window.viewer.*
 */
'use strict';
(function () {
const canvas = document.getElementById('c');
const gl = canvas.getContext('webgl2', { antialias: false, alpha: false, preserveDrawingBuffer: true });
if (!gl) { document.body.textContent = 'WebGL2 is not available.'; return; }
gl.getExtension('EXT_color_buffer_float');
const aniso = gl.getExtension('EXT_texture_filter_anisotropic');
const params = new URLSearchParams(location.search);
if (params.get('clean')) document.body.classList.add('clean');

// ------------------------------------------------------------------ math
const M4 = {
  ident() { return new Float32Array([1,0,0,0, 0,1,0,0, 0,0,1,0, 0,0,0,1]); },
  mul(a, b) { const o = new Float32Array(16);
    for (let c = 0; c < 4; c++) for (let r = 0; r < 4; r++) {
      let s = 0; for (let k = 0; k < 4; k++) s += a[k * 4 + r] * b[c * 4 + k]; o[c * 4 + r] = s; }
    return o; },
  persp(fovy, asp, n, f) { const t = 1 / Math.tan(fovy / 2), o = new Float32Array(16);
    o[0] = t / asp; o[5] = t; o[10] = (f + n) / (n - f); o[11] = -1; o[14] = 2 * f * n / (n - f); return o; },
  ortho(l, r, b, t, n, f) { const o = M4.ident();
    o[0] = 2 / (r - l); o[5] = 2 / (t - b); o[10] = -2 / (f - n);
    o[12] = -(r + l) / (r - l); o[13] = -(t + b) / (t - b); o[14] = -(f + n) / (f - n); return o; },
  lookAt(e, c, up) { const z = V.norm(V.sub(e, c)), x = V.norm(V.cross(up, z)), y = V.cross(z, x);
    return new Float32Array([x[0], y[0], z[0], 0, x[1], y[1], z[1], 0, x[2], y[2], z[2], 0,
      -V.dot(x, e), -V.dot(y, e), -V.dot(z, e), 1]); },
  trs(t, q, s) { const [x, y, z, w] = q, o = new Float32Array(16);
    o[0] = (1 - 2 * (y * y + z * z)) * s[0]; o[1] = 2 * (x * y + z * w) * s[0]; o[2] = 2 * (x * z - y * w) * s[0];
    o[4] = 2 * (x * y - z * w) * s[1]; o[5] = (1 - 2 * (x * x + z * z)) * s[1]; o[6] = 2 * (y * z + x * w) * s[1];
    o[8] = 2 * (x * z + y * w) * s[2]; o[9] = 2 * (y * z - x * w) * s[2]; o[10] = (1 - 2 * (x * x + y * y)) * s[2];
    o[12] = t[0]; o[13] = t[1]; o[14] = t[2]; o[15] = 1; return o; },
  normalMat(m) { // inverse-transpose of upper 3x3
    const a = m[0], b = m[1], c = m[2], d = m[4], e = m[5], f = m[6], g = m[8], h = m[9], i = m[10];
    const A = e * i - f * h, B = -(d * i - f * g), C = d * h - e * g, det = a * A + b * B + c * C;
    return new Float32Array([A / det, B / det, C / det,
      -(b * i - c * h) / det, (a * i - c * g) / det, -(a * h - b * g) / det,
      (b * f - c * e) / det, -(a * f - c * d) / det, (a * e - b * d) / det]); },
  apply(m, p) { return [m[0] * p[0] + m[4] * p[1] + m[8] * p[2] + m[12], m[1] * p[0] + m[5] * p[1] + m[9] * p[2] + m[13],
    m[2] * p[0] + m[6] * p[1] + m[10] * p[2] + m[14]]; },
};
const V = {
  sub: (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]], add: (a, b) => [a[0] + b[0], a[1] + b[1], a[2] + b[2]],
  dot: (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2],
  cross: (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]],
  norm: a => { const l = Math.hypot(a[0], a[1], a[2]) || 1; return [a[0] / l, a[1] / l, a[2] / l]; },
  scale: (a, s) => [a[0] * s, a[1] * s, a[2] * s],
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
uniform bool uHasBase, uHasORM, uHasNrm, uHasTan, uHasEmisTex, uHasOcc, uGround, uBlend, uDouble, uUnlit;
uniform float uUnlitScale, uCutoff, uHaze; uniform bool uMask, uRecv; uniform vec3 uHazeCol;
uniform vec4 uBaseF; uniform float uMetal, uRough, uNScale, uOccS, uEmisS; uniform vec3 uEmis;
uniform vec3 uCam, uMoonDir, uMoonCol, uRimDir, uRimCol;
uniform int uNPL; uniform vec3 uPLPos[4]; uniform vec3 uPLCol[4]; uniform float uPLRange[4];
uniform float uEnvI, uShadowOn; uniform int uDebug; uniform mat4 uContVP; uniform vec2 uShadowTexel;
out vec4 frag;
const float PI = 3.14159265;

vec3 sky(vec3 d){
  float y = d.y;
  vec3 zen = vec3(0.030, 0.045, 0.095), hor = vec3(0.120, 0.140, 0.215), gnd = vec3(0.012, 0.014, 0.022);
  vec3 c = y > 0.0 ? mix(hor, zen, pow(clamp(y, 0.0, 1.0), 0.55)) : mix(hor * 0.45, gnd, pow(clamp(-y, 0.0, 1.0), 0.35));
  // soft moonlit cloud 'softbox' overhead-front, a cooler one behind, and a
  // faint warm horizon strip (distant town glow) -- gives silver something to reflect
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
vec2 dfgApprox(float NoV, float r){ // Karis mobile env BRDF
  vec4 c0 = vec4(-1.0, -0.0275, -0.572, 0.022), c1 = vec4(1.0, 0.0425, 1.04, -0.04);
  vec4 rr = r * c0 + c1; float a004 = min(rr.x * rr.x, exp2(-9.28 * NoV)) * rr.x + rr.y;
  return vec2(-1.04, 1.04) * a004 + rr.zw;
}
float D_GGX(float NoH, float a){ float a2 = a * a; float d = NoH * NoH * (a2 - 1.0) + 1.0; return a2 / (PI * d * d); }
float V_SmithC(float NoV, float NoL, float a){ float a2 = a * a;
  float gv = NoL * sqrt(NoV * NoV * (1.0 - a2) + a2), gl = NoV * sqrt(NoL * NoL * (1.0 - a2) + a2);
  return 0.5 / max(gv + gl, 1e-5); }
vec3 F_Schlick(vec3 f0, float VoH){ return f0 + (1.0 - f0) * pow(1.0 - VoH, 5.0); }

vec3 gDiff = vec3(0.0);
vec3 brdf(vec3 N, vec3 V, vec3 L, vec3 base, float metal, float rough){
  vec3 H = normalize(V + L);
  float NoL = max(dot(N, L), 0.0), NoV = max(dot(N, V), 1e-4), NoH = max(dot(N, H), 0.0), VoH = max(dot(V, H), 0.0);
  float a = max(rough * rough, 0.002);
  vec3 f0 = mix(vec3(0.04), base, metal);
  vec3 F = F_Schlick(f0, VoH);
  vec3 spec = D_GGX(NoH, a) * V_SmithC(NoV, NoL, a) * F;
  vec3 diff = (1.0 - F) * (1.0 - metal) * base / PI;
  gDiff += diff * NoL;
  return (diff + spec) * NoL;
}
float shadowAt(vec3 N){
  if (uShadowOn < 0.5) return 1.0;
  vec3 p = vSh.xyz / vSh.w * 0.5 + 0.5;
  if (p.x < 0.0 || p.x > 1.0 || p.y < 0.0 || p.y > 1.0) return 1.0;
  float bias = 0.0006 + 0.0012 * (1.0 - max(dot(N, uMoonDir), 0.0));
  float s = 0.0;
  for (int i = -2; i <= 2; i++) for (int j = -2; j <= 2; j++)
    s += texture(tShadow, vec3(p.xy + vec2(i, j) * uShadowTexel * 1.25, p.z - bias));
  return s / 25.0;
}
float contactAO(){
  float occ = 0.0;
  for (int i = 0; i < 16; i++) {
    float a = float(i) * 2.39996, rr = 0.025 + 0.20 * sqrt(float(i) / 16.0);
    vec3 q = vPos + vec3(cos(a) * rr, 0.0, sin(a) * rr);
    vec4 c = uContVP * vec4(q, 1.0); vec2 uv = c.xy / c.w * 0.5 + 0.5;
    float h = texture(tCont, uv).r - vPos.y; // clearance of the lowest prop geometry above
    occ += (1.0 - smoothstep(0.0, 0.55, h)) * (1.0 - rr * 2.4);
  }
  return clamp(1.0 - occ / 16.0 * 1.25, 0.0, 1.0);
}
void main(){
  vec4 base = uBaseF * vCol; float metal = uMetal, rough = uRough, occ = 1.0;
  if (uHasBase) base *= texture(tBase, vUV);
  if (uMask && base.a < uCutoff) discard;
  if (uHasORM) { vec3 orm = texture(tORM, vUV).rgb; rough *= orm.g; metal *= orm.b; if (uHasOcc) occ = 1.0 + uOccS * (orm.r - 1.0); }
  vec3 N = normalize(vN);
  if (uDouble && !gl_FrontFacing) N = -N;
  if (uHasNrm && uHasTan) {
    vec3 T = normalize(vT.xyz - N * dot(N, vT.xyz)); vec3 B = cross(N, T) * vT.w;
    if (uDouble && !gl_FrontFacing) { T = -T; B = -B; }
    vec3 tn = texture(tNrm, vUV).xyz * 2.0 - 1.0; tn.xy *= uNScale;
    N = normalize(T * tn.x + B * tn.y + N * tn.z);
  }
  if (uUnlit) { // KHR_materials_unlit
    vec3 c = base.rgb * uUnlitScale;
    frag = uBlend ? vec4(c * base.a, base.a) : vec4(c, 1.0);
    if (uDebug > 0) frag = vec4(pow(base.rgb, vec3(2.2)), 1.0);
    return;
  }
  float fade = 1.0;
  if (uGround) {
    float d = length(vPos.xz);
    float n = sin(vPos.x * 1.7 + sin(vPos.z * 0.9) * 1.3) * 0.5 + 0.5;
    base = vec4(mix(vec3(0.030, 0.036, 0.060), vec3(0.050, 0.058, 0.090), n), 1.0);
    rough = 0.93; metal = 0.0; occ = contactAO();
    fade = 1.0 - smoothstep(3.0, 9.0, d);
  }
  if (uRecv) occ *= contactAO();
  vec3 V = normalize(uCam - vPos);
  float sh = shadowAt(N);
  vec3 diffAcc = vec3(0.0);
  gDiff = vec3(0.0);
  vec3 col = brdf(N, V, uMoonDir, base.rgb, metal, rough) * uMoonCol * sh;
  diffAcc += gDiff * uMoonCol * sh; gDiff = vec3(0.0);
  col += brdf(N, V, uRimDir, base.rgb, metal, rough) * uRimCol;
  diffAcc += gDiff * uRimCol; gDiff = vec3(0.0);
  for (int i = 0; i < 4; i++) {
    if (i >= uNPL) break;
    vec3 Lv = uPLPos[i] - vPos; float d2 = dot(Lv, Lv), d = sqrt(d2);
    float win = pow(clamp(1.0 - pow(d / uPLRange[i], 4.0), 0.0, 1.0), 2.0);
    col += brdf(N, V, Lv / d, base.rgb, metal, rough) * uPLCol[i] * win / max(d2, 1e-4);
    diffAcc += gDiff * uPLCol[i] * win / max(d2, 1e-4); gDiff = vec3(0.0);
  }
  // ambient: diffuse irradiance + split-sum specular from the procedural sky
  float NoV = max(dot(N, V), 1e-4);
  vec3 f0 = mix(vec3(0.04), base.rgb, metal);
  vec2 ab = dfgApprox(NoV, rough);
  vec3 R = reflect(-V, N);
  float specOcc = clamp(pow(NoV + occ, exp2(-16.0 * rough - 1.0)) - 1.0 + occ, 0.0, 1.0);
  vec3 ambD = (1.0 - metal) * base.rgb * skyIrr(N) * occ;
  vec3 amb = ambD + envSpec(R, rough) * (f0 * ab.x + ab.y) * specOcc;
  col += amb * uEnvI; diffAcc += ambD * uEnvI;
  vec3 em = uEmis * uEmisS; if (uHasEmisTex) em *= texture(tEmis, vUV).rgb;
  col += em;
  if (uDebug == 1) col = N * 0.5 + 0.5;
  else if (uDebug == 2) col = base.rgb;
  else if (uDebug == 3) col = vec3(rough);
  else if (uDebug == 4) col = vec3(metal);
  else if (uDebug == 5) col = vec3(occ);
  else if (uDebug == 6) { vec2 g = floor(vUV * 64.0); col = vec3(mod(g.x + g.y, 2.0) * 0.6 + 0.2) * (0.5 + 0.5 * max(dot(N, normalize(vec3(0.3,1,0.5))), 0.0)); }
  if (uDebug > 0) { frag = vec4(pow(col, vec3(2.2)), 1.0); return; }
  if (uHaze > 0.0) col = mix(col, uHazeCol, uHaze * (1.0 - exp(-max(length(vPos - uCam) - 14.0, 0.0) * 0.022)));
  float alpha = uBlend ? base.a : 1.0;
  if (uGround) alpha = fade;
  // premultiplied: diffuse fades with alpha, reflections and emission do not
  frag = uBlend ? vec4(col - diffAcc * (1.0 - alpha), alpha) : vec4(col * alpha, alpha);
}`;

const DEPTH_VS = `#version 300 es
layout(location=0) in vec3 aPos; uniform mat4 uModel, uVP; out float vY;
void main(){ vec4 w = uModel * vec4(aPos, 1.0); vY = w.y; gl_Position = uVP * w; }`;
const DEPTH_FS = `#version 300 es
precision highp float; in float vY; out vec4 frag; void main(){ frag = vec4(vY, 0.0, 0.0, 1.0); }`;

const QUAD_VS = `#version 300 es
const vec2 P[3] = vec2[3](vec2(-1,-1), vec2(3,-1), vec2(-1,3));
out vec2 vUV; void main(){ vec2 p = P[gl_VertexID]; vUV = p * 0.5 + 0.5; gl_Position = vec4(p, 0, 1); }`;
const BG_FS = `#version 300 es
precision highp float; in vec2 vUV; out vec4 frag;
float h(vec2 p){ return fract(sin(dot(p, vec2(12.9898, 78.233))) * 43758.5453); }
void main(){
  vec3 top = vec3(0.0027, 0.0070, 0.0284), bot = vec3(0.0105, 0.0185, 0.0545);
  vec3 c = mix(bot, top, smoothstep(0.0, 1.0, vUV.y));
  vec2 d = vUV - vec2(0.5, 0.45); c *= 1.0 - 0.35 * dot(d, d);
  frag = vec4(c, 1.0);
}`;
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
const FINAL_FS = `#version 300 es
precision highp float; in vec2 vUV; uniform sampler2D tHDR, tBloom; uniform float uExposure, uBloom; out vec4 frag;
vec3 aces(vec3 x){ return clamp((x * (2.51 * x + 0.03)) / (x * (2.43 * x + 0.59) + 0.14), 0.0, 1.0); }
vec3 srgb(vec3 c){ return mix(c * 12.92, 1.055 * pow(c, vec3(1.0 / 2.4)) - 0.055, step(0.0031308, c)); }
float h(vec2 p){ return fract(sin(dot(p, vec2(12.9898, 78.233))) * 43758.5453); }
void main(){
  vec3 c = texture(tHDR, vUV).rgb + texture(tBloom, vUV).rgb * uBloom;
  c = srgb(aces(c * uExposure));
  c += (h(gl_FragCoord.xy) - 0.5) / 255.0; // dither
  frag = vec4(c, 1.0);
}`;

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
  for (let i = 0; i < n; i++) { const info = gl.getActiveUniform(p, i); const name = info.name.replace(/\[0\]$/, '');
    u[name] = gl.getUniformLocation(p, info.name); }
  return { p, u };
}
const progPBR = compile(PBR_VS, PBR_FS), progDepth = compile(DEPTH_VS, DEPTH_FS), progBG = compile(QUAD_VS, BG_FS);
const progDown = compile(QUAD_VS, DOWN_FS), progUp = compile(QUAD_VS, UP_FS), progFinal = compile(QUAD_VS, FINAL_FS);

// ------------------------------------------------------------------ GLB loading
const CT = { 5120: Int8Array, 5121: Uint8Array, 5122: Int16Array, 5123: Uint16Array, 5125: Uint32Array, 5126: Float32Array };
const NC = { SCALAR: 1, VEC2: 2, VEC3: 3, VEC4: 4, MAT4: 16 };

async function loadGLB(url) {
  const t0 = performance.now();
  const buf = await (await fetch(url, { cache: 'no-store' })).arrayBuffer();
  const dv = new DataView(buf);
  if (dv.getUint32(0, true) !== 0x46546C67) throw new Error('not a GLB: ' + url);
  if (dv.getUint32(4, true) !== 2) throw new Error('GLB version != 2');
  if (dv.getUint32(8, true) !== buf.byteLength) throw new Error('GLB length mismatch');
  const jl = dv.getUint32(12, true);
  if (dv.getUint32(16, true) !== 0x4E4F534A) throw new Error('first chunk is not JSON');
  const json = JSON.parse(new TextDecoder().decode(new Uint8Array(buf, 20, jl)));
  const bl = dv.getUint32(20 + jl, true);
  if (dv.getUint32(24 + jl, true) !== 0x004E4942) throw new Error('second chunk is not BIN');
  const bin = new Uint8Array(buf, 28 + jl, bl);
  const supported = new Set(['KHR_lights_punctual', 'KHR_materials_emissive_strength', 'KHR_materials_unlit']);
  for (const e of json.extensionsRequired || []) if (!supported.has(e)) throw new Error('unsupported required ext ' + e);
  const view = i => { const v = json.bufferViews[i]; return new Uint8Array(bin.buffer, bin.byteOffset + (v.byteOffset || 0), v.byteLength); };
  const accessor = i => { const a = json.accessors[i]; const v = json.bufferViews[a.bufferView];
    const T = CT[a.componentType]; const n = NC[a.type];
    if (v.byteStride && v.byteStride !== n * T.BYTES_PER_ELEMENT) throw new Error('interleaved data not supported in test viewer');
    const off = bin.byteOffset + (v.byteOffset || 0) + (a.byteOffset || 0);
    if (off % T.BYTES_PER_ELEMENT) throw new Error('misaligned accessor ' + i);
    return new T(bin.buffer, off, a.count * n); };
  // textures
  const images = await Promise.all((json.images || []).map(async im => {
    const blob = new Blob([view(im.bufferView)], { type: im.mimeType });
    return createImageBitmap(blob, { colorSpaceConversion: 'none', premultiplyAlpha: 'none', imageOrientation: 'none' });
  }));
  const texCache = new Map();
  const getTex = (ti, srgb) => {
    const key = ti + (srgb ? 's' : 'l'); if (texCache.has(key)) return texCache.get(key);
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
  const materials = (json.materials || []).map(m => {
    const pb = m.pbrMetallicRoughness || {};
    const ext = m.extensions || {};
    return {
      name: m.name, baseF: pb.baseColorFactor || [1, 1, 1, 1],
      metal: pb.metallicFactor ?? 1, rough: pb.roughnessFactor ?? 1,
      base: pb.baseColorTexture ? getTex(pb.baseColorTexture.index, true) : null,
      orm: pb.metallicRoughnessTexture ? getTex(pb.metallicRoughnessTexture.index, false) : null,
      occ: !!m.occlusionTexture, occS: m.occlusionTexture ? (m.occlusionTexture.strength ?? 1) : 1,
      nrm: m.normalTexture ? getTex(m.normalTexture.index, false) : null, nScale: m.normalTexture ? (m.normalTexture.scale ?? 1) : 1,
      emis: m.emissiveFactor || [0, 0, 0], emisS: (ext.KHR_materials_emissive_strength || {}).emissiveStrength ?? 1,
      emisTex: m.emissiveTexture ? getTex(m.emissiveTexture.index, true) : null,
      blend: m.alphaMode === 'BLEND', mask: m.alphaMode === 'MASK', cutoff: m.alphaCutoff ?? 0.5,
      double: !!m.doubleSided, unlit: !!ext.KHR_materials_unlit,
    };
  });
  const meshes = json.meshes.map(me => me.primitives.map(pr => {
    const vao = gl.createVertexArray(); gl.bindVertexArray(vao);
    const attrs = [['POSITION', 0, 3], ['NORMAL', 1, 3], ['TANGENT', 2, 4], ['TEXCOORD_0', 3, 2], ['COLOR_0', 4, 0]];
    let tris = 0, hasTan = false, bmin = [1e9, 1e9, 1e9], bmax = [-1e9, -1e9, -1e9], cpu = null;
    for (const [name, loc] of attrs) {
      if (pr.attributes[name] === undefined) { gl.disableVertexAttribArray(loc); continue; }
      const acc = json.accessors[pr.attributes[name]];
      const data = accessor(pr.attributes[name]);
      if (name === 'TANGENT') hasTan = true;
      if (name === 'POSITION') { bmin = acc.min; bmax = acc.max; cpu = data; }
      const b = gl.createBuffer(); gl.bindBuffer(gl.ARRAY_BUFFER, b); gl.bufferData(gl.ARRAY_BUFFER, data, gl.STATIC_DRAW);
      gl.enableVertexAttribArray(loc);
      // FLOAT, or normalized integer (COLOR_0 as UNSIGNED_BYTE / UNSIGNED_SHORT)
      gl.vertexAttribPointer(loc, NC[acc.type], acc.componentType, acc.componentType !== 5126, 0, 0);
    }
    const ia = json.accessors[pr.indices]; const idx = accessor(pr.indices);
    const ib = gl.createBuffer(); gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, ib); gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, idx, gl.STATIC_DRAW);
    gl.bindVertexArray(null);
    tris = ia.count / 3;
    return { vao, count: ia.count, type: ia.componentType, mat: materials[pr.material ?? 0], hasTan, tris, bmin, bmax, cpu, idx };
  }));
  // node hierarchy
  const lights = ((json.extensions || {}).KHR_lights_punctual || {}).lights || [];
  const draws = [], plights = [], nodeWorld = {};
  const walk = (ni, parent) => {
    const n = json.nodes[ni];
    const local = n.matrix ? new Float32Array(n.matrix) : M4.trs(n.translation || [0, 0, 0], n.rotation || [0, 0, 0, 1], n.scale || [1, 1, 1]);
    const world = M4.mul(parent, local);
    if (n.name) nodeWorld[n.name] = world;
    if (n.mesh !== undefined) for (const p of meshes[n.mesh]) draws.push({ prim: p, local: world, name: n.name });
    const le = (n.extensions || {}).KHR_lights_punctual;
    if (le) { const L = lights[le.light]; plights.push({ local: world, color: L.color || [1, 1, 1], intensity: L.intensity ?? 1, range: L.range || 1e3, type: L.type, name: n.name }); }
    for (const c of n.children || []) walk(c, world);
  };
  for (const r of json.scenes[json.scene || 0].nodes) walk(r, M4.ident());
  const tris = draws.reduce((s, d) => s + d.prim.tris, 0);
  return { url, json, draws, plights, nodeWorld, tris, bytes: buf.byteLength, ms: performance.now() - t0 };
}

// ------------------------------------------------------------------ render targets
let W = 0, H = 0, msFBO, msColor, msDepth, hdrFBO, hdrTex, bloom = [];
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
function resize() {
  const dpr = Math.min(window.devicePixelRatio || 1, 2);
  const w = Math.round(canvas.clientWidth * dpr), h = Math.round(canvas.clientHeight * dpr);
  if (w === W && h === H) return; W = w; H = h; canvas.width = w; canvas.height = h;
  msFBO = gl.createFramebuffer(); gl.bindFramebuffer(gl.FRAMEBUFFER, msFBO);
  msColor = gl.createRenderbuffer(); gl.bindRenderbuffer(gl.RENDERBUFFER, msColor);
  gl.renderbufferStorageMultisample(gl.RENDERBUFFER, 4, gl.RGBA16F, w, h);
  gl.framebufferRenderbuffer(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.RENDERBUFFER, msColor);
  msDepth = gl.createRenderbuffer(); gl.bindRenderbuffer(gl.RENDERBUFFER, msDepth);
  gl.renderbufferStorageMultisample(gl.RENDERBUFFER, 4, gl.DEPTH_COMPONENT24, w, h);
  gl.framebufferRenderbuffer(gl.FRAMEBUFFER, gl.DEPTH_ATTACHMENT, gl.RENDERBUFFER, msDepth);
  hdrTex = mkTex(w, h, gl.RGBA, gl.HALF_FLOAT, gl.RGBA16F, gl.LINEAR); hdrFBO = mkFBO(hdrTex);
  bloom = []; let bw = w, bh = h;
  for (let i = 0; i < 6; i++) { bw = Math.max(1, bw >> 1); bh = Math.max(1, bh >> 1);
    const t = mkTex(bw, bh, gl.RGBA, gl.HALF_FLOAT, gl.RGBA16F, gl.LINEAR); bloom.push({ t, f: mkFBO(t), w: bw, h: bh }); }
}
const SH = 2048;
const shadowTex = gl.createTexture(); gl.bindTexture(gl.TEXTURE_2D, shadowTex);
gl.texStorage2D(gl.TEXTURE_2D, 1, gl.DEPTH_COMPONENT24, SH, SH);
gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_COMPARE_MODE, gl.COMPARE_REF_TO_TEXTURE);
gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
const shadowFBO = mkFBO(null, shadowTex);
const CN = 1024;
const contTex = mkTex(CN, CN, gl.RED, gl.FLOAT, gl.R32F, gl.NEAREST);
const contDepth = gl.createRenderbuffer(); gl.bindRenderbuffer(gl.RENDERBUFFER, contDepth);
gl.renderbufferStorage(gl.RENDERBUFFER, gl.DEPTH_COMPONENT24, CN, CN);
const contFBO = mkFBO(contTex); gl.framebufferRenderbuffer(gl.FRAMEBUFFER, gl.DEPTH_ATTACHMENT, gl.RENDERBUFFER, contDepth);

gl.vertexAttrib4f(4, 1, 1, 1, 1); // COLOR_0 default for primitives without vertex colours
// ground disc
const ground = (() => {
  const pos = [0, 0, 0], idx = [], N = 96, R = 12;
  for (let i = 0; i <= N; i++) { const a = i / N * Math.PI * 2; pos.push(Math.cos(a) * R, 0, -Math.sin(a) * R); }
  for (let i = 1; i <= N; i++) idx.push(0, i, i + 1);
  const vao = gl.createVertexArray(); gl.bindVertexArray(vao);
  const b = gl.createBuffer(); gl.bindBuffer(gl.ARRAY_BUFFER, b); gl.bufferData(gl.ARRAY_BUFFER, new Float32Array(pos), gl.STATIC_DRAW);
  gl.enableVertexAttribArray(0); gl.vertexAttribPointer(0, 3, gl.FLOAT, false, 0, 0);
  gl.disableVertexAttribArray(1); gl.vertexAttrib3f(1, 0, 1, 0);
  gl.disableVertexAttribArray(2); gl.vertexAttrib4f(2, 1, 0, 0, 1);
  gl.disableVertexAttribArray(3); gl.vertexAttrib2f(3, 0, 0);
  const ib = gl.createBuffer(); gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, ib); gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, new Uint16Array(idx), gl.STATIC_DRAW);
  gl.bindVertexArray(null);
  return { vao, count: idx.length };
})();

// ------------------------------------------------------------------ scene state
const S = {
  models: [], // {glb, offset:[x,y,z], yaw}
  cam: { yaw: 0.6, pitch: 0.18, dist: 3.2, target: [0, 0.45, 0], fov: 30 },
  moonDir: V.norm([-0.55, 0.62, 0.56]), moonCol: [0.78, 0.85, 1.0], moonI: 2.3,
  rimDir: V.norm([0.7, 0.35, -0.6]), rimCol: [0.40, 0.48, 0.70], rimI: 0.6,
  env: 1.3, exposure: 1.2, bloom: 0.35, lampOn: true, lampScale: 1.0, debug: 0, shadows: true, groundOn: true, spin: false,
  near: 0.05, far: 60, haze: 0, hazeCol: [0.020, 0.030, 0.070], shadowPad: 0.3,
};
function modelMatrix(m, local) {
  const k = m.scale || 1, c = Math.cos(m.yaw || 0) * k, s = Math.sin(m.yaw || 0) * k;
  const R = new Float32Array([c, 0, -s, 0, 0, k, 0, 0, s, 0, c, 0, m.offset[0], m.offset[1], m.offset[2], 1]);
  return M4.mul(R, local);
}
function sceneBounds() {
  let mn = [1e9, 1e9, 1e9], mx = [-1e9, -1e9, -1e9];
  for (const m of S.models) if (!m.ground) for (const d of m.glb.draws) {
    const M = modelMatrix(m, d.local);
    for (let i = 0; i < 8; i++) { const p = M4.apply(M, [i & 1 ? d.prim.bmax[0] : d.prim.bmin[0], i & 2 ? d.prim.bmax[1] : d.prim.bmin[1], i & 4 ? d.prim.bmax[2] : d.prim.bmin[2]]);
      for (let k = 0; k < 3; k++) { mn[k] = Math.min(mn[k], p[k]); mx[k] = Math.max(mx[k], p[k]); } }
  }
  return { mn, mx };
}

function drawPrim(prog, d, M, VP) {
  const u = prog.u, mat = d.prim.mat;
  gl.uniformMatrix4fv(u.uModel, false, M);
  if (u.uNM) gl.uniformMatrix3fv(u.uNM, false, M4.normalMat(M));
  if (prog === progPBR) {
    const bind = (unit, tex, name) => { gl.activeTexture(gl.TEXTURE0 + unit); gl.bindTexture(gl.TEXTURE_2D, tex); gl.uniform1i(u[name], unit); };
    gl.uniform1i(u.uHasBase, mat.base ? 1 : 0); if (mat.base) bind(0, mat.base, 'tBase');
    gl.uniform1i(u.uHasORM, mat.orm ? 1 : 0); if (mat.orm) bind(1, mat.orm, 'tORM');
    gl.uniform1i(u.uHasNrm, mat.nrm ? 1 : 0); if (mat.nrm) bind(2, mat.nrm, 'tNrm');
    gl.uniform1i(u.uHasEmisTex, mat.emisTex ? 1 : 0); if (mat.emisTex) bind(3, mat.emisTex, 'tEmis');
    gl.uniform1i(u.uHasOcc, mat.occ ? 1 : 0); gl.uniform1i(u.uHasTan, d.prim.hasTan ? 1 : 0);
    gl.uniform4fv(u.uBaseF, mat.baseF); gl.uniform1f(u.uMetal, mat.metal); gl.uniform1f(u.uRough, mat.rough);
    gl.uniform1f(u.uNScale, mat.nScale); gl.uniform1f(u.uOccS, mat.occS);
    const lampMul = /glass|bulb|mantle|emis/i.test(mat.name || '') ? (S.lampOn ? S.lampScale : 0.0) : 1.0;
    gl.uniform3fv(u.uEmis, mat.emis); gl.uniform1f(u.uEmisS, mat.emisS * lampMul);
    gl.uniform1i(u.uBlend, mat.blend ? 1 : 0); gl.uniform1i(u.uDouble, mat.double ? 1 : 0); gl.uniform1i(u.uGround, 0);
    gl.uniform1i(u.uMask, mat.mask ? 1 : 0); gl.uniform1f(u.uCutoff, mat.cutoff ?? 0.5); gl.uniform1i(u.uRecv, d.recv ? 1 : 0);
    gl.uniform1i(u.uUnlit, mat.unlit ? 1 : 0); gl.uniform1f(u.uUnlitScale, mat.unlit && /glass/i.test(mat.name || '') ? (S.lampOn ? 1.0 : 0.12) : 1.0);
  }
  gl.bindVertexArray(d.prim.vao);
  gl.drawElements(gl.TRIANGLES, d.prim.count, d.prim.type, 0);
}

let lastFrameMs = 0;
function render() {
  resize();
  const t0 = performance.now();
  const asp = W / H, c = S.cam;
  const eye = c.eye ? c.eye : V.add(c.target, [Math.sin(c.yaw) * Math.cos(c.pitch) * c.dist, Math.sin(c.pitch) * c.dist, Math.cos(c.yaw) * Math.cos(c.pitch) * c.dist]);
  const view = M4.lookAt(eye, c.target, [0, 1, 0]);
  const VP = M4.mul(M4.persp(c.fov * Math.PI / 180, asp, S.near, S.far), view);
  const all = [];
  for (const m of S.models) for (const d of m.glb.draws) all.push({ d: m.ground ? Object.assign({}, d, { recv: true }) : d, M: modelMatrix(m, d.local), ground: !!m.ground });
  const opaque = all.filter(o => !o.d.prim.mat.blend);
  const blend = all.filter(o => o.d.prim.mat.blend);
  const bb = sceneBounds();
  const ctr = V.scale(V.add(bb.mn, bb.mx), 0.5);
  const rad = Math.max(0.5, Math.hypot(bb.mx[0] - bb.mn[0], bb.mx[1] - bb.mn[1], bb.mx[2] - bb.mn[2]) * 0.5 + S.shadowPad);
  // ---- shadow map (moon)
  const leye = V.add(ctr, V.scale(S.moonDir, rad * 3));
  const lightVP = M4.mul(M4.ortho(-rad, rad, -rad, rad, rad * 0.5, rad * 6), M4.lookAt(leye, ctr, [0, 1, 0]));
  gl.bindFramebuffer(gl.FRAMEBUFFER, shadowFBO); gl.viewport(0, 0, SH, SH);
  gl.enable(gl.DEPTH_TEST); gl.depthMask(true); gl.clear(gl.DEPTH_BUFFER_BIT); gl.disable(gl.CULL_FACE);
  gl.colorMask(false, false, false, false);
  gl.useProgram(progDepth.p); gl.uniformMatrix4fv(progDepth.u.uVP, false, lightVP);
  for (const o of opaque) if (!o.ground) drawPrim(progDepth, o.d, o.M, lightVP);   // the ground's own shadows are baked
  gl.colorMask(true, true, true, true);
  // ---- contact map: lowest geometry height seen from below
  const ext = Math.max(bb.mx[0] - bb.mn[0], bb.mx[2] - bb.mn[2]) * 0.5 + 0.5;
  const contVP = M4.mul(M4.ortho(-ext, ext, -ext, ext, 0.01, 20), M4.lookAt([ctr[0], -1, ctr[2]], [ctr[0], 0, ctr[2]], [0, 0, -1]));
  gl.bindFramebuffer(gl.FRAMEBUFFER, contFBO); gl.viewport(0, 0, CN, CN);
  gl.clearColor(10, 0, 0, 1); gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
  gl.useProgram(progDepth.p); gl.uniformMatrix4fv(progDepth.u.uVP, false, contVP);
  for (const o of opaque) if (!o.ground) drawPrim(progDepth, o.d, o.M, contVP);
  // ---- main pass
  gl.bindFramebuffer(gl.FRAMEBUFFER, msFBO); gl.viewport(0, 0, W, H);
  gl.clearColor(0, 0, 0, 1); gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
  gl.disable(gl.DEPTH_TEST); gl.useProgram(progBG.p); gl.drawArrays(gl.TRIANGLES, 0, 3); gl.enable(gl.DEPTH_TEST);
  const P = progPBR, u = P.u;
  gl.useProgram(P.p);
  gl.uniformMatrix4fv(u.uVP, false, VP); gl.uniformMatrix4fv(u.uLightVP, false, lightVP); gl.uniformMatrix4fv(u.uContVP, false, contVP);
  gl.uniform3fv(u.uCam, eye);
  gl.uniform3fv(u.uMoonDir, S.moonDir); gl.uniform3fv(u.uMoonCol, V.scale(S.moonCol, S.moonI));
  gl.uniform3fv(u.uRimDir, S.rimDir); gl.uniform3fv(u.uRimCol, V.scale(S.rimCol, S.rimI));
  gl.uniform1f(u.uHaze, S.debug ? 0 : S.haze); gl.uniform3fv(u.uHazeCol, S.hazeCol);
  gl.uniform1f(u.uEnvI, S.env); gl.uniform1f(u.uShadowOn, S.shadows ? 1 : 0); gl.uniform1i(u.uDebug, S.debug);
  gl.uniform2f(u.uShadowTexel, 1 / SH, 1 / SH);
  gl.activeTexture(gl.TEXTURE5); gl.bindTexture(gl.TEXTURE_2D, shadowTex); gl.uniform1i(u.tShadow, 5);
  gl.activeTexture(gl.TEXTURE6); gl.bindTexture(gl.TEXTURE_2D, contTex); gl.uniform1i(u.tCont, 6);
  // point lights (KHR_lights_punctual): radiance = I[cd] * color / d^2; scale 1/683 * k maps
  // photometric units into this viewer's moonlight-relative units
  const pl = [];
  for (const m of S.models) for (const L of m.glb.plights) if (L.type === 'point') {
    const M = modelMatrix(m, L.local); pl.push({ p: [M[12], M[13], M[14]], c: V.scale(L.color, L.intensity * 0.30 * (S.lampK || 1) * (S.lampOn ? S.lampScale : 0)), r: L.range }); }
  gl.uniform1i(u.uNPL, Math.min(4, pl.length));
  if (pl.length) {
    gl.uniform3fv(u.uPLPos, pl.slice(0, 4).flatMap(l => l.p)); gl.uniform3fv(u.uPLCol, pl.slice(0, 4).flatMap(l => l.c));
    gl.uniform1fv(u.uPLRange, pl.slice(0, 4).map(l => l.r));
  }
  gl.enable(gl.CULL_FACE); gl.cullFace(gl.BACK);
  for (const o of opaque) { if (o.d.prim.mat.double) gl.disable(gl.CULL_FACE); else gl.enable(gl.CULL_FACE); drawPrim(P, o.d, o.M, VP); }
  // ground (premultiplied fade)
  if (S.groundOn && !S.models.some(m => m.ground)) {
    gl.enable(gl.BLEND); gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
    gl.uniform1i(u.uGround, 1); gl.uniform1i(u.uUnlit, 0); gl.uniform1i(u.uMask, 0); gl.uniform1i(u.uRecv, 0); gl.uniform1i(u.uHasBase, 0); gl.uniform1i(u.uHasORM, 0); gl.uniform1i(u.uHasNrm, 0);
    gl.uniform1i(u.uHasEmisTex, 0); gl.uniform3fv(u.uEmis, [0, 0, 0]); gl.uniform1i(u.uBlend, 0); gl.uniform1i(u.uDouble, 0);
    gl.uniform4fv(u.uBaseF, [1, 1, 1, 1]); gl.uniform1f(u.uMetal, 0); gl.uniform1f(u.uRough, 1);
    gl.uniformMatrix4fv(u.uModel, false, M4.ident()); gl.uniformMatrix3fv(u.uNM, false, new Float32Array([1, 0, 0, 0, 1, 0, 0, 0, 1]));
    gl.bindVertexArray(ground.vao); gl.drawElements(gl.TRIANGLES, ground.count, gl.UNSIGNED_SHORT, 0);
    gl.uniform1i(u.uGround, 0); gl.disable(gl.BLEND);
  }
  // transparent, back to front
  blend.sort((a, b) => {
    const pa = [a.M[12], a.M[13], a.M[14]], pb = [b.M[12], b.M[13], b.M[14]];
    return V.dot(V.sub(pb, eye), V.sub(pb, eye)) - V.dot(V.sub(pa, eye), V.sub(pa, eye)); });
  gl.enable(gl.BLEND); gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA); gl.depthMask(false);
  for (const o of blend) {
    gl.enable(gl.CULL_FACE);
    if (o.d.prim.mat.double) { gl.cullFace(gl.FRONT); drawPrim(P, o.d, o.M, VP); gl.cullFace(gl.BACK); }
    drawPrim(P, o.d, o.M, VP);
  }
  gl.depthMask(true); gl.disable(gl.BLEND);
  // ---- resolve MSAA -> HDR texture
  gl.bindFramebuffer(gl.READ_FRAMEBUFFER, msFBO); gl.bindFramebuffer(gl.DRAW_FRAMEBUFFER, hdrFBO);
  gl.blitFramebuffer(0, 0, W, H, 0, 0, W, H, gl.COLOR_BUFFER_BIT, gl.NEAREST);
  // ---- bloom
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
  // ---- final
  gl.bindFramebuffer(gl.FRAMEBUFFER, null); gl.viewport(0, 0, W, H);
  gl.useProgram(progFinal.p);
  gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D, hdrTex); gl.uniform1i(progFinal.u.tHDR, 0);
  gl.activeTexture(gl.TEXTURE1); gl.bindTexture(gl.TEXTURE_2D, bloom[0].t); gl.uniform1i(progFinal.u.tBloom, 1);
  gl.uniform1f(progFinal.u.uExposure, S.exposure); gl.uniform1f(progFinal.u.uBloom, S.debug ? 0 : S.bloom);
  gl.drawArrays(gl.TRIANGLES, 0, 3);
  lastFrameMs = performance.now() - t0;
}

// ------------------------------------------------------------------ public API
const cache = {};
async function getGLB(url) { if (!cache[url]) cache[url] = await loadGLB(url); return cache[url]; }
const SCENES = {
  bench: [{ url: '../bench/bench.glb', offset: [0, 0, 0] }],
  lamp: [{ url: '../lamp/lamp.glb', offset: [0, 0, 0] }],
  both: [{ url: '../bench/bench.glb', offset: [-0.55, 0, 0.25], yaw: 0.0 }, { url: '../lamp/lamp.glb', offset: [0.85, 0, -0.15] }],
  // shared hero scene: terrain + props planted on the spots exported by ground.glb
  // (same turn, size and sink as SCENE.props in js/props3d.js)
  ground: [{ url: '../ground/ground.glb', ground: true }],
  hero: [{ url: '../ground/ground.glb', ground: true }, { url: '../bench/bench.glb', spot: 'Bench_Spot', sink: 0.014, yaw: 0.26, scale: 1.22 }, { url: '../lamp/lamp.glb', spot: 'Lamp_Spot', sink: 0.02, yaw: -0.42 }],
  hero_mobile: [{ url: '../ground/ground.glb', ground: true }, { url: '../bench/bench.glb', spot: 'Bench_Spot_Mobile', sink: 0.014, yaw: 0.26, scale: 1.22 }, { url: '../lamp/lamp.glb', spot: 'Lamp_Spot_Mobile', sink: 0.02, yaw: -0.42 }],
};
const SINK = 0.025;
// the site's hero camera: eye (0, 1.55, 11) -> (0, 1, -2), 26 deg; mobile pulls back along the view line
const HERO_CAM = { eye: [0, 1.55, 11], target: [0, 1.0, -2], fov: 26 };
// lighting presets: studio-ish moonlight for single assets, darker night with the lamp as key for the pair
const LOOKS = {
  bench: { moonI: 2.3, env: 1.3, exposure: 1.2, lampK: 1 }, lamp: { moonI: 2.3, env: 1.3, exposure: 1.2, lampK: 1 },
  both: { moonI: 1.0, env: 0.8, exposure: 1.35, lampK: 2.2 },
  // close to the site's hero look (js/props3d.js): moon from the upper left / front
  ground: { moonI: 1.9, rimI: 0.7, env: 1.0, exposure: 1.25, bloom: 0.45, lampK: 1.1, near: 0.1, far: 200, shadowPad: 3.0 },
  hero: { moonI: 1.9, rimI: 0.7, env: 1.0, exposure: 1.25, bloom: 0.45, lampK: 1.1, near: 0.1, far: 200, shadowPad: 3.0 },
  hero_mobile: { moonI: 1.9, rimI: 0.7, env: 1.0, exposure: 1.25, bloom: 0.45, lampK: 1.1, near: 0.1, far: 200, shadowPad: 3.0 },
};
const LOOK_DEFAULTS = { moonI: 2.3, rimI: 0.6, env: 1.3, exposure: 1.2, bloom: 0.35, lampK: 1, near: 0.05, far: 60, shadowPad: 0.3, haze: 0 };
async function setScene(name) {
  S.models = [];
  Object.assign(S, LOOK_DEFAULTS, LOOKS[name] || {});
  let groundGLB = null;
  for (const m of SCENES[name]) {
    const glb = await getGLB(m.url);
    let offset = m.offset || [0, 0, 0];
    if (m.ground) groundGLB = glb;
    if (m.spot && groundGLB) { const w = groundGLB.nodeWorld[m.spot]; offset = [w[12], w[13] - (m.sink ?? SINK), w[14]]; }
    S.models.push({ glb, offset, yaw: m.yaw || 0, scale: m.scale || 1, ground: !!m.ground });
  }
  const t = S.models.reduce((s, m) => s + m.glb.tris, 0);
  document.getElementById('info').textContent = S.models.map(m => `${m.glb.url}: ${m.glb.tris} tris, ${(m.glb.bytes / 1048576).toFixed(2)} MB, parsed+uploaded in ${m.glb.ms.toFixed(0)} ms`).join('\n') + `\ntotal ${t} triangles  |  drag = orbit, wheel = zoom`;
  render();
}
function benchmark(n = 60) {
  // full frame incl. shadow, contact, MSAA resolve, bloom and tone-map passes;
  // a 1-pixel readPixels forces the GPU to finish each frame before timing it
  const px = new Uint8Array(4);
  render(); gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, px);
  const t0 = performance.now();
  for (let i = 0; i < n; i++) { render(); gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, px); }
  return (performance.now() - t0) / n;
}
window.viewer = { S, setScene, render, benchmark, info: () => S.models.map(m => ({ url: m.glb.url, tris: m.glb.tris, bytes: m.glb.bytes, draws: m.glb.draws.length, lights: m.glb.plights.length, nodes: m.glb.json.nodes.map(n => n.name) })),
  setCam(o) { if (!('eye' in o)) delete S.cam.eye; delete S.cam.base; Object.assign(S.cam, o); render(); }, set(o) { Object.assign(S, o); render(); },
  spot(name) { for (const m of S.models) if (m.glb.nodeWorld[name]) { const w = m.glb.nodeWorld[name]; return [w[12], w[13], w[14]]; } return null; },
  heroCam: HERO_CAM,
  // sRGB bytes of the last frame at (fx, fy) = fractions of width / height from the bottom-left
  sample(pts) { render(); const px = new Uint8Array(4);
    return pts.map(([fx, fy]) => { gl.readPixels(Math.round(fx * (W - 1)), Math.round(fy * (H - 1)), 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, px); return [px[0], px[1], px[2]]; }); },
  glErrors() { const e = []; let x; while ((x = gl.getError()) !== gl.NO_ERROR) e.push(x); return e; } };

// ------------------------------------------------------------------ interaction (manual use)
let drag = null;
canvas.addEventListener('pointerdown', e => { drag = { x: e.clientX, y: e.clientY }; canvas.setPointerCapture(e.pointerId); });
canvas.addEventListener('pointermove', e => {
  if (S.cam.eye && S.cam.parallax !== false) { // hero rig: cursor parallax like the site (eye.x +-2.3, eye.y +-0.6)
    const nx = e.clientX / innerWidth * 2 - 1, ny = e.clientY / innerHeight * 2 - 1;
    const base = S.cam.base || (S.cam.base = S.cam.eye.slice());
    S.cam.eye = [base[0] + nx * 2.3, base[1] - ny * 0.6, base[2]]; render(); return; }
  if (!drag) return;
  S.cam.yaw -= (e.clientX - drag.x) * 0.006; S.cam.pitch = Math.max(-0.2, Math.min(1.45, S.cam.pitch + (e.clientY - drag.y) * 0.005));
  drag = { x: e.clientX, y: e.clientY }; render(); });
canvas.addEventListener('pointerup', () => { drag = null; });
canvas.addEventListener('wheel', e => { e.preventDefault(); S.cam.dist = Math.max(0.3, Math.min(20, S.cam.dist * Math.exp(e.deltaY * 0.001))); render(); }, { passive: false });
window.addEventListener('resize', () => render());
const sceneSel = document.getElementById('scene');
sceneSel.addEventListener('change', () => { const n = sceneSel.value; presetCam(n); setScene(n); });
document.getElementById('lampBtn').addEventListener('click', e => { S.lampOn = !S.lampOn; e.target.setAttribute('aria-pressed', S.lampOn); render(); });
document.getElementById('spinBtn').addEventListener('click', e => { S.spin = !S.spin; e.target.setAttribute('aria-pressed', S.spin); if (S.spin) spin(); });
document.getElementById('debug').addEventListener('change', e => { S.debug = +e.target.value; render(); });
function spin() { if (!S.spin) return; S.cam.yaw += 0.006; render(); requestAnimationFrame(spin); }
function presetCam(n) {
  delete S.cam.eye; delete S.cam.base;
  if (n === 'bench') Object.assign(S.cam, { target: [0, 0.42, 0], dist: 3.6, pitch: 0.16, yaw: 0.65 });
  if (n === 'lamp') Object.assign(S.cam, { target: [0, 1.75, 0], dist: 9.0, pitch: 0.10, yaw: 0.65 });
  if (n === 'both') Object.assign(S.cam, { target: [0.2, 1.2, 0], dist: 8.0, pitch: 0.12, yaw: 0.3 });
  if (n === 'ground' || n === 'hero') Object.assign(S.cam, HERO_CAM);
  if (n === 'hero_mobile') Object.assign(S.cam, HERO_CAM, { eye: [0, 1.80, 17] });
}
const first = params.get('scene') || 'bench';
sceneSel.value = first; presetCam(first);
for (const k of ['yaw', 'pitch', 'dist', 'fov']) if (params.get(k)) S.cam[k] = +params.get(k);
window.viewerReady = setScene(first).then(() => true).catch(e => { console.error(e); document.getElementById('info').textContent = String(e); throw e; });
})();
