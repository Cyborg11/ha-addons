"""SQLite-Datenbank. Vor jeder Schemaänderung entsteht eine Kopie, die TaleVault nie selbst löscht."""
import logging
import os
import shutil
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
    # 2: Sicherung, Export, erneuter Import, Sammelimport
    """
    ALTER TABLE geschichte ADD COLUMN aus TEXT NOT NULL DEFAULT '';
    ALTER TABLE rohtext ADD COLUMN optionen TEXT NOT NULL DEFAULT '{}';
    ALTER TABLE rohtext ADD COLUMN sw_geaendert TEXT NOT NULL DEFAULT '';
    CREATE TABLE merker (name TEXT PRIMARY KEY, wert TEXT NOT NULL);
    CREATE TABLE eingang (
      id TEXT PRIMARY KEY, profil_id INTEGER NOT NULL REFERENCES profil(id), art TEXT NOT NULL CHECK (art IN ('text','export')),
      inhalt TEXT NOT NULL, hash TEXT NOT NULL, titel TEXT NOT NULL, sw_titel TEXT NOT NULL, sw_erstellt TEXT NOT NULL, aus TEXT NOT NULL,
      kapitel INTEGER NOT NULL, worte INTEGER NOT NULL, fragen TEXT NOT NULL, zeit INTEGER NOT NULL, UNIQUE (profil_id, hash));
    """,
    # 3: Kapitel zusammenlegen
    """
    ALTER TABLE kapitel ADD COLUMN angehaengt INTEGER NOT NULL DEFAULT 0;
    """,
    # 4: Lesen. zeit in Millisekunden, so wie das Gerät sie meldet
    """
    ALTER TABLE profil ADD COLUMN lesen TEXT NOT NULL DEFAULT '{}';
    CREATE TABLE lesestand (
      profil_id INTEGER NOT NULL REFERENCES profil(id), geschichte_id TEXT NOT NULL REFERENCES geschichte(id) ON DELETE CASCADE,
      kapitel_id TEXT NOT NULL REFERENCES kapitel(id) ON DELETE CASCADE, block_id TEXT NOT NULL, zeichen INTEGER NOT NULL DEFAULT 0,
      worte_davor INTEGER NOT NULL, ende INTEGER NOT NULL DEFAULT 0, zeit INTEGER NOT NULL, PRIMARY KEY (profil_id, geschichte_id));
    CREATE TABLE markierung (
      profil_id INTEGER NOT NULL REFERENCES profil(id), geschichte_id TEXT NOT NULL REFERENCES geschichte(id) ON DELETE CASCADE,
      block_id TEXT NOT NULL, art TEXT NOT NULL CHECK (art IN ('markierung','lesezeichen')), zeichen INTEGER NOT NULL DEFAULT 0,
      notiz TEXT NOT NULL DEFAULT '', stelle TEXT NOT NULL DEFAULT '', zeit INTEGER NOT NULL, weg INTEGER NOT NULL DEFAULT 0,
      PRIMARY KEY (profil_id, geschichte_id, block_id, art));
    """,
    # 5: Bearbeiten. Die Kennung vergibt das Gerät, damit eine doppelt zugestellte Änderung nur einmal zählt
    """
    ALTER TABLE version ADD COLUMN kennung TEXT NOT NULL DEFAULT '';
    CREATE UNIQUE INDEX version_kennung ON version(kennung) WHERE kennung<>'';
    """,
]
KOPIE = "sicherung/bestand.db"  # heißt anders als die laufende Datei, denn Home Assistant schließt nach Dateinamen aus

log = logging.getLogger("talevault")


def datenordner() -> Path:
    return Path(os.environ.get("TALEVAULT_DATA", "/data"))


def verbinden(pfad: Path | None = None) -> sqlite3.Connection:
    # Jede Anfrage hat ihre eigene Verbindung. FastAPI reicht sie zwischen Threads weiter, nutzt sie aber nie gleichzeitig.
    con = sqlite3.connect(pfad or datenordner() / "talevault.db", isolation_level=None, timeout=10, check_same_thread=False)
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


