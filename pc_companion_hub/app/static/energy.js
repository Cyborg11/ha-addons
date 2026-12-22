"use strict";
// Strom und Kosten (Phase 10.6): Front „Strom“ und ihre Seite. Die Werte rechnet der Hub (nur gemessene GPU-/CPU-Leistung = Untergrenze).
// Spiele und Jobs mit ihren Zeiten nutzt auch die Zeitleiste (ruler.js): So weiß sie, was damals lief.
(function () {
  const kwh = PccDash.kwh, eur = v => (v == null ? "" : de(v, 2) + " €");
  const dayName = iso => new Date(iso + "T12:00:00").toLocaleDateString("de-DE", { weekday: "short" }).slice(0, 2);
  const dayFull = iso => new Date(iso + "T12:00:00").toLocaleDateString("de-DE", { weekday: "long", day: "numeric", month: "long" });

  function figure(label, v) {
    const d = mk("div", null, "fig"), [num, unit] = kwh(v.kwh).split(" ");
    d.append(mk("span", label), mk("b", num), mk("i", unit || ""), mk("small", eur(v.eur)));
    return d;
  }
  function list(box, items, none) {
    box.textContent = "";
    if (!items.length) { box.append(mk("p", none, "empty")); return; }
    for (const it of items) {
      const when = new Date(it.start * 1000).toLocaleDateString("de-DE", { weekday: "short", day: "numeric", month: "numeric" }), left = mk("div"), d = mk("div");
      left.append(mk("span", it.name), document.createElement("br"), mk("small", when + ", " + it.minutes + " Min."));
      d.append(left, mk("b", it.eur != null ? eur(it.eur) : kwh(it.kwh))); d.title = kwh(it.kwh);
      box.append(d);
    }
  }

  let data = null;
  async function load() {
    try {
      const r = await fetch(pcq("api/energy?days=14"), { headers: authHeaders() });
      if (!r.ok) return;
      data = await r.json();
      window.dispatchEvent(new CustomEvent("pcc:energy", { detail: data }));
      paint();
    } catch (e) { /* die Seite bleibt, wie sie ist */ }
  }
  function paint() {
    const d = data; if (!d) return;
    $("en_figs").className = "figs g3"; $("en_figs").replaceChildren(figure("Heute", d.today), figure("7 Tage", d.week), figure("Monat", d.month));
    PccChart.bars($("en_bars"), d.days.map(x => ({ value: x.kwh, label: dayName(x.day), title: dayFull(x.day) + ": " + kwh(x.kwh) + (x.eur != null ? ", " + eur(x.eur) : ""), now: x.day === d.today.day })), "Heute bisher " + kwh(d.today.kwh) + ".");
    list($("en_jobs"), d.jobs, "Noch kein abgeschlossener KI-Job erfasst.");
    list($("en_games"), d.games, "Noch keine Spielsitzung erfasst.");
    $("en_note").textContent = "Gemessen: " + d.coverage + ". Mainboard, Lüfter, Netzteil-Verluste und Zubehör fehlen, die Zahlen sind eine Untergrenze." +
      (d.price_ct_kwh == null ? " Für Kosten den Strompreis in den Add-on-Optionen setzen (strompreis_ct_kwh)." : " Preis: " + de(d.price_ct_kwh, d.price_ct_kwh % 1 ? 1 : 0) + " ct/kWh.");
  }
  // Die Front steht auf der PC-Seite, die Zeitleiste auch bei ausgeschaltetem PC
  const area = watch($("ruler"), load, 60000);
  window.addEventListener("pcc:pc", () => { data = null; area.again(); });
})();
