"""Wake-on-LAN: Magic Packet per UDP-Broadcast."""
from __future__ import annotations

import re
import socket
import threading
import time

WOL_PORTS = (9, 7)            # beide üblichen Ports; manche Netzwerkkarten oder Router reagieren nur auf einen davon
WOL_REPEAT = 3                # dreimal im Abstand von 1 s: ein einzelnes UDP-Paket geht im WLAN oder am Switch leicht verloren
WOL_GAP_S = 1.0


def magic_packet(mac: str) -> bytes:
    hexmac = re.sub(r"[^0-9a-fA-F]", "", mac)
    if len(hexmac) != 12:
        raise ValueError("Ungültige MAC-Adresse")
    raw = bytes.fromhex(hexmac)
    return b"\xff" * 6 + raw * 16


def _send_once(packet: bytes, broadcast_ip: str, ports: tuple[int, ...]) -> None:
    with socket.socket(socket.AF_INET, socket.SOCK_DGRAM) as s:
        s.setsockopt(socket.SOL_SOCKET, socket.SO_BROADCAST, 1)
        for port in ports:
            s.sendto(packet, (broadcast_ip, port))


def send_magic_packet(mac: str, broadcast_ip: str = "255.255.255.255", ports: tuple[int, ...] = WOL_PORTS,
                      repeat: int = WOL_REPEAT, gap_s: float = WOL_GAP_S, sleep=time.sleep) -> None:
    """Sendet das Magic Packet sofort (Fehler kommen beim Aufrufer an) und wiederholt es im Hintergrund, ohne zu blockieren."""
    packet = magic_packet(mac)
    _send_once(packet, broadcast_ip, ports)
    if repeat <= 1:
        return

    def again() -> None:
        for _ in range(repeat - 1):
            sleep(gap_s)
            try:
                _send_once(packet, broadcast_ip, ports)
            except OSError:
                return
    threading.Thread(target=again, daemon=True, name="wol-repeat").start()
