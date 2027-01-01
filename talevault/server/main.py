"""TaleVault-Server: liefert die PWA und die Schnittstelle."""
import hashlib
import json
import logging
import os
import traceback
from contextlib import asynccontextmanager
from pathlib import Path

from fastapi import FastAPI
from fastapi.exceptions import RequestValidationError
from fastapi.responses import JSONResponse, RedirectResponse, Response
from fastapi.staticfiles import StaticFiles

from . import db
from .anmeldung import FARBEN, Einrichtung, PinReset
from .api import api
from .eingang import MAX_DATEI
from . import bearbeiten, sicherung  # noqa: F401  melden ihre Wege bei api an

log = logging.getLogger("talevault")
WWW = Path(__file__).resolve().parent.parent / "www"
MAX_RUMPF = 24_000_000  # 5 Millionen Zeichen Text, als JSON kodiert
KOPF = [(k.encode(), v.encode()) for k, v in {
    "content-security-policy": "default-src 'self'; img-src 'self' data: blob:; style-src 'self' 'unsafe-inline'; object-src 'none'; base-uri 'none'; "
                               "form-action 'self'; frame-ancestors 'none'",
    "x-content-type-options": "nosniff", "referrer-policy": "no-referrer", "x-frame-options": "DENY"}.items()]


def version() -> str:
    try:
        for z in (Path(__file__).resolve().parent.parent / "config.yaml").read_text("utf-8").splitlines():
            if z.startswith("version:"):
                return z.split(":", 1)[1].strip().strip("\"'")
    except OSError:
        pass
    return "entwicklung"


class Schutz:
    """Äußerste Schicht: Sicherheitsköpfe, Größenlimit, Schutz vor fremden Seiten, Fehler ohne Inhalt im Protokoll."""

    def __init__(self, app):
        self.app = app

    async def __call__(self, scope, receive, send):
        if scope["type"] != "http":
            return await self.app(scope, receive, send)
        kopf, pfad, begonnen = dict(scope["headers"]), scope["path"], False

        async def senden(m):
            nonlocal begonnen
            if m["type"] == "http.response.start":
                begonnen = True
                m["headers"] = [*m.get("headers", []), *KOPF, (b"cache-control", b"no-store" if pfad.startswith("/api/") else b"no-cache")]
            await send(m)

        async def ablehnen(status, code):
            await JSONResponse({"detail": {"code": code}}, status)(scope, receive, senden)

        if scope["method"] not in ("GET", "HEAD") and pfad.startswith("/api/"):
            # Fremde Seiten können diesen Kopf nicht setzen, ohne dass der Browser vorher fragt. Die Antwort darauf wäre Nein.
            if b"x-talevault" not in kopf:
                return await ablehnen(403, "herkunft")
            grenze = MAX_DATEI if pfad == "/api/eingang" else MAX_RUMPF
            if b"transfer-encoding" in kopf or int(kopf.get(b"content-length", b"0") or 0) > grenze:
                return await ablehnen(413, "zu_gross")
        try:
            await self.app(scope, receive, senden)
        except Exception as e:
            # Nie die Meldung selbst: Sie kann Geschichtentext enthalten. Art und Stelle reichen zur Suche.
            s = traceback.extract_tb(e.__traceback__)[-1]
            log.error("Fehler %s in %s:%s", type(e).__name__, Path(s.filename).name, s.lineno)
            if not begonnen:
                await ablehnen(500, "server")


class Antwort(JSONResponse):
    def render(self, content) -> bytes:
        # Halbe Emojis aus kaputten Exporten dürfen die Antwort nicht scheitern lassen.
        return json.dumps(content, ensure_ascii=False, allow_nan=False, separators=(",", ":")).encode("utf-8", "replace")


@asynccontextmanager
async def leben(app):
    db.einrichten()
    con = db.verbinden()
    n = con.execute("SELECT count(*) FROM profil").fetchone()[0]
    if n < FARBEN:
        log.warning("Einrichtungscode für ein neues Profil: %s", Einrichtung.neu())
    if name := os.environ.get("TALEVAULT_PIN_RESET", ""):
        if code := PinReset.neu(con, name):
            log.warning("Einmalcode für eine neue PIN: %s. Danach die Option pin_reset_profile wieder leeren", code)
        else:
            log.error("pin_reset_profile: Ein Profil mit diesem Namen gibt es nicht")
    con.close()
    yield
    try:
        # Bei angehaltenem Add-on ruft Home Assistant backup_pre nicht auf. Die Kopie muss dann schon stimmen.
        db.kopieren()
    except Exception as e:
        log.error("Sicherungskopie beim Beenden nicht geschrieben: %s", type(e).__name__)


app = FastAPI(title="TaleVault", docs_url=None, redoc_url=None, openapi_url=None, lifespan=leben, default_response_class=Antwort)


@app.exception_handler(RequestValidationError)
async def ungueltig(request, e):
    # FastAPI schickt sonst die Eingabe selbst zurück.
    return JSONResponse({"detail": {"code": "eingabe"}}, 422)


@app.exception_handler(Exception)
async def unerwartet(request, e):
    # Starlette reicht die Ausnahme danach weiter, protokolliert wird sie erst in Schutz.
    return JSONResponse({"detail": {"code": "server"}}, 500)


@app.get("/health")
def health():
    return {"status": "ok", "version": version()}


@app.post("/teilen")
def teilen():
    """Geteilte Dateien nimmt der Service Worker an. Kommt die Anfrage hier an, lief er nicht, und die Datei wird nicht gelesen."""
    return RedirectResponse("/?teilen=fehler", 303)


@app.get("/sw.js")
def service_worker():
    """Der Service Worker mit der Liste aller Dateien. Ändert sich eine, ändert sich die Version, und das Handy lädt die App neu."""
    h, dateien = hashlib.sha256(), []
    for p in sorted(WWW.rglob("*")):
        if p.is_file() and p.suffix != ".txt":
            h.update(p.relative_to(WWW).as_posix().encode() + b"\0" + p.read_bytes())
            dateien.append("/" + p.relative_to(WWW).as_posix())
    dateien = ["/"] + [d for d in dateien if d not in ("/sw.js", "/index.html")]
    text = (WWW / "sw.js").read_text("utf-8").replace('const VERSION="",DATEIEN=[];', f'const VERSION="{h.hexdigest()[:16]}",DATEIEN={json.dumps(dateien)};')
    return Response(text, media_type="text/javascript")


app.include_router(api)
app.mount("/", StaticFiles(directory=WWW, html=True, check_dir=False))
app = Schutz(app)


def starten():
    import uvicorn
    logging.basicConfig(level=logging.INFO, format="%(asctime)s %(levelname)s %(message)s")
    # Ab Werk nur im Container erreichbar, nach außen geht es allein über HTTPS von Tailscale. Kein Zugriffsprotokoll.
    uvicorn.run(app, host=os.environ.get("TALEVAULT_HOST", "127.0.0.1"), port=int(os.environ.get("TALEVAULT_PORT", "8110")),
                access_log=False, log_config=None, server_header=False, proxy_headers=False)
