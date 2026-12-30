#!/usr/bin/with-contenv bashio
# Optionen liest nur dieses Skript. Der Server selbst braucht keine.

PORT=8100

# Optional: eigener Tailscale-Knoten nur für Augur (HTTPS mit echtem Zertifikat unter https://<Name>.<tailnet>.ts.net).
# Derselbe Weg wie beim PC-Companion Hub. Nur aktiv mit gesetztem tailscale_authkey (oder gespeicherter Anmeldung).
# Userspace-Modus: kein Eingriff in das Netzwerk des Hosts, kein Konflikt mit dem Tailscale-Add-on oder dem Hub.
# Ein Fehler hier verhindert den Start von Augur nie.
start_tailscale() {
    local key host dir sock i dns
    key="$(bashio::config 'tailscale_authkey')"
    host="$(bashio::config 'tailscale_hostname')"
    [ "$key" = "null" ] && key=""
    { [ -z "$host" ] || [ "$host" = "null" ]; } && host="augur"
    dir=/data/tailscale
    sock=/var/run/tailscale/tailscaled.sock
    if [ -z "$key" ] && [ ! -f "$dir/tailscaled.state" ]; then
        bashio::log.info "Tailscale: kein tailscale_authkey gesetzt, Augur läuft ohne eigene HTTPS-Adresse"
        return 0
    fi
    mkdir -p "$dir" /var/run/tailscale
    tailscaled --tun=userspace-networking --state="$dir/tailscaled.state" --socket="$sock" >/tmp/tailscaled.log 2>&1 &
    for i in $(seq 1 20); do
        [ -S "$sock" ] && break
        sleep 0.5
    done
    if [ ! -S "$sock" ]; then
        bashio::log.warning "Tailscale: tailscaled startet nicht (siehe /tmp/tailscaled.log)"
        return 0
    fi
    if [ -n "$key" ]; then
        tailscale --socket="$sock" up --authkey="$key" --hostname="$host" --accept-dns=false --accept-routes=false 2>&1 \
            | while read -r l; do bashio::log.info "Tailscale: $l"; done
    else
        tailscale --socket="$sock" up --hostname="$host" --accept-dns=false --accept-routes=false >/dev/null 2>&1
    fi
    if ! tailscale --socket="$sock" serve --bg --https=443 "http://127.0.0.1:$PORT" 2>&1 | while read -r l; do bashio::log.info "Tailscale: $l"; done; then
        :
    fi
    dns="$(tailscale --socket="$sock" status --json 2>/dev/null | python3 -c 'import sys,json;print((json.load(sys.stdin).get("Self") or {}).get("DNSName","").rstrip("."))' 2>/dev/null)"
    if [ -n "$dns" ]; then
        bashio::log.info "Tailscale: Augur per HTTPS erreichbar unter https://$dns"
    else
        bashio::log.warning "Tailscale: keine Adresse erhalten (Schlüssel gültig? HTTPS-Zertifikate im Tailscale-Admin aktiviert?)"
    fi
}
start_tailscale || bashio::log.warning "Tailscale konnte nicht eingerichtet werden"

# Adresse im QR-Code für Mitspieler. Die Option geht vor, sonst fragt das Skript Home Assistant nach Adresse und Port.
# Ist der Port 8101 abgeschaltet, bleibt die Angabe leer, und die App sagt das.
mitspieler_adresse() {
    local fest port ip
    fest="$(bashio::config 'mitspieler_adresse')"
    if [ -n "$fest" ] && [ "$fest" != "null" ]; then
        case "$fest" in http://*|https://*) echo "$fest" ;; *) echo "http://$fest" ;; esac
        return 0
    fi
    port="$(bashio::addon.port 8101 2>/dev/null)"
    { [ -z "$port" ] || [ "$port" = "null" ]; } && return 0
    ip="$(bashio::network.ipv4_address 2>/dev/null | grep -oE '[0-9]+(\.[0-9]+){3}' | head -n1)"
    echo "http://${ip:-homeassistant.local}:$port"
}
AUGUR_TISCH_ADRESSE="$(mitspieler_adresse)" || AUGUR_TISCH_ADRESSE=""
export AUGUR_TISCH_ADRESSE
if [ -n "$AUGUR_TISCH_ADRESSE" ]; then
    bashio::log.info "Mitspieler im Heimnetz: $AUGUR_TISCH_ADRESSE"
else
    bashio::log.info "Mitspieler im Heimnetz: Port 8101 ist aus"
fi

# Bilderkennung für den Import. Nicht gesetzte Optionen bleiben leer, Schlüssel stehen nie im Log.
option() {
    local wert
    wert="$(bashio::config "$1")"
    [ "$wert" = "null" ] || echo "$wert"
}
AUGUR_OLLAMA_ADRESSE="$(option ollama_adresse)" || AUGUR_OLLAMA_ADRESSE=""
AUGUR_OLLAMA_MODELL="$(option ollama_modell)" || AUGUR_OLLAMA_MODELL=""
AUGUR_CLAUDE_SCHLUESSEL="$(option claude_schluessel)" || AUGUR_CLAUDE_SCHLUESSEL=""
AUGUR_CLAUDE_MODELL="$(option claude_modell)" || AUGUR_CLAUDE_MODELL=""
export AUGUR_OLLAMA_ADRESSE AUGUR_OLLAMA_MODELL AUGUR_CLAUDE_SCHLUESSEL AUGUR_CLAUDE_MODELL

bashio::log.info "Starte Augur auf Port $PORT"
cd /app
# Öffnet beide Ports: 8100 für Home Assistant und freigegebene Geräte, 8101 für Mitspieler.
exec python3 -m server
