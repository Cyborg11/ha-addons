"""Practice tests (Phase 12.6, part B): catalogue, marks kept in the hub, and the buttons (standby then wake, notification, PIN)."""
import asyncio
import json
import os
import time

os.environ["HUB_NO_AUTOCREATE"] = "1"

import pytest
from fastapi.testclient import TestClient

from app import main as main_mod, notify as notify_mod, practice as pr
from app.main import create_app


# ---- catalogue -------------------------------------------------------------------------------------------------------------

def test_catalogue_is_consistent():
    ids = [t["id"] for t in pr.TESTS]
    assert len(ids) == len(set(ids)) == 19
    from app.hubinfo import KNOWN_FEATURES
    for t in pr.TESTS:
        assert t["title"] and t["how"]
        assert t["needs"] is None or t["needs"] in KNOWN_FEATURES, t["id"]
        assert t["link"] or t["button"], t["id"]                         # every test leads somewhere
        if t["link"]:
            assert t["link"]["tab"] in ("dash", "steam", "gallery", "tools", "files", "auto", "claude", "system")
            assert set(t["link"]) <= {"tab", "part", "el"} and ("part" not in t["link"] or t["link"]["tab"] == "dash")
        if t["button"]:
            assert t["button"]["kind"] in ("standby_wake", "notify_buttons", "pin")
    assert {t["id"] for t in pr.TESTS if t["button"]} == {"standby_wake", "notify_buttons", "pin"}


def test_public_tests_availability_and_blocked_buttons():
    entries = {"scene": {"state": "ok", "at": 5.0, "by": "Handy", "note": "", "run": {"at": 4.0, "ok": True, "text": "x"}}}
    setup = {"pc_mac": True, "notify": True, "notify_buttons": True}
    out = {t["id"]: t for t in pr.public_tests(entries, [], **setup)}
    assert all(t["available"] for t in out.values())                     # PC off, no features known: don't guess
    assert out["scene"]["mark"] == {"state": "ok", "at": 5.0, "by": "Handy", "note": ""} and out["scene"]["run"]["text"] == "x"
    assert out["pin"]["mark"] is None and out["pin"]["blocked"] is None
    out = {t["id"]: t for t in pr.public_tests({}, ["standby", "display"], **setup)}
    assert out["steam_uninstall"]["available"] is False and "„steam_uninstall“" in out["steam_uninstall"]["why"]
    assert out["display"]["available"] and out["scene"]["available"]
    assert "pc_mac" in pr.blocked(pr.BY_ID["standby_wake"], pc_mac=False, notify=True, notify_buttons=True)
    assert "notify_service" in pr.blocked(pr.BY_ID["notify_buttons"], pc_mac=True, notify=False, notify_buttons=False)
    assert "public_url" in pr.blocked(pr.BY_ID["notify_buttons"], pc_mac=True, notify=True, notify_buttons=False)
    assert pr.blocked(pr.BY_ID["scene"], pc_mac=False, notify=False, notify_buttons=False) is None


def test_active_jobs():
    assert pr.active_jobs({"job": {"state": "running"}}) and pr.active_jobs({"jobs": [{"state": "done"}, {"state": "queued"}]})
    assert not pr.active_jobs({"jobs": [{"state": "done"}]}) and not pr.active_jobs(None) and not pr.active_jobs({"jobs": ["x"]})


# ---- store -----------------------------------------------------------------------------------------------------------------

def test_store_marks_runs_and_reset(tmp_path):
    t = [1000.0]
    s = pr.PracticeStore(tmp_path / "practice.json", clock=lambda: t[0])
    assert s.mark("pc1", "scene", "ok", "Handy") == {"state": "ok", "at": 1000.0, "by": "Handy", "note": ""}
    t[0] = 2000.0
    e = s.mark("pc1", "pin", "problem", "Tablet", "  Dialog\nkam \x00 nicht " + "x" * 300)
    assert e["state"] == "problem" and e["note"].startswith("Dialog kam nicht x") and len(e["note"]) == pr.NOTE_MAX
    run = s.set_run("pc1", "pin", False, "Keine PIN")
    assert run == {"at": 2000.0, "ok": False, "text": "Keine PIN"}
    assert s.mark("pc1", "pin", None, "Handy") == {"run": run}            # reset keeps the last button run
    assert s.mark("pc1", "scene", None, "Handy") == {}
    assert s.entries("pc1") == {"pin": {"run": run}} and s.entries("pc2") == {}
    again = pr.PracticeStore(tmp_path / "practice.json")
    assert again.entries("pc1") == {"pin": {"run": run}}
    for bad in (("nope", "ok", None), ("scene", "maybe", None), ("scene", "ok", 5)):
        with pytest.raises(pr.PracticeError):
            s.mark("pc1", bad[0], bad[1], "Handy", bad[2])


