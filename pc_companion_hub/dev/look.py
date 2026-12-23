"""Opens a design in a real browser and looks at every state, area and part of it: python dev/design.py look FOLDER

It takes pictures (phone and desktop), puts them on one sheet each and reports what a person would stumble over: errors of scripts, things
that stick out of the page or are cut off, text that is hard to read, buttons too small for a finger. So somebody who cannot see the screen,
an agent for example, can still judge a design. Uses the demo with invented data, no PC and no hub.

Needs Chrome, Chromium or Edge on this machine and nothing else: the browser is controlled through its DevTools protocol, a plain
WebSocket. Development only, the add-on image does not contain this folder. Output is German, it is for the author of a design.
"""
from __future__ import annotations

import base64
import json
import os
import re
import shutil
import socket
import struct
import subprocess
import sys
import tempfile
import threading
import time
import urllib.request
from pathlib import Path
from urllib.parse import urlsplit

import serve_demo
from app import webui

SIZES = [("handy", 390, 844, True), ("desktop", 1280, 800, True), ("schmal", 320, 640, False), ("quer", 844, 390, False), ("tablet", 768, 1024, False), ("laptop", 1024, 700, False), ("breit", 1920, 1080, False)]
STATES = [("login", "Anmeldung"), ("off", "PC ist aus"), ("waking", "PC startet"), ("idle", "Leerlauf"), ("job", "KI-Job"), ("empty", "noch keine Listen"), ("bare", "Messwerte fehlen"), ("game&role=view", "nur ansehen"), ("game&pcs=2", "mehrere PCs")]
PARTS = ["gpu", "cpu", "ram", "disk", "net", "energy", "health", "screen", "audio", "input", "power"]
BROWSERS = ["google-chrome", "google-chrome-stable", "chromium", "chromium-browser", "chrome", "msedge", "microsoft-edge"]
PLACES = [r"%ProgramFiles%\Google\Chrome\Application\chrome.exe", r"%ProgramFiles(x86)%\Google\Chrome\Application\chrome.exe", r"%LocalAppData%\Google\Chrome\Application\chrome.exe",
          r"%ProgramFiles(x86)%\Microsoft\Edge\Application\msedge.exe", r"%ProgramFiles%\Microsoft\Edge\Application\msedge.exe",
          "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome", "/Applications/Microsoft Edge.app/Contents/MacOS/Microsoft Edge"]

