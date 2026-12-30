"""Freigabe von Geräten und Sicherung nach docs/sync-api.md (Repo Cyborg11/Augur)."""
from __future__ import annotations

import json
import os
import secrets
import socket
import sqlite3
import subprocess
import sys
import time
import uuid
from pathlib import Path
from urllib.error import HTTPError, URLError
from urllib.request import Request, urlopen

import pytest
from fastapi.testclient import TestClient

from server import devices as devices_module
from server.main import INGRESS_IP

from .conftest import make_event, post, via_home_assistant


class Phone:
    """Ein Gerät am Tailnet-Weg: Die Gegenstelle ist tailscaled auf demselben Rechner."""

    def __init__(self, app, name="Pixel 7"):
        self.key = secrets.token_urlsafe(32)
        self.name = name
        self.http = TestClient(app, client=("127.0.0.1", 40000), headers={"Authorization": f"Bearer {self.key}"})

    def ask(self):
        return self.http.post("/geraete", json={"geraet": str(uuid.uuid4()), "name": self.name})


@pytest.fixture
def phone(app):
    return Phone(app)


def listed(client) -> list[dict]:
    r = client.get("/geraete")
    assert r.status_code == 200, r.text
    return r.json()["geraete"]


def set_status(client, nr: int, status: str):
    return client.post(f"/geraete/{nr}", json={"status": status})


# --- Ablauf der Freigabe


def test_device_syncs_only_after_approval(client, phone):
    assert phone.http.get("/events").status_code == 401
    r = phone.ask()
    assert r.status_code == 200 and r.headers["cache-control"] == "no-store"
    code = r.json()["code"]
    assert r.json() == {"status": "wartet", "code": code} and len(code) == 6

    # Wartend: weder lesen noch schreiben noch sichern
    assert post(phone.http, make_event()).status_code == 403
    assert phone.http.get("/events").status_code == 403
    assert phone.http.get("/export").status_code == 403

    (row,) = listed(client)
    assert (row["name"], row["code"], row["status"]) == ("Pixel 7", code, "wartet")
    assert set_status(client, row["nr"], "freigegeben").json()["geraete"][0]["status"] == "freigegeben"

    assert phone.ask().json() == {"status": "freigegeben", "code": None}
    assert post(phone.http, make_event()).status_code == 200
    assert phone.http.get("/events").json()["marke"] == 1
    assert phone.http.get("/export").status_code == 200


def test_rejected_batch_stores_nothing(app, phone):
    post(phone.http, make_event())
    phone.ask()
    post(phone.http, make_event())
    assert app.state.store.count() == 0


def test_blocked_device_loses_access_and_can_be_approved_again(client, phone):
    phone.ask()
    nr = listed(client)[0]["nr"]
    set_status(client, nr, "freigegeben")
    set_status(client, nr, "gesperrt")
    assert phone.http.get("/events").status_code == 403
    # Eine neue Anfrage mit demselben Schlüssel hebt die Sperre nicht auf.
    assert phone.ask().json() == {"status": "gesperrt", "code": None}
    assert len(listed(client)) == 1
    set_status(client, nr, "freigegeben")
    assert phone.http.get("/events").status_code == 200


def test_asking_again_keeps_code_and_entry(client, phone):
    first = phone.ask().json()
    assert phone.ask().json() == first
    assert len(listed(client)) == 1


def test_each_device_needs_its_own_approval(app, client, phone):
    other = Phone(app, "Tablet")
    phone.ask(), other.ask()
    set_status(client, listed(client)[0]["nr"], "freigegeben")
    assert phone.http.get("/events").status_code == 200
    assert other.http.get("/events").status_code == 403


def test_approval_survives_restart(make_app, tmp_path):
    first = make_app()
    phone = Phone(first)
    phone.ask()
    set_status(via_home_assistant(first), 1, "freigegeben")
    first.state.store.close()
    again = TestClient(make_app(), client=("127.0.0.1", 1), headers=phone.http.headers)
    assert again.get("/events").status_code == 200


