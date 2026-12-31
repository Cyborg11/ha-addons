"""SQLite-Datenbank. Vor jeder Schemaänderung entsteht eine Kopie, die TaleVault nie selbst löscht."""
import os
import sqlite3
import time
from contextlib import contextmanager
from pathlib import Path

SCHEMA = [
    """
    CREATE TABLE profil (
      id INTEGER PRIMARY KEY, name TEXT NOT NULL UNIQUE COLLATE NOCASE, pin_hash TEXT NOT NULL,
      sperre_min INTEGER NOT NULL DEFAULT 10, anfuehrung TEXT NOT NULL DEFAULT '»',
      fehlversuche INTEGER NOT NULL DEFAULT 0, wartet_bis INTEGER NOT NULL DEFAULT 0, angelegt INTEGER NOT NULL);
    CREATE TABLE geraet (
      id TEXT PRIMARY KEY, profil_id INTEGER NOT NULL REFERENCES profil(id), token_hash TEXT NOT NULL UNIQUE, bezeichnung TEXT NOT NULL,
      angelegt INTEGER NOT NULL, zuletzt_gesehen INTEGER NOT NULL, beruehrt INTEGER NOT NULL,
      gesperrt INTEGER NOT NULL DEFAULT 0, abgemeldet INTEGER);
    CREATE TABLE geschichte (
      id TEXT PRIMARY KEY, titel TEXT NOT NULL, besitzer INTEGER NOT NULL REFERENCES profil(id),
      sichtbarkeit TEXT NOT NULL DEFAULT 'privat' CHECK (sichtbarkeit IN ('privat','lesen','schreiben')),
      status TEXT NOT NULL DEFAULT 'offen' CHECK (status IN ('offen','fertig')),
      reihe TEXT NOT NULL DEFAULT '', band INTEGER, bewertung INTEGER, tags TEXT NOT NULL DEFAULT '[]', klappentext TEXT NOT NULL DEFAULT '',
      stand INTEGER NOT NULL DEFAULT 1, angelegt INTEGER NOT NULL, geaendert INTEGER NOT NULL, papierkorb INTEGER);
    CREATE INDEX geschichte_besitzer ON geschichte(besitzer);
    CREATE TABLE kapitel (
      id TEXT PRIMARY KEY, geschichte_id TEXT NOT NULL REFERENCES geschichte(id) ON DELETE CASCADE, reihenfolge INTEGER NOT NULL,
      nummer TEXT NOT NULL, titel TEXT NOT NULL, aktuelle_version TEXT NOT NULL);
    CREATE INDEX kapitel_geschichte ON kapitel(geschichte_id, reihenfolge);
    CREATE TABLE version (
      id TEXT PRIMARY KEY, kapitel_id TEXT NOT NULL REFERENCES kapitel(id) ON DELETE CASCADE, nr INTEGER NOT NULL, bloecke TEXT NOT NULL,
      suchtext TEXT NOT NULL, worte INTEGER NOT NULL, herkunft TEXT NOT NULL, profil_id INTEGER NOT NULL REFERENCES profil(id),
      zeit INTEGER NOT NULL, sw_zeit TEXT NOT NULL DEFAULT '', anweisung TEXT NOT NULL DEFAULT '', modell TEXT NOT NULL DEFAULT '',
      persoenlichkeit TEXT NOT NULL DEFAULT '', UNIQUE (kapitel_id, nr));
    CREATE TABLE zusammenfassung (
      geschichte_id TEXT PRIMARY KEY REFERENCES geschichte(id) ON DELETE CASCADE, text TEXT NOT NULL, herkunft TEXT NOT NULL, stand INTEGER NOT NULL);
    CREATE TABLE rohtext (
      id TEXT PRIMARY KEY, geschichte_id TEXT NOT NULL REFERENCES geschichte(id) ON DELETE CASCADE, original TEXT NOT NULL, hash TEXT NOT NULL,
      sw_titel TEXT NOT NULL DEFAULT '', sw_erstellt TEXT NOT NULL DEFAULT '', zeit INTEGER NOT NULL);
    CREATE INDEX rohtext_hash ON rohtext(hash);
    CREATE INDEX rohtext_geschichte ON rohtext(geschichte_id);
    """,
]


def datenordner() -> Path:
    return Path(os.environ.get("TALEVAULT_DATA", "/data"))


def verbinden() -> sqlite3.Connection:
    # Jede Anfrage hat ihre eigene Verbindung. FastAPI reicht sie zwischen Threads weiter, nutzt sie aber nie gleichzeitig.
    con = sqlite3.connect(datenordner() / "talevault.db", isolation_level=None, timeout=10, check_same_thread=False)
    con.row_factory = sqlite3.Row
    con.execute("PRAGMA foreign_keys=ON")
    con.execute("PRAGMA secure_delete=ON")  # Geleertes soll nicht in der Datei stehen bleiben
    return con


@contextmanager
def transaktion(con):
    con.execute("BEGIN IMMEDIATE")
    try:
        yield con
    except BaseException:
        con.execute("ROLLBACK")
        raise
    con.execute("COMMIT")


def einrichten():
    ordner = datenordner()
    ordner.mkdir(parents=True, exist_ok=True)
    con = verbinden()
    try:
        con.execute("PRAGMA journal_mode=WAL")
        stand = con.execute("PRAGMA user_version").fetchone()[0]
        if stand > len(SCHEMA):
            raise RuntimeError("Die Datenbank stammt von einer neueren Version")
        if 0 < stand < len(SCHEMA):
            kopien = ordner / "db-kopien"
            kopien.mkdir(exist_ok=True)
            ziel = sqlite3.connect(kopien / f"schema{stand}-{time.strftime('%Y%m%d-%H%M%S')}.db")
            try:
                con.backup(ziel)
            finally:
                ziel.close()
        for nr, sql in enumerate(SCHEMA[stand:], stand + 1):
            con.executescript(f"BEGIN;{sql};PRAGMA user_version={nr};COMMIT;")
    finally:
        con.close()
