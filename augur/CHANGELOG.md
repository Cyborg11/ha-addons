# Changelog

## 0.1.1
- **App:** Die PWA ist da. Sie lässt sich am Handy installieren, startet auch im Flugmodus und zeigt ihre Versionsnummer.
- **Abgleich:** Ein Test-Ereignis lässt sich ohne Netz erzeugen. Es wartet am Handy und geht nach dem Wiederverbinden von selbst an den Server.
- App-Stand `1329672`.

## 0.1.0
- **Erste Version: das Grundgerüst.** Das Add-on beweist die Architektur von Augur, bevor Spiellogik entsteht. Spielen kann man damit noch nicht.
- **Server:** nimmt Ereignisse über `POST /events` an, speichert sie in `/data/augur.db` und gibt sie über `GET /events?since=` wieder aus. Bekannte Kennungen überspringt er, ein ungültiger Stapel wird ganz abgewiesen. `GET /health` nennt die Version.
- **App:** Der Server liefert die PWA aus dem Ordner `www/` aus. Bis zum ersten Release der App steht dort ein Platzhalter.
- **HTTPS:** eigener Tailscale-Knoten im Add-on wie beim PC-Companion Hub, mit den Optionen `tailscale_authkey` und `tailscale_hostname` (Vorgabe `augur`).
- **Zugriff:** über Home Assistant (Ingress) und über Tailscale. Der Port 8100 für das Heimnetz ist ab Werk aus, weil der Server noch keine Geräte freigibt.
