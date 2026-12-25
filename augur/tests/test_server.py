"""GET /health, Version und Auslieferung der PWA."""
from __future__ import annotations

from pathlib import Path

import pytest
from fastapi.testclient import TestClient

from server import main, version

from .conftest import make_event, post, via_home_assistant

IMMUTABLE = "public, max-age=31536000, immutable"


# --- /health und Version


def test_health(client):
    r = client.get("/health")
    assert r.status_code == 200
    assert r.json() == {"status": "ok", "name": "augur", "version": version.read_version(), "api": 1, "verwaltung": True}
    assert r.headers["cache-control"] == "no-store"
    assert r.headers["x-content-type-options"] == "nosniff"


def test_health_reports_version_of_config_yaml(client):
    """Die Version stammt aus der config.yaml des Add-ons, die Home Assistant für Updates liest."""
    text = (Path(main.__file__).resolve().parent.parent / "config.yaml").read_text(encoding="utf-8")
    line = next(l for l in text.splitlines() if l.startswith("version:"))
    assert client.get("/health").json()["version"] == line.split(":", 1)[1].strip().strip('"')


def test_version_from_environment_wins(monkeypatch, make_app):
    monkeypatch.setenv("AUGUR_VERSION", "9.9.9")
    assert TestClient(make_app()).get("/health").json()["version"] == "9.9.9"


@pytest.mark.parametrize("text,expected", [
    ('name: "Augur"\nversion: "0.1.0"\nslug: augur\n', "0.1.0"),
    ("version: 1.2.3\n", "1.2.3"),
    ("version: '2.0.0-beta+1'\r\nslug: augur\r\n", "2.0.0-beta+1"),
    ("name: Augur\n", None),
    ("  version: 3.0.0\n", None),                 # eingerückt: gehört nicht zum Add-on selbst
])
def test_read_version(tmp_path, text, expected):
    path = tmp_path / "config.yaml"
    path.write_bytes(text.encode("utf-8"))
    assert version.read_version(path) == expected


def test_read_version_without_file(tmp_path):
    assert version.read_version(tmp_path / "fehlt.yaml") is None


def test_health_works_without_database_access(app, client):
    app.state.store.close()
    assert client.get("/health").status_code == 200


# --- Auslieferung der PWA


def test_index_is_served_at_root(client):
    r = client.get("/")
    assert r.status_code == 200
    assert "<title>Augur</title>" in r.text
    assert r.headers["content-type"] == "text/html; charset=utf-8"
    assert r.headers["cache-control"] == "no-cache"
    assert r.headers["x-content-type-options"] == "nosniff"
    assert r.headers["referrer-policy"] == "no-referrer"


@pytest.mark.parametrize("path,ctype", [
    ("/index.html", "text/html; charset=utf-8"),
    ("/sw.js", "text/javascript; charset=utf-8"),
    ("/manifest.webmanifest", "application/manifest+json; charset=utf-8"),
    ("/icon-192.png", "image/png"),
])
def test_files_outside_assets_are_revalidated(client, path, ctype):
    r = client.get(path)
    assert r.status_code == 200
    assert r.headers["cache-control"] == "no-cache"
    assert r.headers["content-type"] == ctype


@pytest.mark.parametrize("path,ctype", [
    ("/assets/index-abc123.js", "text/javascript; charset=utf-8"),
    ("/assets/index-abc123.css", "text/css; charset=utf-8"),
    ("/assets/manrope-abc123.woff2", "font/woff2"),
])
def test_assets_are_immutable(client, path, ctype):
    r = client.get(path)
    assert r.status_code == 200
    assert r.headers["cache-control"] == IMMUTABLE
    assert r.headers["content-type"] == ctype
    assert r.headers["x-content-type-options"] == "nosniff"


def test_unchanged_file_answers_304(client):
    first = client.get("/sw.js")
    r = client.get("/sw.js", headers={"if-none-match": first.headers["etag"]})
    assert r.status_code == 304
    assert r.headers["cache-control"] == "no-cache"


