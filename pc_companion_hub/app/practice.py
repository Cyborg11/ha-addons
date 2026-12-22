"""Practice tests (PC-Companion Phase 12.6, part B): the checks from TODO.md that only the real PC and phone can answer.

The hub keeps one mark per test and PC (works or problem, date, device, optional note). A few tests have a button that triggers
exactly that one action, e.g. "standby, then wake"; every other test links to the place in the app where it happens.
User-facing text is German like the rest of the app.
"""
from __future__ import annotations

import asyncio
import json
import os
import time
from pathlib import Path

NOTE_MAX = 200
STATES = ("ok", "problem")
GONE_TIMEOUT_S = 120        # after the standby command the agent must stop answering within this time
SETTLE_S = 15               # then give Windows time to finish suspending before the magic packet goes out
WAKE_GRACE_S = 60           # on top of the hub's wake timeout before the run counts as failed
POLL_S = 1.0

# id, title, what to do (German), agent feature it needs, where it happens in the app, optional button
TESTS: tuple[dict, ...] = (
    {"id": "standby_wake", "title": "Energiesparmodus und Aufwecken",
     "how": "Der Knopf schickt den PC in den Energiesparmodus, wartet, bis er nicht mehr antwortet, und weckt ihn per Wake-on-LAN wieder. "
            "Danach steht hier, wie lange beides gedauert hat.",
     "needs": "standby", "link": None, "button": {"kind": "standby_wake", "label": "Energiesparmodus, dann aufwecken", "pin": True}},
    {"id": "wake_launch", "title": "„Aufwecken und starten“ mit einem Spiel",
     "how": "Ist der PC aus, auf der Seite „PC ist aus“ ein Spiel antippen. Der Hub weckt den PC und startet das Spiel, sobald Steam bereit ist.",
     "needs": "steam", "link": {"tab": "steam"}, "button": None},
    {"id": "scene", "title": "Eine Szene echt ausführen",
     "how": "Unter Automatik eine Szene ausführen, z. B. „Zocken“ mit einer Home-Assistant-Szene. Alle Schritte sollten grün werden.",
     "needs": None, "link": {"tab": "auto"}, "button": None},
    {"id": "notify_buttons", "title": "Benachrichtigung mit Knopf",
     "how": "Der Knopf schickt eine Testmeldung mit „Energiesparmodus“ und „Aufwecken“. Tippe am Handy einen an: Die App öffnet sich und fragt "
            "vorher nach, mit „Abbrechen“ passiert nichts. Echt kommen die Knöpfe bei „KI-Job fertig“ und „PC ist offline“.",
     "needs": None, "link": None, "button": {"kind": "notify_buttons", "label": "Testmeldung mit Knöpfen senden", "pin": False}},
    {"id": "schedule", "title": "Zeitplan: Wecken und „Ausschalten, wenn nichts läuft“",
     "how": "Unter Automatik zwei Zeitpläne für die nächsten Minuten anlegen: „PC aufwecken“ und „PC ausschalten, wenn nichts läuft“. "
            "Ob beide liefen, steht danach im Protokoll.",
     "needs": None, "link": {"tab": "auto", "el": "sched_list"}, "button": None},
    {"id": "display", "title": "Anzeigeprofile",
     "how": "Den Monitor im Zimmer antippen und unter Anzeige nacheinander Erweitern, Duplizieren, nur PC-Bildschirm und nur zweiten Bildschirm wählen, am Ende wieder "
            "deine übliche Einstellung.",
     "needs": "display", "link": {"tab": "dash", "part": "screen", "el": "displaypanel"}, "button": None},
    {"id": "audio", "title": "Audio umschalten",
     "how": "Den Kopfhörer im Zimmer antippen, unter Ausgabe ein anderes Gerät wählen, kurz etwas abspielen und wieder zurückschalten.",
     "needs": "audio_output", "link": {"tab": "dash", "part": "audio", "el": "audiopanel"}, "button": None},
    {"id": "remote", "title": "Fernbedienung light",
     "how": "Die Tastatur im Zimmer antippen, eine Sitzung mit PIN öffnen, Text tippen und Tasten senden. Nach Ablauf endet die Sitzung von selbst.",
     "needs": "remote_input", "link": {"tab": "dash", "part": "input", "el": "remotepanel"}, "button": None},
    {"id": "pin", "title": "Sicherheits-PIN",
     "how": "Der Knopf fragt die PIN ab, ohne am PC etwas auszulösen. Genauso fragen Herunterfahren, Neustart, Energiesparmodus und "
            "„Prozess beenden“; dort zum Ausprobieren mit „Abbrechen“ aufhören.",
     "needs": None, "link": None, "button": {"kind": "pin", "label": "PIN-Abfrage ausprobieren", "pin": True}},
    {"id": "steam_update", "title": "„Update laden und danach starten“",
     "how": "Bei einem Spiel mit ausstehendem Update unter Spiele „Update laden und danach starten“ wählen. Das Spiel startet nach dem Download.",
     "needs": "steam_update", "link": {"tab": "steam"}, "button": None},
    {"id": "steam_uninstall", "title": "Spiel deinstallieren",
     "how": "Unter Spiele bei einem Spiel „Deinstallieren“ wählen. Am PC erscheint der Steam-Dialog; ohne Bestätigung dort bleibt alles, wie es ist.",
     "needs": "steam_uninstall", "link": {"tab": "steam"}, "button": None},
    {"id": "game_priority", "title": "„Spiel hat Vorrang“",
     "how": "Ein Spiel starten. Unter Bildschirm steht dann, dass das Spiel Vorrang hat, und ein neuer KI-Job wartet, bis das Spiel beendet ist.",
     "needs": "gpu_lock", "link": {"tab": "dash", "part": "screen"}, "button": None},
    {"id": "fps", "title": "FPS im Spiel",
     "how": "Ein Spiel starten und im Steam-Overlay den FPS-Zähler einschalten (Steam › Einstellungen › Im Spiel). Der Monitor "
            "im Zimmer sollte ungefähr denselben Wert zeigen; unter Bildschirm steht auch, wie viel CPU PresentMon braucht. Ein Spiel mit "
            "Anti-Cheat (Easy Anti-Cheat, BattlEye) kurz mit ausprobieren.",
     "needs": "fps", "link": {"tab": "dash", "part": "screen", "el": "fpsbox"}, "button": None},
    {"id": "always_on", "title": "Dauer-Display einen Tag",
     "how": "Ein altes Handy oder Tablet als „Dauer-Display“ koppeln (QR-Kopplung, Rechte „Dauer-Display“) und am Ladekabel einen Tag "
            "laufen lassen. Die Anzeige soll ohne Eingriff weiterlaufen: nach WLAN-Aussetzern, wenn der PC aus- und wieder angeht, "
            "und nachts gedimmt. Bleibt der Bildschirm nicht an, steht der Grund nach einem Tippen auf die Anzeige.",
     "needs": None, "link": {"tab": "system", "el": "devices"}, "button": None},
    {"id": "sig_inbox", "title": "Prompt-Inbox über Nacht",
     "how": "Bei ausgeschaltetem PC auf der Seite „PC ist aus“ einen Prompt für den Smart Image Generator ablegen. Nach dem Aufwecken "
            "gibt der Hub ihn ab, sobald das Studio läuft; der Monitor im Zimmer zeigt den Job, das Bild hängt danach unter Bilder. Fragt das Studio nach, "
            "kommt eine Meldung mit Link ins Studio.",
     "needs": "sig_send", "link": {"tab": "gallery", "el": "inbox"}, "button": None},
    {"id": "energy", "title": "Strom und Kosten plausibel",
     "how": "Auf der PC-Seite „Strom“ öffnen: Leistung und Verbrauch passen ungefähr zur Last. Dafür muss LHM laufen.",
     "needs": None, "link": {"tab": "dash", "part": "energy"}, "button": None},
    {"id": "claude", "title": "Claude-Meldungen",
     "how": "Mit notify_claude im Add-on meldet der Hub, wenn eine Claude-Code-Sitzung auf dich wartet. Der Knopf „Claude“ in der Meldung "
            "öffnet den Bereich Claude.",
     "needs": "claude_code", "link": {"tab": "claude"}, "button": None},
    {"id": "tiles_proxy", "title": "Kacheln über den Tailscale-Knoten des Hubs",
     "how": "Unter Tools zeigen Kacheln mit Tailnet-Adresse einen grünen Punkt, wenn der Dienst läuft. Das geht nur mit dem eigenen "
            "Tailscale-Knoten des Hubs (tailscale_authkey).",
     "needs": None, "link": {"tab": "tools"}, "button": None},
    {"id": "folder_upload", "title": "Ordner senden",
     "how": "Unter Dateien „Ordner wählen“ (Handy, auch in der Home-Assistant-App) oder am PC einen Ordner auf die Fläche ziehen. "
            "Unterordner kommen mit.",
     "needs": None, "link": {"tab": "files"}, "button": None},
)
BY_ID = {t["id"]: t for t in TESTS}


