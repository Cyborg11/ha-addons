"use strict";
// Draws the room of the dashboard with plain WebGL 2: the PC, its monitor and the desk from room-mesh.js, lit by the baked light of
// room-*.bin, the daylight of light.js and the live values of the PC. No library, one draw call for everything solid.
// The camera looks through the page like through a window: the front edge of the desk lies exactly on the lower edge of the canvas and
// does not move when the eye does. That is why the page content below can be the rest of the desk.
(function () {
  const HERE = document.currentScript.src.replace(/[^/]*$/, "");            // the light files lie next to this script
  const M = window.PccRoomMesh, Lt = window.PccLight, K = M.KIND;
  const MAX_CORES = 64, FANS = 6;

  /* ---------------- Shaders ---------------- */
  const VS = `#version 300 es
precision highp float; precision highp int;
layout(location=0) in vec3 a_pos; layout(location=1) in vec4 a_nrm; layout(location=2) in vec4 a_col; layout(location=3) in uvec2 a_kind; layout(location=4) in vec2 a_uv; layout(location=5) in vec4 a_light;
uniform mat4 u_vp; uniform vec4 u_scale; uniform vec4 u_fans[${FANS}]; uniform float u_fanAxis[${FANS}]; uniform vec4 u_core[${MAX_CORES / 4}]; uniform vec4 u_clock; uniform float u_coreZ; uniform float u_hot;
out float v_hot; out vec3 v_p; out vec3 v_n; out vec4 v_c; out vec2 v_uv; out vec4 v_l; flat out int v_kind; flat out int v_i; out float v_t;
vec3 spin(vec3 p, float ax, float a) { float c = cos(a), s = sin(a); return ax < 0.5 ? vec3(p.x, c * p.y - s * p.z, s * p.y + c * p.z) : ax < 1.5 ? vec3(c * p.x + s * p.z, p.y, -s * p.x + c * p.z) : vec3(c * p.x - s * p.y, s * p.x + c * p.y, p.z); }
void main() {
  int kind = int(a_kind.x), i = int(a_kind.y); vec3 p = a_pos, n = a_nrm.xyz; v_t = 0.; v_hot = u_hot > 0.5 && abs(a_nrm.w * 127. - u_hot) < 0.5 ? 1. : 0.;
  if (kind == ${K.FAN}) { vec4 f = u_fans[i]; p = f.xyz + spin(p - f.xyz, u_fanAxis[i], f.w); n = spin(n, u_fanAxis[i], f.w); }
  if (kind == ${K.CLOCK}) { float a = i == 0 ? u_clock.z : u_clock.w; vec3 c = vec3(u_clock.xy, 0.); p = c + spin(p - c, 2., -a); }
  if (kind == ${K.CORE}) { float load = u_core[i / 4][i % 4]; if (a_pos.z > u_coreZ) { p.z += 0.2 + load * 5.2; v_t = 1.; } }
  v_p = p; v_n = n; v_c = a_col; v_uv = a_uv; v_l = a_light * a_light * u_scale; v_kind = kind; v_i = i;
  gl_Position = u_vp * vec4(p, 1.);
}`;

  const COMMON = `#version 300 es
precision highp float; precision highp int; precision highp sampler2DShadow;
vec3 toLin(vec3 c) { return mix(c / 12.92, pow((c + 0.055) / 1.055, vec3(2.4)), step(0.04045, c)); }
vec3 toSrgb(vec3 c) { c = clamp(c, 0., 1.); return mix(c * 12.92, 1.055 * pow(c, vec3(1. / 2.4)) - 0.055, step(0.0031308, c)); }
vec3 tone(vec3 c) { float S = 0.76, d = 1. - S, pk = max(c.r, max(c.g, c.b)); if (pk < S) return c; float np = 1. - d * d / (pk + d - S), g = 1. - 1. / (0.15 * (pk - np) + 1.); return mix(c * np / pk, vec3(np), g); }
float hash(vec2 p) { vec3 q = fract(vec3(p.xyx) * .1031); q += dot(q, q.yzx + 33.33); return fract((q.x + q.y) * q.z); }
float noise(vec2 p) { vec2 i = floor(p), f = fract(p); f = f * f * (3. - 2. * f); return mix(mix(hash(i), hash(i + vec2(1, 0)), f.x), mix(hash(i + vec2(0, 1)), hash(i + vec2(1, 1)), f.x), f.y); }
`;

  const FS = COMMON + `
in vec3 v_p; in vec3 v_n; in vec4 v_c; in vec2 v_uv; in vec4 v_l; in float v_hot; uniform float u_hotOn; flat in int v_kind; flat in int v_i; in float v_t;
uniform vec3 u_eye, u_a, u_f, u_sun, u_sunDir, u_scr, u_led, u_glow, u_wall; uniform vec4 u_win; uniform vec2 u_winHalf; uniform mat4 u_sm; uniform sampler2DShadow u_shadow;
uniform sampler2D u_lmWall, u_lmDesk, u_tex, u_label, u_pic; uniform vec4 u_lm; uniform vec4 u_scale; uniform vec4 u_screen; uniform float u_screenZ, u_texOn, u_time, u_ram, u_vram, u_power, u_button; uniform vec4 u_disk; uniform vec2 u_net; uniform vec4 u_glass; uniform float u_glassZ;
uniform vec4 u_crop; uniform float u_lamp; uniform vec4 u_coreF[${MAX_CORES / 4}];
out vec4 o;
float u_load(int i) { return u_coreF[i / 4][i % 4]; }
const vec2 P[12] = vec2[](vec2(-.326,-.406),vec2(-.840,-.074),vec2(-.696,.457),vec2(-.203,.621),vec2(.962,-.195),vec2(.473,-.480),vec2(.519,.767),vec2(.185,-.893),vec2(.507,.064),vec2(.896,.412),vec2(-.322,-.933),vec2(-.792,-.598));
float shade(vec3 p, vec3 n) {
  vec4 q = u_sm * vec4(p + n * 0.22, 1.); vec3 s = q.xyz * .5 + .5; float a = 0.;
  if (s.x < 0. || s.x > 1. || s.y < 0. || s.y > 1.) return 1.;
  float r = 0.0021 + 0.0016 * clamp((60. - p.z) / 90., 0., 1.);
  for (int i = 0; i < 12; i++) a += texture(u_shadow, vec3(s.xy + P[i] * r, s.z - 0.0012));
  return a / 12.;
}
float window_(vec3 p) {
  float t = (u_win.z - p.z) / u_sunDir.z; vec2 q = (p.xy + u_sunDir.xy * t - u_win.xy) / u_winHalf; float w = 0.035; vec2 a = abs(q), e = smoothstep(1. + w, 1. - w, a);
  float m = e.x * e.y * smoothstep(0.045 - w, 0.045 + w, a.x); float y = abs(a.y - 0.36); return m * smoothstep(0.03 - w * .8, 0.03 + w * .8, y);
}
vec3 env(vec3 r) { float w = smoothstep(0.35, 0.85, dot(r, vec3(-0.62, 0.42, 0.66))); return u_a * w * 1.25 + u_f * (0.35 + 0.4 * max(r.y, 0.)); }
void main() {
  vec3 alb = toLin(v_c.rgb), n = normalize(v_n), v = normalize(u_eye - v_p), em = vec3(0.); float rough = v_c.a, gloss = 1. - rough;
  if (dot(n, v) < 0.) n = -n;
  vec4 L = v_l; float spec = 1.;
  if (v_kind == ${K.WALL}) { L = texture(u_lmWall, vec2((v_p.x - u_lm.x) / u_lm.y, v_p.y / u_lm.z)); L = L * L * u_scale; float g = noise(v_p.xy * 1.7) * .5 + noise(v_p.xy * 5.1) * .5; alb *= 0.97 + 0.05 * g; spec = 0.; }
  if (v_kind == ${K.DESK}) { L = texture(u_lmDesk, vec2((v_p.x - u_lm.x) / u_lm.y, (v_p.z - ${M.WALL_Z}.) / ${M.FRONT_Z - M.WALL_Z}.)); L = L * L * u_scale; vec2 q = v_p.xz; float g = noise(q * vec2(.22, .9)) * .5 + noise(q * vec2(.9, 3.1)) * .3 + noise(q * vec2(4., 11.)) * .2; alb *= 0.86 + 0.28 * g; }
  if (v_kind == ${K.BIRCH}) { float g = noise(vec2(v_p.x * .35, v_p.y * 7.)); alb *= 0.86 + 0.2 * g; }
  if (v_kind == ${K.FELT}) { alb *= 0.8 + 0.4 * hash(floor(v_p.xz * 6.)); spec = 0.; }
  if (v_kind == ${K.PCB}) { vec2 q = v_p.xy; float a = abs(fract(q.x * .9 + floor(q.y * .4) * .3) - .5), b = abs(fract(q.y * .9 + floor(q.x * .3) * .4) - .5); float g = noise(q * .8); float line = max(smoothstep(.06, .02, a) * step(.5, g), smoothstep(.06, .02, b) * step(g, .42)); alb += line * vec3(.012, .02, .018); }
  if (v_kind == ${K.LABEL}) { float y = 1. - v_uv.y; vec2 q = v_i == 0 ? vec2(v_uv.x, y * .3) : vec2((float(v_i - 1) + v_uv.x) * .25, .4 + y * .3); float a = texture(u_label, vec2(q.x, q.y)).r; if (a < .04) discard; vec3 ink = v_i == 0 ? toLin(vec3(.16, .19, .19)) : vec3(.72); alb = ink; if (v_i > 0) em += ink * u_power * .16; o.a = 1.; if (a < .5 && v_i == 0) discard; }
  if (v_kind == ${K.PICTURE}) { vec2 q = v_uv * u_crop.xy + u_crop.zw; alb = toLin(texture(u_pic, vec2(q.x, 1. - q.y)).rgb) * .92; spec = .3; em = alb * u_lamp; }      // a little lamp at night, or nobody sees it
  float nl = max(dot(n, u_sunDir), 0.), sun = 0.;
  if (nl > 0. && u_sun.r + u_sun.b > 0.001) { float w = window_(v_p); if (w > 0.) sun = w * shade(v_p, n) * nl; }
  vec3 E = u_a * L.x + u_f * L.y + u_scr * L.z + u_led * L.w + u_sun * sun;
  vec3 c = alb * E, r = reflect(-v, n); float nv = max(dot(n, v), 0.), f0 = 0.045, fr = f0 + (1. - f0) * pow(1. - nv, 5.); float occ = clamp(L.y * 1.25, 0., 1.);
  if (spec > 0.) c += env(r) * fr * gloss * spec * occ * 1.1 + u_sun * sun * pow(max(dot(normalize(u_sunDir + v), n), 0.), mix(8., 90., gloss)) * gloss * .5;

  if (v_kind == ${K.DESK}) {                                       // satin linoleum: mirrors monitor, case and wall, blurred with the distance
    vec3 mirror = u_wall; float m = 0.;
    float t = (u_screenZ - v_p.z) / r.z;
    if (r.z < -0.001 && t > 0.) { vec3 h = v_p + r * t; vec2 q = (h.xy - u_screen.xy) / (u_screen.zw - u_screen.xy); float w = .03 + t * .0011; vec2 e = smoothstep(-w, w, q) * smoothstep(1. + w, 1. - w, q); vec3 px = toLin(textureLod(u_tex, vec2(q.x, 1. - q.y), clamp(2.2 + t * .03, 0., 6.)).rgb) * u_texOn; mirror = mix(mirror, px, e.x * e.y); m = e.x * e.y; }
    t = (u_glassZ - v_p.z) / r.z;
    if (r.z < -0.001 && t > 0.) { vec3 h = v_p + r * t; vec2 q = (h.xy - u_glass.xy) / (u_glass.zw - u_glass.xy); float w = .035 + t * .0016; vec2 e = smoothstep(-w, w, q) * smoothstep(1. + w, 1. - w, q); vec3 px = u_led * .42 * (.55 + .6 * q.y) + u_f * .30 + u_a * .10; mirror = mix(mirror, px, e.x * e.y); }
    float k = (0.03 + 0.97 * pow(1. - nv, 4.2)) * .62; c = mix(c, mirror, k) ;
  }
  if (v_kind == ${K.SCREEN}) { vec3 px = toLin(texture(u_tex, vec2(v_uv.x, 1. - v_uv.y)).rgb); em = px * u_texOn; c = c * .16 + env(r) * .03; }
  if (v_kind == ${K.STRIP}) { em = u_glow * 1.15 + u_power * .05; c *= .15; }
  if (v_kind == ${K.RAM}) { float on = smoothstep(u_ram + .012, u_ram - .012, v_uv.y); em = mix(vec3(.015), vec3(1., .91, .73) * (.50 + .20 * v_uv.y), on) * u_power; c *= mix(1., .22, u_power); }
  if (v_kind == ${K.VRAM}) { float on = smoothstep(u_vram + .006, u_vram - .006, v_uv.x); em = mix(vec3(.015), vec3(1., .92, .76) * .82, on) * u_power; c *= mix(1., .22, u_power); }
  if (v_kind == ${K.DISK}) { float d = u_disk[v_i]; float on = d < 0. ? 0. : smoothstep(d + .015, d - .015, v_uv.x); vec3 k = d > .92 ? vec3(1.05, .28, .09) : vec3(1., .92, .76); em = mix(vec3(.012), k * .78, on) * u_power; }
  if (v_kind == ${K.CORE}) { float h = clamp(v_l.x > 0. ? v_t * u_load(v_i) : 0., 0., 1.); em = mix(vec3(.035, .036, .034), vec3(1., .90, .70) * .92, h * h * (3. - 2. * h)) * u_power; c *= mix(.9, .20, u_power); }
  if (v_kind == ${K.POWER}) { em = mix(vec3(1.2, .62, .20), vec3(.80, .95, .88), u_power) * u_button; }
  if (v_kind == ${K.METER}) { em = toLin(texture(u_label, vec2(v_uv.x * .5, 1. - v_uv.y * .25)).rgb) * u_power * vec3(.95, .98, .92); }
  if (v_kind == ${K.NET}) { float s = v_uv.x * u_glass.z * 1.1; float a = pow(max(0., sin(s + u_time * (1.5 + 5. * u_net.x))), 30.) * u_net.x, b = pow(max(0., sin(s - u_time * (1.5 + 5. * u_net.y) + 2.)), 30.) * u_net.y; em = (vec3(.95, .98, 1.) * a * .95 + vec3(1., .72, .42) * b * .8) * u_power; }

  c += v_hot * u_hotOn * (c * .55 + alb * .06 + .012);                 // the part under the pointer
  c = tone(c + em); c = toSrgb(c); c += (hash(gl_FragCoord.xy + fract(u_time) * 61.) - .5) / 255. * 1.6;
  o = vec4(c, 1.);
}`;

  const SHADOW_VS = `#version 300 es
layout(location=0) in vec3 a_pos; layout(location=3) in uvec2 a_kind; uniform mat4 u_vp;
void main() { gl_Position = (a_kind.x == ${K.WALL}u || a_kind.x == ${K.FAN}u) ? vec4(2., 2., 2., 1.) : u_vp * vec4(a_pos, 1.); }`;
  const SHADOW_FS = `#version 300 es
precision mediump float; void main() {}`;

  // Soft glows, blur discs of the fans and the glass: camera independent quads, one after the other
  const FX_VS = `#version 300 es
layout(location=0) in vec2 a_q; uniform mat4 u_vp; uniform vec3 u_c, u_x, u_y; out vec2 v_q; out vec3 v_p;
void main() { v_q = a_q; v_p = u_c + u_x * a_q.x + u_y * a_q.y; gl_Position = u_vp * vec4(v_p, 1.); }`;
  const FX_FS = COMMON + `
in vec2 v_q; in vec3 v_p; uniform int u_type; uniform vec4 u_col; uniform vec3 u_eye, u_a, u_f; uniform float u_time; out vec4 o;
void main() {
  if (u_type == 0) { float d = length(v_q); float a = exp(-d * d * 4.2) * smoothstep(1., .55, d); if (a <= .002) discard; o = vec4(toSrgb(tone(u_col.rgb * a)) * u_col.a, 0.); return; }
  if (u_type == 1) { vec2 q = v_q; q.x = max(abs(q.x) - .6, 0.) / .4; float d = length(q); float a = exp(-d * d * 3.6) * smoothstep(1., .15, d); if (a <= .002) discard; o = vec4(toSrgb(tone(u_col.rgb * a)) * u_col.a, 0.); return; }
  if (u_type == 2) { float d = length(v_q); if (d > 1. || d < .35) discard; float a = atan(v_q.y, v_q.x); float s = .5 + .5 * sin(a * 11. - u_time * 2.2 + d * 3.); float k = u_col.a * smoothstep(1., .94, d) * smoothstep(.35, .40, d); vec3 c = u_col.rgb * (.70 + .22 * s + .25 * smoothstep(.55, 1., d)); o = vec4(toSrgb(tone(c)) * k, k); return; }
  vec3 v = normalize(u_eye - v_p); vec3 r = reflect(-v, vec3(0., 0., 1.)); float w = smoothstep(.62, .80, dot(r, normalize(vec3(-.52, .16, .84)))) ;
  float edge = max(smoothstep(.985, 1., abs(v_q.x)), smoothstep(.985, 1., abs(v_q.y))); float band = smoothstep(.0, .04, v_q.x + v_q.y * .35 + .62) * smoothstep(.36, .32, v_q.x + v_q.y * .35 + .62) + .55 * smoothstep(.40, .43, v_q.x + v_q.y * .35 + .62) * smoothstep(.56, .53, v_q.x + v_q.y * .35 + .62);
  vec3 c = toSrgb(tone(u_a * 1.15 + u_f * .4)); float k = .025 + .055 * band + .11 * w + .16 * edge; o = vec4(c * k, k);
}`;

  /* ---------------- Small matrix helpers (column major) ---------------- */
  const mul = (a, b) => { const o = new Float32Array(16); for (let c = 0; c < 4; c++) for (let r = 0; r < 4; r++) { let s = 0; for (let k = 0; k < 4; k++) s += a[k * 4 + r] * b[c * 4 + k]; o[c * 4 + r] = s; } return o; };
  const norm3 = v => { const l = Math.hypot(...v) || 1; return v.map(x => x / l); };
  const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
  const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
  const viewMat = (e, x, y, z) => new Float32Array([x[0], y[0], z[0], 0, x[1], y[1], z[1], 0, x[2], y[2], z[2], 0, -dot(x, e), -dot(y, e), -dot(z, e), 1]);

  /* ---------------- Camera ---------------- */
  // c = middle of the window plane, w/h = size of the window there, d = distance of the eye, tilt = looking down (radians),
  // sx/sy = how far the eye sits off the middle. Points in the window plane do not move when sx/sy change.
  function camera(cam) {
    const s = Math.sin(cam.tilt), k = Math.cos(cam.tilt), X = [1, 0, 0], Y = [0, k, -s], Z = [0, s, k];
    const eye = [0, 1, 2].map(i => cam.c[i] + X[i] * cam.sx + Y[i] * cam.sy + Z[i] * cam.d);
    const n = Math.max(4, cam.d - 90), f = cam.d + 260, q = n / cam.d, l = (-cam.w / 2 - cam.sx) * q, r = (cam.w / 2 - cam.sx) * q, b = (-cam.h / 2 - cam.sy) * q, t = (cam.h / 2 - cam.sy) * q;
    const P = new Float32Array([2 * n / (r - l), 0, 0, 0, 0, 2 * n / (t - b), 0, 0, (r + l) / (r - l), (t + b) / (t - b), -(f + n) / (f - n), -1, 0, 0, -2 * f * n / (f - n), 0]);
    return { eye, X, Y, Z, vp: mul(P, viewMat(eye, X, Y, Z)) };
  }

  function program(gl, vs, fs) {
    const p = gl.createProgram();
    for (const [type, src] of [[gl.VERTEX_SHADER, vs], [gl.FRAGMENT_SHADER, fs]]) {
      const s = gl.createShader(type); gl.shaderSource(s, src); gl.compileShader(s);
      if (!gl.getShaderParameter(s, gl.COMPILE_STATUS) && !gl.isContextLost()) throw new Error(gl.getShaderInfoLog(s));
      gl.attachShader(p, s);
    }
    gl.linkProgram(p);
    if (!gl.getProgramParameter(p, gl.LINK_STATUS) && !gl.isContextLost()) throw new Error(gl.getProgramInfoLog(p));
    const u = {}, n = gl.getProgramParameter(p, gl.ACTIVE_UNIFORMS);
    for (let i = 0; i < n; i++) { const a = gl.getActiveUniform(p, i), name = a.name.replace(/\[0\]$/, ""); u[name] = gl.getUniformLocation(p, a.name); }
    return { p, u };
  }

  /* ---------------- Light file ---------------- */
  async function loadLight(url) {
    const r = await fetch(url);
    if (!r.ok) throw new Error("light " + r.status);
    const buf = await new Response(r.body.pipeThrough(new DecompressionStream("gzip"))).arrayBuffer(), dv = new DataView(buf);
    if (String.fromCharCode(...new Uint8Array(buf, 0, 4)) !== "PCR2") throw new Error("light format");
    const u = i => dv.getUint32(4 + i * 4, true), nv = u(0), wall = [u(1), u(2)], desk = [u(3), u(4)], scale = [0, 1, 2, 3].map(i => dv.getFloat32(24 + i * 4, true));
    const src = new Uint8Array(buf, 48); let o = 0;
    const take = (w, h) => {                                        // four planes of differences back to RGBA
      const a = new Uint8Array(w * h * 4);
      for (let c = 0; c < 4; c++) for (let y = 0, k = c; y < h; y++) for (let x = 0, v = 0; x < w; x++, k += 4) a[k] = v = (v + src[o++]) & 255;
      return a;
    };
    return { nv, scale, vertex: take(nv, 1), wall: { size: wall, data: take(...wall) }, desk: { size: desk, data: take(...desk) } };
  }

  /* ---------------- Room ---------------- */
  class Room {
    static supported() {
      try { return !!window.WebGL2RenderingContext && typeof DecompressionStream === "function" && !!document.createElement("canvas").getContext("webgl2"); } catch (e) { return false; }
    }

    constructor(canvas) {
      this.canvas = canvas;
      this.sets = {}; this.set_ = null; this.name = "";
      this.fanAngle = new Float32Array(FANS); this.fanSpeed = new Float32Array(FANS);
      this.coreTo = new Float32Array(MAX_CORES); this.core = new Float32Array(MAX_CORES); this.nCores = 0;
      this.now = { power: 0, button: 1, screen: 0, ram: 0, vram: 0, disk: [-1, -1, -1, -1], net: [0, 0], temp: null, fan: 0, load: 0 };
      this.to = { ...this.now, disk: [-1, -1, -1, -1], net: [0, 0] };
      this.led = [0.2, 0.5, 0.5];
      this.par = [0, 0]; this.parTo = [0, 0];
      this.time = 0; this.sunKey = ""; this.hot = 0; this.hotOn = 0; this.hotTo = 0;
      this.avg = [0.05, 0.06, 0.07];                                // mean colour of the monitor picture, it lights the room
      this.init();
    }

    init() {
      const gl = this.gl = this.canvas.getContext("webgl2", { antialias: true, alpha: false, powerPreference: "low-power", preserveDrawingBuffer: false });
      if (!gl) throw new Error("no webgl2");
      this.main = program(gl, VS, FS); this.shadowProg = program(gl, SHADOW_VS, SHADOW_FS); this.fx = program(gl, FX_VS, FX_FS);
      this.quad = gl.createVertexArray(); gl.bindVertexArray(this.quad);
      gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer()); gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 1, -1, -1, 1, 1, 1]), gl.STATIC_DRAW);
      gl.enableVertexAttribArray(0); gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);
      const S = 2048;
      this.sm = { size: S, tex: gl.createTexture(), fb: gl.createFramebuffer() };
      gl.bindTexture(gl.TEXTURE_2D, this.sm.tex);
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.DEPTH_COMPONENT24, S, S, 0, gl.DEPTH_COMPONENT, gl.UNSIGNED_INT, null);
      for (const [k, v] of [[gl.TEXTURE_MIN_FILTER, gl.LINEAR], [gl.TEXTURE_MAG_FILTER, gl.LINEAR], [gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE], [gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE], [gl.TEXTURE_COMPARE_MODE, gl.COMPARE_REF_TO_TEXTURE], [gl.TEXTURE_COMPARE_FUNC, gl.LEQUAL]]) gl.texParameteri(gl.TEXTURE_2D, k, v);
      gl.bindFramebuffer(gl.FRAMEBUFFER, this.sm.fb); gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.DEPTH_ATTACHMENT, gl.TEXTURE_2D, this.sm.tex, 0);
      gl.drawBuffers([gl.NONE]); gl.readBuffer(gl.NONE); gl.bindFramebuffer(gl.FRAMEBUFFER, null);
      this.tex = { screen: this.image(null, true), label: this.image(null, false), pic: this.image(null, true) };
    }

    // texture from a canvas/bitmap; without a source a black pixel
    image(src, mips, old) {
      const gl = this.gl, t = old || gl.createTexture();
      gl.bindTexture(gl.TEXTURE_2D, t);
      gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, false); gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false);
      if (src) gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, gl.RGBA, gl.UNSIGNED_BYTE, src);
      else gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, 1, 1, 0, gl.RGBA, gl.UNSIGNED_BYTE, new Uint8Array([0, 0, 0, 255]));
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, mips ? gl.LINEAR_MIPMAP_LINEAR : gl.LINEAR);
      if (mips) gl.generateMipmap(gl.TEXTURE_2D);
      return t;
    }

    async load(name) {
      if (!this.sets[name]) this.sets[name] = (async () => {
        const light = await loadLight(HERE + "room-" + name + ".bin"), mesh = M.build(name);
        if (light.nv !== mesh.count) throw new Error("room-" + name + ".bin does not fit the mesh");
        return this.upload(mesh, light);
      })();
      const s = await this.sets[name];
      return s;
    }

    use(name) {
      return this.load(name).then(s => { this.name = name; this.set_ = s; this.sunKey = ""; if (this.nCores) this.buildCores(); return s; });
    }

    upload(mesh, light) {
      const gl = this.gl, vao = gl.createVertexArray();
      gl.bindVertexArray(vao);
      const buf = (loc, data, size, type, normed, int) => {
        gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer()); gl.bufferData(gl.ARRAY_BUFFER, data, gl.STATIC_DRAW); gl.enableVertexAttribArray(loc);
        if (int) gl.vertexAttribIPointer(loc, size, type, 0, 0); else gl.vertexAttribPointer(loc, size, type, normed, 0, 0);
      };
      buf(0, mesh.pos, 3, gl.FLOAT, false); buf(1, mesh.nrm, 4, gl.BYTE, true); buf(2, mesh.col, 4, gl.UNSIGNED_BYTE, true); buf(3, mesh.kind, 2, gl.UNSIGNED_BYTE, false, true); buf(4, mesh.uv, 2, gl.UNSIGNED_SHORT, true);
      if (light) buf(5, light.vertex, 4, gl.UNSIGNED_BYTE, true);
      gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, gl.createBuffer()); gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, mesh.idx, gl.STATIC_DRAW);
      gl.bindVertexArray(null);
      const map = m => { const t = gl.createTexture(); gl.bindTexture(gl.TEXTURE_2D, t); gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, false); gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, m.size[0], m.size[1], 0, gl.RGBA, gl.UNSIGNED_BYTE, m.data); for (const [k, v] of [[gl.TEXTURE_MIN_FILTER, gl.LINEAR], [gl.TEXTURE_MAG_FILTER, gl.LINEAR], [gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE], [gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE]]) gl.texParameteri(gl.TEXTURE_2D, k, v); return t; };
      return { mesh, vao, n: mesh.idx.length, type: mesh.idx instanceof Uint32Array ? gl.UNSIGNED_INT : gl.UNSIGNED_SHORT, light: light && { scale: light.scale, wall: map(light.wall), desk: map(light.desk) } };
    }

    buildCores() { this.coreSet = this.upload(M.cores(this.set_.mesh, this.nCores), null); this.coreFor = this.name + this.nCores; }

    /* ---- live values ---- */
    set(v) {
      for (const k of ["power", "screen", "ram", "vram", "temp", "fan", "load", "button"]) if (v[k] !== undefined) this.to[k] = v[k];
      if (v.disk) this.to.disk = [0, 1, 2, 3].map(i => (v.disk[i] === undefined ? -1 : v.disk[i]));
      if (v.net) this.to.net = v.net;
      if (v.cores) {
        const n = Math.min(MAX_CORES, v.cores.length);
        for (let i = 0; i < n; i++) this.coreTo[i] = v.cores[i];
        if (n !== this.nCores) { this.nCores = n; if (this.set_ && n) this.buildCores(); }
      }
    }
    snap() { Object.assign(this.now, { ...this.to, disk: this.to.disk.slice(), net: this.to.net.slice() }); this.core.set(this.coreTo); this.led = Lt.heat(this.to.temp); }
    setLight(light) { this.light = light; }
    setScreen(src, avg) { this.tex.screen = this.image(src, true, this.tex.screen); if (avg) this.avg = avg; }
    setLabels(src) { this.tex.label = this.image(src, false, this.tex.label); }
    setPicture(src, aspect) { this.tex.pic = this.image(src, true, this.tex.pic); this.picAspect = aspect || 1; }

    // light up a part ("gpu", "screen" …) or nothing
    highlight(id) { const h = (id && M.HOT[id]) || 0; this.hotTo = h ? 1 : 0; if (h) { if (h !== this.hot) this.hotOn = 0; this.hot = h; } }

    /* ---- where the camera stands ---- */
    size(w, h, dpr) {
      const W = Math.max(2, Math.round(w * dpr)), H = Math.max(2, Math.round(h * dpr));
      if (this.canvas.width !== W || this.canvas.height !== H) { this.canvas.width = W; this.canvas.height = H; }
      this.aspect = w / h; this.css = [w, h];
    }

    overview() {
      const L = this.set_.mesh.layout, a = this.aspect, w = Math.max(L.view.w, L.view.h * a), h = w / a;
      return { c: [L.view.x, h / 2, M.FRONT_Z], w, h, d: L.eye[2] * Math.max(1, Math.min(1.35, w / L.view.w)), tilt: 0, sx: L.eye[0] - L.view.x, sy: L.eye[1] - h / 2 };
    }

    // Camera for one part. area = visible piece of the canvas [x0, y0, x1, y1] (0..1, y down) the part has to fill
    closeup(part, area) {
      const m = this.set_.mesh, t = m.tower, P = m.parts, a = this.aspect;
      const box = n => { const b = P[n]; return { x: (b.min[0] + b.max[0]) / 2, y: (b.min[1] + b.max[1]) / 2, z: b.max[2], w: b.max[0] - b.min[0], h: b.max[1] - b.min[1] }; };
      const V = {
        gpu: () => ({ ...box("gpu"), k: 1.16, tilt: 0.30, d: 88, yaw: 0 }), cpu: () => ({ ...box("cpu"), k: 1.75, tilt: -0.10, d: 70, px: -15 }), ram: () => ({ ...box("ram"), k: 1.75, tilt: 0.16, d: 74, px: 9 }),
        disk: () => ({ ...box("disks"), k: 1.32, tilt: 0.24, d: 84 }), net: () => ({ x: t.x - 1, y: 13, z: t.z + 8, w: 38, h: 26, k: 1.05, tilt: 0.2, d: 110, px: -14 }),
        energy: () => ({ ...box("meter"), k: 1.9, tilt: 0.2, d: 74 }), health: () => ({ x: t.x + t.w / 2, y: t.h / 2 + 1, z: t.z + t.d, w: t.w, h: t.h, k: 1.14, tilt: 0.06, d: 150 }),
        power: () => ({ ...box("button"), w: 20, h: 14, k: 1.1, tilt: 0.52, d: 84 }), screen: () => ({ ...box("screen"), k: 1.07, tilt: 0, d: 170 }),
        input: () => ({ ...box("keys"), h: 20, y: 0, z: (P.keys.min[2] + P.keys.max[2]) / 2, k: 1.12, tilt: 0.82, d: 110 }), audio: () => ({ ...box("headset"), k: 1.25, tilt: 0.10, d: 120 }),
        picture: () => ({ ...box("picture"), k: 1.3, tilt: 0, d: 150 }), clock: () => ({ ...box("clock"), k: 1.6, tilt: 0, d: 150 }),
      };
      const q = (V[part] || V.health)(), [x0, y0, x1, y1] = area, aw = x1 - x0, ah = y1 - y0;
      const w = Math.max(q.w * q.k / aw, q.h * q.k * a / ah), h = w / a;
      const cx = q.x - ((x0 + x1) / 2 - 0.5) * w, off = ((y0 + y1) / 2 - 0.5) * h, s = Math.sin(q.tilt), k = Math.cos(q.tilt);
      return { c: [cx, q.y + off * k, q.z - off * s], w, h, d: q.d * Math.max(1, w / 60), tilt: q.tilt, sx: (q.px || 0) + ((x0 + x1) / 2 - 0.5) * w * 0.6, sy: 0 };
    }

    look(cam) { this.cam = cam; }
    static between(a, b, t) {
      const f = (x, y) => x + (y - x) * t, g = (x, y) => Math.exp(Math.log(x) + (Math.log(y) - Math.log(x)) * t);   // sizes on a log scale: even zoom
      return { c: a.c.map((v, i) => f(v, b.c[i])), w: g(a.w, b.w), h: g(a.h, b.h), d: g(a.d, b.d), tilt: f(a.tilt, b.tilt), sx: f(a.sx, b.sx), sy: f(a.sy, b.sy) };
    }

    view() {
      const c = this.cam, k = Math.min(1, c.w / 70);
      return camera({ ...c, sx: c.sx + this.par[0] * 15 * k, sy: c.sy + this.par[1] * 7 * k });
    }

    // point in the room -> position on the page (CSS pixels inside the canvas)
    project(p) {
      const m = (this.last || (this.last = this.view())).vp, w = m[3] * p[0] + m[7] * p[1] + m[11] * p[2] + m[15];
      return [((m[0] * p[0] + m[4] * p[1] + m[8] * p[2] + m[12]) / w * 0.5 + 0.5) * this.css[0], (0.5 - (m[1] * p[0] + m[5] * p[1] + m[9] * p[2] + m[13]) / w * 0.5) * this.css[1]];
    }
    screenRect() { const s = this.set_.mesh.screen, a = this.project([s.x0, s.y1, s.z]), b = this.project([s.x1, s.y0, s.z]); return { x: a[0], y: a[1], w: b[0] - a[0], h: b[1] - a[1] }; }

    // which part lies under a point of the canvas (CSS pixels)
    pick(x, y) {
      if (!this.set_ || !this.cam) return null;
      const v = this.last || this.view(), c = this.cam, px = this.par[0] * 0, fx = (x / this.css[0] - 0.5) * c.w + px, fy = (0.5 - y / this.css[1]) * c.h;
      const s = Math.sin(c.tilt), k = Math.cos(c.tilt), on = [c.c[0] + fx, c.c[1] + fy * k, c.c[2] - fy * s], d = norm3(on.map((q, i) => q - v.eye[i])), P = this.set_.mesh.parts;
      const hit = (b, g) => { let t0 = 0, t1 = 1e9; for (let i = 0; i < 3; i++) { const a = (b.min[i] - g - v.eye[i]) / d[i], e = (b.max[i] + g - v.eye[i]) / d[i]; t0 = Math.max(t0, Math.min(a, e)); t1 = Math.min(t1, Math.max(a, e)); } return t0 <= t1 ? t0 : -1; };
      const LIST = [["button", "power", 2.6], ["meter", "energy", 0.6], ["disks", "disk", 0.4], ["gpu", "gpu", 0.2], ["ram", "ram", 0.5], ["cpu", "cpu", 0.6], ["keys", "input", 0.6], ["mouse", "input", 1.2], ["headset", "audio", 0.6], ["cable", "net", 1.6], ["screen", "screen", 0], ["picture", "picture", 0], ["clock", "clock", 0], ["tower", "health", 0]];
      let best = null, near = 1e9;
      for (const [name, id, grow] of LIST) { if (!P[name]) continue; let t = hit(P[name], grow); if (t < 0) continue; if (name === "tower") t += 60; if (t < near) { near = t; best = id; } }
      return best;
    }

    /* ---- one step in time; returns true while something still moves ---- */
    step(dt) {
      const n = this.now, T = this.to, ease = (a, b, s) => a + (b - a) * (1 - Math.exp(-dt * s));
      this.time += dt;
      let busy = false;
      for (const [k, s] of [["power", 3.2], ["screen", 6], ["ram", 3], ["vram", 3], ["fan", 1.2], ["load", 3], ["button", 5]]) { const v = ease(n[k], T[k], s); if (Math.abs(v - T[k]) > 0.002) busy = true; n[k] = v; }
      for (let i = 0; i < 4; i++) n.disk[i] = T.disk[i] < 0 ? -1 : ease(Math.max(0, n.disk[i]), T.disk[i], 3);
      for (let i = 0; i < 2; i++) n.net[i] = ease(n.net[i], T.net[i], 2.5);
      for (let i = 0; i < this.nCores; i++) this.core[i] = ease(this.core[i], this.coreTo[i], this.coreTo[i] > this.core[i] ? 7 : 3.5);
      const led = Lt.heat(T.temp); this.led = this.led.map((v, i) => ease(v, led[i], 1.6));
      for (let i = 0; i < 2; i++) { const v = ease(this.par[i], this.parTo[i], 5); if (Math.abs(v - this.parTo[i]) > 0.001) busy = true; this.par[i] = v; }
      { const v = ease(this.hotOn, this.hotTo, 12); if (Math.abs(v - this.hotTo) > 0.01) busy = true; this.hotOn = v; }
      const want = [n.fan, n.fan * 0.97, n.fan * 1.02, 0.35 + n.load * 0.4, 0.34 + n.load * 0.4, 0.32 + n.load * 0.42];
      for (let i = 0; i < FANS; i++) { const sp = want[i] * n.power; this.fanSpeed[i] = sp; this.fanAngle[i] = (this.fanAngle[i] - dt * sp * 17) % (Math.PI * 2); }
      return busy;
    }

    sunDir() {
      const L = this.light, tall = this.name === "tall", f = L.track;
      const win = tall ? { c: [-62, 122, 118], h: [25, 36] } : { c: [-112, 118, 128], h: [44, 44] };
      const from = tall ? (L.moon ? [-30, 60] : [-44, 66]) : (L.moon ? [-60, 58] : [-104, 62]), to = tall ? (L.moon ? [26, 60] : [48, 60]) : (L.moon ? [44, 56] : [104, 56]);
      const p = [from[0] + (to[0] - from[0]) * f, from[1] + (to[1] - from[1]) * f - 9 * Math.sin(Math.PI * Math.max(0, Math.min(1, f)))];
      return { win, dir: norm3([win.c[0] - p[0], win.c[1] - p[1], win.c[2] - M.WALL_Z]) };
    }

    shadows(sun) {
      const gl = this.gl, S = this.set_, key = this.name + sun.dir.map(v => v.toFixed(3)).join();
      if (key === this.sunKey) return;
      this.sunKey = key;
      const z = sun.dir, x = norm3(cross([0, 1, 0], z)), y = cross(z, x), R = this.name === "tall" ? 62 : 118, c = this.name === "tall" ? [2, 38, -4] : [6, 34, -4], e = c.map((v, i) => v + z[i] * 200);
      const V = viewMat(e, x, y, z), hx = R, hy = this.name === "tall" ? 62 : 70, n = 60, f = 340;
      const O = new Float32Array([1 / hx, 0, 0, 0, 0, 1 / hy, 0, 0, 0, 0, -2 / (f - n), 0, 0, 0, -(f + n) / (f - n), 1]);
      this.sunVP = mul(O, V);
      gl.bindFramebuffer(gl.FRAMEBUFFER, this.sm.fb); gl.viewport(0, 0, this.sm.size, this.sm.size); gl.clear(gl.DEPTH_BUFFER_BIT);
      gl.useProgram(this.shadowProg.p); gl.uniformMatrix4fv(this.shadowProg.u.u_vp, false, this.sunVP);
      gl.enable(gl.POLYGON_OFFSET_FILL); gl.polygonOffset(1.5, 2);
      gl.bindVertexArray(S.vao); gl.drawElements(gl.TRIANGLES, S.n, S.type, 0);
      gl.disable(gl.POLYGON_OFFSET_FILL); gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    }

    draw() {
      const gl = this.gl, S = this.set_, L = this.light;
      if (!S || !L || !this.cam || gl.isContextLost()) return;
      const n = this.now, V = this.last = this.view(), sun = this.sunDir(), m = S.mesh, u = this.main.u, P = n.power;
      gl.enable(gl.DEPTH_TEST); gl.depthMask(true); gl.disable(gl.BLEND); gl.disable(gl.CULL_FACE);
      if (L.s[0] + L.s[2] > 0.001) this.shadows(sun);
      gl.viewport(0, 0, this.canvas.width, this.canvas.height); gl.clearColor(0.05, 0.045, 0.04, 1); gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
      gl.useProgram(this.main.p);
      gl.uniform1f(u.u_lamp, 0.13 * L.night);
      const night = L.night, scrGain = (3 + 7 * night) * n.screen, ledGain = P * (0.95 + 1.25 * night);
      gl.uniformMatrix4fv(u.u_vp, false, V.vp); gl.uniform3fv(u.u_eye, V.eye); gl.uniform3fv(u.u_a, L.a); gl.uniform3fv(u.u_f, L.f); gl.uniform3fv(u.u_sun, L.s); gl.uniform3fv(u.u_sunDir, sun.dir);
      gl.uniform3fv(u.u_scr, this.avg.map(v => v * scrGain)); gl.uniform3fv(u.u_led, this.led.map(v => v * ledGain)); gl.uniform3fv(u.u_glow, this.led.map(v => v * P * 1.25));
      const wall = Lt.rgbLin([150, 170, 165]).map((v, i) => v * (L.a[i] * 0.62 + L.f[i] * 0.8 + this.avg[i] * scrGain * 0.035)); gl.uniform3fv(u.u_wall, wall);
      gl.uniform4f(u.u_win, ...sun.win.c, 0); gl.uniform2f(u.u_winHalf, ...sun.win.h); if (this.sunVP) gl.uniformMatrix4fv(u.u_sm, false, this.sunVP);
      const B = M.LIGHTMAP; gl.uniform4f(u.u_lm, B.x0, B.x1 - B.x0, B.wallH, 0); gl.uniform4fv(u.u_scale, S.light.scale);
      gl.uniform4f(u.u_screen, m.screen.x0, m.screen.y0, m.screen.x1, m.screen.y1); gl.uniform1f(u.u_screenZ, m.screen.z); gl.uniform1f(u.u_texOn, n.screen * (0.92 - 0.10 * night));
      gl.uniform4f(u.u_glass, m.glass.x0, m.glass.y0, m.glass.x1, m.glass.y1); gl.uniform1f(u.u_glassZ, m.glass.z);
      gl.uniform1f(u.u_time, this.time); gl.uniform1f(u.u_ram, n.ram); gl.uniform1f(u.u_vram, n.vram); gl.uniform1f(u.u_power, P); gl.uniform1f(u.u_button, n.button); gl.uniform4fv(u.u_disk, n.disk); gl.uniform2fv(u.u_net, n.net);
      const fans = new Float32Array(FANS * 4), ax = new Float32Array(FANS);
      m.fans.forEach((f, i) => { fans.set([...f.c, this.fanAngle[i]], i * 4); ax[i] = f.axis; });
      gl.uniform4fv(u.u_fans, fans); gl.uniform1fv(u.u_fanAxis, ax); gl.uniform4fv(u.u_core, this.core); gl.uniform4fv(u.u_coreF, this.core); gl.uniform1f(u.u_coreZ, m.core.z); gl.uniform1f(u.u_hot, this.hot); gl.uniform1f(u.u_hotOn, this.hotOn);
      if (m.clock) { const d = L.date, h = d.getHours() % 12 + d.getMinutes() / 60; gl.uniform4f(u.u_clock, m.clock.x, m.clock.y, h / 12 * Math.PI * 2, (d.getMinutes() + d.getSeconds() / 60) / 60 * Math.PI * 2); }
      if (m.picture) { const pa = this.picAspect || 1, fa = (m.picture.x1 - m.picture.x0 - 5.6) / (m.picture.y1 - m.picture.y0 - 5.6), sx = pa > fa ? fa / pa : 1, sy = pa > fa ? 1 : pa / fa; gl.uniform4f(u.u_crop, sx, sy, (1 - sx) / 2, (1 - sy) / 2); }
      const bind = (i, t, loc) => { gl.activeTexture(gl.TEXTURE0 + i); gl.bindTexture(gl.TEXTURE_2D, t); gl.uniform1i(loc, i); };
      bind(0, this.sm.tex, u.u_shadow); bind(1, S.light.wall, u.u_lmWall); bind(2, S.light.desk, u.u_lmDesk); bind(3, this.tex.screen, u.u_tex); bind(4, this.tex.label, u.u_label); bind(5, this.tex.pic, u.u_pic);
      gl.bindVertexArray(S.vao); gl.drawElements(gl.TRIANGLES, S.n, S.type, 0);
      if (this.nCores) {
        if (this.coreFor !== this.name + this.nCores) this.buildCores();
        gl.bindVertexArray(this.coreSet.vao); gl.vertexAttrib4f(5, 0.55, 0.62, 0.05, 0.75); gl.drawElements(gl.TRIANGLES, this.coreSet.n, this.coreSet.type, 0);
      }
      this.effects(V, m, night);
      gl.activeTexture(gl.TEXTURE0); gl.bindVertexArray(null);
    }

    effects(V, m, night) {
      const gl = this.gl, f = this.fx.u, n = this.now, P = n.power, t = m.tower, led = this.led;
      gl.useProgram(this.fx.p); gl.uniformMatrix4fv(f.u_vp, false, V.vp); gl.uniform3fv(f.u_eye, V.eye); gl.uniform3fv(f.u_a, this.light.a); gl.uniform3fv(f.u_f, this.light.f); gl.uniform1f(f.u_time, this.time);
      gl.enable(gl.BLEND); gl.depthMask(false); gl.bindVertexArray(this.quad);
      const put = (type, c, x, y, col, a) => { gl.uniform1i(f.u_type, type); gl.uniform3fv(f.u_c, c); gl.uniform3fv(f.u_x, x); gl.uniform3fv(f.u_y, y); gl.uniform4f(f.u_col, col[0], col[1], col[2], a); gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4); };
      gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
      const lit = led.map((v, i) => v * P * 0.42 + this.light.f[i] * 0.55 + this.light.a[i] * 0.22);
      m.fans.forEach((q, i) => { const a = Math.min(0.62, Math.max(0, this.fanSpeed[i] - 0.18) * 1.1); if (a > 0.01) { const r = q.r * 1.01; put(2, [q.c[0] + (q.axis === 0 ? (i < 5 ? -0.5 : 0.5) : 0), q.c[1], q.c[2] + (q.axis === 2 ? 0.42 : 0)], q.axis === 2 ? [r, 0, 0] : [0, r, 0], q.axis === 2 ? [0, r, 0] : [0, 0, r], lit, a); } });
      gl.blendFunc(gl.ONE_MINUS_DST_COLOR, gl.ONE);                  // glows: screen, so bright spots keep their colour
      const g = 0.20 + 0.32 * night, z = t.z;
      if (P > 0.01) {
        put(1, [t.x + 20.6, t.y + t.h - 1.6, z + 18.2], [34, 0, 0], [0, 13, 0], led, P * g * .62);
        put(1, [t.x + 36.8, t.y + 24.6, z + 18.6], [0, 24, 0], [11, 0, 0], led, P * g * .62);
        const c = m.core; put(0, [(c.x0 + c.x1) / 2, (c.y0 + c.y1) / 2, c.z + 5], [11, 0, 0], [0, 10.5, 0], [1, 0.86, 0.62], P * g * (0.10 + 0.5 * n.load));
        put(1, [t.x + 27.1, t.y + 24.8 + 13.6 * n.ram / 2, z + 8.4], [0, 1 + 8 * n.ram, 0], [6, 0, 0], [1, 0.9, 0.74], P * g * 0.42);
        put(1, [t.x + 6 + 9 * n.vram, t.y + 22.9, z + 13.6], [1 + 11 * n.vram, 0, 0], [0, 2.4, 0], [1, 0.9, 0.74], P * g * 0.42);
      }
      const b = [t.x + 37.4, t.y + t.h + 0.7, z + 14]; put(0, b, [5.2, 0, 0], [0, 4.4, 0], P > 0.5 ? [0.5, 0.75, 0.62] : [1, 0.5, 0.14], n.button * (P > 0.5 ? 0.22 : 0.75) * (0.55 + 0.45 * night));
      gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);                  // glass: a little of the window it mirrors, the rest shines through
      const q = m.glass; put(3, [(q.x0 + q.x1) / 2, (q.y0 + q.y1) / 2, q.z], [(q.x1 - q.x0) / 2, 0, 0], [0, (q.y1 - q.y0) / 2, 0], [0, 0, 0], 1);
      gl.disable(gl.BLEND); gl.depthMask(true);
    }
  }

  window.PccRoom = Room;
})();
