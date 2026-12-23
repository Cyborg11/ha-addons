"""Demo of the dashboard without hub, agent or Home Assistant: puts the page together like the hub does (app/webui.py) and loads
demo.js (invented data) before the app.

    python dev/serve_demo.py [port] [--watch] [--designs FOLDER]      then open http://127.0.0.1:8098/?demo=game&design=schlicht

--watch      the page reloads itself as soon as a file of a design, a block or a script changes: the way to build a design
--designs    further folder with own designs, next to the built-in ones (dev/example is always there)
Address parameters are listed at the top of demo.js. Development only, the add-on image does not contain this folder.
"""
import argparse
import sys
from http.cookies import SimpleCookie
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from urllib.parse import parse_qs, urlsplit

DEV = Path(__file__).resolve().parent
sys.path.insert(0, str(DEV.parent))
from app import webui  # noqa: E402

RELOAD = """<script>(() => { let mark = ""; setInterval(async () => { try { const now = await (await fetch("__mark", { cache: "no-store" })).text();
if (mark && now !== mark) location.reload(); mark = now; } catch (e) { /* server is gone */ } }, 700); })();</script>
"""


class Handler(SimpleHTTPRequestHandler):
    designs: webui.Designs
    watch = False

    def do_GET(self):
        url = urlsplit(self.path)
        path, query = url.path.lstrip("/"), parse_qs(url.query)
        if path in ("", "index.html"):
            cookie = SimpleCookie(self.headers.get("Cookie", "")).get(webui.COOKIE)
            asked = query.get("design", [None])[0]
            html, used = self.designs.page(asked or (cookie.value if cookie else None))
            demo = '<script src="demo.js"></script>\n' + (RELOAD if self.watch else "")
            self.answer(html.replace("<script src=", demo + "<script src=", 1).encode(), "text/html; charset=utf-8", used if asked == used else None)
        elif path == "__mark":
            files = [p for root in (webui.STATIC, webui.BLOCKS, *{d.folder for d in self.designs.scan()}) for p in root.rglob("*") if p.is_file()]
            self.answer(str(hash(tuple(sorted((str(p), p.stat().st_mtime_ns) for p in files)))).encode(), "text/plain")
        else:
            file = self.find(path)
            if file is None:
                self.send_error(404)
            else:
                self.answer(file.read_bytes(), webui.TYPES.get(file.suffix, "application/octet-stream"))

    def find(self, path: str) -> Path | None:
        if path == "demo.js":
            return DEV / "demo.js"
        if path.startswith("designs/") and path.count("/") >= 2:
            _, name, rest = path.split("/", 2)
            folder = self.designs.folder(name)
            return webui.inside(folder, rest) if folder else None
        return webui.inside(webui.STATIC, path)

    def answer(self, body: bytes, kind: str, design: str | None = None):
        self.send_response(200)
        self.send_header("Content-Type", kind)
        self.send_header("Content-Length", str(len(body)))
        self.send_header("Cache-Control", "no-store")
        if design:
            self.send_header("Set-Cookie", f"{webui.COOKIE}={design}; Path=/; Max-Age=86400; SameSite=Lax")
        self.end_headers()
        self.wfile.write(body)

    def log_message(self, *args):
        pass


class Server(ThreadingHTTPServer):
    request_queue_size = 128          # a page asks for 40 files at once; with the usual 5 Windows turns some of them away


def main() -> None:
    p = argparse.ArgumentParser(description="Dashboard mit erfundenen Daten")
    p.add_argument("port", nargs="?", type=int, default=8098)
    p.add_argument("--watch", action="store_true", help="bei jeder Änderung neu laden")
    p.add_argument("--designs", type=Path, default=DEV / "example", help="Ordner mit eigenen Designs")
    a = p.parse_args()
    Handler.designs, Handler.watch = webui.Designs(a.designs), a.watch
    print(f"http://127.0.0.1:{a.port}/?demo=game")
    Server(("127.0.0.1", a.port), Handler).serve_forever()


if __name__ == "__main__":
    main()
