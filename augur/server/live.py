"""Live-Tisch: verteilt neue Ereignisse einer Partie sofort und lässt Mitspieler mit einer Karte mitmachen.

Beschrieben in docs/sync-api.md (Repo Cyborg11/Augur). Auch hier gilt: Der Server liest den ``inhalt`` eines Ereignisses nie.
"""
from __future__ import annotations

import asyncio
import hashlib
import json
import secrets
import time
from collections import deque
from collections.abc import Callable
from dataclasses import dataclass, field
from datetime import datetime, timedelta, timezone

import anyio
from fastapi import WebSocket, WebSocketDisconnect
from fastapi.concurrency import run_in_threadpool

from .store import Store, now_utc

MITSPIELEN, ZUSCHAUEN = "mitspielen", "zuschauen"
GILT = timedelta(hours=24)
MAX_KARTEN = 20                   # je Partie, die ältesten fallen heraus
MAX_VERBINDUNGEN = 40             # je Partie
MAX_NACHRICHT = 4 * 1024          # Zeichen einer Nachricht vom Gerät
MAX_JE_MINUTE = 60                # Nachrichten je Verbindung
BEGRUESSUNG_S = 10
NACHSEHEN_S = 60                  # so oft prüft eine ruhige Verbindung, ob sie noch darf
ZU_VIEL, KEIN_ZUGANG, UNLESBAR = 1013, 4401, 4400

SCHEMA = """
CREATE TABLE IF NOT EXISTS karten (
    nr         INTEGER PRIMARY KEY AUTOINCREMENT,
    pruefsumme TEXT NOT NULL UNIQUE,
    partie     TEXT NOT NULL,
    art        TEXT NOT NULL,
    spieler    TEXT NOT NULL,
    bis        TEXT NOT NULL
);
"""


def _hash(karte: str) -> str:
    # 128 zufällige Bit, erraten lässt sich das nicht. Eine einfache Prüfsumme genügt.
    return hashlib.sha256(karte.encode("utf-8", "replace")).hexdigest()


class Karten:
    """Zugang für Mitspieler: gilt für eine Partie und einen Tag. Gespeichert wird nur die Prüfsumme."""

    def __init__(self, store: Store):
        self._store = store
        with store.lock:
            store.conn().executescript(SCHEMA)

    def neu(self, partie: str, spieler: str) -> dict:
        """Zwei neue Karten. ``spieler`` ist JSON-Text der App und geht unverändert an die Mitspieler."""
        bis = (datetime.now(timezone.utc) + GILT).isoformat(timespec="milliseconds").replace("+00:00", "Z")
        karten = {art: secrets.token_urlsafe(16) for art in (MITSPIELEN, ZUSCHAUEN)}
        with self._store.lock:
            db = self._store.conn()
            db.execute("BEGIN IMMEDIATE")
            try:
                db.execute("DELETE FROM karten WHERE bis < ?", (now_utc(),))
                db.executemany(
                    "INSERT INTO karten (pruefsumme, partie, art, spieler, bis) VALUES (?, ?, ?, ?, ?)",
                    [(_hash(k), partie, art, spieler, bis) for art, k in karten.items()],
                )
                db.execute(
                    "DELETE FROM karten WHERE partie = ? AND nr NOT IN (SELECT nr FROM karten WHERE partie = ? ORDER BY nr DESC LIMIT ?)",
                    (partie, partie, MAX_KARTEN),
                )
                db.execute("COMMIT")
            except BaseException:
                db.execute("ROLLBACK")
                raise
        return {**karten, "bis": bis}

    def pruefe(self, karte: str, partie: str) -> tuple[str, str] | None:
        """(Art, Spieler als JSON-Text) einer gültigen Karte für genau diese Partie."""
        with self._store.lock:
            return self._store.conn().execute(
                "SELECT art, spieler FROM karten WHERE pruefsumme = ? AND partie = ? AND bis >= ?", (_hash(karte), partie, now_utc())
            ).fetchone()

    def schliesse(self, partie: str) -> None:
        with self._store.lock:
            self._store.conn().execute("DELETE FROM karten WHERE partie = ?", (partie,))


@dataclass(eq=False)
class Verbindung:
    ws: WebSocket
    partie: str
    marke: int
    darf: Callable[[], bool]                          # prüft laufend, ob der Zugang noch gilt
    erste: dict = field(default_factory=dict)         # Felder, die nur die erste Nachricht trägt
    mitspieler: bool = False                          # darf Ansagen senden und sagen, wer er ist
    ich: str | None = None
    antworten: deque = field(default_factory=deque)
    geweckt: asyncio.Event = field(default_factory=asyncio.Event)
    da_neu: bool = True


