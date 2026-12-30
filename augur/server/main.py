"""Augur-Server: Abgleich-Schnittstelle (docs/sync-api.md im Repo Cyborg11/Augur) und Auslieferung der PWA.

Der Server ist dünn: Er prüft den Umschlag eines Ereignisses, speichert und liefert aus. Den ``inhalt`` liest er nie,
Spielregeln stehen nur in der Engine der App.
"""
from __future__ import annotations

import json
import logging
import os
import re
import sys
from contextlib import asynccontextmanager
from pathlib import Path
from typing import Annotated, Any, Literal

from fastapi import Depends, FastAPI, HTTPException, Query, Request, Response, WebSocket
from fastapi.concurrency import run_in_threadpool
from fastapi.responses import StreamingResponse
from fastapi.staticfiles import StaticFiles
from pydantic import AfterValidator, BaseModel, ConfigDict, Field, ValidationError, field_validator

from .bild import Art, BildFehler, Modelle
from .devices import Devices, FREIGEGEBEN, WARTET
from .live import Karten, Live, MITSPIELEN, Verbindung
from .store import Store, now_utc
from .version import read_version

API_VERSION = 1
MAX_BODY = 1024 * 1024            # Körper von POST /events
MAX_EVENTS = 500                  # Ereignisse je Stapel
MAX_INHALT = 16 * 1024            # inhalt als JSON-Text, in Bytes (UTF-8)
LIMIT_DEFAULT, LIMIT_MAX = 500, 1000
SEQ_MAX = 2**63 - 1               # größte Ganzzahl in SQLite
MAX_BODY_KLEIN = 4 * 1024         # Körper aller anderen Aufrufe
MAX_BODY_TISCH = 128 * 1024       # sechs Spieler mit Bild
MAX_BODY_BILD = 4 * 1024 * 1024    # die App verkleinert das Foto vorher
MITSPIELER_ART = "runde.eigene_ansage"   # die einzige Art, die ein Mitspieler senden darf
# Über Home Assistant (Ingress) kommt jede Anfrage von dieser Adresse, der Nutzer ist dann dort schon angemeldet.
INGRESS_IP = "172.30.32.2"
ADMIN_GRUPPE = "system-admin"     # Kennung der Gruppe "Administratoren", der Besitzer gehört immer dazu

# Muster aus sync-api.md. Ziffern sind dort ASCII-Ziffern, deshalb hier [0-9] statt \d.
UUID_RE = re.compile(r"[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}")
ZEIT_RE = re.compile(r"[0-9]{4}-[0-9]{2}-[0-9]{2}T[0-9]{2}:[0-9]{2}:[0-9]{2}(\.[0-9]{1,3})?Z")
SCHLUESSEL_RE = re.compile(r"[A-Za-z0-9_-]{43}")      # 32 zufällige Bytes in base64url
ART_RE = re.compile(r"[a-z][a-z0-9_]*(\.[a-z][a-z0-9_]*)*")

API_PATHS = ("/events", "/health", "/export", "/geraete", "/tisch", "/bild")
IMMUTABLE = "public, max-age=31536000, immutable"
# Eigene Tabelle statt mimetypes: Unter Windows liefert die Registry für .js mitunter text/plain, und .webmanifest kennt Python nicht.
TYPES = {
    ".html": "text/html; charset=utf-8",
    ".js": "text/javascript; charset=utf-8",
    ".mjs": "text/javascript; charset=utf-8",
    ".css": "text/css; charset=utf-8",
    ".json": "application/json; charset=utf-8",
    ".map": "application/json; charset=utf-8",
    ".txt": "text/plain; charset=utf-8",
    ".webmanifest": "application/manifest+json; charset=utf-8",
    ".svg": "image/svg+xml",
    ".png": "image/png",
    ".webp": "image/webp",
    ".ico": "image/x-icon",
    ".woff2": "font/woff2",
}

log = logging.getLogger("augur")
if not log.handlers:              # uvicorn richtet nur seine eigenen Logger ein
    _handler = logging.StreamHandler(sys.stderr)
    _handler.setFormatter(logging.Formatter("%(levelname)s:     %(message)s"))
    log.addHandler(_handler)
    log.setLevel(logging.INFO)
    log.propagate = False


