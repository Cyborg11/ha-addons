# Eigene Designs: Nachschlagewerk

Ein Design bestimmt, wie das Dashboard aussieht und wo etwas steht. Was es kann, bleibt in jedem Design gleich. Mitgeliefert sind **Diorama** (der PC als 3D-Modell), **Schlicht** (Ringe, Karten, Diagramme) und **Teich** (der PC als Koi-Teich). Ein eigenes Design ist ein Ordner, im kleinsten Fall mit zwei Dateien.

**Zum ersten Mal hier?** [DESIGN-GUIDE.md](DESIGN-GUIDE.md) führt Schritt für Schritt vom einfachen zum aufwendigen Design und sagt, wie ein Agent dabei vorgeht. Diese Seite hier ist zum Nachschlagen.

## In fünf Minuten

**Auf dem Hub, ohne Entwicklungsumgebung.** Der Hub hat in Home Assistant einen eigenen Ordner: `app_configs/<…>_pc_companion_hub/designs` (in älteren Versionen heißt der erste Teil `addon_configs`). Über Samba, SSH oder einen Datei-Editor dort einen Ordner anlegen, zum Beispiel `abend`, mit diesen beiden Dateien:

```json
{ "name": "Abend", "extends": "schlicht" }
```

```css
:root { --bg: #0b1020; --front: #141b31; --bar: #0b1020; --accent: #9db4ff; --primary: #9db4ff; --ok: #9db4ff; }
```

Die erste heißt `design.json`, die zweite `style.css`. Dashboard neu laden, Auge antippen: „Abend“ steht zur Wahl. Änderungen an den Dateien wirken beim nächsten Neuladen, ein Neustart ist nicht nötig. Hat das Design einen Fehler, steht in der Auswahl, welcher. Ein helles Design braucht mehr Werte, eine vollständige Vorlage steht in der Anleitung.

**Mit diesem Repository.** Im Ordner `pc_companion_hub`:

```
python dev/design.py new "Mein Design"        legt app/designs/mein-design an
python dev/serve_demo.py --watch              zeigt es mit erfundenen Daten, ganz ohne PC, und lädt bei jeder Änderung neu
python dev/design.py check app/designs/mein-design
python dev/design.py look app/designs/mein-design      öffnet jede Seite im Browser, macht Bilder und meldet, was nicht passt
```

Fertige Beispiele: `dev/example/leitstand` hat eine eigene Anordnung und ein eigenes Skript, `dev/example/reissbrett` ist Schlicht als technische Zeichnung, nur mit anderen Werten. Seine `design.json`:

```json
{
  "name": "Reißbrett",
  "description": "Beispiel: Schlicht als technische Zeichnung, nur mit anderen Werten.",
  "extends": "schlicht",
  "theme_color": "#e9eff6"
}
```

## So hängt es zusammen

Der Hub setzt die Seite beim Aufruf zusammen (`app/webui.py`):

| Teil | Wo | Aufgabe |
|---|---|---|
| Rahmen | `app/page.html` | Kopf der Seite, Fenster, Dauer-Display, Bildbetrachter. Immer dabei |
| Layout | `layout.html` im Design | was wo steht |
| Bausteine | `app/blocks/*.html` | das Markup je einer Funktion, vom Layout eingefügt |
| Stile | `app/static/base.css`, dann das Grunddesign, dann `style.css` im Design | Spätere Regeln gewinnen |
| Skripte | `app/static/*.js`, dann die des Designs | Daten, Aktionen, Verhalten |

Es gibt drei Stufen, jede baut auf der vorigen auf:

1. **Nur Werte ändern:** `design.json` mit `extends` und eine `style.css`.
2. **Neu anordnen:** dazu eine `layout.html`. Live-Werte und Knöpfe gehen ohne Skript. Schlicht ist so gebaut und kommt ohne eine Zeile JavaScript aus.
3. **Eigenes Verhalten:** dazu eigene Skripte, wie im Diorama.

