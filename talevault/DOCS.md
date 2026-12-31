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

## Was die PIN schützt

Sie schützt vor versehentlichem Hineinschauen. Wer Home Assistant verwaltet oder Zugriff auf eine Sicherung hat, kann die Geschichten beider Profile lesen. Sie liegen unverschlüsselt in den Daten des Add-ons.

## Wenn etwas nicht geht

| Anzeige | Bedeutung |
|---|---|
| „Keine Verbindung zu TaleVault“ | Ist Tailscale am Handy an? Läuft das Add-on? |
| Log: „keine Adresse erhalten“ | Schlüssel ungültig oder HTTPS-Zertifikate im Tailnet aus |
| Erster Aufruf dauert | Tailscale stellt das Zertifikat beim ersten Öffnen aus, das dauert einige Sekunden |
