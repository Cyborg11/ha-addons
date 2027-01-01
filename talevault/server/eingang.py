"""Export als ZIP und alles, was als Datei hereinkommt: mehrere Exporte auf einmal, ZIP, eigener Export, Sicherungskopie.

Hereinkommendes liegt zuerst im Eingang des Profils. Angelegt wird erst, wenn jemand es übernimmt. So überlebt ein Sammelimport
jeden Abbruch: Was schon da ist, bleibt da, und dieselbe Datei zählt nur einmal.
"""
import json
import os
import re
import secrets
import tempfile
import zipfile
from pathlib import Path
from typing import Annotated, Literal
from urllib.parse import unquote

from fastapi import Depends, Request
from fastapi.responses import StreamingResponse
from pydantic import BaseModel, Field, ValidationError, model_validator

from . import ablage, db
from .anmeldung import fehler, ich, jetzt, verbindung
from .api import (Eingabe, Import, ImportFertig, _setzen, anzahl, api, importieren, neue_id, text_hash, version_anlegen,
                  vorhanden)
from .db import transaktion
from .stand import lesestand_setzen, marke_setzen, marken

MAX_DATEI = 300_000_000
MAX_TEXT, MAX_GESCHICHTE, MAX_ENTPACKT, MAX_EINTRAEGE = 5_000_000, 60_000_000, 1_000_000_000, 20_000
FORMAT = 1


# --- Export

def sammeln(con, gid: str) -> dict:
    """Eine Geschichte vollständig, mit allen Fassungen und Originaltexten. Lesestand und Notizen nur die des Besitzers."""
    g = con.execute("SELECT * FROM geschichte WHERE id=?", (gid,)).fetchone()
    namen = {p["id"]: p["name"] for p in con.execute("SELECT id, name FROM profil")}
    kapitel = []
    for k in con.execute("SELECT * FROM kapitel WHERE geschichte_id=? ORDER BY reihenfolge", (gid,)).fetchall():
        v = con.execute("SELECT * FROM version WHERE kapitel_id=? ORDER BY nr", (k["id"],)).fetchall()
        kapitel.append({"nummer": k["nummer"], "titel": k["titel"], "angehaengt": bool(k["angehaengt"]), "aktuell": next(x["nr"] for x in v if x["id"] == k["aktuelle_version"]), "versionen": [
            {**{s: x[s] for s in ("nr", "herkunft", "zeit", "sw_zeit", "anweisung", "modell", "persoenlichkeit")}, "von": namen.get(x["profil_id"], ""),
             "bloecke": json.loads(x["bloecke"])} for x in v]})
    zf = con.execute("SELECT text, herkunft, stand FROM zusammenfassung WHERE geschichte_id=?", (gid,)).fetchone()
    ls = con.execute("SELECT block_id AS block, zeichen, ende, zeit FROM lesestand WHERE geschichte_id=? AND profil_id=?", (gid, g["besitzer"])).fetchone()
    return {"format": FORMAT, **{s: g[s] for s in ("id", "titel", "status", "reihe", "band", "bewertung", "klappentext", "sichtbarkeit", "angelegt",
                                                 "geaendert", "papierkorb")},
            "lesestand": dict(ls) if ls else None, "markierungen": marken(con, g["besitzer"], gid),
            "tags": json.loads(g["tags"]), "zusammenfassung": dict(zf) if zf else None, "kapitel": kapitel,
            "rohtexte": [{**{s: x[s] for s in ("original", "hash", "sw_titel", "sw_erstellt", "sw_geaendert", "zeit")}, "optionen": json.loads(x["optionen"])}
                         for x in con.execute("SELECT * FROM rohtext WHERE geschichte_id=? ORDER BY zeit, rowid", (gid,))]}


LIESMICH = """Export aus TaleVault

Jede Geschichte hat einen eigenen Ordner:
  geschichte.md      der Text zum Lesen
  geschichte.json    alles zum Wiedereinlesen, mit allen Fassungen, deinen Notizen und deinem Lesestand
  original-1.md      der unveränderte Originaltext

Zurückholen: diese ZIP-Datei in TaleVault unter Import auswählen. Vorhandenes wird dabei nie überschrieben.
Geschichten der anderen Person sind nicht enthalten, auch keine geteilten.
"""


