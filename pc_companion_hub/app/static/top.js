"use strict";
// Programs with the highest load, block "top": by graphics card, processor, memory, drive or network. The agent measures for 2 to 4 seconds
// on request, so this asks only while the list is open and in sight.
(function () {
  const box = $("top_box"), list = $("top_list"), say = $("top_say");
  const bps = b => (b >= 1048576 ? de(b / 1048576, 1) + " MB/s" : de(b / 1024) + " KB/s");
  const KIND = {
    gpu: { label: "Grafikkarte", val: r => r.gpu_pct, text: r => de(r.gpu_pct) + " %", sub: r => (r.vram_mb ? de(r.vram_mb) + " MB Speicher" : ""), max: 100 },
    cpu: { label: "Prozessor", val: r => r.cpu, text: r => de(r.cpu, 1) + " %", max: 100 },
    ram: { label: "Arbeitsspeicher", val: r => r.ram_mb, text: r => (r.ram_mb >= 1024 ? de(r.ram_mb / 1024, 1) + " GB" : de(r.ram_mb) + " MB") },
    disk: { label: "Laufwerk", val: r => r.io_bps, text: r => bps(r.io_bps), sub: r => "liest " + bps(r.read_bps) + ", schreibt " + bps(r.write_bps) },
    net: { label: "Netzwerk", val: r => r.conns, text: r => r.conns + (r.conns === 1 ? " Verbindung" : " Verbindungen") },
  };
  let kind = store.get("pcc_top_kind"), data = null, wrong = "";
  if (!KIND[kind]) kind = "gpu";

  function paint() {
    const seg = $("top_kinds"), K = KIND[kind];
    seg.textContent = "";
    for (const k of Object.keys(KIND)) { const b = mk("button", KIND[k].label, "segbtn" + (k === kind ? " on" : "")); b.type = "button"; b.setAttribute("aria-pressed", k === kind); b.onclick = () => { kind = k; store.set("pcc_top_kind", k); paint(); }; seg.append(b); }
    list.textContent = "";
    if (!data) { say.textContent = wrong || "Der PC misst, das dauert ein paar Sekunden …"; return; }
    const rows = kind === "net" ? data.net.items : data[kind] || [], max = K.max || Math.max(1, ...rows.map(K.val));
    for (const r of rows) {
      const d = mk("div", null, "toprow"), bar = mk("div", null, "bar"), i = mk("i"), sub = K.sub && K.sub(r);
      i.style.width = Math.max(1.5, Math.min(100, 100 * K.val(r) / max)) + "%"; bar.append(i);
      d.append(mk("span", r.name + (r.count > 1 ? " ×" + r.count : "")), mk("b", K.text(r))); if (sub) d.append(mk("small", sub));
      d.append(bar); list.append(d);
    }
    say.textContent = kind === "gpu" && !data.gpu_available ? "Dieser PC liefert keine Werte je Programm." : !rows.length ? "Gerade nichts Auffälliges."
      : kind === "net" ? "Gesamt " + bps(data.net.total_bps) + ". Die Datenmenge je Programm gibt Windows nur mit Administratorrechten heraus, deshalb steht hier die Zahl der Verbindungen." : "Gleichnamige Prozesse sind zusammengefasst.";
  }
  async function load() {
    if (!box.open || !features.includes("top5")) return;
    const pc = current;
    try { const d = await PccData.top(); if (pc !== current) return; data = d; wrong = ""; } catch (e) { wrong = e.message; }
    paint();
  }
  box.addEventListener("toggle", load);
  const area = watch(box, load, 8000);
  window.addEventListener("pcc:pc", () => { data = null; paint(); area.again(); });
  paint();
})();
