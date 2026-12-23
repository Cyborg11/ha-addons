// Light bake for the room of the design Diorama (app/designs/diorama/room.js). Traces paths from every vertex of room-mesh.js and from every texel of
// the wall and desk light textures and stores how much light of four lamps arrives there, bounces included:
//   A = soft daylight from the window (front left), F = even fill light, S = the monitor picture, L = the light bars inside the case.
// The browser multiplies the four values with the current colours, so sun, screen and temperature can change without a new bake.
//
//   node dev/bake_room.mjs [samples] [threads]        writes room-tall.bin and room-wide.bin there (gzip)
//
// Run it again after every change to room-mesh.js; tests/test_frontend.py compares the vertex count.
import { Worker, isMainThread, parentPort, workerData } from "node:worker_threads";
import { readFileSync, writeFileSync } from "node:fs";
import { gzipSync } from "node:zlib";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";
import os from "node:os";
import vm from "node:vm";

const HERE = dirname(fileURLToPath(import.meta.url)), ROOM = join(HERE, "..", "app", "designs", "diorama");
vm.runInThisContext(readFileSync(join(ROOM, "room-mesh.js"), "utf8"));
const M = globalThis.PccRoomMesh, K = M.KIND;

/* ---- scene: triangles in a bounding volume tree ---- */
function scene(name) {
  const mesh = M.build(name), { pos, idx, kind, col } = mesh, tris = [];
  const lin = v => { v /= 255; return v <= 0.04045 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4); };
  for (let i = 0; i < idx.length; i += 3) {
    const [a, b, c] = [idx[i], idx[i + 1], idx[i + 2]], kd = kind[a * 2];
    if (kd === K.FAN || kd === K.CLOCK) continue;                          // these move
    const lum = 0.2126 * lin(col[a * 4]) + 0.7152 * lin(col[a * 4 + 1]) + 0.0722 * lin(col[a * 4 + 2]);
    tris.push([a * 3, b * 3, c * 3, kd === K.SCREEN ? 0.03 : lum]);
  }
  const n = tris.length, T = new Float32Array(n * 9), alb = new Float32Array(n), N = new Float32Array(n * 3), cen = new Float32Array(n * 3), order = new Uint32Array(n);
  tris.forEach(([a, b, c, l], i) => {
    for (let k = 0; k < 3; k++) { T[i * 9 + k] = pos[a + k]; T[i * 9 + 3 + k] = pos[b + k] - pos[a + k]; T[i * 9 + 6 + k] = pos[c + k] - pos[a + k]; cen[i * 3 + k] = (pos[a + k] + pos[b + k] + pos[c + k]) / 3; }
    alb[i] = l; order[i] = i;
    const [ax, ay, az, bx, by, bz] = T.subarray(i * 9 + 3, i * 9 + 9), nx = ay * bz - az * by, ny = az * bx - ax * bz, nz = ax * by - ay * bx, len = Math.hypot(nx, ny, nz) || 1;
    N[i * 3] = nx / len; N[i * 3 + 1] = ny / len; N[i * 3 + 2] = nz / len;
  });
  const nodes = [];                                                        // [x0,y0,z0,x1,y1,z1, left|first, count]
  (function split(first, count) {
    const me = nodes.length, b = [1e9, 1e9, 1e9, -1e9, -1e9, -1e9], cb = [1e9, 1e9, 1e9, -1e9, -1e9, -1e9];
    nodes.push(null);
    for (let i = first; i < first + count; i++) {
      const t = order[i];
      for (let k = 0; k < 3; k++) {
        const p = T[t * 9 + k], q = p + T[t * 9 + 3 + k], r = p + T[t * 9 + 6 + k];
        b[k] = Math.min(b[k], p, q, r); b[k + 3] = Math.max(b[k + 3], p, q, r);
        cb[k] = Math.min(cb[k], cen[t * 3 + k]); cb[k + 3] = Math.max(cb[k + 3], cen[t * 3 + k]);
      }
    }
    if (count > 4) {
      let ax = 0;
      for (let k = 1; k < 3; k++) if (cb[k + 3] - cb[k] > cb[ax + 3] - cb[ax]) ax = k;
      const part = Array.from(order.subarray(first, first + count)).sort((p, q) => cen[p * 3 + ax] - cen[q * 3 + ax]);
      order.set(part, first);
      const half = count >> 1;
      if (cb[ax + 3] > cb[ax]) { split(first, half); const right = nodes.length; split(first + half, count - half); nodes[me] = [...b, right, 0]; return me; }
    }
    nodes[me] = [...b, first, count];
    return me;
  })(0, n);
  return { mesh, T, N, alb, order, nodes: Float32Array.from(nodes.flat()) };
}

