"use strict";
// Prompt inbox for SIG (PC-Companion phase 12.7): leave prompts for the Smart Image Generator, also while the PC is off.
// The hub keeps them until the PC and the studio run, then hands them over and deletes them. The panel lives in Tools; while the
// PC is off it moves onto the "PC ist aus" page. Only full-access devices see it, and only for PCs whose agent has SIG's token.
(function () {
  const $ = id => document.getElementById(id);
  const box = $("inbox"), home = $("inboxpanel"), offSlot = $("offinbox");
  if (!box || !home || !offSlot) return;
  const POLL_MS = 15000;
  const STATE = {
    queued: "wartet im Studio", running: "läuft", question: "Rückfrage im Studio", answered: "Rückfrage beantwortet",
    done: "fertig", error: "Fehler im Studio", unknown: "übergeben",
  };
  let data = null, status = "offline", pcId = null, sigFeature = false, loadId = 0, timer = null, busy = false;

  const mk = (tag, text, cls) => { const e = document.createElement(tag); if (text != null) e.textContent = text; if (cls) e.className = cls; return e; };
  const images = n => n + (n === 1 ? " Bild" : " Bilder");
  const since = ts => ago(Math.max(0, Date.now() / 1000 - ts));

  async function call(method, path, body) {
    const init = { method, headers: authHeaders() };
    if (body !== undefined) { init.headers = { ...authHeaders(), "Content-Type": "application/json" }; init.body = JSON.stringify(body); }
    const r = await fetch(pcq(path), init);
    const d = await r.json().catch(() => ({}));
    if (!r.ok) throw new Error(d.detail || ("Fehler " + r.status));
    return d;
  }

  function place() {
    const show = role === "full" && !!data && data.available;
    const off = status !== "online";
    const target = off ? offSlot : home;
    if (box.parentNode !== target) target.appendChild(box);
    home.hidden = !(show && !off);
    offSlot.hidden = !(show && off);
  }

  function paintForm() {
    const sel = $("ib_count");
    if (data && sel.options.length !== data.count_max) {
      const keep = +sel.value || 1;
      sel.innerHTML = "";
      for (let n = 1; n <= data.count_max; n++) {
        const o = mk("option", images(n)); o.value = String(n); if (n === keep) o.selected = true; sel.appendChild(o);
      }
    }
    if (data) $("ib_text").maxLength = data.text_max;
    const online = status === "online";
    const full = data && data.items.length >= data.max;
    $("ib_send").textContent = online ? "An SIG senden" : "Für später merken";
    $("ib_send").disabled = busy || !!full;
    $("ib_hint").textContent = full ? "Die Inbox ist voll (" + data.max + " Prompts). Erst einen löschen."
      : online ? "Der Prompt geht gleich an das Studio. Fortschritt und Bild kommen wie gewohnt als Job und in der Galerie."
      : "Der PC ist aus. Der Hub merkt sich den Prompt und gibt ihn ab, sobald PC und Studio laufen. Danach löscht er ihn.";
  }

  function itemRow(it) {
    const row = mk("div", null, "ibrow" + (it.error ? (it.final ? " bad" : " warn") : ""));
    const body = mk("div", null, "ibbody");
    body.appendChild(mk("div", it.text, "ibtext"));
    body.appendChild(mk("div", images(it.count) + " · " + since(it.created), "ibmeta"));
    if (it.error) body.appendChild(mk("div", it.error, "iberr"));
    row.appendChild(body);
    const btns = mk("div", null, "ibbtns");
    if (it.final) {
      const again = mk("button", "Erneut versuchen", "linkbtn"); again.type = "button";
      again.onclick = () => act("POST", "api/inbox/" + encodeURIComponent(it.id) + "/retry");
      btns.appendChild(again);
    }
    const del = mk("button", "Löschen", "linkbtn"); del.type = "button";
    del.onclick = () => { if (confirm("Diesen Prompt aus der Inbox löschen?")) act("DELETE", "api/inbox/" + encodeURIComponent(it.id)); };
    btns.appendChild(del);
    row.appendChild(btns);
    return row;
  }

  function sentRow(s) {
    const row = mk("div", null, "ibrow sent " + (s.state || "unknown"));
    const body = mk("div", null, "ibbody");
    const result = s.state === "done" && s.images;
    const head = mk("div", null, "ibmeta");
    head.appendChild(mk("b", (STATE[s.state] || STATE.unknown) + (result ? " · " + images(s.images) : "")));
    head.appendChild(document.createTextNode((result ? "" : " · " + images(s.count)) + " · übergeben " + since(s.at)));
    body.appendChild(head);
    row.appendChild(body);
    const btns = mk("div", null, "ibbtns");
    if (s.state === "question" && data.studio) {
      const a = mk("a", "Studio öffnen", "linkbtn"); a.href = data.studio; a.target = "_blank"; a.rel = "noopener";
      btns.appendChild(a);
    } else if (s.state === "done") {
      const g = mk("button", "Zur Galerie", "linkbtn"); g.type = "button"; g.onclick = () => showTab("gallery");
      btns.appendChild(g);
    }
    const hide = mk("button", "Ausblenden", "linkbtn"); hide.type = "button";
    hide.onclick = () => act("DELETE", "api/inbox/" + encodeURIComponent(s.id));
    btns.appendChild(hide);
    row.appendChild(btns);
    return row;
  }

  function paint() {
    place();
    if (!data || !data.available) return;
    paintForm();
    const wait = $("ib_wait");
    wait.hidden = !(data.wait && data.items.length);
    if (!wait.hidden) {
      const same = data.items.some(i => i.error === data.wait.message);       // the reason already stands at the prompt
      wait.textContent = "Nächster Versuch " + (data.wait.next_s > 5 ? "in " + data.wait.next_s + " s" : "gleich") + (same ? "." : ": " + data.wait.message);
    }
    const items = $("ib_items"), sent = $("ib_sent");
    items.innerHTML = ""; sent.innerHTML = "";
    if (data.items.length) {
      items.appendChild(mk("h4", "Wartet (" + data.items.length + " von " + data.max + ")"));
      data.items.forEach(it => items.appendChild(itemRow(it)));
    }
    if (data.sent.length) {
      sent.appendChild(mk("h4", "An SIG übergeben"));
      data.sent.slice(0, 8).forEach(s => sent.appendChild(sentRow(s)));
    }
  }

  function schedule() {
    clearTimeout(timer);
    const open = data && (data.items.length || data.sent.some(s => ["queued", "running", "question"].includes(s.state)));
    if (open && role === "full") timer = setTimeout(load, POLL_MS);
  }

  async function load() {
    if (role !== "full" || !current) { data = null; place(); return; }
    const id = ++loadId;
    try {
      const d = await call("GET", "api/inbox");
      if (id !== loadId) return;
      data = d;
    } catch (e) {
      if (id !== loadId) return;
      data = null;
    }
    paint();
    schedule();
  }

  async function act(method, path) {
    try { data = await call(method, path); $("ib_msg").textContent = ""; }
    catch (e) { $("ib_msg").textContent = e.message; }
    paint();
    schedule();
  }

  $("ib_send").onclick = async () => {
    const text = $("ib_text").value.trim(), msg = $("ib_msg");
    if (!text) { msg.textContent = "Erst einen Prompt eingeben."; $("ib_text").focus(); return; }
    busy = true; paintForm(); msg.textContent = "…";
    try {
      const d = await call("POST", "api/inbox", { text, count: +$("ib_count").value || 1 });
      data = d;
      $("ib_text").value = "";
      const waiting = d.items.find(i => i.id === d.id);
      msg.textContent = !waiting ? "An SIG übergeben ✓"
        : waiting.final ? "Nicht übergeben, der Grund steht unten."
        : status === "online" ? "Gemerkt ✓ Der Hub versucht es gleich wieder."
        : "Gemerkt ✓ Geht weiter, sobald der PC läuft.";
    } catch (e) { msg.textContent = e.message; }
    busy = false;
    paint();
    schedule();
  };

  window.addEventListener("pcc:state", ev => {
    const m = ev.detail || {};
    const has = (m.features || []).includes("sig_send");
    if (m.pc === pcId && m.status === status && has === sigFeature) return;
    const firstOrPc = m.pc !== pcId;
    if (firstOrPc || m.status !== status) $("ib_msg").textContent = "";     // "Gemerkt" is stale once the PC comes back
    if (firstOrPc) data = null;
    pcId = m.pc; status = m.status; sigFeature = has;
    place();
    load();
  });
})();
