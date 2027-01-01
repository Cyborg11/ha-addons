"""Lesestand und Markierungen. Beides gehört einem Profil und hängt an festen Absatz-IDs.

Jede Meldung trägt die Zeit, zu der sie am Gerät entstand. Die jüngste gewinnt, deshalb darf sie verspätet oder doppelt ankommen.
"""
import json
import time
from itertools import groupby

from .format import worte


def _jetzt() -> int:
    return int(time.time() * 1000)


def _klar(b: dict) -> str:
    return b.get("s", "").replace("*", "")


def finden(con, gid: str, block: str):
    """(Kapitel, Blöcke) der Fassung, in der dieser Absatz steht: zuerst die aktuelle, sonst eine ältere.

    Eine offline geschriebene Notiz darf nicht verloren gehen, nur weil der Absatz inzwischen anders aussieht."""
    for v in con.execute("""SELECT v.kapitel_id, v.bloecke FROM version v JOIN kapitel k ON k.id=v.kapitel_id WHERE k.geschichte_id=? AND instr(v.bloecke, ?)>0
            ORDER BY v.id=k.aktuelle_version DESC, v.nr DESC""", (gid, block)):
        bl = json.loads(v["bloecke"])
        if any(b["id"] == block for b in bl):
            return v["kapitel_id"], bl
    return None, []


def lesestand_setzen(con, pid: int, gid: str, block: str, zeichen: int, zeit: int, ende: bool) -> bool:
    kid, bl = finden(con, gid, block)
    if not kid:
        return False
    i = next(i for i, b in enumerate(bl) if b["id"] == block)
    davor = sum(len(worte(_klar(b))) for b in bl[:i]) + len(worte(_klar(bl[i])[:zeichen]))
    con.execute("""INSERT INTO lesestand (profil_id, geschichte_id, kapitel_id, block_id, zeichen, worte_davor, ende, zeit) VALUES (?,?,?,?,?,?,?,?)
        ON CONFLICT (profil_id, geschichte_id) DO UPDATE SET kapitel_id=excluded.kapitel_id, block_id=excluded.block_id, zeichen=excluded.zeichen,
        worte_davor=excluded.worte_davor, ende=excluded.ende, zeit=excluded.zeit WHERE excluded.zeit>=lesestand.zeit""",
                (pid, gid, kid, block, zeichen, davor, ende, min(zeit, _jetzt())))  # eine falsch gehende Uhr soll spätere Meldungen nicht aussperren
    return True


def lesestand(con, pid: int, gid: str):
    z = con.execute("SELECT * FROM lesestand WHERE profil_id=? AND geschichte_id=?", (pid, gid)).fetchone()
    if not z:
        return None
    bl = json.loads(con.execute("SELECT v.bloecke FROM kapitel k JOIN version v ON v.id=k.aktuelle_version WHERE k.id=?", (z["kapitel_id"],)).fetchone()[0])
    block, zeichen = z["block_id"], z["zeichen"]
    if not any(b["id"] == block for b in bl):  # der Absatz ist weg: dieselbe Stelle im Kapitel, nach Wörtern gezählt
        rest, zeichen = z["worte_davor"], 0
        for b in (b for b in bl if b["t"] == "p"):
            block = b["id"]
            rest -= len(worte(_klar(b)))
            if rest < 0:
                break
    return {"block": block, "zeichen": zeichen, "ende": bool(z["ende"]), "zeit": z["zeit"]}


def gelesen(con, pid: int, gid: str | None = None) -> dict:
    """Je Geschichte: im wievielten angezeigten Kapitel das Profil steht und welcher Anteil davon gelesen ist. rest: Wörter bis zum Ende."""
    zeilen = con.execute(f"""SELECT l.geschichte_id AS gid, l.kapitel_id, l.worte_davor, l.ende, k.id, k.angehaengt, v.worte FROM lesestand l
        JOIN kapitel k ON k.geschichte_id=l.geschichte_id JOIN version v ON v.id=k.aktuelle_version
        WHERE l.profil_id=? {'AND l.geschichte_id=?' if gid else ''} ORDER BY l.geschichte_id, k.reihenfolge""", (pid, gid) if gid else (pid,)).fetchall()
    out = {}
    for g, teile in groupby(zeilen, lambda z: z["gid"]):
        kapitel = []  # zusammengelegte Kapitel sind hier wie beim Lesen eins
        for z in teile:
            if z["angehaengt"] and kapitel:
                kapitel[-1].append(z)
            else:
                kapitel.append([z])
        for i, k in enumerate(kapitel):
            if (n := next((n for n, z in enumerate(k) if z["id"] == z["kapitel_id"]), None)) is not None:
                hier = sum(z["worte"] for z in k[:n]) + (k[n]["worte"] if k[n]["ende"] else min(k[n]["worte_davor"], k[n]["worte"]))
                out[g] = {"kapitel": i, "anteil": round(hier / (sum(z["worte"] for z in k) or 1), 4),
                          "rest": sum(z["worte"] for x in kapitel[i:] for z in x) - hier}
    return out


def marke_setzen(con, pid: int, gid: str, block: str, art: str, zeichen: int, notiz: str, zeit: int, weg: bool) -> bool:
    bl = finden(con, gid, block)[1]
    if not bl:
        return False
    stelle = "" if weg else _klar(next(b for b in bl if b["id"] == block))[:160]
    # Gelöschtes bleibt als leerer Eintrag stehen, sonst holte eine verspätete Meldung es zurück.
    con.execute("""INSERT INTO markierung (profil_id, geschichte_id, block_id, art, zeichen, notiz, stelle, zeit, weg) VALUES (?,?,?,?,?,?,?,?,?)
        ON CONFLICT (profil_id, geschichte_id, block_id, art) DO UPDATE SET zeichen=excluded.zeichen, notiz=excluded.notiz, stelle=excluded.stelle,
        zeit=excluded.zeit, weg=excluded.weg WHERE excluded.zeit>=markierung.zeit""",
                (pid, gid, block, art, zeichen, "" if weg else notiz, stelle, min(zeit, _jetzt()), weg))
    return True


def marken(con, pid: int, gid: str) -> list[dict]:
    return [dict(z) for z in con.execute("""SELECT block_id AS block, art, zeichen, notiz, stelle, zeit FROM markierung
        WHERE profil_id=? AND geschichte_id=? AND weg=0 ORDER BY zeit, rowid""", (pid, gid))]