# Runs in the page. Skips what is hidden, folded, inside a drawing, or meant to scroll sideways.
INSPECT = r"""(() => {
  const out = new Set(), wide = [], W = document.documentElement.clientWidth, touch = W < 700;
  const own = e => e.tagName.toLowerCase() + (e.id ? "#" + e.id : "") + (typeof e.className === "string" && e.className.trim() ? "." + e.className.trim().split(/\s+/).join(".") : "");
  const name = e => (e.id || (e.className && typeof e.className === "string") || !e.parentElement ? "" : own(e.parentElement) + " > ") + own(e);
  const said = e => { const t = e.textContent.trim().replace(/\s+/g, " "); return t ? " „" + t.slice(0, 32) + (t.length > 32 ? "…" : "") + "“" : ""; };
  const rgba = s => { const m = s.match(/^rgba?\(([\d.]+), ([\d.]+), ([\d.]+)(?:, ([\d.]+))?\)$/); return m && [+m[1], +m[2], +m[3], m[4] === undefined ? 1 : +m[4]]; };
  const over = (a, b) => [0, 1, 2].map(i => a[i] * a[3] + b[i] * (1 - a[3])).concat(1);
  const lum = c => { const [r, g, b] = c.map(v => (v /= 255) <= .04045 ? v / 12.92 : ((v + .055) / 1.055) ** 2.4); return .2126 * r + .7152 * g + .0722 * b; };
  const blend = (stack, start) => stack.reduceRight((a, x) => over(x, a), start);
  const painted = k => k.matches("img, canvas, video, svg") || getComputedStyle(k).backgroundImage !== "none", hits = (k, r) => { const q = k.getBoundingClientRect(); return q.left < r.right && q.right > r.left && q.top < r.bottom && q.bottom > r.top; };
  // colour behind an element; null where a picture or a gradient makes it uncertain, no matter whether it lies in an ancestor or elsewhere below
  const ground = (e, r) => {
    const x = (r.left + r.right) / 2, y = (r.top + r.bottom) / 2, below = document.elementsFromPoint(x, y), at = below.indexOf(e), under = at < 0 ? [] : below.slice(at + 1), stack = [];
    let clear = 1;
    const unsure = () => (clear < .25 ? blend(stack, [128, 128, 128, 1]) : null);
    for (let p = e; p; p = p.parentElement) {
      const c = getComputedStyle(p), b = rgba(c.backgroundColor), between = under.slice(0, Math.max(0, under.indexOf(p)));
      if (p !== e && ([...p.children].some(k => !k.contains(e) && painted(k) && hits(k, r)) || between.some(k => !k.contains(e) && painted(k)))) return unsure();
      if (c.backgroundImage !== "none" || !b || +c.opacity < 1) return unsure();
      if (b[3] === 1) return blend(stack, b);
      if (b[3]) { stack.push(b); clear *= 1 - b[3]; }
    }
    return null;
  };
  if (document.documentElement.scrollWidth > W + 1) out.add("Die Seite ist breiter als der Bildschirm (" + document.documentElement.scrollWidth + " statt " + W + ")");
  for (const e of document.querySelectorAll("body *")) {
    if (e.closest("svg, script, style, template, #spare, [hidden], .sr, #display, #design_fail") || e.closest("details:not([open]) > :not(summary)")) continue;
    const r = e.getBoundingClientRect(), c = getComputedStyle(e);
    if (!r.width || !r.height || c.visibility === "hidden") continue;
    const text = [...e.childNodes].some(n => n.nodeType === 3 && n.textContent.trim());
    if (text && /\b(NaN|undefined|null|Infinity)\b|\[object /.test([...e.childNodes].map(n => (n.nodeType === 3 ? n.textContent : "")).join(" "))) out.add("Rohwert statt Text: " + name(e) + said(e));
    let scrolls = false; for (let p = e.parentElement; p && p !== document.body; p = p.parentElement) if (getComputedStyle(p).overflowX !== "visible") { scrolls = true; break; }
    if (!scrolls && c.position !== "fixed" && !wide.some(x => x.contains(e)) && (r.right > W + 1 || r.left < -1)) { wide.push(e); out.add("Ragt aus dem Bild: " + name(e) + said(e)); }
    if (text && c.overflowX === "hidden" && e.scrollWidth > e.clientWidth + 1 && c.textOverflow !== "ellipsis" && c.webkitLineClamp === "none") out.add("Text abgeschnitten: " + name(e) + said(e));
    if (text && c.overflowX === "visible" && c.display !== "inline" && e.clientWidth && e.scrollWidth > e.clientWidth + 2) out.add("Text läuft aus seinem Feld: " + name(e) + said(e));
    if (touch && e.matches("button, select, input:not([type=checkbox], [type=radio], [type=range], [type=file]), .tile") && !e.matches(".linkbtn, .barcol") && r.height < 32) out.add("Zu klein für einen Finger (" + Math.round(r.height) + " Pixel hoch): " + name(e) + said(e));
    if (text && !e.matches(":disabled, :disabled *, option")) {
      const ink = rgba(c.color), back = ink && ground(e, r);
      if (back) {
        const [x, y] = [lum(over(ink, back)), lum(back)].sort((a, b) => b - a), v = (x + .05) / (y + .05), px = parseFloat(c.fontSize), least = px >= 24 || (px >= 18.6 && +c.fontWeight >= 700) ? 3 : 4.5;
        if (v < least - .05) out.add("Schlecht lesbar (" + v.toFixed(1).replace(".", ",") + " : 1, nötig " + String(least).replace(".", ",") + "): " + name(e) + said(e));
      }
    }
  }
  return [...out];
})()"""


def find_browser() -> str | None:
    """Path of a browser that speaks the DevTools protocol. The environment variable BROWSER_PATH goes first."""
    given = os.environ.get("BROWSER_PATH")
    if given:
        return given
    for place in PLACES:
        path = os.path.expandvars(place)
        if os.path.isfile(path):
            return path
    return next((hit for hit in map(shutil.which, BROWSERS) if hit), None)


