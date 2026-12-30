"""Ereignisliste in SQLite.

Der Speicher kennt nur den Umschlag eines Ereignisses. ``inhalt`` ist für ihn ein Text, den er unverändert zurückgibt.
"""
from __future__ import annotations

import sqlite3
import threading
from collections.abc import Iterable, Mapping
from datetime import datetime, timezone
from pathlib import Path

SCHEMA = """
CREATE TABLE IF NOT EXISTS ereignisse (
    seq       INTEGER PRIMARY KEY AUTOINCREMENT,
    id        TEXT NOT NULL UNIQUE,
    partie    TEXT,
    geraet    TEXT NOT NULL,
    zeit      TEXT NOT NULL,
    art       TEXT NOT NULL,
    inhalt    TEXT NOT NULL,
    empfangen TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS ereignisse_partie ON ereignisse (partie, seq);
"""
COLUMNS = ("seq", "empfangen", "id", "partie", "geraet", "zeit", "art", "inhalt")


def now_utc() -> str:
    """Zeitpunkt im Format des Felds ``zeit``: ISO 8601 in UTC mit Millisekunden."""
    return datetime.now(timezone.utc).isoformat(timespec="milliseconds").replace("+00:00", "Z")


class Store:
    """Eine Verbindung, ein Schloss. Die Datenmenge ist klein, und so entsteht die Marke ``seq`` in einer klaren Reihenfolge."""

    def __init__(self, path: Path):
        path.parent.mkdir(parents=True, exist_ok=True)
        self.path = path
        self.lock = threading.Lock()
        self._db: sqlite3.Connection | None = sqlite3.connect(path, check_same_thread=False, isolation_level=None)
        self._db.execute("PRAGMA journal_mode=WAL")
        # FULL: Ein Ereignis, das der Server bestätigt hat, übersteht auch einen Stromausfall. Das Gerät sendet es nicht noch einmal.
        self._db.execute("PRAGMA synchronous=FULL")
        self._db.executescript(SCHEMA)

    def conn(self) -> sqlite3.Connection:
        if self._db is None:
            raise RuntimeError("Speicher ist geschlossen")
        return self._db

    def add(self, events: Iterable[Mapping[str, object]]) -> tuple[int, int, int]:
        """Speichert einen Stapel in seiner Reihenfolge. Gibt (neu, bekannt, höchste Marke) zurück.

        Ganz oder gar nicht: Schlägt ein Eintrag fehl, bleibt die Tabelle unverändert. Eine bekannte ``id`` wird übersprungen,
        auch wenn sie im selben Stapel zweimal vorkommt oder mit anderem Inhalt kommt.
        """
        neu = bekannt = 0
        with self.lock:
            db = self.conn()
            empfangen = now_utc()
            db.execute("BEGIN IMMEDIATE")
            try:
                for e in events:
                    # Erst nachsehen, dann einfügen: So verbraucht eine bekannte id keine Marke und seq bleibt lückenlos.
                    if db.execute("SELECT 1 FROM ereignisse WHERE id = ?", (e["id"],)).fetchone():
                        bekannt += 1
                        continue
                    db.execute(
                        "INSERT INTO ereignisse (id, partie, geraet, zeit, art, inhalt, empfangen) VALUES (?, ?, ?, ?, ?, ?, ?)",
                        (e["id"], e["partie"], e["geraet"], e["zeit"], e["art"], e["inhalt"], empfangen),
                    )
                    neu += 1
                marke = db.execute("SELECT COALESCE(MAX(seq), 0) FROM ereignisse").fetchone()[0]
                db.execute("COMMIT")
            except BaseException:
                db.execute("ROLLBACK")
                raise
        return neu, bekannt, marke

    def since(self, since: int, limit: int, partie: str | None = None) -> tuple[list[dict], bool]:
        """Ereignisse mit ``seq > since``, aufsteigend, höchstens ``limit``, auf Wunsch nur die einer Partie.
        Der zweite Wert sagt, ob danach noch welche folgen."""
        nur, werte = ("", ()) if partie is None else (" AND partie = ?", (partie,))
        with self.lock:
            rows = self.conn().execute(
                f"SELECT {', '.join(COLUMNS)} FROM ereignisse WHERE seq > ?{nur} ORDER BY seq LIMIT ?", (since, *werte, limit + 1)
            ).fetchall()
        more = len(rows) > limit
        return [dict(zip(COLUMNS, row)) for row in rows[:limit]], more

    def export(self) -> list[tuple]:
        """Alle Ereignisse in ihrer Reihenfolge, ohne die Felder, die nur auf diesem Server gelten (``seq``, ``empfangen``)."""
        with self.lock:
            return self.conn().execute("SELECT id, partie, geraet, zeit, art, inhalt FROM ereignisse ORDER BY seq").fetchall()

    def marke(self) -> int:
        """Höchste Marke, 0 ohne Ereignisse."""
        with self.lock:
            return self.conn().execute("SELECT COALESCE(MAX(seq), 0) FROM ereignisse").fetchone()[0]

    def count(self) -> int:
        with self.lock:
            return self.conn().execute("SELECT COUNT(*) FROM ereignisse").fetchone()[0]

    def close(self) -> None:
        with self.lock:
            if self._db is not None:
                self._db.close()
                self._db = None
