ARG BUILD_FROM=ghcr.io/home-assistant/base:3.24
FROM ${BUILD_FROM}

# Feste Versionen: requirements.txt; Basisimage je Architektur: build.yaml
COPY requirements.txt /tmp/requirements.txt
RUN apk add --no-cache python3 py3-pip tailscale \
    && pip install --no-cache-dir --break-system-packages -r /tmp/requirements.txt \
    && rm /tmp/requirements.txt

COPY app /app/app
# Eigene Version für die Anzeige im Hub (Phase 12.5, app/hubinfo.py liest die Zeile version:)
COPY config.yaml /app/config.yaml
COPY run.sh /run.sh
RUN chmod a+x /run.sh

WORKDIR /app
CMD ["/run.sh"]
