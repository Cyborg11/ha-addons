# ha-addons

Home-Assistant-Add-on-Repository von Cyborg11.

## Installation

*Einstellungen → Add-ons → Add-on-Store → ⋮ → Repositories* → `https://github.com/Cyborg11/ha-addons` hinzufügen.

## Add-ons

| Add-on | Beschreibung | Stand |
|---|---|---|
| `pc_companion_hub` | Hub + PWA für [PC-Companion](https://github.com/Cyborg11/PCCompanion) (Dashboard, Steuerung, Tools, Wake-on-LAN) | siehe [CHANGELOG](pc_companion_hub/CHANGELOG.md) |
| `trinkprotokoll` | Trinkprotokoll fürs Baby: Mahlzeiten, Schlaf, Windeln, Wachstum, Temperatur, Medikamente, Statistik, Benutzerverwaltung | siehe [CHANGELOG](trinkprotokoll/CHANGELOG.md) |

HA installiert immer den Stand von `main`; Updates erscheinen nur, wenn `version` in der `config.yaml` des Add-ons erhöht wurde.

## Wartung

- **`main` ist geschützt** (Ruleset): Änderungen nur per Pull Request, Squash-Merge, und nur wenn die Checks `pc-companion-hub`
  (Tests) sowie `addon-image (aarch64)` und `addon-image (amd64)` (Image-Bau wie im Supervisor) grün sind. Kein Force-Push, kein Löschen.
- **Dependabot** schlägt jeden Montag Paket-Updates vor: kleine Updates (minor, patch) als ein Sammel-PR, Hauptversionen einzeln,
  dazu Updates der GitHub-Actions. Die Konfiguration steht in `.github/dependabot.yml`.
- **Vor dem Merge eines Paket-Updates** im PR `version` in `pc_companion_hub/config.yaml` erhöhen und einen Eintrag in
  `CHANGELOG.md` schreiben, sonst kommt das Update nie bei Home Assistant an. Kommen in einer Woche mehrere Paket-PRs,
  reicht das im zuletzt gemergten. Updates nur der Actions brauchen das nicht.
- **Der Job `addon-image`** startet den Hub im Image und baut eine echte WebSocket-Verbindung auf
  (`.github/scripts/hub_ws_smoke.py`). Das sichert Updates von uvicorn und websockets ab, die die pytest-Tests nicht sehen.
- **Das Basisimage** (`pc_companion_hub/build.yaml`, Alpine) aktualisiert Dependabot nicht; das bleibt Handarbeit.
