# Augur

Begleiter für das Kartenspiel Wizard: Ansagen, Stiche live, Wertung und Statistik.

Die App läuft als PWA auf dem Handy, auch ohne Netz. Dieses Add-on liefert sie aus und bewahrt ihre Ereignisse in einer SQLite-Datei unter `/data` auf. Gerechnet wird nur in der App, der Server speichert und verteilt.

- **Zugriff:** in Home Assistant über die Seitenleiste, am Handy über HTTPS mit einem eigenen Tailscale-Knoten
- **Einrichtung und Fehlersuche:** [DOCS.md](DOCS.md)
- **Änderungen:** [CHANGELOG.md](CHANGELOG.md)

Augur ist ein privates Projekt und steht in keiner Verbindung zum Verlag des Spiels.

## Entwicklung

Die App entsteht im Repo `Cyborg11/Augur`. Ihr Release-Skript baut die PWA und legt sie in `www/` ab. Den Ordner `www/` schreibt nur dieses Skript.

Tests des Servers, aus diesem Ordner:

```
python -m venv .venv
.venv/Scripts/python -m pip install -r requirements-dev.txt
.venv/Scripts/python -m pytest -q
```

Unter Linux heißt der Pfad `.venv/bin/python`.

Server lokal starten, mit Daten in einem Ordner außerhalb des Repos:

```
AUGUR_DATA=/tmp/augur python -m uvicorn server.main:app --port 8100
```

| Variable | Vorgabe | Bedeutung |
| --- | --- | --- |
| `AUGUR_DATA` | `/data` | Ordner der Datenbank `augur.db` |
| `AUGUR_WWW` | `www/` neben `server/` | Ordner der gebauten PWA |
| `AUGUR_VERSION` | Zeile `version:` der `config.yaml` | Version in `GET /health` |