def test_waiting_requests_are_limited_but_known_devices_stay(app, client, phone, monkeypatch):
    monkeypatch.setattr(devices_module, "MAX_WARTEND", 3)
    phone.ask()
    set_status(client, 1, "freigegeben")
    for i in range(6):
        Phone(app, f"Fremd {i}").ask()
    assert [d["name"] for d in listed(client)] == ["Pixel 7", "Fremd 3", "Fremd 4", "Fremd 5"]


def test_rename(client, phone):
    phone.ask()
    assert client.post("/geraete/1", json={"name": "  Handy   von Anna "}).json()["geraete"][0]["name"] == "Handy von Anna"
    assert listed(client)[0]["status"] == "wartet"


# --- Wer darf freigeben


def test_devices_cannot_manage_devices(client, phone):
    phone.ask()
    set_status(client, 1, "freigegeben")
    assert phone.http.get("/geraete").status_code == 403
    assert set_status(phone.http, 1, "gesperrt").status_code == 403


@pytest.mark.parametrize("groups", ["system-users", "system-read-only", "", None, "not-system-admin", "system-admins"])
def test_other_home_assistant_users_only_read(app, client, phone, groups):
    post(client, make_event())
    phone.ask()
    user = via_home_assistant(app, groups)
    assert user.get("/health").json()["verwaltung"] is False
    assert user.get("/events").json()["marke"] == 1
    assert user.get("/export").status_code == 200
    assert post(user, make_event()).status_code == 401
    assert user.get("/geraete").status_code == 403
    assert set_status(user, 1, "freigegeben").status_code == 403
    assert listed(client)[0]["status"] == "wartet"
    assert app.state.store.count() == 1


def test_other_home_assistant_user_writes_after_approval(app, client):
    """Wer nur lesen darf, kann wie jedes Handy um Freigabe bitten."""
    user = via_home_assistant(app, "system-users")
    user.headers["Authorization"] = f"Bearer {secrets.token_urlsafe(32)}"
    assert user.post("/geraete", json={"geraet": str(uuid.uuid4()), "name": "PC"}).json()["status"] == "wartet"
    assert post(user, make_event()).status_code == 403
    assert user.get("/events").status_code == 200
    set_status(client, 1, "freigegeben")
    assert post(user, make_event()).status_code == 200
    assert user.get("/geraete").status_code == 403


@pytest.mark.parametrize("groups", ["system-admin", "system-users,system-admin"])
def test_administrators_manage(app, groups):
    assert via_home_assistant(app, groups).get("/geraete").status_code == 200


@pytest.mark.parametrize("host,headers", [
    ("127.0.0.1", {"X-Ingress-Path": "/api/hassio_ingress/abc"}),                                  # über Tailscale mit nachgemachtem Kopf
    ("127.0.0.1", {"X-Ingress-Path": "/x", "X-Remote-User-Groups": "system-admin"}),
    (INGRESS_IP, {"X-Remote-User-Groups": "system-admin"}),
    ("127.0.0.1", {"X-Ingress-Path": "/x", "X-Forwarded-For": INGRESS_IP, "X-Real-IP": INGRESS_IP}),
    ("192.168.1.20", {"X-Ingress-Path": "/x", "Forwarded": f"for={INGRESS_IP}"}),
    (INGRESS_IP, {}),                                                                              # Wachhund des Supervisors, kein Nutzer
])
def test_home_assistant_cannot_be_faked(app, host, headers):
    c = TestClient(app, client=(host, 1), headers=headers)
    assert c.get("/events").status_code == 401
    assert c.get("/export").status_code == 401
    assert c.get("/geraete").status_code == 403
    assert c.get("/health").json()["verwaltung"] is False