class Ereignis(BaseModel):
    """Umschlag eines Ereignisses. Alle Felder sind Pflicht, weitere werden abgewiesen."""

    model_config = ConfigDict(extra="forbid", strict=True)

    id: str
    partie: str | None
    geraet: str
    zeit: str
    art: str = Field(min_length=1, max_length=64)
    inhalt: dict[str, Any]

    @field_validator("id", "geraet")
    @classmethod
    def _uuid(cls, v: str) -> str:
        if not UUID_RE.fullmatch(v):
            raise ValueError("keine UUID in Kleinschreibung")
        return v

    @field_validator("partie")
    @classmethod
    def _uuid_or_null(cls, v: str | None) -> str | None:
        if v is not None and not UUID_RE.fullmatch(v):
            raise ValueError("keine UUID in Kleinschreibung")
        return v

    @field_validator("zeit")
    @classmethod
    def _zeit(cls, v: str) -> str:
        if not ZEIT_RE.fullmatch(v):
            raise ValueError("kein Zeitpunkt der Form 2026-12-25T19:30:00.000Z")
        return v

    @field_validator("art")
    @classmethod
    def _art(cls, v: str) -> str:
        if not ART_RE.fullmatch(v):
            raise ValueError("passt nicht zum Muster für die Art")
        return v


class Stapel(BaseModel):
    model_config = ConfigDict(extra="forbid", strict=True)

    ereignisse: list[Ereignis] = Field(min_length=1, max_length=MAX_EVENTS)


def _uuid(v: str) -> str:
    if not UUID_RE.fullmatch(v):
        raise ValueError("keine UUID in Kleinschreibung")
    return v


def _name(v: str) -> str:
    v = " ".join(v.split())
    if not 1 <= len(v) <= 60 or not v.isprintable():
        raise ValueError("Name ist leer, länger als 60 Zeichen oder enthält Steuerzeichen")
    return v


class Anfrage(BaseModel):
    """Ein Gerät bittet um Freigabe."""

    model_config = ConfigDict(extra="forbid", strict=True)

    geraet: Annotated[str, AfterValidator(_uuid)]
    name: Annotated[str, AfterValidator(_name)]


class GeraetAendern(BaseModel):
    model_config = ConfigDict(extra="forbid", strict=True)

    status: Literal["freigegeben", "gesperrt"] | None = None
    name: Annotated[str, AfterValidator(_name)] | None = None


class TischOeffnen(BaseModel):
    """Wer am Tisch sitzt. Die Angaben sind für den Server undurchsichtig, er gibt sie den Mitspielern weiter."""

    model_config = ConfigDict(extra="forbid", strict=True)

    spieler: list[dict[str, Any]] = Field(max_length=12)


def _reject_constant(name: str):
    raise ValueError(f"{name} ist kein gültiges JSON")


def _errors(exc: ValidationError) -> list[dict]:
    """Fehlerliste ohne die gesendeten Werte: Der Inhalt eines Ereignisses gehört nicht in eine Fehlermeldung."""
    return [{"loc": list(e["loc"]), "msg": e["msg"], "type": e["type"]} for e in exc.errors(include_url=False, include_input=False)]


async def read_body(request: Request, limit: int) -> bytes:
    """Liest den Körper und bricht ab, sobald er die Grenze überschreitet (413)."""
    too_large = HTTPException(status_code=413, detail=f"Körper der Anfrage über {limit // 1024} KiB")
    declared = request.headers.get("content-length", "")
    if declared.isdigit() and int(declared) > limit:
        raise too_large
    chunks, size = [], 0
    async for chunk in request.stream():
        size += len(chunk)
        if size > limit:
            raise too_large
        chunks.append(chunk)
    return b"".join(chunks)


