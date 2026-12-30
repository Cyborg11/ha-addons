# Augur

Augur ist ein Begleiter für das Kartenspiel Wizard: Ansagen, Stiche live, Wertung und Statistik. Die App läuft als PWA auf dem Handy, auch ohne Netz. Dieses Add-on liefert die App aus und bewahrt ihre Ereignisse auf.

## Installation

1. In Home Assistant unter Einstellungen, Add-ons, Add-on-Store, Menü, Repositories die Adresse `https://github.com/Cyborg11/ha-addons` eintragen.
2. “Augur” installieren und starten.
3. “In der Seitenleiste anzeigen” einschalten. Augur öffnet sich dann in Home Assistant.

## Optionen

| Option | Bedeutung |
| --- | --- |
| `tailscale_authkey` | Auth-Key für den eigenen Tailscale-Knoten. Ohne ihn gibt es keine HTTPS-Adresse |
| `tailscale_hostname` | Name des Knotens im Tailnet, Vorgabe `augur` |
| `mitspieler_adresse` | Adresse im QR-Code für Mitspieler, etwa `192.168.1.20:8101`. Nur nötig, wenn die gefundene Adresse nicht stimmt |
| `ollama_adresse`, `ollama_modell` | Bilderkennung auf dem eigenen PC, etwa `192.168.1.30:11434` und der Name eines Modells, das Bilder versteht |
| `claude_schluessel` | Bilderkennung mit Claude: API-Schlüssel aus der Claude Console |
| `claude_modell` | Anderes Modell von Claude. Leer heißt `claude-opus-5-6` |

## HTTPS und Installation am Handy

Die App lässt sich nur über HTTPS installieren und nur dann ohne Netz starten. Augur nutzt denselben Weg wie der PC-Companion Hub: einen eigenen Tailscale-Knoten im Add-on.

1. Im Tailscale-Adminbereich unter DNS **MagicDNS** und **HTTPS-Zertifikate** einschalten.
2. Unter Settings, Keys einen **Auth-Key** erzeugen: reusable, nicht ephemeral.
3. Den Schlüssel als `tailscale_authkey` in die Optionen eintragen und das Add-on neu starten.
4. Im Log steht danach “Augur per HTTPS erreichbar unter https://augur.<tailnet>.ts.net”.
5. Diese Adresse am Handy in Chrome öffnen und über das Menü installieren. Das Handy muss im selben Tailnet sein.

Der Knoten läuft im Userspace-Modus, nur im Tailnet und ohne Funnel. Er stört weder das Tailscale-Add-on noch den Knoten des Hubs. Die Anmeldung liegt in `/data/tailscale`. Der Schlüssel wird danach nicht mehr gebraucht und kann aus den Optionen entfernt werden.

Das erste Zertifikat stellt Tailscale beim ersten Aufruf der Adresse aus. Das dauert einige Sekunden.

## Geräte freigeben

Partien abgleichen dürfen nur Geräte, die du freigegeben hast. Spielen geht auch ohne Freigabe, die Eingaben warten dann auf dem Gerät.

1. Augur auf dem neuen Gerät öffnen. Unter “Runde” steht ein Code mit sechs Zeichen.
2. Als Administrator Augur in Home Assistant über die Seitenleiste öffnen, dort ebenfalls “Runde” wählen.
3. Unter “Geräte” den Code vergleichen und “Freigeben” antippen. Das Gerät gleicht kurz danach von selbst ab.

An derselben Stelle lässt sich ein Gerät umbenennen und sperren, etwa ein verlorenes Handy. Was schon auf dem Gerät liegt, löscht die Sperre nicht.

## Rechte in Home Assistant

| Nutzer | Ansehen | Eintragen | Geräte freigeben und sperren |
| --- | --- | --- | --- |
| Administrator | Ja | Ja | Ja |
| Andere Nutzer | Ja | Nach Freigabe, wie ein Handy | Nein |

Wer Administrator ist, legst du in Home Assistant unter Einstellungen, Personen, beim jeweiligen Nutzer fest. Augur übernimmt das. Dafür braucht es einen Supervisor ab Version 2026.11, ältere nennen die Gruppe nicht. Dann gilt niemand als Administrator.

## Zugriff

| Weg | Adresse | Anmeldung |
| --- | --- | --- |
| Home Assistant | Seitenleiste oder “Benutzeroberfläche öffnen” | Über Home Assistant |
| Tailscale | `https://augur.<tailnet>.ts.net` | Nur Geräte im eigenen Tailnet, Abgleich nach Freigabe |
| Mitspieler | `http://<pi>:8101` | QR-Code aus der laufenden Partie |
| Heimnetz | `http://<pi>:8100` | Abgleich nach Freigabe, ab Werk aus |

**Warum der Port 8100 aus ist:** Über reines HTTP ist die Verbindung nicht verschlüsselt, und die App lässt sich weder installieren noch im Flugmodus starten. Wer den Port 8100 trotzdem braucht, trägt unter Konfiguration, Netzwerk eine Portnummer ein.

## Mitspieler am eigenen Handy

Mitspieler brauchen kein Konto und keine Freigabe. Sie scannen im WLAN einen QR-Code aus der laufenden Partie.

