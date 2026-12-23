"""Prompt inbox for SIG (Phase 12.7): keep prompts while the PC is off, hand them to the agent once it is online, follow them."""
import asyncio
import json
import os

os.environ["HUB_NO_AUTOCREATE"] = "1"

import pytest
from fastapi.testclient import TestClient

from app import inbox as ib, notify as notify_mod, selftest as st
from app.hub import Hub
from app.main import create_app

PROMPT = "Ein Leuchtturm im Sturm, Ölgemälde"


class FakeHub:
    """Hub of one PC whose agent answers /api/sig/send and /api/sig/status from lists (no network)."""

    def __init__(self, status="online", features=("sig_send",), pc_id="pc1"):
        self.pc_id, self.status, self.features = pc_id, status, list(features)
        self.calls: list[tuple] = []
        self.send_replies: list[tuple[int, dict]] = []
        self.states: dict[str, dict] = {}
        self.studio = "http://100.64.0.7:7870"

    async def agent_request(self, method, path, params=None, body=None, timeout=15.0):
        self.calls.append((method, path, params, body))
        if method == "POST" and path == "/api/sig/send":
            code, data = self.send_replies.pop(0) if self.send_replies else (200, {"ok": True, "queued": 0})
        elif method == "GET" and path == "/api/sig/status":
            ids = params["ids"].split(",")
            code, data = 200, {"configured": True, "studio": self.studio,
                               "items": {i: self.states.get(i, {"state": "queued", "images": 0}) for i in ids}}
        else:
            code, data = 404, {"detail": "nope"}
        return code, json.dumps(data).encode(), "application/json"

    def sends(self):
        return [c[3] for c in self.calls if c[1] == "/api/sig/send"]


def tick(box, hub, force=False):
    return asyncio.run(box.tick(hub, force))


@pytest.fixture
def clock():
    return [1000.0]


@pytest.fixture
def box(tmp_path, clock):
    return ib.Inbox(tmp_path / "sig_inbox.json", clock=lambda: clock[0])


def test_add_checks_the_input(box):
    for text in (None, "", "   ", 5, "x" * (ib.TEXT_MAX + 1)):
        with pytest.raises(ValueError):
            box.add("pc1", text, 1)
    for count in (0, 9, True, "2", 1.5):
        with pytest.raises(ValueError):
            box.add("pc1", "Hund", count)
    assert box.add("pc1", "  Hund  ", None)["text"] == "Hund"
    for _ in range(ib.MAX_ITEMS - 1):
        box.add("pc1", "Hund", 2)
    with pytest.raises(ib.InboxFull):
        box.add("pc2", "Katze", 1)


def test_nothing_happens_while_the_pc_is_off(box):
    hub = FakeHub(status="offline")
    box.add("pc1", PROMPT, 2)
    assert tick(box, hub) == [] and hub.calls == []
    assert box.known == {"pc1"}                       # the agent reported the feature before it went away
    assert box.public("pc1", [])["available"] is True and box.public("pc2", [])["available"] is False


def test_handover_oldest_first_and_text_deleted(box, tmp_path):
    a, b = box.add("pc1", PROMPT, 2), box.add("pc1", "Katze", 1)
    other = box.add("pc2", "Pferd", 1)
    hub = FakeHub()
    events = tick(box, hub)
    assert hub.sends() == [{"id": a["id"], "text": PROMPT, "count": 2}, {"id": b["id"], "text": "Katze", "count": 1}]
    assert [e[0] for e in events] == ["delivered", "delivered"]
    assert [i["id"] for i in box.items] == [other["id"]]
    saved = (tmp_path / "sig_inbox.json").read_text(encoding="utf-8")
    assert "Leuchtturm" not in saved and "Katze" not in saved and "Pferd" in saved
    pub = box.public("pc1", ["sig_send"])
    assert pub["items"] == [] and [s["id"] for s in pub["sent"]] == [b["id"], a["id"]]        # newest first
    assert pub["sent"][0]["state"] == "queued" and "text" not in pub["sent"][0]


