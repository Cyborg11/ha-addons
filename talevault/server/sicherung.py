"""Sicherung über Home Assistant.

`python3 -m server.sicherung` ist backup_pre im Add-on: Es legt eine saubere Kopie der Datenbank an, die laufende Datei bleibt draußen.
Endet es mit einem Fehler, bricht Home Assistant die Sicherung ab, statt eine alte Kopie als neue auszugeben.
"""
import json
import logging
import os
import sys
import time
import urllib.request
from datetime import datetime

from fastapi import Depends

from . import db
from .anmeldung import ich, jetzt, verbindung
from .api import api

log = logging.getLogger("talevault")
FRIST = 3 * 86400
_cache = {"zeit": 0.0, "stand": None}


def _frage(pfad: str) -> dict:
    q = urllib.request.Request("http://supervisor" + pfad, headers={"Authorization": "Bearer " + os.environ["SUPERVISOR_TOKEN"]})
    with urllib.request.urlopen(q, timeout=10) as r:
        return json.load(r)["data"]


def auswerten(backups: list[dict], slug: str) -> tuple[int, int]:
    """Zeit der jüngsten Sicherung mit TaleVault auf dem NAS und der jüngsten überhaupt. Orte ohne Namen liegen auf dem Pi selbst."""
    nas = alle = 0
    for b in backups:
        if slug not in (b.get("content") or {}).get("addons", []):
            continue
        t = int(datetime.fromisoformat(b["date"]).timestamp())
        alle = max(alle, t)
        if any(o and not str(o).startswith(".") for o in b.get("locations") or [b.get("location")]):
            nas = max(nas, t)
    return nas, alle


def _abfragen():
    if _cache["stand"] is None or time.monotonic() - _cache["zeit"] > 600:
        try:
            stand = auswerten(_frage("/backups/info")["backups"], _frage("/addons/self/info")["slug"])
        except Exception as e:
            log.error("Sicherungen nicht abfragbar: %s", type(e).__name__)
            return None
        _cache.update(zeit=time.monotonic(), stand=stand)
    return _cache["stand"]


@api.get("/sicherung")
def sicherung(g=Depends(ich), con=Depends(verbindung)):
    moeglich = "SUPERVISOR_TOKEN" in os.environ
    stand = _abfragen() if moeglich else None
    letzte = int(db.merker(con, "sicherung") or 0)
    if stand and stand[0] > letzte:  # gemerkt, weil Home Assistant alte Sicherungen entfernt und das NAS auch einmal fehlt
        letzte = stand[0]
        db.merke(con, "sicherung", letzte)
    seit = letzte or con.execute("SELECT min(angelegt) FROM profil").fetchone()[0]
    return {"moeglich": moeglich, "abfrage": stand is not None, "letzte": letzte, "nur_pi": bool(stand and stand[1] > letzte),
            "warnung": moeglich and jetzt() - seit > FRIST, "tage": (jetzt() - seit) // 86400, "uebernommen": int(db.merker(con, "uebernommen") or 0)}


@api.post("/sicherung/gesehen")
def gesehen(g=Depends(ich), con=Depends(verbindung)):
    db.merke(con, "uebernommen", 0)
    return {}


if __name__ == "__main__":
    try:
        print("Sicherungskopie geschrieben" if db.kopieren() else "Noch keine Datenbank, nichts zu kopieren")
    except Exception as e:
        print("Sicherungskopie nicht geschrieben:", type(e).__name__)
        sys.exit(1)
