"""Schnittstelle für die PWA. Alles unter /api, Antworten nur als JSON."""
import hashlib
import json
import secrets
from typing import Annotated, Literal

from fastapi import APIRouter, Depends, Request, Response
from pydantic import BaseModel, ConfigDict, Field, StringConstraints

from . import ablage
from . import abgleich as ab
from .anmeldung import (COOKIE, FARBEN, Einrichtung, PinReset, fehler, geraet, geraet_oeffnen, geraet_zu, ich, ist_gesperrt, jetzt, pin_hash, pin_pruefen,
                        verbindung)
from .db import transaktion
from .format import format as formatieren
from .format import worte
from .kapitel import lesen
from .stand import gelesen, lesestand, lesestand_setzen, marke_setzen, marken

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
    profile = _profile(con)
    return {"profile": profile, "platz": len(profile) < FARBEN, "ich": g["profil_id"] if g else None, "gesperrt": not g or ist_gesperrt(g)}


def _profile(con) -> list[dict]:
    return [{"id": p["id"], "name": p["name"], "farbe": i, "neue_pin": bool(PinReset.code) and p["id"] == PinReset.profil} for i, p in enumerate(con.execute("SELECT id, name FROM profil ORDER BY id"))]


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


class NeuePin(Eingabe):
    code: Annotated[str, StringConstraints(strip_whitespace=True, to_upper=True, max_length=20)]
    profil: int
    pin: Pin


@api.post("/pin/neu")
def pin_neu(e: NeuePin, request: Request, response: Response, con=Depends(verbindung)):
    """PIN vergessen: Der Einmalcode aus dem Protokoll ersetzt die alte PIN. Alle anderen Geräte des Profils fragen danach nach der neuen."""
    h = pin_hash(e.pin)
    code, PinReset.code = PinReset.code, ""  # erst verbrauchen, dann prüfen: Der Code gilt auch bei zwei gleichzeitigen Anfragen nur einmal
    if not code or e.profil != PinReset.profil or not secrets.compare_digest(e.code.encode(), code.encode()):
        PinReset.code = code
        raise fehler(403, "code")
    with transaktion(con):
        con.execute("UPDATE profil SET pin_hash=?, fehlversuche=0, wartet_bis=0 WHERE id=?", (h, e.profil))
        con.execute("UPDATE geraet SET gesperrt=1 WHERE profil_id=?", (e.profil,))
    geraet_oeffnen(con, request, response, e.profil, _bezeichnung(request))
    return {"id": e.profil}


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
    p = con.execute("SELECT id, name, sperre_min, anfuehrung, lesen FROM profil WHERE id=?", (g["profil_id"],)).fetchone()
    geraete = con.execute("SELECT id, bezeichnung, angelegt, zuletzt_gesehen FROM geraet WHERE profil_id=? AND abgemeldet IS NULL "
                          "ORDER BY zuletzt_gesehen DESC", (g["profil_id"],))
    return {**dict(p), "lesen": json.loads(p["lesen"]), "geraete": [{**dict(x), "dieses": x["id"] == g["id"]} for x in geraete]}


class Schriftbild(Eingabe):
    papier: Literal["auto", "hell", "sepia", "dunkel", "schwarz"] | None = None
    schrift: Literal["Literata", "Vollkorn", "Atkinson"] | None = None
    groesse: Annotated[int, Field(ge=14, le=32)] | None = None
    abstand: Annotated[float, Field(ge=1.2, le=2.2)] | None = None
    rand: Annotated[float, Field(ge=.4, le=2)] | None = None
    satz: Literal["block", "flatter"] | None = None
    blaettern: Literal["papier", "schieben", "ohne"] | None = None


class Einstellungen(Eingabe):
    sperre_min: Annotated[int, Field(ge=0, le=240)] | None = None
    anfuehrung: Anfuehrung | None = None
    lesen: Schriftbild | None = None


