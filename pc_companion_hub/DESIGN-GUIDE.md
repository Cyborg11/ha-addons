# Designs bauen, Schritt für Schritt

Für Menschen und für Agenten. Diese Anleitung führt vom einfachen Design (eine Datei mit Farben) bis zum aufwendigen (eigene Anordnung, eigene Skripte). Jede Stufe endet mit einer Prüfung, die sagt, ob sie gelungen ist.

- **Zum Nachschlagen** gibt es [DESIGNS.md](DESIGNS.md): alle Variablen, Bausteine, Werte, Klassen und Ereignisse.
- **Zum Abschauen** gibt es fertige Beispiele in `dev/example`: `reissbrett` (einfach) und `leitstand` (aufwendig). Auszüge mit Dateinamen stehen genau so darin.
- **Agenten** lesen zuerst [Für Agenten](#für-agenten), dann die Stufe, die zum Auftrag passt.

## Welche Stufe brauchst du?

| Du willst … | Stufe | Du schreibst | Umfang | Vorbild |
|---|---|---|---|---|
| andere Farben, Ecken, Schrift | [1: Aussehen](#stufe-1-aussehen) | `style.css` | 6 bis 50 Zeilen | `dev/example/reissbrett` |
| andere Anordnung, eigene Anzeigen | [2: Anordnung](#stufe-2-anordnung) | dazu `layout.html` | rund 300 Zeilen, kein Skript | `app/designs/schlicht` |
| etwas, das sich auf eigene Art öffnet oder bewegt | [3: Verhalten](#stufe-3-verhalten) | dazu `script.js` | rund 100 Zeilen mehr | `dev/example/leitstand` |
| eine eigene Welt, zum Beispiel in 3D | [4: Große Designs](#stufe-4-große-designs) | mehrere Skripte, Schriften, Daten | mehr als 1.000 Zeilen | `app/designs/diorama` |

Nimm die niedrigste Stufe, die reicht. Jede baut auf der vorigen auf, du kannst also später weitergehen, ohne neu anzufangen.

Eines gilt für alle: **Ein Design ändert, wie etwas aussieht und wo es steht. Was das Dashboard kann, bleibt gleich.** Du musst keine Funktion nachbauen, du stellst fertige Bausteine auf.

## Vorbereitung

Stufe 1 geht ganz ohne Werkzeug, direkt auf dem Hub: in Home Assistant einen Ordner unter `app_configs/<…>_pc_companion_hub/designs` anlegen (ältere Versionen: `addon_configs`), Dashboard neu laden, Auge antippen.

Bequemer ist es mit diesem Repository. Du brauchst Python ab 3.10 und für die Prüfung Chrome, Chromium oder Edge, sonst nichts. Alle Befehle laufen im Ordner `pc_companion_hub`:

```
python dev/design.py new "Mein Design" --into ../../meine-designs       legt den Ordner mein-design an
python dev/serve_demo.py --watch --designs ../../meine-designs          zeigt es mit erfundenen Daten, lädt bei jeder Änderung neu
python dev/design.py check ../../meine-designs/mein-design              findet Fehler in den Dateien, dauert eine Sekunde
python dev/design.py look  ../../meine-designs/mein-design              öffnet jede Seite im Browser, macht Bilder, dauert eine Minute
```

Die Demo läuft unter `http://127.0.0.1:8098/?demo=game&design=mein-design`. Sie braucht keinen PC und keinen Hub, und kein Knopf darin löst etwas aus. Ohne `--into` entsteht das Design in `app/designs`; das ist richtig, wenn es ins Repository soll.

## Stufe 1: Aussehen

Du übernimmst Schlicht und änderst Werte. Zwei Dateien reichen.

**1. `design.json` anlegen.**

```json
{ "name": "Abend", "extends": "schlicht", "theme_color": "#0b1020" }
```

**2. `style.css` mit den wichtigsten Werten.** Bleibt das Design dunkel wie Schlicht, genügen wenige:

```css
/* abend/style.css */
:root {
  --bg: #0b1020;        /* Seite */
  --front: #141b31;     /* Fenster über der Seite */
  --bar: #0b1020;       /* Navigation */
  --accent: #9db4ff;    /* Auswahl */
  --primary: #9db4ff;   /* wichtigster Knopf */
  --ok: #9db4ff;        /* Ringe und Balken im grünen Bereich */
}
```

**3. Hell statt dunkel?** Dann musst du **alle** Farben setzen. Was fehlt, kommt aus Schlicht und ist für dunklen Grund gemacht: helle Schrift auf hellen Knöpfen, Fenster in Schwarz. Diese Vorlage ist vollständig:

```css
/* papier/style.css */
:root {
  color-scheme: light;

  /* Flächen: Seite, Karten, Fenster, Knöpfe, Felder */
  --bg: #f2f0ea;
  --panel: #ffffff;
  --front: #ffffff;
  --front2: #efece4;
  --well: #f7f5f0;
  --track: #dedad0;
  --line: #d3cdbf;
  --bar: #ffffff;
  --shadow: 0 1px 3px rgba(60, 50, 30, .12);
  --glow-1: transparent;
  --glow-2: transparent;
  --grid: rgba(28, 36, 34, .10);

  /* Text */
  --ink: #1c2422;
  --ink2: #4a5653;
  --ink3: #5d6966;

  /* Akzent und Zustände, dunkel genug für hellen Grund */
  --accent: #0f5f58;
  --accent-ink: #ffffff;
  --primary: #0f5f58;
  --ok: #17663a;
  --warn: #8a4b00;
  --crit: #a8231a;

  /* je Bauteil eine Farbe */
  --gpu: #0f5f58;
  --temp: #b2451c;
  --cpu: #24578c;
  --ram: #6b4a94;
  --net: #1b6677;
  --disk: #9a3f66;
}
```

**4. Form und Schrift.** `--radius`, `--radius-s` und `--pill` bestimmen die Ecken, `--text` und `--num` die Schriften. Eine eigene Schrift legst du als `.woff2` in den Ordner und bindest sie mit `@font-face { font-family: "Meine"; src: url(meine.woff2); }` ein.

**5. Einzelne Dinge umzeichnen.** Unter `:root` darf jede weitere Regel stehen. `reissbrett` legt so Millimeterpapier unter die Seite und nimmt den Ringen das Leuchten. Die Klassen dafür stehen in DESIGNS.md unter „Klassen“.

**Geschafft, wenn** `check` „in Ordnung“ ohne Hinweis meldet und `look` 0 Funde.

## Stufe 2: Anordnung

Mit einer `layout.html` bestimmst du, was wo steht. Als Beispiel dient der Leitstand: eine Schalttafel mit Zeigerinstrumenten.

**1. Mit einer Kopie anfangen, nicht mit einem leeren Blatt.** Kopiere `app/designs/schlicht/layout.html` in deinen Ordner und lass `"extends": "schlicht"` stehen. So ist alles Nötige da, und jeder Baustein sieht schon ordentlich aus. Dann baust du Stück für Stück um.

**2. Eigene Anzeigen bauen.** Live-Werte kommen über Attribute, ein Skript ist nicht nötig. Aus `dev/example/leitstand/layout.html`:

```html
<button class="lt-meter" data-do="part:gpu" data-level="gpu.temp 70 82" style="--red:82" type="button">
  <span class="lt-face" data-fill="gpu.temp"><svg viewBox="16 12 168 94" aria-hidden="true"><use href="#lt-scale"/><path class="lt-needle" d="M100 108V30"/></svg></span>
  <b data-text="gpu.temp">–</b><span>Grafikkarte, Temperatur</span>
</button>
```

- `data-text` schreibt den Wert mit Einheit hinein.
- `data-fill` setzt die CSS-Variable `--v` von 0 bis 1. Was daraus wird, entscheidet dein Stil: ein Balken, ein Ring, eine Säule oder hier ein Zeiger.
- `data-level` setzt `lv-warn` ab 70 und `lv-crit` ab 82.
- `data-do="part:gpu"` macht das Instrument zum Knopf, der zur Grafikkarte führt.

Den Inhalt von `data-text`, `data-value` und `data-unit` überschreibt der Hub jede Sekunde. Eigene Elemente gehören daneben, nicht hinein. Rechne mit wechselnder Länge: „4 %“, „2.647 MHz“, „1,56 TB“, „795 kbit/s“ und dann „15,4 Mbit/s“, und „–“, wenn der Wert fehlt.

Die Skala ist nur einmal gezeichnet, oben im Layout unter `id="lt-scale"`; `<use>` setzt sie in jedes Instrument ein. Den Zeiger dreht allein der Stil. Aus `dev/example/leitstand/style.css`:

```css
.lt-needle { stroke: var(--ink); stroke-width: 2.5; stroke-linecap: round; transform-origin: 100px 108px; transform: rotate(calc(-60deg + var(--v, 0) * 120deg)); transition: transform .9s cubic-bezier(.3, 1.5, .5, 1); }
```

Gib eigenen Klassen eine Vorsilbe, hier `lt-`. Namen wie `.meter` oder `.card` hat der Hub schon.

**3. Funktionen aufstellen.** Ein Baustein ist eine Zeile. `<!-- include games -->` bringt die ganze Spielebibliothek mit. `python dev/design.py blocks` listet alle auf. Jeder darf nur einmal vorkommen.

**4. Bereiche und Navigation.** Jedes `<div class="view" data-view="…">` ist ein Bereich, `#tabs [data-tab]` sind die Knöpfe dazu. Fasst du mehrere zusammen, sagt `data-area`, was hier wohnt. Sonst finden Links aus Meldungen ihr Ziel nicht. Aus `dev/example/leitstand/layout.html`:

```html
<div data-sub="system" data-area="system" hidden>
  <!-- include selftest -->
  <!-- include practice -->
```

**5. Bauteile kennzeichnen.** `data-part="gpu"` markiert, wo ein Teil des PCs steht. „GPU sehr heiß“ führt dorthin. Es gibt elf: `gpu`, `cpu`, `ram`, `disk`, `net`, `energy`, `health`, `screen`, `audio`, `input`, `power`. `energy`, `health`, `audio`, `input` und `power` bringen ihre Kennzeichnung im Baustein mit, die übrigen setzt du. Den `screen` trägt schon die Karte des laufenden KI-Jobs; gib ihn zusätzlich dem Baustein `screen`, sonst führt der Weg ohne Job ins Leere. `look` meldet, was fehlt.

**6. Drei Breiten.** Baue zuerst das Handy (390 Pixel), dann mit `@media (min-width: 720px)` das Tablet und mit `1000px` den Desktop. In Rastern hilft `minmax(0, 1fr)` statt `1fr`: Dann sprengt ein langes Wort die Spalte nicht. Wird ein Kasten schmal, obwohl das Fenster breit bleibt, zum Beispiel neben einem geöffneten Bauteil, hilft `@container` statt `@media`. Und denk an das Handy im Querformat: breit, aber nur 390 Pixel hoch.

**Geschafft, wenn** `look` 0 Funde meldet und du auf beiden Übersichtsbildern jede Seite angesehen hast.

## Stufe 3: Verhalten

Eine `script.js` im Ordner lädt der Hub von selbst, nach seinen eigenen Skripten. Nutze sie nur für das, was Stufe 2 nicht kann. Der Leitstand läuft auch ohne sein Skript. Er zeigt die Bauteile dann als Karten untereinander. Diese Reihenfolge lohnt sich: erst die Seite ohne Skript fertig bauen, dann verbessern.

**1. Rahmen.** Alles in eine Funktion packen, damit deine Namen nicht mit denen des Hubs zusammenstoßen. `$`, `mk`, `icon`, `toast`, `ask`, `watch` und die übrigen Helfer sind schon da.

```js
"use strict";
(function () {
  // dein Code
})();
```

**2. Bauteile auf eigene Art öffnen.** Setze `PccDesign.openPart` und `closePart`. Aus `dev/example/leitstand/script.js`:

```js
PccDesign.closePart = () => setPart("");
PccDesign.openPart = id => {
  if (!parts.some(p => p.dataset.part === id)) return false;            // sound, input, power …: in another area, the hub finds the way itself
  if (tab !== "dash") showTab("dash");
  setPart(id);
  window.scrollTo(0, 0);
};
```

Drei Dinge gehören dazu:

- **`return false`** für alles, was du nicht selbst öffnest. Dann übernimmt der Hub.
- **`PccDesign.part = id`** beim Öffnen und `""` beim Schließen. Daran erkennt der Hub, was die Zurück-Taste am Handy tun soll.
- **`layout()`**, nachdem du etwas ein- oder ausgeblendet hast. Bausteine laden ihre Daten erst, wenn sie zu sehen sind, und erfahren es nur so. Einen eigenen Schließen-Knopf verbindest du mit `closePart()`, nicht mit deiner eigenen Funktion.

Gut zu wissen: Ein zweiter Tipp auf dasselbe Bauteil ruft `openPart` noch einmal auf. Und `closePart()` geht im Verlauf des Browsers einen Schritt zurück, der dabei an die alte Stelle der Seite rollt. Willst du woandershin rollen, warte auf `popstate`.

**3. Auf Werte reagieren.** `pcc:snap` kommt etwa jede Sekunde. Der Hub hat dann alle `data-…`-Elemente schon gefüllt, du kannst sie also auch auslesen. Was fehlen kann, fehlt irgendwann: Rechne bei jedem Messwert mit `null`. Zum Ausprobieren gibt es die Demo mit `demo=bare`.

```js
window.addEventListener("pcc:snap", e => {
  const temp = PccData.value("gpu.temp", e.detail);            // { none, value, unit, text, fill }
  if (!temp.none) document.title = temp.text;
});
```

`PccData.live` hält die letzten zwei Minuten, `PccData.history(6)` holt sechs Stunden.

**4. Zeichnen, ohne den PC zu belasten.** Das Dashboard misst die Last der Grafikkarte und läuft oft auf demselben PC oder tagelang auf einem Tablet. Zeichne deshalb nur, was jemand sieht, und nur so oft wie nötig. Aus `dev/example/leitstand/script.js`:

```js
function run() {
  clearTimeout(timer);
  if (document.hidden || !seen(paper)) return;
  draw();
  timer = setTimeout(run, hours ? 30000 : calm() ? 1000 : 125);
}
```

`seen()` sagt, ob ein Element eingeblendet ist, `calm()`, ob jemand weniger Bewegung eingestellt hat. Bei Bewegungen, die nacheinander ablaufen, frag vor jedem Schritt neu: Die Seite kann inzwischen verdeckt sein. `watch(element, laden, 60000)` lädt beim Einblenden und danach jede Minute, solange es sichtbar bleibt.

**5. Eigene Einstellungen** kommen in `blocks/view-options.html` und erscheinen im Fenster „Ansicht“. Merken kannst du sie mit `store.set("lt_speed", 6)`; nimm auch hier deine Vorsilbe. Eigene Befehle für das Suchfeld ergänzt `pccCommand.add([…])`.

**Geschafft, wenn** `look` 0 Funde meldet, die Zurück-Taste am Handy das Bauteil schließt und das Design auch ohne `script.js` benutzbar ist.

## Stufe 4: Große Designs

Im Diorama ist der PC ein 3D-Modell im Licht der Tageszeit, mit einer Zeitleiste zum Zurückreisen. Technisch ist das dieselbe Stufe 3, nur mit mehr Dateien. Wie es innen aufgebaut ist, steht in [dev/README.md](dev/README.md). Diese Entscheidungen haben sich bewährt:

- **Die Welt zuerst, in einem Satz.** Diorama: „Dein PC steht in einem Zimmer auf dem Tisch.“ Leitstand: „Eine Schalttafel im Kraftwerk.“ Aus dem Satz folgen Farben, Formen und Bewegung. Fehlt er, wird es eine Sammlung von Effekten.
- **Ein Glanzstück, der Rest ruhig.** Ein großes Bild trägt das Design. Listen, Knöpfe und Einstellungen bleiben schlicht.
- **Der Wert gehört ins Bild.** Im Diorama drehen die Lüfter mit der gemessenen Drehzahl. Bewegung ohne Bedeutung lenkt nur ab.
- **Echter Text bleibt HTML.** Schrift im Canvas ist unscharf, nicht vorlesbar und bricht nicht um. Leg sie als Element über das Bild.
- **Mehrere Skripte** trägst du in `design.json` unter `scripts` in Ladereihenfolge ein: Rechnen, Zeichnen und Bedienung getrennt. Schriften kommen unter `preload`.
- **Schriften mit freier Lizenz.** Nimm eine mit OFL, zum Beispiel aus Google Fonts, als `.woff2` in den Ordner, und leg den Lizenztext dazu. Die Schrift des Dioramas (Sofia Sans) darfst du samt `OFL.txt` kopieren.
- **Keine Bibliothek und nichts aus dem Internet.** Das Dashboard muss auch ohne Verbindung nach draußen laufen. Halte alle Dateien zusammen unter etwa 1 MB, der Hub läuft oft auf einem Raspberry Pi.
- **Plan B.** WebGL kann fehlen oder mitten im Betrieb wegfallen (`webglcontextlost`). Dann bleibt ein einfaches Bild stehen und alles Übrige benutzbar.
- **Teures vorher rechnen.** Das Licht im Diorama ist vorberechnet, der Browser mischt nur noch Farben.
- **Bewegung als Video prüfen.** Ein schwarzer Streifen, der für eine Zehntelsekunde aufblitzt, ist auf keinem Standbild zu sehen.

## Prüfen

`check` liest die Dateien, `look` benutzt das Design. `look` öffnet alle Bereiche, alle elf Bauteile, das Fenster „Ansicht“ und neun Zustände (Anmeldung, PC aus, PC startet, Leerlauf, KI-Job, leere Listen, fehlende Messwerte, nur ansehen, mehrere PCs), am Handy und am Desktop mit Bild, dazu in fünf weiteren Größen. Es meldet Skriptfehler, alles, was aus dem Bild ragt oder abgeschnitten ist, schlecht lesbaren Text, zu kleine Knöpfe, Bauteile, die sich nicht öffnen, und eine Zurück-Taste, die nichts schließt.

**Bewegung ist dabei abgeschaltet**, damit die Bilder scharf sind. Ob etwas ruckelt, flackert oder hängen bleibt, siehst du nur in der Demo.

Zum Schluss nennt es zwei Übersichtsbilder, `handy.png` und `desktop.png`, und den Ordner mit den einzelnen in voller Größe.

Das musst du selbst ansehen, kein Werkzeug merkt es:

- Ist das Wichtigste zuerst zu sehen, oder nur das Größte?
- Passen Abstände und Kanten zueinander, stehen Zahlen untereinander?
- Sieht jemand auf einen Blick, was gewählt ist, was warnt und was sich antippen lässt?
- Kommst du nur mit der Tastatur überall hin, und ist der Fokus zu sehen?
- Überdecken sich zwei Dinge, die einzeln richtig stehen?
- Wirkt es bei 5 Grad und 0 Prozent genauso richtig wie bei 90?
- Läuft es ruhig, wenn du eine Minute zuschaust? Dafür die Demo öffnen, Bilder reichen nicht.

## Für Agenten

### Auftrag erteilen

Zum Kopieren, die Teile in Klammern ersetzen:

> Baue ein Design für PC-Companion nach `pc_companion_hub/DESIGN-GUIDE.md`. Lies zuerst den Abschnitt „Für Agenten“. Name: [Nachtzug]. Idee: [ein Abteil bei Nacht, warmes Leselicht, Anzeigen wie auf einer Bahnhofstafel]. Stufe: [2]. Leg es unter `[../../meine-designs]` an. Zeig mir am Ende die beiden Übersichtsbilder und nenne, was `look` gemeldet hat.

### Regeln

1. **Nur im Ordner des Designs arbeiten.** `app/static`, `app/blocks`, `app/page.html`, `app/webui.py` und fremde Designs bleiben, wie sie sind. Brauchst du dort eine Änderung, beschreib sie im Bericht, statt sie zu machen.
2. **Nichts erfinden.** Werte, Bausteine, Klassen, Haken und Ereignisse stehen in DESIGNS.md, Symbole in `app/blocks/icons.html`. Was dort fehlt, gibt es nicht.
3. **Nichts aus dem Internet laden,** auch keine Schriften und Bibliotheken.
4. **Keine Funktion weglassen, ohne es zu sagen.** `check` listet Bausteine auf, die nicht eingebaut sind.
5. **Sprache:** Texte auf der Seite deutsch und kurz, Kommentare und Namen im Code englisch. Keine Emojis als Symbole.
6. **Nur mit der Demo testen.** Am echten Hub schaltet „Herunterfahren“ den PC wirklich aus.
7. **Offen berichten.** Was du nicht geprüft hast, steht im Bericht, auch wenn `look` 0 Funde meldet.

### Ablauf

1. Auftrag in eine Stufe übersetzen (Tabelle oben) und die Idee in einen Satz fassen. Fehlt die Idee, eine vorschlagen und weitermachen.
2. Lesen: DESIGNS.md ganz, dazu das Vorbild der Stufe. Ab Stufe 2 auch `app/designs/schlicht/style.css`, das ist die Grundlage der Bausteine.
3. `design.py new`, dann die Farben. `check`, bis kein Hinweis zu Farben mehr kommt.
4. Ab Stufe 2: `layout.html` von Schlicht kopieren und umbauen. Nach jedem größeren Schritt `check`.
5. `look` laufen lassen. **Beide Übersichtsbilder öffnen und ansehen,** danach die Startseite für Handy und Desktop in voller Größe. 0 Funde heißt nur, dass nichts kaputt ist, nicht, dass es gut aussieht.
6. Schreib dir drei Dinge auf, die am schwächsten wirken, und behebe sie. Dann noch einmal `look`.
7. Stufe 3: erst jetzt das Skript. Danach wieder Schritt 5. Bewegung in der Demo prüfen, mit mehreren Bildern kurz nacheinander oder einem Video, und einmal ohne `script.js` starten.
8. Ein Bild für die Auswahl: die Startseite am Desktop aus dem Bilderordner auf 640 × 400 verkleinern und als `preview.png` (oder `.webp`) in den Ordner legen.

### Fertig, wenn

- [ ] `check` meldet „in Ordnung“; jeder verbliebene Hinweis ist im Bericht begründet
- [ ] `look` meldet 0 Funde
- [ ] beide Übersichtsbilder angesehen, keine Seite leer, verrutscht oder unlesbar
- [ ] die Idee ist auf der Startseite zu erkennen, ohne den Namen zu kennen
- [ ] der Knopf für das Fenster „Ansicht“ ist auf jeder Seite zu sehen, auch bei „PC ist aus“
- [ ] außerhalb des Ordners ist nichts geändert (`git status`)
- [ ] der Bericht nennt Stufe, Idee, Dateien, weggelassene Bausteine und was nicht geprüft ist, zum Beispiel ein echtes Handy

## Wenn etwas nicht klappt

| Was du siehst | Woran es liegt | Was hilft |
|---|---|---|
| Design fehlt in der Auswahl | Ordner beginnt mit `_` oder `.`, oder er liegt eine Ebene zu tief | `designs/mein-design/design.json` muss es genau so geben |
| In der Auswahl steht ein Fehler | steht dabei, `check` nennt alle auf einmal | beheben, neu laden, kein Neustart |
| Text in Fenstern oder Navigation unlesbar | helles Design, aber nicht alle Farben gesetzt | Vorlage „Papier“ aus Stufe 1 |
| Ein Teil der Seite ist dunkel, der Rest hell, und die Schrift passt dort nicht | die Farben gelten überall gleich | an diesem Element eigene Werte setzen, wie der Leitstand bei `#tabs button` |
| Überall fehlt der Abstand oder die Form | kein `extends`, die Bausteine haben kein Aussehen | `"extends": "schlicht"` |
| Eigene Regel wirkt nicht | eine andere ist genauer: die von Schlicht, etwa `.block > h2:first-child`, oder eine eigene weiter oben | gleich genau schreiben oder die Variable ändern |
| Stil erreicht eine mit `<use>` eingesetzte Zeichnung nicht | Selektoren gehen nicht durch `<use>` hindurch | das Original ansprechen: `#lt-scale text`, nicht `.lt-face text` |
| `data-fill` tut nichts | es setzt nur `--v`, zeichnet aber nichts | im Stil `calc(var(--v) * 100%)` verwenden |
| Diagramm bleibt leer | der Canvas hat keine Größe, oder sein Kasten war versteckt | Breite und Höhe im Stil setzen; nach dem Einblenden `layout()` |
| Baustein bleibt leer | er lädt erst, wenn er zu sehen ist | nach dem Einblenden `layout()` aufrufen |
| Meldung führt auf die Startseite statt ans Ziel | `data-area` oder `data-part` fehlt | siehe Stufe 2, Schritte 4 und 5 |
| Zurück-Taste verlässt das Dashboard | `PccDesign.part` wird nicht gesetzt | siehe Stufe 3, Schritt 2 |
| Leiste mit „Das Design hat einen Fehler“ | dein Skript ist abgebrochen | Datei und Zeile stehen dabei |
| Man kommt nicht mehr zur Auswahl | kein Knopf mit `data-do="view"` | Adresse mit `/?design=diorama` öffnen |

## Weitergeben

Ein Design ist ein Ordner, Kopieren genügt. **Auf deinen Hub** kommt es nach `app_configs/<…>_pc_companion_hub/designs`, zum Beispiel über Samba. Danach das Dashboard neu laden und das Auge antippen.

Wer deins einsetzt, vertraut dir: Skripte dürfen im Dashboard alles, was die Person selbst darf.

Soll es in dieses Repository, gehört der Ordner nach `app/designs`. Dazu kommen ein Eintrag in `CHANGELOG.md`, eine höhere `version` in `config.yaml` und ein Durchlauf der Tests (`python -m pytest`), die jedes mitgelieferte Design von selbst prüfen.
