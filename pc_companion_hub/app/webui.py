"""The web page of the hub: finds the designs and puts the page together.

A design decides how the dashboard looks and where things are; what it can do stays the same. It is a folder with a ``design.json``.
The ones that come with the hub live in ``app/designs``, own ones in ``/config/designs``. How to build one: DESIGNS.md.

    page.html (frame)  +  layout.html of the design  +  blocks/*.html (markup of the functions)  ->  the page

A layout arranges ready-made blocks (``<!-- include games -->``) instead of copying their markup. Blocks it leaves out end up in a
hidden corner of the page, so the scripts always find their elements and a design cannot break a function by forgetting it.

Standard library only: dev/serve_demo.py and dev/design.py use this module without the hub.
"""
from __future__ import annotations

import difflib
import hashlib
import json
import logging
import re
import textwrap
from collections import Counter
from dataclasses import dataclass, field
from pathlib import Path

log = logging.getLogger("pc-companion-hub")

APP = Path(__file__).resolve().parent
STATIC, BLOCKS, BUILTIN, FRAME = APP / "static", APP / "blocks", APP / "designs", APP / "page.html"
FALLBACK = "diorama"          # always there, used when nothing else fits
COOKIE = "pcc_design"
API = 1                       # what a design may rely on (DESIGNS.md); raised only by changes that break existing designs

# Core scripts in load order. They work with every design; the scripts of the design run after them.
SCRIPTS = (
    "ui.js", "design.js", "app.js", "pin.js", "values.js", "chart.js", "guard.js", "scenes.js", "schedules.js", "energy.js", "deeplink.js", "actions.js",
    "upload.js", "browse.js", "monitor.js", "remote.js", "devices.js", "agentfx.js", "gallery.js", "claude.js", "agentinfo.js", "hubinfo.js",
    "selftest.js", "practice.js", "fps.js", "display.js", "inbox.js", "steam.js", "history.js", "top.js", "command.js", "back.js",
)
FRAME_BLOCKS = ("icons", "windows", "display")                          # page.html places these itself
SLOTS = ("view-options", "viewer-actions")                              # empty here, a design may fill them
# What every layout needs, with the reason for the author of a design
NEEDED_BLOCKS = {
    "login": "ohne ihn kann sich niemand anmelden", "overview": "die Übersicht bei mehreren PCs",
    "offline": "die Seite, wenn der PC aus ist", "waking": "die Seite, während der PC startet",
}
NEEDED_IDS = {
    "host": "Name des PCs", "badge": "Zustand des PCs", "tabs": "Navigation", "pcbar": "Auswahl bei mehreren PCs",
    "warn": "Hinweis bei unpassenden Versionen", "live": "alles, was bei laufendem PC zu sehen ist",
}
KEYS = {"api", "name", "description", "extends", "order", "theme_color", "styles", "scripts", "preload", "preview"}

ID = re.compile(r"[a-z0-9](?:[a-z0-9-]{0,38}[a-z0-9])?")
INCLUDE = re.compile(r"([ \t]*)<!--\s*include\s+([\w-]+)\s*-->")
COMMENT = re.compile(r"[ \t]*<!--(?!\s*include\s).*?-->\n?", re.S)
HTML_ID = re.compile(r"""(?<![\w-])id=["']([^"']+)["']""")
TYPES = {
    ".js": "text/javascript", ".css": "text/css", ".json": "application/json", ".svg": "image/svg+xml", ".webp": "image/webp",
    ".png": "image/png", ".jpg": "image/jpeg", ".woff2": "font/woff2", ".bin": "application/octet-stream",
}


@dataclass
class Design:
    id: str
    folder: Path
    own: bool = False
    name: str = ""
    text: str = ""
    extends: str = ""
    order: int = 50
    theme: str = ""
    styles: list[str] = field(default_factory=list)
    scripts: list[str] = field(default_factory=list)
    preload: list[str] = field(default_factory=list)
    preview: str = ""
    errors: list[str] = field(default_factory=list)


@dataclass
class Built:
    """A design ready to serve: markup without the parts that differ from request to request."""
    layout: str = ""
    spare: str = ""
    frame: dict[str, str] = field(default_factory=dict)
    styles: list[tuple[Design, str]] = field(default_factory=list)
    scripts: list[tuple[Design, str]] = field(default_factory=list)
    preload: list[tuple[Design, str]] = field(default_factory=list)
    theme: str = ""
    left_out: list[str] = field(default_factory=list)
    errors: list[str] = field(default_factory=list)


class Unreadable(Exception):
    """A file of a design cannot be read. The text is for its author."""