def test_store_drops_broken_entries(tmp_path):
    path = tmp_path / "practice.json"
    path.write_text(json.dumps({"pcs": {"pc1": {"nope": {"state": "ok", "at": 1}, "pin": {"state": "weird", "at": 1},
                                                "scene": {"state": "ok", "at": 5, "by": "H", "note": "a\nb", "run": {"at": "x"}},
                                                "energy": {"run": {"at": 3, "ok": 1, "text": "t"}}},
                                        "pc2": "kaputt"}}), encoding="utf-8")
    s = pr.PracticeStore(path)
    assert s.entries("pc1") == {"scene": {"state": "ok", "at": 5.0, "by": "H", "note": "a b"},
                                "energy": {"run": {"at": 3.0, "ok": False, "text": "t"}}}
    path.write_text("{kein json", encoding="utf-8")
    assert pr.PracticeStore(path).entries("pc1") == {}


# ---- standby, then wake ----------------------------------------------------------------------------------------------------

class FakeHub:
    def __init__(self, code=200):
        self.pc_id, self.name, self.status, self.wake_timeout = "pc1", "PC", "online", 120
        self.practice_run, self.broadcasts, self.actions, self.code = None, 0, [], code

    async def agent_action(self, name, body):
        self.actions.append(name)
        if self.code is None:
            raise RuntimeError("kaputt")
        return self.code, ({"ok": True} if self.code == 200 else {"detail": "Abgelehnt"})

    async def broadcast(self):
        self.broadcasts += 1


class Rig:
    """Fake clock and sleep: the PC drops off ``gone_after`` s after the start and answers ``back_after`` s after the magic packet."""

    def __init__(self, gone_after=5, back_after=20, wake_error=None, code=200):
        self.t, self.hub, self.expected, self.woke_at, self.gone = 1000.0, FakeHub(code), [], None, False

        def send_wake(hub):
            if wake_error:
                raise wake_error
            self.woke_at = self.t
            hub.status = "waking"

        async def sleep(s):
            self.t += s
            if not self.gone and gone_after is not None and self.t - self.start >= gone_after:
                self.gone, self.hub.status = True, "offline"
            if self.woke_at is not None and back_after is not None and self.t - self.woke_at >= back_after:
                self.hub.status = "online"

        self.runner = pr.StandbyWake(send_wake, self.expected.append, sleep=sleep, clock=lambda: self.t)

    def go(self):
        self.start = self.t
        self.runner.start(self.hub)
        return asyncio.run(self.runner.run(self.hub))


def test_standby_wake_times_both_halves():
    rig = Rig()
    ok, text = rig.go()
    assert ok and text == "Der PC war nach 5 s im Energiesparmodus und 20 s nach dem Magic Packet wieder online."
    assert rig.hub.actions == ["standby"] and rig.expected == ["pc1"] and rig.woke_at == 1000.0 + 5 + pr.SETTLE_S
    run = rig.hub.practice_run
    assert run["state"] == "ok" and run["phase"] == "done" and run["ended"] == rig.t and run["text"] == text
    assert rig.hub.broadcasts >= 4                                         # gone, settle, wake, done
    rig.runner.start(rig.hub)                                              # a finished run doesn't block the next one
    with pytest.raises(pr.PracticeError):
        rig.runner.start(rig.hub)


@pytest.mark.parametrize("kw, part, woke", [
    ({"code": 500}, "nicht ausgeführt: Abgelehnt", False),
    ({"code": None}, "Unerwarteter Fehler: RuntimeError", False),
    ({"gone_after": None}, f"nach {pr.GONE_TIMEOUT_S} s noch", False),
    ({"wake_error": OSError("Netz weg")}, "Aufwecken fehlgeschlagen: OSError. Weck den PC am Gerät selbst.", False),
    ({"back_after": None}, f"{120 + pr.WAKE_GRACE_S} s nach dem Magic Packet nicht gemeldet", True),
])
def test_standby_wake_failures(kw, part, woke):
    rig = Rig(**kw)
    ok, text = rig.go()
    assert not ok and part in text, text
    assert rig.hub.practice_run["state"] == "error" and (rig.woke_at is not None) == woke
    if kw.get("code") != 200 and "code" in kw:
        assert rig.expected == [] and rig.hub.status == "online"           # standby never happened: no "expected off", PC untouched


