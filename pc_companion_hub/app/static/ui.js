"use strict";
// Shared building blocks of the app: small DOM helpers, dialogs, messages, press-and-hold buttons and the "is this visible?" watcher.
// Loaded first; everything here is global on purpose, the other scripts are classic scripts too.
const $ = id => document.getElementById(id);
const mk = (tag, text, cls) => { const e = document.createElement(tag); if (text != null) e.textContent = text; if (cls) e.className = cls; return e; };
const calm = () => matchMedia("(prefers-reduced-motion: reduce)").matches;
const buzz = ms => { try { if (navigator.vibrate) navigator.vibrate(ms); } catch (e) { /* not allowed */ } };
const store = {                                                              // what this device remembers
  get(k) { try { return localStorage.getItem(k); } catch (e) { return null; } },
  set(k, v) { try { localStorage.setItem(k, v); } catch (e) { /* private mode */ } },
};

// Icon from the sprite in blocks/icons.html
function icon(name) {
  const s = document.createElementNS("http://www.w3.org/2000/svg", "svg"), u = document.createElementNS("http://www.w3.org/2000/svg", "use");
  s.setAttribute("class", "i"); s.setAttribute("aria-hidden", "true"); u.setAttribute("href", "#i-" + name); s.append(u);
  return s;
}

/* ---------------- Views and panels: run something only while it can be seen ---------------- */
// Everybody who shows or hides a view, a panel or a feature calls layout(); watch() then starts and stops the work of the panels.
// el is an element or a selector for several: one of them in sight is enough. What a design does not show costs nothing.
const layout = () => window.dispatchEvent(new CustomEvent("pcc:layout"));
const seen = el => !!el && !el.closest("[hidden]");
function watch(el, fn, everyMs) {
  const all = typeof el === "string" ? [...document.querySelectorAll(el)] : [el], sight = () => all.some(seen);
  let on = false, timer = 0;
  const check = () => {
    const now = sight();
    if (now === on) return;
    on = now; clearInterval(timer); timer = 0;
    if (!on) return;
    fn();
    if (everyMs) timer = setInterval(() => { if (!document.hidden && sight()) fn(); }, everyMs);
  };
  window.addEventListener("pcc:layout", check);
  check();
  return { again() { on = false; check(); }, get on() { return on; } };
}

// Change of view with a short cross-fade where the browser can do it
function swap(change) {
  if (!document.startViewTransition || calm() || document.hidden) { change(); return; }
  try { document.startViewTransition(change).ready.catch(() => {}); } catch (e) { change(); }
}

/* ---------------- Message at the edge of the screen ---------------- */
let toastTimer = 0;
function toast(text, ok, stay) {
  const t = $("launchtoast");
  t.textContent = text; t.className = "toast" + (ok === false ? " bad" : ok ? " good" : ""); t.hidden = false;
  clearTimeout(toastTimer);
  if (!stay) toastTimer = setTimeout(() => { t.hidden = true; }, ok === false ? 9000 : 3600);
}

/* ---------------- Questions ---------------- */
// ask({title, text, ok, danger}) -> true/false, askText({title, text, value, ok}) -> string or null, tell(text) -> after "OK"
let asking = Promise.resolve();
function dialog(o) {
  const run = () => new Promise(resolve => {
    const sheet = $("ask_sheet"), input = $("ask_input"), ok = $("ask_ok"), no = $("ask_no");
    $("ask_title").textContent = o.title; $("ask_text").textContent = o.text || ""; $("ask_text").hidden = !o.text;
    ok.textContent = o.ok || "OK"; ok.className = o.danger ? "danger solid" : "primary"; no.textContent = o.no || "Abbrechen"; no.hidden = !!o.only;
    input.hidden = o.value === undefined; input.value = o.value || ""; input.placeholder = o.placeholder || "";
    const yes = () => (o.value === undefined ? true : input.value), end = v => { sheet.hidden = true; ok.onclick = no.onclick = sheet.onclick = input.onkeydown = null; resolve(v); };
    ok.onclick = () => end(yes()); no.onclick = () => end(o.value === undefined ? false : null);
    sheet.onclick = e => { if (e.target === sheet) no.onclick(); };
    input.onkeydown = e => { if (e.key === "Enter") { e.preventDefault(); end(yes()); } };
    sheet.hidden = false;
    setTimeout(() => (input.hidden ? ok : input).focus(), 60);
  });
  asking = asking.then(run, run);                                    // one after the other, never two at once
  return asking;
}
// ask("PC jetzt neu starten? Nicht gespeicherte Arbeit geht verloren.", {ok}): the question becomes the title, the rest the text
function ask(o, more) {
  if (typeof o === "string") { const i = o.indexOf("? "); o = i < 0 ? { title: o } : { title: o.slice(0, i + 1), text: o.slice(i + 2) }; }
  return dialog({ ...o, ...more });
}
const askText = o => dialog({ value: "", ...o });
const tell = text => dialog({ title: text, only: true });

