"""Profile, PIN, Geräte und Sperre."""
import hashlib
import hmac
import secrets
import time

from fastapi import Depends, HTTPException, Request

from .db import transaktion, verbinden

COOKIE = "tv_geraet"
FARBEN = 2          # so viele Bandfarben und damit Profile gibt es
FREI = 5            # Fehlversuche ohne Wartezeit
_ALPHABET = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789"


def jetzt() -> int:
    return int(time.time())


def fehler(status: int, code: str, **mehr):
    return HTTPException(status, {"code": code, **mehr})


def verbindung():
    con = verbinden()
    try:
        yield con
    finally:
        con.close()


# --- Einrichtungscode: steht nur im Protokoll des Add-ons, solange noch ein Profil fehlt

class Einrichtung:
    code = ""

    @classmethod
    def neu(cls):
        cls.code = "".join(secrets.choice(_ALPHABET) for _ in range(8))
        return cls.code


class PinReset:
    """Wer Home Assistant verwaltet, trägt den Profilnamen in die Optionen ein. Der Code steht dann im Protokoll und gilt einmal."""
    code, profil = "", None

    @classmethod
    def neu(cls, con, name: str):
        cls.code, cls.profil = "", None
        if not (name := name.strip()):
            return ""
        z = next((p for p in con.execute("SELECT id, name FROM profil") if p["name"].casefold() == name.casefold()), None)
        if z:
            cls.profil, cls.code = z["id"], "".join(secrets.choice(_ALPHABET) for _ in range(8))
        return cls.code


# --- PIN

def _scrypt(pin: str, salz: bytes) -> bytes:
    return hashlib.scrypt(pin.encode(), salt=salz, n=2**14, r=8, p=1, dklen=32)


def pin_hash(pin: str) -> str:
    salz = secrets.token_bytes(16)
    return f"{salz.hex()}${_scrypt(pin, salz).hex()}"


def pin_pruefen(con, profil_id: int, pin: str):
    """Zählt den Versuch, bevor gerechnet wird. So helfen auch viele gleichzeitige Versuche nicht."""
    with transaktion(con):
        p = con.execute("SELECT pin_hash, fehlversuche, wartet_bis FROM profil WHERE id=?", (profil_id,)).fetchone()
        if not p:
            raise fehler(404, "profil")
        if p["wartet_bis"] > jetzt():
            raise fehler(429, "warten", sekunden=p["wartet_bis"] - jetzt())
        n = p["fehlversuche"] + 1
        bis = jetzt() + min(3600, 30 * 2 ** min(n - FREI, 10)) if n >= FREI else 0
        con.execute("UPDATE profil SET fehlversuche=?, wartet_bis=? WHERE id=?", (n, bis, profil_id))
    salz, soll = p["pin_hash"].split("$")
    if not hmac.compare_digest(_scrypt(pin, bytes.fromhex(salz)).hex(), soll):
        raise fehler(401, "pin", sekunden=max(0, bis - jetzt()), uebrig=max(0, FREI - n))
    con.execute("UPDATE profil SET fehlversuche=0, wartet_bis=0 WHERE id=?", (profil_id,))


# --- Geräte

def _hash(token: str) -> str:
    return hashlib.sha256(token.encode()).hexdigest()


def geraet_zu(con, request: Request):
    token = request.cookies.get(COOKIE)
    return con.execute(
        "SELECT g.*, p.sperre_min FROM geraet g JOIN profil p ON p.id=g.profil_id WHERE g.token_hash=? AND g.abgemeldet IS NULL",
        (_hash(token),)).fetchone() if token else None


def ist_gesperrt(g) -> bool:
    return bool(g["gesperrt"]) or (g["sperre_min"] > 0 and jetzt() - g["beruehrt"] >= g["sperre_min"] * 60)


def geraet_oeffnen(con, request, response, profil_id: int, bezeichnung: str):
    """Nach richtiger PIN. Dasselbe Gerät behält sein Token: Käme die Antwort mit einem neuen nicht an, gälte das Handy als abgemeldet
    und würde seine Kopien löschen."""
    t, alt = jetzt(), geraet_zu(con, request)
    token = request.cookies[COOKIE] if alt and alt["profil_id"] == profil_id else secrets.token_urlsafe(32)
    with transaktion(con):
        if alt and alt["profil_id"] == profil_id:
            con.execute("UPDATE geraet SET gesperrt=0, beruehrt=?, zuletzt_gesehen=? WHERE id=?", (t, t, alt["id"]))
        else:
            if alt:  # ein Handy gehört immer nur zu einem Profil
                con.execute("UPDATE geraet SET abgemeldet=? WHERE id=?", (t, alt["id"]))
            con.execute("INSERT INTO geraet (id, profil_id, token_hash, bezeichnung, angelegt, zuletzt_gesehen, beruehrt) VALUES (?,?,?,?,?,?,?)",
                        (secrets.token_hex(8), profil_id, _hash(token), bezeichnung, t, t, t))
    response.set_cookie(COOKIE, token, max_age=400 * 86400, httponly=True, secure=True, samesite="lax", path="/")


def geraet(request: Request, con=Depends(verbindung)):
    """Das angemeldete Gerät, auch wenn es gesperrt ist. Nur für Meldungen, auf die nichts Lesbares zurückkommt."""
    if not (g := geraet_zu(con, request)):
        raise fehler(401, "anmelden")
    return g


def ich(request: Request, con=Depends(verbindung)):
    """Das angemeldete, nicht gesperrte Gerät samt Profil. Jede geschützte Abfrage hängt hieran."""
    g = geraet_zu(con, request)
    if not g:
        raise fehler(401, "anmelden")
    if ist_gesperrt(g):
        raise fehler(423, "gesperrt")
    if jetzt() - g["zuletzt_gesehen"] > 60:
        con.execute("UPDATE geraet SET zuletzt_gesehen=? WHERE id=?", (jetzt(), g["id"]))
    return g
