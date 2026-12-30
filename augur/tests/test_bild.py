"""Bilderkennung: GET und POST /bild. Kein Test spricht mit einem echten Modell, beide Dienste sind hier nachgestellt."""
from __future__ import annotations

import base64
import json
import logging

import httpx2
import pytest
from fastapi.testclient import TestClient

from server.bild import CLAUDE_MODELL, Gelesen, Modelle

from .conftest import via_home_assistant

JPEG = b"\xff\xd8\xff\xe0 Bild"
SCHLUESSEL = "sk-test-geheim"
TABELLE = {"namen": ["Anna", "Ben", "Cem"], "runden": [[{"ansage": 1, "stiche": None, "stand": 30}, {"ansage": 0, "stiche": None, "stand": 20},
           {"ansage": 0, "stiche": None, "stand": None}]], "endstand": None, "datum": "2019-05"}


@pytest.fixture
def netz(monkeypatch):
    """Fängt jede Anfrage ab, die der Server an ein Modell schickt, und beantwortet sie."""
    class Netz:
        anfragen: list[httpx2.Request] = []
        antwort = staticmethod(lambda request: httpx2.Response(500))

    netz = Netz()
    netz.anfragen = []

    async def handle(self, request):
        await request.aread()
        netz.anfragen.append(request)
        antwort = netz.antwort(request)
        if isinstance(antwort, Exception):
            raise antwort
        antwort.request = request
        return antwort

    monkeypatch.setattr(httpx2.AsyncHTTPTransport, "handle_async_request", handle)
    return netz


@pytest.fixture
def beide(monkeypatch, make_app):
    monkeypatch.setenv("AUGUR_OLLAMA_ADRESSE", "192.168.1.30:11434/")
    monkeypatch.setenv("AUGUR_OLLAMA_MODELL", "seher")
    monkeypatch.setenv("AUGUR_CLAUDE_SCHLUESSEL", SCHLUESSEL)
    return make_app()


def lies(client: TestClient, modell: str, bild: bytes = JPEG, art: str = "block"):
    return client.post("/bild", params={"art": art, "modell": modell}, content=bild, headers={"Content-Type": "image/jpeg"})


def ollama(text: str) -> httpx2.Response:
    return httpx2.Response(200, json={"message": {"role": "assistant", "content": text}})


def claude(text: str, stop: str = "end_turn") -> httpx2.Response:
    return httpx2.Response(200, json={"id": "msg_1", "type": "message", "role": "assistant", "model": CLAUDE_MODELL, "stop_reason": stop, "stop_sequence": None,
                                      "content": [{"type": "text", "text": text}] if text else [], "usage": {"input_tokens": 1, "output_tokens": 1}})


def test_ohne_einrichtung_gibt_es_kein_modell(client, netz):
    r = client.get("/bild")
    assert r.json() == {"modelle": []}
    assert r.headers["cache-control"] == "no-store"
    assert lies(client, "ollama").status_code == lies(client, "cloud").status_code == 501
    assert netz.anfragen == []


def test_nennt_die_eingerichteten_modelle_ohne_schluessel(beide):
    r = via_home_assistant(beide).get("/bild")
    assert r.json() == {"modelle": [{"id": "ollama", "name": "seher"}, {"id": "cloud", "name": CLAUDE_MODELL}]}
    assert SCHLUESSEL not in repr(Modelle.aus_umgebung())


def test_ollama_braucht_adresse_und_modell():
    assert Modelle(ollama_adresse="http://pc:11434").liste() == []


def test_ollama_liest_ein_bild(beide, netz):
    netz.antwort = lambda request: ollama(json.dumps(TABELLE))
    r = lies(via_home_assistant(beide), "ollama")
    assert (r.status_code, r.json()) == (200, TABELLE)
    anfrage = netz.anfragen[0]
    assert str(anfrage.url) == "http://192.168.1.30:11434/api/chat"
    body = json.loads(anfrage.content)
    assert body["model"] == "seher" and body["stream"] is False
    assert body["format"] == Gelesen.model_json_schema()
    assert base64.b64decode(body["messages"][1]["images"][0]) == JPEG