@api.patch("/ich")
def einstellungen_aendern(e: Einstellungen, g=Depends(ich), con=Depends(verbindung)):
    for k, v in e.model_dump(exclude_none=True).items():
        if k == "lesen":
            v = json.dumps(v)
        con.execute(f"UPDATE profil SET {k}=? WHERE id=?", (v, g["profil_id"]))
    return {}


class PinWechsel(Eingabe):
    alt: Pin
    neu: Pin


@api.post("/pin")
def pin_aendern(e: PinWechsel, g=Depends(ich), con=Depends(verbindung)):
    pin_pruefen(con, g["profil_id"], e.alt)
    con.execute("UPDATE profil SET pin_hash=? WHERE id=?", (pin_hash(e.neu), g["profil_id"]))
    # Andere Geräte kennen für den Betrieb ohne Netz noch die alte PIN. Gesperrt fragen sie beim nächsten Kontakt nach der neuen.
    con.execute("UPDATE geraet SET gesperrt=1 WHERE profil_id=? AND id<>?", (g["profil_id"], g["id"]))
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

LISTE = """SELECT g.*, count(CASE WHEN k.angehaengt=0 THEN 1 END) AS kapitel, coalesce(sum(v.worte),0) AS worte FROM geschichte g
  LEFT JOIN kapitel k ON k.geschichte_id=g.id LEFT JOIN version v ON v.id=k.aktuelle_version WHERE {} GROUP BY g.id"""


def _karte(z, ich_id: int) -> dict:
    d = {k: z[k] for k in ("id", "titel", "besitzer", "sichtbarkeit", "status", "reihe", "band", "bewertung", "klappentext", "stand",
                           "angelegt", "geaendert", "papierkorb", "kapitel", "worte")}
    return {**d, "tags": json.loads(z["tags"]), "meine": z["besitzer"] == ich_id}


@api.get("/geschichten")
def geschichten(g=Depends(ich), con=Depends(verbindung)):
    da = gelesen(con, g["profil_id"])
    return [{**_karte(z, g["profil_id"]), "gelesen": da.get(z["id"])} for z in con.execute(LISTE.format(SICHTBAR) + " ORDER BY g.geaendert DESC, g.id", {"ich": g["profil_id"]})]


@api.get("/abgleich")
def abgleich(g=Depends(ich), con=Depends(verbindung)):
    """Alles, was das Handy außer den Texten vorhält. Einen Text holt es nur, wenn sich `stand` geändert hat.

    Was hier fehlt, darf das Profil nicht mehr sehen: Das Handy löscht dann seine Kopie."""
    pid = g["profil_id"]
    return {"ich": einstellungen(g, con), "profile": _profile(con),
            "geschichten": [{**k, "lesestand": lesestand(con, pid, k["id"]), "markierungen": marken(con, pid, k["id"])} for k in geschichten(g, con)]}


@api.get("/geschichten/{gid}")
def geschichte(gid: str, g=Depends(ich), con=Depends(verbindung)):
    sichtbar(con, g, gid)
    z = con.execute(LISTE.format(f"g.id=:id AND {SICHTBAR}"), {"id": gid, "ich": g["profil_id"]}).fetchone()
    if not z:
        raise fehler(404, "geschichte")
    original = z["besitzer"] == g["profil_id"] and con.execute("SELECT 1 FROM rohtext WHERE geschichte_id=?", (gid,)).fetchone()
    zf = con.execute("SELECT text FROM zusammenfassung WHERE geschichte_id=?", (gid,)).fetchone()
    return {**_karte(z, g["profil_id"]), "zusammenfassung": zf["text"] if zf else "",
            "original": bool(original), "text": lesen(con, gid), "gelesen": gelesen(con, g["profil_id"], gid).get(gid),
            "lesestand": lesestand(con, g["profil_id"], gid), "markierungen": marken(con, g["profil_id"], gid)}


class Stelle(Eingabe):
    block: Annotated[str, StringConstraints(min_length=1, max_length=40)]
    zeichen: Annotated[int, Field(ge=0, le=1_000_000)] = 0
    zeit: Annotated[int, Field(ge=0, le=2**53)]
    profil: int | None = None  # wem die Meldung gehört, falls das Handy inzwischen das Profil gewechselt hat


