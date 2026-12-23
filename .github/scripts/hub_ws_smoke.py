"""Rauchtest für das Add-on-Image (CI-Job addon-image, Phase 12.2).

Startet den Hub mit uvicorn wie run.sh und holt über eine echte WebSocket-Verbindung (/ws) die erste Nachricht.
Die pytest-Tests nutzen nur den TestClient; ob uvicorn und das Paket websockets im Image zusammen eine
WebSocket-Verbindung annehmen, zeigt erst dieser Test. Wichtig bei Updates von uvicorn oder websockets.
Danach holt er die Seite in beiden Designs samt allen Dateien, die sie lädt: Fehlt im Image eine, fällt es hier auf.

Aufruf im Image: python3 /ci/hub_ws_smoke.py   (Arbeitsordner /app)
"""
from __future__ import annotations

import asyncio
import json
import os
import re
import subprocess
import sys
import tempfile
import time
import urllib.request
from pathlib import Path

import websockets

PORT = 8099
TOKEN = "ci-rauchtest-nur-fuer-die-ci"


async def probe() -> int:
    url = f"ws://127.0.0.1:{PORT}/ws?token={TOKEN}"
    deadline = time.monotonic() + 30
    last: Exception | None = None
    while time.monotonic() < deadline:
        try:
            async with websockets.connect(url, open_timeout=3) as ws:
                first = json.loads(await asyncio.wait_for(ws.recv(), 5))
        except (OSError, asyncio.TimeoutError) as exc:      # Server startet noch
            last = exc
            await asyncio.sleep(0.5)
            continue
        except Exception as exc:                             # z. B. HTTP 404: uvicorn ohne WebSocket-Unterstützung
            print(f"WebSocket fehlgeschlagen: {exc!r}")
            return 1
        if isinstance(first, dict) and first.get("pcs"):
            print(f"WebSocket ok: erste Nachricht mit {len(first['pcs'])} PC, Rolle {first.get('role')}")
            return 0
        print(f"Unerwartete erste Nachricht: {str(first)[:200]}")
        return 1
    print(f"Hub nicht erreichbar: {last!r}")
    return 1


def page() -> int:
    base = f"http://127.0.0.1:{PORT}/"

    def get(path: str) -> str:
        with urllib.request.urlopen(base + path, timeout=10) as r:       # HTTP-Fehler werfen eine Ausnahme
            return r.read().decode("utf-8", "replace")
    try:
        for design in ("diorama", "schlicht"):
            html = get("?design=" + design)
            files = re.findall(r'(?:src|href)="([^"#]+)"', html)
            for f in files:
                get(f)
            if f'data-design="{design}"' not in html or "SHELL = [" not in get("sw.js"):
                print(f"Seite im Design {design} ist unvollständig")
                return 1
            print(f"Seite ok: {design}, {len(files)} Dateien")
    except OSError as exc:
        print(f"Seite nicht abrufbar: {exc!r}")
        return 1
    return 0


def main() -> int:
    tmp = Path(tempfile.mkdtemp(prefix="hub-smoke-"))
    options = {"ui_token": TOKEN, "pcs": [{"name": "CI", "host": "127.0.0.1", "agent_token": "ci"}], "tools_check": False}
    (tmp / "options.json").write_text(json.dumps(options), encoding="utf-8")
    env = dict(os.environ, HUB_OPTIONS=str(tmp / "options.json"), HUB_DATA=str(tmp))
    server = subprocess.Popen(
        [sys.executable, "-m", "uvicorn", "app.main:app", "--host", "127.0.0.1", "--port", str(PORT)],
        cwd=os.environ.get("HUB_APP_DIR", "/app"), env=env)
    try:
        return asyncio.run(probe()) or page()
    finally:
        server.terminate()
        try:
            server.wait(10)
        except subprocess.TimeoutExpired:
            server.kill()


if __name__ == "__main__":
    sys.exit(main())