def merker(con, name: str) -> str:
    z = con.execute("SELECT wert FROM merker WHERE name=?", (name,)).fetchone()
    return z[0] if z else ""


def merke(con, name: str, wert):
    con.execute("INSERT INTO merker VALUES (?,?) ON CONFLICT (name) DO UPDATE SET wert=excluded.wert", (name, str(wert)))


def schema_anpassen(con, vorher=lambda stand: None):
    stand = con.execute("PRAGMA user_version").fetchone()[0]
    if stand > len(SCHEMA):
        raise RuntimeError("Die Datenbank stammt von einer neueren Version")
    if 0 < stand < len(SCHEMA):
        vorher(stand)
    for nr, sql in enumerate(SCHEMA[stand:], stand + 1):
        con.executescript(f"BEGIN;{sql};PRAGMA user_version={nr};COMMIT;")


def heil(con) -> bool:
    return con.execute("PRAGMA quick_check").fetchone()[0] == "ok"


def kopieren() -> bool:
    """Saubere Kopie der laufenden Datenbank für die Sicherung. Die alte Kopie wird erst ersetzt, wenn die neue geprüft ist."""
    if not (datenordner() / "talevault.db").exists():
        return False
    ziel = datenordner() / KOPIE
    ziel.parent.mkdir(exist_ok=True)
    neu = ziel.with_name(f"neu-{os.getpid()}.db")
    neu.unlink(missing_ok=True)
    try:
        von, nach = verbinden(), verbinden(neu)
        try:
            von.backup(nach)
            nach.execute("PRAGMA journal_mode=DELETE")  # eine einzige Datei, ohne -wal daneben
            merke(nach, "kopie_zeit", int(time.time()))
            if not heil(nach):
                raise RuntimeError("Kopie ist beschädigt")
        finally:
            von.close()
            nach.close()
        os.replace(neu, ziel)
    finally:
        neu.unlink(missing_ok=True)
    return True


def _kopie_uebernehmen(ordner: Path):
    """Start ohne Datenbank, aber mit Kopie: So sieht ein zurückgespieltes Add-on aus."""
    db, kopie = ordner / "talevault.db", ordner / KOPIE
    if db.exists() or not kopie.exists():
        if not db.exists() and any((ordner / "geschichten").glob("*/*.md")):
            log.error("Es gibt Geschichten als Dateien, aber weder Datenbank noch Sicherungskopie. TaleVault beginnt leer, die Dateien bleiben liegen")
        return
    for p in ordner.glob("talevault.db-*"):  # Reste einer anderen Datenbank würden die Kopie beschädigen
        p.rename(p.with_name(f"alt-{int(time.time())}-{p.name}"))
    neu = ordner / "talevault.db.neu"
    shutil.copyfile(kopie, neu)
    con = verbinden(neu)
    try:
        if not heil(con):
            raise RuntimeError("Die Sicherungskopie ist beschädigt")
        merke(con, "uebernommen", merker(con, "kopie_zeit") or int(kopie.stat().st_mtime))
    finally:
        con.close()
    os.replace(neu, db)
    log.warning("Keine Datenbank gefunden, Sicherungskopie übernommen")


def einrichten():
    ordner = datenordner()
    ordner.mkdir(parents=True, exist_ok=True)
    # Reste eines harten Abbruchs: angefangene Kopien und halb Hochgeladenes. Beides hat TaleVault selbst angelegt.
    for p in [*(ordner / "sicherung").glob("neu-*.db*"), *(ordner / "talevault.db-eingang").glob("tmp*")]:
        p.unlink(missing_ok=True)
    _kopie_uebernehmen(ordner)
    con = verbinden()

    def vorher(stand):
        kopien = ordner / "db-kopien"
        kopien.mkdir(exist_ok=True)
        ziel = sqlite3.connect(kopien / f"schema{stand}-{time.strftime('%Y%m%d-%H%M%S')}.db")
        try:
            con.backup(ziel)
        finally:
            ziel.close()
    try:
        con.execute("PRAGMA journal_mode=WAL")
        schema_anpassen(con, vorher)
    finally:
        con.close()
