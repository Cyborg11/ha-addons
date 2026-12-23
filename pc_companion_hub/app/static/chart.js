"use strict";
// Line charts of the component pages: one measure per chart, all charts of a page share the time axis and the crosshair.
// Data are plain points {t: unix seconds, key: value}; gaps (PC was off) stay gaps. Colours belong to the measure and come from the design:
// --chart-load, --chart-temp and --chart-alt (the second direction, upload); a series may name another one, --chart-load stands in for it.
(function () {
  const tone = (css, name) => css.getPropertyValue("--chart-" + name).trim() || css.getPropertyValue("--chart-load").trim() || "#c98f2b";
  const swatch = name => "var(--chart-" + name + ",var(--chart-load,#c98f2b))";
  const PAD = { l: 34, r: 10, t: 10, b: 22 };

  const clock = (t, withDay) => new Date(t * 1000).toLocaleString("de-DE", withDay ? { weekday: "short", hour: "2-digit", minute: "2-digit" } : { hour: "2-digit", minute: "2-digit" });

  class Chart {
    // o: {label, unit, digits, max, series: [{key, color, label}], format(value)}
    constructor(group, o) {
      this.group = group; this.o = o; this.points = []; this.at = null;
      this.el = mk("figure", null, "chart");
      const cap = mk("figcaption"), name = mk("span", o.label);
      this.read = mk("span", "", "cread");
      cap.append(name, this.read);
      this.cv = document.createElement("canvas");
      this.cv.setAttribute("role", "img");
      this.el.append(cap, this.cv);
      this.cv.addEventListener("pointermove", e => group.hover(this.timeAt(e)));
      this.cv.addEventListener("pointerdown", e => group.hover(this.timeAt(e)));
      this.cv.addEventListener("pointerleave", () => group.hover(null));
    }

    format(v, bare) { return v == null ? "–" : this.o.format ? this.o.format(v) : de(v, this.o.digits || 0) + (bare || !this.o.unit ? "" : " " + this.o.unit); }

    timeAt(e) {
      const r = this.cv.getBoundingClientRect(), f = (e.clientX - r.left - PAD.l) / Math.max(1, r.width - PAD.l - PAD.r);
      return this.t0 + Math.max(0, Math.min(1, f)) * (this.t1 - this.t0);
    }

    near(t) {
      let best = null, d = 1e18;
      for (const p of this.points) { const x = Math.abs(p.t - t); if (x < d) { d = x; best = p; } }
      return best && d <= Math.max(this.gap, (this.t1 - this.t0) / 60) ? best : null;
    }

    set(points, t0, t1, gap) { this.points = points; this.t0 = t0; this.t1 = t1; this.gap = gap; this.draw(); }

    draw() {
      const cv = this.cv, w = cv.clientWidth, h = cv.clientHeight, S = this.o.series;
      if (!w || !h || this.t1 === undefined) return;
      const dpr = Math.min(3, window.devicePixelRatio || 1);
      if (cv.width !== Math.round(w * dpr) || cv.height !== Math.round(h * dpr)) { cv.width = Math.round(w * dpr); cv.height = Math.round(h * dpr); }
      const c = cv.getContext("2d"), css = getComputedStyle(this.el), ink = css.getPropertyValue("--ink3").trim() || "#8a9990", line = css.getPropertyValue("--grid").trim() || "rgba(255,255,255,.08)", surface = css.getPropertyValue("--well").trim() || "#111";
      c.setTransform(dpr, 0, 0, dpr, 0, 0); c.clearRect(0, 0, w, h);
      const cw = w - PAD.l - PAD.r, ch = h - PAD.t - PAD.b, hours = (this.t1 - this.t0) / 3600;
      const vals = this.points.flatMap(p => S.map(s => p[s.key])).filter(v => v != null);
      const raw = Math.max(0, ...vals), step = this.o.max ? this.o.max / 2 : nice(raw * 1.12 / 2 || 1), top = this.o.max || step * 2;
      const X = t => PAD.l + cw * (t - this.t0) / Math.max(1, this.t1 - this.t0), Y = v => PAD.t + ch * (1 - Math.min(1, Math.max(0, v / top)));
      c.font = "12px " + (css.getPropertyValue("--text").trim() || "system-ui,sans-serif"); c.fillStyle = ink; c.strokeStyle = line; c.lineWidth = 1;
      c.textAlign = "right"; c.textBaseline = "middle";
      for (let i = 0; i <= 2; i++) { const y = Math.round(Y(step * i)) + .5; c.beginPath(); c.moveTo(PAD.l, y); c.lineTo(w - PAD.r, y); c.stroke(); c.fillText(this.o.axis ? this.o.axis(step * i) : de(step * i), PAD.l - 6, y); }
      // time labels: live = "vor 2 Min." and "jetzt", otherwise round times
      c.textBaseline = "alphabetic";
      if (hours < .1) { c.textAlign = "left"; c.fillText("vor 2 Min.", PAD.l, h - 5); c.textAlign = "right"; c.fillText("jetzt", w - PAD.r, h - 5); }
      else {
        const every = hours <= 1.2 ? .25 : hours <= 7 ? (cw < 420 ? 2 : 1) : hours <= 25 ? (cw < 420 ? 6 : 3) : 24, d = new Date(this.t0 * 1000);
        d.setMinutes(0, 0, 0); if (every >= 24) d.setHours(0);
        for (let t = d.getTime() / 1000; t <= this.t1; t += every * 3600) {
          if (t < this.t0 || (every < 24 && every >= 1 && new Date(t * 1000).getHours() % every)) continue;
          const x = X(t), text = every >= 24 ? new Date(t * 1000).toLocaleDateString("de-DE", { weekday: "short" }) : clock(t), half = c.measureText(text).width / 2;
          if (x - half < PAD.l - 4 || x + half > w - 2) continue;
          c.textAlign = "center"; c.fillText(text, x, h - 5);
        }
      }
      if (!vals.length) { c.textAlign = "center"; c.fillText(this.busy ? "Lade …" : "Keine Werte in diesem Zeitraum", PAD.l + cw / 2, PAD.t + ch / 2); this.say(null); return; }
      for (const s of S) {
        const runs = []; let run = null, prev = null;
        for (const p of this.points) {
          if (p[s.key] == null) continue;
          if (!run || p.t - prev > this.gap) runs.push(run = []);
          run.push([X(p.t), Y(p[s.key])]); prev = p.t;
        }
        const col = tone(css, s.color);
        for (const r of runs) {
          c.beginPath(); r.forEach(([x, y], i) => (i ? c.lineTo(x, y) : c.moveTo(x, y)));
          if (r.length === 1) c.lineTo(r[0][0] + 1.5, r[0][1]);
          c.strokeStyle = col; c.lineWidth = 2; c.lineJoin = c.lineCap = "round"; c.stroke();
          if (S.length === 1) { c.lineTo(r[r.length - 1][0], PAD.t + ch); c.lineTo(r[0][0], PAD.t + ch); c.closePath(); c.globalAlpha = .13; c.fillStyle = col; c.fill(); c.globalAlpha = 1; }
        }
      }
      const p = this.at != null ? this.near(this.at) : null;
      if (this.at != null) {
        const x = Math.round(X(p ? p.t : this.at)) + .5;
        c.strokeStyle = ink; c.lineWidth = 1; c.beginPath(); c.moveTo(x, PAD.t); c.lineTo(x, PAD.t + ch); c.stroke();
        if (p) for (const s of S) if (p[s.key] != null) { c.beginPath(); c.arc(x, Y(p[s.key]), 4.5, 0, 7); c.fillStyle = tone(css, s.color); c.fill(); c.lineWidth = 2; c.strokeStyle = surface; c.stroke(); }
      }
      this.say(p);
    }

    // readout in the caption: values under the crosshair, otherwise mean and peak of the range
    say(p) {
      const S = this.o.series, box = this.read, live = (this.t1 - this.t0) < 360;
      box.textContent = "";
      const add = (name, value, color) => { const s = mk("span"); if (color) { const k = mk("i", null, "ckey"); k.style.background = swatch(color); s.append(k); } s.append(mk("b", value)); if (name) s.append(" " + name); box.append(s); };
      if (this.at != null) {
        for (const s of S) add(S.length > 1 ? s.label : "", this.format(p ? p[s.key] : null), S.length > 1 ? s.color : "");
        box.append(mk("span", live ? "vor " + Math.max(0, Math.round(this.t1 - (p ? p.t : this.at))) + " s" : clock(p ? p.t : this.at, (this.t1 - this.t0) > 90000)));
      } else {
        const stat = [];
        for (const s of S) {
          const v = this.points.map(q => q[s.key]).filter(x => x != null);
          if (!v.length) continue;
          const mean = v.reduce((a, b) => a + b, 0) / v.length, peak = Math.max(...v);
          if (live) add(S.length > 1 ? s.label : "", this.format(v[v.length - 1]), S.length > 1 ? s.color : "");
          else { if (S.length > 1) add(s.label, "höchstens " + this.format(peak), s.color); else { add("im Mittel", this.format(mean)); add("höchstens", this.format(peak)); } }
          stat.push(s.label + ": im Mittel " + this.format(mean) + ", höchstens " + this.format(peak));
        }
        this.cv.setAttribute("aria-label", this.o.label + ". " + stat.join(". "));
      }
    }
  }

  function nice(v) {
    const e = Math.pow(10, Math.floor(Math.log10(v))), f = v / e;
    return (f <= 1 ? 1 : f <= 2 ? 2 : f <= 2.5 ? 2.5 : f <= 5 ? 5 : 10) * e;
  }

  class Group {
    constructor() { this.charts = []; this.queued = false; this.resize = new ResizeObserver(() => this.draw()); }
    add(o) { const c = new Chart(this, o); this.charts.push(c); this.resize.observe(c.cv); return c; }
    hover(t) { for (const c of this.charts) c.at = t; this.draw(); }
    draw() { if (this.queued) return; this.queued = true; requestAnimationFrame(() => { this.queued = false; for (const c of this.charts) c.draw(); }); }
  }

  // Bars for days or weeks: list of {value, title, now}. The mark itself is the hover target; the text below repeats what is under the pointer.
  function bars(box, list, note) {
    box.textContent = "";
    const max = Math.max(1e-9, ...list.map(x => x.value || 0));
    const say = mk("p", note || "", "barnote");
    const row = mk("div", null, "barrow");
    for (const x of list) {
      const b = mk("button", null, "barcol" + (x.now ? " now" : "") + (x.value ? "" : " none")); b.type = "button"; b.setAttribute("aria-label", x.title);
      const i = mk("i"); i.style.height = Math.max(x.value ? 3 : 1, 100 * (x.value || 0) / max) + "%";
      b.append(i, mk("span", x.label || ""));
      const on = () => { say.textContent = x.title; }, off = () => { say.textContent = note || ""; };
      b.onpointerenter = b.onfocus = b.onclick = on; b.onpointerleave = b.onblur = off;
      row.append(b);
    }
    box.append(row, say);
  }

  window.PccChart = { Group, bars };
})();
