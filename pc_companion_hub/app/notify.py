"""Benachrichtigungen aufs Handy über Home Assistant (notify-Dienst der Companion-App)."""
from __future__ import annotations

import asyncio
import logging
import re
import time
from urllib.parse import quote

import httpx

log = logging.getLogger("pc-companion-hub")

STABLE_S = 20              # Zustand muss so lange gelten, bevor „online/offline“ gemeldet wird
EXPECT_OFF_S = 600         # nach Herunterfahren/Ruhezustand über den Hub keine „offline“-Meldung
HOT_AFTER_S = 60           # GPU muss so lange zu heiß sein
HOT_COOLDOWN_S = 1800
HANG_GPU_PCT = 5            # darunter gilt die GPU als untätig
HEALTH_REPEAT_S = 86400     # dieselbe Auffälligkeit wird frühestens nach einem Tag erneut gemeldet
HEALTH_QUIET = {"uptime"}    # nur anzeigen, nicht melden
HOT_HYSTERESIS = 3         # unter Grenze minus 3 °C gilt als abgekühlt
DL_MIN_S = 60               # ein Steam-Download muss so lange beobachtet sein, sonst keine Meldung (kurze Updates, Flattern)
DL_SETTLE_S = 20            # nach dem Ende so lange warten, bis Steam den Zustand in die Manifest-Datei geschrieben hat
DL_REPEAT_S = 3600          # dasselbe Spiel höchstens einmal pro Stunde melden
CLAUDE_WAIT_S = 15          # so lange muss eine Claude-Code-Sitzung schon warten (kurze Freigaben, die sofort erledigt sind, bleiben still)
CLAUDE_REASONS = {"input needed": "Rückfrage", "dialog open": "Dialog offen", "sandbox request": "Sandbox-Freigabe",
                  "worker request": "Anfrage eines Unter-Agenten", "goal proposal": "Zielvorschlag"}
SERVICE_RE = re.compile(r"([a-z_]+)\.([a-z0-9_]+)")


def now() -> float:
    return time.time()


class HaNotifier:
    """Ruft notify.<dienst> über den Supervisor-Proxy der Home-Assistant-API auf."""

    def __init__(self, service: str, token: str | None, base: str = "http://supervisor/core/api", transport=None):
        self.service = (service or "").strip()
        self.token = token
        self.base = base.rstrip("/")
        self.transport = transport
        self.last_error: str | None = None

    @property
    def configured(self) -> bool:
        return bool(SERVICE_RE.fullmatch(self.service))

    async def send(self, title: str, message: str, tag: str | None = None, actions: list[dict] | None = None) -> tuple[bool, str]:
        m = SERVICE_RE.fullmatch(self.service)
        if not m:
            return False, "notify_service ist nicht gesetzt oder ungültig (Beispiel: notify.mobile_app_pixel_8)"
        if not self.token:
            return False, "Kein Supervisor-Token – die Home-Assistant-API ist nur im laufenden Add-on erreichbar"
        payload = {"title": title, "message": message}
        data: dict = {"tag": tag} if tag else {}
        if actions:                                   # Knöpfe als Deep-Links in die PWA (Android: action URI); Tippen auf die Meldung öffnet die PWA
            home = actions[0]["uri"].split("#")[0]
            data.update(actions=actions, url=home, clickAction=home)
        if data:
            payload["data"] = data
        try:
            async with httpx.AsyncClient(timeout=10.0, transport=self.transport) as client:
                r = await client.post(f"{self.base}/services/{m.group(1)}/{m.group(2)}", json=payload,
                                      headers={"Authorization": f"Bearer {self.token}"})
        except Exception as e:
            self.last_error = f"Home Assistant nicht erreichbar: {e.__class__.__name__}"
            return False, self.last_error
        if r.status_code >= 300:
            self.last_error = f"Home Assistant antwortete {r.status_code} (Dienst {self.service} vorhanden?)"
            return False, self.last_error
        self.last_error = None
        return True, "gesendet"


    async def set_state(self, entity_id: str, state, attributes: dict) -> bool:
        """Setzt den Zustand eines Sensors in Home Assistant (nur ``sensor.<name>``). Die Sensoren sind nicht dauerhaft: der Hub schreibt sie jede Minute neu."""
        if not re.fullmatch(r"sensor\.[a-z0-9_]{1,80}", entity_id or "") or not self.token:
            return False
        try:
            async with httpx.AsyncClient(timeout=10.0, transport=self.transport) as client:
                r = await client.post(f"{self.base}/states/{entity_id}", json={"state": state, "attributes": attributes},
                                      headers={"Authorization": f"Bearer {self.token}"})
            return r.status_code < 300
        except Exception:                                            # noqa: BLE001
            return False

    async def activate_scene(self, entity_id: str) -> tuple[bool, str]:
        """Aktiviert eine Home-Assistant-Szene (nur ``scene.<name>``, nur ``scene.turn_on``)."""
        if not re.fullmatch(r"scene\.[a-z0-9_]{1,64}", entity_id or ""):
            return False, "ungültige Szene"
        if not self.token:
            return False, "Kein Supervisor-Token – die Home-Assistant-API ist nur im laufenden Add-on erreichbar"
        try:
            async with httpx.AsyncClient(timeout=10.0, transport=self.transport) as client:
                r = await client.post(f"{self.base}/services/scene/turn_on", json={"entity_id": entity_id},
                                      headers={"Authorization": f"Bearer {self.token}"})
        except Exception as e:                                       # noqa: BLE001
            return False, f"Home Assistant nicht erreichbar: {e.__class__.__name__}"
        return (True, "") if r.status_code < 300 else (False, f"Home Assistant antwortete {r.status_code} (Szene {entity_id} vorhanden?)")


