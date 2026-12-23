"use strict";
// Zurück-Taste (Android/Browser) arbeitet innerhalb der App: erst offene Fenster schließen, dann das geöffnete Bauteil, dann zum vorigen
// Bereich, erst von der PC-Seite aus verlässt sie die App. Nutzt die Verlaufs-API (history.pushState), keine Adressänderung.
// Der Verlauf wird mit kurzer Verzögerung an den gewünschten Stand angeglichen (sync), so stören sich Fenster nicht, die im selben Moment
// schließen und aufgehen (Rückfrage, dann PIN).
(function () {
  const overlays = [...document.querySelectorAll(".sheet, #viewer")], stack = [];      // offene Fenster in Öffnungsreihenfolge
  let depth = 0, busy = false, timer = 0, cur = { tab: HOME, part: "" };
  const page = () => ({ tab, part: tab === HOME ? PccDesign.part : "" });               // Bauteil: nur in Designs, die es als eigene Seite öffnen
  const same = (a, b) => a.tab === b.tab && a.part === b.part;
  try { history.replaceState({ pcc: "page", ...cur }, ""); } catch (e) { return; }

  function sync() {
    timer = 0;
    if (busy) return;                                      // der Browser springt gerade zurück, danach geht es hier weiter
    const now = page(), moved = !same(now, cur), keep = moved ? 0 : Math.min(depth, stack.length);
    if (depth > keep) { const n = depth - keep; depth = keep; busy = true; history.go(-n); return; }
    if (moved) {
      const was = cur; cur = now;
      if (was.part && !now.part && now.tab === HOME) { busy = true; history.back(); return; }      // Bauteil per Knopf geschlossen
      history[was.part && now.part ? "replaceState" : "pushState"]({ pcc: "page", ...now }, "");
    }
    for (; depth < stack.length; depth++) history.pushState({ pcc: "layer" }, "");
  }
  const plan = () => { if (!timer) timer = setTimeout(sync, 40); };

  for (const name of ["showTab", "openPart", "closePart"]) {
    const orig = window[name];
    window[name] = function (...a) { const r = orig(...a); if (name === "showTab" && tab !== HOME && PccDesign.part) PccDesign.closePart(); plan(); return r; };
  }

  new MutationObserver(() => {
    for (const o of overlays) {
      const i = stack.indexOf(o);
      if (!o.hidden && i < 0) stack.push(o); else if (o.hidden && i >= 0) stack.splice(i, 1); else continue;
      plan();
    }
  }).observe(document.body, { attributes: true, attributeFilter: ["hidden"], subtree: true });

  function closeOverlay(el) {
    const no = el.querySelector("#ask_no, #pin_cancel, #guard_cancel");
    if (no) no.click(); else el.dispatchEvent(new MouseEvent("click", { bubbles: true }));
  }
  window.addEventListener("popstate", e => {
    if (busy) { busy = false; plan(); return; }
    if (depth > 0) {                                       // Zurück schließt das oberste Fenster; ließ es sich nicht schließen, legt sync() den Eintrag neu an
      depth--;
      const top = stack[stack.length - 1];
      if (top) closeOverlay(top);
      plan();
      return;
    }
    const s = e.state;
    if (!s || s.pcc !== "page") return;
    cur = { tab: s.tab, part: s.part || "" };
    if (view !== "live") return;
    showTab(cur.tab);
    if (cur.part) openPart(cur.part); else if (PccDesign.part) closePart();
    cur = page();                                          // falls der Bereich inzwischen fehlt
  });
})();