function tracer(S) {
  const { T, order, nodes } = S, stack = new Int32Array(128);
  // Nearest hit (any = false) or any hit closer than tmax. Returns the triangle or -1; the distance is in trace.t
  function trace(ox, oy, oz, dx, dy, dz, tmax, any) {
    const ix = 1 / dx, iy = 1 / dy, iz = 1 / dz;
    let sp = 0, best = -1, node = 0;
    for (;;) {
      const o = node * 8;
      const x0 = (nodes[o] - ox) * ix, x1 = (nodes[o + 3] - ox) * ix, y0 = (nodes[o + 1] - oy) * iy, y1 = (nodes[o + 4] - oy) * iy, z0 = (nodes[o + 2] - oz) * iz, z1 = (nodes[o + 5] - oz) * iz;
      const near = Math.max(Math.min(x0, x1), Math.min(y0, y1), Math.min(z0, z1)), far = Math.min(Math.max(x0, x1), Math.max(y0, y1), Math.max(z0, z1));
      if (far >= Math.max(near, 0) && near < tmax) {
        const cnt = nodes[o + 7];
        if (cnt > 0) {
          for (let i = nodes[o + 6], e = i + cnt; i < e; i++) {
            const t = order[i] * 9, e1x = T[t + 3], e1y = T[t + 4], e1z = T[t + 5], e2x = T[t + 6], e2y = T[t + 7], e2z = T[t + 8];
            const px = dy * e2z - dz * e2y, py = dz * e2x - dx * e2z, pz = dx * e2y - dy * e2x, det = e1x * px + e1y * py + e1z * pz;
            if (det > -1e-9 && det < 1e-9) continue;
            const inv = 1 / det, sx = ox - T[t], sy = oy - T[t + 1], sz = oz - T[t + 2], u = (sx * px + sy * py + sz * pz) * inv;
            if (u < 0 || u > 1) continue;
            const qx = sy * e1z - sz * e1y, qy = sz * e1x - sx * e1z, qz = sx * e1y - sy * e1x, v = (dx * qx + dy * qy + dz * qz) * inv;
            if (v < 0 || u + v > 1) continue;
            const h = (e2x * qx + e2y * qy + e2z * qz) * inv;
            if (h > 1e-3 && h < tmax) { if (any) return 1; tmax = h; best = order[i]; }
          }
        } else { stack[sp++] = nodes[o + 6]; node = node + 1; continue; }
      }
      if (!sp) break;
      node = stack[--sp];
    }
    trace.t = tmax;
    return best;
  }
  return trace;
}

/* ---- lamps ---- */
const DIR_A = (v => v.map(x => x / Math.hypot(...v)))([-0.62, 0.56, 0.62]);
const envA = (x, y, z) => { const c = x * DIR_A[0] + y * DIR_A[1] + z * DIR_A[2]; return c > 0 ? 1.273 * Math.pow(c, 6) : 0; };
const envF = (x, y, z) => (y < -0.05 ? 0.12 : 1) * (z > -0.2 ? 1 : 0.55) / Math.PI;

function lamps(mesh) {
  const s = mesh.screen, t = mesh.tower;
  return { screen: s,
    bars: [{ a: [t.x + 2.6, t.y + t.h - 1.75, t.z + 17], b: [t.x + 38.6, t.y + t.h - 1.75, t.z + 17], n: [0, -0.9, -0.42] },
      { a: [t.x + 36.2, t.y + 9.8, t.z + 17.6], b: [t.x + 36.2, t.y + 39.4, t.z + 17.6], n: [-0.9, 0, -0.42] }] };
}

