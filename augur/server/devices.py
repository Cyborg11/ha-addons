"""Freigegebene Geräte.

Ein Gerät erzeugt seinen Schlüssel selbst und fragt damit an. Der Server speichert nur dessen Prüfsumme und einen kurzen Code,
an dem man das Gerät in Home Assistant wiedererkennt. Abgleichen darf es erst, wenn es dort freigegeben ist.
"""
from __future__ import annotations

import hashlib
import secrets

from .store import Store, now_utc

WARTET, FREIGEGEBEN, GESPERRT = "wartet", "freigegeben", "gesperrt"
MAX_WARTEND = 20                                      # ältere Anfragen fallen heraus, das Gerät fragt dann von selbst neu an
CODE_ZEICHEN = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789"      # ohne I, O, 0 und 1, die man leicht verwechselt
COLUMNS = ("nr", "name", "code", "status", "angefragt", "zuletzt")

SCHEMA = """
CREATE TABLE IF NOT EXISTS geraete (
    nr         INTEGER PRIMARY KEY AUTOINCREMENT,
    schluessel TEXT NOT NULL UNIQUE,
    geraet     TEXT NOT NULL,
    name       TEXT NOT NULL,
    code       TEXT NOT NULL,
    status     TEXT NOT NULL,
    angefragt  TEXT NOT NULL,
    zuletzt    TEXT NOT NULL
);
"""


def _hash(key: str) -> str:
    # Der Schlüssel hat 256 zufällige Bit. Eine einfache Prüfsumme genügt, erraten lässt er sich nicht.
    return hashlib.sha256(key.encode("ascii")).hexdigest()


class Devices:
    """Nutzt Verbindung und Schloss des Ereignisspeichers. So liegt alles in einer Datei und in einer Sicherung."""

    def __init__(self, store: Store):
        self._store = store
        with store.lock:
            store.conn().executescript(SCHEMA)

    def status(self, key: str | None) -> str | None:
        """Stand des Geräts mit diesem Schlüssel, ``None`` ohne oder mit unbekanntem Schlüssel."""
        if key is None:
            return None
        with self._store.lock:
            db = self._store.conn()
            row = db.execute("SELECT nr, status, zuletzt FROM geraete WHERE schluessel = ?", (_hash(key),)).fetchone()
            if row is None:
                return None
            nr, status, zuletzt = row
            now = now_utc()
            if zuletzt[:13] != now[:13]:              # höchstens einmal je Stunde schreiben, das schont die SD-Karte
                db.execute("UPDATE geraete SET zuletzt = ? WHERE nr = ?", (now, nr))
        return status

    def request(self, key: str, geraet: str, name: str) -> dict:
        """Meldet ein Gerät an oder nennt seinen Stand. Dieselbe Anfrage darf beliebig oft kommen."""
        digest = _hash(key)
        with self._store.lock:
            db = self._store.conn()
            row = db.execute("SELECT status, code FROM geraete WHERE schluessel = ?", (digest,)).fetchone()
            if row is None:
                code = "".join(secrets.choice(CODE_ZEICHEN) for _ in range(6))
                now = now_utc()
                db.execute("BEGIN IMMEDIATE")
                try:
                    db.execute(
                        "INSERT INTO geraete (schluessel, geraet, name, code, status, angefragt, zuletzt) VALUES (?, ?, ?, ?, ?, ?, ?)",
                        (digest, geraet, name, code, WARTET, now, now),
                    )
                    db.execute(
                        "DELETE FROM geraete WHERE status = ? AND nr NOT IN (SELECT nr FROM geraete WHERE status = ? ORDER BY nr DESC LIMIT ?)",
                        (WARTET, WARTET, MAX_WARTEND),
                    )
                    db.execute("COMMIT")
                except BaseException:
                    db.execute("ROLLBACK")
                    raise
                row = (WARTET, code)
        status, code = row
        return {"status": status, "code": code if status == WARTET else None}

    def list(self) -> list[dict]:
        with self._store.lock:
            rows = self._store.conn().execute(f"SELECT {', '.join(COLUMNS)} FROM geraete ORDER BY nr").fetchall()
        return [dict(zip(COLUMNS, r)) for r in rows]

    def update(self, nr: int, status: str | None, name: str | None) -> bool:
        """Gibt ein Gerät frei, sperrt es oder benennt es um. ``False``, wenn es das Gerät nicht gibt."""
        with self._store.lock:
            cur = self._store.conn().execute(
                "UPDATE geraete SET status = COALESCE(?, status), name = COALESCE(?, name) WHERE nr = ?", (status, name, nr)
            )
        return cur.rowcount == 1