@api.get("/export")
def exportieren(g=Depends(ich), con=Depends(verbindung)):
    f = tempfile.TemporaryFile()
    try:
        con.execute("BEGIN")  # ein fester Stand für alle Geschichten
        with zipfile.ZipFile(f, "w", zipfile.ZIP_DEFLATED) as z:
            def ab(name, text):
                z.writestr(name, text.encode("utf-8", "replace"))
            ab("talevault.json", json.dumps({"format": FORMAT, "erzeugt": jetzt()}))
            ab("LIESMICH.txt", LIESMICH)
            for x in con.execute("SELECT id, titel, besitzer, papierkorb FROM geschichte WHERE besitzer=? ORDER BY titel, id", (g["profil_id"],)).fetchall():
                ordner = ("Papierkorb/" if x["papierkorb"] else "") + f"{ablage.dateiname(x['titel'])} [{x['id']}]/"
                d = sammeln(con, x["id"])
                ab(ordner + "geschichte.md", ablage.markdown(con, x))
                for i, r in enumerate(d["rohtexte"], 1):
                    ab(ordner + f"original-{i}.md", r["original"])
                ab(ordner + "geschichte.json", json.dumps(d, ensure_ascii=False))
        con.execute("COMMIT")
        groesse = f.tell()
        f.seek(0)
    except BaseException:
        f.close()
        raise

    def stuecke():
        with f:
            while s := f.read(1 << 18):
                yield s
    return StreamingResponse(stuecke(), media_type="application/zip", headers={
        "Content-Length": str(groesse), "Content-Disposition": 'attachment; filename="talevault-export.zip"'})


# --- Eigener Export, wieder eingelesen. Die Datei kann verändert sein, deshalb wird alles geprüft.

class Block(BaseModel):
    t: Literal["p", "b"]
    s: str = ""
    id: str = ""


class Fassung(BaseModel):
    nr: Annotated[int, Field(ge=1)]
    bloecke: list[Block]
    herkunft: Annotated[str, Field(max_length=20)] = "import"
    zeit: int = 0
    von: str = ""
    sw_zeit: str = ""
    anweisung: str = ""
    modell: str = ""
    persoenlichkeit: str = ""


class Kapitel(BaseModel):
    nummer: str = ""
    titel: str = ""
    angehaengt: bool = False
    aktuell: int
    versionen: list[Fassung]

    @model_validator(mode="after")
    def stimmig(self):
        nr = [v.nr for v in self.versionen]
        if len(nr) != len(set(nr)) or self.aktuell not in nr:
            raise ValueError("versionen")
        return self


class Zusammenfassung(BaseModel):
    text: str
    herkunft: Annotated[str, Field(max_length=20)] = "sw"
    stand: int = 0


class Rohtext(BaseModel):
    original: str
    sw_titel: str = ""
    sw_erstellt: str = ""
    sw_geaendert: str = ""
    zeit: int = 0
    optionen: dict = {}


class Stelle(BaseModel):
    block: str
    zeichen: Annotated[int, Field(ge=0, le=1_000_000)] = 0
    zeit: Annotated[int, Field(ge=0, le=2**53)] = 0


class Lesestand(Stelle):
    ende: bool = False


class Marke(Stelle):
    art: Literal["markierung", "lesezeichen"]
    notiz: Annotated[str, Field(max_length=10_000)] = ""


class Geschichte(BaseModel):
    format: int
    id: Annotated[str, Field(max_length=40)]
    titel: Annotated[str, Field(min_length=1, max_length=200)]
    status: Literal["offen", "fertig"] = "offen"
    reihe: Annotated[str, Field(max_length=200)] = ""
    band: Annotated[int, Field(ge=1, le=999)] | None = None
    bewertung: Annotated[int, Field(ge=1, le=5)] | None = None
    tags: list[str] = []
    klappentext: str = ""
    angelegt: int = 0
    geaendert: int = 0
    papierkorb: int | None = None
    zusammenfassung: Zusammenfassung | None = None
    kapitel: list[Kapitel]
    rohtexte: list[Rohtext] = []
    lesestand: Lesestand | None = None
    markierungen: list[Marke] = []