def test_retryable_failure_waits_and_backs_off(box, clock):
    box.add("pc1", PROMPT, 1)
    box.add("pc1", "Katze", 1)
    hub = FakeHub()
    hub.send_replies = [(503, {"detail": "Das Studio läuft nicht.", "code": "studio_down", "retry": True})] * 2
    tick(box, hub)
    assert len(hub.sends()) == 1                     # stops at the first failure, keeps the order
    w = box.public("pc1", ["sig_send"])["wait"]
    assert w["code"] == "studio_down" and w["next_s"] == ib.RETRY_S[0] and box.items[0]["error"] == "Das Studio läuft nicht."
    clock[0] += 5
    tick(box, hub)
    assert len(hub.sends()) == 1
    clock[0] += ib.RETRY_S[0]
    tick(box, hub)
    assert len(hub.sends()) == 2 and box.wait["pc1"]["next"] == clock[0] + ib.RETRY_S[1]
    clock[0] += ib.RETRY_S[1]
    tick(box, hub)
    assert len(box.items) == 0 and "pc1" not in box.wait


def test_agent_unreachable_counts_as_retry(box):
    box.add("pc1", PROMPT, 1)
    hub = FakeHub()
    hub.send_replies = [(502, {"detail": "Agent nicht erreichbar: ConnectError"})]
    tick(box, hub)
    assert box.items and box.wait["pc1"]["code"] == "502"


def test_pc_back_online_tries_at_once(box, clock):
    box.add("pc1", PROMPT, 1)
    hub = FakeHub()
    hub.send_replies = [(503, {"detail": "x", "code": "studio_down", "retry": True})]
    tick(box, hub)
    hub.status = "offline"
    tick(box, hub)
    hub.status = "online"
    tick(box, hub)                                   # no waiting for the back-off
    assert len(hub.sends()) == 2 and not box.items


def test_rejected_prompt_stays_until_retry(box):
    bad = box.add("pc1", "???", 1)
    good = box.add("pc1", PROMPT, 1)
    hub = FakeHub()
    hub.send_replies = [(422, {"detail": "Das Studio lehnt den Prompt ab: zu kurz", "code": "rejected", "retry": False})]
    events = tick(box, hub)
    assert [e[0] for e in events] == ["rejected", "delivered"]
    assert box.items[0]["id"] == bad["id"] and box.items[0]["final"] is True and "zu kurz" in box.items[0]["error"]
    assert [s["id"] for s in box.sent] == [good["id"]]
    tick(box, hub)
    assert len(hub.sends()) == 2                     # a rejected prompt is not sent again by itself
    assert box.retry(bad["id"])["final"] is False and box.retry("nope") is None
    tick(box, hub)
    assert not box.items and len(hub.sends()) == 3


def test_follow_states_and_question_once(box, clock):
    a = box.add("pc1", PROMPT, 2)
    hub = FakeHub()
    tick(box, hub)
    statuses = lambda: [c for c in hub.calls if c[1] == "/api/sig/status"]
    assert len(statuses()) == 1 and statuses()[0][2] == {"ids": a["id"]}
    hub.states[a["id"]] = {"state": "question", "images": 0}
    assert tick(box, hub) == []                      # not yet: the hub asks every STATUS_EVERY_S
    clock[0] += ib.STATUS_EVERY_S
    events = tick(box, hub)
    assert [e[0] for e in events] == ["question"] and box.studio["pc1"] == hub.studio
    clock[0] += ib.STATUS_EVERY_S
    assert tick(box, hub) == []                      # told once
    hub.states[a["id"]] = {"state": "done", "images": 2}
    clock[0] += ib.STATUS_EVERY_S
    tick(box, hub)
    assert box.public("pc1", ["sig_send"])["sent"][0] | {} == {"id": a["id"], "count": 2, "created": 1000.0, "at": 1000.0,
                                                               "state": "done", "images": 2}
    n = len(statuses())
    clock[0] += ib.STATUS_EVERY_S
    tick(box, hub)
    assert len(statuses()) == n                      # nothing open, nothing to ask


