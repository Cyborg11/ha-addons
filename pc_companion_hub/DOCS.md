# PC-Companion Hub

Zeigt die Live-Werte deines Gaming-PCs (vom [PC-Companion-Agenten](https://github.com/Cyborg11/PCCompanion)) als Dashboard an und weckt den PC per Wake-on-LAN, wenn er aus ist.

## Optionen

| Option | Bedeutung |
|---|---|
| `pcs` | **Liste der PCs** (empfohlen, auch für nur einen PC). Je Eintrag: `name` (z. B. „Gaming-PC“), `host` (IP oder Name, feste IP im Router empfohlen), `port` (Standard `8765`), `token` (aus der `config.yaml` des Agenten), `mac` (MAC-Adresse für Wake-on-LAN, `ipconfig /all`), optional `broadcast_ip` |
| `agent_host`, `agent_port`, `agent_token`, `pc_mac` | Alte Einstellung für **einen** PC. Gilt nur, solange `pcs` leer ist. |
| `broadcast_ip` | Broadcast-Adresse des Heimnetzes, z. B. `192.168.178.255` (Standard `255.255.255.255`) |
| `wake_mode` | Wie der PC ausgeschaltet wird: `standby` (Energiesparmodus, Standard) oder `cold` (heruntergefahren, Kaltstart mit Autologin). Bestimmt Wartezeiten und Hinweise beim Aufwecken, siehe „Aufwecken und starten“. Je PC in `pcs` überschreibbar. |
| `wake_timeout_s`, `launch_delay_s` | Optional: wie lange (Sekunden, 30–900) der Hub auf den Agenten wartet, und wie lange (0–180) er nach „online“ wartet, bevor er ein vorgemerktes Spiel startet. Standard je nach `wake_mode`. Je PC überschreibbar. |
| `pin` | Kurze PIN für die Anmeldung am Handy, z. B. 6–8 Ziffern. Empfohlen. Nach 5 Fehlversuchen wird die Anmeldung gesperrt. |
| `ui_token` | Langes Token als Notzugang (Anmeldefeld „Stattdessen Token eingeben“, ältere Geräte). Mindestens eines von `pin` und `ui_token` muss gesetzt sein, sonst lehnt der Hub alles ab. |
| `public_url` | Optional: Adresse, unter der das Handy den Hub erreicht, z. B. `https://pi.<tailnet>.ts.net`. Wird für die QR-Kopplung vorgeschlagen, wenn du die Oberfläche über Home Assistant öffnest. |
| `design` | Design für Geräte, die noch keins gewählt haben: `diorama` (Standard), `schlicht`, `teich` oder der Ordnername eines eigenen Designs. Umschalten lässt es sich an jedem Gerät, siehe „Design wählen“. |

## Zusatzfunktionen des Agenten

Mit einem Agenten ab Phase 8 (PCCompanion, `GET /health` meldet `features`) erscheinen in der App zusätzliche Bereiche. Die Einrichtung dazu steht in der `config.yaml` des Agenten (Beispiele in `config.example.yaml`):

| Bereich | Voraussetzung am Agenten |
|---|---|
| Energie-Plan, Prozesse, Zwischenablage senden, Bildschirm aus | keine |
| Programme | `programs:` mit den erlaubten Programmen |
| Bilder | `gallery.folders:` mit Ausgabeordnern; Vorschaubilder brauchen `Pillow`. Die Steam-Screenshots (`steam-screenshots`) haben einen Spielfilter und eine Wolke für Bilder, die schon auf dem öffentlichen Steam-Profil liegen (Ordner `steam-profile`; Agent-Option `steam.profile` für die Profil-Adresse, `steam.profile_screenshots: false` schaltet es ab). Seit 0.45.0 auch Videos (mp4, webm) und in der Großansicht „Prompt und Einstellungen“ mit Kopieren (aus der JSON-Datei neben dem Bild, wie SIG sie schreibt, oder aus dem PNG) |
| Spiele (Steam) | wird automatisch erkannt (Steam installiert); Einstellungen unter `steam:` in der `config.yaml` des Agenten. Für „Bilder ändern“ (Cover, Header, Hero, Logo) dort `steam.griddb_key` eintragen: kostenloser API-Schlüssel von steamgriddb.com (Profil → Preferences → API). Ohne Schlüssel lässt sich ein eigenes Bild nur zurücksetzen. Eigene Verknüpfungen („Nicht-Steam-Spiele“) werden ebenfalls angezeigt (`steam.shortcuts: false` schaltet sie ab). |
| Screenshot | `Pillow` |
| Claude-Code-Übersicht (Bereich „Claude“) | keine; der Agent liest `~/.claude` des Windows-Benutzers, unter dem er läuft (`claude_code.enabled: false` schaltet ab). Nur Vollzugriff, Befehlszeilen werden nicht angezeigt |
| Dateien am PC (Bereich „Dateien“) | `browse.folders:` mit den freigegebenen Ordnern; nur ansehen und herunterladen (bis 100 MB), versteckte Dateien und Verknüpfungen nach außen bleiben unsichtbar; nur mit Vollzugriff, Downloads im Protokoll |
| Zustand (Gesundheit, Statistik) | keine (Agent mit Feature `health`); `lhm.enabled` für die Prüfung von LibreHardwareMonitor |
| Anzeige (Erweitern/Duplizieren/Nur …), unter „Bildschirm“ | keine (Windows) |
| Audio-Ausgabe, unter „Ton“ | keine (Windows, Agent mit Feature `audio_output`); `audio.hide_outputs` am Agenten blendet Geräte nach Namensteil aus, z. B. `["Steam Streaming"]` |
| Fernbedienung light | `remote_input.enabled: true` am Agenten **und** `confirm_pin` im Add-on, siehe „Fernbedienung“ |
| Zwischenablage vom PC holen | `clipboard.allow_read: true` |
| Job-Abbruch | die Tools (SIG, MediaAI) über `ai-core` mit `aicore.pcc` |
| Agent-Status (System › PC-Companion) | keine (Agent mit Feature `agent_status`); nur Vollzugriff, Abfrage jede Minute, solange der Bereich offen ist |
| FPS (beim PC, solange ein Spiel läuft) | `fps.presentmon` mit dem Pfad zur PresentMon-exe (Intel, kostenlos) **und** das Windows-Konto in der Gruppe „Leistungsprotokollbenutzer“, siehe „FPS-Messung“ |

Nur-Ansicht-Geräte sehen davon nur die Bilder (ohne Ordner, die am Agenten mit `private: true` eingetragen sind, etwa die SIG-Ausgabe), die Spiele-Bibliothek, den Job-Verlauf und den Energie-Plan (lesend); alles andere verlangt Vollzugriff.

## Hub-Version und Updates

Unter System › PC-Companion steht die Version des Hubs. Kennt Home Assistant eine neuere, steht dahinter „Update 0.49.1 verfügbar“, sonst „aktuell“. Diese Angabe kommt vom Supervisor; außerhalb von Home Assistant fehlt sie.

Meldet der Agent eine Funktion, die dieser Hub noch nicht anzeigen kann, steht darunter „Der Agent kann mehr, als dieser Hub zeigt“ mit den Namen der neuen Funktionen. Dann den Hub aktualisieren.

Home Assistant kann den Hub auch selbst aktualisieren: Auf der Seite des Add-ons gibt es dafür einen Schalter für automatische Updates. Auf `main` kommt nur ein Stand, dessen Tests und Image-Build grün waren (Merge-Schutz seit Phase 12.2). Jedes Update startet den Hub neu, das Dashboard ist dabei kurz getrennt.

## Selbsttest

Unter System prüft der Selbsttest die Einrichtung, sobald der Bereich aufgeht („Erneut prüfen“ wiederholt ihn). Er liest nur; am PC passiert nichts. Je Zeile ein Punkt: grün in Ordnung, gelb Hinweis, rot Fehler, hohl „nicht eingerichtet“ (optional), grau „nicht geprüft“ (z. B. PC aus). Darunter steht, was zu tun ist.

| Zeile | Was geprüft wird |
|---|---|
| Agent | erreichbar, passende API-Version, Token wird angenommen |
| Agent-Stand | Commit des Agenten, „alter Stand“, fehlgeschlagenes Auto-Update |
| Hub | Version und Update (wie unter System) |
| MQTT, LibreHardwareMonitor, GPU (NVML) | Zustand laut Agent |
| FPS-Messung | PresentMon gefunden, Konto in der Gruppe „Leistungsprotokollbenutzer“, letzter Fehler der Messung (nur mit dem Feature `fps`) |
| Prompt-Inbox | Agent hat den Token des Smart Image Generator (Feature `sig_send`), letzter Fehler der Übergabe, wartende Prompts |
| Gesundheitsprüfung | Befunde der Gesundheitsprüfung des Agenten (Laufwerke, SMART, Neustart, Firewall, Token-Kopien) |
| Wake-on-LAN | MAC und Broadcast im Add-on; mit einem Agenten ab Phase 12.6 auch, ob die MAC zu einer Netzwerkkarte des PCs passt (keine WLAN-Karte, verbunden) und der Broadcast zu ihrem Netz |
| Tailscale (Hub) | eigener Knoten mit HTTPS-Adresse und Kachel-Proxy |
| Benachrichtigungen | `notify_service` gültig, Supervisor-Token da, letzter Versand ohne Fehler; ob die Meldung ankommt, zeigt „Testbenachrichtigung senden“ |
| Kacheln | Erreichbarkeit der Kacheln aus `tools` |

### Praxistests

Unter dem Selbsttest steht die Liste der Praxistests: die Dinge, die nur am echten PC und Handy zeigen, ob sie klappen (Energiesparmodus und Aufwecken, Szenen, Meldungen mit Knopf, Zeitpläne, Anzeige, Audio, Fernbedienung, Sicherheits-PIN, Steam-Funktionen, „Spiel hat Vorrang“, Strom & Kosten, Claude-Meldungen, Kacheln über Tailscale, Ordner senden, FPS im Spiel, Dauer-Display einen Tag, Prompt-Inbox über Nacht). Ein Tipp auf einen Test zeigt, was zu tun ist, und führt mit einem Knopf an die passende Stelle der App. Mit „Klappt“ oder „Klappt nicht“ (optional mit Notiz) hakst du ihn ab; der Hub speichert das je PC mit Datum und Gerät in `/data/practice.json` und schreibt es ins Protokoll. „Zurücksetzen“ nimmt die Markierung wieder weg. Tests, für die der Agent die Funktion nicht meldet, stehen grau als „nicht verfügbar“ dabei.

Drei Tests haben einen eigenen Knopf (nur Vollzugriff):

- **Energiesparmodus, dann aufwecken** (mit Sicherheits-PIN): schickt den PC in den Energiesparmodus, wartet, bis der Agent nicht mehr antwortet (höchstens 2 Minuten), wartet 15 s und sendet dann das Magic Packet. Danach steht beim Test, wie lange beides gedauert hat. Der Fortschritt erscheint auch auf den Seiten „PC ist aus“ und „startet“. Der Hub startet den Test nicht, wenn der PC nicht online ist, die MAC fehlt oder ungültig ist, eine Szene läuft oder ein KI-Job wartet oder läuft. Klappt das Aufwecken nicht, weckst du den PC am Gerät.
- **Testmeldung mit Knöpfen:** schickt eine Meldung mit „Energiesparmodus“ und „Aufwecken“. Ein Tipp darauf öffnet die App, die vorher nachfragt; mit „Abbrechen“ passiert nichts. Braucht `notify_service` und `public_url`.
- **PIN-Abfrage ausprobieren** (mit Sicherheits-PIN): fragt die PIN ab, ohne am PC etwas auszulösen. Ohne `confirm_pin` steht dort, dass keine PIN eingerichtet ist.

## FPS-Messung

Mit einem Agenten ab Phase 12.10 misst der PC die FPS des laufenden Spiels mit Intel PresentMon. Das Programm liest nur die
Windows-Ereignisprotokollierung mit und greift nicht ins Spiel ein. Der Agent startet es nur, solange ein Spiel läuft (Steam oder
`gpu_lock.game_processes`), und beendet es danach. Einrichtung am PC, einmalig:

1. Von https://github.com/GameTechDev/PresentMon/releases die einzelne exe laden (z. B. `PresentMon-2.6.1-x64.exe`, nicht das MSI) und z. B.
   nach `C:\Tools\PresentMon\` legen.
2. In der `config.yaml` des Agenten eintragen: `fps:` mit `presentmon: 'C:\Tools\PresentMon\PresentMon-2.6.1-x64.exe'`, danach den
   Agenten neu starten.
3. PowerShell als Administrator: `Add-LocalGroupMember -SID S-1-5-32-559 -Member $env:USERNAME` (Gruppe „Leistungsprotokollbenutzer“),
   danach ab- und wieder anmelden. Ohne die Gruppe darf der Agent nicht messen; der Selbsttest zeigt das in der Zeile „FPS-Messung“.

Beim PC stehen, solange ein Spiel läuft, FPS (Mittel über etwa eine Sekunde), Frametime, 1-%-Tief (99.-Perzentil der Frametime der
letzten 30 s) und die CPU-Last von PresentMon. In Home Assistant erscheinen die Sensoren „FPS“, „FPS 1 % Tief“ und „Frametime“; ohne Spiel
sind sie „unbekannt“.

## Benachrichtigungen

Der Hub kann dir über die Home-Assistant-Companion-App Nachrichten schicken. Einrichtung:

1. In Home Assistant den Namen deines Handy-Dienstes ermitteln: Entwicklerwerkzeuge → Aktionen → „notify.mobile_app_“ eingeben, z. B. `notify.mobile_app_pixel_8`.
2. Im Add-on `notify_service` auf diesen Namen setzen und speichern.
3. Unter System › Benachrichtigungen auf „Testbenachrichtigung senden“ tippen.

Gemeldet wird: **KI-Job fertig/fehlgeschlagen** (`notify_jobs`), **PC online/offline** (`notify_pc_state`; der Zustand muss 20 s stabil sein, nach einem Herunterfahren oder Ruhezustand über den Hub gibt es keine Offline-Meldung) und **GPU zu heiß** (`notify_temp_c`, Standard 85 °C, 0 schaltet ab; nach 60 s über der Grenze, höchstens alle 30 Minuten) und **Download fertig** (`notify_steam`, Standard an): Steam hat ein Spiel oder Update fertig geladen, das mindestens eine Minute lief. Der Hub fragt danach beim Agenten nach, ob das Spiel installiert ist; ein pausierter Download wird also nicht gemeldet. Mit dem Knopf „Spiel starten“. **Claude Code** (`notify_claude`, Standard aus; Agent mit Feature `claude_code`): „Claude wartet auf dich“, wenn eine Sitzung nach mindestens `notify_claude_min` Minuten Arbeit (Standard 5) auf eine Freigabe oder Antwort wartet (mindestens 15 s, damit sofort erledigte Freigaben still bleiben), und „Claude ist fertig“, wenn sie danach zur Ruhe kommt. Danach braucht es wieder so viele Minuten Arbeit für die nächste Meldung. Der Hub fragt dafür alle 20 s beim Agenten nach. Beim Start des Hubs werden bestehende Zustände und alte Jobs nicht gemeldet.

Überwachung (Phase 10.7): **KI-Job hängt vielleicht** (`notify_hang_min`, Standard 20, 0 schaltet ab): der Job meldet „läuft“, sein Fortschritt steht so lange still und die GPU bleibt unter 5 % Last; arbeitet die GPU noch, wird nicht gemeldet. **Gesundheit** (Agent mit Feature `health`): alle 5 Minuten werden Laufwerke (fast voll, SMART), ausstehender Neustart und LibreHardwareMonitor geprüft; neue Auffälligkeiten kommen als Meldung (dieselbe frühestens nach einem Tag erneut). Bei „Laufwerk wird voll“ führt der Knopf **Aufräumen** (in der Meldung und beim PC) zu „Aufräumen“ im Bereich „Spiele“: alle Steam-Spiele nach Größe, Spiele, die seit über 90 Tagen nicht gespielt wurden, sind markiert und zusammengezählt. Antippen öffnet das Spiel mit „Deinstallieren“. Beides steht auch auf der Seite **Zustand** (Front „Zustand“ oder das Gehäuse im Zimmer), dort mit Spielzeit pro Woche, Job-Dauer im Trend und Auslastung pro Tag (nur Läufe ab etwa 0,2 Wh Strom; Auslastung aus dem 14-Tage-Verlauf).

## Verlauf

Der Hub sammelt die Kennzahlen selbst (alle 30 s je PC, 14 Tage lang, `/data/history.db`); am Agenten ist nichts zu tun. Zu sehen ist er so:

- **Diorama:** Die Seite eines Bauteils (z. B. Grafikkarte) schaltet mit „Live · 1 Std. · 6 Std. · 24 Std. · 7 Tage“ den Zeitraum um. Die Tischkante ist ein Lineal mit den letzten 24 Stunden, siehe „Benutzung“.
- **Schlicht:** Die Karte „Verlauf“ unten auf dem Dashboard, Zeitraum und Messwert zur Wahl.
- **Teich:** Die Karte „Verlauf“ auf der PC-Seite und auf den Seiten von Grafikkarte, Prozessor und Arbeitsspeicher. Das Schilf am Ufer zeigt die letzten 24 Stunden, siehe „Benutzung“.
- **PC ist aus:** Der Verlauf steht auf dieser Seite, in allen Designs.

Finger oder Maus auf einem Diagramm zeigen den Wert zu diesem Zeitpunkt.

Der Verlauf überlebt Neustarts und Updates des Add-ons, wird aber mit dem Add-on gelöscht, wenn du es deinstallierst.

## Rechte und Protokoll

Jedes gekoppelte Gerät hat eine Rolle: **Vollzugriff** oder **Nur ansehen**. Letzteres eignet sich für ein Wanddisplay oder für Familie: Es zeigt PC, Spiele, Bilder und Tools, aber keine Steuerung, keinen Dateitransfer und kein Aufwecken. Die Rolle legst du beim QR-Koppeln fest („Rechte des neuen Geräts“) oder änderst sie in der Geräteliste. Die Anmeldung per PIN und `ui_token` sowie der HA-Zugang haben immer Vollzugriff.

Das **Protokoll** (unter System) listet die letzten Aktionen: wer, wann, welcher PC, Ergebnis. Es ist nur mit Vollzugriff sichtbar.

## Mehrere PCs

Jeder PC bekommt einen eigenen Agenten (eigener Token) und einen Eintrag in `pcs`:

```yaml
pcs:
  - name: Gaming-PC
    host: 192.168.1.20
    token: "<Token aus agent/config.yaml>"
    mac: "AA:BB:CC:DD:EE:01"
  - name: KI-PC
    host: 100.64.0.7        # z. B. per Tailscale
    port: 8765
    token: "<anderer Token>"
    mac: "AA:BB:CC:DD:EE:02"
```

Bei mehreren PCs zeigt die Leiste oben je PC einen Knopf mit Statuspunkt, dazu „Alle“: eine Übersicht mit einem Feld je PC (GPU, Temperatur, CPU, RAM, laufender Job; ausgeschaltete PCs lassen sich dort aufwecken). Steuerung, Dateien und KI-Tools gelten für den gewählten PC. Die `tools`-Kacheln sind für alle PCs gleich. Den Kopplungs-QR und die Geräteverwaltung gibt es nur einmal, sie gelten für den ganzen Hub.

## Benutzung

Die Oberfläche liegt auf Port **8099**: `http://<pi-ip>:8099/`. Beim ersten Öffnen die `pin` eingeben (oder das `ui_token`). Das Add-on läuft mit `host_network`, damit das Wake-on-LAN-Paket ins LAN gelangt; der Port lässt sich daher nicht umlegen.

### Design wählen

Das Auge oben rechts (im Teich am Desktop oben links) öffnet „Ansicht“, dort steht unter „Design“ die Auswahl:

- **Diorama:** dein PC als 3D-Modell in einem Zimmer, im Licht der Tageszeit.
- **Schlicht:** Ringe, Karten und Diagramme auf dunklem Grund. Zeigt mehr Zahlen auf einmal und kommt ohne 3D aus, gut für ältere Geräte.
- **Teich:** dein PC als Koi-Teich. Programme sind Kois, Bauteile Seerosenblätter, das Schilf zeigt die letzten 24 Stunden. Was wofür steht, erklärt „So liest du den Teich“ unten auf der PC-Seite.

Die Wahl gilt für das Gerät, an dem du sie triffst: Das Handy kann ein anderes Design haben als der PC. Womit neue Geräte beginnen, legt die Option `design` fest. Umschalten geht auch über das Suchfeld („Design: Schlicht“) oder die Adresse mit `?design=schlicht` am Ende. Alle Designs können dasselbe, nur stehen manche Dinge woanders:

| | Diorama | Schlicht | Teich |
|---|---|---|---|
| Werte des PCs | PC: antippen, Fronten unter dem Zimmer | Dashboard | PC: Seerosenblatt antippen |
| Ein und aus, Ton, Anzeige, Fernbedienung, Link | PC: Einschaltknopf, Kopfhörer, Monitor, Tastatur | Steuerung › Steuern | PC: Tasten unter „Steuern“ |
| Prozesse, Zwischenablage | PC: Prozessor, Tastatur | Steuerung › Werkzeuge | PC: Prozessor, Eingabe |
| Szenen und Zeitpläne | Automatik | Steuerung › Automatik | Automatik |
| Selbsttest, Geräte, PC-Companion, Protokoll | System | Steuerung › Geräte und Protokoll | System |
| Prompt für SIG | Bilder | Tools | Bilder |
| Galerie | Bilder | Galerie | Bilder |

Wo diese Anleitung „System“ oder „Automatik“ schreibt, gilt in Schlicht die rechte Spalte. Links aus Benachrichtigungen führen in jedem Design an die richtige Stelle.

**Eigene Designs:** Ein Design ist ein Ordner, im kleinsten Fall mit zwei Dateien. Der Hub sucht sie in Home Assistant unter `app_configs/<…>_pc_companion_hub/designs` (in älteren Versionen `addon_configs`), dort liegt auch ein kurzer Hinweis. Wie man eines baut, auch mit Hilfe eines Agenten, zeigt Schritt für Schritt die [Anleitung](https://github.com/Cyborg11/ha-addons/blob/main/pc_companion_hub/DESIGN-GUIDE.md). Ein Design kann Skripte enthalten, die im Dashboard alles dürfen, was du darfst: Nimm nur welche, denen du vertraust.

### Diorama

Oben auf der Seite „PC“ steht dein PC als 3D-Modell auf einem Schreibtisch. Es zeigt echte Werte:

- **Licht:** Das Zimmer hat das Licht der tatsächlichen Tageszeit, die ganze Seite färbt sich mit. Unter „Ansicht“ (Auge oben rechts) lässt sich „Immer Tag“ oder „Immer Nacht“ wählen. Der Sonnenstand gilt für Deutschland, ein Standort wird nicht abgefragt.
- **Gehäuse:** Die Lichtleiste zeigt die Temperatur: Türkis ist kühl, Weiß normal, Orange warm, Rot heiß. Die Lüfter drehen mit der gemeldeten Drehzahl. Jede Säule auf dem Prozessor ist ein Thread, die Riegel daneben zeigen den belegten Arbeitsspeicher, die Leiste auf der Grafikkarte den Grafikspeicher. Unten stehen bis zu vier Laufwerke mit Füllstand und der gemessene Stromverbrauch. Durch das Netzwerkkabel laufen Lichtpunkte, je mehr Datenverkehr, desto schneller.
- **Monitor:** Er zeigt, was der PC gerade tut: das laufende Spiel mit FPS, den KI-Job mit Vorschaubild und Fortschritt oder „Leerlauf“ mit Uhrzeit.
- **Antippen öffnet:** Grafikkarte, Prozessor, Arbeitsspeicher, Laufwerke, Netzwerkkabel, Stromanzeige, Gehäuse (Zustand), Monitor (Bildschirm: Job, FPS, Screenshot, Anzeige), Kopfhörer (Ton), Tastatur oder Maus (Eingabe: Fernbedienung, Link, Zwischenablage), Einschaltknopf (Ein und aus, später ausschalten; bei ausgeschaltetem PC: aufwecken), Bilderrahmen (Bilder), Wanduhr (spielt den Tag ab). Wischen auf dem Zimmer geht zum nächsten Bauteil, „Zimmer“ oder die Zurück-Taste zurück. Dasselbe öffnen die Fronten und Tasten darunter.
- **Eigenes Bild:** In der Großansicht eines Bildes hängt das Rahmen-Symbol es im Zimmer an die Wand. Es bleibt auf diesem Gerät; abnehmen lässt es sich unter „Ansicht“.
- **Ohne 3D:** Braucht der Browser zu viel Strom oder kann er kein WebGL 2, schaltet „Zimmer in 3D zeigen“ unter „Ansicht“ das Modell ab; der Monitor bleibt. Ohne Eingabe zeichnet das Zimmer nach einer Minute seltener, im Hintergrund gar nicht.

**Zeitleiste:** Das Lineal zeigt die letzten 24 Stunden: Das dunkle Band ist die Last (Prozessor oder Grafikkarte, was höher ist), wo nichts steht, war der PC aus. Den Schieber ziehen heißt zurückreisen: Licht, Uhr, PC, Monitor und Fronten zeigen, wie es damals war, auch welches Spiel oder welcher KI-Job lief. „Zurück zu jetzt“ oder ein Tipp auf das Zimmer beendet das, nach 45 s ohne Eingabe geschieht es von selbst. Der Knopf links spielt den ganzen Tag in 15 Sekunden ab.

**Bereiche:** **PC** (Zimmer, Bauteile, Steuerung), **Spiele** (wenn der Agent Steam findet), **Bilder** (Prompt für SIG und Galerie), **Tools** (Kacheln aus `tools`, Programme des Agenten, letzte KI-Jobs), **Dateien**, **Automatik** (Szenen und Zeitpläne), **Claude** und **System** (Selbsttest, Geräte, PC-Companion, Benachrichtigungen, Praxistests, Protokoll). Am Handy stehen die letzten vier unter „Mehr“.

### Schlicht

Das **Dashboard** zeigt oben, was läuft (Szenen, Spiel mit FPS, KI-Job), darunter sechs Ringe (Temperatur, Last und Grafikspeicher der Grafikkarte, Last, Arbeitsspeicher und Temperatur des Prozessors) und je Bauteil eine Karte mit der Linie der letzten zwei Minuten. Ringe und Balken werden orange und rot, wenn es warm oder voll wird. Weiter unten stehen Top 5 Programme, Strom und Kosten, Gesundheit und Statistik und der Verlauf. Die Leiste am unteren Rand führt zu **Tools**, **Steuerung** (Steuern, Automatik, Werkzeuge, Geräte und Protokoll), **Galerie**, **Spiele**, **Claude** und **Dateien**.

### Teich

Die Seite „PC“ ist ein Teich von oben, das Ufer trägt die Knöpfe und Karten. Am Handy schiebt es sich beim Scrollen über das Wasser, am Desktop steht es rechts daneben.

- **Seerosenblätter** sind Bauteile. Der Rand füllt sich mit der Auslastung, bei Hitze oder Platzmangel färbt sich das Blatt wie im Herbst. Antippen öffnet die Seite des Bauteils. Ton, Bildschirm, Eingabe und Ein/Aus öffnen die Tasten unter „Steuern“, zurück geht es mit „Teich“ oder der Zurück-Taste.
- **Kois** sind die Programme, die den PC gerade am meisten beschäftigen: groß heißt viel Arbeits- und Grafikspeicher, schnell heißt viel Last. Antippen nennt Name und Werte. Der Hub fragt sie beim Öffnen ab und danach etwa alle eineinhalb Minuten, bei einem angetippten Koi öfter. Lange aufs Wasser drücken füttert sie.
- **Lotus:** Zustand des PCs. Weit offen heißt, alles ist in Ordnung; je mehr er sich schließt, desto dringender ist ein Hinweis.
- **Regen** sind Daten aus dem Netz, ein **Bild auf dem Wasser** ist ein KI-Job: Am anderen Ufer ist er fertig.
- **Schilf:** die letzten 24 Stunden, Höhe ist die Last der Grafikkarte, Farbe ihre Temperatur. Wo nichts wächst, war der PC aus. Darüberziehen (oder die Pfeiltasten) zeigt Blätter und Licht zu diesem Zeitpunkt. „Zurück zu jetzt“ beendet das, nach 45 s ohne Eingabe geschieht es von selbst.
- **Eis:** Der PC ist aus. Den Finger oder die Maustaste etwa eine Sekunde auf dem Eis halten weckt ihn, der Knopf „PC aufwecken“ auch. Nur mit Vollzugriff.
- **Licht:** wie draußen, nachts steht der Mond in seiner heutigen Phase im Wasser. Unter „Ansicht“ lassen sich „Immer Tag“ und „Immer Nacht“ wählen, „Wasser bewegt sich“ abschalten und Geräusche einschalten. Ohne Eingabe zeichnet der Teich seltener, im Hintergrund gar nicht. Ohne WebGL 2 bleiben Blätter und Werte, Kois und Eis fehlen.

Die Bereiche sind dieselben wie im Diorama.

### Suchen oder befehlen

Die Lupe oben (am PC Strg K oder „/“) öffnet ein Feld für alles: Spiele, Programme, Szenen, Kacheln, Bauteile und Befehle wie „sperren“ oder „stumm“. Es versteht auch „in 30 Minuten aus“, „Lautstärke 40“ und Adressen (öffnen am PC). Anderer Text geht als Prompt an SIG oder in die Zwischenablage des PCs. Nur mit Vollzugriff.

**Ein- und Ausschalten:** Bei Energiesparmodus, Ruhezustand, Neustart und Herunterfahren fragt ein kurzer Tipp nach, Gedrückthalten führt sofort aus (mit `confirm_pin` kommt in beiden Fällen die PIN).

**Zustände:** **an** (Live-Daten), **aus** (Knopf „PC aufwecken“, zuletzt gesehen, letzte Werte, Verlauf), **startet** (Balken und Countdown), **Agent antwortet nicht** (der PC ist an, nur der Agent antwortet nicht, z. B. nach einem Neustart ohne Anmeldung oder einem Absturz; kein Aufwecken-Knopf, dafür ein Hinweis, was am PC zu tun ist). Diesen Fall erkennt der Hub nur mit seinem eigenen Tailscale-Knoten (`tailscale_authkey`, siehe unten): Antwortet der Agent nicht, schickt er alle 15 s einen Tailscale-Ping an den PC, den der Tailscale-Dienst dort unabhängig von Agent und Windows-Firewall beantwortet. Den PC findet er über den Rechnernamen, den der Agent zuletzt gemeldet hat (gemerkt in `/data/agent_hosts.json`), oder über `host`, wenn das die Tailscale-Adresse oder der Tailscale-Name ist. Ohne eigenen Tailscale-Knoten sieht ein PC ohne Agent weiter wie „offline“ aus.

„Display anlassen“ unter „Ansicht“ hält den Bildschirm an (Wake Lock, nur über HTTPS). Für ein altes Handy als Anzeige gibt es das Dauer-Display (siehe unten).

## Dauer-Display

Für ein altes Handy oder Tablet am Ladekabel: eine ruhige Vollbild-Anzeige auf schwarzem Grund mit Uhrzeit, großen Werten (GPU-Last,
GPU-Temperatur, VRAM, CPU-Last), dem laufenden KI-Job mit Vorschaubild und, während eines Spiels mit FPS-Messung, den FPS. Ist der PC aus,
zeigt sie „zuletzt online“, die letzten Werte und die Kacheln, die nicht auf dem PC laufen (z. B. Home Assistant, NAS).

- **Öffnen:** „Ansicht“ (Auge oben) › Dauer-Display (öffnet die Anzeige im Vollbild) oder die Adresse mit `#display` am Ende, z. B.
  als Lesezeichen. Bei der QR-Kopplung unter „Rechte des neuen Geräts“ **Dauer-Display** wählen: Das Gerät bekommt „Nur ansehen“ und
  öffnet nach dem Scannen gleich die Anzeige. Das Gerät merkt sich die Anzeige und öffnet sie auch nach dem Neuladen wieder.
- **Einstellungen:** Ein Tipp auf die Anzeige zeigt eine Leiste mit „Nachts dimmen“ (Zeitfenster, Standard 22:00–07:00, je Gerät
  gespeichert), „Vollbild“ und „Display beenden“. Nach 10 s verschwindet sie wieder.
- **Ohne Eingriff:** Bricht die Verbindung ab (WLAN-Aussetzer, Neustart des Hubs), steht oben „Keine Verbindung zum Hub“, die Werte werden
  blass, und die App verbindet sich von selbst neu. Kommt 30 s lang keine Meldung, ersetzt sie auch eine Verbindung, die nur noch offen
  aussieht. Geht der PC aus oder an, wechselt die Anzeige von selbst.
- **Gegen Einbrennen** verschiebt sich der Inhalt jede Minute um bis zu 6 Pixel.
- **Bildschirm an:** Die App hält den Bildschirm über die Wake-Lock-API an. Die gibt es nur über HTTPS (Tailscale, siehe „HTTPS /
  PWA-Installation“). Über `http://<pi-ip>:8099` geht das nicht; dann unter Android in den Entwickleroptionen „Aktiv lassen“ einschalten,
  damit der Bildschirm beim Laden anbleibt. Nach einem Tipp auf die Anzeige steht in der Leiste, ob der Bildschirm gehalten wird.
- Mit mehreren PCs zeigt die Anzeige den gewählten PC, bei „Alle“ den ersten.

## Anmeldung am Handy

1. **PIN:** Einmal die `pin` eingeben. Das Gerät bleibt danach angemeldet (eigenes Gerätetoken, die PIN wird nicht gespeichert).
2. **QR-Code:** Auf einem schon angemeldeten Gerät (oder in der HA-Oberfläche) unter System › Geräte „Gerät per QR koppeln“ wählen. Mit der Kamera des Handys scannen und den Link öffnen: Das Handy ist ohne Eingabe angemeldet. Der Code gilt 5 Minuten und nur einmal. Im Feld „Adresse des Hubs für das Handy“ muss die Adresse stehen, unter der das Handy den Hub erreicht (`http://<pi-ip>:8099` im Heimnetz oder die Tailscale-Adresse); bei Zugriff über HA setzt `public_url` den Vorschlag.
3. **Home Assistant (Ingress):** In der HA-Seitenleiste „PC-Companion“ oder im Add-on „Benutzeroberfläche öffnen“. Dort meldet HA dich an, PIN und Token entfallen. Fragt die Oberfläche trotzdem nach der PIN, steht im Add-on-Log eine Warnung mit der Quelladresse. Das Teilen-Menü (Android) und die PWA-Installation brauchen weiterhin den direkten Zugang.

Gekoppelte Geräte siehst und entfernst du unter System › Geräte. Wer die PIN ändert, meldet damit keine Geräte ab; ein einzelnes Gerät entfernst du in der Liste.

## HTTPS / PWA-Installation

**Am einfachsten: Tailscale im Add-on.** Im Tailscale-Adminbereich unter DNS **MagicDNS** und **HTTPS-Zertifikate** einschalten, unter Settings → Keys einen **Auth-Key** erzeugen (reusable, nicht ephemeral) und ihn als `tailscale_authkey` in die Add-on-Optionen eintragen (optional `tailscale_hostname`, Standard `pc-companion`). Nach dem Neustart steht im Log „Hub per HTTPS erreichbar unter https://…“. Diese Adresse am Handy öffnen und installieren. Der Hub läuft dazu als eigener Tailscale-Knoten (Userspace, nur im Tailnet, kein Funnel); die Anmeldung wird in `/data/tailscale` gespeichert. Der Schlüssel wird danach nicht mehr gebraucht und kann aus den Optionen entfernt werden.

Service Worker und „Zur Startseite hinzufügen“ funktionieren in Chrome nur über HTTPS. Empfohlen: Tailscale (`tailscale serve --bg 8099` auf dem Pi, dann `https://<pi>.<tailnet>.ts.net`). Über reines HTTP im LAN funktioniert das Dashboard, aber ohne PWA-Installation.

## Dateitransfer

Im Bereich „Datei senden“ Ziel wählen und Dateien aussuchen; der Fortschritt wird pro Datei angezeigt. Die Zielordner stehen in der `config.yaml` des Agenten unter `upload.targets` (auch NAS-Freigaben, z. B. `//nas/freigabe/Handy`). Der PC muss online sein.

**Ordner senden:** „Ordner wählen“ schickt einen ganzen Ordner samt Unterordnern. Am PC oder Tablet kannst du Ordner auch in die Ablagefläche ziehen. Am Ziel entsteht immer ein neuer Ordner; gibt es den Namen schon, heißt er „Urlaub (1)“. Ein zweites Senden mischt also nichts in den ersten Ordner. Je Ordner zeigt eine Zeile den Fortschritt („12 von 340“), darunter stehen Dateien, die nicht ankamen (z. B. zu groß). Kurze Aussetzer (WLAN, Neustart des Agenten) wartet der Hub ab und versucht es bis zu dreimal erneut. Ist der PC länger weg, bricht er ab und meldet, wie weit er kam. Leere Unterordner werden nicht übertragen. Während ein Ordner läuft, bleibt der Bildschirm an, wo der Browser das erlaubt (HTTPS). Den Knopf gibt es nur, wenn Browser und Agent Ordner können: Chrome und Edge am PC, Chrome auf Android (bei manchen Versionen ohne Ordnerauswahl); der Agent braucht Phase 12.11.

**Teilen-Menü (Android):** Die PWA über HTTPS installieren (Tailscale, siehe oben), dann erscheint „PC-Companion“ im Teilen-Menü von Chrome-Apps/Galerie/Dateien. Die geteilten Dateien werden hochgeladen, sobald die App offen und der PC online ist; ist er aus, warten sie im Browser-Speicher.

## Prompt-Inbox für SIG

Prompts für den Smart Image Generator (SIG) kannst du auch ablegen, wenn der PC aus ist. Das Feld „Was soll gemalt werden?“ steht auf der Seite „PC ist aus“ und, wenn der PC läuft, unter Bilder (in Schlicht unter Tools): Text (auf Deutsch, wie im Studio) und die Anzahl Bilder (1–8). Es erscheint nur auf Geräten mit Vollzugriff und nur für PCs, deren Agent den Token des Studios hat.

- **PC aus:** Der Hub merkt sich bis zu 20 Prompts in `/data/sig_inbox.json`. Sobald der PC online ist, gibt er sie über den Agenten an das Studio ab, den ältesten zuerst, und löscht sie danach. Läuft das Studio noch nicht (z. B. kurz nach dem Aufwecken), versucht er es nach 15 s, 30 s, 1 Min. … bis alle 5 Min. erneut; der Grund steht in der Inbox.
- **PC an:** Der Prompt geht gleich weiter.
- **Danach:** Der Job erscheint beim PC, das fertige Bild in der Galerie. Die Inbox zeigt einen Tag lang, was aus jedem Prompt wurde (ohne seinen Text): „wartet im Studio“, „läuft“, „Rückfrage im Studio“, „fertig, 2 Bilder“.
- **Rückfrage:** Fragt das Studio nach (der Text war mehrdeutig), kommt eine Meldung mit „Studio öffnen“. Die Antwort gibst du im Studio. Solange dort eine Rückfrage offen ist, hält der Hub weitere Prompts zurück: Ein kurzer Prompt würde sonst als Antwort gelten.
- **Abgelehnt:** Lehnt das Studio einen Prompt ab, bleibt er mit dem Grund in der Inbox, bis du ihn löschst oder „Erneut versuchen“ wählst.
- Prompts stehen nie in Meldungen, im Protokoll oder im Log des Add-ons. Die Vorschau „So verstehe ich dich“ ist für diese Prompts aus, weil sie niemand freigeben würde. Die Nachtschicht des Studios gibt es über die Inbox nicht (das Studio sperrt sie für Agenten).

**Einrichtung (einmal):** Im Ordner des Smart Image Generator `python tools\sig_token.py neu` ausführen. Das legt `%USERPROFILE%\.sig-agent.json` an; der Agent (ab Phase 12.7) meldet dann das Feature `sig_send`. Der Token darf im Studio nur Aufträge einreihen und Ergebnisse lesen.

## Tools (Kachel-Hub) und Job-Status

**Jobs:** Meldet ein Programm (SIG, MediaAI) seinen Status per `report_job` an den Agenten, zeigt das Dashboard Titel, Fortschritt, Restzeit und Vorschaubild (im Diorama auf dem Monitor); fertige und fehlgeschlagene Jobs bleiben 2 Minuten sichtbar. Unter „Bildschirm“ stehen dazu die wartenden Jobs mit ihrer Position und „Abbrechen“. Hält ein KI-Tool die gemeinsame GPU-Sperre von ai-core, steht dort, wer sie seit wann hält; mit der Agent-Option `gpu_lock.game_priority` hält der Agent sie, solange ein Spiel läuft, und neue KI-Jobs warten bis zum Spielende. Einbindung in die Programme: `docs/sig-integration.md` im PCCompanion-Repo.

**Bereich „Tools“:** Kacheln für alle eigenen Web-Oberflächen, die in einem neuen Tab öffnen: die KI-Tools auf dem PC, aber auch Home Assistant, Add-ons, NAS oder Raspberry Pis. Einrichtung über die Option `tools`:

```yaml
tools:
  - name: Master Dashboard
    url: "http://<pc-tailscale-ip-oder-name>:7880"
    group: KI
    icon: ai
    on_pc: true
  - name: Smart Image Generator
    url: "http://<pc-tailscale-ip-oder-name>:7870"
    group: KI
    icon: image
    on_pc: true
  - name: Home Assistant
    url: "http://<ha-adresse>:8123"
    group: Haus
    icon: home
```

| Feld | Bedeutung |
|---|---|
| `name`, `url` | Pflicht; nur `http://` und `https://` |
| `group` | Überschrift, unter der die Kachel steht (Reihenfolge wie in der Liste; Kacheln ohne Gruppe stehen unter „Weitere“) |
| `icon` | eines von `ai`, `image`, `video`, `bot`, `home`, `game`, `chart`, `drink`, `server`, `files`, `music`, `link`; ohne Angabe der Anfangsbuchstabe |
| `on_pc` | `true` für Seiten, die auf dem PC laufen: Ist er aus, prüft der Hub sie nicht und die Offline-Seite zeigt sie nicht (dort steht ja „PC aufwecken“) |
| `check` | `false` schaltet die Prüfung für diese Kachel ab |

**Erreichbarkeit:** Ein Punkt an der Kachel zeigt, ob die Seite antwortet: grün erreichbar, orange „antwortet mit Fehler“ (5xx), rot nicht erreichbar, ohne Punkt ungeprüft. Der Hub fragt dazu jede Adresse alle 30 s einmal ab, nur solange die App irgendwo offen ist, ohne Anmeldedaten und ohne Weiterleitungen zu folgen; jede Antwort unter 500 (auch eine Anmeldeseite) zählt als erreichbar. Adressen im Tailnet (`100.64.0.0/10`, `*.ts.net`) erreicht der Hub nur über seinen eigenen Tailscale-Knoten (`tailscale_authkey`): Dafür öffnet das Add-on auf `127.0.0.1` einen HTTP-Proxy dieses Knotens. Ohne eigenen Knoten erscheinen solche Kacheln als „nicht erreichbar“, obwohl das Handy sie öffnen kann, dann `check: false` setzen. `tools_check: false` schaltet die Prüfung und den Proxy ganz ab.

**Bei ausgeschaltetem PC** zeigt die Offline-Seite unter „PC aufwecken“ die Kacheln ohne `on_pc`, z. B. Home Assistant und NAS. Die App-Verknüpfung „Tools“ (lange auf das App-Symbol drücken) öffnet den Bereich direkt.

Das Master-Dashboard aus ai-core lauscht laut `master.json` auf der Tailscale-Adresse des PCs (Port 7880). Öffne die Links über **dieselbe Adresse**, die du in `tools` einträgst: Die Einmalanmeldung (SSO) von ai-core hängt am Cookie dieser Adresse. Das Handy muss im Tailscale-VPN sein. Eine Einbettung in die Seite selbst (iframe) funktioniert wegen der Cookie-Regeln (`SameSite=Strict`) nicht, daher öffnen die Kacheln die Seiten direkt.

## Wake-on-LAN-Checkliste

Der Hub sendet das Magic Packet dreimal im Abstand von 1 s, jeweils an Port 9 und 7.

BIOS „Wake on LAN“ aktivieren · Netzwerkadapter: „Nur Magic Packet“ · Windows-Schnellstart aus · LAN-Kabel · MAC notieren.

## Strom und Kosten

Unter „Strom“ (im Diorama eine Front auf der PC-Seite, in Schlicht eine Karte auf dem Dashboard, im Teich das Blatt „Strom“) stehen Verbrauch und Kosten von heute, der Woche und des Monats, die letzten Tage, Spiele und KI-Jobs. Der Hub rechnet die Leistung von GPU und CPU (Letzteres braucht `lhm.enabled` am Agenten) in kWh um und ordnet sie dem Tag, dem laufenden KI-Job und dem laufenden Spiel zu.
Mit `strompreis_ct_kwh` (ein fester Preis, z. B. `32`) kommen Kosten dazu. **Die Werte sind eine Untergrenze**, keine Zählermessung: Mainboard, Lüfter, Netzteil-Verluste und Peripherie fehlen. Für genaue Zahlen taugt eine Steckdose mit Messung in Home Assistant besser; die kWh-Sensoren des Hubs ergänzen sie.
Mit Home-Assistant-Anbindung schreibt der Hub jede Minute `sensor.pc_companion_<pc>_kwh_heute` und `…_kosten_heute` (abschaltbar mit `energy_sensors: false`).

## Zeitpläne

Unter **Automatik** legst du zeitgesteuerte Aktionen an (höchstens 30): Wochentage und Uhrzeit, dann *PC aufwecken*, *Szene ausführen* oder *PC ausschalten, wenn nichts läuft*.
Der Hub führt sie aus, auch bei ausgeschaltetem PC. Die Uhrzeit gilt in der Zeitzone aus der Option `timezone` (z. B. `Europe/Berlin`); ohne Angabe nimmt der Hub die Zeitzone des Add-ons.
Ein Zeitplan löst nur in den ersten Minuten ab seiner Uhrzeit aus: Wer den Hub um 07:30 nicht laufen hatte, bekommt den Lauf **nicht** nachträglich. „Nächsten Lauf überspringen“ gilt genau einmal.
„Ausschalten, wenn nichts läuft“ wartet bis zu *Zeitfenster* Minuten auf eine Ruhezeit (kein KI-Job, Spiel oder Szene, GPU < 15 %, CPU < 40 %) und schaltet dann per Energiesparmodus, Ruhezustand oder Herunterfahren aus.
Jeder Lauf und jede Auslassung steht im Protokoll („Zeitplan: …“).

## Sicherheits-PIN

Mit `confirm_pin` im Add-on verlangen kritische Aktionen eine zusätzliche PIN: Herunterfahren, Neustart, Ruhezustand, Energiesparmodus, Prozess beenden, Programm beenden, Spiel beenden und Szenen mit solchen Schritten.
Die PWA fragt die PIN ab; der Hub prüft sie (der Browser könnte sie nicht umgehen). Die PIN steht nur im Hub und im Gedächtnis der Seite für 60 Sekunden; sie ist unabhängig von `pin` (Anmeldung) und `ui_token`.
Nach 5 falschen Eingaben ist die Aktion 5 Minuten gesperrt. Aufwecken, Starten und Lautstärke brauchen keine PIN.

## Benachrichtigungen mit Aktionen

Ist `public_url` gesetzt (die Adresse, unter der du die PWA am Handy öffnest), tragen die Meldungen Knöpfe. Sie öffnen die PWA mit einem Befehl im Link (`#do=standby`, `wake`, `cancel-job:<id>`, `launch:<appid>`, `cleanup`, `tab:<name>`, `part:<bauteil>`, `scene:<id>`) und `&pc=<PC>`.
Die PWA fragt vor jeder Aktion einmal bestätigend nach. Sie meldet dich dafür nicht neu an: Das Handy muss bei der PWA angemeldet sein. Auf iOS zeigt Home Assistant keine URI-Knöpfe; dort öffnet das Tippen auf die Meldung die PWA.

## Fernbedienung

Maus und Tastatur des PCs vom Handy (im Diorama die Tastatur antippen, in Schlicht Steuerung › Steuern, im Teich „Eingabe“): Touchpad (ziehen bewegt, tippen klickt), Klicks, Scrollen, Pfeile/Enter/Esc/Tab und Texteingabe. Bewusst mehrfach abgesichert: am PC standardmäßig **aus** (`remote_input.enabled: true` in der `config.yaml` des Agenten), im Add-on nur mit gesetzter **`confirm_pin`**; jede Sitzung verlangt die PIN, dauert höchstens 15 Minuten (Standard 5) und endet von selbst. Nur Vollzugriff. Öffnen und Beenden stehen im Protokoll (einzelne Eingaben und der getippte Text nicht). Es gibt keine Alt-/Windows-Tasten, Text höchstens 200 Zeichen. Wichtig: Wer das Handy mit offener Sitzung in der Hand hat, steuert den PC.

## Szenen

Unter **Automatik** legst du Abfolgen an („Zocken“, „Über Nacht rendern“). Jeder Schritt ist ein fester Baustein: Programm/Spiel starten oder beenden, PC-Aktion (auch Anzeigeprofil, Lautstärke und Audio-Ausgabe), Energie-Plan,
Home-Assistant-Szene (`scene.<name>`, braucht die Home-Assistant-Anbindung des Add-ons), Warten (bis 300 s), Nachricht senden. Die Szenen liegen im Hub (`/data/scenes.json`), höchstens 20 mit je 30 Schritten.
Beim Ausführen zeigt eine Karte den Fortschritt; schlägt ein Schritt fehl, stoppt die Szene (die übrigen Schritte werden übersprungen). „PC bei Bedarf aufwecken“ sendet das Magic Packet und wartet auf den Agenten
(Zeiten wie bei „Aufwecken und starten“). Nur Geräte mit Vollzugriff dürfen Szenen sehen und ausführen; Nur-Ansicht-Geräte sehen sie nicht.

## Update laden und danach starten (Steam)

Im Spielblatt eines Spiels mit verfügbarem Update startet „Update laden und danach starten“ das Update (Steam prüft dabei die Dateien) und startet das Spiel selbst, sobald es fertig ist; ein erneutes Tippen bricht den Start ab, das Update läuft weiter. Der Zustand liegt im Hub: ein Neustart des Add-ons vergisst den Auftrag. „Zufall“ über dem Regal öffnet ein zufälliges installiertes Spiel (bevorzugt unter 2 Stunden Spielzeit).

## Aufwecken und starten (Steam)

Ist der PC aus, zeigt die Offline-Seite unter dem Aufwecken-Knopf die zuletzt gespielten Spiele (die Liste merkt sich der Browser, sobald der Bereich „Spiele“ einmal geöffnet war). Antippen weckt den PC und merkt das Spiel vor; sobald der Agent antwortet und Steam meldet, wartet der Hub kurz (`launch_delay_s`) und startet es. Auf der Warte-Seite steht „Danach startet …“ mit Abbrechen, am Ende kommt eine Meldung (und ein Protokolleintrag). Schlägt der Start fehl oder meldet sich der PC nicht rechtzeitig, steht der Grund dort. Das setzt `mac` (Wake-on-LAN) voraus.

Zwei Varianten, über `wake_mode` einstellbar (je PC):

| | `standby` (Energiesparmodus) | `cold` (heruntergefahren) |
|---|---|---|
| Ausschalten | Knopf **Energiesparmodus** unter „Ein und aus“ (oder Energie-Plan-Modus „Energiesparmodus“, MQTT-Button) | Herunterfahren |
| Danach | Sitzung, Agent und Steam laufen sofort weiter, Wecken dauert wenige Sekunden | Windows bootet, meldet sich an, startet Agent und Steam: 1–3 Minuten |
| Standard-Zeiten | Wartezeit 120 s, Pause vor dem Start 5 s | Wartezeit 300 s, Pause 25 s |
| Voraussetzung am PC | Netzwerkadapter darf den PC aufwecken („Gerät kann den Computer aus dem Ruhezustand aktivieren“ + „Nur Magic Packet“); Einstellungen → Konten → Anmeldeoptionen → „Wann soll Windows eine erneute Anmeldung verlangen?“ = **Nie** | **Automatische Anmeldung**, sonst läuft nach dem Start kein Agent |

*Autologin einrichten:* Sysinternals **Autologon** (Passwort wird als LSA-Secret gespeichert; bei Microsoft-Konto E-Mail und Kontopasswort, nicht die Hello-PIN). Alternativ `netplwiz`; der Haken „Benutzer müssen Benutzernamen und Kennwort eingeben“ erscheint unter Windows 11 erst, wenn „Nur Windows Hello-Anmeldung zulassen“ aus ist. Kein Klartext-Passwort in der Registry. Wer das nicht möchte, kann die Sitzung nach der Anmeldung per Aufgabe sperren (Agent, Steam und Spiele laufen hinter dem Sperrbildschirm weiter).

Wichtig: Der **Ruhezustand** (Knopf „Ruhezustand“, `shutdown /h`) ist etwas anderes als der Energiesparmodus. Wecken per Magic Packet aus dem Ruhezustand (S4) unterstützen nicht alle Mainboards und Netzwerkadapter; probiere es einmal aus. Läuft der PC nach dem Wecken, aber der Agent nicht (z. B. Neustart ohne Anmeldung), kann der Hub nichts starten und meldet das.
