"""Schnittstelle für die PWA. Alles unter /api, Antworten nur als JSON."""
import hashlib
import json
import secrets
from typing import Annotated, Literal

from fastapi import APIRouter, Depends, Request, Response
from pydantic import BaseModel, ConfigDict, Field, StringConstraints

from . import ablage
from .anmeldung import (COOKIE, FARBEN, Einrichtung, fehler, geraet_oeffnen, geraet_zu, ich, ist_gesperrt, jetzt, pin_hash, pin_pruefen,
                        verbindung)
from .db import transaktion
from .format import format as formatieren
from .format import worte

api = APIRouter(prefix="/api")

# Einzige Stelle, die festlegt, wer eine Geschichte sieht. :ich ist die Profil-ID.
SICHTBAR = "g.papierkorb IS NULL AND (g.besitzer=:ich OR g.sichtbarkeit<>'privat')"

Kurz = Annotated[str, StringConstraints(strip_whitespace=True, max_length=200)]
Titel = Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=200)]
Pin = Annotated[str, StringConstraints(pattern=r"^[0-9]{4}$")]
Anfuehrung = Literal["»", "„"]


class Eingabe(BaseModel):
    model_config = ConfigDict(extra="forbid")


def neue_id() -> str:
    return secrets.token_hex(8)


def sichtbar(con, g, gid: str, schreiben=False, besitzer=False):
    """Geschichte, wenn dieses Profil sie sehen darf. Sonst 404, damit nicht einmal ihre Existenz bekannt wird."""
    z = con.execute(f"SELECT g.* FROM geschichte g WHERE g.id=:id AND {SICHTBAR}", {"id": gid, "ich": g["profil_id"]}).fetchone()
    if not z:
        raise fehler(404, "geschichte")
    meine = z["besitzer"] == g["profil_id"]
    if not meine and (besitzer or (schreiben and z["sichtbarkeit"] != "schreiben")):
        raise fehler(403, "nur_lesen")
    return z


def im_papierkorb(con, g, gid: str):
    z = con.execute("SELECT * FROM geschichte WHERE id=? AND besitzer=? AND papierkorb IS NOT NULL", (gid, g["profil_id"])).fetchone()
    if not z:
        raise fehler(404, "geschichte")
    return z


# --- Anmeldung

def _bezeichnung(request: Request) -> str:
    ua = request.headers.get("user-agent", "")
    art = next((n for s, n in (("Android", "Android"), ("iPhone", "iPhone"), ("iPad", "iPad"), ("Windows", "Windows"), ("Mac OS", "Mac"),
                               ("Linux", "Linux")) if s in ua), "Gerät")
    prog = next((n for s, n in (("Edg/", "Edge"), ("SamsungBrowser", "Samsung Internet"), ("Firefox/", "Firefox"), ("Chrome/", "Chrome"),
                                ("Safari/", "Safari")) if s in ua), "Browser")
    return f"{art}, {prog}"


@api.get("/start")
def start(request: Request, con=Depends(verbindung)):
    g = geraet_zu(con, request)
    profile = [{"id": p["id"], "name": p["name"], "farbe": i} for i, p in enumerate(con.execute("SELECT id, name FROM profil ORDER BY id"))]
    return {"profile": profile, "platz": len(profile) < FARBEN, "ich": g["profil_id"] if g else None, "gesperrt": not g or ist_gesperrt(g)}


class NeuesProfil(Eingabe):
    code: Annotated[str, StringConstraints(strip_whitespace=True, to_upper=True, max_length=20)]
    name: Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=30)]
    pin: Pin


@api.post("/profil")
def profil_anlegen(e: NeuesProfil, request: Request, response: Response, con=Depends(verbindung)):
    if not Einrichtung.code or not secrets.compare_digest(e.code.encode(), Einrichtung.code.encode()):
        raise fehler(403, "code")
    h = pin_hash(e.pin)
    with transaktion(con):
        namen = [p["name"].casefold() for p in con.execute("SELECT name FROM profil")]
        if len(namen) >= FARBEN:
            raise fehler(409, "voll")
        if e.name.casefold() in namen:
            raise fehler(409, "name")
        pid = con.execute("INSERT INTO profil (name, pin_hash, angelegt) VALUES (?,?,?)", (e.name, h, jetzt())).lastrowid
    if len(namen) + 1 >= FARBEN:
        Einrichtung.code = ""
    geraet_oeffnen(con, request, response, pid, _bezeichnung(request))
    return {"id": pid}