function shade(S, trace, lamp, rnd) {
  const out = new Float64Array(4), s = lamp.screen, area = (s.x1 - s.x0) * (s.y1 - s.y0);
  // light straight from the lamps S and L at a point
  function direct(px, py, pz, nx, ny, nz, k, w, acc) {
    for (let i = 0; i < k; i++) {
      const lx = s.x0 + (s.x1 - s.x0) * ((i + rnd()) / k), ly = s.y0 + (s.y1 - s.y0) * rnd(), lz = s.z + 0.03;
      let dx = lx - px, dy = ly - py, dz = lz - pz; const r2 = dx * dx + dy * dy + dz * dz, r = Math.sqrt(r2); dx /= r; dy /= r; dz /= r;
      const cr = dx * nx + dy * ny + dz * nz, cl = -dz;
      if (cr > 0 && cl > 0 && trace(px, py, pz, dx, dy, dz, r - 0.02, true) < 0) acc[2] += w * area * cr * cl / (Math.PI * Math.max(r2, 1)) / k;
    }
    for (const b of lamp.bars) {
      const len = Math.hypot(b.b[0] - b.a[0], b.b[1] - b.a[1], b.b[2] - b.a[2]), kk = Math.max(1, k >> 1);
      for (let i = 0; i < kk; i++) {
        const f = (i + rnd()) / kk;
        let dx = b.a[0] + (b.b[0] - b.a[0]) * f - px, dy = b.a[1] + (b.b[1] - b.a[1]) * f - py, dz = b.a[2] + (b.b[2] - b.a[2]) * f - pz;
        const r2 = dx * dx + dy * dy + dz * dz, r = Math.sqrt(r2); dx /= r; dy /= r; dz /= r;
        const cr = dx * nx + dy * ny + dz * nz, out2 = -(dx * b.n[0] + dy * b.n[1] + dz * b.n[2]), g = 0.35 + 0.65 * Math.max(0, out2);
        if (cr > 0 && trace(px, py, pz, dx, dy, dz, r - 0.5, true) < 0) acc[3] += w * len * 1.15 * cr * g / Math.max(r2, 2.5) / kk;
      }
    }
  }
  return function (px, py, pz, nx, ny, nz, samples) {
    out.fill(0);
    px += nx * 0.03; py += ny * 0.03; pz += nz * 0.03;
    direct(px, py, pz, nx, ny, nz, Math.max(16, samples >> 3), 1, out);
    const acc = new Float64Array(4), g1 = 0.7548776662466927, g2 = 0.5698402909980532, o1 = rnd(), o2 = rnd();
    for (let i = 0; i < samples; i++) {
      let x = px, y = py, z = pz, ax = nx, ay = ny, az = nz, w = 1;
      for (let depth = 0; depth < 5; depth++) {
        const u1 = depth ? rnd() : (o1 + i * g1) % 1, u2 = depth ? rnd() : (o2 + i * g2) % 1;
        const r = Math.sqrt(u1), ph = u2 * Math.PI * 2, sx = r * Math.cos(ph), sy = r * Math.sin(ph), sz = Math.sqrt(Math.max(0, 1 - u1));
        const sg = az >= 0 ? 1 : -1, a = -1 / (sg + az), b = ax * ay * a;                       // basis around the normal
        const dx = (1 + sg * ax * ax * a) * sx + b * sy + ax * sz, dy = sg * b * sx + (sg + ay * ay * a) * sy + ay * sz, dz = -sg * ax * sx - ay * sy + az * sz;
        const t = trace(x, y, z, dx, dy, dz, 1e6, false);
        if (t < 0) { acc[0] += w * Math.PI * envA(dx, dy, dz); acc[1] += w * Math.PI * envF(dx, dy, dz); break; }
        let mx = S.N[t * 3], my = S.N[t * 3 + 1], mz = S.N[t * 3 + 2];
        if (mx * dx + my * dy + mz * dz > 0) { mx = -mx; my = -my; mz = -mz; }
        w *= S.alb[t] * 0.95;
        if (w < 0.02) break;
        x += dx * trace.t + mx * 0.03; y += dy * trace.t + my * 0.03; z += dz * trace.t + mz * 0.03;
        ax = mx; ay = my; az = mz;
        direct(x, y, z, ax, ay, az, 1, w, acc);
      }
    }
    for (let k = 0; k < 4; k++) out[k] += acc[k] / samples;
    return out;
  };
}

const rng = seed => () => { seed |= 0; seed = seed + 0x6D2B79F5 | 0; let t = Math.imul(seed ^ seed >>> 15, 1 | seed); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; };

