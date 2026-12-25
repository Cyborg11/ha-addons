"""POST /events und GET /events nach docs/sync-api.md (Repo Cyborg11/Augur)."""
from __future__ import annotations

import json
import re
import threading
import uuid

import pytest
from fastapi.testclient import TestClient

from server import main
from server.store import Store

from .conftest import make_event, post, via_home_assistant

ZEIT = r"\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z"


def stored(client: TestClient, **params) -> dict:
    r = client.get("/events", params=params)
    assert r.status_code == 200, r.text
    return r.json()


# --- Annahme


def test_new_event_is_stored_and_returned(client):
    event = make_event()
    r = post(client, event)
    assert r.status_code == 200
    assert r.json() == {"neu": 1, "bekannt": 0, "marke": 1}

    data = stored(client)
    assert data["marke"] == 1 and data["weitere"] is False
    (got,) = data["ereignisse"]
    assert got["seq"] == 1
    assert re.fullmatch(ZEIT, got["empfangen"])
    assert {k: got[k] for k in event} == event
    assert set(got) == set(event) | {"seq", "empfangen"}


def test_known_event_is_skipped(client):
    event = make_event()
    assert post(client, event).json() == {"neu": 1, "bekannt": 0, "marke": 1}
    assert post(client, event).json() == {"neu": 0, "bekannt": 1, "marke": 1}
    assert post(client, event).json() == {"neu": 0, "bekannt": 1, "marke": 1}
    assert len(stored(client)["ereignisse"]) == 1


def test_mixed_batch_counts_new_and_known(client):
    a, b, c = make_event(), make_event(), make_event()
    post(client, a, b)
    assert post(client, a, c, b).json() == {"neu": 1, "bekannt": 2, "marke": 3}
    assert [e["id"] for e in stored(client)["ereignisse"]] == [a["id"], b["id"], c["id"]]


def test_known_id_with_other_content_keeps_first(client):
    first = make_event(inhalt={"text": "erster Stand"})
    changed = dict(first, art="test.anders", inhalt={"text": "zweiter Stand"}, zeit="2027-01-01T00:00:00Z")
    post(client, first)
    assert post(client, changed).json() == {"neu": 0, "bekannt": 1, "marke": 1}
    (got,) = stored(client)["ereignisse"]
    assert got["inhalt"] == {"text": "erster Stand"} and got["art"] == "test.ping" and got["zeit"] == first["zeit"]


def test_same_id_twice_in_one_batch_keeps_first(client):
    first = make_event(inhalt={"n": 1})
    second = dict(first, inhalt={"n": 2})
    assert post(client, first, second).json() == {"neu": 1, "bekannt": 1, "marke": 1}
    assert stored(client)["ereignisse"][0]["inhalt"] == {"n": 1}


def test_batch_order_is_kept(client):
    events = [make_event(inhalt={"n": n}) for n in range(50)]
    assert post(client, *events).json() == {"neu": 50, "bekannt": 0, "marke": 50}
    got = stored(client)["ereignisse"]
    assert [e["id"] for e in got] == [e["id"] for e in events]
    assert [e["seq"] for e in got] == list(range(1, 51))


def test_known_ids_leave_no_gaps_in_seq(client):
    a = make_event()
    post(client, a)
    for _ in range(5):
        post(client, a)
    b = make_event()
    assert post(client, a, b).json() == {"neu": 1, "bekannt": 1, "marke": 2}
    assert [e["seq"] for e in stored(client)["ereignisse"]] == [1, 2]


def test_partie_is_stored(client):
    partie = str(uuid.uuid4())
    post(client, make_event(partie=partie), make_event(partie=None))
    got = stored(client)["ereignisse"]
    assert [e["partie"] for e in got] == [partie, None]


def test_inhalt_comes_back_unchanged(client):
    inhalt = {
        "text": "Äpfel & Birnen 🂡 \" \\ \n",
        "zahl": 3,
        "komma": 0.1,
        "gross": 12345678901234567890,
        "wahr": True,
        "nichts": None,
        "liste": [1, [2, {"tief": []}]],
        "leer": {},
        "z": 1,
        "a": 2,
    }
    post(client, make_event(inhalt=inhalt))
    got = stored(client)["ereignisse"][0]["inhalt"]
    assert got == inhalt
    assert list(got) == list(inhalt)          # auch die Reihenfolge der Schlüssel bleibt


def test_server_does_not_interpret_art_or_inhalt(client):
    """Eine unbekannte Art mit beliebigem Inhalt ist für den Server ein Ereignis wie jedes andere."""
    r = post(client, make_event(art="runde.stich_vergeben", inhalt={"stiche": -7, "ansage": "viel"}))
    assert r.json()["neu"] == 1


