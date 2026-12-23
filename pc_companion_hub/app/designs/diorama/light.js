"use strict";
// Daylight for the dashboard. Turns a date into the light in the room: where the sun stands, how bright and which colour the light is,
// and the page colours that follow from it (wall, desk, wood). room.js lights the 3D scene with it, the style sheet gets the same
// surfaces as CSS variables. So page and picture always share one light, also while travelling through the last 24 hours.
(function (root) {
  const RAD = Math.PI / 180;
  // The hub does not know where it stands. Central Germany fits; other time zones shift the longitude.
  const LAT = 50.5;
  const MODES = ["auto", "day", "night"];

  const mix = (a, b, t) => a.map((v, i) => v + (b[i] - v) * t);
  const smooth = (a, b, x) => { const t = Math.max(0, Math.min(1, (x - a) / (b - a))); return t * t * (3 - 2 * t); };
  const lin = v => (v <= 0.04045 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4));
  const enc = v => (v <= 0.0031308 ? v * 12.92 : 1.055 * Math.pow(v, 1 / 2.4) - 0.055);
  const rgbLin = c => [lin(c[0] / 255), lin(c[1] / 255), lin(c[2] / 255)];

  // Sunrise, sunset (hours, local clock) and height of the sun for a moment
  function sun(date) {
    const zone = -date.getTimezoneOffset() / 60, jan = -new Date(date.getFullYear(), 0, 1).getTimezoneOffset() / 60, jul = -new Date(date.getFullYear(), 6, 1).getTimezoneOffset() / 60;
    const std = Math.min(jan, jul), lon = std === 1 ? 10 : std * 15;                       // CET: 10° east, elsewhere the middle of the zone
    const doy = Math.floor((date - new Date(date.getFullYear(), 0, 0)) / 864e5), B = 2 * Math.PI * (doy - 81) / 364;
    const eot = 9.87 * Math.sin(2 * B) - 7.53 * Math.cos(B) - 1.5 * Math.sin(B);
    const dec = 23.44 * RAD * Math.sin(B), noon = 12 + zone - lon / 15 - eot / 60, phi = LAT * RAD;
    const h = date.getHours() + date.getMinutes() / 60 + date.getSeconds() / 3600;
    const H = (h - noon) * 15 * RAD, el = Math.asin(Math.sin(phi) * Math.sin(dec) + Math.cos(phi) * Math.cos(dec) * Math.cos(H)) / RAD;
    const c = (Math.sin(-0.83 * RAD) - Math.sin(phi) * Math.sin(dec)) / (Math.cos(phi) * Math.cos(dec)), half = Math.acos(Math.max(-1, Math.min(1, c))) / RAD / 15;
    return { hour: h, rise: noon - half, set: noon + half, noon, elevation: el };
  }

  // Colours of the light by the height of the sun in degrees (linear RGB). a = soft window light, f = fill, s = direct sun or moon
  const STOPS = [
    { e: -14, a: [0.034, 0.060, 0.112], f: [0.020, 0.033, 0.060], s: [0.090, 0.150, 0.280] },
    { e: -7, a: [0.075, 0.105, 0.215], f: [0.045, 0.058, 0.110], s: [0.000, 0.000, 0.000] },
    { e: -2, a: [0.290, 0.205, 0.350], f: [0.150, 0.115, 0.180], s: [0.000, 0.000, 0.000] },
    { e: 1.5, a: [0.500, 0.335, 0.350], f: [0.230, 0.170, 0.190], s: [1.600, 0.520, 0.150] },
    { e: 7, a: [0.610, 0.520, 0.475], f: [0.290, 0.262, 0.250], s: [2.150, 1.020, 0.440] },
    { e: 15, a: [0.780, 0.780, 0.775], f: [0.390, 0.395, 0.392], s: [2.300, 1.420, 0.930] },
    { e: 32, a: [0.820, 0.840, 0.860], f: [0.410, 0.420, 0.430], s: [2.250, 1.560, 1.130] },
  ];
  function byHeight(e, key) {
    if (e <= STOPS[0].e) return STOPS[0][key];
    for (let i = 1; i < STOPS.length; i++) if (e <= STOPS[i].e) return mix(STOPS[i - 1][key], STOPS[i][key], smooth(STOPS[i - 1].e, STOPS[i].e, e));
    return STOPS[STOPS.length - 1][key];
  }

  // How far the sun (or at night the moon) has come on its way, 0..1. room.js turns it into a direction: the window patch wanders over the
  // wall from left to right, the way the hours run on the ruler.
  function track(s) {
    const day = s.elevation > -3.5;
    const f = day ? (s.hour - s.rise) / Math.max(0.1, s.set - s.rise) : ((s.hour - s.set + 24) % 24) / (24 - (s.set - s.rise));
    return Math.max(-0.05, Math.min(1.05, f));
  }

  // Same highlight curve as the shader (Khronos PBR neutral without the toe): colours below 0.76 stay as they are
  function tone(c) {
    const S = 0.76, d = 1 - S, peak = Math.max(...c);
    if (peak < S) return c;
    const np = 1 - d * d / (peak + d - S), g = 1 - 1 / (0.15 * (peak - np) + 1);
    return c.map(v => v * np / peak * (1 - g) + np * g);
  }
  const srgb = c => tone(c).map(v => Math.round(255 * enc(Math.max(0, Math.min(1, v)))));          // [r, g, b] 0..255
  const luma = c => { const t = tone(c); return 0.2126 * t[0] + 0.7152 * t[1] + 0.0722 * t[2]; };

  const WALL = rgbLin([150, 170, 165]), DESK = rgbLin([60, 82, 71]), BIRCH = rgbLin([217, 184, 132]);

  // Light of a moment. mode "day" and "night" hold the light at noon or midnight whatever the clock says.
  function at(date, mode) {
    const s = sun(date);
    if (mode === "day") { s.elevation = 20; s.hour = s.noon - 1.5; }
    if (mode === "night") { s.elevation = -30; s.hour = (s.set + 5) % 24; }
    const e = s.elevation;
    return finish({ date, elevation: e, rise: s.rise, set: s.set, night: 1 - smooth(-6, 4, e), a: byHeight(e, "a"), f: byHeight(e, "f"), s: byHeight(e, "s"), track: track(s), moon: e < -7 });
  }

  // Between two lights, for switching the mode without a jump
  function between(x, y, t) {
    return finish({ ...(t < 0.5 ? x : y), date: y.date, night: x.night + (y.night - x.night) * t, a: mix(x.a, y.a, t), f: mix(x.f, y.f, t), s: mix(x.s, y.s, t) });
  }

  // Page colours that follow from the light. The front of the desk looks towards the viewer: it gets most of the window light and all of
  // the fill. A floor keeps it readable at night.
  function finish(l) {
    const front = l.a.map((v, i) => v * 0.78 + l.f[i]), lit = front.map((v, i) => Math.max(v, [0.205, 0.240, 0.250][i]));
    const desk = DESK.map((v, i) => v * lit[i] * 0.69), wall = WALL.map((v, i) => v * (l.a[i] * 0.80 + l.f[i] * 0.95)), wood = BIRCH.map((v, i) => v * Math.max(lit[i], [0.55, 0.57, 0.60][i]) * 0.86);
    l.css = { desk: srgb(desk), wall: srgb(wall), birch: srgb(wood) };
    l.wallDark = luma(wall) < 0.20;
    return l;
  }

  // Colour of the case light by temperature: cool teal, neutral, amber, red
  const HEAT = [[34, [0.10, 0.52, 0.66]], [48, [0.20, 0.62, 0.62]], [58, [0.80, 0.68, 0.44]], [68, [1.05, 0.50, 0.12]], [78, [1.15, 0.26, 0.05]], [88, [1.20, 0.05, 0.03]]];
  function heat(t) {
    if (t == null) return [0.45, 0.55, 0.55];
    if (t <= HEAT[0][0]) return HEAT[0][1];
    for (let i = 1; i < HEAT.length; i++) if (t <= HEAT[i][0]) return mix(HEAT[i - 1][1], HEAT[i][1], (t - HEAT[i - 1][0]) / (HEAT[i][0] - HEAT[i - 1][0]));
    return HEAT[HEAT.length - 1][1];
  }

  root.PccLight = { MODES, at, between, sun, heat, srgb, mix, smooth, rgbLin };
})(typeof globalThis !== "undefined" ? globalThis : window);
