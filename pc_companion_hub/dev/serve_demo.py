"""Demo of the dashboard without hub, agent or Home Assistant: serves app/static and loads demo.js (invented data) before the app.

    python dev/serve_demo.py [port] [static dir]        then open http://127.0.0.1:8098/?demo=game

Address parameters are listed at the top of demo.js. Development only, the add-on image does not contain this folder.
"""
import sys
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path

DEV = Path(__file__).resolve().parent
PORT = int(sys.argv[1]) if len(sys.argv) > 1 else 8098
STATIC = Path(sys.argv[2]).resolve() if len(sys.argv) > 2 else DEV.parent / "app" / "static"


class Handler(SimpleHTTPRequestHandler):
    def translate_path(self, path: str) -> str:
        rel = path.split("?")[0].split("#")[0].lstrip("/")
        return str(DEV / "demo.js" if rel == "demo.js" else STATIC / rel)

    def do_GET(self):
        if self.path.split("?")[0].split("#")[0] not in ("/", "/index.html"):
            return super().do_GET()
        html = (STATIC / "index.html").read_text(encoding="utf-8").replace("<script src=", '<script src="demo.js"></script>\n<script src=', 1).encode()
        self.send_response(200)
        self.send_header("Content-Type", "text/html; charset=utf-8")
        self.send_header("Content-Length", str(len(html)))
        self.end_headers()
        self.wfile.write(html)

    def end_headers(self):
        self.send_header("Cache-Control", "no-store")
        super().end_headers()

    def log_message(self, *args):
        pass


if __name__ == "__main__":
    print(f"http://127.0.0.1:{PORT}/?demo=game")
    ThreadingHTTPServer(("127.0.0.1", PORT), Handler).serve_forever()