def test_sent_entries_expire_after_a_day(box, clock):
    box.add("pc1", PROMPT, 1)
    tick(box, FakeHub())
    clock[0] += ib.SENT_KEEP_S + 1
    assert box.public("pc1", ["sig_send"])["sent"] == []


def test_kept_across_restarts_and_remove(tmp_path, box):
    a = box.add("pc1", PROMPT, 3)
    tick(box, FakeHub(status="offline"))
    again = ib.Inbox(tmp_path / "sig_inbox.json")
    assert again.items[0]["text"] == PROMPT and again.items[0]["count"] == 3 and again.known == {"pc1"}
    assert again.remove(a["id"]) is True and again.remove(a["id"]) is False
    assert ib.Inbox(tmp_path / "sig_inbox.json").items == []


def test_broken_file_starts_empty(tmp_path):
    (tmp_path / "sig_inbox.json").write_text("{kaputt", encoding="utf-8")
    assert ib.Inbox(tmp_path / "sig_inbox.json").items == []


# ---- self test row -------------------------------------------------------------------------------------------------------

def test_selftest_row():
    row = lambda **kw: st.check_sig(st.Facts(**kw))
    assert row(status="offline")["state"] == st.SKIP
    assert "2 Prompts warten" in row(status="offline", inbox_known=True, inbox_waiting=2)["text"]
    off = row(status="online", features=["health"])
    assert off["state"] == st.OFF and "sig_token.py neu" in off["text"]
    assert row(status="online", features=[], inbox_waiting=1)["state"] == st.BAD
    assert row(status="online", features=["sig_send"])["state"] == st.OK
    warn = row(status="online", features=["sig_send"], inbox_waiting=1, inbox_wait="Das Studio läuft nicht.")
    assert warn["state"] == st.WARN and "Studio läuft nicht" in warn["text"]


# ---- API -----------------------------------------------------------------------------------------------------------------

OPTS = {"ui_token": "master", "notify_service": "notify.mobile_app_test", "public_url": "https://hub.example",
        "pcs": [{"name": "Gaming-PC", "host": "10.0.0.5", "token": "t1", "mac": "AA:BB:CC:DD:EE:FF"}], "tools_check": False}
MASTER = {"Authorization": "Bearer master"}


def make(tmp_path, monkeypatch):
    sent = []

    async def fake_send(self, title, message, tag=None, actions=None):
        sent.append((title, message, tag, actions))
        return True, ""

    async def no_poll(self):                          # the real poll would reach for 10.0.0.5 and set the PC offline
        return None

    monkeypatch.setattr(notify_mod.HaNotifier, "send", fake_send)
    monkeypatch.setattr(Hub, "run", no_poll)
    c = TestClient(create_app(json.loads(json.dumps(OPTS)), data_dir=tmp_path))
    c.sent = sent
    return c


def arm(c, status="online", features=("sig_send",)):
    """Let the hub's PC look online (or off) with a fake agent."""
    hub, fake = c.app.state.hub, FakeHub(status, features, c.app.state.hub.pc_id)
    hub.status, hub.features = status, list(features)
    hub.agent_request = fake.agent_request
    return fake


def view_token(c):
    code = c.post("/api/pair", headers=MASTER, json={"base": "http://x", "role": "view"}).json()["code"]
    return c.post("/api/pair/redeem", json={"code": code}).json()["token"]