def test_start_script_ignores_proxy_headers(tmp_path):
    """Startet den Server wie run.sh und gibt sich als Home Assistant aus. Es zählt nur die echte Gegenstelle."""
    root = Path(__file__).parent.parent
    assert "\nexec python3 -m server\n" in (root / "run.sh").read_text(encoding="utf-8")

    with socket.socket() as a, socket.socket() as b:
        a.bind(("127.0.0.1", 0)), b.bind(("127.0.0.1", 0))
        port, guests = a.getsockname()[1], b.getsockname()[1]
    env = {**os.environ, "AUGUR_HOST": "127.0.0.1", "AUGUR_PORT": str(port), "AUGUR_TISCH_PORT": str(guests), "AUGUR_DATA": str(tmp_path / "d")}
    server = subprocess.Popen([sys.executable, "-m", "server"], cwd=root, env=env, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
    try:
        spoofed = {"X-Forwarded-For": INGRESS_IP, "X-Ingress-Path": "/x", "X-Remote-User-Groups": "system-admin"}

        def get(p, path):
            for _ in range(100):
                try:
                    with urlopen(Request(f"http://127.0.0.1:{p}{path}", headers=spoofed)) as r:
                        return r.status, json.load(r)
                except HTTPError as e:
                    return e.code, None
                except URLError:
                    time.sleep(0.1)
            raise AssertionError("Der Server startet nicht")

        assert get(port, "/health")[1]["verwaltung"] is False
        assert get(port, "/events")[0] == 401
        assert get(guests, "/health")[1]["tisch"] is True
        assert get(guests, "/events")[0] == 404
    finally:
        server.kill()
        server.wait()


# --- Eingaben


@pytest.mark.parametrize("header", ["", "Bearer", "Bearer kurz", "Basic " + "a" * 43, "Bearer " + "a" * 44, "Bearer " + "ä" * 43])
def test_malformed_key_is_no_access(app, header):
    c = TestClient(app, client=("127.0.0.1", 1), headers={"Authorization": header.encode("latin-1")})
    assert c.get("/events").status_code == 401
    assert c.post("/geraete", json={"geraet": str(uuid.uuid4()), "name": "x"}).status_code == 401


@pytest.mark.parametrize("body", [
    {}, {"geraet": "x", "name": "a"}, {"geraet": str(uuid.uuid4()), "name": "  "}, {"geraet": str(uuid.uuid4()), "name": "a" * 61},
    {"geraet": str(uuid.uuid4()), "name": "a\u0007"}, {"geraet": str(uuid.uuid4()), "name": "a", "status": "freigegeben"},
])
def test_invalid_request_is_422(client, phone, body):
    assert phone.http.post("/geraete", json=body).status_code == 422
    assert listed(client) == []


def test_large_request_is_413(phone):
    assert phone.http.post("/geraete", content=b"x" * 5000).status_code == 413


@pytest.mark.parametrize("nr,body,status", [
    ("1", {"status": "wartet"}, 422), ("1", {"status": "admin"}, 422), ("2", {"status": "gesperrt"}, 404), ("0", {}, 404),
    ("99999999999999999999999", {"status": "gesperrt"}, 404), ("x", {}, 422),
])
def test_invalid_change(client, phone, nr, body, status):
    phone.ask()
    assert client.post(f"/geraete/{nr}", json=body).status_code == status


def test_key_is_not_stored(client, phone, tmp_path):
    phone.ask()
    db = sqlite3.connect(tmp_path / "data" / "augur.db")
    row = db.execute("SELECT * FROM geraete").fetchone()
    db.close()
    assert phone.key not in map(str, row)
    assert "schluessel" not in listed(client)[0]


# --- Sicherung


def test_export_contains_every_event_in_order(client):
    events = [make_event(inhalt={"text": 'Umlaute äöü, "Anführung", \n Zeile', "n": 1.5}), make_event(partie=str(uuid.uuid4())), make_event()]
    post(client, *events)
    r = client.get("/export")
    assert r.status_code == 200
    assert r.headers["cache-control"] == "no-store"
    assert r.headers["content-type"].startswith("application/json")
    data = json.loads(r.content.decode("utf-8"))
    assert (data["format"], data["version"]) == ("augur-sicherung", 1)
    assert data["ereignisse"] == events


def test_export_of_empty_server(client):
    assert client.get("/export").json()["ereignisse"] == []


def test_export_can_be_posted_to_an_empty_server(client, make_app, tmp_path):
    post(client, *[make_event() for _ in range(5)])
    data = client.get("/export").json()
    empty = via_home_assistant(make_app(data_dir=tmp_path / "neu"))
    assert post(empty, *data["ereignisse"]).json()["neu"] == 5
    assert empty.get("/export").json()["ereignisse"] == data["ereignisse"]
