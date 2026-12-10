"""Kachel-Hub: Kacheln mit Gruppe, Symbol und Erreichbarkeit (Option tools)."""
import asyncio
import os
import re
import time
from pathlib import Path

os.environ["HUB_NO_AUTOCREATE"] = "1"

import httpx
from fastapi.testclient import TestClient

from app import tiles
from app.main import create_app

OPTS = {"agent_host": "", "agent_token": "a", "ui_token": "ui", "pc_mac": "AA:BB:CC:DD:EE:FF", "broadcast_ip": "127.0.0.1"}
AUTH = {"Authorization": "Bearer ui"}


def test_clean_tools_validates_and_fills_defaults():
    raw = [
        {"name": "Master", "url": "http://100.64.1.2:7880", "group": " KI ", "icon": "AI", "on_pc": True},
        {"name": "NAS", "url": "https://nas.local:5001", "icon": "unbekannt", "check": False},
        {"name": "Böse", "url": "javascript:alert(1)"},
        {"name": "", "url": "http://x"},
        {"name": "FTP", "url": "ftp://x"},
        {"name": "Leer", "url": "http://"},
        "kein dict",
    ]
    assert tiles.clean_tools(raw) == [
        {"name": "Master", "url": "http://100.64.1.2:7880", "group": "KI", "icon": "ai", "on_pc": True, "check": True},
        {"name": "NAS", "url": "https://nas.local:5001", "group": None, "icon": None, "on_pc": False, "check": False},
    ]
    assert tiles.clean_tools(None) == [] and tiles.clean_tools({"name": "x"}) == []
    many = [{"name": f"T{i}", "url": f"http://h{i}"} for i in range(60)]
    assert len(tiles.clean_tools(many)) == tiles.MAX_TILES
    long = tiles.clean_tools([{"name": "n" * 100, "url": "http://h", "group": "g" * 50}])[0]
    assert len(long["name"]) == 60 and len(long["group"]) == 30


def test_route_and_ways():
    assert tiles.route("100.64.1.2") == "tailnet" and tiles.route("100.127.255.254") == "tailnet"
    assert tiles.route("100.63.0.1") == "direct" and tiles.route("192.168.1.5") == "direct"
    assert tiles.route("[fd7a:115c:a1e0::1]") == "tailnet" and tiles.route("pc.tail1234.ts.net.") == "tailnet"
    assert tiles.route("nas") == "name" and tiles.route("homeassistant.local") == "name"
    plain = tiles.TileChecker()
    assert plain.ways("http://100.64.1.2:7880") == [False] and plain.ways("http://nas") == [False]
    prox = tiles.TileChecker("http://127.0.0.1:1")
    assert prox.ways("http://100.64.1.2:7880") == [True, False]          # Tailscale zuerst über den Proxy
    assert prox.ways("http://nas:5000") == [False, True]                # Namen erst direkt
    assert prox.ways("http://192.168.1.5") == [False]                   # LAN-Adressen nie über den Proxy


def _transport(handler):
    return httpx.MockTransport(handler)


def test_probe_states_and_routes():
    seen = []

    def direct(req):
        seen.append(("direkt", str(req.url)))
        if req.url.host == "nas":
            raise httpx.ConnectError("nein")
        if req.url.path == "/kaputt":
            return httpx.Response(503)
        return httpx.Response(200)

    def proxy(req):
        seen.append(("proxy", str(req.url)))
        assert "authorization" not in req.headers and "cookie" not in req.headers
        return httpx.Response(302, headers={"location": "/login"})   # Anmeldeseite: zählt als erreichbar, keine Weiterleitung

    c = tiles.TileChecker("http://127.0.0.1:1", {False: _transport(direct), True: _transport(proxy)})
    r = asyncio.run(c.probe("http://192.168.1.5:8123"))
    assert r["state"] == "up" and r["code"] == 200 and r["via"] == "direkt"
    r = asyncio.run(c.probe("http://100.64.1.2:7880"))
    assert r["state"] == "up" and r["code"] == 302 and r["via"] == "tailscale"
    assert asyncio.run(c.probe("http://192.168.1.5/kaputt"))["state"] == "error"
    r = asyncio.run(c.probe("http://nas:5000"))                       # direkt scheitert, dann über den Proxy
    assert r["via"] == "tailscale" and [s[0] for s in seen[-2:]] == ["direkt", "proxy"]
    assert all("/login" not in u for _, u in seen)

    def down(req):
        raise httpx.ConnectTimeout("weg")

    d = tiles.TileChecker("http://127.0.0.1:1", {False: _transport(down), True: _transport(down)})
    r = asyncio.run(d.probe("http://100.64.1.2:7880"))
    assert r["state"] == "down" and r["code"] is None


def test_check_all_dedupes_and_get_expires(monkeypatch):
    calls = []
    c = tiles.TileChecker(None, {False: _transport(lambda req: calls.append(str(req.url)) or httpx.Response(200))})
    asyncio.run(c.check_all(["http://a/", "http://b/", "http://a/"]))
    assert sorted(calls) == ["http://a/", "http://b/"] and c.get("http://a/")["state"] == "up"
    c.results["http://a/"]["at"] = time.time() - tiles.STALE_S - 1
    assert c.get("http://a/") is None and c.get("http://unbekannt/") is None


