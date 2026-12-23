"""Designs: finding them, putting the page together, serving it, and the tools for people who build one (app/webui.py, dev/design.py)."""
import importlib.util
import json
import re
import sys
from pathlib import Path

import pytest
from fastapi.testclient import TestClient

from app import webui
from app.main import create_app

ADDON = Path(__file__).resolve().parents[1]
LAYOUT = """<header><b id="host"></b><span id="badge"></span></header><nav id="pcbar"></nav><nav id="tabs"><button data-tab="dash"></button></nav><p id="warn"></p>
<!-- include login -->
<!-- include overview -->
<!-- include offline -->
<!-- include waking -->
<main id="live"><div class="view" data-view="dash">
  <!-- include job -->
</div></main>
"""


def make(root: Path, name: str, about: dict | str | None = None, **files: str) -> Path:
    """A design folder; files: layout, style, script or blocks__energy for blocks/energy.html."""
    folder = root / name
    (folder / "blocks").mkdir(parents=True)
    if about is not None:
        (folder / "design.json").write_text(about if isinstance(about, str) else json.dumps(about), encoding="utf-8")
    for key, text in files.items():
        path = {"layout": "layout.html", "style": "style.css", "script": "script.js"}.get(key) or key.replace("__", "/") + ".html"
        (folder / path).write_text(text, encoding="utf-8")
    return folder


def errors(root: Path, name: str) -> list[str]:
    designs = webui.Designs(root)
    d = next(x for x in designs.scan() if x.own and x.id == name)
    return designs.build(d, designs.index(designs.scan())).errors


@pytest.fixture
def client(tmp_path, monkeypatch):
    """Hub with an empty folder for own designs."""
    monkeypatch.setenv("HUB_DESIGNS", str(tmp_path / "config" / "designs"))
    (tmp_path / "config").mkdir()

    def start(**opts):
        return TestClient(create_app({"ui_token": "x" * 32, "data_dir": str(tmp_path), **opts}))
    start.own = tmp_path / "config" / "designs"
    return start


def design_of(html: str) -> str:
    return re.search(r'<html lang="de" data-design="([\w-]+)">', html).group(1)


def data_of(html: str) -> dict:
    return json.loads(re.search(r'id="design_data">(.*?)</script>', html, re.S).group(1))


# ---------------- the choice ----------------

def test_choice_is_kept_in_a_cookie(client):
    with client() as c:
        r = c.get("/")
        assert r.status_code == 200 and design_of(r.text) == "diorama" and "set-cookie" not in r.headers
        assert r.text.startswith("<!doctype html>") and r.headers["cache-control"] == "no-cache" and r.headers["vary"] == "Cookie"
        r = c.get("/?design=schlicht")
        assert design_of(r.text) == "schlicht"
        assert re.match(r"pcc_design=schlicht; HttpOnly; Max-Age=\d+; Path=/; SameSite=lax", r.headers["set-cookie"])
        assert design_of(c.get("/").text) == "schlicht" and design_of(c.get("/index.html?share=2").text) == "schlicht"
        assert design_of(c.get("/?design=diorama").text) == "diorama" and design_of(c.get("/").text) == "diorama"
        assert c.head("/").status_code == 200


def test_cookie_stays_below_the_ingress_path(client):
    with client() as c:
        r = c.get("/?design=schlicht", headers={"X-Ingress-Path": "/api/hassio_ingress/abc_DEF-1"})
        assert "Path=/api/hassio_ingress/abc_DEF-1;" in r.headers["set-cookie"]
        r = c.get("/?design=schlicht", headers={"X-Ingress-Path": "/x; Domain=example.org"})
        assert "Path=/;" in r.headers["set-cookie"]


def test_unknown_design_falls_back_with_a_note(client):
    with client() as c:
        r = c.get("/?design=weg")
        assert design_of(r.text) == "diorama" and "set-cookie" not in r.headers
        assert data_of(r.text)["note"] == "Das Design „weg“ gibt es hier nicht mehr."
        c.cookies.set("pcc_design", "../../etc")
        assert design_of(c.get("/").text) == "diorama"


