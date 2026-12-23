"""Helper for building designs (DESIGNS.md).

    python dev/design.py new NAME [--extends schlicht] [--into FOLDER]    a new folder with design.json and style.css
    python dev/design.py check [FOLDER ...]                               looks for mistakes; without a folder: all built-in designs
    python dev/design.py look FOLDER [--out FOLDER]                       opens it in a browser: pictures of every state, and what sticks out or is hard to read
    python dev/design.py blocks                                           the blocks a layout can include

To see a design while working on it: python dev/serve_demo.py --watch
Development only, the add-on image does not contain this folder. Output is German, it is for the author of a design.
"""
from __future__ import annotations

import argparse
import json
import re
import sys
from pathlib import Path

DEV = Path(__file__).resolve().parent
sys.path.insert(0, str(DEV.parent))
from app import webui  # noqa: E402

# text colour, ground, lowest contrast (WCAG AA for normal text)
PAIRS = [("ink", "bg", 4.5), ("ink", "front", 4.5), ("ink2", "bg", 4.5), ("ink2", "front", 4.5), ("ink3", "bg", 4.5), ("ink3", "front", 4.5),
         ("ink", "front2", 4.5), ("ink2", "bar", 4.5), ("accent", "front", 4.5), ("accent-ink", "accent", 4.5), ("ok", "front", 4.5), ("warn", "front", 4.5), ("crit", "front", 4.5)]


def root_block(css: str) -> str:
    """The first :root { … } of a style sheet."""
    m = re.search(r"^:root \{\n.*?^\}\n", css, re.S | re.M)
    return m.group(0) if m else ":root {\n}\n"


def variables(sheets: list[str]) -> dict[str, str]:
    """Custom properties of :root outside of media queries, later sheets win."""
    out: dict[str, str] = {}
    for css in sheets:
        css = re.sub(r"/\*.*?\*/", "", css, flags=re.S)
        for body in re.findall(r"(?:^|[}\n;])\s*:root\s*\{([^{}]*)\}", css):
            out.update({k: v.strip() for k, v in re.findall(r"--([\w-]+)\s*:\s*([^;]+)", body)})
    return out


def colour(name: str, values: dict[str, str]) -> tuple[float, float, float] | None:
    """A variable as red, green, blue (0 to 255); what shines through is mixed with the page. None if it is not a plain colour."""
    v = values.get(name, "")
    for _ in range(5):
        m = re.fullmatch(r"var\(--([\w-]+)\)", v)
        if not m:
            break
        v = values.get(m.group(1), "")
    if re.fullmatch(r"#[0-9a-fA-F]{3}", v):
        v = "#" + "".join(2 * c for c in v[1:])
    if m := re.fullmatch(r"#([0-9a-fA-F]{6})", v):
        return tuple(int(m.group(1)[i:i + 2], 16) for i in (0, 2, 4))
    if m := re.fullmatch(r"rgba?\(\s*(\d+)[ ,]+(\d+)[ ,]+(\d+)(?:[ ,/]+(\d*\.?\d+))?\s*\)", v):
        a, page = float(m.group(4) or 1), colour("bg", values) if name != "bg" else None
        return tuple(a * float(x) + (1 - a) * y for x, y in zip(m.groups()[:3], page)) if page else tuple(float(x) for x in m.groups()[:3])
    return None


def contrast(a: tuple[float, float, float], b: tuple[float, float, float]) -> float:
    def lum(c: tuple[float, float, float]) -> float:
        r, g, b_ = ((x / 255 / 12.92) if x / 255 <= .04045 else ((x / 255 + .055) / 1.055) ** 2.4 for x in c)
        return .2126 * r + .7152 * g + .0722 * b_
    x, y = sorted((lum(a) + .05, lum(b) + .05), reverse=True)
    return x / y


def hints(designs: webui.Designs, design: webui.Design) -> list[str]:
    """What works, but probably is not meant: unknown values, addresses in the internet, weak contrast, blocks left out."""
    known = designs.index(designs.scan())
    built, out = designs.build(design, known), []
    keys = set(re.findall(r'^ {4}"([a-z]+\.[a-z_]+)": \{', webui.read(webui.STATIC / "values.js"), re.M))
    for key in sorted({v.split()[0] for v in re.findall(r'data-(?:value|unit|text|fill|level|if|line)="([^"]+)"', built.layout) if v.strip()}):
        if not key.startswith(".") and key not in keys:
            out.append(f"Den Wert „{key}“ gibt es nicht.{webui.close(key, keys)}")
    sheets = [webui.read(webui.STATIC / "base.css"), *(webui.read(d.folder / f) for d, f in built.styles)]
    own = "\n".join(webui.read(design.folder / f) for f in design.styles)
    if re.search(r"url\(\s*[\"']?https?:|@import", own):
        out.append("style.css lädt etwas aus dem Internet: Ohne Verbindung fehlt es, und der fremde Server erfährt von jedem Aufruf. Besser in den Ordner legen.")
    values = variables(sheets)
    if design.theme and design.extends in known and design.theme == known[design.extends].theme and values.get("bg", design.theme) != design.theme:
        out.append("design.json: „theme_color“ ist noch die Farbe des Grunddesigns, sie färbt die Browser-Leiste am Handy. Meist passt der Wert von --bg.")
    for ink, ground, least in PAIRS:
        a, b = colour(ink, values), colour(ground, values)
        if a and b and contrast(a, b) < least:
            out.append(f"Schwacher Kontrast: --{ink} auf --{ground} hat {contrast(a, b):.1f} : 1, gut lesbar ist Text ab {least:.1f} : 1.".replace(".", ",", 2))
    if design.text.startswith("Beruht auf "):
        out.append("design.json: Die Beschreibung ist noch die von „new“. Sie steht in der Auswahl unter dem Namen.")
    if 'data-do="view"' not in built.layout:
        out.append('Es fehlt ein Knopf mit data-do="view": Ohne ihn kommt man nur über die Adresse /?design=diorama zurück zur Auswahl.')
    if built.left_out:
        out.append("Nicht eingebaut und deshalb nicht zu sehen: " + ", ".join(built.left_out) + ".")
    return out