- **Was die Karte im QR-Code erlaubt:** diese eine Partie live ansehen und eine fehlende Ansage eintragen, 24 Stunden lang. Alte Partien, andere Spieler und Einstellungen sind darüber nicht erreichbar.
- **Zuschauer** bekommen einen eigenen QR-Code, der nur lesen darf.
- **Nicht verschlüsselt:** Port 8101 spricht HTTP. Wer im selben WLAN mitliest, sieht den Spielstand und könnte die Karte benutzen. Schlüssel von Geräten laufen nie über diesen Port.
- **Abschalten:** Unter Konfiguration, Netzwerk das Feld neben 8101 leeren.

Gib den Port nicht im Router ins Internet frei.

## Bilderkennung für den Import

Augur kann alte Partien von einem Foto des Papierblocks oder einem Screenshot ablesen. Ohne Bildmodell bleibt die Eingabe von Hand. In der App zeigt eine Vorschau jede gelesene Zahl, bevor etwas gespeichert wird.

| Weg | Wohin geht das Bild | Was es braucht |
| --- | --- | --- |
| Ollama | Nur in dein Netz | Einen eingeschalteten PC mit Ollama und einem Modell für Bilder. Ollama muss mit `OLLAMA_HOST=0.0.0.0` im Heimnetz erreichbar sein |
| Claude | Zu Anthropic | Einen API-Schlüssel mit Guthaben. Ein Bild kostet geschätzt 5 bis 20 Cent |

- **Nur auf Knopfdruck:** Ein Bild verlässt das Handy erst, wenn du es zum Lesen auswählst. Augur speichert es nicht.
- **Aufbewahrung bei Anthropic:** Das vorgegebene Modell setzt voraus, dass Anthropic Anfragen 30 Tage aufbewahrt.
- **Wer darf:** Administratoren in Home Assistant und freigegebene Geräte. Mitspieler am Port 8101 können keine Bilder senden.

## Daten

Alle Ereignisse liegen in der SQLite-Datei `/data/augur.db`. Auch die Liste der Geräte steht dort. Der Ordner `/data` gehört zum Add-on, übersteht Updates und ist Teil der Sicherung von Home Assistant.

Während Home Assistant das Add-on sichert, ist Augur einige Sekunden nicht erreichbar. Das ist Absicht: Nur so liegt die Datenbank vollständig in der Sicherung. Die App läuft auf den Handys weiter und gleicht danach ab.

Zusätzlich sichert die App selbst alle Partien als Datei, unter “Runde”, “Sicherung”. Diese Datei lässt sich in jede Installation von Augur wieder einspielen.

Der Server rechnet nicht mit. Er prüft nur die Form eines Ereignisses, speichert es und gibt es wieder aus. Wertung und Regeln laufen in der App.

## Prüfen, ob ein Ereignis ankam

Zwei Wege zeigen, was auf dem Pi liegt.

- **In Home Assistant:** Augur über die Seitenleiste öffnen. Dort erscheinen alle Spieler und Partien, die der Server hat.
- **Im Log des Add-ons:** Jede Annahme schreibt eine Zeile wie `POST /events: 1 neu, 0 bekannt, Marke 42`.

`https://augur.<tailnet>.ts.net/health` nennt die Version des Servers.

## Schnittstelle

| Aufruf | Zweck |
| --- | --- |
| `POST /events` | Nimmt einen Stapel von 1 bis 500 Ereignissen an. Bekannte Kennungen werden übersprungen |
| `GET /events?since=` | Liefert alle Ereignisse nach einer Marke |
| `GET /export` | Liefert alle Ereignisse als Sicherung |
| `POST /geraete` | Ein Gerät bittet um Freigabe oder fragt nach deren Stand |
| `GET /geraete`, `POST /geraete/{nr}` | Geräte ansehen, freigeben, sperren, umbenennen. Nur für Administratoren in Home Assistant |
| `WS /live/{partie}` | Verteilt neue Ereignisse einer Partie sofort |
| `POST /tisch/{partie}`, `DELETE /tisch/{partie}` | Karten für Mitspieler ausgeben und widerrufen |
| `GET /bild`, `POST /bild` | Eingerichtete Bildmodelle nennen, ein Foto lesen lassen |
| `GET /health` | Meldet Version des Servers und der Schnittstelle |

Die genaue Beschreibung steht in `docs/sync-api.md` im Repo der App.

## Fehlersuche

| Anzeige | Ursache | Abhilfe |
| --- | --- | --- |
| App: “vom Server abgewiesen (Status 401)” | Die App ist älter als 0.4.0 und kennt die Freigabe nicht | In der App die neue Version laden |
| App: “wartet auf Freigabe” | Das Gerät ist noch nicht freigegeben | Siehe “Geräte freigeben” |
| “Die PWA ist noch nicht eingespielt” | Das Add-on enthält noch keinen Build der App | Add-on aktualisieren |
| Log: “keine Adresse erhalten” | Schlüssel ungültig oder HTTPS-Zertifikate im Tailnet aus | Schritte 1 bis 3 unter HTTPS prüfen |
| Log: “tailscaled startet nicht” | Tailscale im Add-on startet nicht | Add-on neu starten. Augur läuft trotzdem, nur ohne HTTPS-Adresse |
