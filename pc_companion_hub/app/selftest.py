"""Self test (PC-Companion Phase 12.6): checks without any effect on the PC.

``evaluate`` turns the facts the hub collected into rows: id, label, state and one German sentence saying what to do.
States: ok (green), warn (yellow), bad (red), off (not set up, optional) and skip (not checked, e.g. the PC is off).
"""
from __future__ import annotations

import ipaddress
import re
from dataclasses import dataclass, field
from datetime import datetime

OK, WARN, BAD, OFF, SKIP = "ok", "warn", "bad", "off", "skip"
LIMITED_BROADCAST = "255.255.255.255"
WIRELESS = re.compile(r"wlan|wi-?fi|wireless|802\.11", re.IGNORECASE)
LHM_SHORT_S = 60                 # the agent bridges shorter LHM gaps with the last value (Phase 12.4)
MAX_ISSUES = 3


@dataclass
class Facts:
    """Everything the self test looks at; main.py fills it, the tests build it by hand."""
    status: str = "offline"                    # Hub.status: online, offline, waking
    offline_reason: str | None = None          # "agent_down": the PC answers via Tailscale, the agent does not
    api_version: int | None = None
    api_expected: int = 1
    host: str = ""                             # agent_host from the add-on options
    features: list[str] = field(default_factory=list)
    agent: dict | None = None                  # GET /api/agent of the agent
    agent_code: int | None = None              # HTTP status when /api/agent failed
    health: dict | None = None                 # GET /api/system/health of the agent
    health_code: int | None = None
    hub_version: str | None = None
    update: dict | None = None                 # hubinfo.UpdateCheck.get(), None outside the add-on
    unknown_features: list[str] = field(default_factory=list)
    pc_mac: str = ""
    broadcast_ip: str = LIMITED_BROADCAST
    notify_service: str = ""
    notify_configured: bool = False
    notify_token: bool = False
    notify_error: str | None = None
    ts_url: str | None = None                  # HUB_TS_URL from run.sh: own Tailscale node is up
    ts_proxy: str | None = None                # HUB_TS_PROXY from run.sh: tile check proxy is up
    ts_configured: bool = False                # tailscale_authkey set or a saved login exists
    tools_check: bool = True
    tiles: list[dict] = field(default_factory=list)    # Hub.tools(): name, url, state
    inbox_known: bool = False                  # the agent has reported sig_send before (prompt inbox, Phase 12.7)
    inbox_waiting: int = 0                     # prompts waiting in the hub for this PC
    inbox_wait: str | None = None              # why the last handover failed, while the hub waits to try again


def _row(id_: str, label: str, state: str, text: str) -> dict:
    return {"id": id_, "label": label, "state": state, "text": text}


def _dur(s: float) -> str:
    s = int(s)
    return f"{s} s" if s < 90 else f"{round(s / 60)} min" if s < 5400 else f"{round(s / 3600)} h"


def norm_mac(mac: object) -> str | None:
    """MAC in the form aa:bb:cc:dd:ee:ff, None if it does not have exactly 12 hex digits."""
    hexmac = re.sub(r"[^0-9a-f]", "", str(mac or "").lower())
    return ":".join(hexmac[i:i + 2] for i in range(0, 12, 2)) if len(hexmac) == 12 else None


def _agent_skip(f: Facts, id_: str, label: str) -> dict | None:
    """Row for checks that need the agent's status when it is not there; None if it is."""
    if f.status != "online":
        return _row(id_, label, SKIP, "Nicht geprüft, der PC ist aus." if f.status == "offline" else "Nicht geprüft, der PC wird gerade geweckt.")
    if "agent_status" not in f.features:
        return _row(id_, label, SKIP, "Nicht geprüft, dieser Agent meldet keinen Status.")
    if f.agent is None:
        return _row(id_, label, SKIP, "Nicht geprüft, der Status des Agenten kam nicht an.")
    return None