def test_option_sets_the_design_for_devices_without_a_choice(client):
    with client(design="schlicht") as c:
        assert design_of(c.get("/").text) == "schlicht"
        assert design_of(c.get("/?design=diorama").text) == "diorama"
    with client(design="schlihct") as c:
        page = c.get("/").text
        assert design_of(page) == "diorama" and "schlihct" in data_of(page)["note"]


# ---------------- own designs ----------------

def test_smallest_design_is_two_files(client):
    with client() as c:
        make(client.own, "papier", {"name": "Papier", "extends": "schlicht"}, style=":root { --bg: #fff; }")
        page = c.get("/?design=papier").text
        assert design_of(page) == "papier"
        sheets = re.findall(r'<link rel="stylesheet" href="([^"?]+)', page)
        assert sheets == ["base.css", "designs/schlicht/style.css", "designs/papier/style.css"], "own rules come last and win"
        entry = {d["id"]: d for d in data_of(page)["list"]}["papier"]
        assert entry == {"id": "papier", "name": "Papier", "text": "", "own": True, "error": "", "theme": "", "preview": ""}
        assert [d["id"] for d in data_of(page)["list"]] == ["diorama", "schlicht", "teich", "papier"]


def test_change_shows_without_a_restart(client):
    with client() as c:
        folder = make(client.own, "papier", {"extends": "schlicht"}, style="/* one */")
        address = re.search(r'designs/papier/style\.css\?v=\w+', c.get("/?design=papier").text).group(0)
        (folder / "style.css").write_text("/* two, longer */", encoding="utf-8")
        after = re.search(r'designs/papier/style\.css\?v=\w+', c.get("/").text).group(0)
        assert after != address and "two" in c.get("/" + after).text


def test_own_version_of_a_block(tmp_path):
    make(tmp_path, "eigen", {"extends": "schlicht"}, blocks__waking='<section id="waking" hidden class="mine"><p id="countdown"></p><i id="wakebar"></i><p id="wakepractice"></p>'
         '<p id="wakepending"><span id="wakepending_txt"></span><button id="wakepending_cancel"></button></p><p id="wakehint"></p></section>')
    page, used = webui.Designs(tmp_path).page("eigen")
    assert used == "eigen" and 'class="mine"' in page
    make(tmp_path, "halb", {"extends": "schlicht"}, blocks__waking='<section id="waking"><p id="countdown"></p></section>')
    assert errors(tmp_path, "halb") == ["Baustein waking: Es fehlen Elemente mit id=wakebar, wakehint, wakepending, wakepending_cancel, wakepending_txt, wakepractice. Was nicht zu sehen sein soll, bekommt „hidden“."]


def test_own_layout_leaves_the_scripts_of_its_base_out(tmp_path):
    """room.js and the others belong to the layout of Diorama and would not find their elements in another one."""
    make(tmp_path, "anders", {"extends": "diorama"}, layout=LAYOUT, script="1;")
    page, used = webui.Designs(tmp_path).page("anders")
    assert used == "anders" and "designs/anders/script.js" in page and "room.js" not in page
    assert 'id="view_light"' not in page and 'id="viewer_hang"' not in page, "its switches belong to its scripts"
    assert "designs/diorama/style.css" in page
    make(tmp_path, "mit", {"extends": "diorama"}, script="1;")
    page, _ = webui.Designs(tmp_path).page("mit")
    assert page.index("diorama/ruler.js") < page.index("mit/script.js") and 'id="view_light"' in page


def test_left_out_blocks_wait_in_the_spare_corner(tmp_path):
    """Scripts look their elements up by id: a small layout must not break functions it does not show."""
    make(tmp_path, "klein", {"name": "Klein"}, layout=LAYOUT)
    page, used = webui.Designs(tmp_path).page("klein")
    assert used == "klein"
    front, spare = page.split('<div id="spare" hidden>')
    assert 'id="job"' in front and 'id="st_grid"' not in front and 'id="st_grid"' in spare
    have = set(re.findall(r'(?<![\w-])id="([^"]+)"', page))
    for name in webui.SCRIPTS:
        asked = set(re.findall(r'\$\("([A-Za-z][\w-]*)"\)', (webui.STATIC / name).read_text(encoding="utf-8")))
        assert asked - have <= {"more_open"}, name


