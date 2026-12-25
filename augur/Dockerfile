ARG BUILD_FROM=ghcr.io/home-assistant/base:3.24
FROM ${BUILD_FROM}

# Feste Versionen: requirements.txt; Basisimage je Architektur: build.yaml
COPY requirements.txt /tmp/requirements.txt
RUN apk add --no-cache python3 py3-pip tailscale \
    && pip install --no-cache-dir --break-system-packages -r /tmp/requirements.txt \
    && rm /tmp/requirements.txt

COPY server /app/server
# Gebaute PWA, geschrieben vom Release-Skript im Repo Cyborg11/Augur
COPY www /app/www
# Eigene Version für GET /health (server/version.py liest die Zeile version:)
COPY config.yaml /app/config.yaml
COPY run.sh /run.sh
RUN chmod a+x /run.sh

WORKDIR /app
CMD ["/run.sh"]