def test_empty_inhalt_is_allowed(client):
    assert post(client, make_event(inhalt={})).status_code == 200


# --- Abweisung: ganz oder gar nicht


def assert_rejected(client, *events, status=422):
    r = post(client, *events)
    assert r.status_code == status, r.text
    assert "detail" in r.json()
    assert stored(client) == {"ereignisse": [], "marke": 0, "weitere": False}
    return r


def test_invalid_batch_stores_nothing(client):
    good1, good2 = make_event(), make_event()
    assert_rejected(client, good1, make_event(id="kaputt"), good2)
    # Derselbe Stapel ohne den Fehler geht danach vollständig durch.
    assert post(client, good1, good2).json() == {"neu": 2, "bekannt": 0, "marke": 2}


def test_unknown_field_is_rejected(client):
    assert_rejected(client, dict(make_event(), lfd=1))


def test_unknown_field_next_to_ereignisse_is_rejected(client):
    r = client.post("/events", json={"ereignisse": [make_event()], "extra": 1})
    assert r.status_code == 422
    assert stored(client)["ereignisse"] == []


@pytest.mark.parametrize("field", ["id", "partie", "geraet", "zeit", "art", "inhalt"])
def test_every_field_is_required(client, field):
    event = make_event()
    del event[field]
    assert_rejected(client, event)


UUID_BAD = [
    "",
    "0B9F5C1E-7A3D-4E2B-9C51-2F6D8A4B7E10",          # groß geschrieben
    "0b9f5c1e7a3d4e2b9c512f6d8a4b7e10",              # ohne Striche
    "0b9f5c1e-7a3d-4e2b-9c51-2f6d8a4b7e1",           # zu kurz
    "0b9f5c1e-7a3d-4e2b-9c51-2f6d8a4b7e100",         # zu lang
    "0b9f5c1e-7a3d-4e2b-9c51-2f6d8a4b7e1g",          # kein Hex
    "0b9f5c1e-7a3d-4e2b-9c51-2f6d8a4b7e10\n",        # Zeilenumbruch am Ende
    " 0b9f5c1e-7a3d-4e2b-9c51-2f6d8a4b7e10",
    "{0b9f5c1e-7a3d-4e2b-9c51-2f6d8a4b7e10}",
    42,
    None,
    ["0b9f5c1e-7a3d-4e2b-9c51-2f6d8a4b7e10"],
]


@pytest.mark.parametrize("value", UUID_BAD)
def test_id_must_be_lowercase_uuid(client, value):
    assert_rejected(client, make_event(id=value))


@pytest.mark.parametrize("value", UUID_BAD)
def test_geraet_must_be_lowercase_uuid(client, value):
    assert_rejected(client, make_event(geraet=value))


@pytest.mark.parametrize("value", [v for v in UUID_BAD if v is not None])
def test_partie_must_be_lowercase_uuid_or_null(client, value):
    assert_rejected(client, make_event(partie=value))


@pytest.mark.parametrize("value", [
    "2026-12-25T19:30:00Z",
    "2026-12-25T19:30:00.1Z",
    "2026-12-25T19:30:00.12Z",
    "2026-12-25T19:30:00.123Z",
])
def test_zeit_accepts_utc_with_up_to_three_decimals(client, value):
    assert post(client, make_event(zeit=value)).status_code == 200
    assert stored(client)["ereignisse"][0]["zeit"] == value


@pytest.mark.parametrize("value", [
    "",
    "2026-12-25T19:30:00",                  # ohne Z
    "2026-12-25T19:30:00+01:00",            # nicht UTC
    "2026-12-25T19:30:00.1234Z",            # vier Nachkommastellen
    "2026-12-25T19:30:00.Z",
    "2026-12-25 19:30:00Z",
    "2026-12-25T19:30Z",
    "2026-12-25T19:30:00z",
    "2026-12-25T19:30:00.000Z\n",
    "٢٠٢٦-12-25T19:30:00.000Z",            # Ziffern außerhalb von ASCII
    "25.12.2026 19:30",
    1766691000,
    None,
])
def test_zeit_must_match_pattern(client, value):
    assert_rejected(client, make_event(zeit=value))


@pytest.mark.parametrize("value", ["test.ping", "a", "a1", "runde.stich_vergeben", "a.b.c", "a_b.c_d9", "a" * 64])
def test_art_accepts_pattern(client, value):
    assert post(client, make_event(art=value)).status_code == 200