@pytest.mark.parametrize("about, files, part", [
    (None, {}, "design.json fehlt."),
    ("{ name: 1 }", {}, "design.json ist kein gültiges JSON (Zeile 1"),
    ("[]", {}, "muss ein Objekt"),
    ({"nmae": "x", "extends": "schlicht"}, {}, "Den Eintrag „nmae“ gibt es nicht. Gemeint: name?"),
    ({"extends": "schlict"}, {}, "Das Grunddesign „schlict“ gibt es nicht. Gemeint: schlicht?"),
    ({"extends": "kaputt"}, {}, "führt im Kreis"),
    ({"name": "x"}, {}, "Es fehlt eine layout.html oder ein Grunddesign"),
    ({"extends": "schlicht", "styles": ["fehlt.css"]}, {}, "fehlt.css (bei „styles“) liegt nicht im Ordner"),
    ({"extends": "schlicht", "scripts": ["../../x.js"]}, {}, "liegt nicht im Ordner"),
    ({"extends": "schlicht", "theme_color": "rot"}, {}, "„theme_color“ braucht die Form"),
    ({"extends": "schlicht", "api": 99}, {}, "neuere Version des Hubs"),
    ({}, {"layout": LAYOUT.replace("include job", "include galery")}, "layout.html: Den Baustein „galery“ gibt es nicht. Gemeint: gallery?"),
    ({}, {"layout": LAYOUT.replace("<!-- include login -->", "")}, "Es fehlt <!-- include login -->"),
    ({}, {"layout": LAYOUT.replace('id="badge"', "")}, 'Es fehlt ein Element mit id="badge"'),
    ({}, {"layout": LAYOUT.replace("data-view", "data-x")}, "mindestens ein Bereich"),
    ({}, {"layout": LAYOUT + "<!-- include job -->"}, "Der Baustein job ist 2-mal eingebaut"),
    ({}, {"layout": LAYOUT + '<i id="host"></i>'}, "Diese id kommt mehrfach vor: host."),
    ({}, {"layout": LAYOUT.replace("include job", "include mein"), "blocks__mein": "<!-- include mein -->"}, "enthält sich selbst"),
])
def test_mistakes_are_explained(tmp_path, about, files, part):
    make(tmp_path, "kaputt", about, **files)
    found = errors(tmp_path, "kaputt")
    assert any(part in e for e in found), found
    page, used = webui.Designs(tmp_path).page("kaputt")                  # nobody ends up on a broken page
    assert used == "diorama" and found[0] in data_of(page)["note"]
    assert [d["error"] for d in data_of(page)["list"] if d["own"]] == [found[0]]


def test_own_folder_may_not_replace_a_built_in_design(tmp_path):
    make(tmp_path, "diorama", {"name": "Meins", "extends": "schlicht"}, style="/* mine */")
    assert "hat schon ein mitgeliefertes Design" in errors(tmp_path, "diorama")[0]
    page, used = webui.Designs(tmp_path).page("diorama")
    assert used == "diorama" and "designs/diorama/room.js" in page


def test_base_with_mistakes_and_folders_that_do_not_count(tmp_path):
    make(tmp_path, "grund", {"extends": "nichts"})
    make(tmp_path, "darauf", {"extends": "grund"})
    make(tmp_path, "_vorlage", "{")
    make(tmp_path, ".git", "{")
    make(tmp_path, "Groß", {"extends": "schlicht"})
    make(tmp_path, "farbe", {"extends": "schlicht", "theme_color": "rot"})
    make(tmp_path, "farbiger", {"extends": "farbe"})
    assert errors(tmp_path, "darauf")[0] == "design.json von „grund“: Das Grunddesign „nichts“ gibt es nicht."
    assert "Das Grunddesign „farbe“ hat selbst Fehler" in errors(tmp_path, "farbiger")[0]
    assert "nur aus Kleinbuchstaben" in errors(tmp_path, "Groß")[0]
    assert {d.id for d in webui.Designs(tmp_path).scan() if d.own} == {"grund", "darauf", "farbe", "farbiger", "Groß"}