class Tab:
    """One tab of the browser: a very small WebSocket client for the DevTools protocol."""

    def __init__(self, address: str):
        url = urlsplit(address)
        self.sock = socket.create_connection((url.hostname, url.port), timeout=30)
        self.buffer, self.count, self.problems = b"", 0, []
        key = base64.b64encode(os.urandom(16)).decode()
        self.sock.sendall((f"GET {url.path} HTTP/1.1\r\nHost: {url.netloc}\r\nUpgrade: websocket\r\nConnection: Upgrade\r\nSec-WebSocket-Key: {key}\r\nSec-WebSocket-Version: 13\r\n\r\n").encode())
        while b"\r\n\r\n" not in self.buffer:
            self.buffer += self.sock.recv(4096)
        head, self.buffer = self.buffer.split(b"\r\n\r\n", 1)
        if b" 101 " not in head.split(b"\r\n")[0]:
            raise RuntimeError("Der Browser nimmt keine Befehle an.")

    def _take(self, n: int) -> bytes:
        while len(self.buffer) < n:
            more = self.sock.recv(1 << 16)
            if not more:
                raise RuntimeError("Der Browser hat sich beendet.")
            self.buffer += more
        out, self.buffer = self.buffer[:n], self.buffer[n:]
        return out

    def _receive(self) -> dict:
        data = b""
        while True:
            first, second = self._take(2)
            size = second & 127
            if size > 125:
                size = struct.unpack("!H" if size == 126 else "!Q", self._take(2 if size == 126 else 8))[0]
            part, kind = self._take(size), first & 15
            if kind in (0, 1):
                data += part
                if first & 128:
                    return json.loads(data)

    def call(self, method: str, **params) -> dict:
        self.count += 1
        data, mask = json.dumps({"id": self.count, "method": method, "params": params}).encode(), os.urandom(4)
        size = bytes([128 | len(data)]) if len(data) < 126 else bytes([254]) + struct.pack("!H", len(data)) if len(data) < 65536 else bytes([255]) + struct.pack("!Q", len(data))
        self.sock.sendall(b"\x81" + size + mask + bytes(b ^ mask[i % 4] for i, b in enumerate(data)))
        while True:
            m = self._receive()
            if m.get("id") == self.count:
                if "error" in m:
                    raise RuntimeError(f"{method}: {m['error'].get('message')}")
                return m["result"]
            self._note(m)

    def _note(self, m: dict) -> None:
        """Errors and warnings of the page, wherever they come from."""
        p = m.get("params", {})
        if m.get("method") == "Runtime.exceptionThrown":
            d = p["exceptionDetails"]
            where = re.sub(r"^.*?//[^/]+/|\?.*$", "", d.get("url") or "")
            self.problems.append(f"Fehler im Skript: {(d.get('exception') or {}).get('description', d.get('text', '')).splitlines()[0]} ({where}, Zeile {d.get('lineNumber', 0) + 1})")
        elif m.get("method") == "Runtime.consoleAPICalled" and p["type"] in ("error", "warning"):
            self.problems.append("Konsole: " + " ".join(str(a.get("value", a.get("description", ""))) for a in p["args"])[:200])
        elif m.get("method") == "Log.entryAdded" and p["entry"]["level"] == "error":
            self.problems.append(f"Browser: {p['entry']['text'][:160]} {urlsplit(p['entry'].get('url', '')).path}")

    def run(self, script: str):
        r = self.call("Runtime.evaluate", expression=script, returnByValue=True, awaitPromise=True)
        if "exceptionDetails" in r:
            raise RuntimeError((r["exceptionDetails"].get("exception") or {}).get("description", "Fehler").splitlines()[0])
        return r["result"].get("value")

    def picture(self, path: Path) -> None:
        path.write_bytes(base64.b64decode(self.call("Page.captureScreenshot", format="png")["data"]))


