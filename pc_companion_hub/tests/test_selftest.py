"""Self test (Phase 12.6): rows from facts, and GET /api/selftest end to end with a fake agent."""
import json
import os

os.environ["HUB_NO_AUTOCREATE"] = "1"

import pytest
from fastapi.testclient import TestClient

from app import selftest as st
from app.main import create_app

ONLINE = {"status": "online", "host": "192.168.1.20", "features": ["agent_status", "health", "steam", "fps", "sig_send"]}
NICS = [
    {"name": "Ethernet", "mac": "a8:a1:59:12:34:56", "up": True, "ipv4": [{"ip": "192.168.1.20", "netmask": "255.255.255.0"}]},
    {"name": "WLAN", "mac": "3c:22:fb:00:00:01", "up": False, "ipv4": []},
    {"name": "USB-LAN", "mac": "00:e0:4c:00:00:02", "up": False, "ipv4": []},
]
AGENT = {"version": {"commit": "aed6b18", "date": "2026-12-19T20:41:05+01:00"}, "python": "3.13.17", "stale": False, "head": "aed6b18",
         "update": {"last": "x", "failed_commit": None}, "mqtt": {"connected": True},
         "lhm": {"enabled": True, "ok": True, "outages": 0, "down_for_s": None, "hint": None},
         "nvml": {"ok": True, "gpu": "NVIDIA GeForce RTX 5080", "reinits": 0}, "nics": NICS,
         "fps": {"presentmon": True, "allowed": True, "state": "off", "error": None}}


def facts(**kw):
    base = dict(ONLINE, agent=json.loads(json.dumps(AGENT)), health={"issues": []}, hub_version="0.50.0",
                update={"version": "0.50.0", "latest": "0.50.0", "update_available": False, "auto_update": False},
                pc_mac="A8-A1-59-12-34-56", notify_service="notify.mobile_app_pixel", notify_configured=True, notify_token=True,
                ts_url="https://pc-companion.tail1234.ts.net", ts_proxy="http://127.0.0.1:41234", ts_configured=True,
                tiles=[{"name": "SIG", "url": "http://pc:7860", "state": "up"}])
    base.update(kw)
    return st.Facts(**base)


def rows(f):
    return {r["id"]: r for r in st.evaluate(f)}


def test_everything_fine():
    r = rows(facts())
    assert [x["id"] for x in st.evaluate(facts())] == ["agent", "agent_version", "hub", "mqtt", "lhm", "gpu", "fps", "sig", "health", "wol",
                                                       "tailscale", "notify", "tiles"]
    assert {k: v["state"] for k, v in r.items()} == dict.fromkeys(r, "ok")
    assert r["agent"]["text"] == "Erreichbar unter 192.168.1.20."
    assert r["agent_version"]["text"] == "aed6b18 vom 19.12.2026, Python 3.13.17."
    assert r["hub"]["text"] == "0.50.0, aktuell."
    assert r["wol"]["text"] == "Die MAC passt zu „Ethernet“ (192.168.1.20), Broadcast 255.255.255.255."
    assert r["tiles"]["text"] == "1 von 1 erreichbar."


def test_pc_off_skips_agent_checks_but_not_the_hub_side():
    r = rows(facts(status="offline", agent=None, health=None, features=[]))
    assert r["agent"]["state"] == "warn" and "Ist der PC aus, ist das normal" in r["agent"]["text"]
    for key in ("agent_version", "mqtt", "lhm", "gpu", "fps", "health"):
        assert r[key]["state"] == "skip", key
    assert r["wol"]["state"] == "ok" and "wenn der PC an ist" in r["wol"]["text"]
    assert r["hub"]["state"] == r["tailscale"]["state"] == r["notify"]["state"] == "ok"
    down = rows(facts(status="offline", offline_reason="agent_down", agent=None, features=[]))["agent"]
    assert down["state"] == "bad" and "Aufgabe „PC-Companion Agent“" in down["text"]
    assert rows(facts(status="waking", agent=None))["agent"]["state"] == "warn"


@pytest.mark.parametrize("kw, state, part", [
    ({"agent_code": 401, "agent": None}, "bad", "lehnt den Token des Hubs ab"),
    ({"agent_code": 502, "agent": None}, "warn", "Fehler 502"),
    ({"api_version": 2}, "bad", "API v2"),
])
def test_agent_problems(kw, state, part):
    r = rows(facts(**kw))
    assert r["agent"]["state"] == state and part in r["agent"]["text"]
    if "agent" in kw:
        assert r["mqtt"]["state"] == "skip" and "kam nicht an" in r["mqtt"]["text"]


def test_agent_version_problems():
    a = dict(AGENT, stale=True, head="bbbbbbb")
    assert "im Ordner liegt bbbbbbb" in rows(facts(agent=a))["agent_version"]["text"]
    a = dict(AGENT, update={"failed_commit": "ccccccc"})
    r = rows(facts(agent=a))["agent_version"]
    assert r["state"] == "bad" and "ccccccc" in r["text"]
    old = rows(facts(features=["steam"], agent=None))
    assert old["agent_version"]["state"] == "warn" and "keinen Stand" in old["agent_version"]["text"]
    assert old["lhm"]["state"] == "skip" and old["health"]["state"] == "warn"