def check(folders: list[Path]) -> int:
    bad = 0
    for folder in folders:
        folder = folder.resolve()
        inside = folder.parent == webui.BUILTIN
        designs = webui.Designs(None if inside else folder.parent)
        design = next((d for d in designs.scan() if d.folder.resolve() == folder), None)
        if design is None:
            print(f"{folder}: kein Ordner mit einem Design (Namen mit _ oder . am Anfang zählen nicht)")
            bad += 1
            continue
        errors = designs.build(design, designs.index(designs.scan())).errors
        print(f"{design.name} ({design.id}): " + ("in Ordnung" if not errors else f"{len(errors)} Fehler"))
        for e in errors:
            print("  Fehler:  " + e)
        for h in [] if errors else hints(designs, design):
            print("  Hinweis: " + h)
        bad += bool(errors)
    return 1 if bad else 0


def new(name: str, extends: str, into: Path) -> int:
    ident = re.sub(r"[^a-z0-9]+", "-", name.lower().translate(str.maketrans({"ä": "ae", "ö": "oe", "ü": "ue", "ß": "ss"}))).strip("-")
    folder, base = into / ident, webui.BUILTIN / extends
    if not webui.ID.fullmatch(ident) or folder.exists():
        print(f"{folder} gibt es schon." if folder.exists() else "Aus dem Namen lässt sich kein Ordnername machen.")
        return 1
    if not base.is_dir():
        print(f"Das Grunddesign „{extends}“ gibt es nicht.{webui.close(extends, [p.name for p in webui.BUILTIN.iterdir()])}")
        return 1
    folder.mkdir(parents=True)
    theme = json.loads(webui.read(base / "design.json")).get("theme_color", "#101418")
    about = {"name": name, "description": f"Beruht auf {extends.capitalize()}.", "extends": extends, "theme_color": theme}
    (folder / "design.json").write_text(json.dumps(about, ensure_ascii=False, indent=2) + "\n", encoding="utf-8", newline="\n")
    css = f"/* {name}. These are the values of {extends}: change what should look different and delete the rest, it is inherited. */\n\n"
    (folder / "style.css").write_text(css + root_block(webui.read(base / "style.css")), encoding="utf-8", newline="\n")
    print(f"Angelegt: {folder}\nAnsehen:  python dev/serve_demo.py --watch" + ("" if into.resolve() == webui.BUILTIN else f" --designs \"{into}\"") + f"\n          http://127.0.0.1:8098/?demo=game&design={ident}")
    return 0


def main() -> int:
    p = argparse.ArgumentParser(description="Designs bauen und prüfen")
    sub = p.add_subparsers(dest="cmd", required=True)
    n = sub.add_parser("new", help="neues Design anlegen")
    n.add_argument("name")
    n.add_argument("--extends", default="schlicht", help="Grunddesign (schlicht oder diorama)")
    n.add_argument("--into", type=Path, default=webui.BUILTIN, help="Ordner, in dem das Design entsteht")
    c = sub.add_parser("check", help="Designs prüfen")
    c.add_argument("folder", nargs="*", type=Path)
    k = sub.add_parser("look", help="Design im Browser prüfen und Bilder machen")
    k.add_argument("folder", type=Path)
    k.add_argument("--out", type=Path, help="Ordner für die Bilder (sonst ein temporärer)")
    sub.add_parser("blocks", help="Bausteine auflisten")
    a = p.parse_args()
    if a.cmd == "new":
        return new(a.name, a.extends, a.into)
    if a.cmd == "check":
        return check(a.folder or [d.folder for d in webui.Designs().scan()])
    if a.cmd == "look":
        from look import look  # only here: the other commands work without a browser
        return look(a.folder, a.out)
    for name in webui.core_blocks():
        if name not in webui.FRAME_BLOCKS:
            print(f"{name:16} {webui.about(name)}")
    return 0


if __name__ == "__main__":
    if hasattr(sys.stdout, "reconfigure"):
        sys.stdout.reconfigure(encoding="utf-8")
    sys.exit(main())