class PracticeError(ValueError):
    """Invalid input (-> HTTP 400) or a run that cannot start (-> HTTP 409)."""


def clean_note(v) -> str:
    if v is None:
        return ""
    if not isinstance(v, str):
        raise PracticeError("Notiz muss Text sein")
    return " ".join("".join(c if c.isprintable() else " " for c in v).split())[:NOTE_MAX]


def _clean_run(raw) -> dict | None:
    if not isinstance(raw, dict) or not isinstance(raw.get("at"), (int, float)) or not isinstance(raw.get("text"), str):
        return None
    return {"at": float(raw["at"]), "ok": raw.get("ok") is True, "text": raw["text"][:300]}


def _clean_entry(raw) -> dict | None:
    if not isinstance(raw, dict):
        return None
    entry: dict = {}
    if raw.get("state") in STATES and isinstance(raw.get("at"), (int, float)):
        note = raw.get("note")
        entry.update(state=raw["state"], at=float(raw["at"]), by=str(raw.get("by") or "")[:60],
                     note=clean_note(note) if isinstance(note, str) else "")
    run = _clean_run(raw.get("run"))
    if run:
        entry["run"] = run
    return entry or None


class PracticeStore:
    """``practice.json``: ``{"pcs": {pc_id: {test_id: {"state", "at", "by", "note", "run"}}}}``. Unknown tests and broken entries are dropped."""

    def __init__(self, path: str | Path, clock=time.time):
        self.path = Path(path)
        self.clock = clock
        self._pcs: dict[str, dict[str, dict]] = {}
        try:
            data = json.loads(self.path.read_text(encoding="utf-8"))
        except (OSError, ValueError):
            return
        pcs = data.get("pcs") if isinstance(data, dict) else None
        for pc, tests in (pcs.items() if isinstance(pcs, dict) else ()):
            if not isinstance(tests, dict):
                continue
            clean = {tid: e for tid, raw in tests.items() if tid in BY_ID and (e := _clean_entry(raw))}
            if clean:
                self._pcs[str(pc)] = clean

    def _save(self) -> None:
        self.path.parent.mkdir(parents=True, exist_ok=True)
        tmp = self.path.with_suffix(".tmp")
        tmp.write_text(json.dumps({"pcs": self._pcs}, ensure_ascii=False, indent=1), encoding="utf-8")
        os.replace(tmp, self.path)

    def entries(self, pc: str) -> dict[str, dict]:
        return {tid: dict(e) for tid, e in self._pcs.get(pc, {}).items()}

    def mark(self, pc: str, test_id: str, state: str | None, by: str, note=None) -> dict:
        """Sets "works" or "problem" with date and device; ``state=None`` clears the mark but keeps the last button run."""
        if test_id not in BY_ID:
            raise PracticeError("unbekannter Praxistest")
        if state is not None and state not in STATES:
            raise PracticeError("Zustand muss ok, problem oder leer sein")
        tests = self._pcs.setdefault(pc, {})
        entry = {k: v for k, v in tests.get(test_id, {}).items() if k == "run"}
        if state is not None:
            entry.update(state=state, at=self.clock(), by=by[:60], note=clean_note(note))
        if entry:
            tests[test_id] = entry
        else:
            tests.pop(test_id, None)
        if not tests:
            self._pcs.pop(pc, None)
        self._save()
        return dict(entry)

    def set_run(self, pc: str, test_id: str, ok: bool, text: str) -> dict:
        """Remembers the result of the test's button (the mark itself stays the user's call)."""
        run = {"at": self.clock(), "ok": bool(ok), "text": text[:300]}
        self._pcs.setdefault(pc, {}).setdefault(test_id, {})["run"] = run
        self._save()
        return run