@pytest.mark.parametrize("value", [
    "",
    "a" * 65,                # zu lang
    "Test.ping",             # Großbuchstabe
    "1test",                 # beginnt mit Ziffer
    "_test",
    "test.",                 # endet mit Punkt
    ".test",
    "test..ping",
    "test.1ping",            # Teil beginnt mit Ziffer
    "test-ping",
    "test ping",
    "tést.ping",
    "test.ping\n",
    7,
    None,
])
def test_art_must_match_pattern(client, value):
    assert_rejected(client, make_event(art=value))


@pytest.mark.parametrize("value", ["text", 1, 1.5, True, None, [], [{"a": 1}]])
def test_inhalt_must_be_object(client, value):
    assert_rejected(client, make_event(inhalt=value))


def inhalt_of_size(size: int) -> dict:
    """Objekt, dessen kompakter JSON-Text genau ``size`` Bytes lang ist."""
    frame = len(json.dumps({"t": ""}, separators=(",", ":")))
    return {"t": "x" * (size - frame)}


def test_inhalt_limit_is_16_kib(client):
    assert post(client, make_event(inhalt=inhalt_of_size(main.MAX_INHALT))).status_code == 200
    r = post(client, make_event(inhalt=inhalt_of_size(main.MAX_INHALT + 1)))
    assert r.status_code == 422
    assert len(stored(client)["ereignisse"]) == 1