/* ---- points to light: vertices, then wall texels, then desk texels ---- */
function points(mesh) {
  const L = M.LIGHTMAP, wall = [Math.round((L.x1 - L.x0) * L.wall), Math.round(L.wallH * L.wall)], desk = [Math.round((L.x1 - L.x0) * L.desk), Math.round((M.FRONT_Z - M.WALL_Z) * L.desk)];
  const nv = mesh.count, total = nv + wall[0] * wall[1] + desk[0] * desk[1];
  const get = i => {
    if (i < nv) return [mesh.pos[i * 3], mesh.pos[i * 3 + 1], mesh.pos[i * 3 + 2], mesh.nrm[i * 4] / 127, mesh.nrm[i * 4 + 1] / 127, mesh.nrm[i * 4 + 2] / 127];
    i -= nv;
    if (i < wall[0] * wall[1]) return [L.x0 + (i % wall[0] + 0.5) / L.wall, (Math.floor(i / wall[0]) + 0.5) / L.wall, M.WALL_Z, 0, 0, 1];
    i -= wall[0] * wall[1];
    return [L.x0 + (i % desk[0] + 0.5) / L.desk, 0, M.WALL_Z + (Math.floor(i / desk[0]) + 0.5) / L.desk, 0, 1, 0];
  };
  return { wall, desk, nv, total, get };
}

if (!isMainThread) {
  const { name, from, to, step, samples } = workerData, S = scene(name), P = points(S.mesh), trace = tracer(S), out = new Float32Array(Math.ceil((to - from) / step) * 4);
  const f = shade(S, trace, lamps(S.mesh), rng(from * 7919 + 17));
  for (let i = from, k = 0; i < to; i += step, k++) {
    const p = P.get(i), l = Math.hypot(p[3], p[4], p[5]) || 1;
    out.set(f(p[0], p[1], p[2], p[3] / l, p[4] / l, p[5] / l, i < P.nv ? samples : samples * 2), k * 4);
  }
  parentPort.postMessage(out, [out.buffer]);
} else {
  const samples = Number(process.argv[2]) || 256, threads = Number(process.argv[3]) || Math.max(1, os.cpus().length - 6);
  try { os.setPriority(10); } catch { /* not allowed: normal priority */ }
  for (const name of Object.keys(M.LAYOUTS)) {
    const t0 = Date.now(), mesh = M.build(name), P = points(mesh), light = new Float32Array(P.total * 4);
    await Promise.all(Array.from({ length: threads }, (_, w) => new Promise((res, rej) => {
      const job = new Worker(fileURLToPath(import.meta.url), { workerData: { name, from: w, to: P.total, step: threads, samples } });
      job.on("message", part => { for (let i = w, k = 0; i < P.total; i += threads, k++) for (let c = 0; c < 4; c++) light[i * 4 + c] = part[k * 4 + c]; res(); });
      job.on("error", rej);
    })));
    // store the square root in 8 bits, scaled by the 99.8th percentile of each channel
    const scale = [0, 1, 2, 3].map(c => { const v = []; for (let i = c; i < light.length; i += 4) v.push(light[i]); v.sort((a, b) => a - b); return Math.max(0.05, v[Math.floor(v.length * 0.998)]); });
    const head = Buffer.alloc(48), body = Buffer.alloc(P.total * 4);
    head.write("PCR2", 0, "latin1");
    [P.nv, ...P.wall, ...P.desk].forEach((v, i) => head.writeUInt32LE(v, 4 + i * 4));
    scale.forEach((v, i) => head.writeFloatLE(v, 24 + i * 4));
    // channel after channel, each value as difference to its left neighbour: compresses to less than half
    let at = 0, o = 0;
    for (const [w, h] of [[P.nv, 1], P.wall, P.desk]) for (let c = 0; c < 4; c++) for (let y = 0, k = o + c; y < h; y++) for (let x = 0, last = 0; x < w; x++, k += 4) {
      const v = Math.round(255 * Math.sqrt(Math.min(1, light[k] / scale[c])));
      body[at++] = (v - last) & 255; last = v;
      if (c === 3 && y === h - 1 && x === w - 1) o = k + 1;
    }
    const packed = gzipSync(Buffer.concat([head, body]), { level: 9 });
    writeFileSync(join(ROOM, `room-${name}.bin`), packed);
    console.log(`${name}: ${P.nv} vertices, ${mesh.idx.length / 3} triangles, wall ${P.wall}, desk ${P.desk}, scale ${scale.map(v => v.toFixed(2))}, ${(packed.length / 1024).toFixed(0)} KB, ${((Date.now() - t0) / 1000).toFixed(1)} s`);
  }
}