def read(path: Path) -> str:
    try:
        return path.read_text(encoding="utf-8-sig").replace("\r\n", "\n")
    except UnicodeDecodeError:
        raise Unreadable(f"{path.name} ist nicht in UTF-8 gespeichert.") from None
    except OSError:
        raise Unreadable(f"{path.name} ist nicht lesbar.") from None


def close(word: str, words) -> str:
    """' Gemeint: x?' when the word looks like a typo."""
    hit = difflib.get_close_matches(word, list(words), 1, 0.6)
    return f" Gemeint: {hit[0]}?" if hit else ""


def core_blocks() -> list[str]:
    return sorted(p.stem for p in BLOCKS.glob("*.html"))


def about(name: str) -> str:
    """What a core block is for: the comment in its first line."""
    m = re.match(r"<!--\s*[\w-]+:\s*(.*?)\s*-->", read(BLOCKS / f"{name}.html"))
    return m.group(1) if m else ""


def read_design(folder: Path, own: bool = False) -> Design:
    """design.json of a folder. Problems are collected in ``errors`` in plain German: the chooser shows them to the author."""
    d = Design(id=folder.name, folder=folder, own=own, name=folder.name)
    bad = d.errors.append
    if not ID.fullmatch(d.id):
        bad("Der Ordnername darf nur aus Kleinbuchstaben, Ziffern und Bindestrichen bestehen.")
    if not (folder / "design.json").is_file():
        bad("design.json fehlt.")
        return d
    try:
        raw = json.loads(read(folder / "design.json"))
    except json.JSONDecodeError as e:
        bad(f"design.json ist kein gültiges JSON (Zeile {e.lineno}, Spalte {e.colno}).")
        return d
    except Unreadable as e:
        bad(str(e))
        return d
    if not isinstance(raw, dict):
        bad("design.json muss ein Objekt { … } enthalten.")
        return d
    for key in sorted(set(raw) - KEYS):
        bad(f"design.json: Den Eintrag „{key}“ gibt es nicht.{close(key, KEYS)}")

    def text(key: str, limit: int) -> str:
        v = raw.get(key, "")
        if not isinstance(v, str) or len(v) > limit:
            bad(f"design.json: „{key}“ muss ein Text mit höchstens {limit} Zeichen sein.")
            return ""
        return v.strip()

    def files(key: str, default: str) -> list[str]:
        v = raw.get(key, [default] if (folder / default).is_file() else [])
        if not isinstance(v, list) or not all(isinstance(x, str) for x in v):
            bad(f"design.json: „{key}“ muss eine Liste von Dateinamen sein.")
            return []
        for x in v:
            if not inside(folder, x):
                bad(f"design.json: {x} (bei „{key}“) liegt nicht im Ordner.")
        return v

    d.name = text("name", 40) or d.name
    d.text = text("description", 200)
    d.extends = text("extends", 40)
    d.theme = text("theme_color", 7)
    if d.theme and not re.fullmatch(r"#[0-9a-fA-F]{6}", d.theme):
        bad("design.json: „theme_color“ braucht die Form #1a2b3c.")
        d.theme = ""
    if isinstance(raw.get("order", 50), int):
        d.order = raw.get("order", 50)
    api = raw.get("api", API)
    if not isinstance(api, int) or api > API:
        bad("Das Design ist für eine neuere Version des Hubs gebaut.")
    d.styles, d.scripts, d.preload = files("styles", "style.css"), files("scripts", "script.js"), files("preload", "")
    d.preview = text("preview", 80) or next((n for n in ("preview.webp", "preview.png", "preview.jpg") if (folder / n).is_file()), "")
    if d.preview and not inside(folder, d.preview):
        d.preview = ""                                                  # only decoration: the chooser shows a plain field instead
    return d


def inside(folder: Path, rel: str) -> Path | None:
    """The file ``rel`` of a folder, or None if it is missing or points outside."""
    if not rel or rel.startswith(("/", "\\")) or any(part.startswith(".") for part in re.split(r"[\\/]", rel)):
        return None
    p = folder / rel
    try:
        ok = p.is_file() and p.resolve().is_relative_to(folder.resolve())
    except (OSError, ValueError):
        return None
    return p if ok else None