class Anmeldung(Eingabe):
    profil: int
    pin: Pin


@api.post("/anmelden")
def anmelden(e: Anmeldung, request: Request, response: Response, con=Depends(verbindung)):
    pin_pruefen(con, e.profil, e.pin)
    geraet_oeffnen(con, request, response, e.profil, _bezeichnung(request))
    return {"id": e.profil}


@api.post("/sperren")
def sperren(request: Request, con=Depends(verbindung)):
    if g := geraet_zu(con, request):
        con.execute("UPDATE geraet SET gesperrt=1 WHERE id=?", (g["id"],))
    return {}


@api.post("/beruehrt")
def beruehrt(g=Depends(ich), con=Depends(verbindung)):
    """Meldet eine echte Berührung. Nur das hier schiebt die Sperre hinaus, Abfragen im Hintergrund zählen nicht."""
    con.execute("UPDATE geraet SET beruehrt=? WHERE id=?", (jetzt(), g["id"]))
    return {}


@api.get("/ich")
def einstellungen(g=Depends(ich), con=Depends(verbindung)):
    p = con.execute("SELECT id, name, sperre_min, anfuehrung FROM profil WHERE id=?", (g["profil_id"],)).fetchone()
    geraete = con.execute("SELECT id, bezeichnung, angelegt, zuletzt_gesehen FROM geraet WHERE profil_id=? AND abgemeldet IS NULL "
                          "ORDER BY zuletzt_gesehen DESC", (g["profil_id"],))
    return {**dict(p), "geraete": [{**dict(x), "dieses": x["id"] == g["id"]} for x in geraete]}


class Einstellungen(Eingabe):
    sperre_min: Annotated[int, Field(ge=0, le=240)] | None = None
    anfuehrung: Anfuehrung | None = None


@api.patch("/ich")
def einstellungen_aendern(e: Einstellungen, g=Depends(ich), con=Depends(verbindung)):
    for k, v in e.model_dump(exclude_none=True).items():
        con.execute(f"UPDATE profil SET {k}=? WHERE id=?", (v, g["profil_id"]))
    return {}


class PinWechsel(Eingabe):
    alt: Pin
    neu: Pin


@api.post("/pin")
def pin_aendern(e: PinWechsel, g=Depends(ich), con=Depends(verbindung)):
    pin_pruefen(con, g["profil_id"], e.alt)
    con.execute("UPDATE profil SET pin_hash=? WHERE id=?", (pin_hash(e.neu), g["profil_id"]))
    return {}


@api.post("/geraete/{gid}/abmelden")
def abmelden(gid: str, response: Response, g=Depends(ich), con=Depends(verbindung)):
    n = con.execute("UPDATE geraet SET abgemeldet=? WHERE id=? AND profil_id=? AND abgemeldet IS NULL", (jetzt(), gid, g["profil_id"])).rowcount
    if not n:
        raise fehler(404, "geraet")
    if gid == g["id"]:
        response.delete_cookie(COOKIE, path="/", secure=True, httponly=True, samesite="lax")
    return {}


# --- Bibliothek

LISTE = """SELECT g.*, count(k.id) AS kapitel, coalesce(sum(v.worte),0) AS worte FROM geschichte g
  LEFT JOIN kapitel k ON k.geschichte_id=g.id LEFT JOIN version v ON v.id=k.aktuelle_version WHERE {} GROUP BY g.id"""


def _karte(z, ich_id: int) -> dict:
    d = {k: z[k] for k in ("id", "titel", "besitzer", "sichtbarkeit", "status", "reihe", "band", "bewertung", "klappentext", "stand",
                           "angelegt", "geaendert", "papierkorb", "kapitel", "worte")}
    return {**d, "tags": json.loads(z["tags"]), "meine": z["besitzer"] == ich_id}