def check_agent(f: Facts) -> dict:
    id_, label = "agent", "Agent"
    if f.status == "waking":
        return _row(id_, label, WARN, "Der PC wird gerade geweckt. Den Selbsttest danach wiederholen.")
    if f.status != "online":
        if f.offline_reason == "agent_down":
            return _row(id_, label, BAD, "Der PC antwortet über Tailscale, der Agent aber nicht. Am PC die Aufgabe „PC-Companion Agent“ "
                                         "starten oder sich ab- und wieder anmelden.")
        return _row(id_, label, WARN, "Nicht erreichbar. Ist der PC aus, ist das normal. Sonst agent_host und agent_port im Add-on "
                                      "und die Windows-Firewall am PC prüfen.")
    if f.api_version not in (None, f.api_expected):
        return _row(id_, label, BAD, f"Der Agent spricht API v{f.api_version}, dieser Hub erwartet v{f.api_expected}. "
                                     "Agent und Hub auf den neuesten Stand bringen.")
    if f.agent_code in (401, 403):
        return _row(id_, label, BAD, "Der Agent lehnt den Token des Hubs ab. agent_token im Add-on muss zum token in der config.yaml "
                                     "des Agenten passen.")
    if f.agent_code:
        return _row(id_, label, WARN, f"Erreichbar, aber der Status kam nicht an (Fehler {f.agent_code}). Gleich noch einmal prüfen.")
    return _row(id_, label, OK, f"Erreichbar unter {f.host}." if f.host else "Erreichbar.")


def check_agent_version(f: Facts) -> dict:
    id_, label = "agent_version", "Agent-Stand"
    if f.status == "online" and "agent_status" not in f.features:
        return _row(id_, label, WARN, "Dieser Agent meldet keinen Stand (älter als Phase 11.4). Am PC git pull ausführen und den Agenten "
                                      "neu starten.")
    skip = _agent_skip(f, id_, label)
    if skip:
        return skip
    a = f.agent or {}
    version = a.get("version") or {}
    commit = version.get("commit") or "?"
    failed = (a.get("update") or {}).get("failed_commit")
    if failed:
        return _row(id_, label, BAD, f"Commit {failed} startete nicht, das Auto-Update überspringt ihn. Im Agent-Ordner "
                                     "logs\\update.log ansehen.")
    if a.get("stale"):
        return _row(id_, label, WARN, f"Läuft mit {commit}, im Ordner liegt {a.get('head') or '?'}. „Agent neu starten“ unter Steuern "
                                      "übernimmt den neuen Stand.")
    try:
        date = datetime.fromisoformat(version["date"]).strftime(" vom %d.%m.%Y")
    except (KeyError, TypeError, ValueError):
        date = ""
    return _row(id_, label, OK, f"{commit}{date}, Python {a.get('python') or '?'}.")


def check_hub(f: Facts) -> dict:
    version = f.hub_version or (f.update or {}).get("version") or "Version unbekannt"
    upd = f.update
    state = OK
    if upd and upd.get("update_available") and upd.get("latest"):
        state, text = WARN, f"{version}, Update {upd['latest']} verfügbar. In Home Assistant aktualisieren."
    elif upd:
        text = f"{version}, aktuell." + (" Aktualisiert sich selbst." if upd.get("auto_update") else "")
    else:
        text = f"{version}. Ob es ein Update gibt, weiß nur der Supervisor von Home Assistant, und der ist hier nicht erreichbar."
    if f.unknown_features:
        state = WARN
        text += f" Der Agent kann mehr, als dieser Hub zeigt (neu: {', '.join(f.unknown_features)}). Hub aktualisieren."
    return _row("hub", "Hub", state, text)


def check_mqtt(f: Facts) -> dict:
    id_, label = "mqtt", "MQTT"
    skip = _agent_skip(f, id_, label)
    if skip:
        return skip
    m = (f.agent or {}).get("mqtt")
    if not m:
        return _row(id_, label, OFF, "Am Agenten aus (mqtt.enabled). Nur nötig für die Sensoren des PCs in Home Assistant.")
    if m.get("connected"):
        return _row(id_, label, OK, "Verbunden.")
    return _row(id_, label, BAD, "Getrennt. Broker, Benutzer und Passwort unter mqtt: in der config.yaml des Agenten prüfen.")


