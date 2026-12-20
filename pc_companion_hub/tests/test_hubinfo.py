"""Hub version and update hint (Phase 12.5)."""
import asyncio
import os
import re
from pathlib import Path

os.environ["HUB_NO_AUTOCREATE"] = "1"

import httpx
import pytest
from fastapi.testclient import TestClient

from app import hubinfo
from app.main import create_app

ADDON = Path(__file__).resolve().parent.parent
OPTS = {"ui_token": "master", "pcs": [{"name": "Gaming-PC", "host": "10.0.0.5", "token": "t1"},
                                       {"name": "KI-PC", "host": "10.0.0.6", "token": "t2"}]}
MASTER = {"Authorization": "Bearer master"}
INFO = {"result": "ok", "data": {"version": "0.48.3", "version_latest": "0.49.0", "update_available": True, "auto_update": False}}


def config_version() -> str:
    return re.search(r'^version:\s*"([^"]+)"', (ADDON / "config.yaml").read_text(encoding="utf-8"), re.M).group(1)


class Clock:
    def __init__(self):
        self.t = 1000.0

    def __call__(self):
        return self.t


def supervisor(answer, calls):
    def handler(request: httpx.Request) -> httpx.Response:
        calls.append((request.url.path, request.headers.get("authorization")))
        return answer() if callable(answer) else httpx.Response(200, json=answer)
    return httpx.MockTransport(handler)


def test_version_from_config_and_env(monkeypatch, tmp_path):
    monkeypatch.delenv("HUB_VERSION", raising=False)
    assert hubinfo.read_version() == config_version()
    cfg = tmp_path / "config.yaml"
    cfg.write_text("name: x\nversion: '1.2.3'\nslug: y\n", encoding="utf-8")
    assert hubinfo.read_version(cfg) == "1.2.3"
    assert hubinfo.read_version(tmp_path / "missing.yaml") is None
    monkeypatch.setenv("HUB_VERSION", "9.9.9")
    assert hubinfo.read_version(cfg) == "9.9.9"


def test_unknown_features():
    assert hubinfo.unknown_features(["steam", "health", "gpu_lock"]) == []
    assert hubinfo.unknown_features(["steam", "fps", "inbox", 3, None]) == ["inbox"]


def test_known_features_are_used_by_the_hub():
    """Every listed feature must appear somewhere in the hub code; the list only names what this hub can show."""
    sources = [p for p in (ADDON / "app").rglob("*") if p.suffix in (".py", ".js", ".html") and p.name != "hubinfo.py"]
    text = "\n".join(p.read_text(encoding="utf-8") for p in sources)
    missing = [f for f in sorted(hubinfo.KNOWN_FEATURES) if not re.search(r"\b" + f + r"\b", text)]
    assert missing == []


def test_update_check_caches_and_retries(caplog):
    calls, clock = [], Clock()
    state = {"fail": False}

    def answer():
        return httpx.Response(502) if state["fail"] else httpx.Response(200, json=INFO)

    check = hubinfo.UpdateCheck("sup-token", "http://supervisor", transport=supervisor(answer, calls), clock=clock)
    info = asyncio.run(check.get())
    assert info == {"version": "0.48.3", "latest": "0.49.0", "update_available": True, "auto_update": False}
    assert calls == [("/addons/self/info", "Bearer sup-token")]
    clock.t += hubinfo.CHECK_EVERY_S - 1
    assert asyncio.run(check.get()) == info and len(calls) == 1          # cached
    clock.t += 2
    state["fail"] = True
    with caplog.at_level("INFO", logger="pc-companion-hub"):
        assert asyncio.run(check.get()) == info                              # failure keeps the last answer
        clock.t += hubinfo.RETRY_AFTER_S + 1
        assert asyncio.run(check.get()) == info
    assert len(calls) == 3
    assert sum("Supervisor nicht abrufbar" in r.message for r in caplog.records) == 1      # logged once
    clock.t += hubinfo.RETRY_AFTER_S - 1
    assert len(calls) == 3 and asyncio.run(check.get()) == info and len(calls) == 3        # no new request yet


def test_update_check_without_token_asks_nobody():
    calls = []
    check = hubinfo.UpdateCheck(None, transport=supervisor(INFO, calls))
    assert asyncio.run(check.get()) is None
    assert calls == []


def test_update_check_tolerates_odd_answers():
    calls = []
    check = hubinfo.UpdateCheck("t", transport=supervisor({"result": "ok"}, calls))
    assert asyncio.run(check.get()) == {"version": None, "latest": None, "update_available": False, "auto_update": None}
    bad = hubinfo.UpdateCheck("t", transport=supervisor(lambda: httpx.Response(200, text="kein json"), calls))
    assert asyncio.run(bad.get()) is None


@pytest.fixture()
def client(tmp_path, monkeypatch):
    monkeypatch.delenv("HUB_VERSION", raising=False)
    with TestClient(create_app(dict(OPTS), data_dir=tmp_path)) as c:
        yield c


def test_api_hub_outside_the_addon(client):
    assert client.get("/api/hub").status_code == 401
    d = client.get("/api/hub", headers=MASTER).json()
    assert d == {"version": config_version(), "latest": None, "update_available": None, "auto_update": None, "unknown_features": []}


def test_api_hub_with_supervisor_and_newer_agent(client):
    calls = []
    check = client.app.state.update_check
    check.token, check.transport = "sup-token", supervisor(INFO, calls)
    hubs = client.app.state.hubs
    first, second = list(hubs.values())
    first.features = ["steam", "health"]
    second.features = ["steam", "fps", "tv_mode", "prompt_inbox"]
    d = client.get("/api/hub", headers=MASTER).json()
    assert d == {"version": config_version(), "latest": "0.49.0", "update_available": True, "auto_update": False, "unknown_features": []}
    pid = list(hubs)[1]
    d = client.get("/api/hub", params={"pc": pid}, headers=MASTER).json()
    assert d["unknown_features"] == ["prompt_inbox", "tv_mode"]
    assert len(calls) == 1                                                   # one Supervisor request for both PCs
    assert client.get("/api/hub", params={"pc": "nope"}, headers=MASTER).status_code == 404