@api.get("/geschichten")
def geschichten(g=Depends(ich), con=Depends(verbindung)):
    return [_karte(z, g["profil_id"]) for z in con.execute(LISTE.format(SICHTBAR) + " ORDER BY g.geaendert DESC, g.id", {"ich": g["profil_id"]})]


@api.get("/geschichten/{gid}")
def geschichte(gid: str, g=Depends(ich), con=Depends(verbindung)):
    sichtbar(con, g, gid)
    z = con.execute(LISTE.format(f"g.id=:id AND {SICHTBAR}"), {"id": gid, "ich": g["profil_id"]}).fetchone()
    if not z:
        raise fehler(404, "geschichte")
    kap = con.execute("SELECT k.id, k.nummer, k.titel, v.bloecke, v.worte, (SELECT count(*) FROM version x WHERE x.kapitel_id=k.id) AS fassungen "
                      "FROM kapitel k JOIN version v ON v.id=k.aktuelle_version WHERE k.geschichte_id=? ORDER BY k.reihenfolge", (gid,))
    zf = con.execute("SELECT text FROM zusammenfassung WHERE geschichte_id=?", (gid,)).fetchone()
    return {**_karte(z, g["profil_id"]), "zusammenfassung": zf["text"] if zf else "",
            "text": [{**dict(k), "bloecke": json.loads(k["bloecke"])} for k in kap]}


class Angaben(Eingabe):
    stand: int
    titel: Titel | None = None
    status: Literal["offen", "fertig"] | None = None
    reihe: Kurz | None = None
    band: Annotated[int, Field(ge=1, le=999)] | None = None
    bewertung: Annotated[int, Field(ge=1, le=5)] | None = None
    tags: Annotated[list[Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=40)]], Field(max_length=20)] | None = None
    klappentext: Annotated[str, StringConstraints(strip_whitespace=True, max_length=4000)] | None = None


def _aendern(con, g, gid, stand, felder: dict, **recht):
    """Ändert nur, wenn die Änderung auf dem aktuellen Stand beruht (KONZEPT 3.5)."""
    with transaktion(con):
        z = sichtbar(con, g, gid, **recht)
        if z["stand"] != stand:
            raise fehler(409, "veraltet")
        satz = ", ".join(f"{k}=:{k}" for k in felder)
        con.execute(f"UPDATE geschichte SET {satz}, stand=stand+1, geaendert=:zeit WHERE id=:id", {**felder, "zeit": jetzt(), "id": gid})
    ablage.schreiben(con, gid)
    return geschichte(gid, g, con)


@api.patch("/geschichten/{gid}")
def angaben_aendern(gid: str, e: Angaben, g=Depends(ich), con=Depends(verbindung)):
    felder = e.model_dump(exclude_unset=True, exclude={"stand"})
    if any(v is None and k not in ("band", "bewertung") for k, v in felder.items()):
        raise fehler(422, "eingabe")
    if "tags" in felder:
        felder["tags"] = json.dumps(list(dict.fromkeys(felder["tags"])), ensure_ascii=False)
    if not felder:
        return geschichte(gid, g, con)
    return _aendern(con, g, gid, e.stand, felder, schreiben=True)


class Teilen(Eingabe):
    stand: int
    sichtbarkeit: Literal["privat", "lesen", "schreiben"]


@api.post("/geschichten/{gid}/teilen")
def teilen(gid: str, e: Teilen, g=Depends(ich), con=Depends(verbindung)):
    return _aendern(con, g, gid, e.stand, {"sichtbarkeit": e.sichtbarkeit}, besitzer=True)


@api.post("/geschichten/{gid}/papierkorb")
def wegwerfen(gid: str, g=Depends(ich), con=Depends(verbindung)):
    with transaktion(con):
        sichtbar(con, g, gid, besitzer=True)
        con.execute("UPDATE geschichte SET papierkorb=?, stand=stand+1 WHERE id=?", (jetzt(), gid))
    return {}


