"""Static checks of the web app: page, scripts, styles and service worker have to fit together.

The scripts look elements up by id and would only fail in the browser, at the moment somebody opens that corner. These tests catch it here.
"""
import gzip
import json
import re
import shutil
import struct
import subprocess
from pathlib import Path

import pytest
from fastapi.testclient import TestClient

from app import notify as notify_mod, practice
from app.main import create_app

ADDON = Path(__file__).resolve().parents[1]
STATIC = ADDON / "app" / "static"
HTML = (STATIC / "index.html").read_text(encoding="utf-8")
SCRIPTS = re.findall(r'<script src="([^"]+)"', HTML)
JS = {name: (STATIC / name).read_text(encoding="utf-8") for name in SCRIPTS}
IDS = re.findall(r'\bid="([^"]+)"', HTML)
# created by scripts, not part of the page
MADE = {"strip", "spots"}


def test_ids_are_unique():
    assert len(IDS) == len(set(IDS)), sorted({i for i in IDS if IDS.count(i) > 1})


def test_every_script_is_loaded_and_cached():
    files = {p.name for p in STATIC.glob("*.js")} - {"sw.js"}
    assert set(SCRIPTS) == files
    shell = re.search(r"const SHELL = \[(.*?)\];", (STATIC / "sw.js").read_text(encoding="utf-8"), re.S).group(1)
    listed = set(re.findall(r'"([^"]+)"', shell)) - {"./"}
    assert all((STATIC / name).is_file() for name in listed), sorted(n for n in listed if not (STATIC / n).is_file())
    assert files | {"index.html", "style.css", "room-tall.bin", "room-wide.bin"} | {"fonts/" + p.name for p in (STATIC / "fonts").glob("*.woff2")} <= listed


@pytest.mark.parametrize("name", SCRIPTS)
def test_script_finds_its_elements(name):
    """$("id") and getElementById("id") with a fixed id must exist in the page."""
    asked = set(re.findall(r'(?:\$|getElementById)\("([A-Za-z][\w-]*)"\)', JS[name]))
    missing = sorted(i for i in asked if i not in IDS and i not in MADE)
    assert missing == []


def test_icons_exist():
    symbols = set(re.findall(r'<symbol id="i-([\w-]+)"', HTML))
    used = set(re.findall(r'href="#i-([\w-]+)"', HTML)) | {i for s in JS.values() for i in re.findall(r'\bicon\("([\w-]+)"\)', s)}
    used |= set(re.findall(r'\bi: "([\w-]+)"', JS["command.js"]))
    assert used <= symbols, sorted(used - symbols)
    assert symbols <= used | {"power", "screen", "audio", "input", "left", "right", "folder", "file", "check", "warn", "games"}, "unused icon"


def test_observers_use_the_latest_entry():
    """Several entries may arrive in one call, oldest first. Taking the first one left the room frozen on every third start."""
    for name, text in JS.items():
        assert not re.search(r"new (?:Intersection|Resize)Observer\(\(\[", text), name


def test_no_browser_dialogs_and_no_emoji():
    """Questions use the app's own dialogs; symbols are line icons, never emoji."""
    for name, text in JS.items():
        code = re.sub(r"//.*", "", text)
        assert not re.search(r"(?<![\w.])(?:alert|confirm|prompt)\(", code), name
        assert not re.search("[\U0001F300-\U0001FAFF☀-⛿✀-➿]", code), name
    assert not re.search("[\U0001F300-\U0001FAFF☀-⛿✀-➿]", HTML)


def test_views_parts_and_links():
    views = set(re.findall(r'class="view" data-view="(\w+)"', HTML))
    assert views == set(re.findall(r'<button data-tab="(\w+)"', HTML))
    parts = set(re.findall(r'class="pane(?: full)?" data-part="(\w+)"', HTML))
    named = set(re.findall(r"(\w+): \"", re.search(r"const TITLE = \{(.*?)\};", JS["dash.js"], re.S).group(1)))
    assert parts == named
    for t in practice.TESTS:                                             # every practice test leads to a place that exists
        link = t["link"]
        if link:
            assert link["tab"] in views and link.get("part", "gpu") in parts and link.get("el", "tabs") in IDS, t["id"]
    tabs = set(json.loads(re.search(r"const TABS = (\[.*?\]);", JS["deeplink.js"]).group(1)))
    assert views <= tabs and "ctrl" in tabs                              # links in old notifications keep working
    for cmd in re.findall(r'"((?:tab|part):\w+)"', Path(notify_mod.__file__).read_text(encoding="utf-8")):
        kind, target = cmd.split(":")
        assert target in (views if kind == "tab" else parts), cmd


def test_feature_flags_are_known():
    from app.hubinfo import KNOWN_FEATURES
    flags = {f for v in re.findall(r'data-feature="([^"]+)"', HTML) for f in v.split()}
    assert flags <= set(KNOWN_FEATURES), sorted(flags - set(KNOWN_FEATURES))


def test_fonts_and_assets_are_local(tmp_path):
    """The page must work without internet: no address outside the hub in page, styles or fonts."""
    css = (STATIC / "style.css").read_text(encoding="utf-8")
    for text in (HTML, css):
        assert not re.search(r'(?:src|href)=["\']https?://|url\(\s*["\']?https?://|@import', text)
    for path in re.findall(r"url\(([^)\"']+)\)", css):
        assert (STATIC / path).is_file(), path
    assert (STATIC / "fonts" / "OFL.txt").is_file()                      # licence of Sofia Sans travels with the fonts
    with TestClient(create_app({"ui_token": "x", "data_dir": str(tmp_path)})) as c:
        assert c.get("/fonts/sofia-sans.woff2").status_code == 200 and c.get("/room-tall.bin").status_code == 200


def light_header(name: str) -> tuple:
    raw = gzip.decompress((STATIC / f"room-{name}.bin").read_bytes())
    assert raw[:4] == b"PCR2"
    nv, ww, wh, dw, dh = struct.unpack_from("<5I", raw, 4)
    assert len(raw) == 48 + 4 * (nv + ww * wh + dw * dh)
    return nv, ww, wh, dw, dh


@pytest.mark.skipif(not shutil.which("node"), reason="node is missing")
@pytest.mark.parametrize("name", ["tall", "wide"])
def test_light_file_fits_the_mesh(name):
    """room-*.bin holds one light value per vertex: after a change to room-mesh.js dev/bake_room.mjs has to run again."""
    code = f"require({json.dumps(str(STATIC / 'room-mesh.js'))}); const m = PccRoomMesh.build({json.dumps(name)}); console.log(m.count, Object.keys(m.parts).join())"
    out = subprocess.run(["node", "-e", code], capture_output=True, text=True, timeout=60, check=True).stdout.split()
    assert int(out[0]) == light_header(name)[0]
    assert {"gpu", "cpu", "ram", "disks", "meter", "cable", "button", "screen", "keys", "headset", "tower", "picture"} <= set(out[1].split(","))


@pytest.mark.skipif(not shutil.which("node"), reason="node is missing")
def test_text_stays_readable_at_every_time_of_day():
    """The page colours follow the sun. dev/contrast.mjs goes through a year and returns the worst contrast of each pair."""
    out = subprocess.run(["node", str(ADDON / "dev" / "contrast.mjs"), "--json"], capture_output=True, text=True, timeout=120, check=True).stdout
    worst = json.loads(out)
    low = {k: v for k, v in worst.items() if v < (3.0 if k.startswith("load") else 4.5)}
    assert low == {}