# ---- API -------------------------------------------------------------------------------------------------------------------

OPTS = {"ui_token": "master", "confirm_pin": "4711", "notify_service": "notify.mobile_app_test", "public_url": "https://hub.example",
        "pcs": [{"name": "Gaming-PC", "host": "10.0.0.5", "token": "t1", "mac": "AA:BB:CC:DD:EE:FF"}], "tools_check": False}
MASTER = {"Authorization": "Bearer master"}
PIN = {**MASTER, "X-Confirm-PIN": "4711"}


def make(tmp_path, monkeypatch, **over):
    sent, calls = [], []

    async def fake_send(self, title, message, tag=None, actions=None):
        sent.append((title, message, tag, actions))
        return (True, "") if not over.get("send_fails") else (False, "Home Assistant antwortete 500")

    monkeypatch.setattr(notify_mod.HaNotifier, "send", fake_send)
    monkeypatch.setattr(main_mod, "send_magic_packet", lambda mac, ip: calls.append(("wol", mac)))
    opts = {**json.loads(json.dumps(OPTS)), **{k: v for k, v in over.items() if k != "send_fails"}}
    c = TestClient(create_app(opts, data_dir=tmp_path))
    c.sent, c.calls = sent, calls
    return c


def arm(c, status="online", features=("standby",)):
    hub = c.app.state.hub
    hub.status, hub.features = status, list(features)

    async def act(name, body):
        c.calls.append(("ACTION", name))
        return 200, {"ok": True}

    hub.agent_action = act
    return hub


def view_token(c):
    code = c.post("/api/pair", headers=MASTER, json={"base": "http://x", "role": "view"}).json()["code"]
    return c.post("/api/pair/redeem", json={"code": code}).json()["token"]


def audit(c):
    return json.dumps(c.get("/api/audit", headers=MASTER).json(), ensure_ascii=False)


def test_api_list_and_marks(tmp_path, monkeypatch):
    with make(tmp_path, monkeypatch) as c:
        arm(c, features=["standby", "steam"])
        assert c.get("/api/practice").status_code == 401
        view = {"Authorization": "Bearer " + view_token(c)}
        assert c.get("/api/practice", headers=view).status_code == 403
        assert c.put("/api/practice/scene", headers=view, json={"state": "ok"}).status_code == 403
        d = c.get("/api/practice", headers=MASTER).json()
        assert d["total"] == 19 and d["done"] == 0 and d["pin"] is True and d["run"] is None and d["pc"] == c.app.state.hub.pc_id
        t = {x["id"]: x for x in d["tests"]}
        assert t["display"]["available"] is False and t["standby_wake"]["blocked"] is None and t["notify_buttons"]["blocked"] is None
        r = c.put("/api/practice/scene", headers=MASTER, json={"state": "ok"})
        assert r.status_code == 200 and r.json()["state"] == "ok" and r.json()["by"] == "Hauptschlüssel"
        assert c.put("/api/practice/pin", headers=MASTER, json={"state": "problem", "note": "PIN kam nicht"}).status_code == 200
        assert c.put("/api/practice/pin", headers=MASTER, json={"state": "bad"}).status_code == 400
        assert c.put("/api/practice/nope", headers=MASTER, json={"state": "ok"}).status_code == 404
        d = c.get("/api/practice", headers=MASTER).json()
        assert d["done"] == 1 and {x["id"]: x for x in d["tests"]}["pin"]["mark"]["note"] == "PIN kam nicht"
        assert c.put("/api/practice/scene", headers=MASTER, json={"state": None}).json() == {}
        log = audit(c)
        assert "Praxistest klappt" in log and "Praxistest: Problem" in log and "PIN kam nicht" in log and "Praxistest zurückgesetzt" in log
    with make(tmp_path, monkeypatch) as c:                                 # kept across restarts
        assert {x["id"]: x for x in c.get("/api/practice", headers=MASTER).json()["tests"]}["pin"]["mark"]["state"] == "problem"


