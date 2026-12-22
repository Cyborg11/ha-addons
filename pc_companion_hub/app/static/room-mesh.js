"use strict";
// Geometry of the room (PC on a desk) for the dashboard stage. Pure functions without DOM or WebGL, because two programs use them:
// room.js draws the mesh in the browser, dev/bake_room.mjs traces light for exactly the same vertices and writes room-*.bin.
// Units are centimetres. x = right, y = up, z = towards the viewer. The desk top is y = 0, the wall is z = WALL_Z and the front edge
// of the desk is z = FRONT_Z. The page glues its own content to that edge.
(function (root) {
  const WALL_Z = -36, FRONT_Z = 34;

  // What a vertex is. The shaders read this to animate or light it.
  const KIND = { PLAIN: 0, WALL: 1, DESK: 2, FAN: 3, CORE: 4, RAM: 5, VRAM: 6, DISK: 7, NET: 8, STRIP: 9, POWER: 10, SCREEN: 11, LABEL: 12,
    PCB: 13, BIRCH: 14, PICTURE: 15, CLOCK: 16, FELT: 17, GLASS: 18, METER: 19 };

  // Surface colours (sRGB) and roughness
  const C = {
    metal: [216, 217, 211, 150], inner: [203, 206, 201, 190], shroud: [222, 223, 217, 160], dark: [38, 42, 43, 150], black: [22, 24, 25, 130],
    pcb: [40, 47, 48, 170], sink: [176, 180, 177, 110], blade: [196, 201, 199, 170], bezel: [26, 29, 30, 110], stand: [196, 199, 194, 120],
    keyCase: [206, 207, 200, 170], key: [235, 234, 226, 190], keyDark: [62, 86, 76, 190], keyWarm: [232, 158, 62, 180],
    mouse: [234, 233, 226, 120], cable: [32, 36, 37, 190], birch: [217, 184, 132, 170], paper: [240, 239, 232, 230], felt: [44, 60, 54, 250],
    cup: [62, 86, 76, 150], cushion: [34, 38, 39, 240], wall: [150, 170, 165, 235], desk: [60, 82, 71, 120], white: [245, 245, 240, 200],
  };

  // Parts that light up together under the pointer (number per vertex); the names are those of the pages in dash.js
  const GROUP = { gpu: 1, cpu: 2, ram: 3, disks: 4, meter: 5, cable: 6, button: 7, tower: 8, psu: 8, board: 8, intake: 8, exhaust: 8, screen: 9, keys: 10, mouse: 10, headset: 11, picture: 12, clock: 13 };
  const HOT = { gpu: 1, cpu: 2, ram: 3, disk: 4, energy: 5, net: 6, power: 7, health: 8, screen: 9, input: 10, audio: 11, picture: 12, clock: 13 };

  class Builder {
    constructor() {
      this.group = []; this.pos = []; this.nrm = []; this.col = []; this.kind = []; this.uv = []; this.idx = [];
      this.parts = {};                                              // name -> box around everything built while the part was open
      this.open = null;
      this.move = [0, 0, 0];
    }
    get count() { return this.pos.length / 3; }

    part(name, fn) {
      const before = this.count, prev = this.open;
      this.open = name; fn(); this.open = prev;
      for (let i = before; i < this.count; i++) this.group[i] = GROUP[name] || 0;
      const b = { min: [1e9, 1e9, 1e9], max: [-1e9, -1e9, -1e9] };
      for (let i = before * 3; i < this.pos.length; i += 3) for (let k = 0; k < 3; k++) {
        b.min[k] = Math.min(b.min[k], this.pos[i + k]); b.max[k] = Math.max(b.max[k], this.pos[i + k]);
      }
      this.parts[name] = b;
    }

    at(x, y, z, fn) {
      const m = this.move; this.move = [m[0] + x, m[1] + y, m[2] + z]; fn(); this.move = m;
    }

    vert(p, n, col, kind, index, u, v) {
      const m = this.move, i = this.count;
      this.pos.push(p[0] + m[0], p[1] + m[1], p[2] + m[2]);
      this.nrm.push(n[0], n[1], n[2]);
      this.col.push(col[0], col[1], col[2], col[3]);
      this.kind.push(kind || 0, index || 0);
      this.uv.push(u || 0, v || 0);
      return i;
    }

    // Grid patch: f(s, t) -> {p, n, u, v}; ss and tt are the parameter steps
    patch(ss, tt, f, o, flip) {
      const base = this.count, w = ss.length;
      for (const t of tt) for (const s of ss) {
        const q = f(s, t);
        this.vert(q.p, q.n, o.col, o.kind, o.index, q.u === undefined ? s : q.u, q.v === undefined ? t : q.v);
      }
      for (let j = 0; j < tt.length - 1; j++) for (let i = 0; i < w - 1; i++) {
        const a = base + j * w + i, b = a + 1, c = a + w, d = c + 1;
        if (flip) this.idx.push(a, c, b, b, c, d); else this.idx.push(a, b, c, b, d, c);
      }
    }

    // Box with rounded edges: x0..x1, y0..y1, z0..z1. r = edge radius, cell = largest face cell (light is stored per vertex), skip = faces to leave out
    box(x0, x1, y0, y1, z0, z1, o) {
      const c = [(x0 + x1) / 2, (y0 + y1) / 2, (z0 + z1) / 2], h = [(x1 - x0) / 2, (y1 - y0) / 2, (z1 - z0) / 2];
      const r = Math.min(o.r === undefined ? 0.25 : o.r, h[0] * 0.98, h[1] * 0.98, h[2] * 0.98), cell = o.cell || 4, skip = o.skip || "";
      const steps = half => {                                       // -h, -h+r, inner cells, h-r, h
        const inner = half - r, n = Math.max(1, Math.ceil(2 * inner / cell)), out = r > 0 ? [-half] : [];
        for (let i = 0; i <= n; i++) out.push(-inner + 2 * inner * i / n);
        if (r > 0) out.push(half);
        return out;
      };
      const FACES = [["+x", 0, 1, 1, 2, false], ["-x", 0, -1, 1, 2, true], ["+y", 1, 1, 2, 0, false], ["-y", 1, -1, 2, 0, true], ["+z", 2, 1, 0, 1, false], ["-z", 2, -1, 0, 1, true]];
      for (const [name, axis, sign, a, b, flip] of FACES) {
        if (skip.includes(name)) continue;
        this.patch(steps(h[a]), steps(h[b]), (s, t) => {
          const p = [0, 0, 0]; p[axis] = sign * h[axis]; p[a] = s; p[b] = t;
          const q = p.map((v, k) => Math.max(-(h[k] - r), Math.min(h[k] - r, v)));
          let d = [p[0] - q[0], p[1] - q[1], p[2] - q[2]], len = Math.hypot(...d);
          let n;
          if (r > 0 && len > 1e-6) { n = d.map(v => v / len); }
          else { n = [0, 0, 0]; n[axis] = sign; }
          const e = r > 0 ? q.map((v, k) => v + n[k] * r) : p;
          const lin = (k, inv) => { const f = (p[k] + h[k]) / (2 * h[k]); return inv ? 1 - f : f; };
          const u = axis === 0 ? lin(2, sign > 0) : lin(0), v = axis === 1 ? lin(2, true) : lin(1);
          return { p: [e[0] + c[0], e[1] + c[1], e[2] + c[2]], n, u, v };
        }, o, flip);
      }
    }

    // Cylinder along an axis ("x", "y", "z") from a to b around (c1, c2) in the other two axes; bev rounds the rims
    cyl(axis, a, b, c1, c2, rad, o) {
      const seg = o.seg || 28, bev = Math.min(o.bev === undefined ? 0.15 : o.bev, rad * 0.9, Math.abs(b - a) * 0.49);
      const ax = "xyz".indexOf(axis), p1 = (ax + 1) % 3, p2 = (ax + 2) % 3, r0 = o.r0 || 0;
      const ring = [];
      for (let i = 0; i <= seg; i++) ring.push(i / seg);
      const put = (ang, r, h) => { const p = [0, 0, 0]; p[ax] = h; p[p1] = c1 + Math.cos(ang) * r; p[p2] = c2 + Math.sin(ang) * r; return p; };
      const nrm = (ang, radial, along) => { const n = [0, 0, 0]; n[ax] = along; n[p1] = Math.cos(ang) * radial; n[p2] = Math.sin(ang) * radial; return n; };
      const S = Math.SQRT1_2, prof = [[r0, a, 0, -1], [rad - bev, a, 0, -1], [rad - bev * 0.3, a + bev * 0.3, S, -S], [rad, a + bev, 1, 0], [rad, b - bev, 1, 0],
        [rad - bev * 0.3, b - bev * 0.3, S, S], [rad - bev, b, 0, 1], [r0, b, 0, 1]];
      const split = o.cell ? Math.max(1, Math.ceil(Math.abs(b - a) / o.cell)) : 1, list = [];
      prof.forEach((q, i) => { list.push(q); if (i === 3) for (let k = 1; k < split; k++) list.push([rad, a + bev + (b - a - 2 * bev) * k / split, 1, 0]); });
      this.patch(ring, list.map((_, i) => i), (s, i) => {
        const [r, h, nr, na] = list[i], ang = s * Math.PI * 2;
        return { p: put(ang, r, h), n: nrm(ang, nr, na), u: s, v: (h - a) / (b - a) };
      }, o, false);
      if (r0 > 0) this.patch(ring, [0, 1], (s, t) => { const ang = s * Math.PI * 2; return { p: put(ang, r0, a + (b - a) * t), n: nrm(ang, -1, 0) }; }, o, true);
    }

    // Tube along a smooth curve through the points; u runs along the length
    tube(points, rad, o) {
      const seg = o.seg || 8, n = o.steps || points.length * 8, P = points.map(p => p.slice());
      const get = i => P[Math.max(0, Math.min(P.length - 1, i))];
      const pt = t => {
        const x = t * (P.length - 1), i = Math.min(P.length - 2, Math.floor(x)), f = x - i, a = get(i - 1), b = get(i), c = get(i + 1), d = get(i + 2);
        return [0, 1, 2].map(k => 0.5 * ((2 * b[k]) + (-a[k] + c[k]) * f + (2 * a[k] - 5 * b[k] + 4 * c[k] - d[k]) * f * f + (-a[k] + 3 * b[k] - 3 * c[k] + d[k]) * f * f * f));
      };
      const norm = v => { const l = Math.hypot(...v) || 1; return v.map(x => x / l); };
      const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
      let ref = o.up || [0, 0, 1];
      const frames = [];
      for (let i = 0; i <= n; i++) {
        const t = i / n, p = pt(t), q = pt(Math.min(1, t + 1e-3)), r = pt(Math.max(0, t - 1e-3)), d = norm([q[0] - r[0], q[1] - r[1], q[2] - r[2]]);
        const side = norm(cross(d, ref)), up = cross(side, d);
        ref = up; frames.push({ p, side, up, d });
      }
      const ring = [], steps = [];
      for (let i = 0; i <= seg; i++) ring.push(i / seg);
      for (let i = 0; i <= n; i++) steps.push(i);
      const r2 = o.flat || 1;
      this.patch(ring, steps, (s, i) => {
        const f = frames[i], a = s * Math.PI * 2, ca = Math.cos(a), sa = Math.sin(a);
        const nn = norm([0, 1, 2].map(k => f.side[k] * ca / 1 + f.up[k] * sa / r2));
        return { p: [0, 1, 2].map(k => f.p[k] + f.side[k] * ca * rad + f.up[k] * sa * rad * r2), n: nn, u: i / n, v: s };
      }, o, true);
      if (o.caps) for (const [i, sg] of [[0, -1], [n, 1]]) {
        const f = frames[i], c = this.vert(f.p, f.d.map(v => v * sg), o.col, o.kind, o.index, i / n, 0), first = this.count;
        for (const s of ring) { const a = s * Math.PI * 2; this.vert([0, 1, 2].map(k => f.p[k] + (f.side[k] * Math.cos(a) + f.up[k] * Math.sin(a) * r2) * rad), f.d.map(v => v * sg), o.col, o.kind, o.index, i / n, 0); }
        for (let k = 0; k < seg; k++) if (sg > 0) this.idx.push(c, first + k, first + k + 1); else this.idx.push(c, first + k + 1, first + k);
      }
    }

    // Fan: hub plus curved blades around an axis. The shader turns it around the centre stored in fans[index].
    // Moving parts are left out of the bake: their shape may change as long as the number of vertices stays the same.
    fan(axis, cx, cy, cz, R, o) {
      const ax = "xyz".indexOf(axis), p1 = (ax + 1) % 3, p2 = (ax + 2) % 3, blades = o.blades || 9, r0 = R * 0.3, depth = o.depth || 1;
      const m = this.move, c = [cx, cy, cz];
      const S = [0, 0.33, 0.66, 1], T = [0, 0.3, 0.6, 0.85, 1];
      for (let b = 0; b < blades; b++) {
        const a0 = b / blades * Math.PI * 2;
        this.patch(S, T, (s, t) => {
          const r = r0 + (R - r0) * t, rise = depth * (0.16 + 1.2 * t - 0.86 * t * t), wide = Math.max((0.62 + 0.16 * t) * 1.05, Math.PI * 2 / blades * (1.36 - 0.2 * t)), a = a0 + t * t * 0.55 + (s - 0.5) * wide, h = (s - 0.5) * rise;
          const p = c.slice(); p[ax] += h; p[p1] += Math.cos(a) * r; p[p2] += Math.sin(a) * r;
          const slope = rise / (wide * r), n = [0, 0, 0], l = Math.hypot(1, slope);
          n[ax] = 1 / l; n[p1] = Math.sin(a) * slope / l; n[p2] = -Math.cos(a) * slope / l;
          return { p, n, u: s, v: t };
        }, { col: o.col, kind: KIND.FAN, index: o.index }, false);
      }
      const k = "xyz"[ax], other = [c[p1], c[p2]];
      this.cyl(k, c[ax] - depth * 0.55, c[ax] + depth * 0.24, other[0], other[1], r0 * 1.2, { col: o.hub || C.dark, kind: KIND.FAN, index: o.index, seg: 20, bev: 0.2 });
      this.fans[o.index] = { c: [cx + m[0], cy + m[1], cz + m[2]], axis: ax, r: R };
    }

    done(extra) {
      const n = this.count, out = { count: n, pos: new Float32Array(this.pos), nrm: new Int8Array(n * 4), col: new Uint8Array(this.col), kind: new Uint8Array(this.kind),
        uv: new Uint16Array(n * 2), idx: n > 65535 ? new Uint32Array(this.idx) : new Uint16Array(this.idx), parts: this.parts, fans: this.fans, ...extra };
      for (let i = 0; i < n; i++) {
        for (let k = 0; k < 3; k++) out.nrm[i * 4 + k] = Math.round(this.nrm[i * 3 + k] * 127);
        out.nrm[i * 4 + 3] = this.group[i] || 0;
        out.uv[i * 2] = Math.round(Math.max(0, Math.min(1, this.uv[i * 2])) * 65535); out.uv[i * 2 + 1] = Math.round(Math.max(0, Math.min(1, this.uv[i * 2 + 1])) * 65535);
      }
      return out;
    }
  }

  /* ---------------- Furniture ---------------- */

  const TOWER = { w: 42, h: 42, d: 21, foot: 1.2 };

  function tower(b, tx, tz) {
    const { w, h, d, foot } = TOWER, t = 0.9;
    b.at(tx, foot, tz, () => {
      b.part("tower", () => {
        for (const [fx, fz] of [[2, 1.5], [w - 7, 1.5], [2, d - 4.5], [w - 7, d - 4.5]]) b.box(fx, fx + 5, -foot, 0.1, fz, fz + 3, { col: C.dark, r: 0.2 });
        b.box(0, w, 0, t, 0, d, { col: C.metal, r: 0.35, cell: 3 });
        b.box(0, w, h - t, h, 0, d, { col: C.metal, r: 0.35, cell: 3 });
        b.box(0, t, t, h - t, 0.4, d - 0.5, { col: C.inner, r: 0.1, cell: 2.4 });
        b.box(w - 1.5, w, t * 0.6, h - t * 0.6, 0, d, { col: C.metal, r: 0.35, cell: 3 });
        b.box(t, w - 1.5, t, h - t, 0.2, t, { col: C.inner, r: 0, cell: 1.6, skip: "-z+x-x+y-y" });
        b.box(t, w - 1.5, t, h - t, 0, 0.2, { col: C.metal, r: 0, cell: 6, skip: "+z+x-x+y-y" });
        // frame around the glass
        b.box(0, w, t, 1.9, d - 0.9, d - 0.05, { col: C.metal, r: 0.15 });
        b.box(0, 1.0, t, h - t, d - 0.9, d - 0.05, { col: C.metal, r: 0.15 });
        // cable slots in the tray
        for (const [x, y0, y1] of [[33.4, 24, 37], [33.4, 11, 20]]) b.box(x, x + 1.7, y0, y1, t, t + 0.12, { col: C.black, r: 0.05 });
      });

      // power supply cover with the drives and the watt meter in its front
      b.part("psu", () => {
        b.box(t, w - 1.5, t, 8.8, t, 18.2, { col: C.shroud, r: 0.35, cell: 1.8, skip: "-y-z" });
        for (let i = 0; i < 9; i++) b.box(3 + i * 1.1, 3.5 + i * 1.1, 8.75, 8.86, 4, 14, { col: C.dark, r: 0 });
      });
      b.part("meter", () => {
        b.box(27.6, 38.6, 2.4, 7.4, 18.1, 18.5, { col: C.black, r: 0.3 });
        b.patch([0, 1], [0, 1], (s, q) => ({ p: [28 + s * 10.2, 2.8 + q * 4.2, 18.55], n: [0, 0, 1] }), { col: C.black, kind: KIND.METER });
      });
      b.part("disks", () => {
        for (let i = 0; i < 4; i++) {
          const x = 3.2 + i * 6;
          b.box(x, x + 5.2, 2.2, 7.6, 18.1, 18.9, { col: C.dark, r: 0.3, index: i });
          b.patch([0, 1], [0, 1], (s, q) => ({ p: [x + 0.5 + s * 2.6, 4.9 + q * 2.2, 18.93], n: [0, 0, 1], u: s, v: q }), { col: C.white, kind: KIND.LABEL, index: 1 + i });
          b.box(x + 0.6, x + 4.6, 3.0, 3.7, 18.8, 19.05, { col: C.black, kind: KIND.DISK, index: i, r: 0.08, cell: 9 });
        }
      });

      b.part("board", () => {
        b.box(4, 32, 10.6, 40, t, 1.7, { col: C.pcb, kind: KIND.PCB, r: 0.1, cell: 1.5, skip: "-z" });
        b.box(4.2, 8.4, 25.5, 39.4, 1.7, 5.4, { col: C.sink, r: 0.4, cell: 2 });                            // cooler over the connectors
        for (let i = 0; i < 9; i++) b.box(9.6 + i * 1.25, 10.4 + i * 1.25, 37.7, 39.5, 1.7, 4.4, { col: C.sink, r: 0.12 });
        b.box(24, 30.6, 11.6, 16.4, 1.7, 2.7, { col: C.sink, r: 0.35 });
        b.box(10, 22.6, 22.9, 24.6, 1.7, 2.5, { col: C.sink, r: 0.25 });
        b.box(31.0, 32.0, 28, 34.4, 1.7, 3.4, { col: C.black, r: 0.1 });
        for (const [x, y] of [[9.2, 24], [22.4, 36.6], [23.0, 22.8], [9.2, 21]]) b.cyl("z", 1.7, 2.9, x, y, 0.42, { col: C.sink, seg: 10 });
      });

      // processor: a socket plate, the thread pillars come from cores() because their number depends on the PC
      b.part("cpu", () => {
        b.box(9.8, 22.0, 25.4, 37.0, 1.7, 3.6, { col: C.metal, r: 0.5, cell: 1.6 });
        b.box(10.6, 21.2, 26.2, 36.2, 3.5, 4.0, { col: C.black, r: 0.2, cell: 1.2 });
      });

      b.part("ram", () => {
        for (let i = 0; i < 4; i++) {
          const x = 23.9 + i * 1.75;
          b.box(x, x + 1.05, 24.8, 38.6, 1.7, 7.4, { col: C.shroud, r: 0.12, cell: 2.2 });
          b.box(x - 0.02, x + 1.07, 24.9, 38.5, 7.3, 8.1, { col: C.white, kind: KIND.RAM, index: i, r: 0.2, cell: 1.6 });
        }
      });

      b.part("gpu", () => {
        const y0 = 10.9, y1 = 22.6, z1 = 14.2;
        b.box(3.6, 36, y0, y1, 9.9, z1, { col: C.shroud, r: 0.9, cell: 1.5 });
        b.box(3.4, 35.6, y0 + 0.5, y1 - 0.5, 9.4, 9.95, { col: C.dark, r: 0.15 });
        [9.4, 19.8, 30.2].forEach((x, i) => {
          b.cyl("z", z1 - 0.1, z1 + 0.05, x, 16.6, 4.95, { col: C.black, seg: 40, bev: 0 });
          b.cyl("z", z1 - 0.2, z1 + 1.25, x, 16.6, 5.25, { col: C.metal, seg: 44, bev: 0.2, r0: 4.85 });
          b.fan("z", x, 16.6, z1 + 0.62, 4.74, { index: i, col: C.blade, blades: 11, depth: 1.0 });
        });
        for (const x of [14.6, 25.0]) for (const s of [-1, 1]) b.box(x - 0.5, x + 0.5, 16.6 + s * 4.6 - 0.45, 16.6 + s * 4.6 + 0.45, z1 - 0.05, z1 + 0.25, { col: C.dark, r: 0.1 });
        b.box(6, 24, y1 - 0.1, y1 + 0.62, 11.9, 13.4, { col: C.white, kind: KIND.VRAM, r: 0.18, cell: 1.5 });
        b.patch([0, 1], [0, 1], (s, q) => ({ p: [25.2 + s * 9.6, y1 + 0.06, 13.9 - q * 3.4], n: [0, 1, 0] }), { col: C.dark, kind: KIND.LABEL, index: 0 });
      });

      b.part("intake", () => {
        [[10.2, 24.0], [24.8, 38.6]].forEach(([y0, y1], i) => {
          const y = (y0 + y1) / 2;
          b.box(37.6, 40.4, y0, y1, 3.2, 17.0, { col: C.inner, r: 0.5, cell: 2.4 });
          b.cyl("x", 37.3, 37.75, y, 10.1, 6.5, { col: C.black, seg: 36, bev: 0.1 });
          b.fan("x", 37.35, y, 10.1, 6.1, { index: 3 + i, col: C.blade, blades: 9, depth: 0.7 });
        });
      });
      b.part("exhaust", () => {
        b.box(1.0, 3.5, 26, 38.6, 5.6, 18.2, { col: C.inner, r: 0.5, cell: 2.4 });
        b.cyl("x", 3.4, 3.75, 32.3, 11.9, 5.9, { col: C.black, seg: 36, bev: 0.1 });
        b.fan("x", 3.75, 32.3, 11.9, 5.5, { index: 5, col: C.blade, blades: 9, depth: 0.7 });
      });

      // light bars: top edge and front edge inside the case. They are the lamps of the bake (channel L).
      b.box(2.4, 38.8, h - t - 0.75, h - t - 0.1, 16.6, 17.5, { col: C.white, kind: KIND.STRIP, index: 0, r: 0.15, cell: 3 });
      b.box(36.4, 37.2, 9.6, 39.6, 17.4, 18.2, { col: C.white, kind: KIND.STRIP, index: 1, r: 0.15, cell: 3 });

      b.tube([[27, 23, 12.6], [28.5, 26.5, 13.5], [31.5, 27.4, 10], [34.2, 26, 3], [34.3, 25, 0.8]], 0.42, { col: C.cable, steps: 26 });
      b.tube([[29, 23, 12.2], [30.6, 25.4, 13], [32.8, 26, 9.6], [34.2, 24.8, 3], [34.3, 24.2, 0.8]], 0.42, { col: C.cable, steps: 26 });
      b.tube([[31.6, 31, 3.2], [32.8, 31.4, 5.4], [34, 31, 4], [34.3, 30.4, 0.8]], 0.7, { col: C.cable, steps: 18, flat: 0.55 });

      b.part("button", () => {
        b.cyl("y", h - 0.05, h + 0.25, 13.6, 37.4, 1.75, { col: C.dark, seg: 32, bev: 0.08 });
        b.cyl("y", h + 0.1, h + 0.62, 13.6, 37.4, 1.4, { col: C.white, kind: KIND.POWER, seg: 32, bev: 0.18 });
        b.box(33.4, 35.2, h - 0.02, h + 0.06, 13.0, 13.7, { col: C.black, r: 0 });
        b.box(30.9, 32.7, h - 0.02, h + 0.06, 13.0, 13.7, { col: C.black, r: 0 });
      });
    });
    return { x: tx, y: foot, z: tz, w, h, d };
  }

  function monitor(b, cx, y0, w, h, z, stand) {
    const x0 = cx - w / 2, x1 = cx + w / 2, y1 = y0 + h, bz = 0.75;
    b.part("screen", () => {
      b.box(x0, x1, y0, y1, z - 2.2, z, { col: C.bezel, r: 0.55, cell: 4 });
      b.patch([0, 1], [0, 1], (s, t) => ({ p: [x0 + bz + s * (w - 2 * bz), y0 + bz + 0.35 + t * (h - 2 * bz - 0.35), z + 0.03], n: [0, 0, 1] }), { col: C.black, kind: KIND.SCREEN });
    });
    if (stand) {
      b.box(cx - 3.2, cx + 3.2, 0.6, y0 + h * 0.55, z - 5.0, z - 3.2, { col: C.stand, r: 0.5, cell: 3 });
      b.box(cx - 4.5, cx + 4.5, y0 + h * 0.3, y0 + h * 0.65, z - 3.5, z - 2.1, { col: C.dark, r: 0.4 });
      b.box(cx - 15, cx + 15, 0, 0.9, z - 9, z + 8, { col: C.stand, r: 0.4, cell: 3 });
    } else {
      b.box(cx - 4, cx + 4, y0 + h * 0.35, y0 + h * 0.65, WALL_Z, z - 2.1, { col: C.stand, r: 0.4, cell: 4 });
    }
    return { x0: x0 + bz, x1: x1 - bz, y0: y0 + bz + 0.35, y1: y1 - bz, z: z + 0.03 };
  }

  const ROWS = [[1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 2], [1.5, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1.5], [1.75, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 2.25],
    [2.25, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 2.75], [1.25, 1.25, 1.25, 6.25, 1.25, 1.25, 1.25, 1.25]];
  function keyboard(b, cx, cz) {
    b.part("keys", () => {
      const u = 2.0, W = 15 * u, D = 5 * u, x0 = cx - W / 2, z0 = cz - D / 2, base = 0.35;
      b.box(x0 - 0.9, x0 + W + 0.9, base, base + 1.2, z0 - 0.9, z0 + D + 0.9, { col: C.keyCase, r: 0.4, cell: 3 });
      ROWS.forEach((row, r) => {
        let x = x0;
        row.forEach((k, i) => {
          const edge = i === 0 || i === row.length - 1 || (r === 4 && i !== 3), col = (r === 0 && i === 0) || (r === 2 && i === row.length - 1) ? C.keyWarm : edge ? C.keyDark : C.key;
          b.box(x + 0.12, x + k * u - 0.12, base + 1.1, base + 2.0, z0 + r * u + 0.12, z0 + (r + 1) * u - 0.12, { col, r: 0.22, cell: 20, skip: "-y" });
          x += k * u;
        });
      });
    });
  }

  function mouse(b, cx, cz) {
    b.part("mouse", () => {
      const S = [], T = [];
      for (let i = 0; i <= 24; i++) S.push(i / 24);
      for (let i = 0; i <= 8; i++) T.push(i / 8);
      const rx = 3.1, ry = 2.15, rz = 5.4;
      b.patch(S, T, (s, t) => {
        const a = s * Math.PI * 2, e = t * Math.PI / 2, ce = Math.pow(Math.cos(e), 0.62), se = Math.sin(e);
        const p = [cx + Math.cos(a) * ce * rx, 0.35 + se * ry * (0.94 - 0.12 * Math.sin(a)), cz + Math.sin(a) * ce * rz];
        const n = [Math.cos(a) * Math.cos(e) / rx, se / ry, Math.sin(a) * Math.cos(e) / rz], l = Math.hypot(...n);
        return { p, n: n.map(v => v / l) };
      }, { col: C.mouse }, true);
      b.box(cx - 0.32, cx + 0.32, 1.4, 2.12, cz - 4.2, cz - 2.6, { col: C.dark, r: 0.25 });
          });
  }

  function headset(b, cx, cz, s) {
    b.part("headset", () => {
      b.cyl("y", 0, 0.7, cz, cx, 4.6 * s, { col: C.birch, seg: 36, bev: 0.2 });
      b.cyl("y", 0.6, 21.5 * s, cz, cx, 0.55, { col: C.stand, seg: 14, cell: 3 });
      b.box(cx - 3.4 * s, cx + 3.4 * s, 20.6 * s, 21.9 * s, cz - 1.6, cz + 1.6, { col: C.birch, r: 0.5 });
      const R = 7.7 * s, cy = 15.6 * s, arc = [];
      for (let i = 0; i <= 14; i++) { const a = Math.PI * (-0.06 + 1.12 * i / 14); arc.push([cx + Math.cos(a) * R, cy + Math.sin(a) * R * 1.0, cz]); }
      b.tube(arc, 0.62, { col: C.dark, steps: 40, seg: 10, flat: 2.1, up: [0, 0, 1], caps: true });
      const pad = arc.slice(4, 11).map(p => [cx + (p[0] - cx) * 0.93, cy + (p[1] - cy) * 0.93, cz]);
      b.tube(pad, 0.6, { col: C.cushion, steps: 22, seg: 10, flat: 2.2, up: [0, 0, 1], caps: true });
      for (const sd of [-1, 1]) {
        const x = cx + sd * R * 0.985, y = cy - 3.2 * s;
        const a0 = Math.min(x - sd * 0.4, x + sd * 2.0), a1 = Math.max(x - sd * 0.4, x + sd * 2.0), c0 = Math.min(x - sd * 0.3, x - sd * 2.3), c1 = Math.max(x - sd * 0.3, x - sd * 2.3);
        b.cyl("x", a0, a1, y, cz, 4.3 * s, { col: C.cup, seg: 32, bev: 0.7 });
        b.cyl("x", c0, c1, y, cz, 4.0 * s, { col: C.cushion, seg: 32, bev: 0.7 });
      }
    });
  }

  function picture(b, cx, cy, w, h) {
    b.part("picture", () => {
      const z = WALL_Z, f = 1.1;
      b.box(cx - w / 2, cx + w / 2, cy + h / 2 - f, cy + h / 2, z, z + 1.6, { col: C.birch, kind: KIND.BIRCH, r: 0.2, cell: 4 });
      b.box(cx - w / 2, cx + w / 2, cy - h / 2, cy - h / 2 + f, z, z + 1.6, { col: C.birch, kind: KIND.BIRCH, r: 0.2, cell: 4 });
      b.box(cx - w / 2, cx - w / 2 + f, cy - h / 2 + f, cy + h / 2 - f, z, z + 1.6, { col: C.birch, kind: KIND.BIRCH, r: 0.2, cell: 4 });
      b.box(cx + w / 2 - f, cx + w / 2, cy - h / 2 + f, cy + h / 2 - f, z, z + 1.6, { col: C.birch, kind: KIND.BIRCH, r: 0.2, cell: 4 });
      const x0 = cx - w / 2 + f, x1 = cx + w / 2 - f, y0 = cy - h / 2 + f, y1 = cy + h / 2 - f, m = 1.7;
      b.patch([0, 0.2, 0.4, 0.6, 0.8, 1], [0, 0.25, 0.5, 0.75, 1], (s, t) => ({ p: [x0 + s * (x1 - x0), y0 + t * (y1 - y0), z + 0.5], n: [0, 0, 1] }), { col: C.paper });
      b.patch([0, 0.25, 0.5, 0.75, 1], [0, 0.25, 0.5, 0.75, 1], (s, t) => ({ p: [x0 + m + s * (x1 - x0 - 2 * m), y0 + m + t * (y1 - y0 - 2 * m), z + 0.56], n: [0, 0, 1] }), { col: C.white, kind: KIND.PICTURE });
    });
    return { x0: cx - w / 2, x1: cx + w / 2, y0: cy - h / 2, y1: cy + h / 2 };
  }

  function clock(b, cx, cy, R) {
    b.part("clock", () => {
      const z = WALL_Z;
      b.cyl("z", z, z + 2.0, cx, cy, R, { col: C.birch, seg: 56, bev: 0.35 });
      b.cyl("z", z + 1.9, z + 2.06, cx, cy, R - 0.7, { col: C.paper, seg: 56, bev: 0.02 });
      for (let i = 0; i < 12; i++) {
        const a = i / 12 * Math.PI * 2, big = i % 3 === 0, r1 = R - 1.2, r0 = r1 - (big ? 1.5 : 0.8), w = big ? 0.24 : 0.12, s = Math.sin(a), c = Math.cos(a);
        const q = (r, k) => [cx + s * r + c * k, cy + c * r - s * k, z + 2.1];
        const base = b.count;
        for (const p of [q(r0, -w), q(r0, w), q(r1, -w), q(r1, w)]) b.vert(p, [0, 0, 1], C.dark, KIND.PLAIN, 0, 0, 0);
        b.idx.push(base, base + 1, base + 2, base + 1, base + 3, base + 2);
      }
      b.box(cx - 0.3, cx + 0.3, cy - 0.9, cy + R * 0.5, z + 2.2, z + 2.4, { col: C.dark, kind: KIND.CLOCK, index: 0, r: 0.05, cell: 20 });
      b.box(cx - 0.2, cx + 0.2, cy - 1.1, cy + R * 0.76, z + 2.45, z + 2.6, { col: C.dark, kind: KIND.CLOCK, index: 1, r: 0.05, cell: 20 });
      b.cyl("z", z + 2.2, z + 2.8, cx, cy, 0.45, { col: C.keyWarm, seg: 16, bev: 0.05 });
    });
    return { x: cx, y: cy };
  }

  /* ---------------- Layouts ---------------- */
  // "tall" for phones (monitor on the wall above the PC), "wide" for tablets and desktops (side by side)
  const LAYOUTS = {
    tall: { eye: [0, 43, 196], view: { x: 0, w: 72, h: 77 }, tower: [-7.5, -13], screen: [0, 45.4, 66, 38.2, -15, false], keys: [-13, 22], mouse: [13, 22.5], headset: [-22.5, -17, 0.98],
      pad: [-32, 19, 14, 30], picture: [-22.4, 34.6, 17.5, 13.4], clock: null },
    wide: { eye: [3, 37, 225], view: { x: 3, w: 142, h: 54 }, tower: [18, -13], screen: [-33, 11.5, 82, 35.6, -14, true], keys: [-42, 21], mouse: [-17, 21.5], headset: [73, -14, 1.08],
      pad: [-64, -8, 12, 30.5], picture: [70.5, 49.5, 24, 18], clock: [39, 50, 6] },
  };

  function build(name) {
    const L = LAYOUTS[name], b = new Builder();
    b.fans = [];
    const X = 230, tall = 150;
    // Wall and desk get their light from a texture (see LIGHTMAP); two triangles each are enough.
    b.patch([0, 1], [0, 1], (s, t) => ({ p: [-X + s * 2 * X, -3 + t * (tall + 3), WALL_Z], n: [0, 0, 1] }), { col: C.wall, kind: KIND.WALL });
    b.patch([0, 1], [0, 1], (s, t) => ({ p: [-X + s * 2 * X, 0, FRONT_Z - t * (FRONT_Z - WALL_Z)], n: [0, 1, 0] }), { col: C.desk, kind: KIND.DESK });
    b.box(-X, X, -3, 0, FRONT_Z - 0.01, FRONT_Z + 0.4, { col: C.birch, kind: KIND.BIRCH, r: 0, cell: 500, skip: "-z+x-x-y" });

    const screen = monitor(b, ...L.screen);
    const tw = tower(b, ...L.tower);
    b.box(L.pad[0], L.pad[1], 0, 0.35, L.pad[2], L.pad[3], { col: C.felt, kind: KIND.FELT, r: 0.15, cell: 2.5, skip: "-y" });
    keyboard(b, ...L.keys);
    mouse(b, ...L.mouse);
    headset(b, ...L.headset);
    const pic = L.picture ? picture(b, ...L.picture) : null, clk = L.clock ? clock(b, ...L.clock) : null;
    // network cable: from the back of the PC over the desk to the left, out of the picture
    const back = tw.x + 0.5, path = name === "tall"
      ? [[back, 30, tw.z + 4], [back - 2.6, 29, tw.z + 3], [back - 3.6, 18, tw.z + 1.5], [back - 3.2, 5, tw.z + 1], [back - 7, 0.6, tw.z + 5], [back - 18, 0.45, tw.z + 10], [back - 34, 0.45, tw.z + 7], [back - 60, 0.45, tw.z + 12]]
      : [[back, 30, tw.z + 4], [back - 2.8, 29, tw.z + 3], [back - 4, 16, tw.z + 1], [back - 4.4, 4, tw.z + 1], [back - 9, 0.6, tw.z + 5], [back - 22, 0.45, tw.z + 12], [back - 46, 0.45, tw.z + 4], [back - 76, 0.45, tw.z - 6], [back - 110, 0.45, tw.z - 2], [back - 190, 0.45, tw.z - 4]];
    b.part("cable", () => b.tube(path, 0.42, { col: C.keyWarm, kind: KIND.NET, steps: 90, seg: 8 }));
    b.parts.cable = { min: [back - 5.5, 0, tw.z - 1], max: [back + 0.5, 31, tw.z + 6] };        // only the piece next to the PC can be tapped

    return b.done({ name, layout: L, screen, tower: tw, picture: pic, clock: clk, core: { x0: tw.x + 10.9, x1: tw.x + 20.9, y0: tw.y + 26.5, y1: tw.y + 35.9, z: tw.z + 4.0 },
      glass: { x0: tw.x + 1.0, x1: tw.x + tw.w - 1.4, y0: tw.y + 1.9, y1: tw.y + tw.h - 0.9, z: tw.z + tw.d - 0.3 } });
  }

  // One pillar per CPU thread on the socket plate. Built at runtime, the bake does not know how many there are.
  function cores(mesh, n) {
    const b = new Builder(), { x0, x1, y0, y1, z } = mesh.core, W = x1 - x0, H = y1 - y0;
    b.fans = [];
    let cols = Math.max(1, Math.round(Math.sqrt(n * W / H)));
    while (cols > 1 && n % cols && cols * (Math.ceil(n / cols) - 1) >= n) cols--;
    const rows = Math.ceil(n / cols), pw = W / cols, ph = H / rows, gap = Math.min(pw, ph) * 0.16;
    for (let i = 0; i < n; i++) {
      const c = i % cols, r = Math.floor(i / cols), x = x0 + c * pw, y = y1 - (r + 1) * ph;
      b.box(x + gap / 2, x + pw - gap / 2, y + gap / 2, y + ph - gap / 2, z - 0.4, z + 0.35, { col: C.white, kind: KIND.CORE, index: i, r: Math.min(0.22, gap), cell: 20, skip: "-z" });
    }
    b.group = new Array(b.count).fill(GROUP.cpu);
    return b.done({});
  }

  // Area covered by the light textures of wall and desk, texels per centimetre
  const LIGHTMAP = { x0: -120, x1: 120, wallH: 100, wall: 1.6, desk: 2.4 };

  root.PccRoomMesh = { KIND, HOT, C, WALL_Z, FRONT_Z, LAYOUTS, LIGHTMAP, TOWER, build, cores };
})(typeof globalThis !== "undefined" ? globalThis : window);