def parse_model[M: BaseModel](model: type[M], body: bytes) -> M:
    """Liest den Körper als JSON und prüft ihn. Jeder Fehler ist ein 422."""
    try:
        data = json.loads(body.decode("utf-8"), parse_constant=_reject_constant)
    except (ValueError, RecursionError):
        raise HTTPException(status_code=422, detail="Körper ist kein gültiges JSON") from None
    try:
        return model.model_validate(data)
    except ValidationError as exc:
        raise HTTPException(status_code=422, detail=_errors(exc)) from None
    except RecursionError:
        raise HTTPException(status_code=422, detail="Körper ist zu tief verschachtelt") from None


def bearer(request: Request) -> str | None:
    """Schlüssel aus dem Kopf ``Authorization: Bearer …``, sofern er die richtige Form hat."""
    scheme, _, key = request.headers.get("authorization", "").partition(" ")
    return key if scheme.lower() == "bearer" and SCHLUESSEL_RE.fullmatch(key) else None


def lies_ansage(roh: object, partie: str) -> dict:
    """Prüft das Ereignis eines Mitspielers und gibt die Zeile für den Speicher zurück. ``ValueError`` nennt den Grund der Ablehnung."""
    try:
        e = Ereignis.model_validate(roh)
        inhalt = json.dumps(e.inhalt, ensure_ascii=False, separators=(",", ":"), allow_nan=False)
        inhalt.encode("utf-8")
    except (ValidationError, ValueError, RecursionError):
        raise ValueError("Das Ereignis ist ungültig") from None
    if e.partie != partie or e.art != MITSPIELER_ART:
        raise ValueError("Mitspieler dürfen nur ihre Ansage in dieser Partie eintragen")
    return {"id": e.id, "partie": e.partie, "geraet": e.geraet, "zeit": e.zeit, "art": e.art, "inhalt": inhalt}


def parse_stapel(body: bytes) -> list[dict]:
    """Prüft den Stapel und gibt die Zeilen für den Speicher zurück. Jeder Fehler weist den ganzen Stapel ab (422)."""
    stapel = parse_model(Stapel, body)
    rows = []
    for i, e in enumerate(stapel.ereignisse):
        try:
            inhalt = json.dumps(e.inhalt, ensure_ascii=False, separators=(",", ":"), allow_nan=False)
            size = len(inhalt.encode("utf-8"))
        except (ValueError, RecursionError):      # Zahl außerhalb von JSON (1e999), ungültiges Zeichen, zu tief verschachtelt
            raise HTTPException(status_code=422, detail=[{"loc": ["ereignisse", i, "inhalt"], "msg": "kein gültiges JSON-Objekt", "type": "inhalt"}]) from None
        if size > MAX_INHALT:
            raise HTTPException(status_code=422, detail=[{"loc": ["ereignisse", i, "inhalt"], "msg": "inhalt über 16 KiB", "type": "inhalt_zu_gross"}])
        rows.append({"id": e.id, "partie": e.partie, "geraet": e.geraet, "zeit": e.zeit, "art": e.art, "inhalt": inhalt})
    return rows


class WebFiles(StaticFiles):
    """Dateien der gebauten PWA. Was unter ``assets/`` liegt, trägt einen Hash im Namen und darf für immer im Cache bleiben.
    Alles andere (Seite, Service Worker, Manifest, Icons) fragt der Browser jedes Mal nach."""

    async def get_response(self, path, scope):
        resp = await super().get_response(path, scope)
        rel = Path(path).as_posix().lstrip("/")
        resp.headers["Cache-Control"] = IMMUTABLE if rel.startswith("assets/") and resp.status_code in (200, 304) else "no-cache"
        if resp.status_code == 200:
            served = Path(getattr(resp, "path", "") or path)       # bei "/" liefert StaticFiles die index.html
            ctype = TYPES.get(served.suffix.lower())
            if ctype:
                resp.headers["Content-Type"] = ctype
        return resp


class MitspielerDateien(WebFiles):
    """Nur die Seite für Mitspieler und was sie braucht. Die volle App gibt es an diesem Port nicht."""

    async def get_response(self, path, scope):
        rel = Path(path).as_posix().strip("/")
        if rel in ("", "."):
            rel = MITSPIELER_SEITE
        if rel != MITSPIELER_SEITE and not rel.startswith("assets/") and not re.fullmatch(r"[a-z0-9-]+\.(png|svg|ico)", rel):
            raise HTTPException(status_code=404)
        resp = await super().get_response(rel, scope)
        resp.headers["Content-Security-Policy"] = "default-src 'self'; img-src 'self' data:; style-src 'self' 'unsafe-inline'; frame-ancestors 'none'; base-uri 'none'"
        return resp