def test_missing_file_is_404_and_not_immutable(client):
    for path in ("/gibt-es-nicht.js", "/assets/gibt-es-nicht.js"):
        r = client.get(path)
        assert r.status_code == 404
        assert "immutable" not in r.headers.get("cache-control", "")


@pytest.mark.parametrize("path", ["/../config.yaml", "/assets/../../config.yaml", "/%2e%2e/config.yaml", "/..%5cconfig.yaml"])
def test_no_file_outside_www_is_served(client, tmp_path, path):
    (tmp_path / "config.yaml").write_text("version: geheim", encoding="utf-8")
    r = client.get(path)
    assert r.status_code in (400, 404)
    assert "geheim" not in r.text


def test_api_routes_win_over_files(make_app, www):
    """Liegt in der PWA zufällig eine Datei namens events oder health, antwortet trotzdem die Schnittstelle."""
    (www / "events").write_text("Datei", encoding="utf-8")
    (www / "health").write_text("Datei", encoding="utf-8")
    client = via_home_assistant(make_app())
    assert client.get("/events").json() == {"ereignisse": [], "marke": 0, "weitere": False}
    assert client.get("/health").json()["status"] == "ok"
    assert post(client, make_event()).json()["neu"] == 1


def test_post_to_page_is_not_allowed(client):
    assert client.post("/", json={}).status_code == 405


def test_server_runs_without_www_folder(make_app, tmp_path):
    client = via_home_assistant(make_app(www_dir=tmp_path / "fehlt"))
    assert client.get("/health").status_code == 200
    assert post(client, make_event()).status_code == 200
    assert client.get("/").status_code == 404


def test_placeholder_page_of_the_repo_is_served(make_app):
    """Der Ordner www/ im Add-on enthält bis zum ersten Release einen Platzhalter, den das Image ausliefern kann."""
    www = Path(main.__file__).resolve().parent.parent / "www"
    assert (www / "index.html").is_file()
    r = TestClient(make_app(www_dir=www)).get("/")
    assert r.status_code == 200 and "Augur" in r.text


# --- Start wie im Add-on


def test_default_www_is_next_to_the_package(monkeypatch, tmp_path):
    """Ohne Angaben liefert der Server den Ordner www/ neben dem Paket aus, wie im Image unter /app."""
    monkeypatch.setenv("AUGUR_DATA", str(tmp_path / "d"))
    app = main.create_app()
    try:
        assert TestClient(app).get("/").status_code == 200
        assert (tmp_path / "d" / "augur.db").is_file()
    finally:
        app.state.store.close()


def test_environment_sets_data_and_www(monkeypatch, tmp_path, www):
    monkeypatch.setenv("AUGUR_DATA", str(tmp_path / "anders"))
    monkeypatch.setenv("AUGUR_WWW", str(www))
    app = main.create_app()
    try:
        client = via_home_assistant(app)
        assert "<title>Augur</title>" in client.get("/").text
        post(client, make_event())
        assert (tmp_path / "anders" / "augur.db").is_file()
    finally:
        app.state.store.close()


def test_module_app_is_created_on_demand(monkeypatch, tmp_path):
    """uvicorn fragt nach server.main:app. Ein bloßer Import legt keine Datenbank an."""
    monkeypatch.setenv("AUGUR_DATA", str(tmp_path / "lazy"))
    monkeypatch.delitem(vars(main), "app", raising=False)
    assert not (tmp_path / "lazy").exists()
    app = main.app
    try:
        assert main.app is app
        assert (tmp_path / "lazy" / "augur.db").is_file()
    finally:
        app.state.store.close()
        vars(main).pop("app", None)


def test_no_docs_or_schema_routes(client):
    """Die Oberfläche von FastAPI ist aus: Unter /docs und /openapi.json liegt nichts."""
    for path in ("/docs", "/redoc", "/openapi.json"):
        assert client.get(path).status_code == 404
