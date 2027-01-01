"""Erneuter Import: neue Fassung eines Chats mit der gespeicherten Geschichte vergleichen, und feste Absatz-IDs weiterreichen."""
import json
import re
import secrets
from collections import Counter
from difflib import SequenceMatcher

from .kapitel import nummern

GRENZE = .5  # ab dieser Ähnlichkeit gilt ein Absatz oder Kapitel als dasselbe
_EGAL = re.compile(r"[\s*»«›‹„“”‟\"‚‘’']+")


def _norm(b: dict) -> str:
    """Anführungszeichen, Kursiv und Leerraum zählen nicht als Änderung, alles andere schon."""
    return "***" if b["t"] == "b" else _EGAL.sub(" ", b.get("s", "")).strip()


def abdruck(bloecke) -> tuple:
    return tuple(_norm(b) for b in bloecke)


def _aehnlich(a: Counter, b: Counter) -> float:
    n = max(a.total(), b.total())
    return (a & b).total() / n if n else 0


def _worte(*texte) -> Counter:
    return Counter(w for t in texte for w in re.findall(r"\w+", t.casefold()))


def mit_ids(alt: list[dict], neu: list[dict]) -> list[dict]:
    """Unveränderte Absätze behalten ihre ID, ähnliche übernehmen sie, neue bekommen eine eigene."""
    a, n, ids = abdruck(alt), abdruck(neu), {}
    for art, i1, i2, j1, j2 in SequenceMatcher(None, a, n, autojunk=False).get_opcodes():
        if art == "equal":
            ids.update({j1 + d: alt[i1 + d]["id"] for d in range(i2 - i1)})
        elif art == "replace":
            links, ab = [(i, _worte(a[i])) for i in range(i1, i2)], 0
            for j in range(j1, j2):  # Reihenfolge bleibt, deshalb nur ab dem letzten Treffer suchen
                w = _worte(n[j])
                best = max(((_aehnlich(x, w), -p) for p, (_, x) in enumerate(links) if p >= ab), default=(0, 0))
                if best[0] >= GRENZE:
                    ids[j], ab = alt[links[-best[1]][0]]["id"], -best[1] + 1
    return [{**{k: v for k, v in b.items() if k != "id"}, "id": ids.get(j) or secrets.token_hex(5)} for j, b in enumerate(neu)]


def vergleichen(con, gid: str, r: dict, genau=False) -> dict:
    """Ordnet jedes Kapitel des Exports einem gespeicherten zu: gleich, bearbeitet (nur hier geändert), geaendert oder neu.

    genau: derselbe Export wird neu aufbereitet. Dann zählt nur die aktuelle Fassung, auch eine frühere darf wiederkommen."""
    da = []
    for k in con.execute("SELECT id, nummer, angehaengt, aktuelle_version FROM kapitel WHERE geschichte_id=? ORDER BY reihenfolge", (gid,)).fetchall():
        v = con.execute("SELECT id, nr, bloecke, herkunft, sw_zeit FROM version WHERE kapitel_id=? ORDER BY nr", (k["id"],)).fetchall()
        akt = next(x for x in v if x["id"] == k["aktuelle_version"])
        bl = json.loads(akt["bloecke"])
        da.append({"id": k["id"], "nummer": (k["nummer"], k["angehaengt"]), "nr": v[-1]["nr"], "bloecke": bl, "eigen": akt["herkunft"] != "import", "jetzt": abdruck(bl),
                   "abdruecke": {abdruck(json.loads(x["bloecke"])) for x in v}, "zeiten": {x["sw_zeit"] for x in v} - {""}, "worte": _worte(*abdruck(bl))})
    paare = []
    for i, k in enumerate(r["kapitel"]):
        f = [x for x in r["aeltere"] if x["kapitel"] == i]
        zeiten, druck = {x for x in [k["info"].get("zeit"), *(x["zeit"] for x in f)] if x}, abdruck(k["bloecke"])
        w = _worte(*druck)
        for j, d in enumerate(da):
            s, z = 1 if druck in d["abdruecke"] else _aehnlich(w, d["worte"]), bool(zeiten & d["zeiten"])
            if z or s >= GRENZE:
                paare.append((s + z, -abs(i - j), i, j))
    zu, weg = {}, set()
    for _, _, i, j in sorted(paare, reverse=True):
        if i not in zu and j not in weg:
            zu[i] = da[j]
            weg.add(j)
    out, neue = [], [i for i in range(len(r["kapitel"])) if i not in zu]
    zahl = nummern([d["nummer"] for d in da] + [(r["kapitel"][i]["nummer"], 0) for i in neue])  # so heißen die Kapitel hier
    for i, k in enumerate(r["kapitel"]):
        p = {"i": i, "nummer": zahl[da.index(zu[i]) if i in zu else len(da) + neue.index(i)], "titel": k["titel"], "neu": k["bloecke"]}
        if d := zu.get(i):
            druck = abdruck(k["bloecke"])
            art = "gleich" if druck == d["jetzt"] else "geaendert" if genau or druck not in d["abdruecke"] else "bearbeitet" if d["eigen"] else "gleich"
            out.append({**p, "art": art, "zu": d["id"], **{x: d[x] for x in ("nr", "bloecke", "eigen", "abdruecke")}})
        else:
            out.append({**p, "art": "neu"})
    return {"kapitel": out, "nur_hier": len(da) - len(weg)}


def unterschied(alt, neu, genau=False) -> list[dict]:
    """Nur die Absätze, die sich unterscheiden, in Lesereihenfolge. genau: auch Anführungszeichen und Kursives zählen."""
    out, druck = [], (lambda bl: tuple(b.get("s", "***") for b in bl)) if genau else abdruck
    for art, i1, i2, j1, j2 in SequenceMatcher(None, druck(alt), druck(neu), autojunk=False).get_opcodes():
        if art != "equal":
            out.append({"alt": [b.get("s", "***") for b in alt[i1:i2]], "neu": [b.get("s", "***") for b in neu[j1:j2]]})
    return out


def anzeigen(plan: dict) -> dict:
    """Für die Vorschau. Vorgeschlagen wird, was nichts Eigenes verdrängt."""
    return {"nur_hier": plan["nur_hier"], "kapitel": [
        {**{x: p[x] for x in ("i", "nummer", "titel", "art")}, "eigen": p.get("eigen", False),
         "vorschlag": p["art"] == "neu" or (p["art"] == "geaendert" and not p["eigen"]),
         "stellen": unterschied(p["bloecke"], p["neu"]) if p["art"] == "geaendert" else [],
         "anfang": next((b["s"] for b in p["neu"] if b["t"] == "p"), "")[:200]} for p in plan["kapitel"]]}