def test_inhalt_limit_counts_bytes_not_characters(client):
    """Umlaute zählen in UTF-8 zwei Bytes: 8192 mal ä plus Rahmen liegt über 16 KiB."""
    assert_rejected(client, make_event(inhalt={"t": "ä" * (main.MAX_INHALT // 2)}))


def test_number_outside_json_is_rejected(client):
    """1e999 wird in Python zu unendlich und ließe sich nicht als JSON zurückgeben."""
    event = json.dumps(make_event()).replace('{"text": "Hallo vom Handy"}', '{"n": 1e999}')
    r = client.post("/events", content='{"ereignisse": [' + event + "]}", headers={"content-type": "application/json"})
    assert r.status_code == 422
    assert stored(client)["ereignisse"] == []


@pytest.mark.parametrize("constant", ["NaN", "Infinity", "-Infinity"])
def test_nan_and_infinity_are_rejected(client, constant):
    event = json.dumps(make_event()).replace('{"text": "Hallo vom Handy"}', '{"n": ' + constant + "}")
    r = client.post("/events", content='{"ereignisse": [' + event + "]}", headers={"content-type": "application/json"})
    assert r.status_code == 422
    assert stored(client)["ereignisse"] == []


def test_empty_batch_is_rejected(client):
    r = client.post("/events", json={"ereignisse": []})
    assert r.status_code == 422


def test_500_events_are_accepted_and_501_rejected(client):
    assert post(client, *[make_event() for _ in range(500)]).json() == {"neu": 500, "bekannt": 0, "marke": 500}
    r = post(client, *[make_event() for _ in range(501)])
    assert r.status_code == 422
    assert stored(client, since=500)["ereignisse"] == []


@pytest.mark.parametrize("body", [
    b"",
    b"kein json",
    b"[]",
    b"null",
    b'"text"',
    b"{}",
    b'{"ereignisse": null}',
    b'{"ereignisse": {}}',
    b'{"ereignisse": [null]}',
    b'{"ereignisse": ["text"]}',
    b'{"events": []}',
    b"\xff\xfe\x00",                                 # kein UTF-8
    b"[" * 200_000,                                  # sehr tief verschachtelt
    b'{"ereignisse": ' + b"[" * 200_000 + b"}",
])
def test_broken_body_is_rejected_with_422(client, body):
    r = client.post("/events", content=body, headers={"content-type": "application/json"})
    assert r.status_code == 422, r.text[:200]
    assert "detail" in r.json()
    assert stored(client)["ereignisse"] == []


def test_deeply_nested_inhalt_is_rejected_or_kept_intact(client):
    """Tiefe Verschachtelung darf den Server nie zum Absturz bringen: entweder 422 oder unverändert gespeichert."""
    nested: dict = {}
    for _ in range(400):
        nested = {"a": nested}
    r = post(client, make_event(inhalt=nested))
    assert r.status_code in (200, 422)
    if r.status_code == 200:
        assert stored(client)["ereignisse"][0]["inhalt"] == nested


def test_error_detail_does_not_echo_content(client):
    r = post(client, make_event(id="kaputt", inhalt={"geheim": "nur-fuer-die-engine"}))
    assert r.status_code == 422
    assert "nur-fuer-die-engine" not in r.text


def test_body_over_1_mib_is_rejected_with_413(client):
    body = b'{"ereignisse": [' + b" " * main.MAX_BODY + b"]}"
    r = client.post("/events", content=body, headers={"content-type": "application/json"})
    assert r.status_code == 413
    assert "detail" in r.json()
    assert r.headers["cache-control"] == "no-store"


def test_body_over_1_mib_without_content_length_is_rejected_with_413(client):
    def chunks():
        yield b'{"ereignisse": ['
        for _ in range(17):
            yield b" " * 65536
        yield b"]}"

    r = client.post("/events", content=chunks(), headers={"content-type": "application/json"})
    assert r.status_code == 413
    assert stored(client)["ereignisse"] == []


def test_body_just_under_1_mib_is_accepted(client):
    """64 Ereignisse mit je knapp 16 KiB Inhalt: nahe an der Grenze, aber darunter."""
    events = [make_event(inhalt=inhalt_of_size(16_000)) for _ in range(64)]
    body = json.dumps({"ereignisse": events}).encode()
    assert main.MAX_BODY - 20_000 < len(body) <= main.MAX_BODY
    r = client.post("/events", content=body, headers={"content-type": "application/json"})
    assert r.status_code == 200 and r.json()["neu"] == 64


# --- Abruf


def test_empty_server_answers_with_since(client):
    assert stored(client) == {"ereignisse": [], "marke": 0, "weitere": False}
    assert stored(client, since=7) == {"ereignisse": [], "marke": 7, "weitere": False}


def test_since_returns_only_later_events(client):
    post(client, *[make_event() for _ in range(5)])
    data = stored(client, since=3)
    assert [e["seq"] for e in data["ereignisse"]] == [4, 5]
    assert data["marke"] == 5 and data["weitere"] is False
    assert stored(client, since=5) == {"ereignisse": [], "marke": 5, "weitere": False}
    assert stored(client, since=99) == {"ereignisse": [], "marke": 99, "weitere": False}


def test_limit_and_weitere(client):
    post(client, *[make_event() for _ in range(5)])
    data = stored(client, limit=2)
    assert [e["seq"] for e in data["ereignisse"]] == [1, 2]
    assert data["marke"] == 2 and data["weitere"] is True
    data = stored(client, limit=5)
    assert len(data["ereignisse"]) == 5 and data["weitere"] is False          # genau die Grenze: nichts folgt
    data = stored(client, since=3, limit=2)
    assert [e["seq"] for e in data["ereignisse"]] == [4, 5] and data["weitere"] is False


def test_paging_with_marke_returns_everything_once(client):
    events = [make_event() for _ in range(23)]
    post(client, *events)
    seen, since, rounds = [], 0, 0
    while True:
        data = stored(client, since=since, limit=5)
        seen += [e["id"] for e in data["ereignisse"]]
        since, rounds = data["marke"], rounds + 1
        if not data["weitere"]:
            break
    assert seen == [e["id"] for e in events]
    assert rounds == 5 and since == 23


def test_default_limit_is_500(client):
    for _ in range(2):
        post(client, *[make_event() for _ in range(300)])
    data = stored(client)
    assert len(data["ereignisse"]) == 500 and data["marke"] == 500 and data["weitere"] is True
    assert len(stored(client, limit=1000)["ereignisse"]) == 600


@pytest.mark.parametrize("params", [
    {"since": -1},
    {"since": "abc"},
    {"since": "1.5"},
    {"since": 2**63},
    {"limit": 0},
    {"limit": 1001},
    {"limit": -5},
    {"limit": "viele"},
])
def test_invalid_parameters_are_rejected(client, params):
    r = client.get("/events", params=params)
    assert r.status_code == 422
    assert "detail" in r.json()
    assert r.headers["cache-control"] == "no-store"


def test_largest_since_is_accepted(client):
    assert stored(client, since=2**63 - 1)["ereignisse"] == []


# --- Kopfzeilen


def test_api_answers_are_never_cached(client):
    assert post(client, make_event()).headers["cache-control"] == "no-store"
    assert client.get("/events").headers["cache-control"] == "no-store"
    assert post(client, make_event(id="kaputt")).headers["cache-control"] == "no-store"
    for r in (client.get("/events"), post(client, make_event())):
        assert r.headers["x-content-type-options"] == "nosniff"
        assert r.headers["referrer-policy"] == "no-referrer"
        assert r.headers["content-type"].startswith("application/json")


# --- Dauerhaftigkeit und Gleichzeitigkeit


def test_data_survives_restart(make_app, tmp_path):
    data_dir = tmp_path / "bleibt"
    first = make_app(data_dir=data_dir)
    a, b = make_event(), make_event()
    with via_home_assistant(first) as client:                      # with: fährt die App am Ende herunter und schließt die Datenbank
        post(client, a, b)
    assert (data_dir / "augur.db").is_file()

    second = make_app(data_dir=data_dir)
    with via_home_assistant(second) as client:
        assert [e["id"] for e in stored(client)["ereignisse"]] == [a["id"], b["id"]]
        assert post(client, a).json() == {"neu": 0, "bekannt": 1, "marke": 2}
        c = make_event()
        assert post(client, c).json() == {"neu": 1, "bekannt": 0, "marke": 3}          # die Marke zählt weiter, nicht von vorn


def test_concurrent_posts_of_same_ids_store_each_once(app):
    """Acht Geräte senden gleichzeitig denselben Stapel, jedes dreimal: Jedes Ereignis liegt danach genau einmal vor."""
    events = [make_event(inhalt={"n": n}) for n in range(40)]
    start = threading.Barrier(8)
    results, errors = [], []

    def worker():
        try:
            client = via_home_assistant(app)
            start.wait(timeout=10)
            for _ in range(3):
                r = post(client, *events)
                results.append((r.status_code, r.json()))
        except Exception as exc:                 # noqa: BLE001 - der Test soll den Fehler zeigen, nicht hängen
            errors.append(exc)

    threads = [threading.Thread(target=worker) for _ in range(8)]
    for t in threads:
        t.start()
    for t in threads:
        t.join(timeout=60)
    assert not errors
    assert len(results) == 24 and all(code == 200 for code, _ in results)
    assert sum(body["neu"] for _, body in results) == 40
    assert sum(body["bekannt"] for _, body in results) == 24 * 40 - 40
    assert all(body["neu"] in (0, 40) for _, body in results)       # ein Stapel ist nie halb neu

    got = stored(via_home_assistant(app), limit=1000)["ereignisse"]
    assert [e["id"] for e in got] == [e["id"] for e in events]
    assert [e["seq"] for e in got] == list(range(1, 41))


def test_store_concurrent_adds_from_threads(tmp_path):
    """Derselbe Fall direkt am Speicher, ohne HTTP dazwischen, mit überlappenden Stapeln."""
    store = Store(tmp_path / "s" / "augur.db")
    rows = [{"id": str(uuid.uuid4()), "partie": None, "geraet": "g", "zeit": "z", "art": "a", "inhalt": "{}"} for _ in range(200)]
    start = threading.Barrier(10)
    totals = []

    def worker(offset: int):
        start.wait(timeout=10)
        totals.append(store.add(rows[offset:offset + 110]))

    threads = [threading.Thread(target=worker, args=(10 * i,)) for i in range(10)]
    for t in threads:
        t.start()
    for t in threads:
        t.join(timeout=60)
    try:
        assert sum(neu for neu, _, _ in totals) == 200
        got, more = store.since(0, 1000)
        assert not more and len(got) == 200 and len({r["id"] for r in got}) == 200
        assert [r["seq"] for r in got] == list(range(1, 201))
        assert store.count() == 200
    finally:
        store.close()


def test_store_rolls_back_whole_batch_on_error(tmp_path):
    store = Store(tmp_path / "augur.db")
    good = {"id": "a", "partie": None, "geraet": "g", "zeit": "z", "art": "a", "inhalt": "{}"}
    broken = dict(good, id="b", geraet=None)           # NOT NULL verletzt
    try:
        with pytest.raises(Exception):
            store.add([good, broken])
        assert store.count() == 0
        assert store.add([good]) == (1, 0, 1)           # der Speicher ist danach weiter benutzbar
    finally:
        store.close()


def test_lone_surrogate_in_inhalt_is_rejected(client):
    r"""``"\ud800"`` ist gültiges JSON, aber kein gültiger Text: Er ließe sich nicht als UTF-8 speichern."""
    event = json.dumps(make_event()).replace('{"text": "Hallo vom Handy"}', r'{"text": "\ud800"}')
    r = client.post("/events", content='{"ereignisse": [' + event + "]}", headers={"content-type": "application/json"})
    assert r.status_code == 422
    assert stored(client)["ereignisse"] == []


def test_control_characters_in_inhalt_survive(client):
    inhalt = {"text": "a\u0000b\tc\u2028d"}
    assert post(client, make_event(inhalt=inhalt)).status_code == 200
    assert stored(client)["ereignisse"][0]["inhalt"] == inhalt