class Designs:
    """All designs, built-in and own ones. Changes to own files show with the next reload of the page, no restart needed."""

    def __init__(self, own: Path | None = None, default: str | None = None, builtin: Path = BUILTIN):
        self.own, self.builtin = own, builtin
        self.default = (default or "").strip() or FALLBACK
        self._built: dict[str, tuple[tuple, Built]] = {}
        self._hash: dict[Path, tuple[tuple, str]] = {}
        self._told: set[str] = set()

    # ---- finding

    def scan(self) -> list[Design]:
        """Every design in the order of the chooser. An own folder may not take the name of a built-in design."""
        found, taken = [], set()
        for root, own in ((self.builtin, False), (self.own, True)):
            try:
                folders = sorted(p for p in root.iterdir() if p.is_dir() and p.name[0] not in "._") if root and root.is_dir() else []
            except OSError as e:
                log.warning("Ordner %s nicht lesbar: %s", root, e)
                continue
            for folder in folders:
                d = read_design(folder, own)
                if d.id in taken:
                    d.errors.append(f"Den Namen „{d.id}“ hat schon ein mitgeliefertes Design. Bitte den Ordner umbenennen.")
                taken.add(d.id)
                found.append(d)
        return sorted(found, key=lambda d: (d.own, d.order, d.name.lower()))

    @staticmethod
    def index(designs: list[Design]) -> dict[str, Design]:
        """By id; with a double name the built-in design wins."""
        return {d.id: d for d in sorted(designs, key=lambda d: d.own, reverse=True)}

    def chain(self, design: Design, known: dict[str, Design], errors: list[str]) -> list[Design]:
        """The design and what it is based on, the base first."""
        out, d = [design], design
        while d.extends:
            parent, where = known.get(d.extends), "design.json" if d is design else f"design.json von „{d.name}“"
            if parent is None:
                errors.append(f"{where}: Das Grunddesign „{d.extends}“ gibt es nicht.{close(d.extends, known)}")
                break
            if parent in out:
                errors.append(f"{where}: „extends“ führt im Kreis.")
                break
            if parent.errors:
                errors.append(f"Das Grunddesign „{parent.name}“ hat selbst Fehler: {parent.errors[0]}")
            out.insert(0, parent)
            d = parent
        return out

    # ---- building

    def build(self, design: Design, known: dict[str, Design]) -> Built:
        """Markup of a design, cached until one of its files (or a block of the hub) changes. Never raises: whatever is wrong with an own
        design ends up in its ``errors``, the others stay usable."""
        errors, key = list(design.errors), str(design.folder)
        try:
            chain = self.chain(design, known, errors)
            mark = tuple(self._mark(p) for folder in [BLOCKS, *(d.folder for d in chain)] for p in sorted(folder.rglob("*")) if p.is_file()) + tuple(errors)
            if key not in self._built or self._built[key][0] != mark:
                self._built[key] = (mark, self._compose(chain, errors))
            built = self._built[key][1]
        except Unreadable as e:
            built = Built(errors=[*errors, str(e)])
        except OSError as e:                                            # a file vanished in the middle, or the share is gone
            built = Built(errors=[*errors, f"Eine Datei ist nicht lesbar ({e.__class__.__name__})."])
        if built.errors and key not in self._told:
            self._told.add(key)
            log.warning("Design „%s“ hat Fehler und lässt sich nicht wählen: %s", design.name, " | ".join(built.errors))
        return built

    @staticmethod
    def _mark(p: Path) -> tuple:
        s = p.stat()
        return str(p), s.st_mtime_ns, s.st_size

    def _compose(self, chain: list[Design], errors: list[str]) -> Built:
        b, core = Built(errors=errors), core_blocks()
        used: Counter[str] = Counter()
        home = next((d for d in reversed(chain) if (d.folder / "layout.html").is_file()), None)
        # Scripts belong to the layout they were written for, and what a design puts into a slot belongs to its scripts: a design with an
        # own layout starts without those of its base.
        active = chain[chain.index(home):] if home else chain

        def markup(name: str) -> str | None:
            """A block: the version of the design, else that of its base, else the one of the hub."""
            for d in reversed(active if name in SLOTS else chain):
                p = d.folder / "blocks" / f"{name}.html"
                if p.is_file():
                    text = read(p)
                    if name in core:
                        lost = sorted(set(HTML_ID.findall(read(BLOCKS / f"{name}.html"))) - set(HTML_ID.findall(text)))
                        if lost:
                            errors.append(f"Baustein {name}: Es fehlen Elemente mit id={', '.join(lost)}. Was nicht zu sehen sein soll, bekommt „hidden“.")
                    return text
            return read(BLOCKS / f"{name}.html") if name in core else None

        def expand(text: str, where: str, path: tuple[str, ...] = ()) -> str:
            def put(m: re.Match) -> str:
                name = m.group(2)
                part = None if name in path else markup(name)
                if name in path:
                    errors.append(f"{where}: Der Baustein {name} enthält sich selbst.")
                elif part is None:
                    errors.append(f"{where}: Den Baustein „{name}“ gibt es nicht.{close(name, core)}")
                if part is None:
                    return ""
                used[name] += 1
                return textwrap.indent(expand(part, f"Baustein {name}", (*path, name)).strip("\n"), m.group(1))
            return INCLUDE.sub(put, COMMENT.sub("", text))

        if home is None:
            errors.append("Es fehlt eine layout.html oder ein Grunddesign („extends“ in design.json).")
        else:
            b.layout = expand(read(home.folder / "layout.html"), "layout.html").strip("\n")
        for name, why in NEEDED_BLOCKS.items():
            if home and not used[name]:
                errors.append(f"layout.html: Es fehlt <!-- include {name} --> ({why}).")
        have = set(HTML_ID.findall(b.layout))
        for ident, why in NEEDED_IDS.items():
            if home and ident not in have:
                errors.append(f"layout.html: Es fehlt ein Element mit id=\"{ident}\" ({why}).")
        if home and not re.search(r"""<\w+[^>]*class=["'][^"']*\bview\b[^>]*data-view=|<\w+[^>]*data-view=[^>]*class=["'][^"']*\bview\b""", b.layout):
            errors.append("layout.html: Es fehlt mindestens ein Bereich, <div class=\"view\" data-view=\"…\">.")

        b.frame = {name: expand(f"<!-- include {name} -->", "Rahmen") for name in FRAME_BLOCKS}
        b.left_out = [n for n in core if not used[n] and n not in SLOTS]
        b.spare = "\n".join(expand(f"  <!-- include {n} -->", "Ersatzteile") for n in b.left_out)
        for name, count in used.items():
            if count > 1:
                errors.append(f"Der Baustein {name} ist {count}-mal eingebaut, er darf nur einmal vorkommen.")
        ids = Counter(HTML_ID.findall("\n".join([b.layout, b.spare, *b.frame.values()])))
        twice = sorted(i for i, n in ids.items() if n > 1)
        if twice and all(n == 1 for n in used.values()):
            errors.append(f"Diese id kommt mehrfach vor: {', '.join(twice[:6])}.")

        b.styles = [(d, f) for d in chain for f in d.styles]
        b.scripts = [(d, f) for d in active for f in d.scripts]
        b.preload = [(d, f) for d in chain for f in d.preload]
        b.theme = next((d.theme for d in reversed(chain) if d.theme), "#101418")
        return b

    # ---- serving

    def version(self, path: Path) -> str:
        """Short hash of a file. It goes into the address, so browsers keep files for good and still see every change at once."""
        s = path.stat()
        mark = (s.st_mtime_ns, s.st_size)
        if path not in self._hash or self._hash[path][0] != mark:
            self._hash[path] = (mark, hashlib.sha256(path.read_bytes()).hexdigest()[:10])
        return self._hash[path][1]

    def url(self, design: Design | None, rel: str, plain: bool = False) -> str:
        """Address of a file of a design, or of the core (None). plain: without version, for files that styles and scripts ask for."""
        path, address = (STATIC / rel, rel) if design is None else (design.folder / rel, f"designs/{design.id}/{rel}")
        return address if plain else f"{address}?v={self.version(path)}"

    def pick(self, wanted: str | None, known: dict[str, Design]) -> tuple[Design, Built, str]:
        """The design for a request and, if it is not the wanted one, a note why."""
        note = ""
        for name in (wanted, self.default, FALLBACK):
            if not name:
                continue
            d = known.get(name)
            b = self.build(d, known) if d else None
            if b and not b.errors:
                return d, b, note
            note = note or (f"Das Design „{d.name}“ hat einen Fehler: {b.errors[0]}" if b else f"Das Design „{name[:40]}“ gibt es hier nicht mehr.")
        raise RuntimeError(f"Kein Design verwendbar: {note}")

    def page(self, wanted: str | None = None) -> tuple[str, str]:
        """The complete page and the id of the design it shows."""
        designs = self.scan()
        known = self.index(designs)
        design, b, note = self.pick(wanted, known)
        listing = []
        for d in designs:
            errors = self.build(d, known).errors
            listing.append({"id": d.id, "name": d.name, "text": d.text, "own": d.own, "error": errors[0] if errors else "",
                            "theme": d.theme, "preview": self.url(d, d.preview) if d.preview else ""})
        data = json.dumps({"current": design.id, "note": note, "list": listing}, ensure_ascii=False).replace("<", "\\u003c")
        head = [f'<link rel="preload" href="{self.url(d, f, plain=True)}" as="font" type="font/woff2" crossorigin>' for d, f in b.preload]
        head += [f'<link rel="stylesheet" href="{self.url(d, f)}">' for d, f in [(None, "base.css"), *b.styles]]
        scripts = [f'<script src="{self.url(d, f)}"></script>' for d, f in [*((None, s) for s in SCRIPTS), *b.scripts]]
        parts = {"design": design.id, "theme": b.theme, "head": "\n".join(head), "layout": b.layout, "spare": b.spare, "data": data, "scripts": "\n".join(scripts), **b.frame}
        return re.sub(r"\{\{(\w+)\}\}", lambda m: parts[m.group(1)], COMMENT.sub("", read(FRAME))), design.id

    def folder(self, design_id: str) -> Path | None:
        """Folder with the files of a design, for the address /designs/<id>/…"""
        if ID.fullmatch(design_id):
            for root in (self.builtin, self.own):
                if root is not None and (root / design_id / "design.json").is_file():
                    return root / design_id
        return None

    def cache_control(self, path: Path, given: str | None) -> str:
        """Files asked for with their current version never change; everything else is checked with the hub every time."""
        return "public, max-age=31536000, immutable" if given and path.is_file() and given == self.version(path) else "no-cache"

    def service_worker(self, wanted: str | None = None) -> str:
        """sw.js with the list of files for the start without a connection: the core and the design this device uses.
        The name of the cache is made from their versions, so nobody has to remember to raise a number."""
        known = self.index(self.scan())
        design, b, _ = self.pick(wanted, known)
        chain = self.chain(design, known, [])
        files = [self.url(d, f) for d, f in [(None, "base.css"), *((None, s) for s in SCRIPTS), *b.styles, *b.scripts]]
        listed = {(d.id, f) for d, f in [*b.styles, *b.scripts]} | {(d.id, d.preview) for d in chain}
        rest = [(None, p.name) for p in sorted(STATIC.iterdir()) if p.suffix in (".png", ".svg", ".webmanifest")]
        rest += [(d, rel) for d in chain for p in sorted(d.folder.rglob("*")) if p.is_file() and p.suffix in TYPES and p.suffix != ".json"
                 and (d.id, rel := p.relative_to(d.folder).as_posix()) not in listed]          # fonts, pictures, data
        mark = hashlib.sha256("\n".join([*files, *(self.url(d, f) for d, f in rest)]).encode()).hexdigest()[:12]
        shell = ["./", *files, *(self.url(d, f, plain=True) for d, f in rest)]
        line = f"const CACHE = \"pcc-shell-{mark}\", SHELL = {json.dumps(shell, ensure_ascii=False)};"
        text, n = re.subn(r"^const CACHE = .*$", lambda _: line, read(STATIC / "sw.js"), count=1, flags=re.M)
        if n != 1:
            raise RuntimeError("sw.js: line with CACHE is missing")
        return text