def blocked(test: dict, *, pc_mac: bool, notify: bool, notify_buttons: bool) -> str | None:
    """Why the test's button cannot work with this setup (shown instead of the button), or None."""
    kind = (test.get("button") or {}).get("kind")
    if kind == "standby_wake" and not pc_mac:
        return "Ohne MAC-Adresse (pc_mac) könnte der Hub den PC danach nicht wecken."
    if kind == "notify_buttons":
        if not notify:
            return "Kein Benachrichtigungsdienst eingerichtet (notify_service)."
        if not notify_buttons:
            return "Ohne public_url haben Meldungen keine Knöpfe. Trag im Add-on die Adresse ein, unter der du den Hub am Handy öffnest."
    return None


def public_tests(entries: dict[str, dict], features: list[str], **setup) -> list[dict]:
    """The catalogue for the app: each test with its mark, last button run, and whether this agent can do it at all."""
    known = set(features)
    out = []
    for t in TESTS:
        missing = bool(known) and t["needs"] is not None and t["needs"] not in known     # no features while the PC is off: don't guess
        out.append({"id": t["id"], "title": t["title"], "how": t["how"], "link": t["link"], "button": t["button"],
                    "blocked": blocked(t, **setup), "available": not missing,
                    "why": f"Der Agent meldet die Funktion „{t['needs']}“ nicht." if missing else None,
                    "mark": {k: v for k, v in entries.get(t["id"], {}).items() if k != "run"} or None,
                    "run": entries.get(t["id"], {}).get("run")})
    return out


