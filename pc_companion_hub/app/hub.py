"""Hub-Logik: Agent-Überwachung, Status (online/offline/waking), Snapshot-Relay."""
from __future__ import annotations

import asyncio
import json
import time

import httpx
import websockets

from . import tiles as tiles_mod
from .tsdiag import find_peer_ip

EXPECTED_API_VERSION = 1
WAKE_TIMEOUT_S = 120
POLL_INTERVAL_S = 2.5
# Aufwecken-Varianten (Option wake_mode, je PC einstellbar):
#   standby: PC schläft im Energiesparmodus; Sitzung, Agent und Steam laufen nach dem Aufwecken sofort weiter.
#   cold:    PC ist heruntergefahren (Autologin nötig); Windows muss booten, sich anmelden, der Agent und Steam starten.
WAKE_MODES = {
    "standby": {"timeout_s": 120, "launch_delay_s": 5},
    "cold": {"timeout_s": 300, "launch_delay_s": 25},
}
LAUNCH_GRACE_S = 120          # so lange nach Ablauf der Wartezeit darf ein „Aufwecken und starten“ noch auf den Agenten warten
LAUNCH_RETRY_S = 5            # Abstand der Startversuche, wenn der Agent (noch) nicht antwortet
UPDATE_POLL_S = 10            # Abstand der Nachfragen, ob das Update eines Spiels fertig ist
UPDATE_START_S = 180          # so lange darf Steam brauchen, bis das Update überhaupt als „läuft“ erscheint
UPDATE_MAX_S = 6 * 3600       # längste Wartezeit auf ein Update, danach wird nicht mehr gestartet
DIAG_INTERVAL_S = 15          # Abstand der Tailscale-Pings, solange der Agent nicht antwortet (Offline-Diagnose)
RESULT_SHOW_S = 120           # so lange meldet der Hub das Ergebnis eines Spielstarts an die Oberfläche
# Eine Verbindung je PC mit Keep-Alive (Phase 11.9): eine Galerie-Seite mit 40 Vorschaubildern braucht dann wenige statt 40 TCP-Verbindungen
AGENT_LIMITS = httpx.Limits(max_connections=12, max_keepalive_connections=6, keepalive_expiry=30.0)
# Kopfzeilen, die beim Durchreichen von Dateien vom Agenten zum Browser gehen (Name, Länge, Teilbereiche, Schutz-Header)
STREAM_HEADERS = ("content-type", "content-length", "content-disposition", "content-range", "accept-ranges", "last-modified",
                  "etag", "content-security-policy", "x-content-type-options")


def wake_params(opts: dict) -> tuple[str, int, int]:
    """(Modus, Wartezeit bis der Agent antworten muss, Pause nach „online“ bis zum Spielstart) aus den Optionen."""
    mode = opts.get("wake_mode") if opts.get("wake_mode") in WAKE_MODES else "standby"

    def pick(key: str, lo: int, hi: int, default: int) -> int:
        v = opts.get(key)
        return v if isinstance(v, int) and not isinstance(v, bool) and lo <= v <= hi else default

    base = WAKE_MODES[mode]
    return mode, pick("wake_timeout_s", 30, 900, base["timeout_s"]), pick("launch_delay_s", 0, 180, base["launch_delay_s"])


def compute_status(online: bool, wake_started: float | None, now: float, timeout_s: float = WAKE_TIMEOUT_S) -> str:
    if online:
        return "online"
    if wake_started is not None and now - wake_started < timeout_s:
        return "waking"
    return "offline"


def brief_stats(snap: dict) -> dict:
    """Wenige Kennzahlen aus einem Snapshot, damit die Offline-Seite zeigen kann, wie es dem PC zuletzt ging."""
    g, c, r = snap.get("gpu") or {}, snap.get("cpu") or {}, snap.get("ram") or {}
    ram = round(100 * r["used_mb"] / r["total_mb"]) if r.get("total_mb") and r.get("used_mb") is not None else None
    return {"cpu": None if c.get("util_pct") is None else round(c["util_pct"]), "ram": ram,
            "gpu": g.get("util_pct"), "temp": g.get("temp_c"), "uptime_s": snap.get("uptime_s")}


