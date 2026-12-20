"""Hub version and update hint (PC-Companion Phase 12.5).

The hub reads its own add-on version from ``config.yaml`` (the Dockerfile copies it next to the app) and asks the
Supervisor whether Home Assistant knows a newer one. It also knows which agent features its UI can show, so it can
tell when an agent offers more than this hub version displays.
"""
from __future__ import annotations

import logging
import os
import re
import time
from collections.abc import Callable, Iterable
from pathlib import Path

import httpx

log = logging.getLogger("pc-companion-hub")

# Agent features (``/health`` -> ``features``) that this hub version shows or uses. When the agent gains a feature,
# add it here together with its UI; an agent feature missing from this list makes the hub suggest an update.
KNOWN_FEATURES = frozenset({
    "agent_status", "audio_output", "browse", "claude_code", "clipboard", "clipboard_read", "display", "fps", "gallery",
    "gpu_lock", "guard", "health", "job_cancel", "job_history", "monitor_off", "power_plan", "processes", "programs",
    "remote_input", "screenshot", "sig_send", "standby", "steam", "steam_griddb", "steam_uninstall", "steam_update", "top5",
})

CONFIG = Path(__file__).resolve().parent.parent / "config.yaml"
VERSION_RE = re.compile(r"""^version:\s*["']?([0-9A-Za-z.+-]+)["']?\s*$""", re.MULTILINE)
CHECK_EVERY_S = 900.0        # the Supervisor itself looks for add-on updates only every few hours
RETRY_AFTER_S = 300.0        # after a failed request


def read_version(path: Path = CONFIG) -> str | None:
    """Add-on version from ``HUB_VERSION`` or the ``version:`` line of config.yaml; None if neither exists."""
    env = os.environ.get("HUB_VERSION", "").strip()
    if env:
        return env
    try:
        m = VERSION_RE.search(path.read_text(encoding="utf-8"))
    except OSError:
        return None
    return m.group(1) if m else None


def unknown_features(features: Iterable[object]) -> list[str]:
    """Agent features this hub version does not know, sorted."""
    return sorted({f for f in features if isinstance(f, str)} - KNOWN_FEATURES)


class UpdateCheck:
    """Latest add-on version from the Supervisor (``GET /addons/self/info``), cached; never raises.

    Every add-on may read its own info with its Supervisor token, ``hassio_api`` is not needed. Outside the add-on
    (no token) the result stays None.
    """

    def __init__(self, token: str | None, base: str = "http://supervisor", transport: httpx.AsyncBaseTransport | None = None,
                 clock: Callable[[], float] = time.monotonic):
        self.token = token
        self.base = base.rstrip("/")
        self.transport = transport
        self.clock = clock
        self.info: dict | None = None
        self._next = 0.0
        self._failed = False

    async def get(self) -> dict | None:
        if not self.token:
            return None
        now = self.clock()
        if now < self._next:
            return self.info
        self._next = now + RETRY_AFTER_S          # set before awaiting: parallel calls reuse the cached value
        try:
            async with httpx.AsyncClient(timeout=5.0, transport=self.transport) as client:
                r = await client.get(f"{self.base}/addons/self/info", headers={"Authorization": f"Bearer {self.token}"})
            r.raise_for_status()
            data = r.json().get("data") or {}
        except Exception as e:                   # noqa: BLE001 - the version hint must never disturb the hub
            if not self._failed:
                log.info("Hub-Version: Supervisor nicht abrufbar (%s), Update-Hinweis fehlt vorerst", e.__class__.__name__)
                self._failed = True
            return self.info
        self._failed = False
        self.info = {
            "version": data.get("version"),
            "latest": data.get("version_latest"),
            "update_available": bool(data.get("update_available")),
            "auto_update": data.get("auto_update"),
        }
        self._next = now + CHECK_EVERY_S
        return self.info