class Walk:
    """Goes through a design in one window size."""

    def __init__(self, tab: Tab, base: str, design: str, size: tuple, out: Path):
        self.tab, self.base, self.design, self.out = tab, base, design, out
        self.label, self.width, self.height, self.pictures = size
        self.found: list[tuple[str, str]] = []
        self.shots: list[tuple[str, Path]] = []

    def open(self, query: str) -> None:
        self.tab.call("Page.navigate", url=f"{self.base}/?demo={query}&at=15&design={self.design}")
        for _ in range(60):
            time.sleep(.1)
            if self.tab.run("document.readyState === 'complete' && typeof view !== 'undefined' && view !== 'wait' && view !== ''"):
                break
        time.sleep(1.3)                                                    # the demo answers with a small delay, like a real hub

    def look(self, title: str) -> None:
        for text in [*self.tab.problems, *self.tab.run(INSPECT)]:
            self.found.append((title, text))
        self.tab.problems.clear()
        if self.pictures:
            path = self.out / f"{self.label}-{len(self.shots) + 1:02}-{re.sub(r'[^a-z0-9]+', '-', title.lower().translate(str.maketrans({'ä': 'ae', 'ö': 'oe', 'ü': 'ue', 'ß': 'ss'}))).strip('-')}.png"
            self.tab.picture(path)
            self.shots.append((title, path))

    def go(self) -> None:
        phone = self.width < 700
        for method in ("Page", "Runtime", "Log"):
            self.tab.call(f"{method}.enable")
        self.tab.call("Emulation.setDeviceMetricsOverride", width=self.width, height=self.height, deviceScaleFactor=1, mobile=phone)
        self.tab.call("Emulation.setTouchEmulationEnabled", enabled=phone)
        self.tab.call("Emulation.setEmulatedMedia", features=[{"name": "prefers-reduced-motion", "value": "reduce"}])      # nothing in the middle of a movement
        self.tab.call("Emulation.setFocusEmulationEnabled", enabled=True)      # several tabs are at work at once, each shall think it is the one in front
        self.open("both")
        if (used := self.tab.run("PccDesign.id")) != self.design:
            raise RuntimeError(f"Der Hub zeigt „{used}“ statt „{self.design}“. Erst die Fehler aus design.py check beheben.")
        self.look("Startseite")
        if not self.tab.run("[...document.querySelectorAll('[data-do=view]')].some(e => e.offsetParent)"):
            self.found.append(("Startseite", 'Kein Knopf mit data-do="view" zu sehen: Von hier kommt man nicht zurück zur Auswahl.'))
        # areas and what is on their sub pages
        for area, subs in self.tab.run("views.filter(v => v.dataset.view !== HOME).map(v => [v.dataset.view, [...v.querySelectorAll('[data-sub]')].map(s => s.dataset.sub)])"):
            for sub in subs or [""]:
                self.tab.run(f"showTab({json.dumps(area)}); if ({json.dumps(sub)}) {{ showSub({json.dumps(sub)}); place(); }} document.querySelectorAll('.view:not([hidden]) details').forEach(d => {{ d.open = true; }})")
                time.sleep(.7)
                self.look(f"Bereich {area}" + (f", {sub}" if sub else ""))
        # parts: what a message like "GPU sehr heiß" opens
        backed = False
        for part in PARTS:
            # took: the design opened the part itself, instead of leaving it to the hub
            state = self.tab.run(f"""(() => {{ showTab(HOME); closePart(); const e = partEl({json.dumps(part)}), hook = PccDesign.openPart; let took = false;
                if (hook) PccDesign.openPart = id => {{ const r = hook(id); took = r !== false; return r; }};
                if (e || hook) openPart({json.dumps(part)});
                PccDesign.openPart = hook; return {{ there: !!e || took, took, part: PccDesign.part }}; }})()""")
            if not state["there"]:
                self.found.append((f"Bauteil {part}", f"Kein Element mit data-part=\"{part}\": Links aus Meldungen dorthin laufen ins Leere."))
                continue
            if state["took"] and not state["part"]:
                self.found.append((f"Bauteil {part}", "openPart öffnet das Bauteil, setzt aber PccDesign.part nicht: Die Zurück-Taste verlässt dann das Dashboard."))
            time.sleep(.8)
            if not self.tab.run(f"(() => {{ const e = [...document.querySelectorAll('.view [data-part~={part}]')].find(x => x.offsetParent); if (!e) return false; const r = e.getBoundingClientRect(); return r.top < innerHeight * .8 && r.bottom > 0; }})()"):
                self.found.append((f"Bauteil {part}", "Nach dem Öffnen ist das Bauteil nicht im Bild."))
            self.look(f"Bauteil {part}")
            if not backed and state["took"] and state["part"]:              # opened by the design itself: the back button has to close it
                backed = True
                for step in ("closePart()", f"openPart({json.dumps(part)})", "history.back()"):      # from the start page, step by step like a person
                    self.tab.run(step)
                    time.sleep(.6)
                if self.tab.run("PccDesign.part"):
                    self.found.append((f"Bauteil {part}", "Die Zurück-Taste schließt das geöffnete Bauteil nicht."))
        self.tab.run("closePart(); showTab(HOME); openView()")
        time.sleep(.5)
        self.look("Fenster Ansicht")
        for query, title in STATES:
            self.open(query)
            self.look(title)

    def sheet(self) -> Path:
        """All pictures on one page, small enough to take in at once."""
        cell, per_row = (236, 8) if self.width < 700 else (480, 4)
        high = round(cell * self.height / self.width)
        cells = "".join(f'<figure><img src="data:image/png;base64,{base64.b64encode(p.read_bytes()).decode()}"><figcaption>{t}</figcaption></figure>' for t, p in self.shots)
        rows = -(-len(self.shots) // per_row)
        w, h = per_row * (cell + 12) + 12, rows * (high + 36) + 12
        self.tab.call("Emulation.setDeviceMetricsOverride", width=w, height=h, deviceScaleFactor=1, mobile=False)
        self.tab.call("Page.navigate", url="about:blank")
        frame = self.tab.call("Page.getFrameTree")["frameTree"]["frame"]["id"]
        self.tab.call("Page.setDocumentContent", frameId=frame, html=f"<style>body{{margin:0;padding:12px;display:grid;grid-template-columns:repeat({per_row},{cell}px);gap:0 12px;background:#555;color:#fff;font:14px/24px sans-serif}}figure{{margin:0 0 12px}}img{{display:block;width:{cell}px;height:{high}px}}</style>{cells}")
        for _ in range(50):
            if self.tab.run("document.images.length > 0 && [...document.images].every(i => i.complete)"):
                break
            time.sleep(.1)
        path = self.out / f"{self.label}.png"
        self.tab.picture(path)
        return path


def look(folder: Path, out: Path | None = None) -> int:
    folder = folder.resolve()
    inside, browser = folder.parent == webui.BUILTIN, find_browser()
    if not (folder / "design.json").is_file():
        print(f"{folder}: kein Ordner mit einem Design")
        return 1
    if not browser:
        print("Kein Chrome, Chromium oder Edge gefunden. Den Pfad kannst du in BROWSER_PATH angeben.")
        return 1
    out = (out or Path(tempfile.gettempdir()) / "pcc-design" / folder.name).resolve()
    out.mkdir(parents=True, exist_ok=True)
    for old in out.glob("*.png"):
        old.unlink()

    class Handler(serve_demo.Handler):
        designs = webui.Designs(None if inside else folder.parent)

    server = serve_demo.Server(("127.0.0.1", 0), Handler)
    threading.Thread(target=server.serve_forever, daemon=True).start()
    with tempfile.TemporaryDirectory(prefix="pcc-look-", ignore_cleanup_errors=True) as profile:
        process = subprocess.Popen([browser, "--headless=new", "--remote-debugging-port=0", f"--user-data-dir={profile}", "--no-first-run", "--no-default-browser-check", "--hide-scrollbars", "--mute-audio",
                                    "--disable-extensions", "--disable-background-timer-throttling", "--disable-renderer-backgrounding", "--disable-backgrounding-occluded-windows",
                                    "--enable-unsafe-swiftshader", "about:blank"], stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
        try:
            port_file = Path(profile) / "DevToolsActivePort"
            for _ in range(150):
                if port_file.is_file() and port_file.read_text().strip():
                    break
                time.sleep(.1)
            else:
                print("Der Browser ist nicht gestartet.")
                return 1
            port = port_file.read_text().split()[0]
            walks, crashed = [], []
            for size in SIZES:
                with urllib.request.urlopen(urllib.request.Request(f"http://127.0.0.1:{port}/json/new?about:blank", method="PUT")) as r:
                    walks.append(Walk(Tab(json.load(r)["webSocketDebuggerUrl"]), f"http://127.0.0.1:{server.server_port}", folder.name, size, out))

            def work(w: Walk) -> None:
                try:
                    w.go()
                except (RuntimeError, OSError) as e:
                    crashed.append(f"{w.label}: {e}")
            threads = [threading.Thread(target=work, args=(w,)) for w in walks]
            for t in threads:
                t.start()
            for t in threads:
                t.join()
            sheets = [w.sheet() for w in walks if w.shots]
        finally:
            process.terminate()
            process.wait(10)
            server.shutdown()

    # one line per cause: the same kind of finding at the same kind of element, whatever it says and wherever it was seen
    groups: dict[str, tuple[str, list[str], set[str]]] = {}
    for w in walks:
        for title, text in w.found:
            first, places, others = groups.setdefault(re.sub(r"[\d.,]+", "0", re.sub(r" „.*$", "", text)), (text, [], set()))
            others.add(re.sub(r"[\d.,]+", "0", text))
            if (place := f"{title} ({w.label})") not in places:
                places.append(place)
    for text, places, others in groups.values():
        print(f"  {text}" + (f" und {len(others) - 1} weitere dieser Art" if len(others) > 1 else ""))
        print(f"      {', '.join(places[:3])}" + (f" und {len(places) - 3} weitere Stellen" if len(places) > 3 else ""))
    for text in crashed:
        print("  Abgebrochen, " + text)
    print(f"{folder.name}: " + (f"{len(groups)} Funde" if len(groups) != 1 else "1 Fund") + f" in {len(SIZES)} Fenstergrößen. Bewegung war dabei abgeschaltet, sie ist nicht geprüft.")
    print("Bilder:  " + "\n         ".join(map(str, sheets)) + f"\n         einzeln in {out}")
    return 1 if groups or crashed else 0


if __name__ == "__main__":
    sys.exit(look(Path(sys.argv[1]), Path(sys.argv[2]) if len(sys.argv) > 2 else None))