def check_lhm(f: Facts) -> dict:
    id_, label = "lhm", "LibreHardwareMonitor"
    skip = _agent_skip(f, id_, label)
    if skip:
        return skip
    lhm = (f.agent or {}).get("lhm") or {}
    if not lhm.get("enabled"):
        return _row(id_, label, OFF, "Am Agenten aus (lhm.enabled). Ohne LHM fehlen CPU-Temperatur und CPU-Leistung.")
    outages = lhm.get("outages") or 0
    if lhm.get("ok"):
        return _row(id_, label, OK, "Verbunden." + (f" {outages} Aussetzer seit dem Start des Agenten." if outages else ""))
    down = lhm.get("down_for_s")
    if down is not None and down < LHM_SHORT_S:
        return _row(id_, label, WARN, "Kurzer Aussetzer, der Agent überbrückt ihn mit dem letzten Wert. Gleich noch einmal prüfen.")
    if lhm.get("hint") == "webserver":
        return _row(id_, label, BAD, "LHM läuft, aber sein Webserver ist aus. Im LHM-Fenster Options › Remote Web Server › Run einschalten "
                                     "und LHM danach einmal über File › Exit beenden, sonst speichert es die Einstellung nicht.")
    if lhm.get("hint") == "hung":
        return _row(id_, label, BAD, "LHM läuft, antwortet aber nicht. LHM im Task-Manager beenden, der Agent startet es danach "
                                     "innerhalb von 10 Minuten neu.")
    since = f" seit {_dur(down)}" if down is not None else ""
    return _row(id_, label, BAD, f"Nicht erreichbar{since}. Läuft LHM mit eingeschaltetem Webserver? Ein abgestürztes LHM startet "
                                 "der Agent nach 2 Minuten selbst neu.")


def check_gpu(f: Facts) -> dict:
    id_, label = "gpu", "GPU (NVML)"
    skip = _agent_skip(f, id_, label)
    if skip:
        return skip
    nvml = (f.agent or {}).get("nvml") or {}
    if nvml.get("ok"):
        again = f" {nvml['reinits']}× neu verbunden." if nvml.get("reinits") else ""
        return _row(id_, label, OK, f"{nvml.get('gpu') or 'NVIDIA-GPU'}.{again}")
    return _row(id_, label, WARN, "Keine GPU-Werte über NVML. Ohne NVIDIA-Karte ist das normal, sonst den Grafiktreiber prüfen.")


FPS_GROUP_HELP = ("Dein Windows-Konto ist nicht in der Gruppe „Leistungsprotokollbenutzer“. Einmal in PowerShell als Administrator: "
                  "Add-LocalGroupMember -SID S-1-5-32-559 -Member $env:USERNAME, danach ab- und wieder anmelden.")


def check_fps(f: Facts) -> dict:
    id_, label = "fps", "FPS-Messung"
    if f.status == "online" and "fps" not in f.features:
        return _row(id_, label, OFF, "Am Agenten aus. Zum Einschalten PresentMon herunterladen und den Pfad unter fps.presentmon in der "
                                     "config.yaml eintragen.")
    skip = _agent_skip(f, id_, label)
    if skip:
        return skip
    info = (f.agent or {}).get("fps")
    if not isinstance(info, dict):
        return _row(id_, label, SKIP, "Nicht geprüft, dieser Agent meldet den Stand der FPS-Messung nicht.")
    if not info.get("presentmon"):
        return _row(id_, label, BAD, "PresentMon wurde nicht gefunden. Den Pfad unter fps.presentmon in der config.yaml prüfen.")
    if info.get("allowed") is False:
        return _row(id_, label, BAD, FPS_GROUP_HELP)
    if info.get("state") == "error":
        return _row(id_, label, WARN, str(info.get("error") or "PresentMon meldet einen Fehler.")[:300])
    if info.get("state") == "measuring":
        return _row(id_, label, OK, "Misst gerade.")
    return _row(id_, label, OK, "Bereit. Gemessen wird nur, solange ein Spiel läuft.")


SIG_SETUP = "Im Ordner des Smart Image Generator einmal „python tools\\sig_token.py neu“ ausführen; danach erscheint die Inbox."