def test_names_cannot_break_out_of_the_page(tmp_path):
    make(tmp_path, "frech", {"name": "</script><script>x()</script>", "extends": "schlicht"})
    page, _ = webui.Designs(tmp_path).page("frech")
    assert "<script>x()" not in page
    assert next(d for d in data_of(page)["list"] if d["own"])["name"] == "</script><script>x()</script>"


# ---------------- files ----------------

def test_files_are_kept_for_good_only_with_their_version(client):
    with client() as c:
        page = c.get("/?design=diorama").text
        for address in re.findall(r'(?:src|href)="([^"#]+)"', page):
            r = c.get("/" + address)
            assert r.status_code == 200, address
            assert r.headers["cache-control"] == ("public, max-age=31536000, immutable" if "?v=" in address else "no-cache"), address
        assert c.get("/app.js?v=old").headers["cache-control"] == "no-cache", "an old page gets the new file, but must not keep it under the old name"
        r = c.get("/designs/diorama/room-tall.bin")
        assert r.headers["content-type"] == "application/octet-stream" and r.headers["cache-control"] == "no-cache"
        assert c.get("/designs/diorama/room-tall.bin", headers={"If-None-Match": r.headers["etag"]}).status_code == 304
        assert c.get("/designs/diorama/fonts/sofia-sans.woff2").headers["content-type"] == "font/woff2"
        assert c.get("/designs/schlicht/style.css").headers["content-type"].startswith("text/css")
        assert c.head("/designs/schlicht/style.css").status_code == 200


def test_no_way_out_of_the_folders(client):
    with client() as c:
        make(client.own, "papier", {"extends": "schlicht"})
        (client.own / "papier" / ".geheim").write_text("x", encoding="utf-8")
        (client.own / "geheim.txt").write_text("x", encoding="utf-8")
        assert c.get("/designs/papier/design.json").status_code == 200
        for path in ("papier/.geheim", "papier/%2e%2e/geheim.txt", "papier/..%2fgeheim.txt", "papier/..%5cgeheim.txt", "papier/", "geheim.txt", "%2e%2e/designs/papier/design.json",
                     "diorama/%2e%2e/%2e%2e/main.py", "diorama//etc/passwd", "unbekannt/style.css"):
            assert c.get("/designs/" + path).status_code == 404, path


def test_service_worker_knows_the_files_of_the_chosen_design(client):
    with client() as c:
        def shell():
            text = c.get("/sw.js")
            assert text.headers["content-type"].startswith("text/javascript") and text.headers["cache-control"] == "no-cache"
            m = re.search(r'^const CACHE = "(pcc-shell-\w+)", SHELL = (\[.*\]);$', text.text, re.M)
            return m.group(1), json.loads(m.group(2))
        name, files = shell()
        assert files[0] == "./" and "designs/diorama/room-tall.bin" in files and "designs/diorama/fonts/sofia-sans.woff2" in files and "icon-192.png" in files
        page = c.get("/").text
        assert {a for a in re.findall(r'(?:src|href)="([^"#]+)"', page)} <= set(files), "the page starts without a connection"
        for address in files:
            assert c.get("/" + address.removeprefix("./")).status_code == 200, address
        make(client.own, "papier", {"extends": "schlicht"}, style="/* one */")
        c.get("/?design=papier")
        other, files = shell()
        assert other != name and not any("diorama" in f for f in files)
        assert any(f.startswith("designs/schlicht/style.css?v=") for f in files) and any(f.startswith("designs/papier/style.css?v=") for f in files)
        (client.own / "papier" / "style.css").write_text("/* two, longer */", encoding="utf-8")
        assert shell()[0] != other, "a changed file gives a new cache, nobody has to raise a number"


def test_home_assistant_maps_the_folder_in_old_and_new_versions():
    """Supervisors before 2026.07 reject an add-on whose only mapping they do not know, newer ones prefer the first name."""
    lines = (ADDON / "config.yaml").read_text(encoding="utf-8").splitlines()
    at = lines.index("map:")
    assert lines[at + 1:at + 3] == ["  - app_config:rw", "  - addon_config:rw"]


