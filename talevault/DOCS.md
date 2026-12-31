# TaleVault

## Einrichten

1. Im Tailscale-Adminbereich unter DNS **MagicDNS** und **HTTPS-Zertifikate** einschalten, falls noch nicht geschehen.
2. Unter Settings, Keys einen **Auth-Key** erzeugen (nicht ephemeral) und als `tailscale_authkey` in die Optionen eintragen.
3. Add-on starten. Im Protokoll steht die Adresse, etwa `https://talevault.<tailnet>.ts.net`, und ein **Einrichtungscode**.
4. Die Adresse am Handy öffnen (Tailscale an), Profil mit Code, Name und PIN anlegen. Die zweite Person macht dasselbe auf ihrem Handy.
5. In Chrome über das Menü **App installieren** wählen. Erst dann erscheint TaleVault im Teilen-Menü.

Der Schlüssel wird nach dem ersten Start nicht mehr gebraucht und kann aus den Optionen entfernt werden. Der Einrichtungscode gilt, bis zwei Profile da sind, und wechselt bei jedem Start.

| Option | Bedeutung |
|---|---|
| `tailscale_authkey` | Auth-Key für den eigenen Tailscale-Knoten. Ohne ihn ist TaleVault nicht erreichbar |
| `tailscale_hostname` | Name des Knotens im Tailnet, Vorgabe `talevault` |
| `pin_reset_profile` | Nur bei vergessener PIN: Name des Profils. Danach wieder leeren |

## Sichern

1. In Home Assistant unter Einstellungen, System, Backups das NAS als Speicherort anlegen, das automatische Backup einschalten und **TaleVault bei den Add-ons auswählen**.
2. Den **Schlüssel für verschlüsselte Backups** außerhalb des Pi aufbewahren. Ohne ihn ist die Sicherung wertlos.
3. Am nächsten Tag in TaleVault unter Einstellungen nachsehen. Dort steht, wann zuletzt auf dem NAS gesichert wurde. Nach drei Tagen ohne Erfolg erscheint eine Warnung im Regal.

Gezählt werden nur Sicherungen auf einem Netzwerkspeicher. Liegt eine neuere nur auf dem Pi, steht das dabei.

## Zurückspielen

**Alles, auf demselben oder einem neuen Pi:** In Home Assistant das Backup öffnen, TaleVault auswählen, wiederherstellen. Das Add-on startet ohne laufende Datenbank, übernimmt die Kopie aus der Sicherung und zeigt im Regal „Aus Sicherung zurückgeholt“. PINs, Profile und Geräte gelten wie zum Zeitpunkt der Sicherung. Was danach dazukam, fehlt. Läuft das alte Add-on noch, vorher anhalten, denn beide melden sich mit demselben Tailscale-Knoten.

**Einzelne Geschichten:** Das Backup aus Home Assistant herunterladen und entpacken (etwa mit 7-Zip), darin das Archiv von TaleVault. In dessen Ordner `data/sicherung` liegt `bestand.db`. Diese Datei in TaleVault unter Import auswählen. Angeboten werden nur die Geschichten des eigenen Profils, und sie entstehen als neue Geschichten. Vorhandenes wird nie überschrieben. Die Datei enthält beide Profile, danach also wieder löschen. Einfacher geht es mit einem eigenen Export als ZIP.

Was aus dem Papierkorb gelöscht wurde, steckt noch in älteren Sicherungen, bis Home Assistant sie entfernt. Kopien vor einer Umstellung der Datenbank liegen in `/data/db-kopien` und werden nie von selbst gelöscht.

## PIN vergessen

1. In den Optionen unter `pin_reset_profile` den Namen des Profils eintragen und das Add-on neu starten.
2. Im Protokoll steht ein **Einmalcode**. In TaleVault auf der Sperre „Neue PIN für …“ wählen, Code und neue PIN eingeben.
3. Die Option wieder leeren. Sonst entsteht bei jedem Start ein neuer Code.

Die alte PIN gilt, bis die neue gesetzt ist. Geschichten bleiben unberührt. Alle anderen Geräte dieses Profils fragen danach nach der neuen PIN.

## Rechte

`hassio_api` braucht TaleVault, um zu lesen, wann die letzte Sicherung gelang. Das Add-on hat die kleinste Rolle. Es kann Sicherungen weder herunterladen noch löschen, könnte aber Angaben zu anderen Add-ons lesen. TaleVault fragt nur nach der Liste der Sicherungen und nach dem eigenen Eintrag.

## Was die PIN schützt

Sie schützt vor versehentlichem Hineinschauen. Wer Home Assistant verwaltet oder Zugriff auf eine Sicherung hat, kann die Geschichten beider Profile lesen. Sie liegen unverschlüsselt in den Daten des Add-ons.

## Wenn etwas nicht geht

| Anzeige | Bedeutung |
|---|---|
| „Keine Verbindung zu TaleVault“ | Ist Tailscale am Handy an? Läuft das Add-on? |
| Log: „keine Adresse erhalten“ | Schlüssel ungültig oder HTTPS-Zertifikate im Tailnet aus |
| „Seit … Tagen nicht gesichert“ | NAS erreichbar? TaleVault im automatischen Backup ausgewählt? |
| Erster Aufruf dauert | Tailscale stellt das Zertifikat beim ersten Öffnen aus, das dauert einige Sekunden |