def check_sig(f: Facts) -> dict:
    id_, label = "sig", "Prompt-Inbox"
    waiting = f" {f.inbox_waiting} Prompt{'' if f.inbox_waiting == 1 else 's'} warten im Hub." if f.inbox_waiting else ""
    if f.status != "online":
        if f.inbox_known:
            return _row(id_, label, SKIP, "Nicht geprüft, der PC ist aus." + waiting)
        return _row(id_, label, SKIP, "Nicht geprüft, der PC ist aus.")
    if "sig_send" not in f.features:
        if f.inbox_waiting:
            return _row(id_, label, BAD, "Der Agent meldet keinen Token des Smart Image Generator mehr." + waiting + " " + SIG_SETUP)
        return _row(id_, label, OFF, "Nicht eingerichtet. " + SIG_SETUP)
    if f.inbox_wait:
        return _row(id_, label, WARN, f.inbox_wait[:240] + waiting)
    return _row(id_, label, OK, "Eingerichtet." + waiting)


def check_health(f: Facts) -> dict:
    id_, label = "health", "Gesundheitsprüfung"
    if f.status == "online" and "health" not in f.features:
        return _row(id_, label, WARN, "Dieser Agent hat keine Gesundheitsprüfung (älter als Phase 11). Agent aktualisieren.")
    if f.status != "online":
        return _row(id_, label, SKIP, "Nicht geprüft, der PC ist aus." if f.status == "offline" else "Nicht geprüft, der PC wird gerade geweckt.")
    if f.health is None:
        return _row(id_, label, WARN, f"Nicht abrufbar (Fehler {f.health_code or '?'}). Gleich noch einmal prüfen.")
    issues = [i for i in (f.health.get("issues") or []) if isinstance(i, dict)]
    if not issues:
        return _row(id_, label, OK, "Keine Auffälligkeiten (Laufwerke, SMART, Neustart, LHM, Firewall, Token-Kopien).")
    state = BAD if any(i.get("level") == "bad" for i in issues) else WARN
    text = "\n".join(str(i.get("text") or i.get("id") or "") for i in issues[:MAX_ISSUES])     # one line per finding
    if len(issues) > MAX_ISSUES:
        text += f" (+{len(issues) - MAX_ISSUES} weitere)"
    return _row(id_, label, state, text)


def check_wol(f: Facts) -> dict:
    id_, label = "wol", "Wake-on-LAN"
    if not f.pc_mac.strip():
        return _row(id_, label, BAD, "Keine MAC-Adresse eingetragen: pc_mac im Add-on setzen (bei mehreren PCs mac unter pcs).")
    mac = norm_mac(f.pc_mac)
    if not mac:
        return _row(id_, label, BAD, f"„{f.pc_mac}“ ist keine gültige MAC-Adresse (12 Hex-Ziffern, z. B. a8:a1:59:12:34:56).")
    try:
        bcast = ipaddress.IPv4Address((f.broadcast_ip or LIMITED_BROADCAST).strip())
    except ValueError:
        return _row(id_, label, BAD, f"Broadcast „{f.broadcast_ip}“ ist keine IPv4-Adresse. Meist passt 255.255.255.255.")
    nics = (f.agent or {}).get("nics")
    if not isinstance(nics, list):
        when = "wenn der PC an ist" if f.status != "online" else "mit einem neueren Agenten"
        return _row(id_, label, OK, f"MAC {mac}, Broadcast {bcast}. Ob die MAC zum PC passt, prüft der Selbsttest {when}.")
    nics = [n for n in nics if isinstance(n, dict)]
    match = next((n for n in nics if norm_mac(n.get("mac")) == mac), None)
    if match is None:
        found = ", ".join(f"{n.get('name')} {n.get('mac')}" for n in nics if n.get("up")) or "keine"
        return _row(id_, label, BAD, f"Die MAC {mac} gehört zu keiner Netzwerkkarte des PCs (verbunden: {found}). "
                                     "Die MAC der Kabel-Karte eintragen.")
    name = str(match.get("name") or "?")
    if WIRELESS.search(name):
        return _row(id_, label, WARN, f"Die MAC gehört zur WLAN-Karte „{name}“. Aufwecken klappt fast nur über Kabel: die MAC der "
                                      "Kabel-Karte eintragen.")
    if not match.get("up"):
        return _row(id_, label, WARN, f"Die MAC gehört zu „{name}“, die Karte ist aber nicht verbunden.")
    nets, ip = [], None
    for addr in match.get("ipv4") or []:
        try:
            nets.append(ipaddress.IPv4Network(f"{addr['ip']}/{addr['netmask']}", strict=False))
            ip = ip or addr["ip"]
        except (KeyError, TypeError, ValueError):
            continue
    where = f"„{name}“" + (f" ({ip})" if ip else "")
    if str(bcast) != LIMITED_BROADCAST and nets and all(bcast != n.broadcast_address for n in nets):
        return _row(id_, label, WARN, f"Die MAC passt zu {where}, aber Broadcast {bcast} nicht zu ihrem Netz. "
                                      f"{nets[0].broadcast_address} oder 255.255.255.255 eintragen.")
    return _row(id_, label, OK, f"Die MAC passt zu {where}, Broadcast {bcast}.")