@api.get("/papierkorb")
def papierkorb(g=Depends(ich), con=Depends(verbindung)):
    return [_karte(z, g["profil_id"]) for z in con.execute(
        LISTE.format("g.besitzer=:ich AND g.papierkorb IS NOT NULL") + " ORDER BY g.papierkorb DESC", {"ich": g["profil_id"]})]


@api.post("/papierkorb/{gid}/zurueckholen")
def zurueckholen(gid: str, g=Depends(ich), con=Depends(verbindung)):
    with transaktion(con):
        im_papierkorb(con, g, gid)
        con.execute("UPDATE geschichte SET papierkorb=NULL, stand=stand+1 WHERE id=?", (gid,))
    return {}


@api.delete("/papierkorb/{gid}")
def endgueltig(gid: str, g=Depends(ich), con=Depends(verbindung)):
    """Nur aus dem Papierkorb, nur durch den Besitzer, nur einzeln und von Hand."""
    with transaktion(con):
        im_papierkorb(con, g, gid)
        con.execute("DELETE FROM geschichte WHERE id=?", (gid,))
    ablage.entfernen(gid)
    return {}


class Suche(Eingabe):
    text: Annotated[str, StringConstraints(strip_whitespace=True, min_length=2, max_length=100)]


@api.post("/suche")
def suche(e: Suche, g=Depends(ich), con=Depends(verbindung)):
    """Suche im Volltext. Der Begriff steht im Rumpf der Anfrage, nie in der Adresse."""
    q = e.text.casefold()
    zeilen = con.execute(f"""SELECT g.id, k.nummer, k.titel, v.bloecke FROM geschichte g JOIN kapitel k ON k.geschichte_id=g.id
        JOIN version v ON v.id=k.aktuelle_version WHERE {SICHTBAR} AND instr(v.suchtext, :q)>0 ORDER BY g.geaendert DESC, k.reihenfolge LIMIT 60""",
                         {"ich": g["profil_id"], "q": q}).fetchall()
    treffer = []
    for z in zeilen:
        s = next((s for b in json.loads(z["bloecke"]) if q in (s := _ohne_kursiv(b.get("s", ""))).casefold()), "")
        i = s.casefold().find(q)
        von, bis = max(0, i - 50), i + len(q) + 70
        treffer.append({"id": z["id"], "kapitel": z["titel"] or z["nummer"],
                        "stelle": ("… " if von else "") + s[von:bis].strip() + (" …" if bis < len(s) else "")})
    return treffer


# --- Import

def _ohne_kursiv(s: str) -> str:
    return s.replace("*", "")


class Import(Eingabe):
    text: Annotated[str, StringConstraints(min_length=1, max_length=5_000_000)]
    anfuehrung: Anfuehrung = "»"
    teile: Literal["kapitel", "szene"] = "kapitel"
    behalten: list[str] = []
    wahl: dict[str, Literal["stelle", "ersetzt", "eigen"]] = {}


class ImportFertig(Import):
    titel: Titel
    status: Literal["offen", "fertig"] = "offen"
    trotzdem: bool = False


def _setzen(e: Import):
    r = formatieren(e.text, q=e.anfuehrung, keep=e.behalten, teile=e.teile, wahl=e.wahl)
    if not any(b["t"] == "p" for b in r["blocks"]) and not r["gone"]:
        raise fehler(422, "leer")
    return r


def _vorhanden(con, g, text: str, r: dict):
    """Nur im eigenen Bestand suchen: Ein Treffer im anderen Profil würde dessen private Geschichte verraten."""
    h = hashlib.sha256(text.encode("utf-8", "surrogatepass")).hexdigest()
    z = con.execute("""SELECT g.id, g.titel, g.papierkorb IS NOT NULL AS papierkorb, r.hash=:h AS gleich FROM rohtext r JOIN geschichte g ON g.id=r.geschichte_id
        WHERE g.besitzer=:ich AND (r.hash=:h OR (r.sw_erstellt<>'' AND r.sw_erstellt=:e AND r.sw_titel=:t)) ORDER BY gleich DESC LIMIT 1""",
                    {"h": h, "ich": g["profil_id"], "e": r["meta"].get("erstellt", ""), "t": r["title"]}).fetchone()
    return h, {**dict(z), "papierkorb": bool(z["papierkorb"]), "gleich": bool(z["gleich"])} if z else None


