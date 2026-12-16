"""
EifelRP — offers the phone's active route to a map mod running inside the game's own UI.

The game's UI (HTML/JS) cannot open a connection to this server, so the route travels through
one small JSON file under `mods/uiresources/` that a map mod can re-read with XMLHttpRequest:

    {"v": 1, "run": "<changes per start>", "seq": 3, "at": <unix ms>,
     "wp": {"x": 3054.06, "z": 5348.75, "name": "Restaurant Pistenklause"} | null}

A new `run` + `seq` means a new route; `wp: null` means the phone cleared it.

Replacing a file in the same instant the game reads it can crash the game, so both sides keep
to a shared rhythm: readers start only in the first 40 ms of every 250 ms of the system clock,
this side writes only around the middle. The file always keeps the same size.
"""

from __future__ import annotations

import json
import math
from pathlib import Path
import threading
import time
from typing import Any

MODS_DIR = Path.home() / "Saved Games" / "ACE" / "mods"
ROUTE_FILE = Path("uiresources") / "eifelrp" / "route.json"
FILE_SIZE = 65536
PERIOD_MS = 250
WRITE_FROM_MS = 100
WRITE_TO_MS = 150
MAX_TRIES = 40


class IngameNavLink:
    def __init__(self, mods_dir: Path = MODS_DIR) -> None:
        self.mods_dir = mods_dir
        self._lock = threading.Lock()
        self._run_id = format(int(time.time() * 1000), "x")
        self._seq = 0
        self._has_route = False
        self.enabled = False

    @property
    def available(self) -> bool:
        return self.enabled and self.mods_dir.is_dir()

    def set_route(self, waypoint: dict[str, Any] | None) -> bool:
        """Show `waypoint` ({x, z, name}) on the in-game map, or take the phone's route off it."""
        target = None
        if waypoint is not None:
            x, z = float(waypoint["x"]), float(waypoint["z"])
            if not (math.isfinite(x) and math.isfinite(z)):
                raise ValueError("x and z must be finite numbers.")
            target = {"x": round(x, 2), "z": round(z, 2), "name": str(waypoint.get("name") or "")[:80]}
        if not self.available:
            return False
        with self._lock:
            self._seq += 1
            self._has_route = target is not None
            return self._write(
                {"v": 1, "run": self._run_id, "seq": self._seq, "at": int(time.time() * 1000), "wp": target}
            )

    def set_enabled(self, enabled: bool) -> None:
        """Switching on clears a route left over from an earlier session; switching off, this one's."""
        if enabled == self.enabled:
            return
        if enabled:
            self.enabled = True
            self.set_route(None)
        else:
            self.close()
            self.enabled = False

    def close(self) -> None:
        if self._has_route:
            self.set_route(None)

    def _write(self, message: dict[str, Any]) -> bool:
        data = json.dumps(message).encode("ascii").ljust(FILE_SIZE, b" ")
        path = self.mods_dir / ROUTE_FILE
        for _ in range(MAX_TRIES):
            self._wait_for_write_window()
            try:
                path.parent.mkdir(parents=True, exist_ok=True)
                with open(path, "r+b" if path.is_file() else "wb", buffering=0) as out:
                    out.write(data)
                    out.truncate(FILE_SIZE)
                return True
            except OSError:
                time.sleep(0.05)
        print("[In-game map] Could not write the route file (file busy).", flush=True)
        return False

    @staticmethod
    def _wait_for_write_window() -> None:
        while True:
            phase = int(time.time() * 1000) % PERIOD_MS
            if WRITE_FROM_MS <= phase <= WRITE_TO_MS:
                return
            wait_ms = (WRITE_FROM_MS + 5 - phase) % PERIOD_MS
            time.sleep(max(0.001, wait_ms / 1000))
