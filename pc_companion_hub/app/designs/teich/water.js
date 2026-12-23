"use strict";
// Draws the pond with WebGL 2, without a library: gravel on the ground, koi, their shadows, a surface that really carries waves, water lily
// pads, a lotus and ice. It knows nothing about the PC: pond.js says what is where, this file only paints it.
//
// Everything is measured in CSS pixels of the window, y grows downwards. A camera (c: point of the pond, o: where it is on the screen,
// z: zoom) turns the pond into the picture. The land is not part of it, it is an ordinary element of the page (#coast) with the same outline:
// coast() exists twice, here in the shader and below in JavaScript.
//
// Order of a frame: waves (a height field in a small texture) -> shadows on the ground -> koi -> water with everything below it and the
// ice on top -> pads and lotus.
(function (root) {
  const SPINE = 14, MAX_DROPS = 12, MAX_HOLES = 4;

  // Outline of the land, in pixels around its base line. u runs along the shore.
  const coast = u => 15 * Math.sin(u * 0.0081 + 1.3) + 8 * Math.sin(u * 0.0187 + 0.4) + 3.5 * Math.sin(u * 0.043 + 2);

  const COMMON = `#version 300 es
precision highp float; precision highp sampler2D;
float h1(vec2 p){ p = fract(p * vec2(123.34, 456.21)); p += dot(p, p + 45.32); return fract(p.x * p.y); }
vec2 h2(vec2 p){ return vec2(h1(p), h1(p + 17.17)); }
float vn(vec2 p){ vec2 i = floor(p), f = fract(p); f = f * f * (3. - 2. * f); return mix(mix(h1(i), h1(i + vec2(1, 0)), f.x), mix(h1(i + vec2(0, 1)), h1(i + 1.), f.x), f.y); }
float fbm(vec2 p){ float a = .5, s = 0.; for (int i = 0; i < 4; i++) { s += a * vn(p); p = mat2(1.6, 1.2, -1.2, 1.6) * p + 7.3; a *= .5; } return s; }
float inside(vec2 v){ vec2 q = min(v, 1. - v); return clamp(min(q.x, q.y) * 40., 0., 1.); }                                      // 0 at the rim of a texture and beyond
float ss(float a, float b, float x){ float t = clamp((x - a) / (b - a), 0., 1.); return t * t * (3. - 2. * t); }           // may run backwards, smoothstep() may not
`;

  const QUAD_VS = `#version 300 es
in vec2 a; out vec2 v; void main(){ v = a * .5 + .5; gl_Position = vec4(a, 0, 1); }`;

  /* ---------- waves: r height, g speed ---------- */
  const SIM_FS = COMMON + `
in vec2 v; out vec4 o; uniform sampler2D uH; uniform vec2 uPx; uniform vec4 uDrop[${MAX_DROPS}]; uniform int uN; uniform vec2 uCells;
void main(){
  vec2 c = texture(uH, v).rg;
  float sum = texture(uH, v + vec2(uPx.x, 0)).r + texture(uH, v - vec2(uPx.x, 0)).r + texture(uH, v + vec2(0, uPx.y)).r + texture(uH, v - vec2(0, uPx.y)).r;
  c.g += (sum * .25 - c.r) * 1.25; c.g *= .986; c.r += c.g; c.r *= .998;
  vec2 g = v * uCells;
  for (int i = 0; i < uN; i++) { float d = length(g - uDrop[i].xy) / uDrop[i].z; if (d < 1.) c.r -= uDrop[i].w * (.5 + .5 * cos(d * 3.14159)); }
  o = vec4(clamp(c, -4., 4.) * mix(.86, 1., inside(v)), 0, 1);                      // the rim swallows waves instead of throwing them back
}`;

  /* ---------- the ground: pebbles, computed once, repeats without a seam ---------- */
  const FLOOR_FS = COMMON + `
in vec2 v; out vec4 o;
float ph(vec2 i, float n){ return h1(mod(i, n) + n * .37); }
float pn(vec2 p, float n){ vec2 i = floor(p), f = fract(p); f = f * f * (3. - 2. * f); return mix(mix(ph(i, n), ph(i + vec2(1, 0), n), f.x), mix(ph(i + vec2(0, 1), n), ph(i + 1., n), f.x), f.y); }
// nearest and second nearest stone; id of the nearest
vec4 stones(vec2 p, float n){
  vec2 i = floor(p), f = fract(p), id = vec2(0); float a = 9., b = 9.;
  for (int y = -1; y <= 1; y++) for (int x = -1; x <= 1; x++) {
    vec2 g = vec2(x, y), q = i + g, r = g + .5 + .78 * (vec2(ph(q, n), ph(q + 31., n)) - .5) - f;
    float w = ph(q + 77., n), an = w * 6.28; r = mat2(cos(an), sin(an), -sin(an), cos(an)) * r; r.y *= 1.15 + .5 * w;
    float d = length(r) - .12 * w; if (d < a) { b = a; a = d; id = mod(q, n); } else if (d < b) b = d;
  }
  return vec4(a, b, id);
}
vec3 tone(float k){ return k < .22 ? vec3(.40, .42, .40) : k < .42 ? vec3(.56, .55, .49) : k < .6 ? vec3(.47, .42, .34) : k < .78 ? vec3(.34, .37, .34) : k < .92 ? vec3(.66, .64, .58) : vec3(.52, .37, .29); }
// round pebbles of two sizes on fine gravel
float height(vec2 p, out vec3 col){
  vec4 g = stones(p * 52., 52.), m = stones(p * 19. + .5, 19.), l = stones(p * 8., 8.); float kG = h1(g.zw + 3.), kM = h1(m.zw + 9.), kL = h1(l.zw + 5.);
  col = tone(kG) * (.50 + .35 * h1(g.zw + 5.)); float h = .20 * ss(.0, .34, g.y - g.x);
  float d = m.x / (.40 + .16 * kM), dome = sqrt(max(0., 1. - d * d)), on = ss(1., .90, d) * step(.14, h1(m.zw + 21.)); if (on > 0.) { col = mix(col, tone(fract(kM * 7.)) * (.80 + .35 * pn(p * 70., 70.)), on); h = mix(h, .22 + .62 * dome, on); }
  d = l.x / (.34 + .16 * kL); dome = sqrt(max(0., 1. - d * d)); on = ss(1., .93, d) * step(.58, h1(l.zw + 33.)); if (on > 0.) { col = mix(col, tone(fract(kL * 5.)) * (.78 + .32 * pn(p * 44., 44.)) * (.92 + .16 * sin(pn(p * 9., 9.) * 22.)), on); h = mix(h, .45 + 1.15 * dome, on); }
  col *= .88 + .24 * pn(p * 170., 170.);
  return h;
}
void main(){
  vec3 c, t; float e = 1. / 1024., h = height(v, c), hx = height(v + vec2(e, 0), t), hy = height(v + vec2(0, e), t);
  vec3 n = normalize(vec3((h - hx) * 9., (h - hy) * 9., .34));
  float lit = .42 + .75 * max(0., dot(n, normalize(vec3(-.45, -.55, .7)))), gap = ss(.0, .30, h);
  c *= lit * mix(.42, 1., gap);
  float moss = ss(.50, .74, .6 * pn(v * 7., 7.) + .4 * pn(v * 19., 19.)); c = mix(c, vec3(.20, .27, .13) * (.6 + .7 * lit), moss * .62);
  o = vec4(c, h * .6);
}`;

  /* ---------- koi ---------- */
  // One mesh for all of them: a = (along, across), part 0 body, 1 tail, 2 and 3 front fins, 4 and 5 rear fins. The spine bends it.
  const KOI_VS = `#version 300 es
precision highp float;
in vec3 a; uniform vec2 uSp[${SPINE}]; uniform float uL, uFlap; uniform vec2 uShift, uC, uO, uView; uniform float uZ;
out vec2 v; out vec2 vSide; flat out int vPart; out float vW;
vec2 at(float t){ float x = clamp(t, 0., 1.) * float(${SPINE - 1}); int i = int(min(floor(x), float(${SPINE - 2}))); float f = x - float(i);
  vec2 p0 = uSp[max(i - 1, 0)], p1 = uSp[i], p2 = uSp[i + 1], p3 = uSp[min(i + 2, ${SPINE - 1})];
  return .5 * (2. * p1 + (p2 - p0) * f + (2. * p0 - 5. * p1 + 4. * p2 - p3) * f * f + (3. * p1 - p0 - 3. * p2 + p3) * f * f * f); }
void main(){
  int part = int(a.z + .5); float body = .80, u = a.x, s = a.y; vec2 p; vPart = part; v = a.xy;
  float t = part == 0 ? u * body : part == 1 ? body * .975 + u * (1. - body * .975) : part < 4 ? body * .27 : body * .56;
  vec2 dir = normalize(at(t + .02) - at(t - .02)), side = vec2(-dir.y, dir.x); vSide = side;
  if (part == 0) {
    float w = u < .30 ? pow(max(0., 1. - pow((.30 - u) / .30, 2.3)), .62) : 1. - .84 * smoothstep(.28, 1.03, u);
    w *= .112 * uL; p = at(t) + side * s * w; vW = w;
  } else if (part == 1) {
    float len = 1. - .40 * (1. - pow(abs(s), 1.3)) * u, w = uL * (.020 + .088 * pow(u, .85)); p = at(body * .975 + u * len * (1. - body * .975)) + side * s * w; vW = w;
  } else {
    float k = part == 2 || part == 4 ? -1. : 1., big = part < 4 ? 1. : .55, an = (part < 4 ? .95 : .62) + uFlap * (part < 4 ? .32 : .18);
    vec2 axis = dir * cos(an) + side * k * sin(an), across = vec2(-axis.y, axis.x) * k; float len = uL * .185 * big, w = uL * .088 * big * pow(sin(min(1., u * .80 + .10) * 3.14159 * .62), .8);
    p = at(t) + side * k * uL * (part < 4 ? .092 : .072) + axis * u * len * (1. - .16 * s * s) + across * s * w; vW = w; vSide = across;
  }
  p += uShift; vec2 q = ((p - uC) * uZ + uO) / uView; gl_Position = vec4(q.x * 2. - 1., 1. - q.y * 2., 0, 1);
}`;

  const KOI_FS = COMMON + `
in vec2 v; in vec2 vSide; flat in int vPart; in float vW; out vec4 o;
uniform float uSeed, uKind, uDeep, uGlow; uniform vec3 uAmb, uSun, uScatter; uniform vec2 uSunDir;
const vec3 WHITE = vec3(.96, .94, .90), RED = vec3(.90, .17, .035), INK = vec3(.045, .05, .06);
vec3 skin(float t, float s){
  vec2 q = vec2(t * 3.1, s * .62) + uSeed * 13.7; float a = fbm(q * 1.25), b = fbm(q * 2.3 + 5.), head = ss(.24, .10, t); int k = int(uKind + .5);
  if (k == 0) return mix(WHITE, RED, ss(.515, .545, a + .10 * head));                                                                             // Kohaku
  if (k == 1) { vec3 c = mix(WHITE, RED, ss(.51, .54, a + .08 * head)); return mix(c, INK, ss(.60, .625, b) * (1. - .9 * head)); }              // Sanke
  if (k == 2) { vec3 c = mix(INK, RED, ss(.50, .53, a)); return mix(c, WHITE, ss(.55, .58, b)); }                                                // Showa
  if (k == 3) { vec3 c = mix(vec3(.36, .47, .55), vec3(.60, .68, .72), ss(.3, .7, a)); return mix(mix(c, RED * 1.05, ss(.58, .80, abs(s) + .15 * (b - .5))), vec3(.80, .83, .82), head * .8); }      // Asagi
  if (k == 4) return mix(vec3(.93, .60, .13), vec3(1., .80, .36), ss(.25, .7, a));                                                               // Ogon, gold
  if (k == 5) return mix(WHITE, RED, ss(1., .90, length(vec2((t - .125) / .060, s / .62))));                                                      // Tancho
  if (k == 6) return mix(WHITE, INK, ss(.52, .545, b));                                                                                          // Shiro Utsuri
  return mix(vec3(.94, .33, .05), RED, ss(.4, .7, a));                                                                                           // Benigoi, orange
}
void main(){
  float s = v.y, t = v.x, alpha; vec3 c, n;
  float edge = 1. - abs(s), aa = max(fwidth(s), .001) * 1.25;
  if (vPart == 0) {
    c = skin(t, s); alpha = ss(0., aa, edge) * ss(0., .012, t);
    float round_ = sqrt(max(0., 1. - s * s)); n = vec3(vSide * s, round_ + .12);
    vec2 g = vec2(t * 44., asin(clamp(s, -1., 1.)) * 5.2); g.x += .5 * mod(floor(g.y), 2.); vec2 f = fract(g) - .5;                              // scales
    float body = ss(.20, .30, t) * ss(1., .9, t), fine = ss(26., 60., vW * 5.); c *= 1. - .20 * body * fine * ss(.30, .52, length(f * vec2(1., .9) + vec2(.12, 0.)));
    c *= 1. - .30 * ss(.05, .0, abs(s)) * ss(.34, .42, t) * ss(.74, .62, t);                                                                     // dorsal fin, folded
    c = mix(c, INK * .6, ss(.115, .085, length(vec2((t - .078) * 3.6, abs(s) - .74))));                                                          // eyes
    c *= 1. - .22 * ss(.006, .0, abs(t - .205 - .03 * s * s)) - .5 * ss(.022, .010, length(vec2((t - .030) * 2., abs(s) - .30)));               // gills, nostrils
    c *= .55 + .45 * round_;
  } else {
    float ray = .5 + .5 * sin(s * (vPart == 1 ? 30. : 24.) + sin(t * 5.) * .6), tip = vPart == 1 ? ss(1., .72, t) : ss(1., .80, t);
    c = mix(skin(vPart == 1 ? .97 : .26, .35), WHITE, vPart == 1 ? .35 : .62); alpha = (.48 + .26 * ray) * ss(0., aa * 1.6, edge) * tip * mix(1., .72, t); n = vec3(0, 0, 1);
  }
  n = normalize(n); vec3 L = normalize(vec3(uSunDir, 1.15)), H = normalize(L + vec3(0, 0, 1));
  float dif = max(0., dot(n, L)), sp = pow(max(0., dot(n, H)), 42.) * (vPart == 0 ? .55 : .12);
  vec3 lit = c * (uAmb * .62 + uSun * dif * .62) + uSun * sp * .5 + c * uGlow;
  lit = mix(lit, uScatter, uDeep * .72); alpha *= 1. - uDeep * .12;
  o = vec4(lit * alpha, alpha);
}`;
  const SHADE_FS = `#version 300 es
precision highp float; in vec2 v; flat in int vPart; out vec4 o; void main(){ float a = smoothstep(0., .5, 1. - abs(v.y)) * (vPart == 0 ? 1. : .45); o = vec4(a, 0, 0, a); }`;

  /* ---------- quads for pads and lotus ---------- */
  const PAD_VS = `#version 300 es
precision highp float; in vec2 a; uniform vec2 uP, uC, uO, uView; uniform float uR, uZ, uM; out vec2 v; out vec2 vWorld;
void main(){ v = a * uM; vWorld = uP + v * uR; vec2 q = ((vWorld - uC) * uZ + uO) / uView; gl_Position = vec4(q.x * 2. - 1., 1. - q.y * 2., 0, 1); }`;
  const PAD_SHADE_FS = `#version 300 es
precision highp float; in vec2 v; out vec4 o; uniform float uSoft; void main(){ float a = 1. - smoothstep(1. - uSoft, 1. + uSoft, length(v)); o = vec4(0, a, 0, a); }`;
  // Leaf of a giant water lily: a flat plate with a raised rim. The rim is a gauge (uFill, from the notch clockwise), heat turns the leaf like autumn does.
  const PAD_FS = COMMON + `
in vec2 v; in vec2 vWorld; out vec4 o;
uniform float uTurn, uSeed, uFill, uHeat, uT, uShow, uPress, uR, uPlain; uniform vec3 uAmb, uSun, uMark, uSky; uniform vec2 uSunDir; uniform sampler2D uSim; uniform vec4 uSimR;
const float TAU = 6.28318;
void main(){
  float r = length(v), an = atan(v.y, v.x) - uTurn, a = mod(an, TAU), px = fwidth(r) * 1.1;
  float R = 1. + .007 * sin(a * 3. + uSeed * 9.) + .005 * sin(a * 5. + uSeed * 4.);
  float cut = min(a, TAU - a) * r - (.012 + .060 * ss(.42, 1., r)) * ss(.36, .52, r);                                                             // notch
  float body = ss(px, -px, r - R) * mix(1., ss(-px, px, cut), ss(.34, .40, r)); if (body < .004) discard;
  vec2 e = 1.6 / uSimR.zw * 3.; vec2 suv = (vWorld - uSimR.xy) / uSimR.zw; vec2 wave = vec2(texture(uSim, suv + vec2(e.x, 0)).r - texture(uSim, suv - vec2(e.x, 0)).r, texture(uSim, suv + vec2(0, e.y)).r - texture(uSim, suv - vec2(0, e.y)).r) * inside(suv);

  float mottled = fbm(v * 3.2 + uSeed * 5.), fine = fbm(v * 11. + uSeed);
  vec3 green = mix(vec3(.070, .205, .125), vec3(.190, .350, .165), ss(.1, 1.05, r + .7 * (mottled - .5))), fall = mix(vec3(.47, .30, .08), vec3(.46, .115, .055), ss(.55, 1., uHeat));
  float turned = ss(.0, 1., uHeat * 1.55 - .55 + (r - .5) * .55 + (mottled - .5) * .9) * ss(.02, .3, uHeat); vec3 c = mix(green, fall * (.75 + .5 * mottled), turned);
  c *= .86 + .30 * fine;
  // veins: from the middle to the rim, forking once
  float n1 = 13., f1 = abs(fract(a / TAU * n1 + .5) - .5) / n1 * TAU * r, n2 = n1 * 2., f2 = abs(fract(a / TAU * n2 + .5) - .5) / n2 * TAU * r;
  float vein = ss(.017 - .009 * r, .0, f1) * ss(.03, .12, r) + ss(.011 - .005 * r, .0, f2) * ss(.52, .66, r) * .8, ring = ss(.012, .0, abs(fract(r * 6.5 + .35 * fine) - .5) / 6.5) * .22 * ss(.3, .6, r);
  c = mix(c, c * 1.55 + vec3(.030, .050, .015), min(1., vein + ring) * .50);
  vec2 dir = v / max(r, .001); vec3 N = normalize(vec3(-(vein - .2) * dir.yx * .10 + (mottled - .5) * .22 + wave * .55, 1.));

  // raised rim: a wall that leans outwards, lit from one side and shading the plate on the other
  float w = .086, in_ = r - (R - w), wall = ss(-px, px, in_), top = ss(.0, .5, in_ / w) * ss(1., .62, in_ / w), face = dot(-dir, normalize(uSunDir));
  c *= 1. - .50 * ss(.13, .0, -in_) * ss(-.9, .8, dot(dir, -normalize(uSunDir))) * (1. - wall);
  float fill = uPlain > .5 ? 0. : ss(0., .015, uFill * (TAU - .22) + .11 - a) * ss(.09, .11, a), first = ss(.0, .02, uFill);
  vec3 rim = mix(mix(vec3(.20, .33, .13), vec3(.38, .12, .10), .35 + .4 * mottled), fall, turned * .7) * (.62 + .45 * top + .38 * face * (1. - .6 * top));
  vec3 mark = uMark * (.66 + .40 * top + .20 * face) + vec3(.10, .09, .05) * pow(max(top, 0.), 6.); rim = mix(rim * .82, mark, fill * first); c = mix(c, rim, wall);
  if (wall > .01) N = normalize(vec3(-dir * mix(.9, -.7, in_ / w), 1.));

  // dew, away from the writing
  vec3 L = normalize(vec3(uSunDir, 1.2)), H = normalize(L + vec3(0, 0, 1)); float dew = 0., spark = 0.;
  for (int i = 0; i < 6; i++) { vec2 h = h2(vec2(uSeed * 7. + float(i), 3.)); float ha = h.x * TAU, hr = .68 + .14 * h.y, dr = .020 + .030 * h1(vec2(float(i), uSeed)); vec2 d = v - hr * vec2(cos(ha), sin(ha)); float q = length(d) / dr;
    if (q < 1.) { dew = ss(1., .9, q); vec2 k = d / dr; c = mix(c, c * (1.10 + .65 * dot(k, normalize(uSunDir)) * -1.) + .03, dew); spark += ss(.30, .05, length(k + normalize(uSunDir) * -.42)); } }
  float dif = max(0., dot(N, L)), sp = pow(max(0., dot(N, H)), 60.);
  vec3 lit = c * (uAmb * .60 + uSun * dif * .72) + (uSun * .10 + uSky * .05) * sp + uSun * spark * .8 + mark * fill * wall * first * .10;
  float white = max(.60, dot(uAmb * .60 + uSun * .55, vec3(.33))); lit = mix(lit, mix(rim, mark * white, .85), fill * wall * first * .88); lit *= 1. - .22 * uPress; lit = pow(lit, vec3(.94));
  o = vec4(lit, 1.) * body * uShow;
}`;
  // Lotus seen from above: rings of petals, the outer ones first. uOpen 0 bud, 1 full flower
  const LOTUS_FS = COMMON + `
in vec2 v; in vec2 vWorld; out vec4 o; uniform float uOpen, uShow, uTurn, uSick, uR; uniform vec3 uAmb, uSun; uniform vec2 uSunDir;
const float TAU = 6.28318;
void main(){
  float r = length(v), an = atan(v.y, v.x) - uTurn, px = fwidth(v.x) * 1.3; vec4 acc = vec4(0); vec2 S = normalize(uSunDir);
  for (int k = 0; k < 4; k++) {
    float fk = float(k), n = k == 0 ? 9. : k == 3 ? 6. : 8., len = mix(.42, 1. - fk * .175, uOpen) - fk * .02 * (1. - uOpen), wid = mix(.24, .27 - .030 * fk, uOpen), x0 = mix(0., .06, uOpen);
    for (int j = 0; j < 2; j++) {
      float cell = floor((an + fk * .37) / TAU * n + float(j) * .5), mid = (cell + .5 - float(j) * .5) / n * TAU - fk * .37 + .10 * (h1(vec2(cell, fk)) - .5), d = an - mid; d = mod(d + 3.14159, TAU) - 3.14159;
      vec2 p = vec2(cos(d), sin(d)) * r; float t = (p.x - x0) / (len - x0), tc = clamp(t, 0., 1.), hw = wid * pow(tc, .62) * pow(1. - tc, .74) * 2.55, q = p.y / max(hw, .0001);
      float al = t > 0. && t < 1. ? ss(px, -px, abs(p.y) - hw) : 0.; if (al <= 0.) continue;
      vec3 c = mix(vec3(1., .97, .92), vec3(.98, .47, .60), ss(.20, 1.05, t) * (1. - .13 * fk)); c = mix(c, vec3(.72, .56, .34), uSick * (.45 + .4 * t));
      c *= .97 - .07 * ss(.35, .0, abs(sin(q * 9.))) * t; vec2 out_ = vec2(cos(mid + uTurn), sin(mid + uTurn)); float cup = .5 + .5 * dot(vec2(-out_.y, out_.x) * q * .8 - out_ * (t - .45), S);
      c *= mix(.60, 1.10, cup) * mix(.62, 1., ss(.0, .5, t)); c = mix(c, c * .72, ss(.80, 1., abs(q)) * .35);
      acc.rgb = mix(acc.rgb * (1. - .35 * ss(px + .05, -px, abs(p.y) - hw)), c, al); acc.a = max(acc.a, al);
    }
  }
  float core = ss(.165, .15, r) * uOpen; vec3 cc = mix(vec3(.80, .60, .12), vec3(.93, .82, .28), ss(.16, .02, r)); float seeds = 0.; for (int i = 0; i < 7; i++) { float t = float(i) * TAU / 6.; vec2 p = i == 6 ? vec2(0) : .075 * vec2(cos(t), sin(t)); seeds += ss(.022, .012, length(v - p)); }
  float stam = ss(.0, .5, sin(atan(v.y, v.x) * 26.)) * ss(.235, .20, r) * ss(.12, .16, r) * uOpen; acc.rgb = mix(acc.rgb, vec3(.96, .74, .20), stam * .85); acc.rgb = mix(acc.rgb, cc * (1. - .55 * seeds), core); acc.a = max(acc.a, core);
  if (acc.a < .004) discard; vec3 lit = acc.rgb * (uAmb * .66 + uSun * .52); o = vec4(lit, 1.) * acc.a * uShow;
}`;

  /* ---------- the water itself ---------- */
  const WATER_FS = COMMON + `
in vec2 v; out vec4 o;
uniform vec2 uView, uC, uO; uniform float uZ, uT, uIce, uNight, uGlow; uniform vec4 uShore, uSimR, uHole[${MAX_HOLES}], uLamp, uMoon; uniform float uPhase; uniform sampler2D uSim, uFloor, uFish, uShade;
uniform vec3 uAmb, uSun, uSky, uDeepC, uShallowC, uLampC, uFoam; uniform vec2 uSunDir, uTilt;
float coast(float u){ return 15. * sin(u * .0081 + 1.3) + 8. * sin(u * .0187 + .4) + 3.5 * sin(u * .043 + 2.); }
float caustic(vec2 p, float t){ p = mod(p, 6.28318) - 250.; vec2 i = p; float c = 1.; for (int n = 0; n < 4; n++) { float k = t * (1. - 3.5 / float(n + 1)); i = p + vec2(cos(k - i.x) + sin(k + i.y), sin(k - i.y) + cos(k + i.x)); c += 1. / length(vec2(p.x / (sin(i.x + k) / .005), p.y / (cos(i.y + k) / .005))); }
  c = 1.17 - pow(c / 4., 1.4); return pow(abs(c), 8.); }
vec2 swell(vec2 p){ float t = uT; vec2 q = p + 26. * vec2(vn(p * .006 + t * .05), vn(p * .006 + 40. - t * .04)); vec2 g = vec2(0);
  g += vec2(.80, .60) * cos(dot(q, vec2(.80, .60)) * .021 + t * .50); g += vec2(-.52, .85) * cos(dot(q, vec2(-.52, .85)) * .034 - t * .62) * .8; g += vec2(.97, -.24) * cos(dot(q, vec2(.97, -.24)) * .055 + t * .86) * .45; g += vec2(.30, -.95) * cos(dot(q, vec2(.30, -.95)) * .083 - t * 1.1) * .3; return g; }
// distance to the nearest crack between two sheets of ice
float cracks(vec2 p){ vec2 i = floor(p), f = fract(p), mr = vec2(0); float a = 9.; for (int y = -1; y <= 1; y++) for (int x = -1; x <= 1; x++) { vec2 g = vec2(x, y), r = g + h2(i + g) - f; float d = dot(r, r); if (d < a) { a = d; mr = r; } }
  float b = 9.; for (int y = -1; y <= 1; y++) for (int x = -1; x <= 1; x++) { vec2 g = vec2(x, y), r = g + h2(i + g) - f; if (dot(mr - r, mr - r) > .0001) b = min(b, dot(.5 * (mr + r), normalize(r - mr))); } return b; }
void main(){
  vec2 s = vec2(v.x, 1. - v.y) * uView, w = (s - uO) / uZ + uC, along = uShore.x < .5 ? s : s.yx;
  float land = uShore.y + coast(along.x) - along.y;                                    // pixels of water between here and the land
  if (land < -34.) { o = vec4(uFoam * .8, 1); return; }

  // surface: waves from the height field and a slow swell
  vec2 suv = (w - uSimR.xy) / uSimR.zw, e = 1. / vec2(textureSize(uSim, 0)); float hL = texture(uSim, suv - vec2(e.x, 0)).r, hR = texture(uSim, suv + vec2(e.x, 0)).r, hT = texture(uSim, suv - vec2(0, e.y)).r, hB = texture(uSim, suv + vec2(0, e.y)).r, h0 = texture(uSim, suv).r;
  float rim_ = inside(suv); vec2 g = vec2(hR - hL, hB - hT) * rim_, sw = swell(w); float lens = ((hL + hR + hT + hB) * .25 - h0) * rim_; vec2 n = g * .55 + sw * .030;

  // ground
  float dep = .20 + .80 * ss(-6., 300., land + 60. * (fbm(w * .006 + 3.) - .5)); dep *= .82 + .36 * fbm(w * .0032 + 11.);
  vec2 bend = n * (16. + 38. * dep), fw = w + bend; vec3 ground = texture(uFloor, fw / 470.).rgb; ground = mix(ground, texture(uFloor, fw.yx / 760. + .37).rgb, .26 + .3 * ss(.45, .6, vn(fw * .012 + 7.))); ground *= .78 + .62 * fbm(fw * .009 + 20.); ground = mix(ground, ground * vec3(1.12, 1.03, .84), .6);
  float ca = caustic(fw * .021, uT * .42) * .62 + caustic(fw * .0135 + 2., uT * .31 + 4.) * .5; ca = min(ca, 2.4) + lens * 6.;
  vec2 fuv = v + vec2(bend.x, -bend.y) * .35 * uZ / uView; float dF = 0., dL = 0.;
  for (int i = 0; i < 6; i++) { float k = float(i) * 1.0472 + .4; vec2 q = v + (vec2(bend.x, -bend.y) + vec2(cos(k), sin(k)) * (i < 3 ? 4. : 8.)) * uZ / uView; vec2 t = texture(uShade, q).rg; dF += t.r; dL += t.g; } dF /= 6.; dL /= 6.;
  float open = (1. - .62 * dL) * (1. - .55 * dF);
  vec3 light = uAmb * (.72 - .20 * dL) + uSun * (.34 + ca * 1.75 * (1. - .42 * dep)) * open;
  vec2 lp = s - uLamp.xy; float lamp = uLamp.w * exp(-dot(lp, lp) / (uLamp.z * uLamp.z)); light += uLampC * lamp * (.9 + ca * .5) * open;
  float k = 1. - exp(-dep * 1.30); vec3 body = mix(uShallowC, uDeepC, ss(.15, .95, dep)), col = mix(ground * light * mix(vec3(1), uShallowC * 1.7 + .32, .30 + .45 * dep), body * (1. - .28 * dF - .30 * dL) + uLampC * lamp * .10, k * .92) + uSun * ca * .085 * (1. - k * .35) * open;

  // koi
  vec4 f = texture(uFish, fuv); vec3 fc = f.rgb * (1. + (ca - .30) * .42 * (1. - uNight * .6) + lamp * .6); col = col * (1. - f.a) + fc;

  // surface: sky between dark branches, glints
  vec2 rw = w * .0040 + n * 1.5 + uTilt; float leaves = ss(.42, .60, fbm(rw * 1.1 + vec2(uT * .006, 0)) + .10 * vn(rw * 9.)); float slope = length(n), fres = .075 + .60 * ss(.02, .55, slope);
  col = mix(col, uSky * (.30 + .85 * leaves), fres * mix(.75, 1., leaves) * ss(0., 40., land));
  col = mix(col, uSky, uGlow * .46 * ss(-.5, 1.7, dot(sw, normalize(uSunDir))) * (.35 + .65 * leaves) * ss(0., 60., land));                              // evening red on the slopes of the swell
  vec3 N = normalize(vec3(-n * 1.5, 1.)), H = normalize(normalize(vec3(uSunDir + uTilt * .6, 1.35)) + vec3(0, 0, 1)); float hl = max(0., dot(N, H)); col += uSun * (pow(hl, 420.) * .9 + pow(hl, 60.) * .05) * (1. - .7 * dL);
  if (uMoon.w > .01) {                                                                 // mirror image of the moon, with the phase of today
    vec2 m = (s - uMoon.xy + n * 60. + uTilt * 160.) / uMoon.z; float d = length(m), lit = 1.; if (d < 1.6) { float edge = cos(uPhase * 6.28318) * sqrt(max(0., 1. - m.y * m.y)); lit = uPhase < .5 ? ss(-.10, .10, m.x - edge) : ss(-.10, .10, -m.x - edge); }
    float seas = ss(.42, .66, fbm(m * 1.5 + 9.)); float disc = ss(1.05, .90, d) * mix(.04, 1., lit); col = mix(col, mix(vec3(.90, .91, .82), vec3(.55, .60, .62), seas * .7) * (.80 + .2 * sqrt(max(0., 1. - d * d))), disc * uMoon.w * .92 * (1. - dL)); col += vec3(.11, .15, .19) * exp(-d * .62) * uMoon.w * (1. + 5. * max(0., slope - .06)); }
  col += uLampC * lamp * pow(max(0., dot(N, normalize(vec3(-lp / uLamp.z, 2.4)))), 90.) * .8;

  // ice, grows from the land into the pond
  if (uIce > .001) {
    vec2 q = w + 14. * vec2(vn(w * .03), vn(w * .03 + 9.)); float far = clamp(land / (.62 * max(uView.x, uView.y)), 0., 1.), m = ss(-.02, .02, uIce * 1.45 - far - .30 * (fbm(w * .012) - .15)), rim = 0.;
    for (int i = 0; i < ${MAX_HOLES}; i++) if (uHole[i].z > 0.) { float d = length(w - uHole[i].xy) + 20. * (fbm(w * .035 + float(i)) - .5) + 5. * sin(atan(w.y - uHole[i].y, w.x - uHole[i].x) * 9.) - uHole[i].z; m *= ss(-2., 2., d); rim = max(rim, ss(26., 0., d) * ss(-4., 2., d)); }
    float c1 = cracks(q * .0062), c2 = cracks(q * .017 + 5.), cloud = fbm(q * .010 + 2.), snow = ss(.50, .72, fbm(w * .0085 + 31.) + .34 * ss(230., 0., land)), bub = 0.;
    vec2 bi = floor(w / 15.), bf = fract(w / 15.) - .5; float bh = h1(bi + 3.); if (vn(w * .012 + 60.) > .60) bub = ss(.5, .35, length(bf + (h2(bi) - .5) * .5) / (.25 + .55 * bh)) * ss(.2, .32, length(bf + (h2(bi) - .5) * .5) / (.25 + .55 * bh) + .0) * step(.45, bh);
    vec3 pale = mix(vec3(.40, .58, .62), vec3(.80, .90, .92), ss(.25, .75, cloud)), ice = col * .42 + pale * (uAmb * .42 + uSun * .22) * (.50 + .4 * cloud); vec3 W = (vec3(dot(uAmb, vec3(.33))) * .55 + uAmb * .25 + uSun * .36) * vec3(.95, 1.02, 1.08);
    ice = mix(ice, W * vec3(.93, .97, 1.), .75 * ss(.020, .0, c1) + .35 * ss(.07, .0, c1) * vn(q * .2) + .30 * ss(.018, .0, c2)); ice = mix(ice, W, bub * .5);
    float sg = fbm(w * .0085 + 31. + .012) - fbm(w * .0085 + 31. - .012); ice = mix(ice, W * vec3(.95, .975, 1.) * (.86 + sg * 2.2 + .10 * h1(floor(w * 1.5))), snow * .94); ice += W * rim * .35; ice += uSun * step(.9965, h1(floor(w * .9))) * .35 * (.5 + .5 * sin(uT * 2. + w.x)); ice += uLampC * lamp * .5;
    float edge = m * (1. - m) * 4.; col = mix(col * (1. - .35 * ss(.0, 1., edge)), ice, m); col += W * edge * .25;
  }

  // shore: wet gravel, a line of foam that comes and goes, shadow of the bank
  float lap = 5. * sin(uT * .55 + along.x * .013) + 3. * sin(uT * .83 - along.x * .027), fq = land - 9. - lap * .8 + 5. * (vn(along * .07 + uT * .1) - .5), foam = (ss(5., .5, abs(fq)) * ss(.30, .62, vn(along * .16 + vec2(uT * .15, 0))) + .55 * ss(2., .3, abs(fq + 4.))) * .8;
  col = mix(col, uFoam * (uAmb * .55 + uSun * .5), foam * .55 * (1. - uIce)); col *= mix(.60, 1., ss(-4., 15., land));
  float vig = length((s / uView - .5) * vec2(1., .9)); col *= 1. - .20 * ss(.45, .95, vig);
  col = col / (1. + max(vec3(0), col - .72) * .75); o = vec4(pow(max(col, 0.), vec3(.94)) + (h1(gl_FragCoord.xy) - .5) / 255., 1);
}`;

  function create(cv) {
    const gl = cv.getContext("webgl2", { alpha: false, antialias: false, depth: false, stencil: false, powerPreference: "low-power", preserveDrawingBuffer: false });
    if (!gl) return null;
    const able = () => { const half = gl.getExtension("EXT_color_buffer_float") || gl.getExtension("EXT_color_buffer_half_float"); gl.getExtension("OES_texture_float_linear"); return half; };
    if (!able()) return null;
    let lost = false, waiting = true, par = null;

    function program(vs, fs) {
      const p = gl.createProgram(), sh = [[gl.VERTEX_SHADER, vs], [gl.FRAGMENT_SHADER, fs]].map(([k, src]) => { const s = gl.createShader(k); gl.shaderSource(s, src); gl.compileShader(s); gl.attachShader(p, s); return s; });
      gl.bindAttribLocation(p, 0, "a"); gl.linkProgram(p);
      return { p, sh, u: null };
    }
    function ready(P) {                                                       // asking for the result waits for the compiler, so all of them are started first
      if (!gl.getProgramParameter(P.p, gl.LINK_STATUS) && !gl.isContextLost()) throw new Error("pond shader: " + (P.sh.map(s => gl.getShaderInfoLog(s)).join(" ") + gl.getProgramInfoLog(P.p)).slice(0, 400));
      P.u = {};
      for (let i = 0, n = gl.getProgramParameter(P.p, gl.ACTIVE_UNIFORMS) || 0; i < n; i++) { const a = gl.getActiveUniform(P.p, i), name = a.name.replace(/\[0\]$/, ""); P.u[name] = { at: gl.getUniformLocation(P.p, a.name), type: a.type }; }
    }
    function set(P, vals) {
      for (const k in vals) {
        const u = P.u[k], x = vals[k]; if (!u) continue;
        if (u.type === gl.FLOAT) gl.uniform1f(u.at, x); else if (u.type === gl.FLOAT_VEC2) gl.uniform2fv(u.at, x); else if (u.type === gl.FLOAT_VEC3) gl.uniform3fv(u.at, x); else if (u.type === gl.FLOAT_VEC4) gl.uniform4fv(u.at, x); else gl.uniform1i(u.at, x);
      }
    }
    function texture(w, h, kind, repeat) {
      const t = gl.createTexture(); gl.bindTexture(gl.TEXTURE_2D, t);
      const [i, f, y] = kind === "half" ? [gl.RGBA16F, gl.RGBA, gl.HALF_FLOAT] : [gl.RGBA8, gl.RGBA, gl.UNSIGNED_BYTE];
      gl.texImage2D(gl.TEXTURE_2D, 0, i, w, h, 0, f, y, null);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, repeat ? gl.LINEAR_MIPMAP_LINEAR : gl.LINEAR); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
      for (const a of [gl.TEXTURE_WRAP_S, gl.TEXTURE_WRAP_T]) gl.texParameteri(gl.TEXTURE_2D, a, repeat ? gl.REPEAT : gl.CLAMP_TO_EDGE);
      return t;
    }
    function target(w, h, kind, repeat) { const t = texture(w, h, kind, repeat), f = gl.createFramebuffer(); gl.bindFramebuffer(gl.FRAMEBUFFER, f); gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, t, 0); gl.clearColor(0, 0, 0, 0); gl.clear(gl.COLOR_BUFFER_BIT); return { t, f, w, h }; }
    const drop_ = T => { if (T) { gl.deleteTexture(T.t); gl.deleteFramebuffer(T.f); } };
    function vao(data, size) { const a = gl.createVertexArray(), b = gl.createBuffer(); gl.bindVertexArray(a); gl.bindBuffer(gl.ARRAY_BUFFER, b); gl.bufferData(gl.ARRAY_BUFFER, new Float32Array(data), gl.STATIC_DRAW); gl.enableVertexAttribArray(0); gl.vertexAttribPointer(0, size, gl.FLOAT, false, 0, 0); return { a, n: data.length / size }; }

    // mesh of a koi: strips cut into triangles, fins below the body
    function koiMesh() {
      const out = [], grid = (nu, nv, part) => { for (let i = 0; i < nu; i++) for (let j = 0; j < nv; j++) { const u = [i / nu, (i + 1) / nu], s = [j / nv * 2 - 1, (j + 1) / nv * 2 - 1]; for (const [x, y] of [[0, 0], [1, 0], [0, 1], [0, 1], [1, 0], [1, 1]]) out.push(u[x], s[y], part); } };
      grid(8, 8, 1); for (const p of [2, 3, 4, 5]) grid(6, 4, p); grid(44, 8, 0);
      return out;
    }

    let P, Q, K, floor, simA, simB, fish, shade, simR = [0, 0, 1, 1], W = 1, H = 1, pw = 1, ph = 1, dpr = 1;
    const drops = [];

    // Starts the compilers; finish() takes over when they are done, so the page does not stand still on the first visit
    function build() {
      able(); par = gl.getExtension("KHR_parallel_shader_compile"); waiting = true; simA = simB = fish = shade = null;
      P = { sim: program(QUAD_VS, SIM_FS), floor: program(QUAD_VS, FLOOR_FS), koi: program(KOI_VS, KOI_FS), koiShade: program(KOI_VS, SHADE_FS), pad: program(PAD_VS, PAD_FS), padShade: program(PAD_VS, PAD_SHADE_FS), lotus: program(PAD_VS, LOTUS_FS), water: program(QUAD_VS, WATER_FS) };
      if (!par) finish();
    }
    function finish() {
      Object.values(P).forEach(ready); waiting = false;
      Q = vao([-1, -1, 1, -1, -1, 1, 1, 1], 2); K = vao(koiMesh(), 3);
      floor = target(1024, 1024, "byte", true); gl.bindFramebuffer(gl.FRAMEBUFFER, floor.f); gl.viewport(0, 0, 1024, 1024); gl.disable(gl.BLEND); gl.useProgram(P.floor.p); gl.bindVertexArray(Q.a); gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4); gl.bindTexture(gl.TEXTURE_2D, floor.t); gl.generateMipmap(gl.TEXTURE_2D);
    }

    // Size in CSS pixels and how many real pixels one of them gets
    function resize(w, h, scale) {
      const x = Math.max(1, Math.round(w * scale)), y = Math.max(1, Math.round(h * scale));
      if (x === pw && y === ph && simA && W === w && H === h) return;
      W = w; H = h; dpr = scale; pw = cv.width = x; ph = cv.height = y;
      drop_(fish); drop_(shade); fish = target(pw, ph, "byte"); shade = target(Math.ceil(pw / 3), Math.ceil(ph / 3), "byte");
      const m = 40, cell = Math.max(3, Math.sqrt((w + 2 * m) * (h + 2 * m) / 62000)), sw = Math.ceil((w + 2 * m) / cell), sh = Math.ceil((h + 2 * m) / cell);
      if (!simA || simA.w !== sw || simA.h !== sh) { drop_(simA); drop_(simB); simA = target(sw, sh, "half"); simB = target(sw, sh, "half"); }
      simR = [-m, -m, w + 2 * m, h + 2 * m];
    }

    const bind = (unit, t) => { gl.activeTexture(gl.TEXTURE0 + unit); gl.bindTexture(gl.TEXTURE_2D, t); };
    const into = T => { gl.bindFramebuffer(gl.FRAMEBUFFER, T ? T.f : null); gl.viewport(0, 0, T ? T.w : pw, T ? T.h : ph); };
    function step() {
      into(simB); gl.disable(gl.BLEND); gl.useProgram(P.sim.p); bind(0, simA.t);
      const now = drops.splice(0, MAX_DROPS), d = new Float32Array(MAX_DROPS * 4), kx = simA.w / simR[2], ky = simA.h / simR[3];
      now.forEach(([x, y, r, amp], i) => d.set([(x - simR[0]) * kx, (y - simR[1]) * ky, Math.max(1.6, r * kx), amp], i * 4));
      set(P.sim, { uH: 0, uPx: [1 / simA.w, 1 / simA.h], uCells: [simA.w, simA.h], uN: now.length, uDrop: d });
      gl.bindVertexArray(Q.a); gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
      [simA, simB] = [simB, simA];
    }

    // s: {t, steps, cam: {c, o, z}, shore: [dir, base], light, koi: [], pads: [], lotus, ice, holes, tilt, clip: [x, y, w, h]}
    function draw(s) {
      if (lost || !simA) return;
      if (waiting) {
        if (!Object.values(P).every(x => gl.getProgramParameter(x.p, par.COMPLETION_STATUS_KHR))) { const c = s.light.deep.map((v, i) => Math.min(1, v * (s.light.amb[i] + .4 * s.light.sun[i]))); into(null); gl.disable(gl.SCISSOR_TEST); gl.clearColor(c[0], c[1], c[2], 1); gl.clear(gl.COLOR_BUFFER_BIT); return; }
        finish();
      }
      const L = s.light, cam = { uC: s.cam.c, uO: s.cam.o, uZ: s.cam.z, uView: [W, H] };
      gl.disable(gl.SCISSOR_TEST);
      for (let i = 0; i < s.steps; i++) step();
      const clip = s.clip && s.clip.map(v => Math.round(v * dpr)), cut = T => { if (!clip) return; const k = T === shade ? 1 / 3 : 1; gl.enable(gl.SCISSOR_TEST); gl.scissor(Math.floor(clip[0] * k), Math.floor((ph - clip[1] - clip[3]) * k), Math.ceil(clip[2] * k) + 1, Math.ceil(clip[3] * k) + 1); };
      gl.enable(gl.BLEND); gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA); gl.clearColor(0, 0, 0, 0);

      into(shade); cut(shade); gl.clear(gl.COLOR_BUFFER_BIT);
      gl.useProgram(P.koiShade.p); gl.bindVertexArray(K.a); set(P.koiShade, cam);
      const away = k => [-L.dir[0] * k, -L.dir[1] * k];
      for (const f of s.koi) { set(P.koiShade, { uSp: f.spine, uL: f.len, uFlap: f.flap, uShift: away(34 * (1 - f.deep) + 8) }); gl.drawArrays(gl.TRIANGLES, 0, K.n); }
      gl.useProgram(P.padShade.p); gl.bindVertexArray(Q.a); set(P.padShade, { ...cam, uM: 1.3, uSoft: .16 }); gl.blendFunc(gl.ONE, gl.ONE);
      for (const p of s.pads) if (p.show > .01) { const o = away(46); set(P.padShade, { uP: [p.x + o[0], p.y + o[1]], uR: p.r * (.3 + .7 * p.show) }); gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4); }
      gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);

      into(fish); cut(fish); gl.clear(gl.COLOR_BUFFER_BIT);
      gl.useProgram(P.koi.p); gl.bindVertexArray(K.a); set(P.koi, { ...cam, uAmb: L.amb, uSun: L.sun, uScatter: L.deep, uSunDir: L.dir });
      for (const f of s.koi) { set(P.koi, { uSp: f.spine, uL: f.len, uFlap: f.flap, uSeed: f.seed, uKind: f.kind, uDeep: f.deep, uGlow: f.glow || 0, uShift: [0, 0] }); gl.drawArrays(gl.TRIANGLES, 0, K.n); }

      into(null); cut(null); gl.disable(gl.BLEND);
      gl.useProgram(P.water.p); bind(0, simA.t); bind(1, floor.t); bind(2, fish.t); bind(3, shade.t);
      const holes = new Float32Array(MAX_HOLES * 4); (s.holes || []).slice(0, MAX_HOLES).forEach((h, i) => holes.set([h.x, h.y, h.r, 0], i * 4));
      set(P.water, { ...cam, uT: s.t % 5000, uIce: s.ice, uNight: L.night, uGlow: L.glow, uShore: [s.shore[0], s.shore[1], 0, 0], uSimR: simR, uHole: holes, uLamp: L.lamp, uMoon: L.moon, uPhase: L.phase, uSim: 0, uFloor: 1, uFish: 2, uShade: 3, uAmb: L.amb, uSun: L.sun, uSky: L.sky, uDeepC: L.deep, uShallowC: L.shallow, uLampC: L.lampC, uFoam: L.foam, uSunDir: L.dir, uTilt: s.tilt || [0, 0] });
      gl.bindVertexArray(Q.a); gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);

      gl.enable(gl.BLEND); bind(0, simA.t);
      gl.useProgram(P.pad.p); set(P.pad, { ...cam, uM: 1.04, uT: s.t % 5000, uSim: 0, uSimR: simR, uAmb: L.amb, uSun: L.sun, uSky: L.sky, uSunDir: L.dir });
      for (const p of s.pads) if (p.show > .01) { set(P.pad, { uP: [p.x, p.y], uR: p.r * (.3 + .7 * p.show), uTurn: p.turn, uSeed: p.seed, uFill: p.fill, uHeat: p.heat, uShow: Math.min(1, p.show * 1.6) * p.dim, uPress: p.press || 0, uMark: p.mark, uPlain: p.plain ? 1 : 0 }); gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4); }
      if (s.lotus && s.lotus.show > .01) { const p = s.lotus; gl.useProgram(P.lotus.p); set(P.lotus, { ...cam, uM: 1.08, uP: [p.x, p.y], uR: p.r * (.3 + .7 * p.show), uOpen: p.open, uSick: p.sick, uShow: Math.min(1, p.show * 1.6) * p.dim, uTurn: p.turn, uAmb: L.amb, uSun: L.sun, uSunDir: L.dir }); gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4); }
      gl.disable(gl.SCISSOR_TEST);
    }

    cv.addEventListener("webglcontextlost", e => { e.preventDefault(); lost = true; });
    cv.addEventListener("webglcontextrestored", () => { try { const [w, h, k] = [W, H, dpr]; build(); W = 0; resize(w, h, k); lost = false; } catch (e) { console.warn(String(e)); } });
    build();
    return {
      resize, draw, SPINE,
      drop(x, y, r, amp) { if (drops.length < 60) drops.push([x, y, r, amp]); },
      get lost() { return lost; }, get waiting() { return waiting && !lost; },
    };
  }

  root.PccWater = { create, coast, SPINE };
})(typeof globalThis !== "undefined" ? globalThis : window);
