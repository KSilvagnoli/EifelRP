"""
EifelRP — Global Read-Only Hotkey Watcher (Windows)
=====================================================
Uses Win32 user32.GetAsyncKeyState with latched-bit detection (0x0001)
and fast 20 ms polling so global keypresses work reliably even while
Assetto Corsa EVO has fullscreen focus. Strictly read-only (no hooks,
no DLL injection).
"""

from __future__ import annotations

import asyncio
import ctypes
import sys
import threading
import time
from typing import Awaitable, Callable

VK_MAP = {
    "F6": 0x75,
    "F7": 0x76,
    "F8": 0x77,
    "F9": 0x78,
    "F10": 0x79,
    "F11": 0x7A,
    "F12": 0x7B,
    "INSERT": 0x2D,
    "HOME": 0x24,
    "PAUSE": 0x13,
}

if sys.platform == "win32":
    import winsound

    _user32 = ctypes.WinDLL("user32", use_last_error=True)
    _user32.GetAsyncKeyState.argtypes = [ctypes.c_int]
    _user32.GetAsyncKeyState.restype = ctypes.c_short
else:
    winsound = None
    _user32 = None


def _beep_sequence(tones: list[tuple[int, int]], enabled: bool = True) -> None:
    if not enabled or winsound is None:
        return

    def _worker() -> None:
        for freq, dur_ms in tones:
            try:
                winsound.Beep(freq, dur_ms)
            except RuntimeError:
                break

    threading.Thread(target=_worker, name="eifel-beep", daemon=True).start()


def play_pin_beep(success: bool = True, enabled: bool = True) -> None:
    tones = [(1175, 65)] if success else [(440, 110)]
    _beep_sequence(tones, enabled=enabled)


def play_blitzer_sound(enabled: bool = True) -> None:
    """Distinct double camera-shutter / alert chime (non-blocking)."""
    _beep_sequence([(1480, 55), (988, 95)], enabled=enabled)


def play_radar_warn_sound(enabled: bool = True) -> None:
    """Crisp high radar-detector warning chirp during Blitzer braking window."""
    _beep_sequence([(1320, 40), (1568, 45), (1320, 40)], enabled=enabled)


def play_cash_sound(enabled: bool = True) -> None:
    """Short two-tone receipt chime for fuel or repair billing (non-blocking)."""
    _beep_sequence([(880, 45), (1175, 65)], enabled=enabled)


def play_prompt_sound(enabled: bool = True) -> None:
    """Soft rising chime when the phone pops up a confirmation or loads cargo."""
    _beep_sequence([(660, 45), (880, 55)], enabled=enabled)


def play_payout_sound(enabled: bool = True) -> None:
    """Upbeat three-tone arpeggio when completing a paid courier contract."""
    _beep_sequence([(784, 50), (988, 55), (1319, 95)], enabled=enabled)


class GlobalHotkeyWatcher:
    """Async poller for a single global Windows virtual key."""

    def __init__(
        self,
        key_name: str,
        callback: Callable[[], Awaitable[None]],
        debounce_sec: float = 0.45,
    ) -> None:
        upper = key_name.strip().upper()
        if upper not in VK_MAP:
            raise ValueError(f"Unsupported hotkey '{key_name}'. Choose from: {', '.join(VK_MAP)}")
        self.key_name = upper
        self.vk_code = VK_MAP[upper]
        self.callback = callback
        self.debounce_sec = debounce_sec
        self._running = False
        self._was_down = False
        self._last_fire = 0.0

    async def run(self) -> None:
        if _user32 is None:
            return
        self._running = True
        # Clear any stale latched key state from before startup
        _user32.GetAsyncKeyState(self.vk_code)

        while self._running:
            now = time.monotonic()
            state = _user32.GetAsyncKeyState(self.vk_code)
            is_down = bool(state & 0x8000)
            was_pressed = bool(state & 0x0001)

            if ((is_down and not self._was_down) or was_pressed) and (
                now - self._last_fire >= self.debounce_sec
            ):
                self._last_fire = now
                try:
                    await self.callback()
                except Exception as exc:  # pragma: no cover
                    print(f"[Hotkey {self.key_name}] callback error: {exc}", flush=True)

            self._was_down = is_down
            await asyncio.sleep(0.02)

    def stop(self) -> None:
        self._running = False
