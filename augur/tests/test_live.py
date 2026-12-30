"""Live-Tisch und Karten für Mitspieler nach docs/sync-api.md (Repo Cyborg11/Augur)."""
from __future__ import annotations

import secrets
import sqlite3
import uuid

import pytest
from fastapi.testclient import TestClient
from starlette.websockets import WebSocketDisconnect

from server import live as live_module
from server.__main__ import Weiche

from .conftest import make_event, post, via_home_assistant
from .test_devices import Phone, listed, set_status

PARTIE = "9a8b7c6d-5e4f-4a3b-8c2d-1e0f9a8b7c6d"
ANDERE = "11111111-5e4f-4a3b-8c2d-1e0f9a8b7c6d"
SPIELER = [{"spieler": "s1", "name": "Änne", "farbe": 1}]


def bid(**changes) -> dict:
    return make_event(**{"partie": PARTIE, "art": "runde.eigene_ansage", "inhalt": {"runde": 1, "spieler": "s1", "ansage": 0}, **changes})


OPEN = []                                             # Verbindungen eines Tests, sie enden mit ihm


@pytest.fixture
def client(app):
    with via_home_assistant(app) as c:
        yield c
        while OPEN:
            try:
                OPEN.pop().__exit__(None, None, None)
            except WebSocketDisconnect:
                pass


def connect(http, partie=PARTIE):
    ws = http.websocket_connect(f"/live/{partie}")
    ws.__enter__()
    OPEN.append(ws)
    return ws


@pytest.fixture
def guest(app, client):
    """Teilt sich die Ereignisschleife mit ``client``, wie im echten Betrieb: ein Prozess, zwei Ports."""
    c = TestClient(app.state.tisch, client=("192.168.1.50", 40000))
    c.portal = client.portal
    return c


@pytest.fixture
def cards(client):
    r = client.post(f"/tisch/{PARTIE}", json={"spieler": SPIELER})
    assert r.status_code == 200 and r.headers["cache-control"] == "no-store", r.text
    return r.json()


def join(http, card, partie=PARTIE, **more):
    ws = connect(http, partie)
    ws.send_json({"karte": card, **more})
    return ws


def closed_with(ws) -> int:
    with pytest.raises(WebSocketDisconnect) as e:
        while True:
            ws.receive_json()
    return e.value.code


def until(ws, field):
    while field not in (m := ws.receive_json()):
        pass
    return m


# --- Mitspieler


def test_guest_sees_game_and_live_events(client, guest, cards):
    post(client, make_event(partie=PARTIE), make_event(partie=ANDERE), make_event())
    ws = join(guest, cards["mitspielen"], since=0)
    first = ws.receive_json()
    assert (first["art"], first["spieler"], first["da"]) == ("mitspielen", SPIELER, [])
    assert [e["partie"] for e in first["ereignisse"]] == [PARTIE] and first["marke"] == 1

    post(client, make_event(partie=ANDERE))
    e = make_event(partie=PARTIE)
    post(client, e)
    assert [x["id"] for x in ws.receive_json()["ereignisse"]] == [e["id"]]
    ws.close()


def test_guest_bid_is_stored_and_reaches_everyone(client, guest, cards):
    a, b = join(guest, cards["mitspielen"]), join(guest, cards["zuschauen"])
    a.receive_json(), b.receive_json()
    e = bid()
    a.send_json({"ereignis": e})
    assert until(a, "angenommen")["angenommen"] == e["id"]
    assert until(b, "ereignisse")["ereignisse"][0]["id"] == e["id"]
    a.send_json({"ereignis": e})                      # Wiederholung nach verlorener Antwort
    assert until(a, "angenommen")["angenommen"] == e["id"]
    assert len(client.get("/events").json()["ereignisse"]) == 1


@pytest.mark.parametrize("changes", [{"art": "runde.stich"}, {"art": "schritt.zurueckgenommen"}, {"partie": ANDERE}, {"partie": None}, {"id": "x"}, {"inhalt": 3}, {"extra": 1}])
def test_guest_can_only_bid_in_this_game(client, guest, cards, changes):
    ws = join(guest, cards["mitspielen"])
    ws.receive_json()
    ws.send_json({"ereignis": bid(**changes)})
    assert "abgelehnt" in until(ws, "abgelehnt")
    assert client.get("/events").json()["ereignisse"] == []


def test_spectator_cannot_write(client, guest, cards):
    ws = join(guest, cards["zuschauen"])
    assert ws.receive_json()["art"] == "zuschauen"
    ws.send_json({"ereignis": bid(), "ich": "s1"})
    e = make_event(partie=PARTIE)
    post(client, e)
    m = ws.receive_json()
    assert [x["id"] for x in m["ereignisse"]] == [e["id"]] and "da" not in m


def test_presence(guest, cards):
    a, b = join(guest, cards["mitspielen"]), join(guest, cards["zuschauen"])
    a.receive_json(), b.receive_json()
    a.send_json({"ich": "s1"})
    assert until(b, "da")["da"] == ["s1"]
    a.close()
    assert until(b, "da")["da"] == []


# --- Karten


def test_card_is_bound_to_one_game_and_only_its_hash_is_stored(app, guest, cards):
    assert closed_with(join(guest, cards["mitspielen"], ANDERE)) == 4401
    assert closed_with(join(guest, "falsch")) == 4401
    assert closed_with(join(guest, None)) == 4401
    raw = sqlite3.connect(app.state.store.path).execute("SELECT * FROM karten").fetchall()
    assert len(raw) == 2 and cards["mitspielen"] not in str(raw)


