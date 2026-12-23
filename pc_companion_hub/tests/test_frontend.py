"""Static checks of the web app: for every built-in design page, scripts, styles and links have to fit together.

The scripts look elements up by id and would only fail in the browser, at the moment somebody opens that corner. These tests catch it here.
How a page is put together and served: test_webui.py.
"""
import gzip
import json
import re
import shutil
import struct
import subprocess
from pathlib import Path

import pytest

from app import notify as notify_mod, practice, webui

ADDON = Path(__file__).resolve().parents[1]
STATIC, DIORAMA = webui.STATIC, webui.BUILTIN / "diorama"
DESIGNS = webui.Designs()
KNOWN = DESIGNS.index(DESIGNS.scan())
PAGES = {d: DESIGNS.page(d)[0] for d in KNOWN}
CORE = {name: (STATIC / name).read_text(encoding="utf-8") for name in webui.SCRIPTS}
OWN = {(d.id, f): (d.folder / f).read_text(encoding="utf-8") for d in KNOWN.values() for f in d.scripts}
ALL_JS = {**CORE, **{f"{d}/{f}": text for (d, f), text in OWN.items()}}
EMOJI = "[\U0001F300-\U0001FAFF☀-⛿✀-➿]"
# created by scripts, not part of the page
MADE = {"strip", "spots"}


def ids(html: str) -> list[str]:
    return re.findall(r'(?<![\w-])id="([^"]+)"', html)


def shown(html: str) -> str:
    """The page without the hidden corner for blocks the design does not use."""
    return html.split('<div id="spare" hidden>')[0]


def fixed_ids(js: str) -> set[str]:
    """Elements a script asks for by a fixed id."""
    return set(re.findall(r'(?:\$|getElementById)\("([A-Za-z][\w-]*)"\)', js))


def places(html: str) -> tuple[set[str], set[str]]:
    """Names of areas and of parts of the PC a link can lead to in this design."""
    page = shown(html)
    areas = set(re.findall(r'data-view="(\w+)"', page)) | {a for v in re.findall(r'data-area="([^"]+)"', page) for a in v.split()}
    return areas, {p for v in re.findall(r'data-part="([^"]+)"', page) for p in v.split()}


def test_the_designs_are_there():
    assert [d.id for d in DESIGNS.scan()] == ["diorama", "schlicht", "teich"]
    for d in KNOWN.values():
        assert DESIGNS.build(d, KNOWN).errors == []
        assert d.text and (d.folder / d.preview).is_file(), "the chooser shows a text and a picture"


def test_every_core_script_is_loaded():
    assert set(webui.SCRIPTS) == {p.name for p in STATIC.glob("*.js")} - {"sw.js"} and len(set(webui.SCRIPTS)) == len(webui.SCRIPTS)
    for d in KNOWN.values():
        assert {p.name for p in d.folder.glob("*.js")} == set(d.scripts), d.id


@pytest.mark.parametrize("design", PAGES)
def test_ids_are_unique(design):
    found = ids(PAGES[design])
    assert len(found) == len(set(found)), sorted({i for i in found if found.count(i) > 1})


@pytest.mark.parametrize("design", PAGES)
def test_scripts_find_their_elements(design):
    have = set(ids(PAGES[design])) | MADE
    scripts = {**CORE, **{f: text for (d, f), text in OWN.items() if d == design}}
    missing = {name: sorted(fixed_ids(text) - have) for name, text in scripts.items() if fixed_ids(text) - have}
    # "Mehr" is a button of the layout: the core asks before it uses it
    assert missing in ({}, {"app.js": ["more_open"]}), missing


def test_icons_exist():
    symbols = set(re.findall(r'<symbol id="i-([\w-]+)"', PAGES["diorama"]))
    used = {i for html in PAGES.values() for i in re.findall(r'href="#i-([\w-]+)"', html)} | {i for s in ALL_JS.values() for i in re.findall(r'\bicon\("([\w-]+)"\)', s)}
    used |= {i for s in ALL_JS.values() for i in re.findall(r'\bi: "([\w-]+)"', s)}
    assert used <= symbols, sorted(used - symbols)
    assert symbols <= used | {"power", "screen", "audio", "input", "left", "right", "folder", "file", "check", "warn", "games"}, sorted(symbols - used)


def test_observers_use_the_latest_entry():
    """Several entries may arrive in one call, oldest first. Taking the first one left the room frozen on every third start."""
    for name, text in ALL_JS.items():
        assert not re.search(r"new (?:Intersection|Resize)Observer\(\(\[", text), name


def test_no_browser_dialogs_and_no_emoji():
    """Questions use the app's own dialogs; symbols are line icons, never emoji."""
    for name, text in ALL_JS.items():
        code = re.sub(r"//.*", "", text)
        assert not re.search(r"(?<![\w.])(?:alert|confirm|prompt)\(", code), name
        assert not re.search(EMOJI, code), name
    for design, html in PAGES.items():
        assert not re.search(EMOJI, html), design


