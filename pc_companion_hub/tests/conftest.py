"""Tests schreiben nie nach /data (Add-on) bzw. C:\data (Windows): ohne ausdrückliches data_dir landet alles in einem temporären Ordner."""
import pytest


@pytest.fixture(autouse=True)
def _hub_data_in_tmp(tmp_path, monkeypatch):
    monkeypatch.setenv("HUB_DATA", str(tmp_path / "hub-data"))