## design.json

| Eintrag | Bedeutung |
|---|---|
| `name` | Name in der Auswahl, höchstens 40 Zeichen |
| `description` | ein Satz dazu, höchstens 200 Zeichen |
| `extends` | Grunddesign: `schlicht`, `diorama`, `teich` oder ein eigenes. Von dort kommen Layout, Bausteine und Stile, soweit das Design nichts Eigenes mitbringt. Die Skripte des Grunddesigns laufen nur mit, solange auch sein Layout gilt |
| `theme_color` | Farbe der Browser-Leiste am Handy, Form `#1a2b3c` |
| `styles` | Liste der Stildateien. Ohne Angabe: `style.css`, falls vorhanden |
| `scripts` | Liste der Skripte in Ladereihenfolge. Ohne Angabe: `script.js`, falls vorhanden |
| `preload` | Schriften, die der Browser vorab laden soll |
| `preview` | Bild für die Auswahl (Verhältnis 16 zu 10). Ohne Angabe: `preview.webp`, `.png` oder `.jpg`; sonst zeigt die Auswahl den Anfangsbuchstaben |
| `order` | Zahl für die Reihenfolge in der Auswahl |
| `api` | Fassung dieser Anleitung, für die das Design gebaut ist, zurzeit `1`. Ein älterer Hub sagt dann, dass er zu alt ist |

Der Ordnername ist die Kennung des Designs: Kleinbuchstaben, Ziffern, Bindestriche. Ordner mit `_` oder `.` am Anfang übergeht der Hub, praktisch für Vorlagen.

## Farben und Formen

Wer auf Schlicht aufbaut, kommt oft allein mit diesen Variablen aus. Sie stehen in `:root`. Die mit Stern kennt auch das Diorama; dort folgen die Flächen und Textfarben allerdings der Tageszeit, `stage.js` setzt sie.

| Variable | Wofür |
|---|---|
| `--bg` * | Seite |
| `--glow-1`, `--glow-2` | zwei weiche Lichter hinter der Seite |
| `--panel` | Karten, auch ein Verlauf |
| `--front` * | Fenster und Meldungen über der Seite, ohne Durchsicht |
| `--front2` * | Knöpfe und Kacheln |
| `--well` * | Eingabefelder, Diagramme |
| `--track` | leerer Teil von Ringen und Balken |
| `--line` *, `--grid` * | Rahmen, Hilfslinien in Diagrammen |
| `--shadow` | Schatten der Karten |
| `--bar` | Navigation am unteren Rand |
| `--ink` *, `--ink2` *, `--ink3` * | Text: normal, zweitrangig, leise |
| `--accent` *, `--accent-ink` * | Akzent (Auswahl, Fokus) und Text darauf |
| `--primary` | Fläche des wichtigsten Knopfs |
| `--ok` *, `--warn` *, `--crit` * | in Ordnung, Hinweis, Fehler |
| `--gpu`, `--temp`, `--cpu`, `--ram`, `--net`, `--disk` | je Bauteil eine Farbe |
| `--chart-load` *, `--chart-temp` *, `--chart-alt` * | Diagramme: Last, Temperatur, zweite Richtung (Upload) |
| `--chart-gpu`, `--chart-power`, `--chart-vram`, `--chart-cpu`, `--chart-ram` | Verlauf je Messwert, sonst gilt `--chart-load` |
| `--radius` *, `--radius-s`, `--pill` | Ecken: Karten, Knöpfe und Felder, Auswahlknöpfe |
| `--text` *, `--num` * | Schrift für Text und für große Zahlen |

`color-scheme: light` oder `dark` gehört ebenfalls in `:root`, danach richten sich Listen, Uhren und Regler des Browsers. Eigene Schriften liegen im Ordner des Designs und kommen mit `@font-face` und `url(name.woff2)` dazu, nicht aus dem Internet.

## Eigene Anordnung: layout.html

