# Trinkprotokoll

Trinkprotokoll fürs Baby mit Statistik, Wachstumskurven und Benutzerverwaltung. Jede Person meldet sich mit eigenem Namen und Passwort an, alle sehen dieselben Einträge.

## Einrichten

1. Auf dem Reiter **Konfiguration** unter `admin_password` ein eigenes Passwort setzen (mindestens 8 Zeichen) und speichern.
2. Das Add-on starten.
3. Mit **Web-Oberfläche öffnen** oder unter `http://<Adresse-von-Home-Assistant>:3000` aufrufen und mit dem Admin-Namen und dem Passwort anmelden.
4. In der App oben auf **Konto** tippen und weitere Personen anlegen.

Das Admin-Passwort gilt nur für den allerersten Start. Danach verwaltest du Benutzer und Passwörter in der App unter **Konto**.

## Optionen

| Option | Bedeutung |
|---|---|
| `admin_user` | Name des ersten Admins. Standard: `admin`. |
| `admin_password` | Passwort des ersten Admins. Ist keines angegeben, erzeugt das Add-on eines und schreibt es einmalig ins Protokoll. |
| `benutzer_zuruecksetzen` | Notfall bei vergessenem Admin-Passwort: Beim nächsten Start werden alle Benutzer gelöscht und der Admin aus der Konfiguration neu angelegt. Die Einträge bleiben. Danach wieder ausschalten. |
| `im_dashboard_einbetten` | Erlaubt, die App in einer Karte vom Typ „Webseite“ im Home-Assistant-Dashboard anzuzeigen. Standardmäßig aus. |
| `sensoren_in_home_assistant` | Legt für jedes Baby Sensoren in Home Assistant an (letzte Mahlzeit, letzte Windel …), siehe unten. Standardmäßig an. |

## Sensoren in Home Assistant

Das Add-on legt für jedes Baby Sensoren in Home Assistant an und hält sie aktuell. Ein neuer Eintrag in der App ist nach etwa einer Sekunde in Home Assistant zu sehen. Die Entitäts-ID enthält den Namen des Babys, für „Emma“ zum Beispiel `sensor.trinkprotokoll_emma_letzte_mahlzeit`.

| Sensor | Wert | Wichtige Attribute |
|---|---|---|
| `…_letzte_mahlzeit` | Zeitpunkt der letzten Mahlzeit (Stillen oder Flasche) | `art`, `menge_ml`, `nahrung`, `dauer_min`, `seite`, `uhrzeit` |
| `…_letztes_stillen` | Zeitpunkt des letzten Stillens | `seite`, `dauer_min`, `naechste_seite` |
| `…_letzte_windel` | Zeitpunkt der letzten Windel | `inhalt` |
| `…_wach_seit` | Ende des letzten Schlafs | `letzter_schlaf`, `geschlafen_min`, `eingeschlafen` |
| `…_mahlzeiten_heute` | Mahlzeiten seit Mitternacht | `stillen`, `flaschen`, `trinkmenge_ml`, `stillen_min` |
| `…_trinkmenge_heute` | Milliliter aus der Flasche seit Mitternacht | `flaschen` |
| `…_gewicht` | letztes Gewicht in Gramm | `gemessen`, `laenge_cm`, `kopfumfang_cm` |
| `…_temperatur` | letzte Temperatur in °C | `gemessen`, `messort`, `fieber` |
| `…_letztes_medikament` | Zeitpunkt der letzten Medikamentengabe | `medikament`, `menge`, `zuletzt_je_medikament` |

Jeder Sensor hat außerdem das Attribut `ansage` mit einem fertigen Satz zum Vorlesen, zum Beispiel „Emma hat zuletzt um 14:32 Uhr getrunken: 120 Milliliter Pre-Nahrung aus der Flasche.“ Solange es für ein Baby noch keinen passenden Eintrag gibt, steht der Sensor auf „Unbekannt“.

Gut zu wissen:

- Wer ein Baby in der App umbenennt, bekommt neue Entitäts-IDs. Karten und Automationen müssen dann angepasst werden. Die alten Sensoren entfernt das Add-on.
- Die Sensoren haben keine eindeutige ID. Name, Symbol und Bereich lassen sich deshalb nicht in der Oberfläche von Home Assistant ändern.
- Nach einem Neustart von Home Assistant fehlen die Sensoren bis zu einer Minute, dann legt das Add-on sie neu an.
- „Heute“ beginnt um Mitternacht in der Zeitzone von Home Assistant.

### Im Dashboard

Eine Karte vom Typ „Entitäten“ zeigt die Zeitpunkte automatisch als „vor 2 Stunden“ an:

```yaml
type: entities
title: Emma
entities:
  - entity: sensor.trinkprotokoll_emma_letzte_mahlzeit
    name: Letzte Mahlzeit
  - entity: sensor.trinkprotokoll_emma_letztes_stillen
    name: Letztes Stillen
  - entity: sensor.trinkprotokoll_emma_letzte_windel
    name: Letzte Windel
  - entity: sensor.trinkprotokoll_emma_wach_seit
    name: Wach seit
  - entity: sensor.trinkprotokoll_emma_mahlzeiten_heute
    name: Mahlzeiten heute
  - entity: sensor.trinkprotokoll_emma_trinkmenge_heute
    name: Trinkmenge heute
```

### Alexa fragen