def clean_public_url(url) -> str | None:
    """Basisadresse der PWA aus der Option ``public_url`` (http/https, ohne Fragment und Schrägstrich am Ende)."""
    if not isinstance(url, str):
        return None
    url = url.strip().split("#")[0].rstrip("/")
    return url if re.fullmatch(r"https?://[^\s<>\"']{1,200}", url) else None


MAX_ACTIONS = 3                                       # Android zeigt höchstens drei Knöpfe


class Notifier:
    """Erkennt Ereignisse (Job fertig, PC online/offline, GPU zu heiß) und löst Nachrichten aus."""

    def __init__(self, opts: dict, send):
        self.base = clean_public_url(opts.get("public_url"))
        self.jobs = opts.get("notify_jobs", True) is not False
        self.pc_state = opts.get("notify_pc_state", True) is not False
        self.temp_limit = int(opts.get("notify_temp_c", 85) or 0)
        try:
            self.hang_min = max(0, min(int(opts.get("notify_hang_min", 20)), 600))
        except (TypeError, ValueError):
            self.hang_min = 20
        self.steam = opts.get("notify_steam", True) is not False
        self.claude = opts.get("notify_claude", False) is True                  # Standard aus (Phase 11.12)
        try:
            self.claude_min = max(0, min(int(opts.get("notify_claude_min", 5)), 240))
        except (TypeError, ValueError):
            self.claude_min = 5
        self.send = send                      # async (title, message, tag)
        self.game_info = None                 # async (pc, appid) -> Spiel vom Agenten (state, name, launchable) oder None; setzt main.py
        self.recs: dict[str, dict] = {}
        self._tasks: set = set()

    def _rec(self, pc: str) -> dict:
        return self.recs.setdefault(pc, {"cur": None, "since": 0.0, "announced": None, "jobs": {}, "hot_since": None,
                                          "last_hot": 0.0, "expect_off": 0.0, "hang": {}, "health": {},
                                          "dl": {"appid": None, "since": 0.0, "name": "", "notified": {}}, "claude": {}})

    def link(self, pc: str, cmd: str) -> str:
        """Deep-Link in die PWA: ``<public_url>/#do=<Befehl>&pc=<PC>``; die PWA fragt vor dem Ausführen einmal nach."""
        return f"{self.base}/#do={quote(cmd, safe=':-_.')}&pc={quote(pc, safe='-_.')}"

    def buttons(self, pc: str, items: list[tuple[str, str]]) -> list[dict] | None:
        """Knöpfe für Meldungen aus anderen Teilen des Hubs (Praxistests, Phase 12.6)."""
        return self._actions(pc, items)

    def _actions(self, pc: str, items: list[tuple[str, str]]) -> list[dict] | None:
        if not self.base:
            return None                       # ohne public_url gibt es keine Knöpfe, die Meldung bleibt ein reiner Text
        return [{"action": "URI", "title": t, "uri": self.link(pc, c)} for t, c in items[:MAX_ACTIONS]] or None

    def _fire(self, title: str, message: str, tag: str, actions: list[dict] | None = None) -> None:
        try:
            args = (title, message, tag) + ((actions,) if actions else ())
            asyncio.get_running_loop().create_task(self.send(*args))
        except RuntimeError:
            pass                              # kein Event-Loop (z. B. in Tests ohne Loop)

    def _spawn(self, coro) -> None:
        try:
            task = asyncio.get_running_loop().create_task(coro)
        except RuntimeError:
            coro.close()                      # kein Event-Loop (z. B. in Tests ohne Loop)
            return
        self._tasks.add(task)
        task.add_done_callback(self._tasks.discard)

    def _steam_check(self, pc: str, name: str, r: dict, snap: dict, t: float) -> None:
        """Merkt sich, was Steam gerade lädt. Verschwindet ein Download, der mindestens DL_MIN_S lief, fragt _steam_done beim Agenten nach."""
        st = snap.get("steam")
        if not isinstance(st, dict):
            return                            # ohne Steam-Feld nichts ändern (älterer Agent, Steam nicht gefunden)
        dl = st.get("downloading") if isinstance(st.get("downloading"), dict) else None
        cur = dl.get("appid") if dl and isinstance(dl.get("appid"), int) and 0 < dl["appid"] < 2 ** 32 else None
        d = r["dl"]
        if cur == d["appid"]:
            if dl and dl.get("name"):
                d["name"] = str(dl["name"])[:120]
            return
        prev, since, game = d["appid"], d["since"], d["name"]
        d["appid"], d["since"], d["name"] = cur, t, str(dl.get("name") or "")[:120] if cur else ""
        if prev is None or t - since < DL_MIN_S or t - d["notified"].get(prev, -DL_REPEAT_S) < DL_REPEAT_S:
            return
        d["notified"][prev] = t               # schon jetzt sperren: kein zweiter Prüfauftrag, solange dieser wartet
        self._spawn(self._steam_done(pc, name, prev, game))

    async def _steam_done(self, pc: str, name: str, appid: int, game: str) -> None:
        """Meldet „Download fertig“, wenn das Spiel jetzt installiert ist (nicht bei Pause oder Abbruch)."""
        await asyncio.sleep(DL_SETTLE_S)
        info = None
        if self.game_info:
            try:
                info = await self.game_info(pc, appid)
            except Exception:                 # noqa: BLE001 - Agent weg: dann eben keine Meldung
                info = None
        if not isinstance(info, dict) or info.get("state") != "installed":
            self._rec(pc)["dl"]["notified"].pop(appid, None)       # pausiert oder abgebrochen: später darf es noch gemeldet werden
            return
        label = str(info.get("name") or game or f"AppID {appid}")[:120]
        items = ([("Spiel starten", f"launch:{appid}")] if info.get("launchable") else []) + [("Spiele", "tab:steam")]
        self._fire("Download fertig", f"{name}: {label} ist fertig geladen.", f"pcc-{pc}-steam-{appid}", self._actions(pc, items))

    @staticmethod
    def claude_reason(waiting_for) -> str:
        """Worauf Claude Code wartet, auf Deutsch (``approve Bash`` → „Freigabe: Bash“)."""
        w = " ".join(str(waiting_for or "").split())[:80]
        if w.lower().startswith("approve "):
            return "Freigabe: " + w[8:]
        return CLAUDE_REASONS.get(w.lower(), w or "Eingabe")

    def on_claude(self, pc: str, name: str, overview: dict) -> None:
        """Claude-Code-Sitzungen (aus /api/claude): Meldung, wenn eine Sitzung nach mindestens claude_min Minuten Arbeit
        auf dich wartet (Freigabe, Rückfrage) oder fertig ist. Danach braucht es wieder claude_min Minuten Arbeit."""
        if not self.claude:
            return
        recs, t = self._rec(pc)["claude"], now()
        seen = set()
        for s in (overview or {}).get("sessions") or []:
            sid = str(s.get("id") or "")[:64] if isinstance(s, dict) else ""
            if not sid or not s.get("alive"):
                continue
            seen.add(sid)
            st = s.get("status")
            r = recs.setdefault(sid, {"busy_since": None, "wait_since": None, "told": False})
            if st == "busy":
                r["wait_since"], r["told"] = None, False
                r["busy_since"] = r["busy_since"] or t
                continue
            worked = t - r["busy_since"] if r["busy_since"] else 0
            label = str(s.get("name") or "Sitzung")[:80] + (f" ({str(s.get('project'))[:60]})" if s.get("project") and s.get("project") != s.get("name") else "")
            tag = f"pcc-{pc}-claude-{re.sub(r'[^a-z0-9]+', '-', sid.lower())[:24]}"
            actions = self._actions(pc, [("Claude", "tab:claude")])
            if st == "waiting":
                r["wait_since"] = r["wait_since"] or t
                if not r["told"] and r["busy_since"] and t - r["wait_since"] >= CLAUDE_WAIT_S and r["wait_since"] - r["busy_since"] >= self.claude_min * 60:
                    r["told"], r["busy_since"] = True, None
                    self._fire("Claude wartet auf dich", f"{name} – {label}: {self.claude_reason(s.get('waiting_for'))}", tag, actions)
                continue
            if st == "idle" and r["busy_since"] and worked >= self.claude_min * 60:
                self._fire("Claude ist fertig", f"{name} – {label}: nach {int(worked // 60)} Min. Arbeit.", tag, actions)
            r["busy_since"], r["wait_since"], r["told"] = None, None, False
        for gone in [k for k in recs if k not in seen]:
            del recs[gone]

    def sig_question(self, pc: str, name: str, studio: str | None) -> None:
        """Prompt-Inbox (Phase 12.7): Das Studio fragt zu einem übergebenen Prompt nach. Ohne den Prompt (E11); ein Tippen öffnet
        das Studio, wenn seine Adresse vom Handy aus erreichbar ist, sonst die Prompt-Inbox der PWA."""
        if not self.jobs:
            return
        actions = [{"action": "URI", "title": "Studio öffnen", "uri": studio}] if studio else []
        actions += self._actions(pc, [("Inbox", "show:inboxpanel")]) or []
        self._fire("SIG hat eine Rückfrage", f"{name}: Zu einem Prompt aus der Inbox fragt der Smart Image Generator nach. "
                   "Bitte im Studio beantworten, bis dahin wartet seine Warteschlange.", f"pcc-{pc}-sig-question", actions or None)

    def expect_power_action(self, pc: str) -> None:
        self._rec(pc)["expect_off"] = now() + EXPECT_OFF_S

    def on_status(self, pc: str, name: str, status: str) -> None:
        if not self.pc_state:
            return
        r, t = self._rec(pc), now()
        if status != r["cur"]:
            r["cur"], r["since"] = status, t
        if status not in ("online", "offline") or t - r["since"] < STABLE_S or status == r["announced"]:
            return
        first = r["announced"] is None
        r["announced"] = status
        if first:
            return                            # Zustand beim Start des Hubs nicht melden
        if status == "online":
            self._fire("PC ist online", f"{name} ist hochgefahren.", f"pcc-{pc}-state", self._actions(pc, [("Dashboard", "tab:dash")]))
        elif t >= r["expect_off"]:
            self._fire("PC ist offline", f"{name} ist nicht mehr erreichbar.", f"pcc-{pc}-state", self._actions(pc, [("Aufwecken", "wake")]))

    def on_health(self, pc: str, name: str, issues: list[dict]) -> None:
        """Meldet neue Auffälligkeiten der Gesundheitsprüfung einmal (und nach einem Tag erneut, solange sie bestehen)."""
        r, t = self._rec(pc), now()
        first = not r.get("health_seen")
        r["health_seen"] = True
        seen = {i.get("id") for i in issues if isinstance(i, dict)}
        for gone in [k for k in r["health"] if k not in seen]:
            del r["health"][gone]
        for i in issues:
            iid = i.get("id") if isinstance(i, dict) else None
            if not iid or iid in HEALTH_QUIET or t - r["health"].get(iid, -HEALTH_REPEAT_S) < HEALTH_REPEAT_S:
                continue
            r["health"][iid] = t
            if first and i.get("level") != "bad":
                continue                      # beim Start des Hubs schon bestehende Hinweise nicht melden (nur Dringendes)
            self._fire("Gesundheit: " + ("dringend" if i.get("level") == "bad" else "Hinweis"), f"{name}: {str(i.get('text', ''))[:200]}",
                       f"pcc-{pc}-health-{re.sub(r'[^a-z0-9]+', '-', str(iid).lower())[:40]}",
                       self._actions(pc, ([("Aufräumen", "cleanup")] if str(iid).startswith(("disk-full:", "disk-low:")) else []) + [("Ansehen", "part:health")]))

    def _hang_check(self, pc: str, name: str, r: dict, snap: dict, t: float) -> None:
        """Ein Job „läuft“, sein Fortschritt steht seit hang_min Minuten und die GPU ist untätig → vermutlich hängt er."""
        if self.hang_min <= 0:
            return
        util = (snap.get("gpu") or {}).get("util_pct")
        jobs = snap.get("jobs") or ([snap["job"]] if snap.get("job") else [])
        running = {}
        for j in jobs:
            if isinstance(j, dict) and j.get("job_id") and j.get("state") == "running":
                running[j["job_id"]] = j
        for jid in [k for k in r["hang"] if k not in running]:
            del r["hang"][jid]
        for jid, j in running.items():
            prog = j.get("progress")
            h = r["hang"].get(jid)
            if h is None or h["prog"] != prog:
                r["hang"][jid] = {"prog": prog, "since": t, "gpu_max": util if isinstance(util, (int, float)) else 0, "alerted": False}
                continue
            if isinstance(util, (int, float)):
                h["gpu_max"] = max(h["gpu_max"], util)
            if h["alerted"] or t - h["since"] < self.hang_min * 60:
                continue
            if h["gpu_max"] < HANG_GPU_PCT:
                h["alerted"] = True
                label = f"{j.get('tool', 'Job')}: {j.get('title') or 'ohne Titel'}"
                items = ([("Job abbrechen", f"cancel-job:{jid}")] if re.fullmatch(r"[A-Za-z0-9._:-]{1,80}", str(jid)) else []) + [("Ansehen", "part:screen")]
                self._fire("KI-Job hängt vielleicht", f"{name} – {label}: seit {int((t - h['since']) // 60)} Min. kein Fortschritt und die GPU ist untätig.",
                           f"pcc-{pc}-hang-{jid}", self._actions(pc, items))
            else:
                h["since"], h["gpu_max"] = t, util if isinstance(util, (int, float)) else 0       # GPU arbeitet noch: weiter beobachten

    def on_snapshot(self, pc: str, name: str, snap: dict) -> None:
        r, t = self._rec(pc), now()
        self._hang_check(pc, name, r, snap, t)
        if self.steam:
            self._steam_check(pc, name, r, snap, t)
        if self.jobs:
            jobs = snap.get("jobs") or ([snap["job"]] if snap.get("job") else [])
            for j in jobs:
                jid, st = j.get("job_id"), j.get("state")
                if not jid:
                    continue
                if st in ("queued", "running"):
                    r["jobs"][jid] = "active"
                elif st in ("done", "error"):
                    if r["jobs"].get(jid) == "active":
                        label = f"{j.get('tool', 'Job')}: {j.get('title') or 'ohne Titel'}"
                        if st == "done":
                            self._fire("KI-Job fertig", f"{name} – {label}", f"pcc-{pc}-job-{jid}",
                                       self._actions(pc, [("Energiesparmodus", "standby"), ("Bilder", "tab:gallery")]))
                        else:
                            self._fire("KI-Job fehlgeschlagen", f"{name} – {label}. {j.get('message') or ''}".strip(), f"pcc-{pc}-job-{jid}",
                                       self._actions(pc, [("Ansehen", "part:screen")]))
                    r["jobs"][jid] = "final"
            if len(r["jobs"]) > 200:
                r["jobs"] = dict(list(r["jobs"].items())[-100:])
        temp = (snap.get("gpu") or {}).get("temp_c")
        if self.temp_limit > 0 and temp is not None:
            if temp >= self.temp_limit:
                r["hot_since"] = r["hot_since"] or t
                if t - r["hot_since"] >= HOT_AFTER_S and t - r["last_hot"] >= HOT_COOLDOWN_S:
                    r["last_hot"] = t
                    active = next((j for j, st in r["jobs"].items() if st == "active" and re.fullmatch(r"[A-Za-z0-9._:-]{1,80}", str(j))), None)
                    items = ([("Job abbrechen", f"cancel-job:{active}")] if active else []) + [("Ansehen", "part:gpu")]
                    self._fire("GPU sehr heiß", f"{name}: {temp} °C seit über {int(t - r['hot_since'])} s (Grenze {self.temp_limit} °C).", f"pcc-{pc}-hot",
                               self._actions(pc, items))
            elif temp < self.temp_limit - HOT_HYSTERESIS:
                r["hot_since"] = None
