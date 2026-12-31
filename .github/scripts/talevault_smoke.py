"""Prüft TaleVault im Container: Profil anlegen, importieren, nach dem Neustart wiederfinden.

Aufruf im Container: python3 - anlegen <Code>  oder  python3 - pruefen
"""
import json
import re
import sys
import urllib.request

URL = "http://127.0.0.1:8110"


def ruf(pfad, rumpf=None, keks=""):
    q = urllib.request.Request(URL + pfad, None if rumpf is None else json.dumps(rumpf).encode(),
                               {"X-TaleVault": "1", "Content-Type": "application/json", "Cookie": keks})
    with urllib.request.urlopen(q, timeout=20) as r:
        return r.read(), (r.headers.get("Set-Cookie") or "").split(";")[0]


if sys.argv[1] == "anlegen":
    for datei in ("", "app.js", "sw.js", "manifest.webmanifest", "fonts/titel.woff"):
        ruf("/" + datei)
    _, keks = ruf("/api/profil", {"code": sys.argv[2], "name": "Test", "pin": "1234"})
    ruf("/api/import", {"text": "# Probe\n\nEin erfundener Satz.", "titel": "Probe"}, keks)
_, keks = ruf("/api/anmelden", {"profil": 1, "pin": "1234"})
liste = json.loads(ruf("/api/geschichten", keks=keks)[0])
assert [g["titel"] for g in liste] == ["Probe"], len(liste)
assert re.match(r"\d", json.loads(ruf("/health")[0])["version"])
print("in Ordnung")
