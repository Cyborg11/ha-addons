#!/usr/bin/with-contenv bashio
# Optionen liest nur dieses Skript.

export TALEVAULT_PORT=8110

# Eigener Tailscale-Knoten nur für TaleVault (HTTPS mit echtem Zertifikat unter https://<Name>.<tailnet>.ts.net).
# Derselbe Weg wie beim PC-Companion Hub und bei Augur. Userspace-Modus: kein Eingriff in das Netzwerk des Hosts,
# kein Konflikt mit dem Tailscale-Add-on oder den anderen Knoten. Kein Funnel, also nie öffentlich.
start_tailscale() {
    local key host dir sock i dns
    key="$(bashio::config 'tailscale_authkey')"
    host="$(bashio::config 'tailscale_hostname')"
    [ "$key" = "null" ] && key=""
    { [ -z "$host" ] || [ "$host" = "null" ]; } && host="talevault"
    dir=/data/tailscale
    sock=/var/run/tailscale/tailscaled.sock
    if [ -z "$key" ] && [ ! -f "$dir/tailscaled.state" ]; then
        bashio::log.warning "Tailscale: kein tailscale_authkey gesetzt. Ohne ihn ist TaleVault nicht erreichbar"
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
    tailscale --socket="$sock" serve --bg --https=443 "http://127.0.0.1:$TALEVAULT_PORT" 2>&1 \
        | while read -r l; do bashio::log.info "Tailscale: $l"; done
    dns="$(tailscale --socket="$sock" status --json 2>/dev/null | python3 -c 'import sys,json;print((json.load(sys.stdin).get("Self") or {}).get("DNSName","").rstrip("."))' 2>/dev/null)"
    if [ -n "$dns" ]; then
        bashio::log.info "Tailscale: TaleVault erreichbar unter https://$dns"
    else
        bashio::log.warning "Tailscale: keine Adresse erhalten (Schlüssel gültig? HTTPS-Zertifikate im Tailscale-Admin aktiviert?)"
    fi
}
start_tailscale || bashio::log.warning "Tailscale konnte nicht eingerichtet werden"

# PIN vergessen: Steht hier ein Profilname, druckt der Server einen Einmalcode ins Protokoll.
TALEVAULT_PIN_RESET="$(bashio::config 'pin_reset_profile')"
[ "$TALEVAULT_PIN_RESET" = "null" ] && TALEVAULT_PIN_RESET=""
export TALEVAULT_PIN_RESET

bashio::log.info "Starte TaleVault"
cd /app
# Lauscht nur auf 127.0.0.1 im Container, nach außen geht es allein über Tailscale.
exec python3 -m server
