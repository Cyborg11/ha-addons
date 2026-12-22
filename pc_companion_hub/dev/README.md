# Entwicklung der Oberfläche

Dieser Ordner gehört nicht zum Add-on (das Dockerfile kopiert nur `app/`). Er enthält Werkzeuge für die Weboberfläche in `app/static`.

| Datei | Zweck |
|---|---|
| `serve_demo.py`, `demo.js` | Oberfläche ohne Hub, Agent und Home Assistant mit erfundenen Daten: `python dev/serve_demo.py`, dann `http://127.0.0.1:8098/?demo=game`. Weitere Zustände stehen oben in `demo.js` (`job`, `idle`, `off`, `waking`, `down`, `login`, `empty`, `role=view`, `pcs=2`, `at=21.5` für die Uhrzeit) |
| `bake_room.mjs` | Lichtberechnung für das Zimmer: `node dev/bake_room.mjs 900` schreibt `room-tall.bin` (Handy) und `room-wide.bin` (Desktop). Nach jeder Änderung an `room-mesh.js` nötig, ein Test prüft das |
| `contrast.mjs` | Kontrast aller Textfarben zu jeder Tageszeit im Jahr: `node dev/contrast.mjs`. Läuft auch in den Tests |

## Aufbau

- **`light.js`** rechnet aus dem Datum das Licht: Sonnenstand, Farbe von Fensterlicht, Sonne und Mond. Daraus folgen die Seitenfarben für Wand, Tisch und Holz (`--wall`, `--desk`, `--birch`). `stage.js` setzt sie als CSS-Variablen. Feste Farben gibt es nur für Holz-Knöpfe, Diagramme und Zustände.
- **`room-mesh.js`** baut das Modell (Maße in Zentimetern) in zwei Anordnungen: `tall` und `wide`. Dieselbe Datei nutzen Browser und Lichtberechnung.
- **`bake_room.mjs`** verfolgt Lichtwege von jedem Punkt des Modells und speichert, wie viel Licht vier Lampen dort liefern: Fenster, Grundhelligkeit, Monitor, Lichtleisten im Gehäuse. Der Browser multipliziert das mit den aktuellen Farben. Deshalb können sich Tageszeit, Monitorbild und Temperatur ändern, ohne neu zu rechnen. Direkte Sonne und ihr Schatten entstehen live.
- **`room.js`** zeichnet mit WebGL 2, ohne Bibliothek. Die Kamera schaut durch die Seite wie durch ein Fenster: Die Tischkante liegt genau auf der Unterkante und bewegt sich nicht, auch wenn sich der Blick bewegt.
- **`stage.js`** verbindet Zimmer und Daten: Monitor (echter HTML-Text über dem 3D-Bild), Kamerafahrten, Antippen, Licht. Ohne WebGL bleibt nur der Monitor.
- **`dash.js`** sind Fronten und Bauteilseiten, **`ruler.js`** die Zeitleiste, **`chart.js`** die Diagramme, **`command.js`** das Befehlsfeld, **`ui.js`** Dialoge und gemeinsame Helfer (`watch()` startet Abfragen nur, solange ein Bereich zu sehen ist).

## Regeln

- Kein Text unter 4,5 : 1 Kontrast, zu keiner Tageszeit.
- Fragen über `ask()`, nie `confirm()`. Symbole als Linien aus dem Sprite in `index.html`, keine Emojis.
- Eine Farbe je Messgröße: Ocker für Last, Rot für Temperatur, Blau für die zweite Richtung (Upload).
- Neue Dateien in `sw.js` eintragen und dort `CACHE` erhöhen.