Alexa kann Werte aus Home Assistant nicht von sich aus vorlesen. Üblich ist deshalb: Eine Alexa-Routine startet ein Skript in Home Assistant, und das Skript lässt das Echo-Gerät den Satz sprechen. Dafür braucht es

- die Integration **Alexa Media Player** (über HACS), damit Home Assistant Text auf einem Echo ausgeben kann, und
- die Verbindung von Alexa zu Home Assistant (Home Assistant Cloud oder eigener Alexa-Skill), damit Alexa das Skript starten kann.

1. In Home Assistant ein Skript anlegen (Einstellungen → Automationen & Szenen → Skripte → Neues Skript → im Menü „In YAML bearbeiten“):

   ```yaml
   alias: Emma letzte Mahlzeit ansagen
   mode: single
   sequence:
     - action: alexa_media.update_last_called
     - delay: 2
     - action: notify.alexa_media_last_called
       data:
         data:
           type: tts
         message: >-
           {% set e = 'sensor.trinkprotokoll_emma_letzte_mahlzeit' %}
           {{ state_attr(e, 'ansage') }}
           {% if has_value(e) %}
           {% set m = ((now() - as_datetime(states(e))).total_seconds() // 60) | int %}
           {% set h = m // 60 %}{% set r = m % 60 %}
           Das ist {% if h %}{{ h }} {{ 'Stunde' if h == 1 else 'Stunden' }}{% if r %} und {% endif %}{% endif %}{% if r or not h %}{{ r }} {{ 'Minute' if r == 1 else 'Minuten' }}{% endif %} her.
           {% endif %}
   ```

   Alexa antwortet dann zum Beispiel: „Emma hat zuletzt um 14:32 Uhr getrunken: 120 Milliliter Pre-Nahrung aus der Flasche. Das ist 2 Stunden und 10 Minuten her.“
2. Das Skript für Alexa freigeben (Einstellungen → Sprachassistenten → Freigeben). In der Alexa-App erscheint es als Szene.
3. In der Alexa-App eine Routine anlegen: Auslöser „Sprache“, zum Beispiel „Wann hat Emma getrunken“, Aktion „Smart Home“ → die Szene „Emma letzte Mahlzeit ansagen“.

Für andere Fragen das Skript kopieren und den Sensor tauschen, etwa `…_letztes_stillen` für „Welche Seite ist dran?“ oder `…_letzte_windel`. Der Satz in `ansage` passt jeweils.

Mit dem Sprachassistenten von Home Assistant (Assist) geht es ohne Skript und ohne Routine, mit einer Automation:

```yaml
alias: Wann hat Emma getrunken
triggers:
  - trigger: conversation
    command:
      - "wann hat Emma [zuletzt] getrunken"
      - "wann war Emmas letzte Mahlzeit"
actions:
  - set_conversation_response: "{{ state_attr('sensor.trinkprotokoll_emma_letzte_mahlzeit', 'ansage') }}"
```

### Abschalten

Option `sensoren_in_home_assistant` ausschalten und das Add-on neu starten. Bereits angelegte Sensoren verschwinden beim nächsten Neustart von Home Assistant.

## Mehrere Babys und Vergleich

Der Admin legt unter **Konto → Babys** weitere Babys an oder importiert Einträge aus einer Importdatei (`.json`) unter **Konto → Daten importieren**. Bei mehr als einem Baby erscheint oben in der App ein Umschalter, und unter **Statistik** vergleicht eine Grafik die Flaschenmenge pro Lebenstag. Beim ersten Start nach dem Update wird die bestehende Datei automatisch umgestellt und vorher als `umstellung-v1-data.json` im Ordner `backups` gesichert.

## Schlaf und Beikost

Neben Mahlzeiten, Windeln und Messwerten erfasst die App Schlaf (Nickerchen/Nachtschlaf mit Wachzeit, optional mit Timer) und Beikost. Bei Babys ohne aktuelle Einträge zeigt die Statistik die letzten Tage bis zum letzten Eintrag.

## Einträge bearbeiten

Im Verlauf einen Eintrag antippen, Werte ändern (zum Beispiel die Trinkmenge oder die Uhrzeit) und mit „Änderung speichern“ sichern. Direkt danach lässt sich die Änderung mit „Rückgängig“ zurücknehmen. Wer den Eintrag ursprünglich angelegt hat, bleibt erhalten. Betrachter können nichts bearbeiten.

## Umzug von einer anderen Installation

Auf dem alten Server als Admin unter **Konto → Sicherung herunterladen** die Datei holen. Im neuen Add-on unter **Konto → Daten importieren** einlesen. Alle Babys mit ihren Einträgen und Namen werden angelegt, Benutzer und Passwörter werden nicht übertragen. Als Ersteller steht bei diesen Einträgen „Import“.

## Gesundheit

Temperatur (mit Messort) und Medikamente (Name, Menge als Text) lassen sich wie alle anderen Einträge erfassen. Die Statistik zeigt den Temperaturverlauf mit Fieberlinie bei 38,0 °C und den Medikamentengaben. Die App ersetzt keine ärztliche Beratung und gibt keine Dosierungen vor.

## Daten und Sicherung

Alle Daten liegen im Speicher des Add-ons und sind in den normalen Home-Assistant-Backups enthalten. Zusätzlich legt die App selbst täglich eine Kopie an und behält die letzten 30 Tage.

## Von unterwegs

Die App spricht kein HTTPS. Ruf sie von außen nicht über eine Portfreigabe im Router auf, sondern über Tailscale.