def test_hub_update_and_unknown_features():
    r = rows(facts(update={"version": "0.50.0", "latest": "0.51.0", "update_available": True, "auto_update": False},
                   unknown_features=["fps"]))["hub"]
    assert r["state"] == "warn" and "Update 0.51.0 verfügbar" in r["text"] and "(neu: fps)" in r["text"]
    r = rows(facts(update=None))["hub"]
    assert r["state"] == "ok" and "Supervisor" in r["text"]
    assert rows(facts(update={"version": "0.50.0", "update_available": False, "auto_update": True}))["hub"]["text"] == \
        "0.50.0, aktuell. Aktualisiert sich selbst."


@pytest.mark.parametrize("mqtt, state", [(None, "off"), ({"connected": True}, "ok"), ({"connected": False}, "bad")])
def test_mqtt(mqtt, state):
    assert rows(facts(agent=dict(AGENT, mqtt=mqtt)))["mqtt"]["state"] == state


@pytest.mark.parametrize("lhm, state, part", [
    ({"enabled": False}, "off", "lhm.enabled"),
    ({"enabled": True, "ok": True, "outages": 3}, "ok", "3 Aussetzer"),
    ({"enabled": True, "ok": False, "down_for_s": 12}, "warn", "Kurzer Aussetzer"),
    ({"enabled": True, "ok": False, "down_for_s": 300, "hint": "webserver"}, "bad", "Remote Web Server"),
    ({"enabled": True, "ok": False, "down_for_s": 300, "hint": "hung"}, "bad", "Task-Manager"),
    ({"enabled": True, "ok": False, "down_for_s": 300}, "bad", "seit 5 min"),
    ({"enabled": True, "ok": False}, "bad", "Nicht erreichbar."),
])
def test_lhm(lhm, state, part):
    r = rows(facts(agent=dict(AGENT, lhm=lhm)))["lhm"]
    assert r["state"] == state and part in r["text"]


@pytest.mark.parametrize("fps,state,part", [
    ({"presentmon": True, "allowed": True, "state": "off", "error": None}, "ok", "solange ein Spiel läuft"),
    ({"presentmon": True, "allowed": None, "state": "measuring", "error": None}, "ok", "Misst gerade."),
    ({"presentmon": False, "allowed": True, "state": "off", "error": None}, "bad", "nicht gefunden"),
    ({"presentmon": True, "allowed": False, "state": "off", "error": None}, "bad", "S-1-5-32-559"),
    ({"presentmon": True, "allowed": True, "state": "error", "error": "PresentMon wurde beendet (Code 6)"}, "warn", "Code 6"),
    (None, "skip", "meldet den Stand"),
])
def test_fps(fps, state, part):
    r = rows(facts(agent=dict(AGENT, fps=fps)))["fps"]
    assert r["state"] == state and part in r["text"]


def test_fps_off_without_the_feature():
    r = rows(facts(features=["agent_status", "health"]))["fps"]
    assert r["state"] == "off" and "fps.presentmon" in r["text"]


def test_gpu_and_health():
    assert rows(facts(agent=dict(AGENT, nvml={"ok": False})))["gpu"]["state"] == "warn"
    issues = [{"id": "uptime", "level": "warn", "text": "Der PC läuft seit 30 Tagen ohne Neustart."}]
    r = rows(facts(health={"issues": issues}))["health"]
    assert r["state"] == "warn" and r["text"] == issues[0]["text"]
    many = issues + [{"id": f"disk-full:{c}", "level": "bad", "text": f"Laufwerk {c} voll."} for c in "CDE"]
    r = rows(facts(health={"issues": many}))["health"]
    assert r["state"] == "bad" and r["text"].endswith("(+1 weitere)")
    r = rows(facts(health=None, health_code=504))["health"]
    assert r["state"] == "warn" and "504" in r["text"]


@pytest.mark.parametrize("kw, state, part", [
    ({"pc_mac": ""}, "bad", "Keine MAC-Adresse"),
    ({"pc_mac": "a8:a1:59:12:34"}, "bad", "keine gültige MAC"),
    ({"broadcast_ip": "heimnetz"}, "bad", "keine IPv4-Adresse"),
    ({"pc_mac": "11:22:33:44:55:66"}, "bad", "verbunden: Ethernet a8:a1:59:12:34:56)"),
    ({"pc_mac": "3C:22:FB:00:00:01"}, "warn", "WLAN-Karte „WLAN“"),
    ({"pc_mac": "00e04c000002"}, "warn", "nicht verbunden"),
    ({"broadcast_ip": "192.168.1.255"}, "ok", "Broadcast 192.168.1.255."),
    ({"broadcast_ip": "192.168.0.255"}, "warn", "192.168.1.255 oder 255.255.255.255 eintragen"),
])
def test_wol(kw, state, part):
    r = rows(facts(**kw))["wol"]
    assert r["state"] == state and part in r["text"], r