def check_tailscale(f: Facts) -> dict:
    id_, label = "tailscale", "Tailscale (Hub)"
    if f.ts_url:
        if f.tools_check and not f.ts_proxy:
            return _row(id_, label, WARN, f"HTTPS unter {f.ts_url}. Der Kachel-Proxy fehlt, Kacheln auf Tailscale-Adressen bleiben "
                                          "ungeprüft (Protokoll des Add-ons ansehen).")
        return _row(id_, label, OK, f"HTTPS unter {f.ts_url}." + (" Kachel-Proxy läuft." if f.ts_proxy else ""))
    if f.ts_configured:
        return _row(id_, label, BAD, "Eingerichtet, aber ohne Adresse. Im Protokoll des Add-ons nach „Tailscale:“ suchen: Ist der "
                                     "Schlüssel gültig? Sind die HTTPS-Zertifikate im Tailscale-Admin eingeschaltet?")
    return _row(id_, label, OFF, "Nicht eingerichtet (optional: tailscale_authkey für HTTPS von unterwegs).")


def check_notify(f: Facts) -> dict:
    id_, label = "notify", "Benachrichtigungen"
    if not f.notify_service.strip():
        return _row(id_, label, OFF, "Nicht eingerichtet (notify_service, z. B. notify.mobile_app_pixel_8).")
    if not f.notify_configured:
        return _row(id_, label, BAD, f"notify_service „{f.notify_service}“ ist ungültig (Form notify.name).")
    if not f.notify_token:
        return _row(id_, label, BAD, "Kein Supervisor-Token: Benachrichtigungen gehen nur im laufenden Add-on.")
    if f.notify_error:
        return _row(id_, label, BAD, f"Der letzte Versand schlug fehl: {f.notify_error}")
    return _row(id_, label, OK, f"Über {f.notify_service}. Ob sie ankommen, zeigt „Testbenachrichtigung senden“ weiter unten.")


def check_tiles(f: Facts) -> dict:
    id_, label = "tiles", "Kacheln"
    if not f.tiles:
        return _row(id_, label, OFF, "Keine Kacheln eingetragen (Option tools).")
    if not f.tools_check:
        return _row(id_, label, OFF, "Prüfung abgeschaltet (tools_check: false).")
    by: dict[str | None, list[str]] = {}
    for t in f.tiles:
        by.setdefault(t.get("state"), []).append(str(t.get("name") or t.get("url") or "?"))
    up, down, err = by.get("up", []), by.get("down", []), by.get("error", [])
    pc_off = by.get("pc_off", []) + by.get("waking", [])
    unknown = by.get(None, [])
    rest = (f" {len(pc_off)} auf dem PC, der aus ist." if pc_off else "") + (f" {len(unknown)} ungeprüft." if unknown else "")
    reached = f"{len(up)} von {len(f.tiles)} erreichbar."
    if down or err:
        parts = ([f"Nicht erreichbar: {', '.join(down)}."] if down else []) + ([f"Fehler 5xx: {', '.join(err)}."] if err else [])
        return _row(id_, label, WARN, f"{reached} {' '.join(parts)} Adresse prüfen oder den Dienst starten.{rest}")
    if not up and not pc_off:
        return _row(id_, label, SKIP, "Noch nicht geprüft. Gleich noch einmal prüfen.")
    return _row(id_, label, OK, reached + rest)


CHECKS = (check_agent, check_agent_version, check_hub, check_mqtt, check_lhm, check_gpu, check_fps, check_sig, check_health, check_wol,
          check_tailscale, check_notify, check_tiles)


def evaluate(f: Facts) -> list[dict]:
    return [check(f) for check in CHECKS]