def test_claude_liest_ein_bild(beide, netz):
    netz.antwort = lambda request: claude(json.dumps(TABELLE))
    r = lies(via_home_assistant(beide), "cloud", art="screenshot")
    assert (r.status_code, r.json()) == (200, TABELLE)
    anfrage = netz.anfragen[0]
    assert anfrage.url.host == "api.anthropic.com"
    assert anfrage.headers["authorization"] == f"Bearer {SCHLUESSEL}"
    assert "server-side-fallback-2026-07-01" in anfrage.headers["anthropic-beta"]
    body = json.loads(anfrage.content)
    assert body["model"] == CLAUDE_MODELL and body["fallbacks"] == "default"
    assert body["output_config"]["format"]["type"] == "json_schema" and body["output_config"]["effort"] == "medium"
    bild, text = body["messages"][0]["content"]
    assert base64.b64decode(bild["source"]["data"]) == JPEG
    assert "Bildschirmfoto" in text["text"]


@pytest.mark.parametrize("modell,antwort,teil", [
    ("ollama", httpx2.ConnectError("zu"), "Läuft der PC"),
    ("ollama", httpx2.ReadTimeout("langsam"), "nicht rechtzeitig"),
    ("ollama", httpx2.Response(404, json={"error": "model not found"}), "kennt das Modell seher nicht"),
    ("ollama", httpx2.Response(500), "Status 500"),
    ("ollama", httpx2.Response(200, text="kein JSON"), "keine lesbare Tabelle"),
    ("ollama", ollama('{"namen": ["Anna"]}'), "keine lesbare Tabelle"),
    ("ollama", ollama(json.dumps({**TABELLE, "namen": [], "runden": []})), "kein Punktestand"),
    ("cloud", httpx2.Response(401, json={"type": "error", "error": {"type": "authentication_error", "message": "x"}}), "Schlüssel"),
    ("cloud", httpx2.Response(404, json={"type": "error", "error": {"type": "not_found_error", "message": "x"}}), "kennt das Modell"),
    ("cloud", httpx2.Response(400, json={"type": "error", "error": {"type": "invalid_request_error", "message": "credit"}}), "Guthaben"),
    ("cloud", claude("", "refusal"), "keine lesbare Tabelle"),
    ("cloud", claude("", "schema_enforcement_failed"), "keine lesbare Tabelle"),
    ("cloud", claude('{"namen": ["An', "max_tokens"), "keine lesbare Tabelle"),
])
def test_fehler_des_modells_sind_502_und_verraten_nichts(beide, netz, caplog, modell, antwort, teil):
    netz.antwort = lambda request: antwort
    with caplog.at_level(logging.INFO):
        r = lies(via_home_assistant(beide), modell)
    assert r.status_code == 502
    assert teil in r.json()["detail"]
    assert SCHLUESSEL not in caplog.text + r.text


@pytest.mark.parametrize("bild,status", [(b"\x89PNG\r\n", 415), (b"", 415), (JPEG + b"0" * (4 * 1024 * 1024), 413)])
def test_nimmt_nur_jpeg_in_grenzen(beide, netz, bild, status):
    assert lies(via_home_assistant(beide), "cloud", bild).status_code == status
    assert netz.anfragen == []


def test_unbekannte_art_oder_modell(beide):
    client = via_home_assistant(beide)
    assert lies(client, "gpt").status_code == lies(client, "cloud", art="katze").status_code == 422


def test_nur_wer_eintragen_darf_schickt_bilder(beide, netz):
    assert lies(TestClient(beide), "cloud").status_code == 401
    gast = via_home_assistant(beide, groups="system-users")
    assert gast.get("/bild").status_code == 200
    assert lies(gast, "cloud").status_code == 401
    assert TestClient(beide.state.tisch).get("/bild").status_code == 404
    assert netz.anfragen == []