def test_api_rights_and_availability(tmp_path, monkeypatch):
    with make(tmp_path, monkeypatch) as c:
        arm(c, status="offline", features=())
        assert c.get("/api/inbox").status_code == 401
        view = {"Authorization": "Bearer " + view_token(c)}
        assert c.get("/api/inbox", headers=view).status_code == 403
        assert c.post("/api/inbox", headers=view, json={"text": PROMPT}).status_code == 403
        assert c.get("/api/inbox", headers=MASTER).json()["available"] is False
        assert c.post("/api/inbox", headers=MASTER, json={"text": PROMPT}).status_code == 409


def test_api_keep_while_off_then_hand_over(tmp_path, monkeypatch):
    with make(tmp_path, monkeypatch) as c:
        fake = arm(c, status="online")
        c.get("/api/inbox", headers=MASTER)
        fake.status = c.app.state.hub.status = "offline"         # the agent was seen with the feature, now the PC is off
        asyncio.run(c.app.state.inbox.tick(c.app.state.hub))
        assert c.post("/api/inbox", headers=MASTER, json={"text": "", "count": 1}).status_code == 400
        assert c.post("/api/inbox", headers=MASTER, json={"text": PROMPT, "count": 9}).status_code == 400
        d = c.post("/api/inbox", headers=MASTER, json={"text": PROMPT, "count": 2}).json()
        assert d["available"] and d["items"][0]["text"] == PROMPT and d["items"][0]["id"] == d["id"] and fake.sends() == []
        c.app.state.hub.status = "online"
        d = c.post("/api/inbox", headers=MASTER, json={"text": "Katze", "count": 1}).json()     # PC on: straight through
        assert [s["text"] for s in fake.sends()] == [PROMPT, "Katze"] and d["items"] == [] and len(d["sent"]) == 2
        log = json.dumps(c.get("/api/audit", headers=MASTER).json(), ensure_ascii=False)
        assert "Prompt in die Inbox gelegt" in log and "Prompt an SIG übergeben" in log and "2 Bilder" in log
        assert "Leuchtturm" not in log and "Katze" not in log            # prompts never in the audit log
        assert c.delete("/api/inbox/" + d["sent"][0]["id"], headers=MASTER).status_code == 200
        assert c.delete("/api/inbox/nope", headers=MASTER).status_code == 404


def test_api_question_notifies_without_the_prompt(tmp_path, monkeypatch):
    with make(tmp_path, monkeypatch) as c:
        fake = arm(c)
        fake.states = {}
        orig = fake.agent_request

        async def asking(method, path, params=None, body=None, timeout=15.0):
            if path == "/api/sig/status":
                fake.states = {i: {"state": "question", "images": 0} for i in params["ids"].split(",")}
            return await orig(method, path, params, body, timeout)

        c.app.state.hub.agent_request = asking
        c.post("/api/inbox", headers=MASTER, json={"text": PROMPT})
        for _ in range(50):
            if c.sent:
                break
            asyncio.run(asyncio.sleep(0.02))
        title, message, tag, actions = c.sent[0]
        assert title == "SIG hat eine Rückfrage" and "Leuchtturm" not in message and tag.endswith("sig-question")
        assert actions[0] == {"action": "URI", "title": "Studio öffnen", "uri": fake.studio}
        assert actions[1]["uri"] == "https://hub.example/#do=show:inboxpanel&pc=" + c.app.state.hub.pc_id


def test_api_retry(tmp_path, monkeypatch):
    with make(tmp_path, monkeypatch) as c:
        fake = arm(c)
        fake.send_replies = [(422, {"detail": "Das Studio lehnt den Prompt ab: x", "code": "rejected", "retry": False})]
        d = c.post("/api/inbox", headers=MASTER, json={"text": PROMPT}).json()
        assert d["items"][0]["final"] is True
        d = c.post("/api/inbox/" + d["id"] + "/retry", headers=MASTER).json()
        assert d["items"] == [] and len(fake.sends()) == 2
        assert c.post("/api/inbox/nope/retry", headers=MASTER).status_code == 404
