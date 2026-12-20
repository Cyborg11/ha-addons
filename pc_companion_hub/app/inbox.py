"""Prompt inbox for SIG (PC-Companion phase 12.7).

A full-access device can leave prompts for the Smart Image Generator, also while the PC is off. The hub keeps at most 20 of them in
``/data/sig_inbox.json`` and hands them to the agent (``POST /api/sig/send``) once the PC is online, the oldest first. The agent
passes them on to the studio. A handed-over prompt is deleted from the hub right away; only its id, image count and state stay for a
day, so the app can show what became of it (queued, running, question, done).

Prompts never appear in notifications, the audit log or the add-on log.
"""
from __future__ import annotations

import asyncio
import json
import logging
import os
import secrets
import time
from pathlib import Path

log = logging.getLogger("pc-companion-hub")

FEATURE = "sig_send"
MAX_ITEMS = 20
TEXT_MAX = 2000
COUNT_MAX = 8
SENT_KEEP_S = 24 * 3600          # handed-over prompts stay visible (without their text) this long
SENT_MAX = 30
RETRY_S = (15, 30, 60, 120, 300)  # waiting time after a failed handover the agent marked as worth retrying
STATUS_EVERY_S = 15              # how often the hub asks the agent about handed-over prompts that are still open
OPEN = ("queued", "running", "question")
FINAL = ("answered", "done", "error", "unknown")


class InboxFull(Exception):
    pass


def clean_text(text) -> str:
    if not isinstance(text, str) or not text.strip():
        raise ValueError("Der Prompt ist leer.")
    text = text.strip()
    if len(text) > TEXT_MAX:
        raise ValueError(f"Der Prompt ist zu lang (höchstens {TEXT_MAX} Zeichen).")
    return text


def clean_count(count) -> int:
    if count is None:
        return 1
    if isinstance(count, bool) or not isinstance(count, int) or not 1 <= count <= COUNT_MAX:
        raise ValueError(f"Die Anzahl muss zwischen 1 und {COUNT_MAX} liegen.")
    return count


def images(n: int) -> str:
    return f"{n} Bild" if n == 1 else f"{n} Bilder"


