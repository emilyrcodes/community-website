/* Viewer for js/lake-models.js. Drag to orbit, scroll or pinch to zoom.
   The address can preset it: #m=lotusOpen&yaw=20&pitch=12&dist=3&tint=pink&sun=back&bare=1  (m=together for the lake) */
(function () {
  "use strict";
  const $ = (id) => document.getElementById(id), L = window.LakeModels, canvas = $("c"), info = $("info");
  const gl = canvas.getContext("webgl2", { alpha: true, antialias: true, preserveDrawingBuffer: true });
  if (!gl) { info.textContent = "This viewer needs WebGL 2."; return; }
  const Q = Object.fromEntries(new URLSearchParams(location.hash.slice(1)));
  if (Q.bare) document.body.className = "bare";
  const TINT = { none: [1, 1, 1], pink: [1, 0.955, 0.975], lilac: [0.90, 0.88, 1.0], cream: [1.0, 0.985, 0.93] };

  const VS = `#version 300 es
  layout(location=0) in vec3 aP; layout(location=1) in vec3 aN; layout(location=2) in vec2 aT; layout(location=3) in vec4 aC;
  uniform mat4 uVP; uniform vec4 uPlace; uniform vec3 uScale; out vec3 vP, vN; out vec2 vT; out vec4 vC;
  void main() { float c = cos(uPlace.w), s = sin(uPlace.w); mat3 Y = mat3(c, 0, s, 0, 1, 0, -s, 0, c);
    vP = Y * (aP * uScale) + uPlace.xyz; vN = Y * (aN / uScale); vT = aT; vC = aC; gl_Position = uVP * vec4(vP, 1.0); }`;
  const FS = `#version 300 es
  precision highp float; in vec3 vP, vN; in vec2 vT; in vec4 vC; out vec4 o;
  uniform sampler2D uTex, uNrm; uniform vec3 uEye, uSun, uTint; uniform int uKind; uniform float uWater;
  vec3 lin(vec3 c) { return pow(c, vec3(2.2)); }
  void main() {
    vec3 N = normalize(vN), V = normalize(uEye - vP); if (!gl_FrontFacing) N = -N;
    vec3 base = vC.rgb; float petal = 0.0;
    if (uKind > 0) base *= texture(uTex, vT).rgb;
    if (uKind == 1) { petal = step(vT.x, 0.955); base *= mix(vec3(1.0), uTint, petal); }
    if (uKind == 2 || uKind == 3) {                       // normal map: red leans along +u, green along +v
      vec3 dx = dFdx(vP), dy = dFdy(vP); vec2 tx = dFdx(vT), ty = dFdy(vT); float d = tx.x * ty.y - ty.x * tx.y;
      if (abs(d) > 1e-12) { vec3 T = (dx * ty.y - dy * tx.y) / d, B = (dy * tx.x - dx * ty.x) / d; vec3 n = texture(uNrm, vT).xyz * 2.0 - 1.0;
        N = normalize(normalize(T - N * dot(N, T)) * n.x + normalize(B - N * dot(N, B)) * n.y + N * n.z); }
    }
    base = lin(base); float ao = vC.a, f = max(0.0, dot(N, uSun)), b = max(0.0, dot(-N, uSun));
    vec3 sun = lin(vec3(1.0, 0.965, 0.92)), sky = mix(lin(vec3(0.80, 0.90, 0.92)), lin(vec3(0.90, 0.94, 1.0)), N.y * 0.5 + 0.5);
    vec3 c = base * (sky * 0.72 * ao / (1.0 - base * 0.45 * (1.0 - ao)) + sun * 0.66 * f * mix(0.5, 1.0, ao));
    if (petal > 0.5) c += base * vec3(0.24, 0.19, 0.20) * ao * (1.0 - 0.6 * f) + base * mix(vec3(1.0), base, 0.6) * sun * 0.55 * b * mix(0.25, 1.0, ao);     // light through the petal
    else if (uKind == 2) c += base * sun * 0.20 * b;
    vec3 H = normalize(V + uSun); float s = pow(max(0.0, dot(N, H)), uKind == 2 ? 60.0 : 24.0);
    c += sun * s * (uKind == 2 ? 0.14 : petal > 0.5 ? 0.05 : uKind == 3 ? 0.0 : 0.05) * ao;
    float fr = pow(1.0 - max(0.0, dot(N, V)), 4.0); c += sky * fr * (petal > 0.5 ? 0.05 : 0.07) * ao;
    if (uWater > 0.5 && vP.y < 0.0) { float d = -vP.y * 1.33; float path = d * (1.0 + 0.10 * length(uEye - vP)); c = mix(lin(vec3(0.52, 0.80, 0.82)), c, exp(-path * vec3(1.15, 0.62, 0.58))); }
    o = vec4(pow(clamp(c, 0.0, 1.0), vec3(1.0 / 2.2)), 1.0);
  }`;
  const WVS = `#version 300 es
  uniform mat4 uVP; out vec3 vP; void main() { vec2 q = vec2(gl_VertexID & 1, gl_VertexID >> 1) * 2.0 - 1.0; vP = vec3(q.x * 60.0, 0.0, q.y * 62.0 - 50.0); gl_Position = uVP * vec4(vP, 1.0); }`;
  const WFS = `#version 300 es
  precision highp float; in vec3 vP; out vec4 o; uniform vec3 uEye; uniform float uBody;
  void main() { if (uBody > 0.5) { o = vec4(0.52, 0.80, 0.82, 1.0); return; } vec3 V = uEye - vP; float t = length(V); V /= t; vec2 p = vP.xz, g = vec2(0.0); float a = 0.0, w = 1.0, f = 0.9;
    for (int i = 0; i < 7; i++) { a += 2.4; vec2 D = vec2(sin(a), cos(a)); g += D * cos(dot(D, p) * f * 2.2 + a) * w; f *= 1.5; w *= 0.72; }
    vec3 N = normalize(vec3(-g.x * 0.022, 1.0, -g.y * 0.022)), R = reflect(-V, N); float F = 0.03 + 0.85 * pow(1.0 - max(0.0, dot(N, V)), 5.0);
    vec3 sky = mix(vec3(0.95, 0.92, 0.97), vec3(0.76, 0.87, 0.97), clamp(abs(R.y) * 2.6, 0.0, 1.0)); F = max(F, smoothstep(16.0, 44.0, t) * 0.92);
    o = vec4(sky, F) ; }`;
  function program(v, f) { const p = gl.createProgram(); [[gl.VERTEX_SHADER, v], [gl.FRAGMENT_SHADER, f]].forEach(([k, s]) => { const h = gl.createShader(k); gl.shaderSource(h, s); gl.compileShader(h); if (!gl.getShaderParameter(h, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(h)); gl.attachShader(p, h); }); gl.linkProgram(p);
    const u = {}; for (let i = 0; i < gl.getProgramParameter(p, gl.ACTIVE_UNIFORMS); i++) { const n = gl.getActiveUniform(p, i).name; u[n] = gl.getUniformLocation(p, n); } return { p, u }; }
  const main = program(VS, FS), water = program(WVS, WFS), none = gl.createVertexArray();

  const t0 = performance.now(), mesh = {}, tex = {};
  L.names.forEach((n) => { mesh[n] = L.mesh(n); });
  const decode = performance.now() - t0;
  L.names.forEach((n) => {
    const m = mesh[n]; m.vao = gl.createVertexArray(); gl.bindVertexArray(m.vao);
    const add = (i, a, k, type, norm) => { gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer()); gl.bufferData(gl.ARRAY_BUFFER, a, gl.STATIC_DRAW); gl.enableVertexAttribArray(i); gl.vertexAttribPointer(i, k, type, norm, 0, 0); };
    add(0, m.position, 3, gl.FLOAT, false); add(1, m.normal, 3, gl.FLOAT, false); add(2, m.uv, 2, gl.FLOAT, false); add(3, m.color, 4, gl.UNSIGNED_BYTE, true);
    gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, gl.createBuffer()); gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, m.index, gl.STATIC_DRAW); gl.bindVertexArray(null);
    m.type = m.index instanceof Uint32Array ? gl.UNSIGNED_INT : gl.UNSIGNED_SHORT;
  });
  const aniso = gl.getExtension("EXT_texture_filter_anisotropic");
  const loaded = Promise.all(Object.keys(L.textures).map((k) => new Promise((ok) => { const im = new Image(); im.onload = () => {
    const t = tex[k] = gl.createTexture(); gl.bindTexture(gl.TEXTURE_2D, t); gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, im); gl.generateMipmap(gl.TEXTURE_2D);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR); if (aniso) gl.texParameterf(gl.TEXTURE_2D, aniso.TEXTURE_MAX_ANISOTROPY_EXT, 8); ok(); }; im.src = L.textures[k]; })));

  // ---------------------------------------------------------------- views
  const VIEWS = { together: "All together, from the page's camera", flowers: "Flowers side by side", pads: "Pads side by side" };
  Object.entries(VIEWS).forEach(([k, v]) => $("model").add(new Option(v, k))); L.names.forEach((n) => $("model").add(new Option(n, n)));
  $("model").value = Q.m || "together"; $("tint").value = Q.tint || "pink"; $("sun").value = Q.sun || (Q.m && Q.m !== "together" ? "front" : "back");
  const cam = { yaw: 0, pitch: 0, dist: 1, at: [0, 0, 0] };
  const START = { flowers: [0, 12, 10, [0, 0.25, 0]], pads: [0, 24, 9, [0, 0, 0]], bed: [0, 22, 14, [0, -0.6, -1]], stones: [0, 16, 9, [0, -0.3, 1.5]], weeds: [0, 14, 9, [0, -0.4, 1]] };
  function reset() {
    const m = $("model").value, b = mesh[m] && mesh[m].bounds, s = START[m] || (b ? [25, m.startsWith("pad") ? 32 : 12, 3.6, [(b[0][0] + b[1][0]) / 2, Math.max(0.05, b[1][1] * 0.45), 0]] : [0, 0, 1, [0, 0, 0]]);
    cam.yaw = s[0]; cam.pitch = s[1]; cam.dist = s[2]; cam.at = s[3];
  }
  reset(); ["yaw", "pitch", "dist"].forEach((k) => { if (Q[k]) cam[k] = +Q[k]; }); if (Q.at) cam.at = Q.at.split(",").map(Number);

  const norm = (a) => { const l = Math.hypot(...a) || 1; return a.map((x) => x / l); }, sub = (a, b) => a.map((x, i) => x - b[i]), dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
  const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
  function matrix(eye, at, fov) {
    const f = norm(sub(at, eye)), r = norm(cross(f, [0, 1, 0])), u = cross(r, f), asp = canvas.width / canvas.height, sy = 1 / Math.tan(fov * Math.PI / 360), sx = sy / asp, n = 0.05, F = 90, A = (F + n) / (n - F), B = 2 * F * n / (n - F);
    return [r[0] * sx, u[0] * sy, -f[0] * A, f[0], r[1] * sx, u[1] * sy, -f[1] * A, f[1], r[2] * sx, u[2] * sy, -f[2] * A, f[2], -dot(r, eye) * sx, -dot(u, eye) * sy, dot(f, eye) * A + B, -dot(f, eye)];
  }
  const KIND = { petal: 1, pad: 2, bed: 3 };
  function draw(name, place, scale, tint) {
    const m = mesh[name], u = main.u; gl.uniform4fv(u.uPlace, place); gl.uniform3fv(u.uScale, scale || [1, 1, 1]); gl.uniform3fv(u.uTint, tint || [1, 1, 1]); gl.uniform1i(u.uKind, KIND[m.texture] || 0);
    if (m.texture) { gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D, tex[m.texture]); gl.activeTexture(gl.TEXTURE1); gl.bindTexture(gl.TEXTURE_2D, tex[m.texture + "Normal"] || null); }
    gl.bindVertexArray(m.vao); gl.drawElements(gl.TRIANGLES, m.index.length, m.type, 0);
  }
  // x, z, scale, turn, model[, tint]
  const SCENE = [
    [-2.35, 1.7, 0.62, 0.4, "padA"], [-1.75, 0.5, 0.50, 2.6, "padC"], [-3.3, 0.2, 0.55, 4.0, "padB"], [-2.45, -1.5, 0.60, 5.2, "padA"], [-1.5, -2.8, 0.52, 1.0, "padB"], [-3.9, -4.2, 0.66, 3.0, "padC"],
    [2.75, 1.0, 0.56, 1.8, "padB"], [2.35, -0.6, 0.62, 3.6, "padA"], [3.75, -2.4, 0.60, 0.2, "padC"], [2.3, -4.0, 0.58, 5.0, "padA"], [4.2, -6.2, 0.70, 2.0, "padB"], [-3.3, -7.8, 0.75, 1.0, "padA"],
    [-2.35, 1.7, 0.42, 0.9, "lotusOpen", "pink"], [2.35, -0.6, 0.42, 2.0, "lotusOpen", "lilac"], [-2.45, -1.5, 0.38, 3.0, "lotusHalf", "cream"], [2.95, 1.55, 0.40, 0.4, "lotusBud", "pink"], [-2.95, 0.95, 0.42, 3.8, "lotusHalf", "pink"],
    [-1.35, 0.05, 0.36, 2.2, "lotusBud", "lilac"], [3.05, -1.7, 0.40, 5.0, "lotusHalf", "pink"], [4.2, -6.2, 0.46, 1.0, "lotusOpenLow", "cream"], [-3.3, -7.8, 0.48, 2.0, "lotusOpenLow", "lilac"], [1.85, -1.4, 0.42, 2.9, "seedPod", "none"]];
  function frame() {
    const k = Math.min(devicePixelRatio || 1, 2); canvas.width = canvas.clientWidth * k; canvas.height = canvas.clientHeight * k;
    const m = $("model").value, lake = m === "together", tint = TINT[$("tint").value], T = Math.PI / 180;
    let eye, at, fov = 26;
    if (lake) { eye = [cam.yaw * -0.06, 1.55 + cam.pitch * 0.03, 11]; at = [0, Q.low ? 0.6 : 1.9, -2]; }
    else { const cp = Math.cos(cam.pitch * T); at = cam.at; eye = [at[0] + Math.sin(cam.yaw * T) * cp * cam.dist, at[1] + Math.sin(cam.pitch * T) * cam.dist, at[2] + Math.cos(cam.yaw * T) * cp * cam.dist]; }
    const VP = matrix(eye, at, fov), sun = norm($("sun").value === "back" ? [-0.42, 0.55, -0.8] : [0.45, 0.80, 0.55]);
    gl.viewport(0, 0, canvas.width, canvas.height); gl.clearColor(0, 0, 0, 0); gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT); gl.enable(gl.DEPTH_TEST); gl.disable(gl.BLEND);
    gl.useProgram(main.p); const u = main.u; gl.uniformMatrix4fv(u.uVP, false, VP); gl.uniform3fv(u.uEye, eye); gl.uniform3fv(u.uSun, sun); gl.uniform1i(u.uTex, 0); gl.uniform1i(u.uNrm, 1); gl.uniform1f(u.uWater, lake ? 1 : 0);
    let tris = 0;
    if (lake) {
      gl.useProgram(water.p); gl.uniformMatrix4fv(water.u.uVP, false, VP); gl.uniform3fv(water.u.uEye, eye); gl.uniform1f(water.u.uBody, 1); gl.disable(gl.DEPTH_TEST); gl.bindVertexArray(none); gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4); gl.enable(gl.DEPTH_TEST); gl.useProgram(main.p);
      ["bed", "stones", "weeds"].forEach((n) => { draw(n, [0, 0, 0, 0]); tris += mesh[n].triangles; });
      SCENE.forEach((q) => { draw(q[4], [q[0], 0, q[1], q[3]], [q[2], q[2], q[2]], TINT[q[5] || "none"]); tris += mesh[q[4]].triangles; });
      gl.useProgram(water.p); gl.uniform1f(water.u.uBody, 0); gl.uniformMatrix4fv(water.u.uVP, false, VP); gl.uniform3fv(water.u.uEye, eye); gl.enable(gl.BLEND); gl.blendFuncSeparate(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA, gl.ONE, gl.ONE_MINUS_SRC_ALPHA); gl.bindVertexArray(none); gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
    } else {
      const list = m === "flowers" ? ["lotusOpen", "lotusHalf", "lotusBud", "seedPod"] : m === "pads" ? ["padA", "padB", "padC"] : [m];
      list.forEach((n, i) => { draw(n, [list.length > 1 ? (i - (list.length - 1) / 2) * (m === "pads" ? 2.2 : 1.85) : 0, 0, 0, 0], [1, 1, 1], tint); tris += mesh[n].triangles; });
    }
    gl.bindVertexArray(null);
    info.textContent = tris.toLocaleString() + " triangles. All models decoded in " + decode.toFixed(0) + " ms.";
    return decode;
  }
  window.viewer = { cam, frame, loaded, decode, set(o) { ["m", "tint", "sun"].forEach((k) => { if (o[k]) { $({ m: "model" }[k] || k).value = o[k]; if (k === "m") reset(); } }); Object.keys(cam).forEach((k) => { if (k in o) cam[k] = o[k]; }); frame(); } };
  loaded.then(frame); addEventListener("resize", frame);
  $("model").onchange = () => { reset(); frame(); }; $("tint").onchange = $("sun").onchange = frame;
  const P = new Map(); let gap = 0;
  canvas.onpointerdown = (e) => { canvas.setPointerCapture(e.pointerId); P.set(e.pointerId, e); };
  canvas.onpointerup = canvas.onpointercancel = (e) => { P.delete(e.pointerId); gap = 0; };
  canvas.onpointermove = (e) => { const o = P.get(e.pointerId); if (!o) return; P.set(e.pointerId, e);
    if (P.size > 1) { const [a, b] = [...P.values()], d = Math.hypot(a.clientX - b.clientX, a.clientY - b.clientY); if (gap) cam.dist *= gap / d; gap = d; }
    else { cam.yaw -= (e.clientX - o.clientX) * 0.4; cam.pitch = Math.max(-60, Math.min(89, cam.pitch + (e.clientY - o.clientY) * 0.3)); } frame(); };
  canvas.addEventListener("wheel", (e) => { e.preventDefault(); cam.dist = Math.max(0.6, Math.min(40, cam.dist * Math.exp(e.deltaY * 0.001))); frame(); }, { passive: false });
})();
