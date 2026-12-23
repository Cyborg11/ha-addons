"use strict";
// Designs: which ones there are, the choice under "Ansicht", what a design with own scripts may hook into, and buttons that need no
// script at all ([data-do]). The hub puts the page together (app/webui.py) and leaves the list of designs in #design_data.
//
// The choice belongs to the device. The hub keeps it in a cookie, so it can send the right page at once; this script remembers it a
// second time and asks again if the browser has lost the cookie. The address /?design=<id> always works, also as a way out.
const PccDesign = (function () {
  const D = JSON.parse($("design_data").textContent), KEY = "pcc_design", url = new URL(location.href), asked = url.searchParams.get("design");

  // Asks the hub first: without it the change would end on an error page of the browser
  async function use(id, quiet) {
    if (id === D.current) { $("view_sheet").hidden = true; return; }
    const to = new URL(location.href);                                   // now: the part after # may be the link of a notification, deeplink.js clears it in a moment
    to.searchParams.set("design", id);
    try { await fetch("api/auth/info", { cache: "no-store" }); } catch (e) { if (!quiet) toast("Der Hub antwortet nicht, das Design bleibt vorerst.", false); return; }
    store.set(KEY, id);
    // An open window has its own step in the history (back.js). That goes first, otherwise the back button would lead into the old design;
    // while it is on its way the browser drops our change of page, so ask again once it has arrived.
    const go = () => location.replace(to), open = document.querySelectorAll(".sheet:not([hidden])");
    open.forEach(s => { s.hidden = true; });
    window.addEventListener("popstate", go);
    setTimeout(go, open.length ? 250 : 0);                               // the two pages fade into each other (page.html)
  }
  // Back to a page the browser has kept from before the change: show the design of today
  window.addEventListener("pageshow", e => { if (e.persisted && (store.get(KEY) || D.current) !== D.current) location.reload(); });

  if (asked !== null) {                                                  // the hub has set the cookie, the address may be tidy again
    url.searchParams.delete("design");
    history.replaceState(history.state, "", url);
    store.set(KEY, D.current);
  } else {
    const mine = store.get(KEY);
    if (mine && mine !== D.current && !location.hash.startsWith("#pair=") && D.list.some(d => d.id === mine && !d.error)) use(mine, true);      // a pairing link works only once
  }
  if (D.note) window.addEventListener("load", () => toast(D.note, false));

  /* ---------------- The choice ---------------- */
  const box = $("design_list"), bright = hex => { const n = parseInt(hex.slice(1), 16); return (n >> 16) * .3 + (n >> 8 & 255) * .59 + (n & 255) * .11 > 150; };
  for (const d of D.list) {
    const on = d.id === D.current, b = mk("button", null, "design" + (on ? " on" : "")), pic = mk("span", null, "dpic");
    b.type = "button"; b.disabled = !!d.error; b.setAttribute("aria-pressed", on);
    if (d.theme) pic.style.background = d.theme;
    if (d.preview) { const i = mk("img"); i.alt = ""; i.loading = "lazy"; i.src = d.preview; pic.append(i); } else { const i = mk("i", d.name.slice(0, 1)); i.style.color = !d.theme ? "var(--ink2)" : bright(d.theme) ? "rgba(0,0,0,.65)" : "rgba(255,255,255,.85)"; pic.append(i); }
    const name = mk("b", d.name);
    if (on) { b.dataset.focus = ""; name.append(icon("check")); }
    b.append(pic, name, mk("small", d.error || d.text, d.error ? "bad" : ""));
    b.onclick = () => use(d.id);
    box.append(b);
  }

  /* ---------------- Buttons without a script ---------------- */
  // <button data-do="part:gpu">, "tab:system", "view", "search", "display", "fullscreen", "awake", "design:schlicht", "show:<id of an element>"
  const DO = {
    tab: id => swap(() => showTab(id)), part: id => openPart(id), show: id => reveal($(id)), design: use, view: () => openView(), search: () => pccCommand.open(),
    display: () => pccDisplay.enter(), fullscreen: () => fullscreen(), awake: () => { if (!holdScreen(!lockWanted) && !lockAvailable()) toast("„Display anlassen“ geht nur über HTTPS.", false); },
  };
  document.addEventListener("click", e => {
    const b = e.target.closest("[data-do]"); if (!b) return;
    const [name, ...rest] = b.dataset.do.split(":");
    if (DO[name]) DO[name](rest.join(":")); else console.warn("data-do: „" + name + "“ gibt es nicht, nur " + Object.keys(DO).join(", "));
  });

  /* ---------------- A design whose own script fails ---------------- */
  // Says so and offers another design, in colours of its own: the style sheet may be the part that does not work.
  let told = false;
  const born = Date.now(), me = D.list.find(d => d.id === D.current);
  window.addEventListener("error", e => {
    const file = e.filename || (e.target && (e.target.src || e.target.href)) || "", hit = /\/designs\/([\w-]+)\/([^?]*)/.exec(file);
    if (!hit || told || (!me.own && Date.now() - born > 15000)) return;      // in a built-in design only a start that fails is worth a word
    told = true;
    const other = D.list.find(d => !d.own && !d.error && d.id !== D.current), bar = mk("div"), text = mk("span", "Das Design „" + me.name + "“ hat einen Fehler. " + (e.message || "Die Datei lässt sich nicht laden.") + " (" + hit[2] + (e.lineno ? ", Zeile " + e.lineno : "") + ")");
    bar.id = "design_fail"; bar.setAttribute("role", "alert"); bar.append(text);
    const add = (label, fn) => { const b = mk("button", label); b.type = "button"; b.onclick = fn; bar.append(b); };
    if (other) add("Zu „" + other.name + "“ wechseln", () => use(other.id));
    add("Ausblenden", () => bar.remove());
    document.body.append(bar);
  }, true);

  // What a design with own scripts may set. Everything is optional, see DESIGNS.md.
  return {
    id: D.current, list: D.list, use,
    place: null,             // (view, tab) after every change of area or state
    openPart: null,          // (id) opens a part of the PC in its own way, instead of rolling to it; false: not this one, take the usual way
    closePart: null,
    part: "",                // id of the open part, for the back button
  };
})();
