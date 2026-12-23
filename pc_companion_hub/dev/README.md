# Entwicklung der Oberfläche

Dieser Ordner gehört nicht zum Add-on (das Dockerfile kopiert nur `app/`). Er enthält Werkzeuge für die Weboberfläche. Wie man ein Design baut, steht Schritt für Schritt in [DESIGN-GUIDE.md](../DESIGN-GUIDE.md), alles zum Nachschlagen in [DESIGNS.md](../DESIGNS.md).

| Datei | Zweck |
|---|---|
| `serve_demo.py`, `demo.js` | Oberfläche ohne Hub, Agent und Home Assistant mit erfundenen Daten: `python dev/serve_demo.py`, dann `http://127.0.0.1:8098/?demo=game&design=schlicht`. Mit `--watch` lädt die Seite bei jeder Änderung neu. Weitere Zustände stehen oben in `demo.js` (`job`, `idle`, `bare`, `off`, `waking`, `down`, `login`, `empty`, `role=view`, `pcs=2`, `at=21.5` für die Uhrzeit) |
| `design.py` | Designs anlegen und prüfen: `python dev/design.py new "Mein Design"`, `check`, `look`, `blocks` |
| `look.py` | hinter `design.py look`: öffnet ein Design in Chrome oder Edge, macht Bilder von allen Seiten und Zuständen und meldet, was übersteht, schlecht lesbar oder kaputt ist. Ohne Zusatzpakete |
| `example/reissbrett`, `example/leitstand` | Beispiele zur Anleitung: Schlicht mit anderen Werten; eigene Anordnung mit eigenem Skript. Nur in der Demo zu sehen, nicht im Add-on. Auszüge aus dem Leitstand stehen in DESIGN-GUIDE.md, ein Test hält beide gleich |
| `bake_room.mjs` | Diorama, Lichtberechnung für das Zimmer: `node dev/bake_room.mjs 900` schreibt `room-tall.bin` (Handy) und `room-wide.bin` (Desktop). Nach jeder Änderung an `room-mesh.js` nötig, ein Test prüft das |
| `contrast.mjs` | Diorama, Kontrast aller Textfarben zu jeder Tageszeit im Jahr: `node dev/contrast.mjs`. Läuft auch in den Tests |

## Aufbau

Kern und Aussehen sind getrennt. **`app/static`** ist der Kern: Verbindung, Daten, Aktionen, Dialoge und je Funktion ein Skript; er kennt kein Design. **`app/blocks`** enthält das Markup je Funktion, **`app/designs`** die Designs, **`app/webui.py`** setzt daraus die Seite zusammen. Ein Design hängt sich in den Kern ein (`PccDesign`, Ereignisse `pcc:…`), nie umgekehrt; ein Test prüft das.

Im Kern: **`ui.js`** Dialoge und gemeinsame Helfer (`watch()` startet Abfragen nur, solange ein Bereich zu sehen ist), **`design.js`** Auswahl und Haken, **`app.js`** Anmeldung, Verbindung, Bereiche, **`values.js`** Live-Werte für Layouts, **`chart.js`** Diagramme, **`command.js`** Suchfeld, **`back.js`** Zurück-Taste.

### Diorama (`app/designs/diorama`)

- **`light.js`** rechnet aus dem Datum das Licht: Sonnenstand, Farbe von Fensterlicht, Sonne und Mond. Daraus folgen die Seitenfarben für Wand, Tisch und Holz (`--wall`, `--desk`, `--birch`). `stage.js` setzt sie als CSS-Variablen. Feste Farben gibt es nur für Holz-Knöpfe, Diagramme und Zustände.
- **`room-mesh.js`** baut das Modell (Maße in Zentimetern) in zwei Anordnungen: `tall` und `wide`. Dieselbe Datei nutzen Browser und Lichtberechnung.
- **`bake_room.mjs`** verfolgt Lichtwege von jedem Punkt des Modells und speichert, wie viel Licht vier Lampen dort liefern: Fenster, Grundhelligkeit, Monitor, Lichtleisten im Gehäuse. Der Browser multipliziert das mit den aktuellen Farben. Deshalb können sich Tageszeit, Monitorbild und Temperatur ändern, ohne neu zu rechnen. Direkte Sonne und ihr Schatten entstehen live.
- **`room.js`** zeichnet mit WebGL 2, ohne Bibliothek. Die Kamera schaut durch die Seite wie durch ein Fenster: Die Tischkante liegt genau auf der Unterkante und bewegt sich nicht, auch wenn sich der Blick bewegt.
- **`stage.js`** verbindet Zimmer und Daten: Monitor (echter HTML-Text über dem 3D-Bild), Kamerafahrten, Antippen, Licht. Ohne WebGL bleibt nur der Monitor.
- **`dash.js`** sind Fronten und Bauteilseiten, **`ruler.js`** die Zeitleiste.

### Schlicht (`app/designs/schlicht`)

Nur HTML und CSS. Die Werte kommen über `data-value`, `data-fill`, `data-line` und `data-each` aus `values.js`. Die Farben stehen in `:root` der `style.css`, damit andere Designs darauf aufbauen können.

### Teich (`app/designs/teich`)

Baut auf Schlicht auf, mit eigenem Layout und eigenen Skripten. WebGL 2 ohne Bibliothek; ohne WebGL bleibt eine flache Fassung (`tk-flat`).

- **`water.js`** zeichnet: Wellen als Höhenfeld, Kiesgrund (entsteht beim Start), Kois, Blätter, Lotus, Eis, Licht. Es kennt keine Daten, `draw()` bekommt alles übergeben.
- **`day.js`** rechnet aus dem Datum Sonnenstand, Farben und Mondphase, **`koi.js`** das Schwimmen.
- **`pond.js`** verbindet Teich und Daten: Anordnung, Kamera, Berührung, Schilder über dem Wasser (echter HTML-Text), Bildrate. **`reeds.js`** ist das Schilf mit den letzten 24 Stunden, **`land.js`** das Ufer mit den Bauteilseiten.
- Mit reduzierter Bewegung steht das Wasser still und wird nur bei neuen Werten gezeichnet.

## Regeln

- Kein Text unter 4,5 : 1 Kontrast, zu keiner Tageszeit.
- Fragen über `ask()`, nie `confirm()`. Symbole als Linien aus dem Sprite in `app/blocks/icons.html`, keine Emojis.
- Eine Farbe je Messgröße, im Diorama Ocker für Last, Rot für Temperatur, Blau für die zweite Richtung (Upload).
- Neues Kern-Skript: in `SCRIPTS` in `webui.py` eintragen. Neuer Baustein: Datei in `app/blocks`, erste Zeile sagt, wofür; dazu ein Platz in allen Designs und eine Zeile in `DESIGNS.md`. Sonst ist nichts einzutragen: Liste und Name des Caches im Service Worker entstehen von selbst.