class Lesestand(Stelle):
    ende: bool = False


class Markierung(Stelle):
    art: Literal["markierung", "lesezeichen"]
    notiz: Annotated[str, StringConstraints(strip_whitespace=True, max_length=10_000)] = ""
    weg: bool = False


def _eigene(e: Stelle, g):
    if e.profil not in (None, g["profil_id"]):
        raise fehler(409, "profil")


@api.put("/geschichten/{gid}/lesestand")
def lesestand_melden(gid: str, e: Lesestand, g=Depends(geraet), con=Depends(verbindung)):
    _eigene(e, g)
    with transaktion(con):
        sichtbar(con, g, gid)
        if not lesestand_setzen(con, g["profil_id"], gid, e.block, e.zeichen, e.zeit, e.ende):
            raise fehler(404, "stelle")
    return {}


@api.put("/geschichten/{gid}/markierungen")
def markieren(gid: str, e: Markierung, g=Depends(geraet), con=Depends(verbindung)):
    """Eigene Markierung, Notiz oder Lesezeichen. Braucht kein Schreibrecht, denn am Text ändert sich nichts."""
    _eigene(e, g)
    with transaktion(con):
        sichtbar(con, g, gid)
        if not marke_setzen(con, g["profil_id"], gid, e.block, e.art, e.zeichen, e.notiz, e.zeit, e.weg):
            raise fehler(404, "stelle")
    return {}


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


class Verbinden(Eingabe):
    stand: int
    angehaengt: bool