MITSPIELER_SEITE = "mitspieler.html"


def create_app(data_dir: str | Path | None = None, www_dir: str | Path | None = None) -> FastAPI:
    data_dir = Path(data_dir or os.environ.get("AUGUR_DATA", "/data"))
    www_dir = Path(www_dir or os.environ.get("AUGUR_WWW") or Path(__file__).resolve().parent.parent / "www")
    version = read_version()
    # Die Browsertests stellen Home Assistant auf dem eigenen Rechner nach. Im Add-on bleibt es bei der festen Adresse.
    ingress_ip = os.environ.get("AUGUR_INGRESS_IP") or INGRESS_IP
    store = Store(data_dir / "augur.db")
    devices = Devices(store)
    karten = Karten(store)
    live = Live(store, lies_ansage)
    modelle = Modelle.aus_umgebung()
    # Adresse des Ports für Mitspieler, wie sie im QR-Code steht. run.sh trägt sie ein, leer heißt: Der Port ist aus.
    tisch_adresse = os.environ.get("AUGUR_TISCH_ADRESSE", "").rstrip("/") or None

    @asynccontextmanager
    async def lifespan(app: FastAPI):
        log.info("Augur %s, Schnittstelle %s, Daten in %s, %s Ereignisse", version or "?", API_VERSION, data_dir, store.count())
        yield
        store.close()

    app = FastAPI(title="Augur", lifespan=lifespan, docs_url=None, redoc_url=None, openapi_url=None)
    app.state.store = store
    app.state.tisch = create_tisch_app(www_dir, version, store, karten, live)

    @app.middleware("http")
    async def headers(request: Request, call_next):
        resp = await call_next(request)
        resp.headers.setdefault("X-Content-Type-Options", "nosniff")
        resp.headers.setdefault("Referrer-Policy", "no-referrer")
        if request.url.path.startswith(API_PATHS):          # auch Fehlerantworten der Schnittstelle bleiben nie im Cache
            resp.headers["Cache-Control"] = "no-store"
        return resp

    def ueber_home_assistant(request: Request | WebSocket) -> bool:
        """Beides muss stimmen. Die Adresse ist die echte Gegenstelle, weil run.sh uvicorn mit --no-proxy-headers startet:
        Ein Gerät kann sie nicht über X-Forwarded-For vortäuschen."""
        return request.client is not None and request.client.host == ingress_ip and "x-ingress-path" in request.headers

    def ist_admin(request: Request | WebSocket) -> bool:
        """Die Gruppen des Nutzers trägt der Supervisor ein, mitgeschickte Köpfe dieses Namens verwirft er.
        Fehlt die Angabe, etwa bei einem älteren Supervisor, gilt niemand als Administrator."""
        return ueber_home_assistant(request) and ADMIN_GRUPPE in request.headers.get("x-remote-user-groups", "").split(",")

    def lesen(request: Request) -> None:
        """Lesen dürfen alle Nutzer von Home Assistant und freigegebene Geräte."""
        if not ueber_home_assistant(request):
            schreiben(request)

    def schreiben(request: Request) -> None:
        """Eintragen dürfen Administratoren von Home Assistant und freigegebene Geräte."""
        if ist_admin(request):
            return
        status = devices.status(bearer(request))
        if status is None:
            raise HTTPException(status_code=401, detail="Gerät nicht angemeldet", headers={"WWW-Authenticate": "Bearer"})
        if status != FREIGEGEBEN:
            raise HTTPException(status_code=403, detail="Gerät wartet auf Freigabe" if status == WARTET else "Gerät gesperrt")

    def verwaltung(request: Request) -> None:
        if not ist_admin(request):
            raise HTTPException(status_code=403, detail="Geräte verwalten nur Administratoren in Home Assistant")

    @app.get("/health")
    def health(request: Request):
        return {"status": "ok", "name": "augur", "version": version, "api": API_VERSION, "verwaltung": ist_admin(request)}

    @app.post("/geraete")
    async def post_geraete(request: Request):
        key = bearer(request)
        if key is None:
            raise HTTPException(status_code=401, detail="Schlüssel des Geräts fehlt", headers={"WWW-Authenticate": "Bearer"})
        a = parse_model(Anfrage, await read_body(request, MAX_BODY_KLEIN))
        return await run_in_threadpool(devices.request, key, a.geraet, a.name)

    @app.get("/geraete", dependencies=[Depends(verwaltung)])
    def get_geraete():
        return {"geraete": devices.list()}

    @app.post("/geraete/{nr}", dependencies=[Depends(verwaltung)])
    async def post_geraet(nr: int, request: Request):
        a = parse_model(GeraetAendern, await read_body(request, MAX_BODY_KLEIN))
        if not 0 < nr <= SEQ_MAX or not await run_in_threadpool(devices.update, nr, a.status, a.name):
            raise HTTPException(status_code=404, detail="Dieses Gerät gibt es nicht")
        if a.status:
            log.info("Gerät %s: %s", nr, a.status)
        return {"geraete": await run_in_threadpool(devices.list)}

    @app.get("/export", dependencies=[Depends(lesen)])
    def export():
        """Sicherung. Der gespeicherte JSON-Text der Inhalte geht unverändert hinaus, deshalb entsteht die Antwort als Text."""
        def zeilen():
            yield f'{{"format":"augur-sicherung","version":1,"erstellt":"{now_utc()}","ereignisse":['
            for i, (*kopf, inhalt) in enumerate(rows):
                felder = json.dumps(dict(zip(("id", "partie", "geraet", "zeit", "art"), kopf)), ensure_ascii=False)
                yield f'{"," if i else ""}\n{felder[:-1]},"inhalt":{inhalt}}}'
            yield "\n]}\n"

        rows = store.export()
        return StreamingResponse(zeilen(), media_type="application/json", headers={"Content-Disposition": 'attachment; filename="augur-sicherung.json"'})

    @app.post("/events", dependencies=[Depends(schreiben)])
    async def post_events(request: Request):
        rows = parse_stapel(await read_body(request, MAX_BODY))
        neu, bekannt, marke = await run_in_threadpool(store.add, rows)
        live.melde({r["partie"] for r in rows if r["partie"]})
        log.info("POST /events: %s neu, %s bekannt, Marke %s", neu, bekannt, marke)
        return {"neu": neu, "bekannt": bekannt, "marke": marke}

    @app.get("/events", dependencies=[Depends(lesen)])
    def get_events(since: int = Query(default=0, ge=0, le=SEQ_MAX), limit: int = Query(default=LIMIT_DEFAULT, ge=1, le=LIMIT_MAX)):
        rows, weitere = store.since(since, limit)
        for r in rows:
            r["inhalt"] = json.loads(r["inhalt"])       # als JSON-Text gespeichert, als Objekt ausgeliefert; ausgewertet wird er nicht
        return {"ereignisse": rows, "marke": rows[-1]["seq"] if rows else since, "weitere": weitere}

    @app.post("/tisch/{partie}", dependencies=[Depends(schreiben)])
    async def post_tisch(partie: str, request: Request):
        a = parse_model(TischOeffnen, await read_body(request, MAX_BODY_TISCH))
        if not UUID_RE.fullmatch(partie):
            raise HTTPException(status_code=422, detail="Kennung der Partie ist ungültig")
        neue = await run_in_threadpool(karten.neu, partie, json.dumps(a.spieler, ensure_ascii=False))
        return {**neue, "adresse": tisch_adresse}

    @app.delete("/tisch/{partie}", status_code=204, dependencies=[Depends(schreiben)])
    async def delete_tisch(partie: str):
        await run_in_threadpool(karten.schliesse, partie)
        live.melde([partie])                              # weckt die Verbindungen, sie merken dann, dass ihre Karte nicht mehr gilt
        return Response(status_code=204)

    @app.get("/bild", dependencies=[Depends(lesen)])
    def get_bild():
        return {"modelle": modelle.liste()}

    @app.post("/bild", dependencies=[Depends(schreiben)])
    async def post_bild(request: Request, art: Art, modell: Literal["ollama", "cloud"]):
        if modell not in [m["id"] for m in modelle.liste()]:
            raise HTTPException(status_code=501, detail="Dieses Bildmodell ist im Add-on nicht eingerichtet")
        bild = await read_body(request, MAX_BODY_BILD)
        if not bild.startswith(b"\xff\xd8\xff"):
            raise HTTPException(status_code=415, detail="Das Bild ist kein JPEG")
        try:
            gelesen = await modelle.lies(modell, art, bild)
        except BildFehler as exc:
            log.warning("POST /bild: %s", exc)
            raise HTTPException(status_code=502, detail=str(exc)) from None
        log.info("POST /bild: %s Spieler, %s Runden gelesen (%s)", len(gelesen.namen), len(gelesen.runden), modell)
        return gelesen.model_dump()

    @app.websocket("/live/{partie}")
    async def live_geraet(ws: WebSocket, partie: str):
        hallo = await live.begruessung(ws)
        if hallo is None:
            return
        schluessel = hallo.get("schluessel")
        schluessel = schluessel if isinstance(schluessel, str) and SCHLUESSEL_RE.fullmatch(schluessel) else None
        zu_hause = ueber_home_assistant(ws)

        def darf() -> bool:
            return zu_hause or devices.status(schluessel) == FREIGEGEBEN

        if not await run_in_threadpool(darf):
            await live.lehne_ab(ws)
            return
        marke = hallo["since"] if hallo.get("since") is not None else await run_in_threadpool(store.marke)
        await live.bediene(Verbindung(ws, partie, marke, darf))

    if www_dir.is_dir():
        app.mount("/", WebFiles(directory=www_dir, html=True), name="www")
    else:
        log.warning("Ordner der PWA fehlt (%s): Der Server liefert nur die Schnittstelle aus", www_dir)

    return app