def test_api_pin_button(tmp_path, monkeypatch):
    with make(tmp_path, monkeypatch) as c:
        assert c.post("/api/practice/scene/run", headers=MASTER).status_code == 404     # no button
        assert c.post("/api/practice/pin/run", headers=MASTER).status_code == 428
        assert c.post("/api/practice/pin/run", headers={**MASTER, "X-Confirm-PIN": "0000"}).status_code == 403
        d = c.post("/api/practice/pin/run", headers=PIN).json()
        assert d["ok"] is True and "PIN angenommen" in d["text"] and d["run"]["ok"] is True
        assert c.calls == []                                               # nothing happened on the PC
    with make(tmp_path / "nopin", monkeypatch, confirm_pin="") as c:
        d = c.post("/api/practice/pin/run", headers=MASTER).json()
        assert d["ok"] is False and "confirm_pin" in d["text"]
        assert {x["id"]: x for x in c.get("/api/practice", headers=MASTER).json()["tests"]}["pin"]["run"]["ok"] is False


def test_api_notify_button(tmp_path, monkeypatch):
    with make(tmp_path, monkeypatch) as c:
        d = c.post("/api/practice/notify_buttons/run", headers=MASTER).json()
        assert d["ok"] is True and len(c.sent) == 1
        title, message, tag, actions = c.sent[0]
        assert tag == "pcc-practice" and [a["title"] for a in actions] == ["Energiesparmodus", "Aufwecken"]
        assert actions[0]["uri"].startswith("https://hub.example/#do=standby&pc=") and "#do=wake&pc=" in actions[1]["uri"]
        assert c.calls == []
    with make(tmp_path / "nourl", monkeypatch, public_url="") as c:
        r = c.post("/api/practice/notify_buttons/run", headers=MASTER)
        assert r.status_code == 409 and "public_url" in r.json()["detail"] and c.sent == []
    with make(tmp_path / "fails", monkeypatch, send_fails=True) as c:
        r = c.post("/api/practice/notify_buttons/run", headers=MASTER)
        assert r.status_code == 502 and "500" in r.json()["detail"]
        assert "Praxistest: Testmeldung mit Knöpfen" in audit(c)


def test_api_standby_wake_refuses_what_could_leave_the_pc_asleep(tmp_path, monkeypatch):
    with make(tmp_path, monkeypatch) as c:
        hub = arm(c)
        assert c.post("/api/practice/standby_wake/run", headers=MASTER).status_code == 428
        hub.status = "offline"
        assert c.post("/api/practice/standby_wake/run", headers=PIN).status_code == 409
        hub.status, hub.features = "online", []
        assert "Energiesparmodus" in c.post("/api/practice/standby_wake/run", headers=PIN).json()["detail"]
        hub.features, hub.snapshot = ["standby"], {"job": {"state": "running", "job_id": "j1"}}
        assert "KI-Job" in c.post("/api/practice/standby_wake/run", headers=PIN).json()["detail"]
        hub.snapshot, hub.opts["pc_mac"] = None, "kaputt"
        assert "ungültig" in c.post("/api/practice/standby_wake/run", headers=PIN).json()["detail"]
        hub.opts["pc_mac"] = ""
        assert "pc_mac" in c.post("/api/practice/standby_wake/run", headers=PIN).json()["detail"]
        assert c.calls == []


def test_api_standby_wake_runs_and_keeps_the_result(tmp_path, monkeypatch):
    with make(tmp_path, monkeypatch) as c:
        hub = arm(c)
        state = {"gone": False}

        async def fast(s):
            await asyncio.sleep(0)
            if not state["gone"]:
                state["gone"], hub.status = True, "offline"
            elif hub.status == "waking":
                hub.status = "online"

        c.app.state.standby_wake.sleep = fast
        r = c.post("/api/practice/standby_wake/run", headers=PIN)
        assert r.status_code == 202 and r.json()["run"]["label"] == "Energiesparmodus, dann aufwecken"
        for _ in range(60):
            d = c.get("/api/practice", headers=MASTER).json()
            if d["run"]["state"] != "running":
                break
            time.sleep(0.05)
        assert d["run"]["state"] == "ok", d["run"]
        assert c.calls == [("ACTION", "standby"), ("wol", "AA:BB:CC:DD:EE:FF")]
        t = {x["id"]: x for x in d["tests"]}["standby_wake"]
        assert t["run"]["ok"] is True and "wieder online" in t["run"]["text"] and t["mark"] is None    # marking stays the user's call
        assert c.get("/api/status", headers=MASTER).json()["practice_run"]["state"] == "ok"
        log = audit(c)
        assert "Praxistest gestartet" in log and "Praxistest beendet" in log