def test_run_checks_only_with_clients(monkeypatch):
    monkeypatch.setattr(tiles, "CHECK_INTERVAL_S", 0.05)
    calls = []
    c = tiles.TileChecker(None, {False: _transport(lambda req: calls.append(str(req.url)) or httpx.Response(204))})
    watching = {"on": False}

    async def scenario():
        task = asyncio.create_task(c.run(lambda: ["http://a/"], lambda: watching["on"]))
        await asyncio.sleep(0.2)
        assert calls == []                                           # niemand sieht zu: keine Prüfung
        watching["on"] = True
        c.kick()
        for _ in range(50):
            if calls:
                break
            await asyncio.sleep(0.02)
        task.cancel()
        await c.aclose()

    asyncio.run(scenario())
    assert calls and c.get("http://a/")["state"] == "up"


def test_tile_state():
    t = {"url": "http://a/", "on_pc": True, "check": True}
    c = tiles.TileChecker()
    c.results["http://a/"] = {"state": "up", "at": time.time()}
    assert tiles.tile_state(t, "offline", c) == "pc_off" and tiles.tile_state(t, "waking", c) == "waking"
    assert tiles.tile_state(t, "online", c) == "up"
    assert tiles.tile_state({**t, "check": False}, "online", c) is None
    assert tiles.tile_state({**t, "on_pc": False}, "offline", c) == "up"        # Kacheln außerhalb des PCs hängen nicht an ihm
    assert tiles.tile_state(t, "online", None) is None


def test_message_has_tiles_with_state():
    opts = dict(OPTS, tools=[
        {"name": "Master", "url": "http://100.64.1.2:7880", "group": "KI", "icon": "ai", "on_pc": True},
        {"name": "Home Assistant", "url": "http://192.168.1.5:8123", "group": "Haus", "icon": "home"},
        {"name": "Ohne Prüfung", "url": "http://nas", "check": False},
    ])
    with TestClient(create_app(opts)) as c:
        checker = c.app.state.tile_checker
        checker.results["http://192.168.1.5:8123"] = {"state": "up", "at": time.time()}
        hub = c.app.state.hub
        assert hub.tile_urls() == ["http://192.168.1.5:8123"]                   # PC aus: seine Kacheln nicht prüfen
        tools = c.get("/api/status", headers=AUTH).json()["tools"]
        assert [(t["name"], t["group"], t["icon"], t["on_pc"], t["state"]) for t in tools] == [
            ("Master", "KI", "ai", True, "pc_off"),
            ("Home Assistant", "Haus", "home", False, "up"),
            ("Ohne Prüfung", None, None, False, None),
        ]
        hub.status = "online"
        assert hub.tile_urls() == ["http://100.64.1.2:7880", "http://192.168.1.5:8123"]


def test_tools_check_false_disables_checker():
    opts = dict(OPTS, tools_check=False, tools=[{"name": "HA", "url": "http://192.168.1.5:8123"}])
    with TestClient(create_app(opts)) as c:
        assert c.app.state.tile_checker is None
        assert c.get("/api/status", headers=AUTH).json()["tools"][0]["state"] is None


def test_websocket_connect_kicks_check(monkeypatch):
    kicked = []
    monkeypatch.setattr(tiles.TileChecker, "kick", lambda self: kicked.append(True))
    with TestClient(create_app(dict(OPTS, tools=[{"name": "HA", "url": "http://192.168.1.5:8123"}]))) as c:
        with c.websocket_connect("/ws?token=ui") as ws:
            ws.receive_text()
    assert kicked


def test_schema_icons_match_code():
    cfg = (Path(__file__).resolve().parents[1] / "config.yaml").read_text(encoding="utf-8")
    m = re.search(r"icon: list\(([a-z|]+)\)\?", cfg)
    assert m and tuple(m.group(1).split("|")) == tiles.ICONS
    assert "  tools_check: bool?" in cfg


def test_frontend_uses_only_fixed_icons_and_text_nodes():
    js = (Path(__file__).resolve().parents[1] / "app/static/app.js").read_text(encoding="utf-8")
    block = js[js.index("/* ---------------- Tools (Kachel-Hub)"):js.index("/* ---------------- Mehrere PCs")]
    for icon in tiles.ICONS:
        assert f"\n  {icon}: '" in block                                # jedes Symbol der Option hat ein Bild
    assert block.count("innerHTML") == 2                                # nur Leeren der Liste und die festen Symbole
    assert "t.name" in block and "innerHTML = t." not in block


def test_offline_page_shows_tiles_not_on_pc():
    static = Path(__file__).resolve().parents[1] / "app/static"
    html = (static / "index.html").read_text(encoding="utf-8")
    off = html[html.index('<section id="offline"'):html.index('<section id="waking"')]
    assert 'id="offtools"' in off and 'id="offtiles"' in off                     # Kacheln auch bei ausgeschaltetem PC
    js = (static / "app.js").read_text(encoding="utf-8")
    assert "list.filter(t => !t.on_pc)" in js                                     # dort nur Kacheln, die nicht am PC hängen
