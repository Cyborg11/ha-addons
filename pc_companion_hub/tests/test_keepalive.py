"""Phase 11.9: ein Client je PC mit Keep-Alive, Dateien werden gestreamt statt im Speicher gesammelt."""
import asyncio
import json
import os

os.environ["HUB_NO_AUTOCREATE"] = "1"

import httpx
import pytest
from fastapi.testclient import TestClient

from app.hub import Hub
from app.main import create_app

MASTER = {"Authorization": "Bearer master"}
OPTS = {"ui_token": "master", "pcs": [{"name": "Gaming-PC", "host": "10.0.0.5", "token": "agent-secret"}]}
CHUNK = b"x" * 65536


class CountingStream(httpx.AsyncByteStream):
    """Liefert n Blöcke und zählt, wie viele schon erzeugt wurden (zeigt, ob jemand alles auf einmal einliest)."""

    def __init__(self, n):
        self.n, self.made, self.closed = n, 0, False

    async def __aiter__(self):
        for _ in range(self.n):
            self.made += 1
            yield CHUNK

    async def aclose(self):
        self.closed = True


def hub_with(handler):
    h = Hub({"agent_host": "10.0.0.5", "agent_port": 8765, "agent_token": "agent-secret"})
    h.transport = httpx.MockTransport(handler)
    return h


def test_one_client_is_reused_and_carries_the_token():
    seen = []

    def handler(request):
        seen.append((request.url.path, request.headers.get("authorization")))
        return httpx.Response(200, json={"ok": True})

    async def run():
        h = hub_with(handler)
        first = h.http()
        await h.agent_fetch("GET", "/api/top")
        await h.agent_action("lock", {})
        await h.agent_job_preview("j1")
        assert h.http() is first
        await h.aclose()
        assert first.is_closed and h.http() is not first          # nach dem Schließen entsteht bei Bedarf ein neuer
        await h.aclose()

    asyncio.run(run())
    assert [p for p, _ in seen] == ["/api/top", "/api/action/lock", "/api/job/j1/preview"]
    assert all(a == "Bearer agent-secret" for _, a in seen)


def test_agent_stream_does_not_read_ahead():
    stream = CountingStream(200)                                # 200 × 64 KiB = 12,5 MiB

    def handler(request):
        return httpx.Response(200, headers={"content-type": "video/mp4", "content-length": str(200 * len(CHUNK)), "x-intern": "nein"},
                              stream=stream)

    async def run():
        h = hub_with(handler)
        code, headers, chunks, close = await h.agent_stream("/api/browse/file", {"path": "a.mp4"})
        assert code == 200 and headers["content-type"] == "video/mp4" and "x-intern" not in headers
        first = await chunks.__anext__()
        assert first == CHUNK and stream.made <= 2               # nicht die ganze Datei vorab geladen
        await close()
        assert stream.closed
        await h.aclose()

    asyncio.run(run())


def test_agent_stream_reports_unreachable_agent_as_502():
    def handler(request):
        raise httpx.ConnectError("weg", request=request)

    async def run():
        h = hub_with(handler)
        code, headers, chunks, close = await h.agent_stream("/api/screenshot")
        body = b"".join([c async for c in chunks])
        await close()
        await h.aclose()
        return code, headers, body

    code, headers, body = asyncio.run(run())
    assert code == 502 and headers["content-type"] == "application/json" and b"ConnectError" in body


@pytest.fixture()
def app_client(tmp_path):
    seen = []

    def handler(request):
        if request.url.path == "/health":
            return httpx.Response(200, json={"status": "ok", "api_version": 1, "host": "PC", "features": []})
        seen.append({"path": request.url.path, "range": request.headers.get("range"), "params": dict(request.url.params)})
        if request.url.path == "/api/browse/file":
            return httpx.Response(206, headers={"content-type": "video/mp4", "content-range": "bytes 0-3/10", "accept-ranges": "bytes",
                                                "content-disposition": 'inline; filename="clip.mp4"', "x-content-type-options": "nosniff",
                                                "content-security-policy": "sandbox", "set-cookie": "nie=durchreichen"},
                                  content=b"abcd")
        return httpx.Response(200, headers={"content-type": "image/jpeg"}, content=b"\xff\xd8\xffJPEG")

    with TestClient(create_app(json.loads(json.dumps(OPTS)), data_dir=tmp_path)) as c:
        hubs = list(c.app.state.hubs.values())
        for h in hubs:
            h.status = "online"
            h.transport = httpx.MockTransport(handler)
            h._http = None                                      # der Abfrage-Takt hat schon einen echten Client angelegt
        c.seen, c.hubs = seen, hubs
        yield c
    c.closed = [h._http is None or h._http.is_closed for h in hubs]
    assert all(c.closed)                                        # beim Beenden geschlossen


def test_file_download_passes_range_and_safe_headers(app_client):
    r = app_client.get("/api/browse/file?folder=Doku&path=clip.mp4", headers={**MASTER, "Range": "bytes=0-3"})
    assert r.status_code == 206 and r.content == b"abcd"
    assert r.headers["content-range"] == "bytes 0-3/10" and r.headers["content-disposition"] == 'inline; filename="clip.mp4"'
    assert r.headers["content-security-policy"] == "sandbox" and r.headers["cache-control"] == "no-store"
    assert "set-cookie" not in r.headers
    assert app_client.seen[-1]["range"] == "bytes=0-3"


def test_gallery_file_and_screenshot_are_streamed_through(app_client):
    r = app_client.get("/api/gallery/file?folder=sig&name=a.png", headers=MASTER)
    assert r.status_code == 200 and r.content.startswith(b"\xff\xd8\xff")
    assert app_client.seen[-1]["path"] == "/api/gallery/file" and app_client.seen[-1]["params"] == {"folder": "sig", "name": "a.png", "private": "1"}
    assert app_client.get("/api/screenshot?width=800", headers=MASTER).status_code == 200
    assert app_client.seen[-1]["params"] == {"width": "800"}
