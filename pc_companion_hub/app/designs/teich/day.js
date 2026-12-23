"use strict";
// Light on the pond: from the date follows where the sun stands, from that the colour of sun, sky and water. pond.js hands it to water.js.
(function (root) {
  const RAD = Math.PI / 180, LAT = 50.5;                                   // the hub does not know where it stands: the middle of Germany
  const mix = (a, b, t) => a.map((v, i) => v + (b[i] - v) * t), clamp = (x, a, b) => Math.max(a, Math.min(b, x));

  // Height of the sun in degrees, sunrise and sunset in hours of the local clock
  function sun(date) {
    const zone = -date.getTimezoneOffset() / 60, year = date.getFullYear(), std = Math.min(...[0, 6].map(m => -new Date(year, m, 1).getTimezoneOffset() / 60)), lon = std === 1 ? 10 : std * 15;
    const B = 2 * Math.PI * (Math.floor((date - new Date(year, 0, 0)) / 864e5) - 81) / 364, dec = 23.44 * RAD * Math.sin(B), phi = LAT * RAD;
    const noon = 12 + zone - lon / 15 - (9.87 * Math.sin(2 * B) - 7.53 * Math.cos(B) - 1.5 * Math.sin(B)) / 60, hour = date.getHours() + date.getMinutes() / 60;
    const height = Math.asin(Math.sin(phi) * Math.sin(dec) + Math.cos(phi) * Math.cos(dec) * Math.cos((hour - noon) * 15 * RAD)) / RAD;
    const half = Math.acos(clamp((Math.sin(-0.83 * RAD) - Math.sin(phi) * Math.sin(dec)) / (Math.cos(phi) * Math.cos(dec)), -1, 1)) / RAD / 15;
    return { hour, height, rise: noon - half, set: noon + half };
  }

  // Light by the height of the sun. amb: from all sides, sun: straight from sun or moon, deep and shallow: colour of the water
  const STOPS = [
    { h: -12, amb: [.300, .410, .520], sun: [.260, .340, .450], sky: [.090, .140, .220], deep: [.010, .060, .082], shallow: [.050, .140, .160], foam: [.42, .50, .56], lamp: 1 },
    { h: -5, amb: [.380, .420, .540], sun: [.260, .270, .400], sky: [.260, .270, .440], deep: [.018, .078, .104], shallow: [.075, .170, .190], foam: [.58, .60, .70], lamp: .9 },
    { h: 0, amb: [.560, .560, .640], sun: [.660, .400, .330], sky: [.980, .560, .440], deep: [.030, .150, .180], shallow: [.170, .310, .300], foam: [.90, .78, .72], lamp: .45 },
    { h: 6, amb: [.720, .720, .700], sun: [.960, .720, .480], sky: [.980, .780, .580], deep: [.040, .200, .172], shallow: [.240, .400, .290], foam: [.97, .92, .84], lamp: 0 },
    { h: 14, amb: [.820, .840, .800], sun: [.960, .860, .680], sky: [.720, .860, .900], deep: [.028, .245, .212], shallow: [.250, .500, .400], foam: [.98, .98, .94], lamp: 0 },
    { h: 40, amb: [.880, .910, .880], sun: [1.02, .960, .820], sky: [.700, .880, .960], deep: [.030, .275, .240], shallow: [.275, .550, .440], foam: [1, 1, .97], lamp: 0 },
  ];
  function at(date, mode) {
    const s = sun(date);
    if (mode === "day") { s.height = 24; s.hour = (s.rise + s.set) / 2 - 1.5; }
    if (mode === "night") { s.height = -20; s.hour = (s.set + 5) % 24; }
    const h = clamp(s.height, STOPS[0].h, STOPS[STOPS.length - 1].h), i = Math.max(1, STOPS.findIndex(x => h <= x.h)), a = STOPS[i - 1], b = STOPS[i], t = (h - a.h) / (b.h - a.h), out = { height: s.height, hour: s.hour, rise: s.rise, set: s.set };
    for (const k of ["amb", "sun", "sky", "deep", "shallow", "foam"]) out[k] = mix(a[k], b[k], t);
    out.lamp = a.lamp + (b.lamp - a.lamp) * t; out.night = clamp((2 - s.height) / 10, 0, 1); out.glow = clamp(1 - Math.abs(s.height - 1) / 7, 0, 1);
    // the light wanders from left to right over the day and stays above the pond, so shadows always fall towards the viewer
    const way = s.height > -3 ? clamp((s.hour - s.rise) / Math.max(.1, s.set - s.rise), 0, 1) : ((s.hour - s.set + 24) % 24) / (24 - (s.set - s.rise)), angle = (205 + 130 * clamp(way, 0, 1)) * RAD;
    out.dir = [Math.cos(angle) * .75, Math.sin(angle) * .75];
    return out;
  }
  root.PccDay = { at, sun };
})(typeof globalThis !== "undefined" ? globalThis : window);