def test_folder_for_own_designs_is_prepared(tmp_path):
    own = tmp_path / "config" / "designs"
    webui.prepare(own)
    assert not own.exists(), "nothing happens outside Home Assistant"
    own.parent.mkdir()
    webui.prepare(own)
    note = (own / "LIESMICH.txt").read_text(encoding="utf-8")
    assert "DESIGNS.md" in note and webui.Designs(own).page("diorama")[1] == "diorama"
    (own / "LIESMICH.txt").unlink()
    webui.prepare(own)
    assert not list(own.iterdir()), "whoever tidies up does not get the note again"


# ---------------- building a design ----------------

@pytest.fixture(scope="module")
def tool():
    spec = importlib.util.spec_from_file_location("design_tool", ADDON / "dev" / "design.py")
    module = importlib.util.module_from_spec(spec)
    sys.modules["design_tool"] = module
    spec.loader.exec_module(module)
    return module


def test_new_design_is_ready_to_use(tool, tmp_path, capsys):
    assert tool.new("Schöne Grüße", "schlicht", tmp_path) == 0
    folder = tmp_path / "schoene-gruesse"
    assert json.loads((folder / "design.json").read_text(encoding="utf-8"))["extends"] == "schlicht"
    assert "--accent:" in (folder / "style.css").read_text(encoding="utf-8")
    assert tool.check([folder]) == 0 and "in Ordnung" in capsys.readouterr().out
    assert tool.new("Schöne Grüße", "schlicht", tmp_path) == 1 and tool.new("x", "gibtsnicht", tmp_path) == 1
    css = folder / "style.css"
    css.write_text(css.read_text(encoding="utf-8").replace("--bg: #070b10", "--bg: #101010"), encoding="utf-8")
    assert tool.check([folder]) == 0
    out = capsys.readouterr().out
    assert "Beschreibung ist noch" in out and "theme_color" in out, "what new has filled in is only a start"


def test_check_finds_what_is_probably_not_meant(tool, tmp_path, capsys):
    folder = make(tmp_path, "klein", {"name": "Klein"}, layout=LAYOUT + '<b data-value="gpu.tmp"></b>', style=":root { --ink: #777777; --front: #888888; }\n@import 'https://example.org/x.css';")
    assert tool.check([folder]) == 0
    out = capsys.readouterr().out
    assert "Den Wert „gpu.tmp“ gibt es nicht. Gemeint: gpu.temp?" in out and "aus dem Internet" in out and "--ink auf --front" in out and "gallery" in out


def test_built_in_designs_and_the_examples_have_no_hints(tool):
    designs = webui.Designs(ADDON / "dev" / "example")
    for d in designs.scan():
        found = [h for h in tool.hints(designs, d) if not h.startswith("Nicht eingebaut")]
        assert found == [], d.id
    for name in ("reissbrett", "leitstand"):
        assert designs.page(name)[1] == name


def test_check_reads_short_and_see_through_colours(tool, tmp_path):
    """A light design that forgets the dark values of its base is the most common mistake: short hex and rgba must not hide it."""
    make(tmp_path, "hell", {"name": "Hell", "extends": "schlicht"}, style=":root { --bg: #fff; --front: #fff; --ink: #123; --ink2: #456; --ink3: #456; }")
    designs = webui.Designs(tmp_path)
    found = " ".join(tool.hints(designs, next(d for d in designs.scan() if d.id == "hell")))
    assert "--ink2 auf --bar" in found and "--accent auf --front" in found and "--ink auf --bg" not in found


