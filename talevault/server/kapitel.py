"""Kapitel, wie man sie liest. Gespeichert bleibt jede Antwort einzeln, mit eigenen Fassungen.

Zusammengelegt heißt nur: Der Eintrag hängt am vorigen (kapitel.angehaengt). So lässt es sich jederzeit wieder trennen,
und ein erneuter Import erkennt weiterhin jede Antwort.
"""
import json
import re


def nummern(kapitel) -> list[str]:
    """Angezeigte Nummern zu (nummer, angehaengt). Nach einem zusammengelegten Kapitel rücken die folgenden auf."""
    out, weg, vorige = [], 0, 0
    for nummer, angehaengt in kapitel:
        m = re.fullmatch(r"(\D+ )([0-9]+)", nummer)
        n = int(m[2]) if m else None
        if n is not None and n <= vorige:  # die Zählung beginnt neu, etwa in einem zweiten Teil
            weg = 0
        if angehaengt and out:
            weg += n is not None
            out.append(out[-1])
        else:
            out.append(f"{m[1]}{n - weg}" if m else nummer)
        vorige = vorige if n is None else n
    return out


def lesen(con, gid: str) -> list[dict]:
    z = con.execute("""SELECT k.id, k.nummer, k.titel, k.angehaengt, v.bloecke, v.worte, (SELECT count(*) FROM version x WHERE x.kapitel_id=k.id) AS fassungen
        FROM kapitel k JOIN version v ON v.id=k.aktuelle_version WHERE k.geschichte_id=? ORDER BY k.reihenfolge""", (gid,)).fetchall()
    out = []
    for k, nummer in zip(z, nummern([(k["nummer"], k["angehaengt"]) for k in z])):
        bl = json.loads(k["bloecke"])
        teil = {"id": k["id"], "titel": k["titel"], "worte": k["worte"], "anfang": next((b["s"] for b in bl if b["t"] == "p"), "")[:160]}
        if k["angehaengt"] and out:
            o = out[-1]
            o["bloecke"] += [{"t": "b", "id": f"naht-{k['id']}"}, *bl]
            o["worte"] += k["worte"]
            o["fassungen"] = max(o["fassungen"], k["fassungen"])
            o["teile"].append(teil)
        else:
            out.append({"id": k["id"], "nummer": nummer, "titel": k["titel"], "bloecke": bl, "worte": k["worte"], "fassungen": k["fassungen"], "teile": [teil]})
    return out
