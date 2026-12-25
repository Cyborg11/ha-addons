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

bashio::log.info "Starte Augur auf Port $PORT"
cd /app
# Ohne Proxy-Köpfe sieht der Server die echte Gegenstelle. Daran erkennt er Anfragen aus Home Assistant, niemand kann sie vortäuschen.
exec python3 -m uvicorn server.main:app --host 0.0.0.0 --port "$PORT" --no-proxy-headers