def active_jobs(snapshot: dict | None) -> bool:
    snap = snapshot or {}
    jobs = snap.get("jobs") or ([snap["job"]] if snap.get("job") else [])
    return any(isinstance(j, dict) and j.get("state") in ("queued", "running") for j in jobs)


class _Fail(Exception):
    pass


class StandbyWake:
    """Standby, then wake: sends the PC to standby, waits until the agent is gone, sends the magic packet and times both halves.

    Progress lives in ``hub.practice_run`` and reaches the app with the normal status messages, also on the offline and waking pages.
    """

    LABEL = "Energiesparmodus, dann aufwecken"

    def __init__(self, send_wake, expect_power_action, sleep=asyncio.sleep, clock=time.time):
        self.send_wake, self.expect_power_action, self.sleep, self.clock = send_wake, expect_power_action, sleep, clock

    @staticmethod
    def running(hub) -> bool:
        return bool(hub.practice_run and hub.practice_run["state"] == "running")

    def start(self, hub) -> dict:
        if self.running(hub):
            raise PracticeError("Auf diesem PC läuft schon ein Praxistest")
        hub.practice_run = {"test": "standby_wake", "label": self.LABEL, "state": "running", "phase": "standby",
                            "text": "Schicke den PC in den Energiesparmodus …", "started": self.clock(), "ended": None}
        return hub.practice_run

    async def _phase(self, hub, phase: str, text: str) -> None:
        hub.practice_run.update(phase=phase, text=text)
        await hub.broadcast()

    async def run(self, hub) -> tuple[bool, str]:
        run = hub.practice_run
        try:
            code, data = await hub.agent_action("standby", None)
            if code != 200:
                raise _Fail("Der Agent hat den Energiesparmodus nicht ausgeführt: " + str((data or {}).get("detail") or f"Fehler {code}")[:160])
            self.expect_power_action(hub.pc_id)
            t0 = self.clock()
            await self._phase(hub, "gone", "Warte, bis der PC nicht mehr antwortet …")
            while hub.status == "online":
                if self.clock() - t0 > GONE_TIMEOUT_S:
                    raise _Fail(f"Der PC antwortet nach {GONE_TIMEOUT_S} s noch. Der Energiesparmodus hat nicht gegriffen "
                                "(z. B. ein Programm verhindert ihn).")
                await self.sleep(POLL_S)
            gone = round(self.clock() - t0)
            await self._phase(hub, "settle", f"Der PC ist nach {gone} s weg. Gleich kommt das Magic Packet …")
            await self.sleep(SETTLE_S)
            try:
                self.send_wake(hub)
            except Exception as e:                                       # noqa: BLE001 - e.g. HTTPException from send_wake
                raise _Fail("Aufwecken fehlgeschlagen: " + str(getattr(e, "detail", None) or e.__class__.__name__)
                            + ". Weck den PC am Gerät selbst.")
            t1 = self.clock()
            limit = hub.wake_timeout + WAKE_GRACE_S
            await self._phase(hub, "wake", "Magic Packet gesendet, warte auf den Agenten …")
            while hub.status != "online":
                if self.clock() - t1 > limit:
                    raise _Fail(f"Der PC hat sich {limit} s nach dem Magic Packet nicht gemeldet. Weck ihn am Gerät und prüf Wake-on-LAN "
                                "im Selbsttest und in den Energieoptionen der Netzwerkkarte.")
                await self.sleep(POLL_S)
            back = round(self.clock() - t1)
            ok, text = True, f"Der PC war nach {gone} s im Energiesparmodus und {back} s nach dem Magic Packet wieder online."
        except _Fail as e:
            ok, text = False, str(e)
        except Exception as e:                                           # noqa: BLE001 - a practice run must never take the hub down
            ok, text = False, f"Unerwarteter Fehler: {e.__class__.__name__}"
        run.update(state="ok" if ok else "error", phase="done", text=text, ended=self.clock())
        await hub.broadcast()
        return ok, text
