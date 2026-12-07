"""Offline-Diagnose über Tailscale (Phase 11.9, Teil B) und Wake-on-LAN dreifach."""
import asyncio
import threading

import httpx

from app import wol
from app.hub import Hub
from app.tsdiag import HostMemory, Tailnet, find_peer_ip

STATUS = {"Self": {"HostName": "pi"}, "Peer": {
    "k1": {"HostName": "Cyberion", "DNSName": "cyberion.tailnet.ts.net.", "TailscaleIPs": ["100.70.75.14", "fd7a::1"], "Online": True},
    "k2": {"HostName": "homeassistant", "DNSName": "homeassistant.tailnet.ts.net.", "TailscaleIPs": ["100.79.0.21"]},
}}


def test_find_peer_by_hostname_dns_label_or_address():
    assert find_peer_ip(STATUS, ["cyberion"]) == "100.70.75.14"                      # Groß-/Kleinschreibung egal, IPv4 bevorzugt
    assert find_peer_ip(STATUS, [None, "cyberion.tailnet.ts.net"]) == "100.70.75.14"
    assert find_peer_ip(STATUS, ["192.168.1.94", "100.70.75.14"]) == "100.70.75.14"
    assert find_peer_ip(STATUS, ["192.168.1.94", None]) is None                      # LAN-Adresse passt zu keinem Peer
    assert find_peer_ip(None, ["cyberion"]) is None and find_peer_ip({"Peer": None}, ["cyberion"]) is None


def tailnet(answer):
    calls = []

    def handler(req: httpx.Request):
        calls.append((req.method, req.url.path, dict(req.url.params), req.headers.get("host")))
        if req.url.path == "/localapi/v0/status":
            return httpx.Response(200, json=STATUS)
        return answer(req)
    t = Tailnet(transport=httpx.MockTransport(handler))
    t.calls = calls
    return t


def run(coro):
    return asyncio.run(coro)


def test_ping_pong_error_and_timeout():
    pong = tailnet(lambda r: httpx.Response(200, json={"IP": "100.70.75.14", "NodeName": "cyberion", "LatencySeconds": 0.02}))
    assert run(pong.ping("100.70.75.14")) is True
    assert pong.calls[-1][:3] == ("POST", "/localapi/v0/ping", {"ip": "100.70.75.14", "type": "TSMP"})
    assert pong.calls[-1][3] == "local-tailscaled.sock"
    assert run(tailnet(lambda r: httpx.Response(200, json={"Err": "timeout"})).ping("x")) is False

    def slow(r):
        raise httpx.ReadTimeout("zu langsam", request=r)
    assert run(tailnet(slow).ping("x")) is False
    assert run(tailnet(lambda r: httpx.Response(403, text="nein")).ping("x")) is None
    assert run(Tailnet(socket_path="/gibt/es/nicht").ping("x")) is None              # ohne eigenen Tailscale-Knoten: keine Aussage


def test_status_is_cached():
    t = tailnet(lambda r: httpx.Response(404))
    run(t.status(now=1000.0))
    run(t.status(now=1030.0))
    assert len(t.calls) == 1
    run(t.status(now=1100.0))
    assert len(t.calls) == 2


def agent(healthy: bool):
    def handler(req: httpx.Request):
        if not healthy:
            raise httpx.ConnectTimeout("keine Antwort", request=req)
        return httpx.Response(200, json={"status": "ok", "api_version": 1, "host": "Cyberion", "features": []})
    return httpx.AsyncClient(transport=httpx.MockTransport(handler))


def test_hub_reports_agent_down_only_when_the_pc_answers(tmp_path):
    async def scenario():
        h = Hub({"agent_host": "192.168.1.94", "agent_token": "t"}, "pc1", "Gaming-PC")
        h.host_memory = HostMemory(tmp_path / "agent_hosts.json")
        h.tailnet = tailnet(lambda r: httpx.Response(200, json={"LatencySeconds": 0.01}))
        h._relay = lambda: asyncio.sleep(0)
        await h.poll_once(agent(True))                     # Agent meldet seinen Rechnernamen, der Hub merkt ihn sich
        assert h.status == "online" and h.offline_reason is None
        assert HostMemory(tmp_path / "agent_hosts.json").get("pc1") == "Cyberion"
        await h.poll_once(agent(False))
        await h._diag_task
        assert h.status == "offline" and h.offline_reason == "agent_down"
        assert h.message()["offline_reason"] == "agent_down"
        await h.poll_once(agent(True))
        assert h.offline_reason is None and h.message()["offline_reason"] is None

        # Nach einem Neustart des Hubs (Name nur noch gemerkt) und ohne Antwort des PCs: keine Diagnose
        h2 = Hub({"agent_host": "192.168.1.94"}, "pc1")
        h2.host_memory = HostMemory(tmp_path / "agent_hosts.json")
        h2.tailnet = tailnet(lambda r: httpx.Response(200, json={"Err": "no reply"}))
        await h2.poll_once(agent(False))
        await h2._diag_task
        assert h2.offline_reason is None
        assert ("POST", "/localapi/v0/ping", {"ip": "100.70.75.14", "type": "TSMP"}) == h2.tailnet.calls[-1][:3]

        # Ohne Tailscale-Knoten im Add-on bleibt alles wie bisher
        h3 = Hub({"agent_host": "192.168.1.94"}, "pc1")
        h3.tailnet = Tailnet(socket_path="/gibt/es/nicht")
        await h3.poll_once(agent(False))
        assert h3._diag_task is None and h3.offline_reason is None
    run(scenario())


def test_diagnosis_is_rate_limited_and_skipped_while_waking(tmp_path):
    async def scenario():
        h = Hub({"agent_host": "cyberion"}, "pc1")
        h.tailnet = tailnet(lambda r: httpx.Response(200, json={}))
        now = [1000.0]
        h._now = lambda: now[0]
        await h.poll_once(agent(False))
        await h._diag_task
        await h.poll_once(agent(False))
        pings = [c for c in h.tailnet.calls if c[1] == "/localapi/v0/ping"]
        assert len(pings) == 1                              # erst nach DIAG_INTERVAL_S wieder
        now[0] += 16
        await h.poll_once(agent(False))
        await h._diag_task
        assert len([c for c in h.tailnet.calls if c[1] == "/localapi/v0/ping"]) == 2
        h.start_wake()                                      # beim Aufwecken antwortet Tailscale oft vor dem Agenten: kein „Agent läuft nicht“
        await h.poll_once(agent(False))
        assert h.status == "waking" and h.message()["offline_reason"] is None
    run(scenario())


def test_magic_packet_three_times_to_ports_9_and_7(monkeypatch):
    sent, done = [], threading.Event()

    def fake(packet, ip, ports):
        sent.append((ip, ports))
        if len(sent) == 3:
            done.set()
    monkeypatch.setattr(wol, "_send_once", fake)
    wol.send_magic_packet("aa:bb:cc:dd:ee:ff", "192.168.1.255", sleep=lambda s: None)
    assert done.wait(2)
    assert sent == [("192.168.1.255", (9, 7))] * 3
