"""Startet Augur: ``python3 -m server``.

Ein Prozess, zwei Ports. Der eine gehört Home Assistant, Tailscale und den freigegebenen Geräten, der andere den Mitspielern im Heimnetz.
Welche App antwortet, entscheidet der Port, an dem die Anfrage ankam. Den kann kein Gerät vortäuschen.
"""
from __future__ import annotations

import os
import socket

import uvicorn

from .main import create_app, log


class Weiche:
    def __init__(self, app, tisch, port: int):
        self._app, self._tisch, self._port = app, tisch, port

    async def __call__(self, scope, receive, send):
        # Im Zweifel die Seite mit den wenigsten Rechten.
        eigener = scope["type"] == "lifespan" or (scope.get("server") or (None, None))[1] == self._port
        await (self._app if eigener else self._tisch)(scope, receive, send)


def lausche(host: str, port: int) -> socket.socket:
    s = socket.socket()
    if os.name != "nt":
        s.setsockopt(socket.SOL_SOCKET, socket.SO_REUSEADDR, 1)
    s.bind((host, port))
    return s


def main() -> None:
    host = os.environ.get("AUGUR_HOST", "0.0.0.0")
    port = int(os.environ.get("AUGUR_PORT", "8100"))
    tisch_port = int(os.environ.get("AUGUR_TISCH_PORT", "8101"))
    app = create_app()
    sockets = [lausche(host, port)]
    try:
        sockets.append(lausche(host, tisch_port))
    except OSError as exc:
        log.warning("Port %s für Mitspieler ist nicht frei: %s", tisch_port, exc)
    # Ohne Proxy-Köpfe sieht der Server die echte Gegenstelle. Daran erkennt er Anfragen aus Home Assistant, niemand kann sie vortäuschen.
    uvicorn.Server(uvicorn.Config(Weiche(app, app.state.tisch, port), proxy_headers=False, ws_max_size=64 * 1024)).run(sockets=sockets)


if __name__ == "__main__":
    main()
