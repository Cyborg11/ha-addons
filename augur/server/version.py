"""Version des Add-ons für ``GET /health``.

Der Dockerfile kopiert ``config.yaml`` neben das Paket. Im Repo liegt sie an derselben Stelle.
"""
from __future__ import annotations

import os
import re
from pathlib import Path

CONFIG = Path(__file__).resolve().parent.parent / "config.yaml"
VERSION_RE = re.compile(r"""^version:\s*["']?([0-9A-Za-z.+-]+)["']?\s*$""", re.MULTILINE)


def read_version(path: Path = CONFIG) -> str | None:
    """Version aus ``AUGUR_VERSION`` oder der Zeile ``version:`` der config.yaml. None, wenn beides fehlt."""
    env = os.environ.get("AUGUR_VERSION", "").strip()
    if env:
        return env
    try:
        m = VERSION_RE.search(path.read_text(encoding="utf-8"))
    except OSError:
        return None
    return m.group(1) if m else None