/* ---------------- Press and hold ---------------- */
// Holding a [data-hold] button runs the action at once (the ring in the button fills up), a short tap still asks.
const HOLD_MS = 850;
function onHold(btn, run) {
  let t = 0, fired = false;
  const stop = () => { clearTimeout(t); t = 0; btn.classList.remove("holding"); };
  btn.addEventListener("pointerdown", e => {
    if (e.button || btn.disabled) return;
    fired = false; btn.classList.add("holding");
    t = setTimeout(() => { fired = true; stop(); buzz(35); run(); }, HOLD_MS);
  });
  for (const n of ["pointerup", "pointerleave", "pointercancel", "blur"]) btn.addEventListener(n, stop);
  btn.addEventListener("contextmenu", e => e.preventDefault());
  btn.addEventListener("click", e => { if (fired) { fired = false; e.preventDefault(); e.stopImmediatePropagation(); } }, true);
}

/* ---------------- Windows (.sheet, #viewer): focus, Tab key, Escape, no scrolling behind ---------------- */
(function () {
  const all = [...document.querySelectorAll(".sheet, #viewer")], back = new Map(), stack = [];
  const focusable = el => [...el.querySelectorAll("button, input, select, textarea, a[href], summary, [tabindex='0']")].filter(e => !e.disabled && e.offsetParent !== null);
  new MutationObserver(list => {
    for (const m of list) {
      const el = m.target;
      if (!all.includes(el)) continue;
      const open = !el.hidden, known = stack.includes(el);
      if (open && !known) {
        stack.push(el); back.set(el, document.activeElement);
        requestAnimationFrame(() => { if (!el.hidden && !el.contains(document.activeElement)) { const f = el.querySelector("[data-focus]") || focusable(el)[0]; if (f && el.id !== "viewer") f.focus({ preventScroll: true }); } });
      } else if (!open && known) {
        stack.splice(stack.indexOf(el), 1);
        const f = back.get(el); if (f && f.isConnected && document.activeElement === document.body) f.focus({ preventScroll: true });
      }
    }
    document.documentElement.classList.toggle("locked", stack.length > 0);
  }).observe(document.body, { attributes: true, attributeFilter: ["hidden"], subtree: true });
  document.addEventListener("keydown", e => {
    const top = stack[stack.length - 1];
    if (!top) return;
    if (e.key === "Escape" && top.id !== "viewer") {
      e.preventDefault(); e.stopImmediatePropagation();
      const no = top.querySelector("#ask_no, #pin_cancel, #guard_cancel");
      if (no) no.click(); else top.dispatchEvent(new MouseEvent("click", { bubbles: true }));
      return;
    }
    if (e.key !== "Tab") return;
    const f = focusable(top); if (!f.length) return;
    const i = f.indexOf(document.activeElement);
    if (e.shiftKey && i <= 0) { e.preventDefault(); f[f.length - 1].focus(); } else if (!e.shiftKey && (i < 0 || i === f.length - 1)) { e.preventDefault(); f[0].focus(); }
  }, true);
})();
