"""Jede Geschichte zusätzlich als lesbare Markdown-Datei, damit alles auch ohne die App nutzbar bleibt.

/data/geschichten/<Profil-ID>/<Titel> [<ID>].md
"""
import json
import logging
import os
import re

from .db import datenordner

log = logging.getLogger("talevault")


def _dateien(gid: str):
    return [p for p in (datenordner() / "geschichten").glob("*/*.md") if p.name.endswith(f"[{gid}].md")]


def dateiname(titel: str) -> str:
    return re.sub(r'[\x00-\x1f<>:"/\\|?*\s]+', " ", titel).strip(" .")[:60].strip() or "Ohne Titel"


def markdown(con, g) -> str:
    teile = [f"# {g['titel']}"]
    for k in con.execute("SELECT k.nummer, k.titel, v.bloecke FROM kapitel k JOIN version v ON v.id=k.aktuelle_version WHERE k.geschichte_id=? "
                         "ORDER BY k.reihenfolge", (g["id"],)):
        teile.append("## " + (": ".join(x for x in (k["nummer"], k["titel"]) if x) or "Kapitel"))
        teile += ["***" if b["t"] == "b" else b["s"] for b in json.loads(k["bloecke"])]
    return "\n\n".join(teile) + "\n"


def schreiben(con, gid: str):
    """Die Datenbank ist maßgeblich. Klappt die Datei nicht, bleibt die Änderung trotzdem gültig."""
    try:
        g = con.execute("SELECT id, titel, besitzer FROM geschichte WHERE id=?", (gid,)).fetchone()
        if not g:
            return
        ordner = datenordner() / "geschichten" / str(g["besitzer"])
        ordner.mkdir(parents=True, exist_ok=True)
        ziel, neu = ordner / f"{dateiname(g['titel'])} [{gid}].md", ordner / f".{gid}.neu"
        neu.write_text(markdown(con, g), "utf-8")
        os.replace(neu, ziel)
        for p in _dateien(gid):
            if p != ziel:
                p.unlink()
    except OSError as e:
        log.error("Markdown-Datei nicht geschrieben: %s, %s", gid, type(e).__name__)


def entfernen(gid: str):
    try:
        for p in _dateien(gid):
            p.unlink()
    except OSError as e:
        log.error("Markdown-Datei nicht entfernt: %s, %s", gid, type(e).__name__)
