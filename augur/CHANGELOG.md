# Changelog

## 0.1.0
- **Erste Version: das Grundgerüst.** Das Add-on beweist die Architektur von Augur, bevor Spiellogik entsteht. Spielen kann man damit noch nicht.
- **Server:** nimmt Ereignisse über `POST /events` an, speichert sie in `/data/augur.db` und gibt sie über `GET /events?since=` wieder aus. Bekannte Kennungen überspringt er, ein ungültiger Stapel wird ganz abgewiesen. `GET /health` nennt die Version.
- **App:** Der Server liefert die PWA aus dem Ordner `www/` aus. Bis zum ersten Release der App steht dort ein Platzhalter.
- **HTTPS:** eigener Tailscale-Knoten im Add-on wie beim PC-Companion Hub, mit den Optionen `tailscale_authkey` und `tailscale_hostname` (Vorgabe `augur`).
- **Zugriff:** über Home Assistant (Ingress) und über Tailscale. Der Port 8100 für das Heimnetz ist ab Werk aus, weil der Server noch keine Geräte freigibt.