def test_core_knows_no_design():
    """A design hooks into the core, never the other way round: otherwise it could not be exchanged."""
    for name, text in CORE.items():
        assert not re.search(r"\bPcc(?:Stage|Dash|Ruler|Room|RoomMesh|Light)\b|Zimmer|schlicht\b", re.sub(r"//.*", "", text)), name


@pytest.mark.parametrize("design", PAGES)
def test_views_have_a_button(design):
    page = shown(PAGES[design])
    views = re.findall(r'class="view(?: full)?" data-view="(\w+)"', page)
    assert views and views[0] == "dash", "the first area is the start page"
    assert sorted(views) == sorted(re.findall(r'<button data-tab="(\w+)"', page))
    assert set(re.findall(r'data-go="(\w+)"', page)) == set(re.findall(r'data-sub="(\w+)"', page))


@pytest.mark.parametrize("design", PAGES)
def test_links_lead_somewhere(design):
    """Practice tests, notifications and old links name areas, parts and blocks. Every design has a place for all of them."""
    areas, parts = places(PAGES[design])
    have = set(ids(shown(PAGES[design])))
    assert {"dash", "steam", "gallery", "tools", "files", "auto", "claude", "system", "ctrl"} <= areas
    assert {"gpu", "cpu", "ram", "disk", "net", "energy", "health", "screen", "audio", "input", "power"} <= parts
    for t in practice.TESTS:
        link = t["link"]
        if link:
            assert link["tab"] in areas and link.get("part", "gpu") in parts and link.get("el", "tabs") in have, t["id"]
    cmds = re.findall(r'"((?:tab|part|show):\w+)"', Path(notify_mod.__file__).read_text(encoding="utf-8"))
    assert cmds
    for cmd in cmds:
        kind, target = cmd.split(":")
        assert target in {"tab": areas, "part": parts, "show": have}[kind], cmd


def test_diorama_knows_its_parts():
    named = set(re.findall(r"(\w+): \"", re.search(r"const TITLE = \{(.*?)\};", OWN["diorama", "dash.js"], re.S).group(1)))
    assert named == set(re.findall(r'class="pane(?: full| bare)*" data-part="(\w+)"', PAGES["diorama"]))


def test_feature_flags_are_known():
    from app.hubinfo import KNOWN_FEATURES
    flags = {f for html in PAGES.values() for v in re.findall(r'data-feature="([^"]+)"', html) for f in v.split()}
    assert flags <= set(KNOWN_FEATURES), sorted(flags - set(KNOWN_FEATURES))


def test_everything_is_local():
    """The page must work without internet: no address outside the hub in pages, styles or fonts."""
    for design, html in PAGES.items():
        assert not re.search(r'(?:src|href)=["\']https?://', html), design
    sheets = [STATIC / "base.css", *(d.folder / f for d in KNOWN.values() for f in d.styles)]
    for sheet in sheets:
        css = sheet.read_text(encoding="utf-8")
        assert not re.search(r'url\(\s*["\']?https?://|@import', css), sheet
        for path in re.findall(r"url\(([^)\"']+)\)", css):
            assert (sheet.parent / path).is_file(), path
    assert (DIORAMA / "fonts" / "OFL.txt").is_file()                     # licence of Sofia Sans travels with the fonts


def light_header(name: str) -> tuple:
    raw = gzip.decompress((DIORAMA / f"room-{name}.bin").read_bytes())
    assert raw[:4] == b"PCR2"
    nv, ww, wh, dw, dh = struct.unpack_from("<5I", raw, 4)
    assert len(raw) == 48 + 4 * (nv + ww * wh + dw * dh)
    return nv, ww, wh, dw, dh


@pytest.mark.skipif(not shutil.which("node"), reason="node is missing")
@pytest.mark.parametrize("name", ["tall", "wide"])
def test_light_file_fits_the_mesh(name):
    """room-*.bin holds one light value per vertex: after a change to room-mesh.js dev/bake_room.mjs has to run again."""
    code = f"require({json.dumps(str(DIORAMA / 'room-mesh.js'))}); const m = PccRoomMesh.build({json.dumps(name)}); console.log(m.count, Object.keys(m.parts).join())"
    out = subprocess.run(["node", "-e", code], capture_output=True, text=True, timeout=60, check=True).stdout.split()
    assert int(out[0]) == light_header(name)[0]
    assert {"gpu", "cpu", "ram", "disks", "meter", "cable", "button", "screen", "keys", "headset", "tower", "picture"} <= set(out[1].split(","))


@pytest.mark.skipif(not shutil.which("node"), reason="node is missing")
def test_diorama_stays_readable_at_every_time_of_day():
    """The page colours follow the sun. dev/contrast.mjs goes through a year and returns the worst contrast of each pair."""
    out = subprocess.run(["node", str(ADDON / "dev" / "contrast.mjs"), "--json"], capture_output=True, text=True, timeout=120, check=True).stdout
    worst = json.loads(out)
    low = {k: v for k, v in worst.items() if v < (3.0 if k.startswith("load") else 4.5)}
    assert low == {}