class Inbox:
    def __init__(self, path: Path, clock=time.time):
        self.path = Path(path)
        self.clock = clock
        self.items: list[dict] = []        # waiting: id, pc, text, count, created, error, final
        self.sent: list[dict] = []         # handed over: id, pc, count, created, at, state, images, told
        self.known: set[str] = set()       # PCs whose agent has reported the feature (the panel stays while they are off)
        self.studio: dict[str, str | None] = {}
        self.wait: dict[str, dict] = {}    # pc -> {"next", "n", "code", "message"} after a failed handover
        self._next_status: dict[str, float] = {}
        self._online: dict[str, bool] = {}
        self._lock = asyncio.Lock()        # the loop and a new prompt must not hand over the same item twice
        self._load()

    # --- storage -------------------------------------------------------------
    def _load(self) -> None:
        try:
            data = json.loads(self.path.read_text(encoding="utf-8"))
        except FileNotFoundError:
            return
        except (OSError, ValueError):
            log.warning("Prompt-Inbox: %s ist unlesbar und wird neu angelegt", self.path.name)
            return
        if not isinstance(data, dict):
            return
        self.items = [i for i in data.get("items") or [] if isinstance(i, dict) and i.get("id") and i.get("text")][:MAX_ITEMS]
        self.sent = [s for s in data.get("sent") or [] if isinstance(s, dict) and s.get("id")][-SENT_MAX:]
        self.known = {str(p) for p in data.get("known") or [] if isinstance(p, str)}

    def _save(self) -> None:
        tmp = self.path.with_suffix(".tmp")
        try:
            self.path.parent.mkdir(parents=True, exist_ok=True)
            tmp.write_text(json.dumps({"items": self.items, "sent": self.sent, "known": sorted(self.known)}, ensure_ascii=False),
                           encoding="utf-8")
            os.replace(tmp, self.path)
        except OSError:
            log.exception("Prompt-Inbox nicht gespeichert")

    def _prune(self) -> None:
        cut = self.clock() - SENT_KEEP_S
        self.sent = [s for s in self.sent if s.get("at", 0) >= cut][-SENT_MAX:]

    # --- user actions --------------------------------------------------------
    def available(self, pc: str, features: list[str]) -> bool:
        return FEATURE in features or pc in self.known

    def add(self, pc: str, text, count) -> dict:
        text, count = clean_text(text), clean_count(count)
        if len(self.items) >= MAX_ITEMS:
            raise InboxFull(f"Die Inbox ist voll ({MAX_ITEMS} Prompts). Erst einen löschen oder warten, bis der PC sie abholt.")
        item = {"id": secrets.token_urlsafe(9), "pc": pc, "text": text, "count": count, "created": self.clock(), "error": None,
                "final": False}
        self.items.append(item)
        self._save()
        return item

    def remove(self, item_id: str) -> bool:
        before = len(self.items) + len(self.sent)
        self.items = [i for i in self.items if i["id"] != item_id]
        self.sent = [s for s in self.sent if s["id"] != item_id]
        if len(self.items) + len(self.sent) == before:
            return False
        self._save()
        return True

    def retry(self, item_id: str) -> dict | None:
        item = next((i for i in self.items if i["id"] == item_id), None)
        if item is None:
            return None
        item["final"], item["error"] = False, None
        self.wait.pop(item["pc"], None)
        self._save()
        return item

    def public(self, pc: str, features: list[str]) -> dict:
        self._prune()
        w = self.wait.get(pc)
        now = self.clock()
        return {
            "available": self.available(pc, features),
            "max": MAX_ITEMS, "text_max": TEXT_MAX, "count_max": COUNT_MAX,
            "items": [{k: i.get(k) for k in ("id", "text", "count", "created", "error", "final")} for i in self.items if i["pc"] == pc],
            "sent": [{k: s.get(k) for k in ("id", "count", "created", "at", "state", "images")} for s in reversed(self.sent) if s["pc"] == pc],
            "wait": {"code": w["code"], "message": w["message"], "next_s": max(0, round(w["next"] - now))} if w else None,
            "studio": self.studio.get(pc),
        }

    def waiting(self, pc: str) -> int:
        return sum(1 for i in self.items if i["pc"] == pc)

    # --- handover ------------------------------------------------------------
    async def tick(self, hub, force: bool = False) -> list[tuple[str, dict]]:
        """Hand waiting prompts of this PC to its agent and follow handed-over ones. Returns events for the audit log and
        notifications: ("delivered", sent), ("rejected", item), ("question", sent)."""
        pc, events = hub.pc_id, []
        online = hub.status == "online" and FEATURE in hub.features
        if FEATURE in hub.features and pc not in self.known:
            self.known.add(pc)
            self._save()
        if online and not self._online.get(pc):
            self.wait.pop(pc, None)                 # the PC has just come back: try at once
        self._online[pc] = online
        if not online:
            return events
        async with self._lock:
            if force:
                self.wait.pop(pc, None)
            await self._deliver(hub, events)
            await self._follow(hub, events, force)
        return events

    async def _deliver(self, hub, events: list) -> None:
        pc, now = hub.pc_id, self.clock()
        w = self.wait.get(pc)
        if w and now < w["next"]:
            return
        for item in [i for i in self.items if i["pc"] == pc and not i.get("final")]:
            code, content, _ = await hub.agent_request("POST", "/api/sig/send", None,
                                                       {"id": item["id"], "text": item["text"], "count": item["count"]}, 40.0)
            try:
                data = json.loads(content)
            except (ValueError, TypeError):
                data = {}
            data = data if isinstance(data, dict) else {}
            if code == 200 and data.get("ok"):
                self.items = [i for i in self.items if i["id"] != item["id"]]
                sent = {"id": item["id"], "pc": pc, "count": item["count"], "created": item["created"], "at": self.clock(),
                        "state": "queued", "images": 0, "told": False}
                self.sent.append(sent)
                self._prune()
                self.wait.pop(pc, None)
                self._next_status[pc] = 0.0
                self._save()
                events.append(("delivered", sent))
                continue
            message = str(data.get("detail") or f"Agent antwortete {code}")[:300]
            if code in (400, 422) or data.get("retry") is False:
                item["final"], item["error"] = True, message
                self._save()
                events.append(("rejected", item))
                continue
            n = (w or {}).get("n", 0)
            self.wait[pc] = {"next": self.clock() + RETRY_S[min(n, len(RETRY_S) - 1)], "n": n + 1,
                             "code": str(data.get("code") or code), "message": message}
            if item.get("error") != message:
                item["error"] = message
                self._save()
            return

    async def _follow(self, hub, events: list, force: bool) -> None:
        pc, now = hub.pc_id, self.clock()
        self._prune()
        open_ = [s for s in self.sent if s["pc"] == pc and s.get("state") in OPEN]
        if not open_ or (now < self._next_status.get(pc, 0.0) and not force):
            return
        self._next_status[pc] = now + STATUS_EVERY_S
        code, content, _ = await hub.agent_request("GET", "/api/sig/status", {"ids": ",".join(s["id"] for s in open_)}, None, 20.0)
        if code != 200:
            return
        try:
            data = json.loads(content)
        except (ValueError, TypeError):
            return
        if not isinstance(data, dict):
            return
        self.studio[pc] = data.get("studio") if isinstance(data.get("studio"), str) else None
        states = data.get("items") if isinstance(data.get("items"), dict) else {}
        changed = False
        for s in open_:
            st = states.get(s["id"])
            if not isinstance(st, dict) or st.get("state") not in OPEN + FINAL:
                continue
            new, imgs = st["state"], st.get("images") if isinstance(st.get("images"), int) else 0
            if new != s.get("state") or imgs != s.get("images"):
                s["state"], s["images"], changed = new, imgs, True
            if new == "question" and not s.get("told"):
                s["told"] = True
                events.append(("question", s))
        if changed:
            self._save()