def test_card_expires(app, guest, cards):
    ws = join(guest, cards["mitspielen"])
    ws.receive_json()
    with app.state.store.lock:
        app.state.store.conn().execute("UPDATE karten SET bis = '2020-01-01T00:00:00.000Z'")
    ws.send_json({"ereignis": bid()})
    assert closed_with(ws) == 4401
    assert closed_with(join(guest, cards["mitspielen"])) == 4401


def test_closing_the_table_disconnects_guests(client, guest, cards):
    ws = join(guest, cards["mitspielen"])
    ws.receive_json()
    assert client.delete(f"/tisch/{PARTIE}").status_code == 204
    assert closed_with(ws) == 4401


def test_cards_need_write_access(app, monkeypatch):
    for http in (TestClient(app), via_home_assistant(app, "system-users")):
        assert http.post(f"/tisch/{PARTIE}", json={"spieler": []}).status_code == 401
        assert http.delete(f"/tisch/{PARTIE}").status_code == 401


def test_card_limit_and_bad_input(app, client, monkeypatch):
    monkeypatch.setattr(live_module, "MAX_KARTEN", 4)
    for _ in range(4):
        client.post(f"/tisch/{PARTIE}", json={"spieler": []})
    assert app.state.store.conn().execute("SELECT COUNT(*) FROM karten").fetchone()[0] == 4
    assert client.post("/tisch/x", json={"spieler": []}).status_code == 422
    assert client.post(f"/tisch/{PARTIE}", json={"spieler": [1]}).status_code == 422
    assert client.post(f"/tisch/{PARTIE}", content=b" " * 200_000).status_code == 413


def test_address_comes_from_the_environment(make_app, monkeypatch):
    assert via_home_assistant(make_app()).post(f"/tisch/{PARTIE}", json={"spieler": []}).json()["adresse"] is None
    monkeypatch.setenv("AUGUR_TISCH_ADRESSE", "http://192.168.1.20:8101/")
    assert via_home_assistant(make_app()).post(f"/tisch/{PARTIE}", json={"spieler": []}).json()["adresse"] == "http://192.168.1.20:8101"


# --- Grenzen


def test_unreadable_messages_close_the_connection(guest, cards, monkeypatch):
    for text in ("kein json", "[]", '"' + "x" * 5000 + '"', '{"karte":"x","since":-1}'):
        with guest.websocket_connect(f"/live/{PARTIE}") as ws:
            ws.send_text(text)
            assert closed_with(ws) == 4400
    monkeypatch.setattr(live_module, "MAX_JE_MINUTE", 3)
    ws = join(guest, cards["mitspielen"])
    for _ in range(5):
        ws.send_json({"ich": "s1"})
    assert closed_with(ws) == 4400


def test_silent_connection_is_closed(guest, monkeypatch):
    monkeypatch.setattr(live_module, "BEGRUESSUNG_S", 0.05)
    with guest.websocket_connect(f"/live/{PARTIE}") as ws:
        assert closed_with(ws) == 4400


def test_too_many_connections(guest, cards, monkeypatch):
    monkeypatch.setattr(live_module, "MAX_VERBINDUNGEN", 1)
    ws = join(guest, cards["zuschauen"])
    ws.receive_json()
    assert closed_with(join(guest, cards["zuschauen"])) == 1013


# --- Freigegebene Geräte und Home Assistant


def test_approved_device_listens_with_its_key(app, client):
    phone = Phone(app)
    phone.http.portal = client.portal
    phone.ask()

    def hello(key):
        ws = connect(phone.http)
        ws.send_json({"schluessel": key})
        return ws

    assert closed_with(hello(phone.key)) == 4401      # wartet noch
    set_status(client, listed(client)[0]["nr"], "freigegeben")
    assert closed_with(hello(secrets.token_urlsafe(32))) == 4401
    ws = hello(phone.key)
    assert ws.receive_json() == {"ereignisse": [], "marke": 0, "da": []}
    post(client, make_event(partie=PARTIE))
    assert len(ws.receive_json()["ereignisse"]) == 1

    set_status(client, listed(client)[0]["nr"], "gesperrt")
    post(client, make_event(partie=PARTIE))
    assert closed_with(ws) == 4401


def test_home_assistant_users_listen_without_key(client):
    with client.websocket_connect(f"/live/{PARTIE}") as ws:
        ws.send_json({})
        assert ws.receive_json()["ereignisse"] == []


# --- Der Port für Mitspieler


def test_guest_port_offers_nothing_else(www, make_app):
    (www / "mitspieler.html").write_text("<!doctype html><title>Tisch</title>", encoding="utf-8")
    app = make_app()
    http = TestClient(app.state.tisch, client=("172.30.32.2", 1), headers={"X-Ingress-Path": "/x", "X-Remote-User-Groups": "system-admin"})
    assert "Tisch" in http.get("/").text and "default-src 'self'" in http.get("/").headers["content-security-policy"]
    assert http.get("/assets/index-abc123.js").status_code == 200
    assert http.get("/icon-192.png").status_code == 200
    assert http.get("/health").json()["tisch"] is True
    for path in ("/events", "/geraete", "/export", "/index.html", "/sw.js", "/manifest.webmanifest", "/assets/../index.html"):
        assert http.get(path).status_code == 404, path
    assert http.post("/events", json={"ereignisse": [make_event()]}).status_code in (404, 405)
    assert http.post(f"/tisch/{PARTIE}", json={"spieler": []}).status_code in (404, 405)


@pytest.mark.parametrize("server, expected", [(("0.0.0.0", 8100), "app"), (("0.0.0.0", 8101), "tisch"), (None, "tisch")])
def test_port_decides_which_app_answers(server, expected):
    import asyncio

    called = []

    def fake(name):
        async def app(scope, receive, send):
            called.append(name)
        return app

    asyncio.run(Weiche(fake("app"), fake("tisch"), 8100)({"type": "http", "server": server}, None, None))
    assert called == [expected]