class Hub:
    def __init__(self, opts: dict, pc_id: str = "pc1", name: str | None = None):
        self.opts = opts
        self.pc_id = pc_id
        self.name = name
        host, port = opts.get("agent_host", ""), int(opts.get("agent_port", 8765))
        self.http_base = f"http://{host}:{port}"
        self.ws_url = f"ws://{host}:{port}/ws"
        self.status = "offline"
        self.api_version: int | None = None
        self.agent_host: str | None = None
        self.features: list[str] = []         # Zusatzfunktionen des Agenten (/health), leer bei älteren Agenten
        self.snapshot: dict | None = None
        self.last_seen: float | None = None   # Zeitpunkt der letzten erfolgreichen Statusprüfung (Unix-Zeit)
        self.last_stats: dict | None = None   # letzte Kennzahlen vor dem Ausfall (für die Offline-Seite)
        self.wake_started: float | None = None
        self.wake_mode, self.wake_timeout, self.launch_delay = wake_params(opts)
        self.pending_launch: dict | None = None   # {"appid","name","since","online_since","next_try"} – Spiel, das nach dem Aufwecken startet
        self.pending_update: dict | None = None   # {"appid","name","since","seen","next_poll"} – Spiel, das nach seinem Update startet
        self.launch_result: dict | None = None    # {"appid","name","ok","message","at"} des letzten Versuchs
        self.on_launch = None                     # Rückruf(hub, result) beim Ende eines wartenden Spielstarts (Protokoll)
        self.scene_run: dict | None = None        # laufende oder zuletzt beendete Szene (siehe scenes.py)
        self.practice_run: dict | None = None     # laufender oder zuletzt beendeter Praxistest mit Knopf (siehe practice.py)
        self.clients: set = set()
        self.on_snapshot = None               # Rückruf(pc_id, snapshot), z. B. für den Langzeitverlauf
        self.on_status = None                 # Rückruf(hub) nach jeder Statusprüfung
        self._upstream: asyncio.Task | None = None
        self.transport: httpx.AsyncBaseTransport | None = None   # Tests: httpx.MockTransport
        self._http: httpx.AsyncClient | None = None
        # Offline-Diagnose (Phase 11.9): "agent_down" = PC antwortet über Tailscale, nur der Agent nicht; sonst None
        self.offline_reason: str | None = None
        self.tailnet = None                   # tsdiag.Tailnet, nur mit eigenem Tailscale-Knoten des Hubs
        self.host_memory = None               # tsdiag.HostMemory
        self._diag_task: asyncio.Task | None = None
        self._diag_next = 0.0
        self.tiles = tiles_mod.clean_tools(opts.get("tools"))   # Kachel-Hub: Kacheln aus der Option tools
        self.tile_checker: tiles_mod.TileChecker | None = None  # gemeinsame Erreichbarkeitsprüfung (main.py)

    # --- Zustand -----------------------------------------------------------
    def message(self) -> dict:
        left = None
        if self.status == "waking" and self.wake_started is not None:
            left = max(0, round(self.wake_timeout - (time.time() - self.wake_started)))
        return {
            "pc": self.pc_id,
            "name": self.name,
            "status": self.status,
            "offline_reason": self.offline_reason if self.status == "offline" else None,
            "api_ok": self.api_version in (None, EXPECTED_API_VERSION),
            "api_version": self.api_version,
            "api_expected": EXPECTED_API_VERSION,
            "host": self.agent_host,
            "waking_left": left,
            "waking_total": self.wake_timeout,
            "wake_mode": self.wake_mode,
            "pending_launch": self.public_pending(),
            "pending_update": self.public_update(),
            "launch_result": self.public_result(),
            "scene_run": self.public_scene_run(),
            "practice_run": self.practice_run,
            "last_seen": self.last_seen,
            "last_stats": self.last_stats,
            "wol_configured": bool(self.opts.get("pc_mac")),
            "snapshot": self.snapshot,
            "tools": self.tools(),
            "features": self.features,
        }

    def tools(self) -> list[dict]:
        """Kacheln für den Bereich „Tools“ (nur http/https-Adressen) mit Gruppe, Symbol und Zustand."""
        return [{"name": t["name"], "url": t["url"], "group": t["group"], "icon": t["icon"], "on_pc": t["on_pc"],
                 "state": tiles_mod.tile_state(t, self.status, self.tile_checker)} for t in self.tiles]

    def tile_urls(self) -> list[str]:
        """Adressen, die gerade geprüft werden sollen (Kacheln „auf dem PC“ nur, solange er online ist)."""
        return [t["url"] for t in self.tiles if t["check"] and (not t["on_pc"] or self.status == "online")]

    async def broadcast(self) -> None:
        if not self.clients:
            return
        text = json.dumps(self.message())
        for ws in list(self.clients):
            try:
                await ws.send_text(text)
            except Exception:
                self.clients.discard(ws)

    def start_wake(self) -> None:
        self.wake_started = time.time()
        if self.status == "offline":
            self.status = "waking"

    # --- Aufwecken und starten ---------------------------------------------
    def _now(self) -> float:
        return time.time()

    @property
    def launch_expiry(self) -> int:
        return self.wake_timeout + LAUNCH_GRACE_S

    def queue_launch(self, appid: int, name: str) -> None:
        self.pending_launch = {"appid": appid, "name": name, "since": self._now(), "online_since": None, "next_try": 0.0}
        self.launch_result = None

    def cancel_launch(self, appid: int | None = None) -> bool:
        p = self.pending_launch
        if not p or (appid is not None and p["appid"] != appid):
            return False
        self.pending_launch = None
        return True

    def public_scene_run(self) -> dict | None:
        """Szenen-Fortschritt für die Oberfläche; eine beendete Szene bleibt 5 Minuten sichtbar."""
        r = self.scene_run
        if not r or (r["ended"] and self._now() - r["ended"] > 300):
            return None
        return {k: r[k] for k in ("id", "name", "state", "step", "steps", "started", "ended", "error")}

    def public_pending(self) -> dict | None:
        p = self.pending_launch
        if not p:
            return None
        return {"appid": p["appid"], "name": p["name"], "left_s": max(0, round(self.launch_expiry - (self._now() - p["since"])))}

    def queue_update_launch(self, appid: int, name: str) -> None:
        self.pending_update = {"appid": appid, "name": name, "since": self._now(), "seen": False, "next_poll": 0.0}
        self.launch_result = None

    def cancel_update_launch(self, appid: int | None = None) -> bool:
        p = self.pending_update
        if not p or (appid is not None and p["appid"] != appid):
            return False
        self.pending_update = None
        return True

    def public_update(self) -> dict | None:
        p = self.pending_update
        return {"appid": p["appid"], "name": p["name"], "since": p["since"]} if p else None

    def _finish_update(self, ok: bool, message: str) -> None:
        p = self.pending_update
        self.pending_update = None
        if not p:
            return
        self.launch_result = {"appid": p["appid"], "name": p["name"], "ok": ok, "message": message, "at": self._now()}
        if self.on_launch:
            try:
                self.on_launch(self, self.launch_result)
            except Exception:
                pass

    async def _update_tick(self) -> None:
        """Wartet, bis Steam das Update fertig hat (Status updating -> installed), und startet das Spiel dann einmal."""
        p = self.pending_update
        if not p:
            return
        now = self._now()
        if now - p["since"] > UPDATE_MAX_S:
            self._finish_update(False, "Das Update dauerte zu lange; das Spiel wurde nicht gestartet.")
            return
        if self.status != "online" or "steam" not in self.features or now < p["next_poll"]:
            return
        p["next_poll"] = now + UPDATE_POLL_S
        code, content, _ = await self.agent_request("GET", f"/api/steam/games/{p['appid']}", None, None, 15.0)
        if code != 200:
            if code == 404:
                self._finish_update(False, "Das Spiel wurde nicht mehr gefunden.")
            return
        try:
            state = json.loads(content).get("state")
        except Exception:
            return
        if state in ("updating", "downloading", "paused"):
            p["seen"] = True
            return
        if state == "installed" and (p["seen"] or now - p["since"] >= 30):
            code, content, _ = await self.agent_request("POST", f"/api/steam/games/{p['appid']}/launch", None, {"force": False}, 20.0)
            if code == 200:
                self._finish_update(True, "Update fertig, Spiel gestartet.")
            else:
                try:
                    detail = json.loads(content).get("detail")
                except Exception:
                    detail = None
                self._finish_update(False, "Update fertig, aber der Start wurde abgelehnt: " + str(detail or code)[:160])
        elif state == "update_required" and not p["seen"] and now - p["since"] > UPDATE_START_S:
            self._finish_update(False, "Steam hat das Update nicht begonnen. In Steam nachsehen (Anmeldung, Speicherplatz).")

    def public_result(self) -> dict | None:
        r = self.launch_result
        if not r or self._now() - r["at"] > RESULT_SHOW_S:
            return None
        return r

    def _finish_launch(self, ok: bool, message: str) -> None:
        p = self.pending_launch
        self.pending_launch = None
        if not p:
            return
        self.launch_result = {"appid": p["appid"], "name": p["name"], "ok": ok, "message": message, "at": self._now()}
        if self.on_launch:
            try:
                self.on_launch(self, self.launch_result)
            except Exception:
                pass

    async def _launch_tick(self) -> None:
        """Startet das vorgemerkte Spiel, sobald der PC online ist, Steam gemeldet wird und die Pause (launch_delay) vorbei ist."""
        p = self.pending_launch
        if not p:
            return
        now = self._now()
        if now - p["since"] > self.launch_expiry:
            self._finish_launch(False, "Der PC hat sich nicht rechtzeitig gemeldet. Läuft er, aber der Agent nicht (z. B. keine Anmeldung nach dem Start), "
                                       "am PC anmelden oder Autologin bzw. Energiesparmodus nutzen.")
            return
        if self.status != "online" or "steam" not in self.features:
            p["online_since"] = None
            return
        if p["online_since"] is None:
            p["online_since"] = now
        if now - p["online_since"] < self.launch_delay or now < p["next_try"]:
            return
        code, content, _ = await self.agent_request("POST", f"/api/steam/games/{p['appid']}/launch", None, {"force": False}, 20.0)
        if code == 200:
            self._finish_launch(True, "Spiel gestartet.")
        elif code in (400, 404, 409):
            try:
                detail = json.loads(content).get("detail")
            except Exception:
                detail = None
            self._finish_launch(False, str(detail or f"Start abgelehnt ({code})")[:200])
        else:
            p["next_try"] = now + LAUNCH_RETRY_S               # Agent/Steam noch nicht bereit: später nochmal

    # --- Agent-Anbindung ---------------------------------------------------
    async def _relay(self) -> None:
        url = f"{self.ws_url}?token={self.opts.get('agent_token', '')}"
        try:
            async with websockets.connect(url, open_timeout=3) as ws:
                async for raw in ws:
                    self.snapshot = json.loads(raw)
                    self.last_stats = brief_stats(self.snapshot)
                    if self.on_snapshot:
                        try:
                            self.on_snapshot(self.pc_id, self.snapshot)
                        except Exception:
                            pass
                    await self.broadcast()
        except Exception:
            pass

    async def poll_once(self, client: httpx.AsyncClient) -> None:
        online = False
        try:
            r = await client.get(f"{self.http_base}/health", timeout=2.0)
            data = r.json()
            online = r.status_code == 200
            self.api_version = data.get("api_version")
            self.agent_host = data.get("host")
            self.features = [f for f in (data.get("features") or []) if isinstance(f, str)]
        except Exception:
            pass
        if online:
            self.wake_started = None
            self.last_seen = time.time()
            if self.host_memory is not None:
                self.host_memory.remember(self.pc_id, self.agent_host)
        self.status = compute_status(online, self.wake_started, time.time(), self.wake_timeout)
        if self.status == "offline":
            self._schedule_diag()
        else:
            self.offline_reason = None
        try:
            await self._launch_tick()
        except Exception:
            pass
        try:
            await self._update_tick()
        except Exception:
            pass
        if self.on_status:
            try:
                self.on_status(self)
            except Exception:
                pass
        if online:
            if self._upstream is None or self._upstream.done():
                self._upstream = asyncio.create_task(self._relay())
        else:
            self.snapshot = None
            if self._upstream and not self._upstream.done():
                self._upstream.cancel()
        await self.broadcast()

    # --- Offline-Diagnose ----------------------------------------------------
    def peer_candidates(self) -> list[str | None]:
        """Woran der Tailscale-Peer des PCs zu erkennen ist: Rechnername laut Agent (auch gemerkt) oder agent_host."""
        remembered = self.host_memory.get(self.pc_id) if self.host_memory is not None else None
        return [self.agent_host, remembered, self.opts.get("agent_host")]

    def _schedule_diag(self) -> None:
        if self.tailnet is None or not self.tailnet.available():
            self.offline_reason = None
            return
        now = self._now()
        if (self._diag_task is not None and not self._diag_task.done()) or now < self._diag_next:
            return
        self._diag_next = now + DIAG_INTERVAL_S
        self._diag_task = asyncio.create_task(self._diagnose())

    async def _diagnose(self) -> None:
        reason = None
        try:
            ip = find_peer_ip(await self.tailnet.status(), self.peer_candidates())
            if ip and await self.tailnet.ping(ip):
                reason = "agent_down"
        except Exception:                                                  # noqa: BLE001 – Diagnose darf den Hub nie stören
            reason = None
        if self.status != "offline":
            return
        if reason != self.offline_reason:
            self.offline_reason = reason
            await self.broadcast()

    def http(self) -> httpx.AsyncClient:
        """Gemeinsamer Client je PC (Keep-Alive); entsteht beim ersten Aufruf im laufenden Event-Loop, endet mit aclose()."""
        if self._http is None or self._http.is_closed:
            self._http = httpx.AsyncClient(timeout=15.0, limits=AGENT_LIMITS, transport=self.transport)
        return self._http

    async def aclose(self) -> None:
        if self._http is not None and not self._http.is_closed:
            await self._http.aclose()

    async def run(self) -> None:
        if not self.opts.get("agent_host"):
            return
        while True:
            await self.poll_once(self.http())
            await asyncio.sleep(POLL_INTERVAL_S)

    async def agent_action(self, name: str, body: dict | None) -> tuple[int, dict]:
        """Leitet eine Aktion an den Agenten weiter (Agent-Token bleibt im Hub)."""
        try:
            r = await self.http().post(f"{self.http_base}/api/action/{name}", json=body or {}, headers=self._agent_headers(), timeout=10.0)
            try:
                data = r.json()
            except Exception:
                data = {"detail": r.text[:200]}
            return r.status_code, data
        except Exception as e:
            return 502, {"detail": f"Agent nicht erreichbar: {e.__class__.__name__}"}

    def _agent_headers(self) -> dict:
        return {"Authorization": f"Bearer {self.opts.get('agent_token', '')}"}

    async def agent_upload_targets(self) -> tuple[int, dict]:
        try:
            r = await self.http().get(f"{self.http_base}/api/upload/targets", headers=self._agent_headers(), timeout=5.0)
            return r.status_code, r.json()
        except Exception as e:
            return 502, {"detail": f"Agent nicht erreichbar: {e.__class__.__name__}"}

    async def agent_upload_folder(self, name: str, target: str | None) -> tuple[int, dict]:
        """Ordner senden, Schritt 1: Der Agent legt einen neuen Ordner im Ziel an und nennt seinen Namen."""
        params = {"name": name}
        if target:
            params["target"] = target
        try:
            r = await self.http().post(f"{self.http_base}/api/upload/folder", params=params, headers=self._agent_headers(), timeout=10.0)
            try:
                return r.status_code, r.json()
            except Exception:
                return r.status_code, {"detail": r.text[:200]}
        except Exception as e:
            return 502, {"detail": f"Agent nicht erreichbar: {e.__class__.__name__}"}

    async def agent_upload(self, stream, filename: str, target: str | None, content_length: str | None,
                           folder: str | None = None) -> tuple[int, dict]:
        """Streamt den Request-Body direkt an den Agenten weiter (nichts landet auf dem Pi); ``folder`` = Unterordner im Ziel."""
        headers = {**self._agent_headers(), "Content-Type": "application/octet-stream"}
        if content_length:
            headers["Content-Length"] = content_length
        params = {"filename": filename}
        if target:
            params["target"] = target
        if folder:
            params["folder"] = folder
        try:
            timeout = httpx.Timeout(connect=5.0, read=900.0, write=900.0, pool=5.0)
            r = await self.http().post(f"{self.http_base}/api/upload", params=params, headers=headers, content=stream, timeout=timeout)
            try:
                return r.status_code, r.json()
            except Exception:
                return r.status_code, {"detail": r.text[:200]}
        except Exception as e:
            return 502, {"detail": f"Upload fehlgeschlagen: {e.__class__.__name__}"}

    async def agent_job_preview(self, job_id: str) -> tuple[int, bytes, str]:
        try:
            r = await self.http().get(f"{self.http_base}/api/job/{job_id}/preview", headers=self._agent_headers(), timeout=10.0)
            return r.status_code, r.content, r.headers.get("content-type", "application/octet-stream")
        except Exception:
            return 502, b"", "text/plain"

    async def agent_fetch(self, method: str, path: str, params: dict | None = None, body=None, timeout: float = 15.0,
                          extra_headers: dict | None = None) -> tuple[int, bytes, str, dict]:
        """Wie agent_request, liefert zusätzlich die Antwort-Header (ETag) und kann Header wie If-None-Match mitschicken."""
        try:
            r = await self.http().request(method, f"{self.http_base}{path}", params=params, json=body,
                                          headers={**self._agent_headers(), **(extra_headers or {})}, timeout=timeout)
            return r.status_code, r.content, r.headers.get("content-type", "application/octet-stream"), dict(r.headers)
        except Exception as e:
            return 502, json.dumps({"detail": f"Agent nicht erreichbar: {e.__class__.__name__}"}).encode(), "application/json", {}

    async def agent_request(self, method: str, path: str, params: dict | None = None, body=None,
                            timeout: float = 15.0) -> tuple[int, bytes, str]:
        """Reicht einen Aufruf an den Agenten durch (der Agent-Token bleibt im Hub). Gibt (Status, Inhalt, Content-Type) zurück."""
        code, content, ctype, _ = await self.agent_fetch(method, path, params, body, timeout)
        return code, content, ctype

    async def agent_stream(self, path: str, params: dict | None = None, extra_headers: dict | None = None,
                           timeout: float = 60.0) -> tuple[int, dict, object, object]:
        """Datei vom Agenten durchreichen, ohne sie im Speicher des Pi zu sammeln (Phase 11.9).
        Gibt (Status, Kopfzeilen, Byte-Iterator, schließen) zurück; ``schließen`` muss nach dem Senden aufgerufen werden."""
        client = self.http()
        req = client.build_request("GET", f"{self.http_base}{path}", params=params, headers={**self._agent_headers(), **(extra_headers or {})},
                                   timeout=httpx.Timeout(timeout, connect=5.0))
        try:
            r = await client.send(req, stream=True)
        except Exception as e:                                             # noqa: BLE001
            body = json.dumps({"detail": f"Agent nicht erreichbar: {e.__class__.__name__}"}).encode()

            async def one():
                yield body

            async def nothing():
                return None
            return 502, {"content-type": "application/json"}, one(), nothing
        headers = {k: v for k, v in r.headers.items() if k.lower() in STREAM_HEADERS}

        async def body():
            if r.is_stream_consumed:                       # schon gelesen (z. B. Testtransport mit festem Inhalt)
                yield r.content
                return
            async for chunk in r.aiter_raw():              # roh: Länge und Kodierung bleiben wie vom Agenten gemeldet
                yield chunk
        return r.status_code, headers, body(), r.aclose

    def stop(self) -> None:
        if self._upstream:
            self._upstream.cancel()
        if self._diag_task:
            self._diag_task.cancel()