def _anlegen(con, g, d: Geschichte) -> str:
    """Immer als neue, private Geschichte. Alle IDs sind neu, bleiben untereinander aber stimmig."""
    gid, t, pid, ids = neue_id(), jetzt(), g["profil_id"], {}
    namen = {p["name"].casefold(): p["id"] for p in con.execute("SELECT id, name FROM profil")}
    con.execute("""INSERT INTO geschichte (id, titel, besitzer, status, reihe, band, bewertung, tags, klappentext, angelegt, geaendert, aus)
        VALUES (?,?,?,?,?,?,?,?,?,?,?,?)""", (gid, d.titel, pid, d.status, d.reihe, d.band, d.bewertung, json.dumps(d.tags, ensure_ascii=False),
                                              d.klappentext, d.angelegt or t, t, d.id))
    for i, k in enumerate(d.kapitel):
        kid = neue_id()
        con.execute("INSERT INTO kapitel (id, geschichte_id, reihenfolge, nummer, titel, aktuelle_version, angehaengt) VALUES (?,?,?,?,?,'',?)",
                    (kid, gid, i, k.nummer, k.titel, i > 0 and k.angehaengt))
        for v in k.versionen:
            bl = []
            for b in v.bloecke:
                nid = ids.setdefault(b.id, secrets.token_hex(5)) if b.id else secrets.token_hex(5)
                bl.append({"t": b.t, **({"s": b.s} if b.t == "p" else {}), "id": nid})
            vid = version_anlegen(con, kid, v.nr, k.titel, bl, namen.get(v.von.casefold(), pid), v.zeit,
                                  {"zeit": v.sw_zeit, "anweisung": v.anweisung, "modell": v.modell, "persoenlichkeit": v.persoenlichkeit}, v.herkunft)
            if v.nr == k.aktuell:
                con.execute("UPDATE kapitel SET aktuelle_version=? WHERE id=?", (vid, kid))
    if d.zusammenfassung:
        con.execute("INSERT INTO zusammenfassung VALUES (?,?,?,?)", (gid, d.zusammenfassung.text, d.zusammenfassung.herkunft, d.zusammenfassung.stand))
    for r in d.rohtexte:
        con.execute("INSERT INTO rohtext (id, geschichte_id, original, hash, sw_titel, sw_erstellt, sw_geaendert, zeit, optionen) VALUES (?,?,?,?,?,?,?,?,?)",
                    (neue_id(), gid, r.original, text_hash(r.original), r.sw_titel, r.sw_erstellt, r.sw_geaendert, r.zeit, json.dumps(r.optionen)))
    if (s := d.lesestand) and s.block in ids:
        lesestand_setzen(con, pid, gid, ids[s.block], s.zeichen, s.zeit, s.ende)
    for m in d.markierungen:
        if m.block in ids:
            marke_setzen(con, pid, gid, ids[m.block], m.art, m.zeichen, m.notiz, m.zeit, False)
    return gid


# --- Eingang

def _ablegen(con, g, art, inhalt, **w) -> bool:
    return con.execute("""INSERT INTO eingang (id, profil_id, art, inhalt, hash, titel, sw_titel, sw_erstellt, aus, kapitel, worte, fragen, zeit)
        VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?) ON CONFLICT DO NOTHING""",
                       (neue_id(), g["profil_id"], art, inhalt, text_hash(inhalt), w["titel"][:200], w.get("sw_titel", ""), w.get("sw_erstellt", ""),
                        w.get("aus", ""), w["kapitel"], w["worte"], json.dumps(w["fragen"]), jetzt())).rowcount > 0


def _text(con, g, roh: bytes, name: str) -> str:
    try:
        text = roh.decode("utf-8-sig")
    except UnicodeDecodeError:
        text = roh.decode("cp1252", "replace")
    if len(text) > MAX_TEXT or not text.strip() or "\0" in text:
        return "unlesbar"
    r = _setzen(Import(text=text, anfuehrung=con.execute("SELECT anfuehrung FROM profil WHERE id=?", (g["profil_id"],)).fetchone()[0]))
    m, stamm = r["meta"], re.sub(r"\.(md|markdown|txt)$", "", re.split(r"[/\\]", name)[-1], flags=re.I).strip()
    da = vorhanden(con, g, text_hash(text), r["title"], m.get("erstellt", ""))
    if da and da["gleich"]:
        return "da"
    fragen = [f for f, x in (("titel", m.get("auto") or not (r["title"] or stamm)), ("umgeschrieben", r["neu"]), ("kommentar", r["fraglich"]),
                             ("gespraech", any(w["w"] == "Gespräch mit der KI" for w in r["gone"])),
                             ("leer", not any(b["t"] == "p" for b in r["blocks"]))) if x]
    neu = _ablegen(con, g, "text", text, titel=r["title"] or stamm or "Ohne Titel", sw_titel=r["title"] if r["sw"] else "",
                   sw_erstellt=m.get("erstellt", ""), kapitel=len(r["kapitel"]), worte=sum(anzahl(k["bloecke"]) for k in r["kapitel"]), fragen=fragen)
    return "neu" if neu else "da"


