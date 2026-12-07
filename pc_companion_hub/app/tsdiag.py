"""Offline-Diagnose über den eigenen Tailscale-Knoten des Hubs (Phase 11.9, Teil B).

Antwortet der Agent nicht, fragt der Hub den Tailscale-Dienst des PCs per TSMP-Ping. Den beantwortet tailscaled selbst, noch vor
der Windows-Firewall: Kommt eine Antwort, ist der PC an und nur der Agent läuft nicht (Absturz, Neustart ohne Anmeldung).
Ein TCP-Versuch hilft dafür nicht, weil Windows auch bei erlaubtem, aber geschlossenem Port nicht ablehnt, sondern still verwirft
(am PC geprüft am 2026-12-07).

Nur aktiv, wenn der Hub seinen eigenen Tailscale-Knoten betreibt (Option tailscale_authkey, Socket von run.sh).
"""
from __future__ import annotations

import json
import os
import time
from pathlib import Path

import httpx

SOCKET = "/var/run/tailscale/tailscaled.sock"
BASE = "http://local-tailscaled.sock"          # tailscaled prüft den Host-Namen der LocalAPI
STATUS_CACHE_S = 60
PING_TIMEOUT_S = 4.0


def _names(peer: dict) -> set[str]:
    out = {str(peer.get("HostName") or "").lower()}
    dns = str(peer.get("DNSName") or "").lower().rstrip(".")
    if dns:
        out.update({dns, dns.split(".")[0]})
    out.update(str(ip).lower() for ip in peer.get("TailscaleIPs") or [])
    out.discard("")
    return out


def find_peer_ip(status: dict | None, candidates: list[str | None]) -> str | None:
    """Tailscale-Adresse (IPv4 bevorzugt) des Peers, dessen Name oder Adresse zu einem der Kandidaten passt."""
    wanted = [c.strip().lower() for c in candidates if isinstance(c, str) and c.strip()]
    if not status or not wanted:
        return None
    for peer in (status.get("Peer") or {}).values():
        if not isinstance(peer, dict):
            continue
        if _names(peer) & set(wanted):
            ips = [str(ip) for ip in peer.get("TailscaleIPs") or []]
            v4 = [ip for ip in ips if "." in ip]
            return (v4 or ips or [None])[0]
    return None


class Tailnet:
    """Zugriff auf die LocalAPI des Tailscale-Knotens im Add-on (nur lesen und TSMP-Ping)."""

    def __init__(self, socket_path: str = SOCKET, transport: httpx.AsyncBaseTransport | None = None):
        self.socket_path = socket_path
        self.transport = transport            # Tests: httpx.MockTransport
        self._http: httpx.AsyncClient | None = None
        self._status: dict | None = None
        self._status_at = 0.0

    def available(self) -> bool:
        return self.transport is not None or os.path.exists(self.socket_path)

    def http(self) -> httpx.AsyncClient:
        if self._http is None or self._http.is_closed:
            transport = self.transport or httpx.AsyncHTTPTransport(uds=self.socket_path)
            self._http = httpx.AsyncClient(base_url=BASE, transport=transport, timeout=5.0, headers={"Sec-Tailscale": "localapi"})
        return self._http

    async def aclose(self) -> None:
        if self._http is not None and not self._http.is_closed:
            await self._http.aclose()

    async def status(self, now: float | None = None) -> dict | None:
        now = time.time() if now is None else now
        if self._status is not None and now - self._status_at < STATUS_CACHE_S:
            return self._status
        if not self.available():
            return None
        try:
            r = await self.http().get("/localapi/v0/status", params={"peers": "true"})
            if r.status_code != 200:
                return None
            self._status, self._status_at = r.json(), now
        except Exception:                       # noqa: BLE001 – Diagnose darf den Hub nie stören
            return None
        return self._status

    async def ping(self, ip: str) -> bool | None:
        """True: der Tailscale-Dienst des PCs hat geantwortet. False: keine Antwort. None: Frage nicht möglich."""
        if not self.available():
            return None
        try:
            r = await self.http().post("/localapi/v0/ping", params={"ip": ip, "type": "TSMP"}, timeout=PING_TIMEOUT_S)
        except httpx.TimeoutException:
            return False
        except Exception:                       # noqa: BLE001
            return None
        if r.status_code != 200:
            return None
        try:
            data = r.json()
        except ValueError:
            return None
        return not data.get("Err")


class HostMemory:
    """Merkt sich den Rechnernamen, den der Agent zuletzt gemeldet hat, damit die Diagnose auch nach einem Neustart des Hubs
    den richtigen Tailscale-Peer findet (in der Regel ist ``agent_host`` die LAN-Adresse)."""

    def __init__(self, path: str | Path):
        self.path = Path(path)
        try:
            data = json.loads(self.path.read_text(encoding="utf-8"))
            self.hosts = {str(k): str(v) for k, v in data.items() if isinstance(v, str)} if isinstance(data, dict) else {}
        except (OSError, ValueError):
            self.hosts = {}

    def get(self, pc_id: str) -> str | None:
        return self.hosts.get(pc_id)

    def remember(self, pc_id: str, host: str | None) -> None:
        if not host or self.hosts.get(pc_id) == host:
            return
        self.hosts[pc_id] = host[:100]
        try:
            self.path.parent.mkdir(parents=True, exist_ok=True)
            self.path.write_text(json.dumps(self.hosts), encoding="utf-8")
        except OSError:
            pass
