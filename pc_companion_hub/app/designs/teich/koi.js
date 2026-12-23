"use strict";
// How koi move: each one steers with its head, the spine follows and the tail beats. Pure motion, no drawing and no page in here.
// A koi: {id, load 0..1, len, want, kind, seed, deep, spine, …}; the pond tells them where water is, where food lies and what frightens them.
(function (root) {
  const N = root.PccWater ? root.PccWater.SPINE : 14, TAU = Math.PI * 2, clamp = (x, a, b) => Math.max(a, Math.min(b, x));
  const turn = (a, b) => { let d = (b - a) % TAU; if (d > Math.PI) d -= TAU; if (d < -Math.PI) d += TAU; return d; };
  const seedOf = text => { let h = 2166136261; for (const c of text) h = Math.imul(h ^ c.charCodeAt(0), 16777619); h ^= h >>> 15; h = Math.imul(h, 2246822507); h ^= h >>> 13; h = Math.imul(h, 3266489909); h ^= h >>> 16; return (h >>> 0) / 4294967296; };       // the same program always gets the same koi

  class School {
    constructor() { this.koi = []; this.food = []; this.area = { x: 0, y: 0, w: 1, h: 1 }; this.pads = []; this.pointer = null; this.scare = null; this.cold = 0; }

    // Somewhere to go: the freest of a few places, so the koi spend their time in open water and not below the pads
    aim(k) {
      const A = this.area; let best = -1e9; k.until = k.wander + 5 + 7 * Math.random();
      for (let i = 0; i < 5; i++) { const x = A.x + A.w * (.08 + .84 * Math.random()), y = A.y + A.h * (.08 + .84 * Math.random()), free = Math.min(120, ...this.pads.map(p => Math.hypot(p.x - x, p.y - y) - p.r)), far = Math.min(160, Math.hypot(x - k.x, y - k.y)); if (free + far > best) { best = free + far; k.to = [x, y]; } }
    }

    add(id, len, load, inside) {
      const r = seedOf(id), A = this.area, side = Math.floor(r * 97) % 2, x = inside ? A.x + A.w * (.15 + .7 * seedOf(id + "x")) : side ? A.x - len : A.x + A.w * (.2 + .6 * seedOf(id + "x")), y = inside ? A.y + A.h * (.15 + .7 * seedOf(id + "y")) : side ? A.y + A.h * (.25 + .5 * seedOf(id + "y")) : A.y - len;
      const angle = inside ? seedOf(id + "a") * TAU : side ? 0 : Math.PI / 2, used = this.koi.map(k => k.kind); let kind = Math.floor(seedOf(id + "k") * 8); while (used.length < 8 && used.includes(kind)) kind = (kind + 1) % 8;              // as many patterns as possible
      const k = { id, x, y, angle, want: angle, speed: 20, phase: r * TAU, len: inside ? len : len * .9, goal: len, load, seed: r * 9.7 + .3, kind, deep: inside ? .92 : .3, layer: .12 + .45 * seedOf(id + "d"), flap: 0, wander: r * 50, burst: r * 3, away: false, nodes: [], spine: new Float32Array(N * 2) };
      for (let i = 0; i < N; i++) k.nodes.push([x - Math.cos(angle) * i * len * 1.25 / (N - 1), y - Math.sin(angle) * i * len * 1.25 / (N - 1)]);
      this.koi.push(k); return k;
    }
    get(id) { return this.koi.find(k => k.id === id); }
    // leaves the pond at the nearer edge and is gone
    leave(id) { const k = this.get(id); if (k) k.away = true; }

    step(dt, t) {
      const A = this.area, cold = this.cold;
      for (const k of this.koi) {
        k.len += (k.goal - k.len) * Math.min(1, dt * .8);
        // steering: a slow wish of its own, away from the edge, away from others, towards food or a finger
        k.wander += dt; if (!k.to || k.wander > k.until || Math.hypot(k.to[0] - k.x, k.to[1] - k.y) < k.len * .5) this.aim(k);
        const tx = k.to[0] - k.x, ty = k.to[1] - k.y, td = Math.hypot(tx, ty) || 1; let ax = Math.cos(k.angle) + .85 * tx / td + .45 * Math.cos(k.wander * .53 + k.seed * 5), ay = Math.sin(k.angle) + .85 * ty / td + .45 * Math.sin(k.wander * .41 + k.seed * 9), haste = 0;
        const m = Math.min(A.w, A.h) * .22 + k.len * .25, push = d => { const q = clamp(1 - d / m, 0, 1.6); return q * q * 5; };
        if (k.away) { const left = k.x - A.x < A.w * .6; ax += left ? -6 : 0; ay += left ? 0 : -6; haste = .5; }
        else { ax += push(k.x - A.x) - push(A.x + A.w - k.x); ay += push(k.y - A.y) - push(A.y + A.h - k.y); }
        const lost = Math.max(A.x - k.x, k.x - A.x - A.w, A.y - k.y, k.y - A.y - A.h, 0); if (lost && !k.away) haste = Math.min(2.4, lost / 60);                    // the pond has moved on: catch up
        for (const o of this.koi) { if (o === k) continue; const dx = k.x - o.x, dy = k.y - o.y, d = Math.hypot(dx, dy) || 1, reach = (k.len + o.len) * .42; if (d < reach) { const q = (1 - d / reach) * 1.9; ax += dx / d * q; ay += dy / d * q; } }
        for (const p of this.pads) { const dx = k.x - p.x, dy = k.y - p.y, d = Math.hypot(dx, dy) || 1, q = clamp(1.25 - d / p.r, 0, 1) * .8; ax += dx / d * q; ay += dy / d * q; }
        let best = null, bd = 520; for (const f of this.food) { const d = Math.hypot(f.x - k.x, f.y - k.y) * (1 + .25 * seedOf(k.id + f.n)); if (d < bd) { bd = d; best = f; } }
        if (best && !k.away) { ax += (best.x - k.x) / bd * 7; ay += (best.y - k.y) / bd * 7; haste = clamp(bd / 90, .25, 1.3); if (bd < k.len * .10 + 7) { best.eaten = true; k.gulp = 1; } }
        else if (this.pointer && !k.away) { const dx = this.pointer.x - k.x, dy = this.pointer.y - k.y, d = Math.hypot(dx, dy) || 1; if (d < 240 && d > k.len * .5) { ax += dx / d * .9; ay += dy / d * .9; } }
        if (this.scare) { const dx = k.x - this.scare.x, dy = k.y - this.scare.y, d = Math.hypot(dx, dy) || 1, p = clamp(1 - d / this.scare.r, 0, 1) * this.scare.power; if (p > .02) { ax += dx / d * 9 * p; ay += dy / d * 9 * p; haste = Math.max(haste, 2.2 * p); } }
        k.want = Math.atan2(ay, ax);
        // swim: strokes and gliding; busy programs swim faster
        k.burst += dt * (.55 + k.load * .9); const stroke = .62 + .38 * Math.sin(k.burst * 2.1 + k.seed), pace = (15 + 46 * k.load * stroke + 9 * stroke + haste * 95) * (.75 + k.len / 420) * (1 - cold * .93) * (k.held ? .45 : 1);
        k.speed += (pace - k.speed) * Math.min(1, dt * (pace > k.speed ? 2.6 : .9));
        const d = turn(k.angle, k.want), agile = (1.0 + k.speed / 80) * (1 - cold * .9); k.angle += clamp(d * 1.8, -agile, agile) * dt;
        k.x += Math.cos(k.angle) * k.speed * dt; k.y += Math.sin(k.angle) * k.speed * dt; k.phase += dt * (1.5 + k.speed * .105 * 150 / (k.len + 50)) * (1 - cold * .85);
        k.gulp = Math.max(0, (k.gulp || 0) - dt * 2);
        const depth = k.held ? .03 : k.away ? .6 : haste > .2 && best ? .02 : k.layer * (1 - .45 * k.load) + .10 * Math.sin(k.wander * .4 + k.seed); k.deep += (clamp(depth + cold * .42, 0, .92) - k.deep) * Math.min(1, dt * 1.2);
        k.flap = Math.sin(k.phase * .55) * .5 + clamp(d, -1, 1) * .5 + (k.speed < 24 ? .35 * Math.sin(t * 1.7 + k.seed) : 0);
        // the spine follows the head like a rope that does not like to bend
        const gap = k.len * 1.25 / (N - 1), n = k.nodes; n[0][0] = k.x; n[0][1] = k.y; let pa = k.angle + Math.PI;
        for (let i = 1; i < N; i++) { let a = Math.atan2(n[i][1] - n[i - 1][1], n[i][0] - n[i - 1][0]); const b = turn(pa, a), lim = i < 3 ? .10 : .34; a = pa + clamp(b, -lim, lim); n[i][0] = n[i - 1][0] + Math.cos(a) * gap; n[i][1] = n[i - 1][1] + Math.sin(a) * gap; pa = a; }
        const beat = clamp(.35 + k.speed / 110, .3, 1.15);
        for (let i = 0; i < N; i++) { const u = i / (N - 1), a = i ? Math.atan2(n[i][1] - n[i - 1][1], n[i][0] - n[i - 1][0]) : k.angle + Math.PI, off = Math.sin(k.phase - u * 5.2) * k.len * (.006 + .066 * u * u) * beat; k.spine[2 * i] = n[i][0] - Math.sin(a) * off; k.spine[2 * i + 1] = n[i][1] + Math.cos(a) * off; }
      }
      this.koi = this.koi.filter(k => !(k.away && (k.x < A.x - k.len || k.y < A.y - k.len || k.x > A.x + A.w + k.len || k.y > A.y + A.h + k.len)));
      this.koi.sort((a, b) => b.deep - a.deep);
      for (const f of this.food) f.age += dt; this.food = this.food.filter(f => !f.eaten && f.age < 14);
      if (this.scare) { this.scare.power -= dt * 1.6; if (this.scare.power <= 0) this.scare = null; }
    }
    // koi under a point, with some room for a finger
    hit(x, y, room) { let best = null, bd = 1e9; for (const k of this.koi) for (let i = 0; i < N - 2; i++) { const d = Math.hypot(k.spine[2 * i] - x, k.spine[2 * i + 1] - y) - k.len * .10; if (d < room && d < bd) { bd = d; best = k; } } return best; }
  }
  root.PccKoi = { School, seedOf };
})(typeof globalThis !== "undefined" ? globalThis : window);