def create_tisch_app(www_dir: Path, version: str | None, store: Store, karten: Karten, live: Live) -> FastAPI:
    """App am Port für Mitspieler. Sie kennt weder Geräteschlüssel noch Home Assistant, Zugang gibt nur eine Karte."""
    app = FastAPI(title="Augur, Mitspieler", docs_url=None, redoc_url=None, openapi_url=None)

    @app.middleware("http")
    async def headers(request: Request, call_next):
        resp = await call_next(request)
        resp.headers.setdefault("X-Content-Type-Options", "nosniff")
        resp.headers.setdefault("Referrer-Policy", "no-referrer")
        return resp

    @app.get("/health")
    def health(response: Response):
        response.headers["Cache-Control"] = "no-store"
        return {"status": "ok", "name": "augur", "version": version, "api": API_VERSION, "tisch": True}

    @app.websocket("/live/{partie}")
    async def live_mitspieler(ws: WebSocket, partie: str):
        hallo = await live.begruessung(ws)
        if hallo is None:
            return
        karte = hallo.get("karte")
        gefunden = await run_in_threadpool(karten.pruefe, karte, partie) if isinstance(karte, str) else None
        if gefunden is None:
            await live.lehne_ab(ws)
            return
        art, spieler = gefunden
        marke = hallo["since"] if hallo.get("since") is not None else await run_in_threadpool(store.marke)
        erste = {"art": art, "spieler": json.loads(spieler)}
        await live.bediene(Verbindung(ws, partie, marke, lambda: karten.pruefe(karte, partie) is not None, erste, mitspieler=art == MITSPIELEN))

    if (www_dir / MITSPIELER_SEITE).is_file():
        app.mount("/", MitspielerDateien(directory=www_dir), name="www")
    return app


def __getattr__(name: str):
    """``server.main:app`` entsteht erst, wenn uvicorn danach fragt. Ein bloßer Import (Tests) legt so nie eine Datenbank in /data an."""
    if name == "app":
        globals()["app"] = create_app()
        return globals()["app"]
    raise AttributeError(f"module {__name__!r} has no attribute {name!r}")
