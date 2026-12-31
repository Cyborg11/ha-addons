ARG BUILD_FROM=ghcr.io/home-assistant/base:3.24
FROM ${BUILD_FROM}

# Feste Versionen: requirements.txt; Basisimage je Architektur: build.yaml
# orjson ist ausgeschlossen (offene Sicherheitslücken). Taucht es auf, auch über ein anderes Paket, bricht der Build ab.
COPY requirements.txt /tmp/requirements.txt
RUN apk add --no-cache python3 py3-pip tailscale \
    && pip install --no-cache-dir --break-system-packages -r /tmp/requirements.txt \
    && if pip list 2>/dev/null | grep -i '^orjson'; then echo "orjson ist ausgeschlossen"; exit 1; fi \
    && rm /tmp/requirements.txt

# Kopien aus dem Repo TaleVault, geschrieben von werkzeug/addon_kopieren.py
COPY server /app/server
COPY www /app/www
# Eigene Version für GET /health (server/main.py liest die Zeile version:)
COPY config.yaml /app/config.yaml
COPY run.sh /run.sh
RUN chmod a+x /run.sh

# Beim Anhalten schreibt der Server noch die Sicherungskopie. Drei Sekunden (Vorgabe von s6) reichen dafür nicht immer.
ENV S6_KILL_GRACETIME=30000

WORKDIR /app
CMD ["/run.sh"]