class Live:
    """Alle offenen Verbindungen. Sämtliche Methoden laufen in der Ereignisschleife, deshalb braucht es hier kein Schloss."""

    def __init__(self, store: Store, nimm_an: Callable[[object, str], dict]):
        self._store = store
        self._nimm_an = nimm_an                       # prüft das Ereignis eines Mitspielers, wirft ValueError mit dem Grund
        self._offen: dict[str, set[Verbindung]] = {}

    def melde(self, partien) -> None:
        """Weckt alle, die eine dieser Partien sehen."""
        for partie in partien:
            for v in self._offen.get(partie, ()):
                v.geweckt.set()

    def _da(self, partie: str) -> list[str]:
        return sorted({v.ich for v in self._offen.get(partie, ()) if v.ich})

    def _melde_da(self, partie: str) -> None:
        for v in self._offen.get(partie, ()):
            v.da_neu = True
            v.geweckt.set()

    async def begruessung(self, ws: WebSocket) -> dict | None:
        """Nimmt die Verbindung an und liest die erste Nachricht. ``None``, wenn sie ausbleibt oder unlesbar ist."""
        await ws.accept()
        try:
            with anyio.fail_after(BEGRUESSUNG_S):
                hallo = _lies(await ws.receive_text())
            since = hallo.get("since")
            if since is not None and (not isinstance(since, int) or isinstance(since, bool) or not 0 <= since < 2**63):
                raise ValueError("since ist keine Marke")
            return hallo
        except (TimeoutError, ValueError, KeyError):
            await _schliesse(ws, UNLESBAR)
        except WebSocketDisconnect:
            pass
        return None

    async def lehne_ab(self, ws: WebSocket) -> None:
        await _schliesse(ws, KEIN_ZUGANG)

    async def bediene(self, v: Verbindung) -> None:
        """Läuft, solange die Verbindung steht. Nur ``_sende`` schreibt, so kommen sich zwei Nachrichten nie in die Quere."""
        tisch = self._offen.setdefault(v.partie, set())
        if len(tisch) >= MAX_VERBINDUNGEN:
            await _schliesse(v.ws, ZU_VIEL)
            return
        tisch.add(v)
        code: int | None = None

        async def lauf(teil) -> None:
            nonlocal code
            try:
                code = await teil(v)
            except (WebSocketDisconnect, RuntimeError):       # Gerät ist weg, während noch etwas zu senden war
                pass
            gruppe.cancel_scope.cancel()

        try:
            async with anyio.create_task_group() as gruppe:
                gruppe.start_soon(lauf, self._sende)
                gruppe.start_soon(lauf, self._empfange)
        finally:
            tisch.discard(v)
            if not tisch and self._offen.get(v.partie) is tisch:
                del self._offen[v.partie]
            if v.ich:
                self._melde_da(v.partie)
        if code:
            await _schliesse(v.ws, code)

    async def _sende(self, v: Verbindung) -> int:
        erste: dict | None = v.erste
        while True:
            v.geweckt.clear()
            if not await run_in_threadpool(v.darf):
                return KEIN_ZUGANG
            while v.antworten:
                await _schreibe(v.ws, v.antworten.popleft())
            zeilen, weitere = await run_in_threadpool(self._store.since, v.marke, 500, v.partie)
            nachricht: dict = {}
            if zeilen or erste is not None:
                for z in zeilen:
                    z["inhalt"] = json.loads(z["inhalt"])
                v.marke = zeilen[-1]["seq"] if zeilen else v.marke
                nachricht = {**(erste or {}), "ereignisse": zeilen, "marke": v.marke}
                erste = None
            if v.da_neu:
                v.da_neu = False
                nachricht["da"] = self._da(v.partie)
            if nachricht:
                await _schreibe(v.ws, nachricht)
            if weitere:
                continue
            with anyio.move_on_after(NACHSEHEN_S):
                await v.geweckt.wait()

    async def _empfange(self, v: Verbindung) -> int | None:
        zuletzt: deque[float] = deque(maxlen=MAX_JE_MINUTE)
        while True:
            try:
                nachricht = _lies(await v.ws.receive_text())
            except WebSocketDisconnect:
                return None
            except (ValueError, KeyError):
                return UNLESBAR
            jetzt = time.monotonic()
            if len(zuletzt) == MAX_JE_MINUTE and jetzt - zuletzt[0] < 60:
                return UNLESBAR
            zuletzt.append(jetzt)
            if not v.mitspieler:
                continue                              # Zuschauer und freigegebene Geräte haben hier nichts zu sagen
            if "ich" in nachricht:
                ich = nachricht["ich"]
                v.ich = ich if isinstance(ich, str) and len(ich) <= 64 else None
                self._melde_da(v.partie)
            if "ereignis" in nachricht:
                await self._trage_ein(v, nachricht["ereignis"])

    async def _trage_ein(self, v: Verbindung, roh: object) -> None:
        kennung = roh.get("id") if isinstance(roh, dict) and isinstance(roh.get("id"), str) else None
        try:
            zeile = self._nimm_an(roh, v.partie)
            if not await run_in_threadpool(v.darf):
                raise ValueError("Die Karte gilt nicht mehr")
            await run_in_threadpool(self._store.add, [zeile])
        except ValueError as exc:
            v.antworten.append({"abgelehnt": kennung, "detail": str(exc)})
            v.geweckt.set()
            return
        v.antworten.append({"angenommen": kennung})
        self.melde([v.partie])


def _lies(text: str) -> dict:
    if len(text) > MAX_NACHRICHT:
        raise ValueError("Nachricht zu groß")
    try:
        daten = json.loads(text)
    except RecursionError:
        raise ValueError("Nachricht zu tief verschachtelt") from None
    if not isinstance(daten, dict):
        raise ValueError("Nachricht ist kein Objekt")
    return daten


async def _schreibe(ws: WebSocket, nachricht: dict) -> None:
    await ws.send_text(json.dumps(nachricht, ensure_ascii=False, separators=(",", ":")))


async def _schliesse(ws: WebSocket, code: int) -> None:
    try:
        await ws.close(code)
    except RuntimeError:                              # schon geschlossen
        pass