def test_guide_is_complete():
    """DESIGNS.md is the reference for people (and machines) who build a design: every block, value and hook has to be in it."""
    guide = (ADDON / "DESIGNS.md").read_text(encoding="utf-8")
    values = webui.read(webui.STATIC / "values.js")
    missing = [n for n in webui.core_blocks() if f"`{n}`" not in guide]
    missing += [k for k in re.findall(r'^ {4}"([a-z]+\.[a-z_]+)": \{', values, re.M) if f"`{k}`" not in guide]
    missing += [k for k in re.findall(r'^ {4}"(\.[a-z]+)": \{', values, re.M) if f"`{k}`" not in guide]
    missing += [k for k in re.findall(r"^\s*(--[\w-]+):", webui.read(webui.BUILTIN / "schlicht" / "style.css"), re.M) if f"`{k}`" not in guide]
    missing += [k for k in sorted(webui.KEYS) if f"`{k}`" not in guide]
    assert missing == []
    assert "```json\n" + webui.read(ADDON / "dev" / "example" / "reissbrett" / "design.json") + "```" in guide


def test_step_by_step_guide_matches_the_examples():
    """What DESIGN-GUIDE.md shows as an excerpt has to stand in the file it names, only the indentation may differ."""
    guide = webui.read(ADDON / "DESIGN-GUIDE.md")
    parts = re.findall(r"Aus `([\w./-]+)`:\n\n```\w+\n(.*?)```", guide, re.S)
    assert len(parts) >= 5
    for name, code in parts:
        lines = [line.strip() for line in webui.read(ADDON / name).split("\n")]
        want = [line.strip() for line in code.strip().split("\n")]
        assert any(lines[i:i + len(want)] == want for i in range(len(lines))), f"{name}: {want[0]}"
    titles = [re.sub(r"[^\w -]", "", t.lower()).replace(" ", "-") for t in re.findall(r"^#+ (.+)$", guide, re.M)]
    for link in re.findall(r"\]\(#([^)]+)\)", guide):
        assert link in titles, link


def test_templates_of_the_guides_are_easy_to_read(tool, tmp_path):
    """People copy these first. Every template, also the one in the note on the hub, passes the check without a hint."""
    guide = webui.read(ADDON / "DESIGN-GUIDE.md")
    sheets = dict(re.findall(r"```css\n/\* (\w+)/style\.css \*/\n(.*?)```", guide, re.S))
    assert set(sheets) == {"abend", "papier"}
    sheets["note"] = re.search(r"abend/style\.css\s+(:root \{.*\})", webui.NOTE).group(1)
    sheets["short"] = re.search(r"```css\n(:root \{ --bg.*?)```", webui.read(ADDON / "DESIGNS.md"), re.S).group(1)
    for name, css in sheets.items():
        make(tmp_path, name, {"name": name, "extends": "schlicht"}, style=css)
    designs = webui.Designs(tmp_path)
    for d in designs.scan():
        if d.own:
            assert tool.hints(designs, d) == [], d.id


def test_look_only_needs_the_standard_library():
    """design.py look has to work right after a checkout. It is not run here: that takes a browser and a minute."""
    names = set(re.findall(r"^(?:from|import) (\w+)", webui.read(ADDON / "dev" / "look.py"), re.M)) - {"serve_demo", "app"}
    assert names <= sys.stdlib_module_names


def test_unreadable_own_files_do_not_take_the_page_down(tmp_path, monkeypatch):
    """The list in the chooser looks at every design: one that cannot be read must not cost the others."""
    make(tmp_path, "ansi", {"name": "Ansi"}, layout=LAYOUT)
    (tmp_path / "ansi" / "layout.html").write_bytes(LAYOUT.encode() + "ü".encode("cp1252"))
    make(tmp_path, "ansi-json")
    (tmp_path / "ansi-json" / "design.json").write_bytes('{"name": "Grün"}'.encode("cp1252"))
    page, used = webui.Designs(tmp_path).page("ansi")
    assert used == "diorama"
    found = {d["id"]: d["error"] for d in data_of(page)["list"] if d["own"]}
    assert found == {"ansi": "layout.html ist nicht in UTF-8 gespeichert.", "ansi-json": "design.json ist nicht in UTF-8 gespeichert."}

    def gone(*_):
        raise PermissionError
    monkeypatch.setattr(webui.Designs, "_mark", staticmethod(lambda p, real=webui.Designs._mark: gone() if "ansi" in str(p) else real(p)))
    assert webui.Designs(tmp_path).page("schlicht")[1] == "schlicht"
