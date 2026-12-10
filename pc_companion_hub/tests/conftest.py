r"""Tests schreiben nie nach /data (Add-on) bzw. C:\data (Windows): ohne ausdrückliches data_dir landet alles in einem temporären Ordner."""
import time

import pytest

from app import tiles


@pytest.fixture(autouse=True)
def _hub_data_in_tmp(tmp_path, monkeypatch):
    monkeypatch.setenv("HUB_DATA", str(tmp_path / "hub-data"))


_real_probe = tiles.TileChecker.probe


@pytest.fixture(autouse=True)
def _no_tile_network(monkeypatch):
    """Die Kachel-Prüfung geht in Tests nie ins echte Netz: ohne Mock-Transport gilt jede Adresse als nicht erreichbar."""
    async def guarded(self, url):
        if self.transports:
            return await _real_probe(self, url)
        return {"state": "down", "code": None, "ms": None, "via": None, "at": time.time()}
    monkeypatch.setattr(tiles.TileChecker, "probe", guarded)
