# Changelog

## 0.6.0

- Text bearbeiten: im Reader lange auf einen Absatz drücken, dann „Text bearbeiten“. Geht auch ohne Netz.
- Jede Änderung bleibt als Fassung erhalten. „Fassungen“ beim Kapitel zeigt, wer wann was geändert hat, und holt frühere zurück.
- Ändern beide denselben Absatz, zeigt TaleVault beide Fassungen zur Wahl. Nichts wird still überschrieben.
- Lesestand und Notizen bleiben nach einer Bearbeitung an ihrer Stelle.
- Schnelles Tippen während eines Übergangs geht nicht mehr verloren.

## 0.5.0

- Offline: Die App und alle Geschichten liegen auf dem Handy. Öffnen, PIN, Lesen, Suchen und Notizen gehen ohne Netz. Nach dem Update einmal mit Verbindung öffnen und die PIN eingeben.
- Notizen und Lesestand warten auf dem Handy und gehen von selbst an TaleVault, sobald es wieder erreichbar ist.
- Die Einstellungen zeigen, ob alles auf dem Handy liegt, wann zuletzt abgeglichen wurde und was noch wartet.
- Endet eine Freigabe oder wird ein Gerät abgemeldet, löscht es seine Kopien beim nächsten Kontakt.
- Am PC speichert die App keine Geschichten.
- Eine geänderte PIN gilt sofort für alle Geräte des Profils.
- Oben im Regal liegt nach dem Start das zuletzt gelesene Buch.

## 0.4.0

- Lesen: Am Leseband ziehen schlägt das Buch auf. Seiten lassen sich umblättern wie Papier, im Querformat und am PC als Doppelseite.
- Papier, Schrift, Größe, Abstand und Rand stellt jede Person für sich ein.
- TaleVault merkt sich für jede Person, wo sie steht, auch nach geänderter Schriftgröße und auf einem anderen Gerät.
- Langer Druck auf einen Absatz: markieren, Notiz oder Lesezeichen. Das sieht nur, wer es angelegt hat.
- Die Geschichte zeigt ihre Kapitel an einem Faden, farbig bis zur gelesenen Stelle.
- Der ZIP-Export enthält Lesestand, Notizen und Markierungen zu eigenen Geschichten.

## 0.3.1

- Import erkennt Vorschläge der KI auch als nummerierte Liste.
- Antworten, in denen die KI nur über das Schreiben spricht, werden kein Kapitel mehr.
- Neu geschriebene Kapitel werden an derselben Überschrift oder an der Anweisung erkannt und ersetzen das alte. Die ältere Fassung bleibt gespeichert.
- Haben nur manche Antworten eine Kapitelüberschrift, zählt TaleVault durch, statt Nummern doppelt zu vergeben. Titel bleiben.

## 0.3.0

- Import trennt Kommentare der KI vom Text: Vorschläge am Ende („Wie soll es weitergehen?“) und kurze Vorbemerkungen, wenn sie sich durch den Chat ziehen. Alles Weggelassene steht in der Vorschau und lässt sich behalten. Ist es unklar, fragt TaleVault.
- Die gewählte Option steht jetzt mit ihrem Text bei der Anweisung.
- „Neu aufbereiten“ wendet die neuen Regeln auf schon importierte Geschichten an, mit Vergleich vorab. Die bisherige Fassung bleibt gespeichert.
- „Kapitel ordnen“: benachbarte Kapitel zusammenlegen und wieder trennen. Die folgenden rücken in der Zählung auf.

## 0.2.0

- Sicherung über Home Assistant, ohne das Add-on anzuhalten. TaleVault zeigt, wann zuletzt auf dem NAS gesichert wurde, und warnt nach drei Tagen ohne Erfolg.
- Ein frisches Add-on übernimmt nach dem Zurückspielen die Sicherungskopie und sagt es.
- Export: alles Eigene als ZIP, mit allen Fassungen und Originaltexten. TaleVault liest das ZIP wieder ein und überschreibt dabei nichts.
- Erneuter Import: neue Kapitel anhängen, geänderte vergleichen. Eigene Bearbeitungen bleiben.
- Sammelimport: viele Dateien oder ein ZIP auf einmal, Eindeutiges mit einem Tipp, alles andere wartet unter „Zu prüfen“.
- PIN vergessen: über die Option `pin_reset_profile` zurücksetzen.
- Neu bei den Rechten: Das Add-on fragt den Supervisor nach der Liste der Sicherungen (`hassio_api`, nur lesend).

## 0.1.0

- Erste Fassung, das Fundament. **Noch keine echten Geschichten einspielen:** Sicherung und Wiederherstellen folgen erst mit der nächsten Phase.
- Zwei Profile mit PIN, Wartezeit nach fünf Fehlversuchen, Sperre nach 10 Minuten ohne Berührung (einstellbar).
- Import von Markdown mit Vorschau: Typografie, umgeschriebene Stellen, Liste von allem, was weggelassen wurde.
- Regal mit Buchrücken und Marmoreinbänden, Suche im ganzen Text, Teilen, Papierkorb.
- HTTPS über einen eigenen Tailscale-Knoten, installierbar als App, Ziel im Teilen-Menü von Android.