def _export(con, g, inhalt: str) -> str:
    try:
        d = Geschichte.model_validate_json(inhalt)
    except ValidationError:
        return "unlesbar"
    if d.format > FORMAT:
        return "unlesbar"
    w = sum(anzahl([b.model_dump() for v in k.versionen if v.nr == k.aktuell for b in v.bloecke]) for k in d.kapitel)
    return "neu" if _ablegen(con, g, "export", inhalt, titel=d.titel, aus=d.id, kapitel=sum(not (i and k.angehaengt) for i, k in enumerate(d.kapitel)), worte=w,
                             fragen=["papierkorb"] if d.papierkorb else []) else "da"


def _zip(con, g, pfad: Path):
    with zipfile.ZipFile(pfad) as z:
        alle = [i for i in z.infolist() if not i.is_dir() and not re.search(r"(^|/)(__MACOSX/|\.)", i.filename)]
        if len(alle) > MAX_EINTRAEGE or sum(i.file_size for i in alle) > MAX_ENTPACKT:
            raise fehler(413, "zu_gross")
        eigener = any(i.filename == "talevault.json" for i in alle)
        for i in alle:
            if eigener and not i.filename.endswith("/geschichte.json"):
                continue
            if not eigener and not re.search(r"\.(md|markdown|txt)$", i.filename, re.I):
                yield "uebersprungen"
                continue
            if i.file_size > (MAX_GESCHICHTE if eigener else MAX_TEXT * 4):
                yield "unlesbar"
                continue
            try:
                roh = z.read(i)
            except (RuntimeError, NotImplementedError):  # verschlüsselt oder unbekannt gepackt
                yield "unlesbar"
                continue
            if eigener:
                yield _export(con, g, roh.decode("utf-8", "replace"))
            else:
                yield _versuch(_text, con, g, roh, i.filename)


def _versuch(f, *a) -> str:
    try:
        return f(*a)
    except Exception as e:  # eine kaputte Datei hält die anderen nicht auf
        if getattr(e, "status_code", 422) != 422:
            raise
        return "unlesbar"


def _kopie(con, g, pfad: Path):
    """Sicherungskopie bestand.db. Sie enthält beide Profile, angeboten werden nur Geschichten des eigenen."""
    alt = db.verbinden(pfad)
    try:
        alt.execute("PRAGMA trusted_schema=OFF")
        if not db.heil(alt) or not alt.execute("PRAGMA user_version").fetchone()[0]:
            raise fehler(422, "datei")
        db.schema_anpassen(alt)
        name = con.execute("SELECT name FROM profil WHERE id=?", (g["profil_id"],)).fetchone()[0].casefold()
        pid = next((p["id"] for p in alt.execute("SELECT id, name FROM profil") if p["name"].casefold() == name), None)
        for z in alt.execute("SELECT id FROM geschichte WHERE besitzer=?", (pid,)).fetchall():
            yield _export(con, g, json.dumps(sammeln(alt, z["id"]), ensure_ascii=False))
    finally:
        alt.close()


async def hochgeladen(request: Request, g=Depends(ich)):
    """Schreibt den Rumpf in eine Datei statt in den Arbeitsspeicher."""
    ordner = db.datenordner() / "talevault.db-eingang"  # vom Muster talevault.db* aus der Sicherung ausgeschlossen
    ordner.mkdir(exist_ok=True)
    fd, name = tempfile.mkstemp(dir=ordner)
    try:
        n = 0
        with os.fdopen(fd, "wb") as f:
            async for s in request.stream():
                n += len(s)
                if n > MAX_DATEI:
                    raise fehler(413, "zu_gross")
                f.write(s)
        yield Path(name)
    finally:
        for p in ordner.glob(Path(name).name + "*"):
            p.unlink(missing_ok=True)


