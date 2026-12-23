"use strict";
// Aktionen aus Benachrichtigungen (Phase 10.3): Die Knöpfe der Home-Assistant-Meldungen öffnen die PWA mit  #do=<Befehl>&pc=<PC> .
// Sicherheit: nur feste Befehle, jede Aktion wird einmal bestätigt, Nur-Ansicht-Geräte dürfen nur Reiter öffnen, der Hub prüft die Rechte erneut.
(function () {
  const m = /^#do=([^&]+)(?:&pc=([^&]*))?/.exec(location.hash);
  if (!m) return;
  history.replaceState(null, "", location.pathname + location.search);          // der Befehl darf nicht bei jedem Neuladen wieder laufen
  let cmd = "", pcId = "";
  try { cmd = decodeURIComponent(m[1]); pcId = decodeURIComponent(m[2] || ""); } catch (e) { return; }
  const ID = /^[A-Za-z0-9._:-]{1,80}$/;
  let done = false;

  async function post(path, label) {
    try {
      const r = await fetch(pcq(path), { method: "POST", headers: authHeaders() });
      const d = await r.json().catch(() => ({}));
      toast(r.ok ? label : "Fehlgeschlagen: " + (d.detail || r.status), r.ok);
    } catch (e) { toast("Hub nicht erreichbar", false); }
  }

  async function execute(st) {
    const [name, arg] = [cmd.split(":")[0], cmd.includes(":") ? cmd.slice(cmd.indexOf(":") + 1) : ""];
    if (name === "tab") { if (/^[a-z]{2,10}$/.test(arg)) showTab(arg); return; }                                    // wo der Bereich steht, weiß das Design
    if (name === "part") { if (/^[a-z]{2,8}$/.test(arg)) openPart(arg); return; }                                   // „GPU sehr heiß“ → Grafikkarte
    if (name === "show") { if (/^\w{2,20}$/.test(arg)) reveal($(arg)); return; }                                    // ein bestimmter Baustein, z. B. die Prompt-Inbox
    if (name === "cleanup") { showTab("steam"); if (window.pccOpenCleanup) window.pccOpenCleanup(); return; }      // „Laufwerk wird voll“
    if (role !== "full") { toast("Dieses Gerät darf nur ansehen.", false); return; }
    if (name === "wake") {
      if (st.status === "online") { toast("Der PC ist schon online.", true); return; }
      if (await ask({ title: "PC jetzt aufwecken?", ok: "Aufwecken" })) await post("api/wake", "Aufwecken gesendet");
    } else if (name === "standby") {
      if (st.status !== "online") { toast("Der PC ist nicht online.", false); return; }
      if (await ask({ title: "PC jetzt in den Energiesparmodus schicken?", ok: "Schlafen legen" })) await post("api/action/standby", "Der PC geht in den Energiesparmodus");
    } else if (name === "cancel-job" && ID.test(arg)) {
      if (st.status !== "online") { toast("Der PC ist nicht online.", false); return; }
      if (await ask({ title: "Den laufenden KI-Job abbrechen?", ok: "Abbrechen", no: "Nein", danger: true })) await post("api/job/" + encodeURIComponent(arg) + "/cancel", "Abbruch angefordert");
    } else if (name === "launch" && /^[1-9][0-9]{0,9}$/.test(arg)) {                // „Download fertig“ → Spiel starten
      if (st.status !== "online") { toast("Der PC ist nicht online.", false); return; }
      let raw = "";
      try { const r = await fetch(pcq("api/steam/games/" + arg), { headers: authHeaders() }); if (r.ok) raw = String((await r.json()).name || ""); } catch (e) { /* Name ist nur Komfort */ }
      const game = raw ? "„" + raw + "“" : "Spiel " + arg;
      if (!await ask({ title: game + " jetzt starten?", ok: "Starten" })) return;
      if (window.pccGuard && !await window.pccGuard("game", Number(arg), raw || "Spiel " + arg, "starten")) return;      // GPU-Konflikt-Wächter wie im Tab
      try {
        let r = await fetch(pcq("api/steam/games/" + arg + "/launch"), { method: "POST", headers: authHeaders() });
        let d = await r.json().catch(() => ({}));
        if (r.status === 409 && await ask({ title: game + " trotzdem starten?", text: d.detail || "Es läuft schon etwas.", ok: "Trotzdem starten" })) {
          r = await fetch(pcq("api/steam/games/" + arg + "/launch"), { method: "POST", headers: { ...authHeaders(), "Content-Type": "application/json" }, body: JSON.stringify({ force: true }) });
          d = await r.json().catch(() => ({}));
        }
        toast(r.ok ? game + " wird gestartet" : "Fehlgeschlagen: " + (d.detail || r.status), r.ok);
      } catch (e) { toast("Hub nicht erreichbar", false); }
    } else if (name === "scene" && ID.test(arg)) {
      if (await ask({ title: "Szene ausführen?", ok: "Ausführen" })) await post("api/scenes/" + encodeURIComponent(arg) + "/run", "Szene gestartet");
    } else toast("Unbekannte Aktion.", false);
  }

  window.addEventListener("pcc:state", e => {
    if (done) return;
    const st = e.detail;
    if (pcId && st.pc !== pcId) {                                                // Meldung gehört zu einem anderen PC: dorthin wechseln
      if (typeof pcList !== "undefined" && pcList.some(p => p.id === pcId)) selectPc(pcId);
      else pcId = "";
      return;
    }
    done = true;
    execute(st);
  });
})();
