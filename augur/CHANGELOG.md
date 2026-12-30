# Changelog

## 0.6.0
- **Chronik und Statistik:** Partien als Sternbild, Spielerkarte mit Wertungszahl und Erfolgen, direkte Vergleiche und Jahresrückblick
- **Mitspieler am eigenen Handy:** QR-Code am Tisch zeigen, jeder tippt seine Ansage selbst. Zuschauer und eine Anzeige für den Fernseher gehen auch
- **Alte Partien übernehmen:** von Hand, aus CSV und Excel oder aus Fotos vom Papierblock. Für Fotos ein Bildmodell in den Optionen des Add-ons einrichten
- **Wizard Extreme:** eigene Regeln, eigener Tisch und eigene Statistik
- **Regelwerk und Stichentscheider:** Regeln nachschlagen und strittige Stiche lösen
- **Turniere:** Mehrere Tische auslosen, Gesamtwertung und Finale nach den Turnierrichtlinien von Amigo
- **Teilen:** Endstand als Bild, ganzer Block als PDF, alle Partien als Tabelle
- **Notiz und Foto** zu jeder Partie. Abgebrochene Partien zählen nur auf Wunsch
- **Ansager, Klang und helles Thema:** unter Runde einzuschalten
- Bitte auf allen Geräten aktualisieren: Ältere Versionen zeigen neue Partien und Angaben nicht an
- App-Stand `c141580`.

## 0.5.2
- **Vorbereitung für den Import aus Fotos:** Der Server kann ein Foto vom Papierblock an ein Bildmodell weiterreichen, an Ollama im eigenen Netz oder an Claude. Beides ist ab Werk aus und steht in den Optionen. Sichtbar wird das mit der nächsten Version der App

## 0.5.1
- **Vorbereitung für Mitspieler am eigenen Handy:** Der Server verteilt eine laufende Partie sofort an alle Geräte. Sichtbar wird das mit der nächsten Version der App
- **Neuer Port 8101:** Nur für Mitspieler und Zuschauer im Heimnetz. Zugang gibt allein ein QR-Code, der für eine Partie und einen Tag gilt. Wer ihn nicht braucht, schaltet ihn unter Konfiguration, Netzwerk ab

## 0.5.0
- **Regelprofile:** Eigene Regeln anlegen und bei einer neuen Partie wählen, mit Ansage-Art, Rundenplan, Punktwerten und Sonderkarten. Alte Partien behalten ihre Regeln
- **Sonderkarten:** Bombe und Wolke am Tisch eintragen, auch nachträglich. Der Trumpf lässt sich bis zur ersten Ansage ändern
- **Verdeckte Ansagen:** Verdeckter Tipp und geheime Vorhersage mit einem Handy, das um den Tisch wandert
- **Gruppen und Gäste:** Eine Gruppe merkt sich Mitglieder, Sitzordnung, Regeln und Hausregeln. Gäste entstehen mit einem Tipp und lassen sich später umwandeln oder zusammenführen
- **Revanche und Sitzordnung:** Mit einem Tipp noch einmal spielen, Plätze per Ziehen tauschen
- **Sicherung:** Wartet jetzt auf einen laufenden Abgleich, vorher konnten Eingaben anderer Geräte fehlen
- Bitte auf allen Geräten aktualisieren: Ältere Versionen zeigen Partien mit neuen Regeln nicht an
- App-Stand `be003ca`.

## 0.4.0
- **Geräte freigeben:** Abgleichen dürfen nur noch freigegebene Geräte. Ein Handy zeigt unter Runde einen Code, ein Administrator gibt es in Home Assistant unter Runde, Geräte frei. Jedes bisherige Gerät braucht das einmal, seine Daten bleiben erhalten
- **Rechte in Home Assistant:** Alle Nutzer dürfen Augur öffnen und lesen, eintragen und Geräte verwalten nur Administratoren. Braucht den Supervisor ab Version 2026.11
- **Sicherung:** Alle Spieler, Bilder und Partien als Datei speichern und mit Vorschau wieder einspielen
- **Abgleich:** Alle Geräte zeigen dieselbe Reihenfolge. Nach einer Neuinstallation füllen die Handys den Server von selbst wieder auf
- **Backup:** Home Assistant hält Augur während der Sicherung kurz an, damit die Datenbank vollständig ist
- **Ruhemodus:** Der Tisch dunkelt nach 30 Sekunden ohne Eingabe ab
- App-Stand `a282c3b`.

## 0.3.0
- Neues Icon für die App und das Add-on
- Profilbilder: Foto wählen, zuschneiden und mit allen Geräten abgleichen. Die App verkleinert es auf dem Handy und entfernt den Aufnahmeort
- Eigene Spielerfarbe über ein Farbrad, zusätzlich zu den sechs Vorgaben
- Spieler lassen sich unter Runde, bei Neue Partie und während einer Partie bearbeiten. Zwei Spieler dürfen gleich heißen
- Bitte auf allen Geräten aktualisieren: Version 0.2.0 zeigt Spieler mit eigener Farbe eventuell als Unbekannt
- App-Stand `6018ae2`.

## 0.2.0
- Ganze Partien spielen, auch ohne Netz: Spieler, Sitzordnung, Trumpf, Ansagen, Stiche, Wertung und Siegerehrung
- Rückgängig und Wiederholen, frühere Runden nachträglich korrigieren
- Partien werden nach jeder Eingabe gespeichert und lassen sich jederzeit fortsetzen
- Chronik aller Partien, Papierkorb für Spieler und Partien
- App-Stand `e5bb1ae`.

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