def test_wol_with_older_agent():
    r = rows(facts(agent={k: v for k, v in AGENT.items() if k != "nics"}))["wol"]
    assert r["state"] == "ok" and "mit einem neueren Agenten" in r["text"]


def test_tailscale_and_notify():
    assert rows(facts(ts_url=None, ts_proxy=None, ts_configured=False))["tailscale"]["state"] == "off"
    assert rows(facts(ts_url=None, ts_proxy=None))["tailscale"]["state"] == "bad"
    r = rows(facts(ts_proxy=None))["tailscale"]
    assert r["state"] == "warn" and "Kachel-Proxy fehlt" in r["text"]
    assert rows(facts(ts_proxy=None, tools_check=False))["tailscale"]["state"] == "ok"
    assert rows(facts(notify_service="", notify_configured=False))["notify"]["state"] == "off"
    assert rows(facts(notify_service="pixel", notify_configured=False))["notify"]["state"] == "bad"
    assert rows(facts(notify_token=False))["notify"]["state"] == "bad"
    r = rows(facts(notify_error="Home Assistant antwortete 400"))["notify"]
    assert r["state"] == "bad" and "400" in r["text"]


def test_tiles():
    assert rows(facts(tiles=[]))["tiles"]["state"] == "off"
    assert rows(facts(tools_check=False))["tiles"]["state"] == "off"
    tiles = [{"name": "SIG", "state": "up"}, {"name": "NAS", "state": "down"}, {"name": "HA", "state": "error"},
             {"name": "Comfy", "state": "pc_off"}, {"name": "Router", "state": None}]
    r = rows(facts(tiles=tiles))["tiles"]
    assert r["state"] == "warn"
    assert r["text"] == ("1 von 5 erreichbar. Nicht erreichbar: NAS. Fehler 5xx: HA. Adresse prüfen oder den Dienst starten. "
                         "1 auf dem PC, der aus ist. 1 ungeprüft.")
    assert rows(facts(tiles=[{"name": "R", "state": None}]))["tiles"]["state"] == "skip"


# ---- GET /api/selftest ----------------------------------------------------------------------------------------------------

OPTS = {"ui_token": "master", "pcs": [{"name": "Gaming-PC", "host": "192.168.1.20", "token": "t1", "mac": "a8:a1:59:12:34:56"}],
        "tools_check": False}
MASTER = {"Authorization": "Bearer master"}


@pytest.fixture()
def client(tmp_path, monkeypatch):
    for var in ("HUB_TS_URL", "HUB_TS_PROXY", "HUB_VERSION"):
        monkeypatch.delenv(var, raising=False)
    with TestClient(create_app(dict(OPTS), data_dir=tmp_path)) as c:
        yield c


def fake_agent(hub, calls, answers):
    async def fake(method, path, params=None, body=None, timeout=15.0):
        calls.append((method, path, timeout))
        code, data = answers.get(path, (404, {"detail": "nicht da"}))
        return code, json.dumps(data).encode(), "application/json"
    hub.agent_request = fake


def test_api_selftest(client):
    assert client.get("/api/selftest").status_code == 401
    hub = client.app.state.hub
    calls = []
    fake_agent(hub, calls, {"/api/agent": (200, AGENT), "/api/system/health": (200, {"issues": []})})
    hub.status, hub.features = "online", ["agent_status", "health"]
    d = client.get("/api/selftest", headers=MASTER).json()
    assert d["pc"] == hub.pc_id and d["checked"] > 0
    r = {x["id"]: x for x in d["items"]}
    assert r["agent"] == {"id": "agent", "label": "Agent", "state": "ok", "text": "Erreichbar unter 192.168.1.20."}
    assert r["wol"]["state"] == "ok" and "„Ethernet“" in r["wol"]["text"]
    assert r["health"]["state"] == "ok" and r["lhm"]["state"] == "ok"
    assert r["tailscale"]["state"] == "off" and r["notify"]["state"] == "off" and r["tiles"]["state"] == "off"
    assert "Supervisor" in r["hub"]["text"]
    assert sorted(p for m, p, _ in calls) == ["/api/agent", "/api/system/health"] and all(m == "GET" for m, _, _ in calls)


def test_api_selftest_token_rejected_and_pc_off(client):
    hub = client.app.state.hub
    calls = []
    fake_agent(hub, calls, {"/api/agent": (401, {"detail": "Token ungültig"}), "/api/system/health": (401, {})})
    hub.status, hub.features = "online", ["agent_status", "health"]
    r = {x["id"]: x for x in client.get("/api/selftest", headers=MASTER).json()["items"]}
    assert r["agent"]["state"] == "bad" and r["health"]["state"] == "warn"
    calls.clear()
    hub.status, hub.features = "offline", []
    r = {x["id"]: x for x in client.get("/api/selftest", headers=MASTER).json()["items"]}
    assert calls == [] and r["agent"]["state"] == "warn" and r["lhm"]["state"] == "skip"
