r"""Tests schreiben nie nach /data (Add-on) bzw. C:\data (Windows): Jede App bekommt ihren eigenen temporären Ordner."""
from __future__ import annotations

import uuid

import pytest
from fastapi.testclient import TestClient

from server.main import create_app, INGRESS_IP


def make_event(**changes) -> dict:
    """Gültiges Test-Ereignis mit frischer Kennung. Schlüsselwörter überschreiben einzelne Felder."""
    event = {
        "id": str(uuid.uuid4()),
        "partie": None,
        "geraet": "5d2a8f90-1c4b-4f7e-8a36-9e0b1c2d3f44",
        "zeit": "2026-12-25T19:30:00.000Z",
        "art": "test.ping",
        "inhalt": {"text": "Hallo vom Handy"},
    }
    event.update(changes)
    return event


def via_home_assistant(app, groups: str | None = "system-admin") -> TestClient:
    """Anfragen, wie sie über Ingress ankommen. Dort ist der Nutzer schon angemeldet, seine Gruppen nennt der Supervisor."""
    headers = {"X-Ingress-Path": "/api/hassio_ingress/abc"}
    if groups is not None:
        headers["X-Remote-User-Groups"] = groups
    return TestClient(app, client=(INGRESS_IP, 50000), headers=headers)


def post(client: TestClient, *events: dict):
    return client.post("/events", json={"ereignisse": list(events)})


@pytest.fixture(autouse=True)
def _data_in_tmp(tmp_path, monkeypatch):
    """Falls doch einmal eine App ohne data_dir entsteht, landet sie im temporären Ordner und nie in /data."""
    monkeypatch.setenv("AUGUR_DATA", str(tmp_path / "env-data"))
    monkeypatch.delenv("AUGUR_WWW", raising=False)
    monkeypatch.delenv("AUGUR_VERSION", raising=False)


@pytest.fixture
def www(tmp_path):
    """Kleine gebaute PWA: Seite, Service Worker, Manifest, Icon und eine Datei mit Hash unter assets/."""
    root = tmp_path / "www"
    (root / "assets").mkdir(parents=True)
    (root / "index.html").write_text("<!doctype html><title>Augur</title>", encoding="utf-8")
    (root / "sw.js").write_text("// sw", encoding="utf-8")
    (root / "manifest.webmanifest").write_text('{"name": "Augur"}', encoding="utf-8")
    (root / "icon-192.png").write_bytes(b"\x89PNG\r\n\x1a\n")
    (root / "assets" / "index-abc123.js").write_text("console.log(1)", encoding="utf-8")
    (root / "assets" / "index-abc123.css").write_text("body{}", encoding="utf-8")
    (root / "assets" / "manrope-abc123.woff2").write_bytes(b"wOF2")
    return root


@pytest.fixture
def make_app(tmp_path, www):
    """Erzeugt Apps auf demselben Datenordner (für den Neustart-Test) und schließt am Ende ihre Datenbanken."""
    apps = []

    def factory(data_dir=None, www_dir=None):
        app = create_app(data_dir=data_dir or tmp_path / "data", www_dir=www_dir or www)
        apps.append(app)
        return app

    yield factory
    for app in apps:
        app.state.store.close()


@pytest.fixture
def app(make_app):
    return make_app()


@pytest.fixture
def client(app):
    """Client mit Zugang. Die Freigabe einzelner Geräte prüft test_devices.py."""
    return via_home_assistant(app)