Eine vollständige, sehr kleine Anordnung:

```html
<header>
  <b id="host"></b> <span id="badge"></span>
  <button data-do="view" type="button">Ansicht</button>
</header>
<nav id="pcbar" hidden></nav>
<p id="warn" hidden>Die Versionen von Agent und Hub passen nicht zusammen.</p>

<!-- include login -->
<!-- include overview -->
<!-- include offline -->
<!-- include waking -->

<main id="live" hidden>
  <div class="view" data-view="dash">
    <p>Grafikkarte <b data-text="gpu.temp"></b>, <b data-text="gpu.load"></b></p>
    <!-- include job -->
    <!-- include power -->
  </div>
  <div class="view" data-view="steam" hidden>
    <!-- include games -->
  </div>
</main>

<nav id="tabs" hidden>
  <button data-tab="dash" type="button">PC</button>
  <button data-tab="steam" data-feature="steam" type="button" hidden>Spiele</button>
</nav>
```

**Nötig** sind die vier Bausteine `login`, `overview`, `offline` und `waking` sowie Elemente mit `id` `host`, `badge`, `tabs`, `pcbar`, `warn` und `live`. Fehlt etwas davon, lässt sich das Design nicht wählen und die Auswahl nennt den Grund. Ein Knopf mit `data-do="view"` sollte dabei sein, sonst führt nur noch die Adresse `/?design=diorama` zurück zur Auswahl.

**Nicht nötig** ist alles andere. Was ein Layout weglässt, ist dort nicht zu sehen; die Funktion selbst läuft weiter und stört nicht.

**Bereiche:** Jedes `.view` mit `data-view` ist ein Bereich, der erste ist die Startseite. `#tabs [data-tab]` sind die Knöpfe dazu. Links aus Meldungen und Befehle verwenden immer dieselben Namen: `dash`, `steam`, `gallery`, `tools`, `files`, `auto`, `claude`, `system`. Fasst ein Design mehrere zusammen, sagt `data-area`, wo ein Bereich untergebracht ist. Unterseiten innerhalb eines Bereichs tragen `data-sub`, ihre Knöpfe `data-go`:

```html
<div class="view full" data-view="ctrl" hidden>
  <button class="segbtn" data-go="devices" type="button">Geräte</button>
  <div data-sub="devices" data-area="system" hidden> … </div>
</div>
```

Passen am Handy nicht alle Bereiche in die Leiste: Knöpfe mit der Klasse `second` zeigt der Knopf `id="more_open"` in einem Fenster, mit dem Text aus `data-hint` dazu (siehe Diorama).

**Bauteile:** `data-part` sagt, wo ein Teil des PCs steht: `gpu`, `cpu`, `ram`, `disk`, `net`, `energy`, `health`, `screen`, `audio`, `input`, `power`. Dorthin führen Meldungen wie „GPU sehr heiß“.

**Sichtbarkeit:** `data-feature="steam"` zeigt ein Element nur, wenn der Agent die Funktion hat (dann mit `hidden` beginnen lassen). Die Klasse `full` blendet es auf Geräten aus, die nur ansehen dürfen.

### Bausteine