def _anzahl(bloecke) -> int:
    return sum(len(worte(b.get("s", ""))) for b in bloecke)


@api.post("/import/vorschau")
def vorschau(e: Import, g=Depends(ich), con=Depends(verbindung)):
    r = _setzen(e)
    return {"titel": r["title"], "sw": r["sw"], "auto": r["meta"].get("auto", False), "erstellt": r["meta"].get("erstellt", ""),
            "modelle": r["meta"]["modelle"], "zusammenfassung": bool(r["meta"]["zusammenfassung"]), "zaehler": r["n"], "weg": r["gone"],
            "hinweise": r["warn"], "neu": r["neu"], "vorhanden": _vorhanden(con, g, e.text, r)[1],
            "kapitel": [{"nummer": k["nummer"], "titel": k["titel"], "worte": _anzahl(k["bloecke"]),
                         "anfang": next((b["s"] for b in k["bloecke"] if b["t"] == "p"), "")[:200]} for k in r["kapitel"]]}


@api.post("/import")
def importieren(e: ImportFertig, g=Depends(ich), con=Depends(verbindung)):
    r = _setzen(e)
    if not any(b["t"] == "p" for b in r["blocks"]):
        raise fehler(422, "leer")
    gid, t, pid, m = neue_id(), jetzt(), g["profil_id"], r["meta"]

    def version(kid, nr, k, info):
        # Jeder Absatz bekommt eine feste ID. Lesestand, Markierungen und Bilder hängen später daran.
        bl = [{"id": secrets.token_hex(5), **b} for b in k["bloecke"]]
        vid, such = neue_id(), "\n".join([k["titel"], *(b.get("s", "") for b in bl)])
        con.execute("""INSERT INTO version (id, kapitel_id, nr, bloecke, suchtext, worte, herkunft, profil_id, zeit, sw_zeit, anweisung, modell,
            persoenlichkeit) VALUES (?,?,?,?,?,?,'import',?,?,?,?,?,?)""",
                    (vid, kid, nr, json.dumps(bl, ensure_ascii=False), _ohne_kursiv(such).casefold(), _anzahl(bl), pid, t, info.get("zeit", ""),
                     info.get("anweisung", ""), info.get("modell", ""), info.get("persoenlichkeit", "")))
        return vid

    with transaktion(con):
        h, da = _vorhanden(con, g, e.text, r)
        if da and da["gleich"] and not e.trotzdem:
            raise fehler(409, "vorhanden", id=da["id"], papierkorb=da["papierkorb"])
        con.execute("INSERT INTO geschichte (id, titel, besitzer, status, angelegt, geaendert) VALUES (?,?,?,?,?,?)", (gid, e.titel, pid, e.status, t, t))
        con.execute("INSERT INTO rohtext (id, geschichte_id, original, hash, sw_titel, sw_erstellt, zeit) VALUES (?,?,?,?,?,?,?)",
                    (neue_id(), gid, e.text, h, r["title"] if r["sw"] else "", m.get("erstellt", ""), t))
        if m["zusammenfassung"]:
            con.execute("INSERT INTO zusammenfassung VALUES (?,?,'sw',?)", (gid, m["zusammenfassung"], t))
        for i, k in enumerate(r["kapitel"]):
            kid = neue_id()
            con.execute("INSERT INTO kapitel VALUES (?,?,?,?,?,'')", (kid, gid, i, k["nummer"], k["titel"]))
            alt = [f for f in r["aeltere"] if f["kapitel"] == i]
            for nr, f in enumerate(alt, 1):
                version(kid, nr, f, f)
            con.execute("UPDATE kapitel SET aktuelle_version=? WHERE id=?", (version(kid, len(alt) + 1, k, k["info"]), kid))
    ablage.schreiben(con, gid)
    return {"id": gid}
