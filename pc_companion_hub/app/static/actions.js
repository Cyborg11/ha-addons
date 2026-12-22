"use strict";
// Aktionen: schicken POST /api/action/<name> an den Hub (relative URL wegen Ingress/Proxy). Rückmeldung kommt als Meldung am Rand.
// Knöpfe mit data-confirm fragen nach; mit data-hold lösen sie auch durch Gedrückthalten aus, dann ohne Frage.
(function () {
  async function act(name, body, label) {
    try {
      const r = await fetch(pcq("api/action/" + name), { method: "POST", headers: { ...authHeaders(), "Content-Type": "application/json" }, body: JSON.stringify(body || {}) });
      const d = await r.json().catch(() => ({}));
      if (!r.ok) { toast("Fehler: " + (d.detail || r.status), false); return null; }
      if (label) toast(label, true);
      return d;
    } catch (e) { toast("Hub nicht erreichbar", false); return null; }
  }
  window.pccAct = act;                                                         // auch für das Befehlsfeld (command.js)

  const DONE = { lock: "PC gesperrt", standby: "Der PC geht in den Energiesparmodus", sleep: "Der PC geht in den Ruhezustand", restart: "Der PC startet neu", shutdown: "Der PC fährt herunter", monitor_off: "Bildschirme aus",
    display: "Anzeige umgeschaltet", restart_agent: "Agent startet neu", media_prev: "Voriger Titel", media_play_pause: "Play/Pause", media_next: "Nächster Titel", mute: "" };
  window.pccActDone = DONE;
  async function run(b) {
    let body = {};
    try { if (b.dataset.body) body = JSON.parse(b.dataset.body); } catch (e) { body = {}; }
    const d = await act(b.dataset.act, body, DONE[b.dataset.act] ?? b.textContent.trim());
    if (d && d.muted !== undefined) toast(d.muted ? "Stumm" : "Ton an", true);
  }
  document.querySelectorAll("button[data-act]").forEach(b => {
    b.onclick = async () => { if (!b.dataset.confirm || await ask(b.dataset.confirm, { ok: b.dataset.ok, danger: b.classList.contains("danger") })) run(b); };
    if (b.dataset.hold !== undefined) onHold(b, () => run(b));
  });

  const vol = $("vol"), out = $("volval");
  const paint = v => { vol.value = v; out.textContent = v; vol.style.setProperty("--v", v + "%"); };
  let tick = 0;
  vol.oninput = () => { const v = Number(vol.value); out.textContent = v; vol.style.setProperty("--v", v + "%"); if (Math.floor(v / 10) !== tick) { tick = Math.floor(v / 10); buzz(5); } };
  vol.onchange = () => act("volume", { level: Number(vol.value) });
  document.querySelectorAll("button[data-vol]").forEach(b => {
    b.onclick = async () => { const d = await act("volume", { delta: Number(b.dataset.vol) }); if (d && d.level !== undefined) paint(d.level); };
  });
  paint(20);

  $("openurl").onclick = async () => {
    let u = $("url").value.trim();
    if (!u) { $("url").focus(); return; }
    if (!/^https?:/i.test(u)) u = "https://" + u;
    if (await act("open_url", { url: u }, "Link am PC geöffnet")) $("url").value = "";
  };
  $("url").onkeydown = e => { if (e.key === "Enter") { e.preventDefault(); $("openurl").click(); } };
})();
