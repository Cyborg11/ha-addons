"""Kachel-Hub: Kacheln für alle eigenen Web-Oberflächen (Option ``tools``) mit Gruppe, Symbol und Erreichbarkeit.

Der Hub prüft selbst, ob eine Oberfläche antwortet: eine GET-Anfrage ohne Anmeldedaten, ohne Weiterleitung, nur der Statuscode zählt
(jede Antwort unter 500 heißt „erreichbar“). Geprüft wird nur, solange ein Browser verbunden ist.

Viele Oberflächen auf dem PC lauschen nur auf seiner Tailscale-Adresse. Der eigene Tailscale-Knoten des Hubs läuft im
Userspace-Modus; seine Adressen erreicht der Hub dann nur über den HTTP-Proxy, den run.sh auf 127.0.0.1 öffnet (``HUB_TS_PROXY``).
"""
from __future__ import annotations

import asyncio
import ipaddress
import re
import time

import httpx

ICONS = ("ai", "image", "video", "bot", "home", "game", "chart", "drink", "server", "files", "music", "link")
MAX_TILES = 40
CHECK_INTERVAL_S = 30         # Abstand der Prüfungen, solange ein Browser verbunden ist
CHECK_TIMEOUT_S = 4.0
STALE_S = 120                 # ältere Ergebnisse gelten als unbekannt
KICK_MIN_S = 10               # frühestens so lange nach der letzten Runde prüft ein neu verbundener Browser sofort
PARALLEL = 6
TAILNET_NETS = (ipaddress.ip_network("100.64.0.0/10"), ipaddress.ip_network("fd7a:115c:a1e0::/48"))
URL_RE = re.compile(r"https?://[^\s<>\"']{1,300}", re.I)


def clean_tools(raw) -> list[dict]:
    """Kacheln aus der Option ``tools``: nur http/https, Name Pflicht; unbekannte Symbole fallen weg."""
    out: list[dict] = []
    for t in raw if isinstance(raw, list) else []:
        if not isinstance(t, dict):
            continue
        name, url = str(t.get("name") or "").strip(), str(t.get("url") or "").strip()
        if not name or not URL_RE.fullmatch(url):
            continue
        try:
            host = httpx.URL(url).host
        except Exception:                                                   # noqa: BLE001 – kaputte Adresse: Kachel weglassen
            continue
        if not host:
            continue
        icon = str(t.get("icon") or "").strip().lower()
        out.append({
            "name": name[:60],
            "url": url,
            "group": str(t.get("group") or "").strip()[:30] or None,
            "icon": icon if icon in ICONS else None,
            "on_pc": t.get("on_pc") is True,
            "check": t.get("check") is not False,
        })
        if len(out) >= MAX_TILES:
            break
    return out


def route(host: str) -> str:
    """``tailnet`` (Tailscale-Adresse oder *.ts.net), ``direct`` (andere IP-Adresse) oder ``name`` (sonstiger Rechnername)."""
    h = (host or "").strip("[]").lower().rstrip(".")
    try:
        ip = ipaddress.ip_address(h)
    except ValueError:
        return "tailnet" if h.endswith(".ts.net") else "name"
    return "tailnet" if any(ip in net for net in TAILNET_NETS) else "direct"


class TileChecker:
    """Erreichbarkeit der Kacheln, gemeinsam für alle PCs (jede Adresse wird nur einmal geprüft)."""

    def __init__(self, proxy: str | None = None, transports: dict | None = None):
        self.proxy = proxy or None
        self.transports = transports or {}       # Tests: {False: direkt, True: über den Proxy} als httpx.MockTransport
        self.results: dict[str, dict] = {}
        self._clients: dict[bool, httpx.AsyncClient] = {}
        self._kick = asyncio.Event()
        self._last_round = 0.0

    def ways(self, url: str) -> list[bool]:
        """Reihenfolge der Versuche: False = direkt, True = über den Tailscale-Proxy des Hubs."""
        kind = route(httpx.URL(url).host)
        if kind == "direct" or not self.proxy:
            return [False]
        return [True, False] if kind == "tailnet" else [False, True]

    def _client(self, via_proxy: bool) -> httpx.AsyncClient:
        c = self._clients.get(via_proxy)
        if c is None or c.is_closed:
            transport = self.transports.get(via_proxy)
            c = httpx.AsyncClient(
                timeout=httpx.Timeout(CHECK_TIMEOUT_S, connect=3.0), follow_redirects=False, verify=False, trust_env=False,
                proxy=self.proxy if via_proxy and transport is None else None, transport=transport,
                headers={"User-Agent": "PC-Companion-Hub (tile check)"},
                limits=httpx.Limits(max_connections=PARALLEL, max_keepalive_connections=0),
            )
            self._clients[via_proxy] = c
        return c

    async def probe(self, url: str) -> dict:
        """Eine Adresse prüfen; ``state`` ist ``up``, ``error`` (Antwort 5xx) oder ``down`` (keine Antwort)."""
        for via in self.ways(url):
            t0 = time.monotonic()
            try:
                async with self._client(via).stream("GET", url) as r:
                    code = r.status_code
            except Exception:                                               # noqa: BLE001 – jede Störung heißt „nicht erreichbar“
                continue
            return {"state": "up" if code < 500 else "error", "code": code, "ms": round((time.monotonic() - t0) * 1000),
                    "via": "tailscale" if via else "direkt", "at": time.time()}
        return {"state": "down", "code": None, "ms": None, "via": None, "at": time.time()}

    async def check_all(self, urls) -> None:
        sem = asyncio.Semaphore(PARALLEL)

        async def one(u: str) -> None:
            async with sem:
                self.results[u] = await self.probe(u)

        await asyncio.gather(*(one(u) for u in dict.fromkeys(urls)))
        self._last_round = time.monotonic()

    def get(self, url: str) -> dict | None:
        r = self.results.get(url)
        return r if r and time.time() - r["at"] <= STALE_S else None

    def kick(self) -> None:
        """Ein Browser hat sich verbunden: bald prüfen statt erst nach dem nächsten Takt."""
        if time.monotonic() - self._last_round >= KICK_MIN_S:
            self._kick.set()

    async def run(self, wanted, has_clients) -> None:
        """Schleife: ``wanted()`` liefert die zu prüfenden Adressen, ``has_clients()`` ob jemand zusieht."""
        while True:
            try:
                await asyncio.wait_for(self._kick.wait(), timeout=CHECK_INTERVAL_S)
            except asyncio.TimeoutError:
                pass
            self._kick.clear()
            if not has_clients():
                continue
            urls = list(wanted())
            if urls:
                try:
                    await self.check_all(urls)
                except Exception:                                           # noqa: BLE001 – nie den Hub stören
                    pass

    async def aclose(self) -> None:
        for c in self._clients.values():
            if not c.is_closed:
                await c.aclose()


def tile_state(tile: dict, pc_status: str, checker: TileChecker | None) -> str | None:
    """Zustand einer Kachel für die Oberfläche: up, error, down, pc_off, waking oder None (unbekannt / nicht geprüft)."""
    if tile["on_pc"] and pc_status != "online":
        return "waking" if pc_status == "waking" else "pc_off"
    if not tile["check"] or checker is None:
        return None
    r = checker.get(tile["url"])
    return r["state"] if r else None