@api.post("/geschichten/{gid}/kapitel/{kid}")
def kapitel_verbinden(gid: str, kid: str, e: Verbinden, g=Depends(ich), con=Depends(verbindung)):
    """Kapitel mit dem vorigen zusammenlegen oder wieder abtrennen. Am Text selbst ändert sich nichts."""
    with transaktion(con):
        z = sichtbar(con, g, gid, schreiben=True)
        if z["stand"] != e.stand:
            raise fehler(409, "veraltet")
        alle = [k["id"] for k in con.execute("SELECT id FROM kapitel WHERE geschichte_id=? ORDER BY reihenfolge", (gid,))]
        if kid not in alle:
            raise fehler(404, "geschichte")
        if kid == alle[0]:
            raise fehler(422, "eingabe")
        con.execute("UPDATE kapitel SET angehaengt=? WHERE id=?", (e.angehaengt, kid))
        con.execute("UPDATE geschichte SET stand=stand+1, geaendert=? WHERE id=?", (jetzt(), gid))
    ablage.schreiben(con, gid)
    return geschichte(gid, g, con)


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
    zeilen = con.execute(f"""SELECT g.id, k.id AS kid, v.bloecke FROM geschichte g JOIN kapitel k ON k.geschichte_id=g.id
        JOIN version v ON v.id=k.aktuelle_version WHERE {SICHTBAR} AND instr(v.suchtext, :q)>0 ORDER BY g.geaendert DESC, k.reihenfolge LIMIT 60""",
                         {"ich": g["profil_id"], "q": q}).fetchall()
    treffer, namen = [], {}
    for z in zeilen:
        if z["id"] not in namen:
            namen[z["id"]] = {t["id"]: k["titel"] or k["nummer"] for k in lesen(con, z["id"]) for t in k["teile"]}
        s = next((s for b in json.loads(z["bloecke"]) if q in (s := _ohne_kursiv(b.get("s", ""))).casefold()), "")
        i = s.casefold().find(q)
        von, bis = max(0, i - 50), i + len(q) + 70
        treffer.append({"id": z["id"], "kapitel": namen[z["id"]][z["kid"]],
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
    wahl: dict[str, Literal["stelle", "ersetzt", "eigen", "text", "weg"]] = {}


class Vorschau(Import):
    zu: str = ""  # diese Geschichte aus ihrem Original neu aufbereiten


class ImportFertig(Import):
    titel: Titel
    status: Literal["offen", "fertig"] = "offen"
    trotzdem: bool = False
    nur_neue: bool = False  # Sammelimport: auch bei einem anderen Stand desselben Chats nichts anlegen
    eingang: str = ""


def _setzen(e: Import):
    r = formatieren(e.text, q=e.anfuehrung, keep=e.behalten, teile=e.teile, wahl=e.wahl)
    if not any(b["t"] == "p" for b in r["blocks"]) and not r["gone"]:
        raise fehler(422, "leer")
    return r


def text_hash(text: str) -> str:
    return hashlib.sha256(text.encode("utf-8", "surrogatepass")).hexdigest()


def vorhanden(con, g, h: str, titel: str, erstellt: str):
    """Nur im eigenen Bestand suchen: Ein Treffer im anderen Profil würde dessen private Geschichte verraten."""
    z = con.execute("""SELECT g.id, g.titel, g.stand, g.papierkorb IS NOT NULL AS papierkorb, r.hash=:h AS gleich FROM rohtext r
        JOIN geschichte g ON g.id=r.geschichte_id WHERE g.besitzer=:ich AND (r.hash=:h OR (r.sw_erstellt<>'' AND r.sw_erstellt=:e AND r.sw_titel=:t))
        ORDER BY gleich DESC, papierkorb, r.zeit DESC, r.rowid DESC LIMIT 1""", {"h": h, "ich": g["profil_id"], "e": erstellt, "t": titel}).fetchone()
    return {**dict(z), "papierkorb": bool(z["papierkorb"]), "gleich": bool(z["gleich"])} if z else None


def _vorhanden(con, g, text: str, r: dict):
    h = text_hash(text)
    return h, vorhanden(con, g, h, r["title"], r["meta"].get("erstellt", ""))


def anzahl(bloecke) -> int:
    return sum(len(worte(b.get("s", ""))) for b in bloecke)


def version_anlegen(con, kid, nr, titel, bloecke, pid, zeit, info, herkunft="import") -> str:
    vid, such = neue_id(), "\n".join([titel, *(b.get("s", "") for b in bloecke)])
    con.execute("""INSERT INTO version (id, kapitel_id, nr, bloecke, suchtext, worte, herkunft, profil_id, zeit, sw_zeit, anweisung, modell, persoenlichkeit)
        VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?)""",
                (vid, kid, nr, json.dumps(bloecke, ensure_ascii=False), _ohne_kursiv(such).casefold(), anzahl(bloecke), herkunft, pid, zeit,
                 info.get("zeit", ""), info.get("anweisung", ""), info.get("modell", ""), info.get("persoenlichkeit", "")))
    return vid


def _optionen(e) -> str:
    return json.dumps({"anfuehrung": e.anfuehrung, "teile": e.teile, "behalten": e.behalten, "wahl": e.wahl}, ensure_ascii=False)


def _rohtext(con, gid, e, h, r, t):
    m = r["meta"]
    con.execute("INSERT INTO rohtext (id, geschichte_id, original, hash, sw_titel, sw_erstellt, sw_geaendert, zeit, optionen) VALUES (?,?,?,?,?,?,?,?,?)",
                (neue_id(), gid, e.text, h, r["title"] if r["sw"] else "", m.get("erstellt", ""), m.get("geaendert", ""), t, _optionen(e)))


def _bekannt(con, gid, text: str) -> bool:
    return bool(con.execute("SELECT 1 FROM rohtext WHERE geschichte_id=? AND hash=?", (gid, text_hash(text))).fetchone())


def _kapitel_anlegen(con, gid, i, k, alt, pid, t):
    """Neues Kapitel mit seinen älteren Fassungen. Jeder Absatz hat eine feste ID, gleiche Absätze behalten sie über alle Fassungen."""
    kid, bl = neue_id(), []
    con.execute("INSERT INTO kapitel (id, geschichte_id, reihenfolge, nummer, titel, aktuelle_version) VALUES (?,?,?,?,?,'')", (kid, gid, i, k["nummer"], k["titel"]))
    for nr, f in enumerate([*alt, k], 1):
        bl = ab.mit_ids(bl, f["bloecke"])
        vid = version_anlegen(con, kid, nr, f["titel"], bl, pid, t, f.get("info", f))
    con.execute("UPDATE kapitel SET aktuelle_version=? WHERE id=?", (vid, kid))


@api.post("/import/vorschau")
def vorschau(e: Vorschau, g=Depends(ich), con=Depends(verbindung)):
    if e.zu:
        z = sichtbar(con, g, e.zu, besitzer=True)
        r, da = _setzen(e), {"id": z["id"], "titel": z["titel"], "stand": z["stand"], "papierkorb": False, "gleich": False}
    else:
        r = _setzen(e)
        da = _vorhanden(con, g, e.text, r)[1]
    return {"titel": r["title"], "sw": r["sw"], "auto": r["meta"].get("auto", False), "erstellt": r["meta"].get("erstellt", ""),
            "modelle": r["meta"]["modelle"], "zusammenfassung": bool(r["meta"]["zusammenfassung"]), "zaehler": r["n"], "weg": r["gone"],
            "hinweise": r["warn"], "neu": r["neu"], "namen": r["namen"], "fraglich": r["fraglich"], "vorhanden": da,
            "abgleich": ab.anzeigen(ab.vergleichen(con, da["id"], r, bool(e.zu) and _bekannt(con, e.zu, e.text))) if da and not da["gleich"] and not da["papierkorb"] else None,
            "kapitel": [{"nummer": k["nummer"], "titel": k["titel"], "worte": anzahl(k["bloecke"]),
                         "anfang": next((b["s"] for b in k["bloecke"] if b["t"] == "p"), "")[:200]} for k in r["kapitel"]]}


@api.get("/geschichten/{gid}/optionen")
def optionen(gid: str, g=Depends(ich), con=Depends(verbindung)):
    """Wie der letzte Stand dieses Chats importiert wurde. Der erneute Import beginnt mit denselben Antworten."""
    sichtbar(con, g, gid, besitzer=True)
    z = con.execute("SELECT optionen FROM rohtext WHERE geschichte_id=? ORDER BY zeit DESC, rowid DESC LIMIT 1", (gid,)).fetchone()
    return json.loads(z["optionen"]) if z else {}


@api.get("/geschichten/{gid}/original")
def original(gid: str, g=Depends(ich), con=Depends(verbindung)):
    """Der letzte unveränderte Originaltext, um die Geschichte mit neuen Regeln noch einmal aufzubereiten."""
    sichtbar(con, g, gid, besitzer=True)
    z = con.execute("SELECT original FROM rohtext WHERE geschichte_id=? ORDER BY zeit DESC, rowid DESC LIMIT 1", (gid,)).fetchone()
    if not z:
        raise fehler(404, "geschichte")
    return {"text": z["original"]}


@api.get("/import/bestand")
def bestand(g=Depends(ich), con=Depends(verbindung)):
    """Welche Chats schon da sind, damit man beim Herunterladen sieht, was noch fehlt."""
    return [{s: z[s] for s in ("id", "titel", "sw_titel", "sw_erstellt", "sw_geaendert", "zeit")} for z in con.execute("""SELECT g.id, g.titel, r.sw_titel, r.sw_erstellt, r.sw_geaendert, r.zeit, max(r.rowid) FROM geschichte g
        JOIN rohtext r ON r.geschichte_id=g.id WHERE g.besitzer=? AND g.papierkorb IS NULL AND r.sw_erstellt<>''
        GROUP BY g.id ORDER BY r.sw_titel COLLATE NOCASE""", (g["profil_id"],))]


def aus_eingang(con, g, eid: str):
    if eid:
        con.execute("DELETE FROM eingang WHERE id=? AND profil_id=?", (eid, g["profil_id"]))


@api.post("/import")
def importieren(e: ImportFertig, g=Depends(ich), con=Depends(verbindung)):
    r = _setzen(e)
    if not any(b["t"] == "p" for b in r["blocks"]):
        raise fehler(422, "leer")
    gid, t, pid, m = neue_id(), jetzt(), g["profil_id"], r["meta"]
    with transaktion(con):
        h, da = _vorhanden(con, g, e.text, r)
        if da and (da["gleich"] or e.nur_neue) and not e.trotzdem:
            raise fehler(409, "vorhanden", id=da["id"], papierkorb=da["papierkorb"])
        con.execute("INSERT INTO geschichte (id, titel, besitzer, status, angelegt, geaendert) VALUES (?,?,?,?,?,?)", (gid, e.titel, pid, e.status, t, t))
        _rohtext(con, gid, e, h, r, t)
        if m["zusammenfassung"]:
            con.execute("INSERT INTO zusammenfassung VALUES (?,?,'sw',?)", (gid, m["zusammenfassung"], t))
        for i, k in enumerate(r["kapitel"]):
            _kapitel_anlegen(con, gid, i, k, [f for f in r["aeltere"] if f["kapitel"] == i], pid, t)
        aus_eingang(con, g, e.eingang)
    ablage.schreiben(con, gid)
    return {"id": gid}


class Nachimport(Import):
    stand: int
    kapitel: list[int]
    eingang: str = ""


@api.post("/geschichten/{gid}/nachimport")
def nachimport(gid: str, e: Nachimport, g=Depends(ich), con=Depends(verbindung)):
    """Neuer Stand eines Chats: angehakte Kapitel anhängen oder als neue Fassung ablegen. Bisherige Fassungen bleiben immer erhalten."""
    r = _setzen(e)
    t, pid, zahl = jetzt(), g["profil_id"], {"neu": 0, "geaendert": 0}
    with transaktion(con):
        z = sichtbar(con, g, gid, besitzer=True)
        if z["stand"] != e.stand:
            raise fehler(409, "veraltet")
        bekannt = _bekannt(con, gid, e.text)
        plan = ab.vergleichen(con, gid, r, bekannt)
        ende = con.execute("SELECT coalesce(max(reihenfolge),-1) FROM kapitel WHERE geschichte_id=?", (gid,)).fetchone()[0]
        for p in plan["kapitel"]:
            i, k = p["i"], r["kapitel"][p["i"]]
            alt = [] if bekannt else [f for f in r["aeltere"] if f["kapitel"] == i]
            if i not in e.kapitel or p["art"] not in zahl:
                continue
            zahl[p["art"]] += 1
            if p["art"] == "neu":
                ende += 1
                _kapitel_anlegen(con, gid, ende, k, alt, pid, t)
                continue
            bl, nr = p["bloecke"], p["nr"]
            for f in [*(f for f in alt if ab.abdruck(f["bloecke"]) not in p["abdruecke"]), k]:
                bl, nr = ab.mit_ids(bl, f["bloecke"]), nr + 1
                vid = version_anlegen(con, p["zu"], nr, f["titel"], bl, pid, t, f.get("info", f))
            con.execute("UPDATE kapitel SET aktuelle_version=? WHERE id=?", (vid, p["zu"]))
        h = text_hash(e.text)
        if bekannt:
            con.execute("UPDATE rohtext SET optionen=? WHERE geschichte_id=? AND hash=?", (_optionen(e), gid, h))
        else:
            _rohtext(con, gid, e, h, r, t)
        if r["meta"]["zusammenfassung"]:  # eine eigene Zusammenfassung bleibt
            con.execute("""INSERT INTO zusammenfassung VALUES (?,?,'sw',?) ON CONFLICT (geschichte_id) DO UPDATE SET text=excluded.text, stand=excluded.stand
                WHERE herkunft='sw'""", (gid, r["meta"]["zusammenfassung"], t))
        con.execute("UPDATE geschichte SET stand=stand+1, geaendert=? WHERE id=?", (t if any(zahl.values()) else z["geaendert"], gid))
        aus_eingang(con, g, e.eingang)
    ablage.schreiben(con, gid)
    return {"id": gid, **zahl}