def prepare(own: Path) -> None:
    """Creates the folder for own designs with a short note, if Home Assistant has mapped one (config.yaml, map: app_config)."""
    if not own.parent.is_dir() or own.exists():
        return
    try:
        own.mkdir()
        (own / "LIESMICH.txt").write_text(NOTE, encoding="utf-8")
    except OSError as e:
        log.warning("Ordner für eigene Designs nicht anlegbar: %s", e)


NOTE = """Eigene Designs für PC-Companion
===============================

Jeder Ordner hier ist ein Design. Das kleinste besteht aus zwei Dateien, zum Beispiel:

  abend/design.json    { "name": "Abend", "extends": "schlicht" }
  abend/style.css      :root { --bg: #0b1020; --front: #141b31; --bar: #0b1020; --accent: #9db4ff; --primary: #9db4ff; --ok: #9db4ff; }

Danach im Dashboard das Auge antippen: Unter „Design“ steht „Abend“ zur Wahl. Hat ein Design einen Fehler, steht dort, welcher.
Ordner, deren Name mit einem Unterstrich beginnt, werden übergangen.

Anleitung Schritt für Schritt: https://github.com/Cyborg11/ha-addons/blob/main/pc_companion_hub/DESIGN-GUIDE.md
Nachschlagen: https://github.com/Cyborg11/ha-addons/blob/main/pc_companion_hub/DESIGNS.md

Ein Design kann Skripte enthalten, und die dürfen im Dashboard alles, was du darfst. Nimm deshalb nur Designs, denen du vertraust.
"""