| Baustein | Inhalt |
|---|---|
| `login`, `overview`, `offline`, `waking` | Anmeldung, alle PCs, PC ist aus, PC startet |
| `job`, `fps`, `gpulock` | laufender KI-Job (gilt zugleich als Bauteil `screen`), Bilder pro Sekunde, wer die Grafikkarte belegt |
| `scene-buttons`, `scenes`, `schedules` | Szenen als Knöpfe, Szenen verwalten, Zeitpläne |
| `energy`, `health`, `history`, `top` | Strom und Kosten, Zustand, Verlauf, Programme mit der größten Last |
| `power`, `powerplan` | sperren bis herunterfahren, später ausschalten |
| `media`, `audio-output` | Lautstärke und Medientasten, Wiedergabegerät |
| `screen`, `displaymode` | Screenshot und Bildschirm aus, Anzeige erweitern oder duplizieren |
| `remote`, `link`, `clipboard` | Maus und Tastatur, Adresse am PC öffnen, Zwischenablage |
| `playing`, `games`, `downloads`, `cleanup` | laufendes Spiel, Bibliothek, Steam-Downloads, Aufräumen |
| `prompt`, `gallery` | Prompt für den Smart Image Generator, Bilder |
| `tiles`, `programs`, `processes`, `job-history` | Kacheln, Programme, Prozesse beenden, letzte KI-Jobs |
| `upload`, `browse` | Dateien senden, Dateien am PC ansehen |
| `claude` | Sitzungen von Claude Code |
| `selftest`, `devices`, `companion`, `notify`, `practice`, `audit` | Selbsttest, Geräte, Agent und Hub, Benachrichtigungen, Praxistests, Protokoll |
| `icons`, `windows`, `display` | Symbole, Fenster, Dauer-Display. Fügt der Rahmen selbst ein |
| `view-options`, `viewer-actions` | leer: Platz für eigene Einstellungen im Fenster „Ansicht“ und eigene Knöpfe im Bildbetrachter |

`python dev/design.py blocks` zeigt dieselbe Liste mit den Beschreibungen aus den Dateien.

**Einen Baustein anders aufbauen:** eine Datei gleichen Namens in `blocks/` im Design ablegen, sie ersetzt die des Hubs. Alle Elemente mit `id` müssen darin vorkommen, denn die Skripte suchen sie; was nicht zu sehen sein soll, bekommt `hidden`. Beispiel: `app/designs/schlicht/blocks/energy.html`. Auch neue eigene Bausteine sind möglich.

## Werte ohne Skript

Diese Attribute füllt der Hub einmal je Sekunde (`app/static/values.js`):

| Attribut | Wirkung |
|---|---|
| `data-value="gpu.temp"` | die Zahl |
| `data-unit="gpu.temp"` | ihre Einheit |
| `data-text="gpu.temp"` | Zahl und Einheit |
| `data-fill="gpu.load"` | setzt `--v` von 0 bis 1. Der Stil macht daraus einen Balken (`width: calc(var(--v) * 100%)`), einen Ring oder eine Säule |
| `data-level="gpu.temp"` | Klasse `lv-warn` oder `lv-crit`. Eigene Grenzen: `data-level="gpu.temp 70 82"` |
| `data-if="gpu.mem_temp"` | Element nur da, wenn der PC den Wert liefert |
| `data-line="gpu.load gpu.temp"` | an einem `<canvas>`: Linie der letzten zwei Minuten in den Farben `--line1` und `--line2` |
| `data-each="disks"` | wiederholt das enthaltene `<template>` je Eintrag: `disks`, `drives` (Temperaturen der Laufwerke), `cores` (Threads) |

| Werte | |
|---|---|
| Grafikkarte | `gpu.name`, `gpu.load`, `gpu.temp`, `gpu.power`, `gpu.power_limit`, `gpu.vram`, `gpu.vram_total`, `gpu.vram_load` (in Prozent), `gpu.clock`, `gpu.fan`, `gpu.fan_rpm`, `gpu.mem_temp` |
| Prozessor | `cpu.load`, `cpu.temp`, `cpu.clock`, `cpu.power`, `cpu.threads` |
| Arbeitsspeicher | `ram.used`, `ram.free`, `ram.total`, `ram.load` (in Prozent), `ram.temp` |
| Netzwerk, Laufwerke | `net.down`, `net.up`, `disk.free` (alle zusammen) |
| PC | `pc.name`, `pc.uptime`, `pc.power` (Grafikkarte und Prozessor) |
| In `data-each` | `.name`, `.load`, `.free`, `.total`, `.temp` |

Grenzen bei `data-level` sind Prozent oder Grad. Bei Werten mit wechselndem Höchstwert (`gpu.power`, `gpu.vram`, `ram.used`) gelten sie in Prozent davon. Ein Balken je Laufwerk:

```html
<div data-each="disks"><template>
  <div data-level=".load 85 95"><b data-value=".name"></b> <span data-text=".free"></span> frei <div class="bar"><i data-fill=".load"></i></div></div>
</template></div>
```

## Knöpfe ohne Skript

`data-do` macht aus jedem Element einen Knopf für die App: `view` (Fenster „Ansicht“), `search` (Suchen oder befehlen), `display` (Dauer-Display), `fullscreen`, `awake` (Display anlassen), `tab:steam`, `part:gpu`, `show:inboxpanel` (Element mit dieser `id`), `design:schlicht`.

`data-act` löst eine Aktion am PC aus: `lock`, `standby`, `sleep`, `restart`, `shutdown`, `monitor_off`, `mute`, `media_play_pause`, `media_next`, `media_prev`. Mit `data-confirm="Frage?"` fragt der Knopf vorher nach. Mit `data-hold` führt Gedrückthalten die Aktion ohne Frage aus. Bei allem, was den PC ausschaltet, gehört `data-confirm` dazu.

## Klassen

Die Skripte erzeugen Listen und Zeilen mit immer denselben Klassen. Ein Design auf Basis von Schlicht oder Diorama erbt deren Aussehen, eines ohne Grunddesign gestaltet sie selbst.

| Klasse | Was es ist |
|---|---|
| `.block`, `.vhead` | ein Baustein, Kopf mit Überschrift und Bedienung |
| `.row`, `.btns`, `.seg` mit `.segbtn`, `.choices` | Zeile, Knopfgruppe, Auswahl nebeneinander, Auswahl aus einer Liste; gewählt ist `.on` |
| `.primary`, `.danger`, `.icon`, `.linkbtn`, `.big` | Arten von Knöpfen |
| `.rows`, `.item`, `.acts`, `.toprow` | Listen, Eintrag mit Knöpfen, Eintrag mit Balken |
| `.figs` mit `.fig`, `.bar`, `.barrow` mit `.barcol`, `.chart` | große Zahlen, Balken, Säulen, Diagramm |
| `.note`, `.msg`, `.hint`, `.empty`, `.muted` | Hinweis, Rückmeldung, Erklärung, „noch nichts da“, leiser Text |
| `.lv-warn`, `.lv-crit`, `.ok`, `.warn`, `.bad` | Zustände |
| `.tile`, `.shelf` mit `.sttile`, `.gtile`, `.cccard` | Kachel, Spiel, Bild, Claude-Sitzung |
| `.fold` | aufklappbarer Baustein (`<details>`) |
| `.sr` | nicht zu sehen, nur für Vorleseprogramme |
| `.sheet` mit `.sheetbox`, `.toast`, `.floating` | Fenster, Meldung, Fortschritt einer Szene |

An `body` stehen `data-view` (`wait`, `login`, `offline`, `waking`, `live`, `overview`), `data-tab` (offener Bereich) sowie die Klassen `readonly`, `many` (mehrere PCs) und `lost` (keine Verbindung zum Hub).

## Eigene Skripte

Sie laufen nach denen des Hubs, im selben Fenster und mit denselben Rechten. Bibliotheken braucht es nicht; Vieles ist schon da (`app/static/ui.js`, `app.js`):

| Helfer | Wofür |
|---|---|
| `$(id)`, `mk(tag, text, klasse)`, `icon(name)` | Element holen, Element bauen, Symbol |
| `ask(frage)`, `tell(text)`, `toast(text, ok)` | Rückfrage, Hinweis, kurze Meldung |
| `watch(element, laden, ms)`, `seen(element)`, `layout()` | nur arbeiten, solange etwas zu sehen ist; ist es zu sehen?; Bescheid geben, dass sich das geändert hat |
| `calm()` | weniger Bewegung gewünscht |
| `store.get(name)`, `store.set(name, wert)` | auf diesem Gerät merken |
| `showTab(bereich)`, `openPart(bauteil)`, `closePart()` | dorthin wechseln |
| `view`, `tab`, `role`, `features` | was gerade zu sehen ist, `full` oder `view`, Funktionen des Agenten. Nur lesen |
| `de`, `gb`, `rate`, `span`, `kwh` | Zahlen, Größen und Zeiten auf Deutsch |

