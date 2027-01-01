"""Text bearbeiten und Fassungen. Jede Änderung ist eine neue Fassung des Kapitels, keine alte verschwindet.

Verglichen wird die Stelle, nicht das ganze Kapitel: Ändern zwei Personen verschiedene Absätze, gilt beides. Beim selben Absatz
wird nichts überschrieben, dann entscheidet ein Mensch zwischen beiden Fassungen (KONZEPT 3.5).
"""
import json
from typing import Annotated, Literal

from fastapi import Depends
from pydantic import Field, StringConstraints

from . import ablage
from .abgleich import unterschied
from .anmeldung import fehler, ich, jetzt, verbindung
from .api import Eingabe, api, sichtbar, version_anlegen
from .db import transaktion

BRUCH = "***"
BlockId = Annotated[str, StringConstraints(pattern=r"^[\w-]{1,40}$")]


class Absatz(Eingabe):
    id: BlockId
    t: Literal["p", "b"] = "p"
    s: Annotated[str, StringConstraints(max_length=100_000)] = ""


class Textaenderung(Eingabe):
    kennung: Annotated[str, StringConstraints(pattern=r"^[0-9a-f]{16,40}$")]
    block: BlockId
    vorher: Annotated[str, StringConstraints(max_length=100_000)]  # worauf die Änderung beruht
    neu: Annotated[list[Absatz], Field(max_length=300)]            # leer: Absatz löschen
    zeit: Annotated[int, Field(ge=0, le=2**53)] = 0
    profil: int | None = None


def _text(b: dict) -> str:
    return b.get("s", "") if b["t"] == "p" else BRUCH


def _fassung(con, k, bloecke, pid, kennung=""):
    """Neue aktuelle Fassung eines Kapitels, von Hand."""
    nr = con.execute("SELECT max(nr) FROM version WHERE kapitel_id=?", (k["id"],)).fetchone()[0] + 1
    vid = version_anlegen(con, k["id"], nr, k["titel"], bloecke, pid, jetzt(), {}, "hand")
    if kennung:
        con.execute("UPDATE version SET kennung=? WHERE id=?", (kennung, vid))
    con.execute("UPDATE kapitel SET aktuelle_version=? WHERE id=?", (vid, k["id"]))
    con.execute("UPDATE geschichte SET stand=stand+1, geaendert=? WHERE id=?", (jetzt(), k["geschichte_id"]))


def _stand(con, gid) -> dict:
    return {"stand": con.execute("SELECT stand FROM geschichte WHERE id=?", (gid,)).fetchone()[0]}


@api.post("/geschichten/{gid}/text")
def text_aendern(gid: str, e: Textaenderung, g=Depends(ich), con=Depends(verbindung)):
    if e.profil not in (None, g["profil_id"]):
        raise fehler(409, "profil")
    neu = []
    for a in e.neu:
        s = " ".join(a.s.split())
        if a.t == "p" and not s:
            raise fehler(422, "eingabe")
        neu.append({"t": "p", "s": s, "id": a.id} if a.t == "p" else {"t": "b", "id": a.id})
    if len({b["id"] for b in neu}) != len(neu):
        raise fehler(422, "eingabe")
    with transaktion(con):
        sichtbar(con, g, gid, schreiben=True)
        if con.execute("SELECT 1 FROM version v JOIN kapitel k ON k.id=v.kapitel_id WHERE v.kennung=? AND k.geschichte_id=?", (e.kennung, gid)).fetchone():
            return _stand(con, gid)  # kam schon an, nur die Bestätigung ging verloren
        kapitel = con.execute("SELECT k.*, v.bloecke FROM kapitel k JOIN version v ON v.id=k.aktuelle_version WHERE k.geschichte_id=?", (gid,)).fetchall()
        vergeben, k, bl, i = set(), None, [], None
        for z in kapitel:
            b = json.loads(z["bloecke"])
            vergeben.update(x["id"] for x in b)
            if (n := next((n for n, x in enumerate(b) if x["id"] == e.block), None)) is not None:
                k, bl, i = z, b, n
        if k is None:
            if con.execute("SELECT 1 FROM version v JOIN kapitel k ON k.id=v.kapitel_id WHERE k.geschichte_id=? AND instr(v.bloecke, ?)>0",
                           (gid, json.dumps(e.block))).fetchone():
                raise fehler(409, "konflikt", jetzt=None)
            raise fehler(404, "stelle")
        if _text(bl[i]) != e.vorher:
            raise fehler(409, "konflikt", jetzt=_text(bl[i]))
        if any(b["id"] in vergeben - {e.block} for b in neu):
            raise fehler(422, "eingabe")
        fertig = [*bl[:i], *neu, *bl[i + 1:]]
        if not any(b["t"] == "p" for b in fertig):
            raise fehler(422, "eingabe")  # ein Kapitel ohne Text gibt es nicht
        if fertig != bl:
            _fassung(con, k, fertig, g["profil_id"], e.kennung)
    ablage.schreiben(con, gid)
    return _stand(con, gid)


def _kapitel(con, gid, kid):
    if not (k := con.execute("SELECT * FROM kapitel WHERE id=? AND geschichte_id=?", (kid, gid)).fetchone()):
        raise fehler(404, "geschichte")
    return k


@api.get("/geschichten/{gid}/kapitel/{kid}/fassungen")
def fassungen(gid: str, kid: str, g=Depends(ich), con=Depends(verbindung)):
    """Alle Fassungen, die neueste zuerst, jede mit dem Unterschied zur vorigen."""
    sichtbar(con, g, gid)
    k, out, vor = _kapitel(con, gid, kid), [], None
    for v in con.execute("SELECT * FROM version WHERE kapitel_id=? ORDER BY nr", (kid,)):
        bl = json.loads(v["bloecke"])
        out.append({"nr": v["nr"], "herkunft": v["herkunft"], "von": v["profil_id"], "zeit": v["zeit"], "worte": v["worte"],
                    "aktuell": v["id"] == k["aktuelle_version"], "stellen": unterschied(vor, bl, genau=True) if vor else []})
        vor = bl
    return out[::-1]


def _nummer(con, kid, nr):
    if not (v := con.execute("SELECT * FROM version WHERE kapitel_id=? AND nr=?", (kid, nr)).fetchone()):
        raise fehler(404, "geschichte")
    return v


@api.get("/geschichten/{gid}/kapitel/{kid}/fassungen/{nr}")
def fassung(gid: str, kid: str, nr: int, g=Depends(ich), con=Depends(verbindung)):
    sichtbar(con, g, gid)
    _kapitel(con, gid, kid)
    return {"nr": nr, "bloecke": json.loads(_nummer(con, kid, nr)["bloecke"])}


class Zurueck(Eingabe):
    stand: int


@api.post("/geschichten/{gid}/kapitel/{kid}/fassungen/{nr}/zurueck")
def zurueck(gid: str, kid: str, nr: int, e: Zurueck, g=Depends(ich), con=Depends(verbindung)):
    """Holt eine frühere Fassung zurück, als neue. So bleibt auch die bisherige im Verlauf."""
    with transaktion(con):
        z = sichtbar(con, g, gid, schreiben=True)
        if z["stand"] != e.stand:
            raise fehler(409, "veraltet")
        k, v = _kapitel(con, gid, kid), _nummer(con, kid, nr)
        if v["id"] != k["aktuelle_version"]:
            _fassung(con, k, json.loads(v["bloecke"]), g["profil_id"])
    ablage.schreiben(con, gid)
    return _stand(con, gid)