@api.post("/eingang")
def hereinlegen(request: Request, g=Depends(ich), con=Depends(verbindung), pfad: Path = Depends(hochgeladen)):
    """Eine Datei als roher Rumpf. Ihr Name steht im Kopf X-Datei, nie in der Adresse."""
    name = unquote(request.headers.get("x-datei", ""))[:300]
    with pfad.open("rb") as f:
        anfang = f.read(16)
    zahl = {"neu": 0, "da": 0, "unlesbar": 0, "uebersprungen": 0}
    with transaktion(con):
        try:
            if anfang[:4] in (b"PK\x03\x04", b"PK\x05\x06"):
                stand = _zip(con, g, pfad)
            elif anfang.startswith(b"SQLite format 3"):
                stand = _kopie(con, g, pfad)
            else:
                stand = [_versuch(_text, con, g, pfad.read_bytes(), name) if pfad.stat().st_size <= MAX_TEXT * 4 else "unlesbar"]
            for s in stand:
                zahl[s] += 1
        except (zipfile.BadZipFile, db.sqlite3.DatabaseError, EOFError, RuntimeError):
            raise fehler(422, "datei") from None
    return zahl


def _lage(con, g, z) -> dict:
    """Fragen, die sich mit dem Bestand ändern, werden jedes Mal neu gestellt."""
    fragen, da = json.loads(z["fragen"]), None
    if z["art"] == "text":
        da = vorhanden(con, g, z["hash"], z["sw_titel"], z["sw_erstellt"])
        if da:
            fragen.append("gleich" if da["gleich"] else "papierkorb_stand" if da["papierkorb"] else "stand")
    elif con.execute("SELECT 1 FROM geschichte WHERE besitzer=? AND (id=? OR aus=?)", (g["profil_id"], z["aus"], z["aus"])).fetchone():
        fragen.append("doppelt")
    return {"fragen": fragen, "zu": da["id"] if da else None}


def _eintrag(con, g, eid: str):
    z = con.execute("SELECT * FROM eingang WHERE id=? AND profil_id=?", (eid, g["profil_id"])).fetchone()
    if not z:
        raise fehler(404, "eingang")
    return z


@api.get("/eingang")
def liste(g=Depends(ich), con=Depends(verbindung)):
    return [{**{s: z[s] for s in ("id", "art", "titel", "sw_erstellt", "kapitel", "worte", "zeit")}, **_lage(con, g, z)} for z in con.execute(
        "SELECT id, art, titel, sw_titel, sw_erstellt, aus, hash, kapitel, worte, fragen, zeit FROM eingang WHERE profil_id=? ORDER BY titel COLLATE NOCASE, id",
        (g["profil_id"],)).fetchall()]


@api.get("/eingang/{eid}")
def eintrag(eid: str, g=Depends(ich), con=Depends(verbindung)):
    z = _eintrag(con, g, eid)
    if z["art"] != "text":
        raise fehler(404, "eingang")
    return {"id": eid, "titel": z["titel"], "text": z["inhalt"], **_lage(con, g, z)}


class Uebernehmen(Eingabe):
    trotzdem: bool = False


@api.post("/eingang/{eid}/uebernehmen")
def uebernehmen(eid: str, e: Uebernehmen, g=Depends(ich), con=Depends(verbindung)):
    """Ohne Rückfrage nur, was eindeutig ist. Offene Fragen beantwortet die Vorschau, bei einem eigenen Export genügt „trotzdem“."""
    z = _eintrag(con, g, eid)
    if z["art"] == "text":
        if _lage(con, g, z)["fragen"]:
            raise fehler(409, "fragen")
        q = con.execute("SELECT anfuehrung FROM profil WHERE id=?", (g["profil_id"],)).fetchone()[0]
        return importieren(ImportFertig(text=z["inhalt"], anfuehrung=q, titel=z["titel"], nur_neue=True, eingang=eid), g, con)
    d = Geschichte.model_validate_json(z["inhalt"])
    with transaktion(con):
        z = _eintrag(con, g, eid)  # zweimal getippt legt nicht zweimal an
        if _lage(con, g, z)["fragen"] and not e.trotzdem:
            raise fehler(409, "fragen")
        gid = _anlegen(con, g, d)
        con.execute("DELETE FROM eingang WHERE id=?", (eid,))
    ablage.schreiben(con, gid)
    return {"id": gid}


@api.delete("/eingang/{eid}")
def herausnehmen(eid: str, g=Depends(ich), con=Depends(verbindung)):
    _eintrag(con, g, eid)
    con.execute("DELETE FROM eingang WHERE id=? AND profil_id=?", (eid, g["profil_id"]))
    return {}