**Ereignisse** an `window`:

| Ereignis | `detail` |
|---|---|
| `pcc:snap` | Messwerte, etwa jede Sekunde. Die Elemente mit `data-value` und den anderen Attributen sind dann schon gefüllt |
| `pcc:state` | Zustand des PCs: `status`, `last_seen`, `snapshot`, … |
| `pcc:layout` | etwas ist aufgegangen oder zu; prüfen, was zu sehen ist |
| `pcc:pc`, `pcc:featureschange` | anderer PC gewählt, Funktionen haben sich geändert |
| `pcc:energy` | Strom und Kosten: `today`, `week`, `month` mit je `kwh` und `eur` (`null` ohne Strompreis), dazu `days`, `games`, `jobs`. Kommt, solange ein Element mit `data-needs="energy"` zu sehen ist |
| `pcc:issues` | Hinweise zum Zustand: Liste mit `level` (`warn` oder `bad`) und `text`, leer heißt alles in Ordnung, `null` heißt, die erste Prüfung läuft noch. Kommt, solange ein Element mit `data-needs="health"` zu sehen ist |
| `pcc:viewer` | Bild im Betrachter: `{blob, video}` oder `null` |
| `pcc:lost` | Verbindung zum Hub verloren |

**Haken** an `PccDesign`, alle freiwillig: `place(view, tab)` nach jedem Wechsel, `openPart(id)` und `closePart()`, um Bauteile auf eigene Art zu öffnen, `part` für das offene Bauteil (Zurück-Taste). Antwortet `openPart` mit `false`, zeigt der Hub das Bauteil auf dem üblichen Weg (ab Hub 0.56.1).

**Daten** von `PccData`: `live` (letzte zwei Minuten), `history(stunden)`, `top()`, `value("gpu.temp", snap)`. **Befehle** für das Suchfeld: `pccCommand.add([{ t: "Titel", w: "weitere Wörter", i: "clock", run: () => {} }])`.

Fehler in einem eigenen Skript meldet das Dashboard mit Datei und Zeile und bietet an, zu einem mitgelieferten Design zu wechseln.

## Vor dem Weitergeben

- `python dev/design.py check ORDNER` meldet Fehler und gibt Hinweise: unbekannte Werte, schwacher Kontrast, Adressen aus dem Internet, weggelassene Bausteine.
- `python dev/design.py look ORDNER` öffnet alle Bereiche, Bauteile und Zustände in sieben Fenstergrößen, macht Bilder und meldet Skriptfehler, Überstehendes, schlecht lesbaren Text und zu kleine Knöpfe. Braucht Chrome, Chromium oder Edge.
- Zum Schluss selbst in der Demo ansehen. Die Zustände stehen in der Adresse: `demo=job`, `game`, `idle`, `off`, `waking`, `login`, `empty` (leere Listen), `bare` (Messwerte fehlen), dazu `role=view` und `pcs=2`.
- Text braucht 4,5 : 1 Kontrast. Alles muss mit der Tastatur erreichbar sein, der Fokus sichtbar bleiben.
- Keine Emojis als Symbole. Die Linien-Symbole des Hubs: `<svg class="i"><use href="#i-clock"/></svg>`, Namen in `app/blocks/icons.html`.
- Ein Design darf Skripte enthalten, und die dürfen im Dashboard alles, was du darfst. Fremde Designs nur aus Quellen einsetzen, denen du vertraust.

Soll ein Design in dieses Repository, kommt sein Ordner nach `app/designs`; die Tests prüfen es dort von selbst mit.
