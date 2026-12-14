#!/usr/bin/env python3
"""
EifelRP — Phase 0 Shared-Memory Telemetry Probe (Read-Only)
=============================================================
Strictly external, read-only Windows shared-memory inspector for
Assetto Corsa EVO 0.10. Uses Win32 OpenFileMappingW / MapViewOfFile /
VirtualQuery via ctypes (no DLL injection, no memory writes, no external
pip dependencies).

Features:
- Probes standard Kunos shared-memory maps (Local\\acpmf_physics,
  Local\\acpmf_graphics, Local\\acpmf_static) plus common alternative names.
- Reports OS-mapped RegionSize, baseline struct size, highest non-zero byte
  offset, and whether packetId is actively ticking.
- Parses standard AC1/ACC baseline structs while flagging potential offset
  differences (e.g. AC1 vs ACC carCoordinates) and scanning trailing bytes
  past the known struct boundaries.
- Live console readout (~8 Hz) with:
    [F8]    Global hotkey (works while ACE is focused) -> instant JSONL snapshot
    [Enter] Console prompt for a labeled snapshot -> data/phase0_snapshots.jsonl
    [d]     Capture/reset a raw byte-diff baseline to watch unknown offsets change
    [q]     Quit cleanly
"""

from __future__ import annotations

import argparse
import ctypes
from ctypes import wintypes
from datetime import datetime, timezone
import json
import math
import msvcrt
import os
from pathlib import Path
import struct
import sys
import time
from typing import Any
import winsound

# Ensure Windows-only execution is handled cleanly
if sys.platform != "win32":
    raise SystemExit("phase0_inspector.py requires Windows (Win32 shared memory).")


# ============================================================================
# Win32 API bindings (strictly read-only shared memory + non-blocking F8 check)
# ============================================================================
FILE_MAP_READ = 0x0004
VK_F8 = 0x77
STD_OUTPUT_HANDLE = -11
ENABLE_VIRTUAL_TERMINAL_PROCESSING = 0x0004
MAX_READ_BYTES = 131072  # Safety cap per map (128 KB)
SNAPSHOT_HEX_CAP = 32768  # Cap full raw hex dump per map in JSONL snapshots (32 KB)


class MEMORY_BASIC_INFORMATION(ctypes.Structure):
    _fields_ = [
        ("BaseAddress", ctypes.c_void_p),
        ("AllocationBase", ctypes.c_void_p),
        ("AllocationProtect", wintypes.DWORD),
        ("PartitionId", wintypes.WORD),
        ("RegionSize", ctypes.c_size_t),
        ("State", wintypes.DWORD),
        ("Protect", wintypes.DWORD),
        ("Type", wintypes.DWORD),
    ]


kernel32 = ctypes.WinDLL("kernel32", use_last_error=True)
user32 = ctypes.WinDLL("user32", use_last_error=True)

kernel32.OpenFileMappingW.argtypes = [wintypes.DWORD, wintypes.BOOL, wintypes.LPCWSTR]
kernel32.OpenFileMappingW.restype = wintypes.HANDLE

kernel32.MapViewOfFile.argtypes = [
    wintypes.HANDLE,
    wintypes.DWORD,
    wintypes.DWORD,
    wintypes.DWORD,
    ctypes.c_size_t,
]
kernel32.MapViewOfFile.restype = ctypes.c_void_p

kernel32.VirtualQuery.argtypes = [
    ctypes.c_void_p,
    ctypes.POINTER(MEMORY_BASIC_INFORMATION),
    ctypes.c_size_t,
]
kernel32.VirtualQuery.restype = ctypes.c_size_t

kernel32.UnmapViewOfFile.argtypes = [ctypes.c_void_p]
kernel32.UnmapViewOfFile.restype = wintypes.BOOL

kernel32.CloseHandle.argtypes = [wintypes.HANDLE]
kernel32.CloseHandle.restype = wintypes.BOOL

kernel32.GetStdHandle.argtypes = [wintypes.DWORD]
kernel32.GetStdHandle.restype = wintypes.HANDLE

kernel32.GetConsoleMode.argtypes = [wintypes.HANDLE, ctypes.POINTER(wintypes.DWORD)]
kernel32.GetConsoleMode.restype = wintypes.BOOL

kernel32.SetConsoleMode.argtypes = [wintypes.HANDLE, wintypes.DWORD]
kernel32.SetConsoleMode.restype = wintypes.BOOL

user32.GetAsyncKeyState.argtypes = [ctypes.c_int]
user32.GetAsyncKeyState.restype = ctypes.c_short


def enable_ansi_console() -> bool:
    """Enable VT100 escape sequences in Windows console if stdout is a TTY."""
    if not sys.stdout.isatty():
        return False
    handle = kernel32.GetStdHandle(STD_OUTPUT_HANDLE)
    if not handle or handle == wintypes.HANDLE(-1).value:
        return False
    mode = wintypes.DWORD(0)
    if not kernel32.GetConsoleMode(handle, ctypes.byref(mode)):
        return False
    new_mode = mode.value | ENABLE_VIRTUAL_TERMINAL_PROCESSING
    return bool(kernel32.SetConsoleMode(handle, new_mode))


# ============================================================================
# Standard Kunos Shared-Memory Structs (AC1/ACC Baseline — _pack_ = 4)
# NOTE: Treated as a Phase 0 baseline; ACE 0.10 offsets are verified live.
# ============================================================================
class SPageFilePhysics(ctypes.Structure):
    _pack_ = 4
    _fields_ = [
        ("packetId", ctypes.c_int32),
        ("gas", ctypes.c_float),
        ("brake", ctypes.c_float),
        ("fuel", ctypes.c_float),
        ("gear", ctypes.c_int32),
        ("rpms", ctypes.c_int32),
        ("steerAngle", ctypes.c_float),
        ("speedKmh", ctypes.c_float),
        ("velocity", ctypes.c_float * 3),
        ("accG", ctypes.c_float * 3),
        ("wheelSlip", ctypes.c_float * 4),
        ("wheelLoad", ctypes.c_float * 4),
        ("wheelsPressure", ctypes.c_float * 4),
        ("wheelAngularSpeed", ctypes.c_float * 4),
        ("tyreWear", ctypes.c_float * 4),
        ("tyreDirtyLevel", ctypes.c_float * 4),
        ("tyreCoreTemperature", ctypes.c_float * 4),
        ("camberRAD", ctypes.c_float * 4),
        ("suspensionTravel", ctypes.c_float * 4),
        ("drs", ctypes.c_float),
        ("tc", ctypes.c_float),
        ("heading", ctypes.c_float),
        ("pitch", ctypes.c_float),
        ("roll", ctypes.c_float),
        ("cgHeight", ctypes.c_float),
        ("carDamage", ctypes.c_float * 5),
        ("numberOfTyresOut", ctypes.c_int32),
        ("pitLimiterOn", ctypes.c_int32),
        ("abs", ctypes.c_float),
        ("kersCharge", ctypes.c_float),
        ("kersInput", ctypes.c_float),
        ("autoShifterOn", ctypes.c_int32),
        ("rideHeight", ctypes.c_float * 2),
        ("turboBoost", ctypes.c_float),
        ("ballast", ctypes.c_float),
        ("airDensity", ctypes.c_float),
        ("airTemp", ctypes.c_float),
        ("roadTemp", ctypes.c_float),
        ("localAngularVel", ctypes.c_float * 3),
        ("finalFF", ctypes.c_float),
        ("performanceMeter", ctypes.c_float),
        ("engineBrake", ctypes.c_int32),
        ("ersRecoveryLevel", ctypes.c_int32),
        ("ersPowerLevel", ctypes.c_int32),
        ("ersHeatCharging", ctypes.c_int32),
        ("ersIsCharging", ctypes.c_int32),
        ("kersCurrentKJ", ctypes.c_float),
        ("drsAvailable", ctypes.c_int32),
        ("drsEnabled", ctypes.c_int32),
        ("brakeTemp", ctypes.c_float * 4),
        ("clutch", ctypes.c_float),
        ("tyreTempI", ctypes.c_float * 4),
        ("tyreTempM", ctypes.c_float * 4),
        ("tyreTempO", ctypes.c_float * 4),
        ("isAIControlled", ctypes.c_int32),
        ("tyreContactPoint", (ctypes.c_float * 3) * 4),
        ("tyreContactNormal", (ctypes.c_float * 3) * 4),
        ("tyreContactHeading", (ctypes.c_float * 3) * 4),
        ("brakeBias", ctypes.c_float),
        ("localVelocity", ctypes.c_float * 3),
        ("P2PActivations", ctypes.c_int32),
        ("P2PStatus", ctypes.c_int32),
        ("currentMaxRpm", ctypes.c_int32),
        ("mz", ctypes.c_float * 4),
        ("fx", ctypes.c_float * 4),
        ("fy", ctypes.c_float * 4),
        ("slipRatio", ctypes.c_float * 4),
        ("slipAngle", ctypes.c_float * 4),
        ("tcinAction", ctypes.c_int32),
        ("absInAction", ctypes.c_int32),
        ("suspensionDamage", ctypes.c_float * 4),
        ("tyreTemp", ctypes.c_float * 4),
        ("waterTemp", ctypes.c_float),
        ("brakePressure", ctypes.c_float * 4),
        ("frontBrakeCompound", ctypes.c_int32),
        ("rearBrakeCompound", ctypes.c_int32),
        ("padLife", ctypes.c_float * 4),
        ("discLife", ctypes.c_float * 4),
        ("ignitionOn", ctypes.c_int32),
        ("starterEngineOn", ctypes.c_int32),
        ("isEngineRunning", ctypes.c_int32),
        ("kerbVibration", ctypes.c_float),
        ("slipVibrations", ctypes.c_float),
        ("gVibrations", ctypes.c_float),
        ("absVibrations", ctypes.c_float),
    ]


class SPageFileGraphic(ctypes.Structure):
    _pack_ = 4
    _fields_ = [
        ("packetId", ctypes.c_int32),
        ("status", ctypes.c_int32),
        ("session", ctypes.c_int32),
        ("currentTime", ctypes.c_wchar * 15),
        ("lastTime", ctypes.c_wchar * 15),
        ("bestTime", ctypes.c_wchar * 15),
        ("split", ctypes.c_wchar * 15),
        ("completedLaps", ctypes.c_int32),
        ("position", ctypes.c_int32),
        ("iCurrentTime", ctypes.c_int32),
        ("iLastTime", ctypes.c_int32),
        ("iBestTime", ctypes.c_int32),
        ("sessionTimeLeft", ctypes.c_float),
        ("distanceTraveled", ctypes.c_float),
        ("isInPit", ctypes.c_int32),
        ("currentSectorIndex", ctypes.c_int32),
        ("lastSectorTime", ctypes.c_int32),
        ("numberOfLaps", ctypes.c_int32),
        ("tyreCompound", ctypes.c_wchar * 33),
        ("replayTimeMultiplier", ctypes.c_float),
        ("normalizedCarPosition", ctypes.c_float),
        ("activeCars", ctypes.c_int32),
        ("carCoordinates", (ctypes.c_float * 3) * 60),
        ("carID", ctypes.c_int32 * 60),
        ("playerCarID", ctypes.c_int32),
        ("penaltyTime", ctypes.c_float),
        ("flag", ctypes.c_int32),
        ("penalty", ctypes.c_int32),
        ("idealLineOn", ctypes.c_int32),
        ("isInPitLane", ctypes.c_int32),
        ("surfaceGrip", ctypes.c_float),
        ("mandatoryPitDone", ctypes.c_int32),
        ("windSpeed", ctypes.c_float),
        ("windDirection", ctypes.c_float),
        ("isSetupMenuVisible", ctypes.c_int32),
        ("mainDisplayIndex", ctypes.c_int32),
        ("secondaryDisplayIndex", ctypes.c_int32),
        ("TC", ctypes.c_int32),
        ("TCCut", ctypes.c_int32),
        ("EngineMap", ctypes.c_int32),
        ("ABS", ctypes.c_int32),
        ("fuelXLap", ctypes.c_float),
        ("rainLights", ctypes.c_int32),
        ("flashingLights", ctypes.c_int32),
        ("lightsStage", ctypes.c_int32),
        ("exhaustTemperature", ctypes.c_float),
        ("wiperLV", ctypes.c_int32),
        ("DriverStintTotalTimeLeft", ctypes.c_int32),
        ("DriverStintTimeLeft", ctypes.c_int32),
        ("rainTyres", ctypes.c_int32),
        ("sessionIndex", ctypes.c_int32),
        ("usedFuel", ctypes.c_float),
        ("deltaLapTime", ctypes.c_wchar * 15),
        ("iDeltaLapTime", ctypes.c_int32),
        ("estimatedLapTime", ctypes.c_wchar * 15),
        ("iEstimatedLapTime", ctypes.c_int32),
        ("isDeltaPositive", ctypes.c_int32),
        ("iSplit", ctypes.c_int32),
        ("isValidLap", ctypes.c_int32),
        ("fuelEstimatedLaps", ctypes.c_float),
        ("trackStatus", ctypes.c_wchar * 33),
        ("missingMandatoryPits", ctypes.c_int32),
        ("Clock", ctypes.c_float),
        ("directionLightsLeft", ctypes.c_int32),
        ("directionLightsRight", ctypes.c_int32),
        ("GlobalYellow", ctypes.c_int32),
        ("GlobalYellow1", ctypes.c_int32),
        ("GlobalYellow2", ctypes.c_int32),
        ("GlobalYellow3", ctypes.c_int32),
        ("GlobalWhite", ctypes.c_int32),
        ("GlobalGreen", ctypes.c_int32),
        ("GlobalChequered", ctypes.c_int32),
        ("GlobalRed", ctypes.c_int32),
        ("mfdTyreSet", ctypes.c_int32),
        ("mfdFuelToAdd", ctypes.c_float),
        ("mfdTyrePressureLF", ctypes.c_float),
        ("mfdTyrePressureRF", ctypes.c_float),
        ("mfdTyrePressureLR", ctypes.c_float),
        ("mfdTyrePressureRR", ctypes.c_float),
        ("trackGripStatus", ctypes.c_int32),
        ("rainIntensity", ctypes.c_int32),
        ("rainIntensityIn10min", ctypes.c_int32),
        ("rainIntensityIn30min", ctypes.c_int32),
        ("currentTyreSet", ctypes.c_int32),
        ("strategyTyreSet", ctypes.c_int32),
        ("gapAhead", ctypes.c_int32),
        ("gapBehind", ctypes.c_int32),
    ]


class SPageFileStatic(ctypes.Structure):
    _pack_ = 4
    _fields_ = [
        ("smVersion", ctypes.c_wchar * 15),
        ("acVersion", ctypes.c_wchar * 15),
        ("numberOfSessions", ctypes.c_int32),
        ("numCars", ctypes.c_int32),
        ("carModel", ctypes.c_wchar * 33),
        ("track", ctypes.c_wchar * 33),
        ("playerName", ctypes.c_wchar * 33),
        ("playerSurname", ctypes.c_wchar * 33),
        ("playerNick", ctypes.c_wchar * 33),
        ("sectorCount", ctypes.c_int32),
        ("maxTorque", ctypes.c_float),
        ("maxPower", ctypes.c_float),
        ("maxRpm", ctypes.c_int32),
        ("maxFuel", ctypes.c_float),
        ("suspensionMaxTravel", ctypes.c_float * 4),
        ("tyreRadius", ctypes.c_float * 4),
        ("maxTurboBoost", ctypes.c_float),
        ("deprecated_1", ctypes.c_float),
        ("deprecated_2", ctypes.c_float),
        ("penaltiesEnabled", ctypes.c_int32),
        ("aidFuelRate", ctypes.c_float),
        ("aidTireRate", ctypes.c_float),
        ("aidMechanicalDamage", ctypes.c_float),
        ("aidAllowTyreBlankets", ctypes.c_int32),
        ("aidStability", ctypes.c_float),
        ("aidAutoClutch", ctypes.c_int32),
        ("aidAutoBlip", ctypes.c_int32),
        ("hasDRS", ctypes.c_int32),
        ("hasERS", ctypes.c_int32),
        ("hasKERS", ctypes.c_int32),
        ("kersMaxJ", ctypes.c_float),
        ("engineBrakeSettingsCount", ctypes.c_int32),
        ("ersPowerControllerCount", ctypes.c_int32),
        ("trackSPlineLength", ctypes.c_float),
        ("trackConfiguration", ctypes.c_wchar * 33),
        ("ersMaxJ", ctypes.c_float),
        ("isTimedRace", ctypes.c_int32),
        ("hasExtraLap", ctypes.c_int32),
        ("carSkin", ctypes.c_wchar * 33),
        ("reversedGridPositions", ctypes.c_int32),
        ("PitWindowStart", ctypes.c_int32),
        ("PitWindowEnd", ctypes.c_int32),
        ("isOnline", ctypes.c_int32),
        ("dryTyresName", ctypes.c_wchar * 33),
        ("wetTyresName", ctypes.c_wchar * 33),
    ]


AC_STATUS_LABELS = {
    0: "OFF",
    1: "REPLAY",
    2: "LIVE",
    3: "PAUSE",
}

AC_SESSION_LABELS = {
    -1: "UNKNOWN",
    0: "PRACTICE",
    1: "QUALIFY",
    2: "RACE",
    3: "HOTLAP",
    4: "TIME_ATTACK",
    5: "DRIFT",
    6: "DRAG",
    7: "HOTSTINT",
    8: "HOTLAPSUPERPOLE",
}

AC_FLAG_LABELS = {
    0: "NONE",
    1: "BLUE",
    2: "YELLOW",
    3: "BLACK",
    4: "WHITE",
    5: "CHECKERED",
    6: "PENALTY",
    7: "GREEN",
    8: "ORANGE",
}

STANDARD_MAP_CANDIDATES = {
    "physics": (["Local\\acevo_pmf_physics", "Local\\acpmf_physics"], SPageFilePhysics),
    "graphics": (["Local\\acevo_pmf_graphics", "Local\\acpmf_graphics"], SPageFileGraphic),
    "static": (["Local\\acevo_pmf_static", "Local\\acpmf_static"], SPageFileStatic),
}

BONUS_PROBE_NAMES = [
    "Local\\acevo_pmf_crewchief",
    "Local\\ace_physics",
    "Local\\ace_graphics",
    "Local\\ace_static",
    "Local\\acpmf_crewchief",
    "Global\\acevo_pmf_physics",
    "Global\\acevo_pmf_graphics",
    "Global\\acevo_pmf_static",
    "Global\\acpmf_physics",
    "Global\\acpmf_graphics",
    "Global\\acpmf_static",
]


# ============================================================================
# Shared-memory reader wrapper
# ============================================================================
class SharedMemoryChannel:
    """Read-only wrapper around a single named Windows shared-memory mapping."""

    def __init__(
        self, key: str, candidate_names: list[str], struct_cls: type[ctypes.Structure]
    ) -> None:
        self.key = key
        self.candidate_names = candidate_names
        self.map_name = candidate_names[0]
        self.struct_cls = struct_cls
        self.struct_size = ctypes.sizeof(struct_cls)
        self.handle: int | None = None
        self.view_addr: int | None = None
        self.region_size: int = 0
        self.last_error: int = 0
        self.last_connect_attempt: float = 0.0
        self.last_packet_id: int | None = None
        self.last_packet_change_ts: float = 0.0
        self.last_raw_bytes: bytes = b""
        self.last_raw_hash_change_ts: float = 0.0
        self.last_reopen_ts: float = 0.0

    @property
    def is_connected(self) -> bool:
        return self.handle is not None and self.view_addr is not None

    def close(self) -> None:
        if self.view_addr is not None:
            kernel32.UnmapViewOfFile(self.view_addr)
            self.view_addr = None
        if self.handle is not None:
            kernel32.CloseHandle(self.handle)
            self.handle = None
        self.region_size = 0

    def try_connect(self, now: float, retry_interval: float = 1.0) -> bool:
        if self.is_connected:
            return True
        if now - self.last_connect_attempt < retry_interval:
            return False
        self.last_connect_attempt = now
        self.last_error = 0

        for name in self.candidate_names:
            ctypes.set_last_error(0)
            handle = kernel32.OpenFileMappingW(FILE_MAP_READ, False, name)
            if not handle:
                err = ctypes.get_last_error()
                if err not in (0, 2):  # 2 = ERROR_FILE_NOT_FOUND
                    self.last_error = err
                continue

            view_addr = kernel32.MapViewOfFile(handle, FILE_MAP_READ, 0, 0, 0)
            if not view_addr:
                self.last_error = ctypes.get_last_error()
                kernel32.CloseHandle(handle)
                continue

            mbi = MEMORY_BASIC_INFORMATION()
            queried = kernel32.VirtualQuery(view_addr, ctypes.byref(mbi), ctypes.sizeof(mbi))
            region_size = int(mbi.RegionSize) if queried else self.struct_size
            if region_size <= 0:
                region_size = self.struct_size

            self.map_name = name
            self.handle = handle
            self.view_addr = view_addr
            self.region_size = min(region_size, MAX_READ_BYTES)
            self.last_reopen_ts = now
            self.last_error = 0
            return True

        return False

    def read_state(self, now: float) -> dict[str, Any]:
        """Read current raw bytes + parsed baseline struct. Handles disconnects gracefully."""
        if not self.is_connected:
            self.try_connect(now)

        if not self.is_connected:
            return {
                "key": self.key,
                "map_name": self.map_name,
                "active": False,
                "region_size": 0,
                "struct_size": self.struct_size,
                "last_nonzero_offset": -1,
                "populated_bytes": 0,
                "live": False,
                "packet_id": None,
                "truncated": False,
                "last_error": self.last_error,
                "raw": b"",
                "struct": None,
                "trailing_nonzero": [],
            }

        try:
            raw = ctypes.string_at(self.view_addr, self.region_size)
        except OSError:
            self.close()
            return self.read_state(now)

        truncated = len(raw) < self.struct_size
        buf = raw[: self.struct_size].ljust(self.struct_size, b"\x00")
        parsed_struct = self.struct_cls.from_buffer_copy(buf)

        last_nz = find_last_nonzero_offset(raw)
        populated_bytes = last_nz + 1 if last_nz >= 0 else 0

        packet_id = getattr(parsed_struct, "packetId", None)
        if packet_id is not None:
            if self.last_packet_id is None or packet_id != self.last_packet_id:
                self.last_packet_id = int(packet_id)
                self.last_packet_change_ts = now
            live = (now - self.last_packet_change_ts) < 2.0 and populated_bytes > 0
        else:
            # Static map has no packetId: consider live if populated or changed
            if raw != self.last_raw_bytes:
                self.last_raw_hash_change_ts = now
            live = populated_bytes > 0

        self.last_raw_bytes = raw

        # Periodically release & re-probe stale handles so we never pin a dead
        # shared-memory section across game restarts.
        if (
            not live
            and (now - self.last_reopen_ts) > 3.0
            and (packet_id is not None or populated_bytes == 0)
        ):
            self.close()
            self.try_connect(now, retry_interval=0.0)

        trailing = scan_trailing_nonzero(raw, self.struct_size)

        return {
            "key": self.key,
            "map_name": self.map_name,
            "active": True,
            "region_size": self.region_size,
            "struct_size": self.struct_size,
            "last_nonzero_offset": last_nz,
            "populated_bytes": populated_bytes,
            "live": live,
            "packet_id": int(packet_id) if packet_id is not None else None,
            "truncated": truncated,
            "last_error": self.last_error,
            "raw": raw,
            "struct": parsed_struct,
            "trailing_nonzero": trailing,
        }


def probe_bonus_maps() -> list[dict[str, Any]]:
    """Read-only check for non-standard/ACE-specific shared memory map names."""
    found: list[dict[str, Any]] = []
    for name in BONUS_PROBE_NAMES:
        handle = kernel32.OpenFileMappingW(FILE_MAP_READ, False, name)
        if not handle:
            continue
        region_size = 0
        view_addr = kernel32.MapViewOfFile(handle, FILE_MAP_READ, 0, 0, 0)
        if view_addr:
            mbi = MEMORY_BASIC_INFORMATION()
            if kernel32.VirtualQuery(view_addr, ctypes.byref(mbi), ctypes.sizeof(mbi)):
                region_size = int(mbi.RegionSize)
            kernel32.UnmapViewOfFile(view_addr)
        kernel32.CloseHandle(handle)
        found.append({"map_name": name, "region_size": region_size})
    return found


# ============================================================================
# Binary inspection & serialization helpers
# ============================================================================
def find_last_nonzero_offset(raw: bytes) -> int:
    """Return index of last non-zero byte in raw, or -1 if all zeros."""
    stripped = raw.rstrip(b"\x00")
    return len(stripped) - 1 if stripped else -1


def safe_float(val: float) -> float | None:
    if isinstance(val, float) and (math.isnan(val) or math.isinf(val)):
        return None
    return round(float(val), 5)


def fmt_float(val: float | None, width: int = 0, decimals: int = 2) -> str:
    if val is None or (isinstance(val, float) and (math.isnan(val) or math.isinf(val))):
        s = "NaN"
    else:
        s = f"{val:.{decimals}f}"
    return f"{s:>{width}}" if width else s


def clean_str(val: str) -> str:
    if not val:
        return ""
    nul = val.find("\x00")
    if nul != -1:
        val = val[:nul]
    return "".join(ch if ch.isprintable() else "?" for ch in val).strip()


def scan_trailing_nonzero(raw: bytes, start_offset: int, max_entries: int = 32) -> list[dict[str, Any]]:
    """Find non-zero 4-byte aligned words after the known baseline struct end."""
    results: list[dict[str, Any]] = []
    aligned_start = (start_offset + 3) & ~3
    limit = min(len(raw), aligned_start + 4096)
    for off in range(aligned_start, limit - 3, 4):
        word = raw[off : off + 4]
        if word != b"\x00\x00\x00\x00":
            i32 = struct.unpack("<i", word)[0]
            f32 = struct.unpack("<f", word)[0]
            results.append(
                {
                    "offset": off,
                    "hex": word.hex(),
                    "int32": i32,
                    "float32": safe_float(f32),
                }
            )
            if len(results) >= max_entries:
                break
    return results


def diff_raw_words(prev_raw: bytes, curr_raw: bytes, max_entries: int = 80) -> list[dict[str, Any]]:
    """Compare two raw buffers in 4-byte aligned words to spot changing fields."""
    if not prev_raw or not curr_raw:
        return []
    length = min(len(prev_raw), len(curr_raw), SNAPSHOT_HEX_CAP)
    diffs: list[dict[str, Any]] = []
    for off in range(0, length - 3, 4):
        a = prev_raw[off : off + 4]
        b = curr_raw[off : off + 4]
        if a != b:
            diffs.append(
                {
                    "offset": off,
                    "old_hex": a.hex(),
                    "new_hex": b.hex(),
                    "old_i32": struct.unpack("<i", a)[0],
                    "new_i32": struct.unpack("<i", b)[0],
                    "old_f32": safe_float(struct.unpack("<f", a)[0]),
                    "new_f32": safe_float(struct.unpack("<f", b)[0]),
                }
            )
            if len(diffs) >= max_entries:
                break
    return diffs


def build_offset_map(struct_cls: type[ctypes.Structure]) -> list[tuple[int, int, str]]:
    """Return sorted list of (start, end, field_name) for annotating live diffs."""
    entries: list[tuple[int, int, str]] = []
    for name, _ctype in struct_cls._fields_:
        desc = getattr(struct_cls, name)
        entries.append((desc.offset, desc.offset + desc.size, name))
    return entries


OFFSET_MAPS = {
    "physics": build_offset_map(SPageFilePhysics),
    "graphics": build_offset_map(SPageFileGraphic),
    "static": build_offset_map(SPageFileStatic),
}


def field_name_for_offset(map_key: str, offset: int) -> str:
    for start, end, name in OFFSET_MAPS.get(map_key, []):
        if start <= offset < end:
            rel = offset - start
            return f"{name}+{rel}" if rel else name
    return "TRAILING_UNKNOWN"


def struct_to_dict(obj: ctypes.Structure | None) -> dict[str, Any] | None:
    if obj is None:
        return None
    out: dict[str, Any] = {}
    for field_name, _ctype in obj._fields_:
        val = getattr(obj, field_name)
        out[field_name] = _convert_ctypes_value(val)
    return out


def _convert_ctypes_value(val: Any) -> Any:
    if isinstance(val, str):
        return clean_str(val)
    if isinstance(val, float):
        return safe_float(val)
    if isinstance(val, int):
        return int(val)
    if isinstance(val, ctypes.Array):
        if val._type_ is ctypes.c_wchar:
            return clean_str(val.value)
        return [_convert_ctypes_value(x) for x in val]
    return val


def extract_player_coords(gfx_state: dict[str, Any], phys_state: dict[str, Any]) -> dict[str, Any]:
    """
    Extract world coordinates using multiple baseline hypotheses so Phase 0
    verifies which offset/source ACE 0.10 actually populates.
    """
    result: dict[str, Any] = {
        "acc_player_idx": None,
        "acc_player_xyz": None,
        "acc_car0_xyz": None,
        "ac1_offset252_xyz": None,
        "tyre_contact_avg_xyz": None,
    }
    gfx = gfx_state.get("struct")
    gfx_raw: bytes = gfx_state.get("raw", b"")
    if gfx is not None:
        active_cars = int(gfx.activeCars)
        player_id = int(gfx.playerCarID)
        player_idx = 0
        if 0 < active_cars <= 60:
            for idx in range(active_cars):
                if int(gfx.carID[idx]) == player_id:
                    player_idx = idx
                    break
        result["acc_player_idx"] = player_idx
        result["acc_player_xyz"] = [safe_float(gfx.carCoordinates[player_idx][i]) for i in range(3)]
        result["acc_car0_xyz"] = [safe_float(gfx.carCoordinates[0][i]) for i in range(3)]

        # Also inspect offset 252 as 3 floats (AC1 single-car carCoordinates layout)
        if len(gfx_raw) >= 264:
            x, y, z = struct.unpack("<fff", gfx_raw[252:264])
            result["ac1_offset252_xyz"] = [safe_float(x), safe_float(y), safe_float(z)]

    phys = phys_state.get("struct")
    if phys is not None:
        pts = [[phys.tyreContactPoint[w][a] for a in range(3)] for w in range(4)]
        if all(not (math.isnan(v) or math.isinf(v)) for p in pts for v in p):
            avg = [round(sum(pts[w][a] for w in range(4)) / 4.0, 5) for a in range(3)]
            result["tyre_contact_avg_xyz"] = avg

    return result


def gear_label(gear: int) -> str:
    if gear == 0:
        return "R"
    if gear == 1:
        return "N"
    if 2 <= gear <= 12:
        return str(gear - 1)
    return f"?({gear})"


# ============================================================================
# Snapshot writer (JSONL)
# ============================================================================
def write_snapshot(
    out_path: Path,
    label: str,
    trigger: str,
    states: dict[str, dict[str, Any]],
    bonus_maps: list[dict[str, Any]],
    prev_raws: dict[str, bytes],
) -> dict[str, Any]:
    out_path.parent.mkdir(parents=True, exist_ok=True)
    coords = extract_player_coords(states["graphics"], states["physics"])

    maps_payload: dict[str, Any] = {}
    for key in ("physics", "graphics", "static"):
        st = states[key]
        raw: bytes = st["raw"]
        parsed = struct_to_dict(st["struct"])

        # Keep graphics JSON compact: trim unused trailing 60-car coordinate slots
        if key == "graphics" and parsed is not None:
            active_n = parsed.get("activeCars", 0)
            keep_n = max(1, min(int(active_n) if isinstance(active_n, int) else 1, 10))
            parsed["carCoordinates_active_sample"] = parsed["carCoordinates"][:keep_n]
            parsed["carID_active_sample"] = parsed["carID"][:keep_n]
            del parsed["carCoordinates"]
            del parsed["carID"]

        populated_end = min(
            SNAPSHOT_HEX_CAP,
            ((st["populated_bytes"] + 15) // 16) * 16 if st["populated_bytes"] > 0 else 0,
        )
        full_hex = raw[:populated_end].hex() if populated_end > 0 else ""

        diffs = diff_raw_words(prev_raws.get(key, b""), raw, max_entries=80)
        for d in diffs:
            d["baseline_field"] = field_name_for_offset(key, d["offset"])

        maps_payload[key] = {
            "map_name": st["map_name"],
            "active": st["active"],
            "live": st["live"],
            "region_size": st["region_size"],
            "struct_size": st["struct_size"],
            "last_nonzero_offset": st["last_nonzero_offset"],
            "populated_bytes": st["populated_bytes"],
            "truncated": st["truncated"],
            "packet_id": st["packet_id"],
            "parsed": parsed,
            "trailing_nonzero_words": st["trailing_nonzero"],
            "diff_from_prev_snapshot": diffs,
            "full_populated_hex_len": populated_end,
            "full_populated_hex": full_hex,
        }

    record = {
        "timestamp_utc": datetime.now(timezone.utc).isoformat(),
        "label": label,
        "trigger": trigger,
        "coords_probe": coords,
        "bonus_maps_found": bonus_maps,
        "maps": maps_payload,
    }

    with out_path.open("a", encoding="utf-8") as fh:
        fh.write(json.dumps(record, ensure_ascii=False) + "\n")
        fh.flush()

    return record


# ============================================================================
# Console renderer
# ============================================================================
def render_frame(
    states: dict[str, dict[str, Any]],
    bonus_maps: list[dict[str, Any]],
    snapshot_count: int,
    last_event: str,
    diff_baselines: dict[str, bytes] | None,
    hz: float,
) -> str:
    lines: list[str] = []
    now_str = datetime.now().strftime("%H:%M:%S.%f")[:-3]
    lines.append("=" * 88)
    lines.append(
        f" EIFELRP — Phase 0 Shared-Memory Inspector (Read-Only) | {now_str} | {hz:.0f} Hz"
    )
    lines.append(
        " Keys: [F8] Global Snapshot | [Enter] Labeled Snapshot | [d] Byte-Diff Watch | [q] Quit"
    )
    lines.append("=" * 88)

    # 1. Map probe table
    lines.append("[1] SHARED-MEMORY MAP STATUS (probing Local\\acevo_pmf_* and Local\\acpmf_*)")
    for key in ("physics", "graphics", "static"):
        st = states[key]
        status_tag = "ACTIVE  " if st["active"] else "INACTIVE"
        live_tag = "LIVE " if st["live"] else ("STALE" if st["active"] else "---  ")
        pkt = str(st["packet_id"]) if st["packet_id"] is not None else "n/a"
        trail_cnt = len(st["trailing_nonzero"])
        err_str = f" ERR={st['last_error']}" if st.get("last_error") else ""
        lines.append(
            f"  {st['map_name']:<25} {status_tag} {live_tag} | "
            f"Reg={st['region_size']:>6}B | Base={st['struct_size']:>4}B | "
            f"LastNZ={st['last_nonzero_offset']:>5} | Pkt={pkt:<7} | Trail={trail_cnt}{err_str}"
        )
    if bonus_maps:
        bonus_str = ", ".join(f"{b['map_name']}({b['region_size']}B)" for b in bonus_maps)
        lines.append(f"  Bonus maps found: {bonus_str}")

    phys = states["physics"]["struct"]
    gfx = states["graphics"]["struct"]
    stat = states["static"]["struct"]

    if not any(states[k]["active"] for k in ("physics", "graphics", "static")):
        lines.append("")
        lines.append("  Waiting for Assetto Corsa EVO shared memory...")
        lines.append("  Launch ACE 0.10 and load into Eifel Free Roam (auto-connects when ready).")
        lines.append("")
        lines.append(f"Snapshots saved: {snapshot_count} | Last: {last_event}")
        return "\n".join(lines)

    # 2. Session & Static Info
    lines.append("-" * 88)
    lines.append("[2] SESSION & VEHICLE (Static + Graphics baseline)")
    if stat is not None:
        car_model = clean_str(stat.carModel) or "<empty>"
        track = clean_str(stat.track) or "<empty>"
        track_cfg = clean_str(stat.trackConfiguration) or "<empty>"
        skin = clean_str(stat.carSkin) or "<empty>"
        sm_ver = clean_str(stat.smVersion) or "?"
        ac_ver = clean_str(stat.acVersion) or "?"
        lines.append(
            f"  Car: {car_model:<26} | Track: {track} (cfg: {track_cfg})"
        )
        lines.append(
            f"  Skin: {skin:<20} | smVer={sm_ver} acVer={ac_ver} | "
            f"maxRPM={stat.maxRpm} maxFuel={fmt_float(stat.maxFuel, decimals=1)}L online={stat.isOnline}"
        )
    else:
        lines.append("  Static map inactive.")

    if gfx is not None:
        st_lbl = AC_STATUS_LABELS.get(gfx.status, f"UNKNOWN({gfx.status})")
        ses_lbl = AC_SESSION_LABELS.get(gfx.session, f"UNKNOWN({gfx.session})")
        flg_lbl = AC_FLAG_LABELS.get(gfx.flag, f"UNKNOWN({gfx.flag})")
        lines.append(
            f"  Status={gfx.status}({st_lbl}) | Session={gfx.session}({ses_lbl}) | "
            f"Flag={gfx.flag}({flg_lbl}) | ActiveCars={gfx.activeCars} PlayerID={gfx.playerCarID}"
        )
        lines.append(
            f"  InPit={gfx.isInPit} PitLane={gfx.isInPitLane} SetupMenu={gfx.isSetupMenuVisible} | "
            f"Clock={fmt_float(gfx.Clock, decimals=1)}s | Dist={fmt_float(gfx.distanceTraveled, decimals=1)}m | "
            f"NormPos={fmt_float(gfx.normalizedCarPosition, decimals=4)}"
        )
    else:
        lines.append("  Graphics map inactive.")

    # 3. Driving Telemetry
    lines.append("-" * 88)
    lines.append("[3] DRIVING TELEMETRY (Physics baseline)")
    if phys is not None:
        max_rpm = phys.currentMaxRpm or (stat.maxRpm if stat is not None else 0)
        lines.append(
            f"  Speed={fmt_float(phys.speedKmh, 6, 1)} km/h | RPM={phys.rpms:>5}/{max_rpm:<5} | "
            f"Gear={gear_label(phys.gear):<3} | Gas={fmt_float(phys.gas, 4, 2)} "
            f"Brake={fmt_float(phys.brake, 4, 2)} Clutch={fmt_float(phys.clutch, 4, 2)} "
            f"Steer={fmt_float(phys.steerAngle, 5, 2)}"
        )
        lines.append(
            f"  Handbrake: <not in AC1/ACC baseline — press [d] or F8 while pulling handbrake to locate>"
        )
        lines.append(
            f"  Fuel={fmt_float(phys.fuel, 6, 2)}L | Ign={phys.ignitionOn} Start={phys.starterEngineOn} "
            f"EngRun={phys.isEngineRunning} | PitLim={phys.pitLimiterOn} "
            f"TC={fmt_float(phys.tc, decimals=2)} ABS={fmt_float(phys.abs, decimals=2)} AI={phys.isAIControlled}"
        )
        lines.append(
            f"  AccG (X,Y,Z)=({fmt_float(phys.accG[0], 6, 2)}, {fmt_float(phys.accG[1], 6, 2)}, {fmt_float(phys.accG[2], 6, 2)}) | "
            f"Hdg={fmt_float(phys.heading, 6, 3)} Pitch={fmt_float(phys.pitch, 6, 3)} Roll={fmt_float(phys.roll, 6, 3)}"
        )
        lines.append(
            f"  Vel  (X,Y,Z)=({fmt_float(phys.velocity[0], 6, 2)}, {fmt_float(phys.velocity[1], 6, 2)}, {fmt_float(phys.velocity[2], 6, 2)}) | "
            f"LocalVel=({fmt_float(phys.localVelocity[0], 5, 1)}, {fmt_float(phys.localVelocity[1], 5, 1)}, {fmt_float(phys.localVelocity[2], 5, 1)})"
        )
        dmg = ", ".join(fmt_float(phys.carDamage[i], decimals=1) for i in range(5))
        susp = ", ".join(fmt_float(phys.suspensionDamage[i], decimals=2) for i in range(4))
        wear = ", ".join(fmt_float(phys.tyreWear[i], decimals=1) for i in range(4))
        tcore = ", ".join(fmt_float(phys.tyreCoreTemperature[i], decimals=1) for i in range(4))
        lines.append(f"  Damage[5]=[{dmg}] | SuspDmg[4]=[{susp}]")
        lines.append(f"  TyreWear[4]=[{wear}] | TyreCoreTemp[4]=[{tcore}]")
    else:
        lines.append("  Physics map inactive.")

    # 4. World Coordinates & Camera / Player-State Flags
    lines.append("-" * 88)
    lines.append("[4] WORLD COORDINATES & CAMERA / PLAYER-STATE PROBE")
    coords = extract_player_coords(states["graphics"], states["physics"])

    def _fmt_xyz(vec: list[float | None] | None) -> str:
        if not vec:
            return "n/a"
        return f"({fmt_float(vec[0], 9, 2)}, {fmt_float(vec[1], 8, 2)}, {fmt_float(vec[2], 9, 2)})"

    lines.append(
        f"  ACC carCoords[player={coords['acc_player_idx']}]: {_fmt_xyz(coords['acc_player_xyz'])}"
    )
    lines.append(
        f"  TyreContact Avg (Phys) : {_fmt_xyz(coords['tyre_contact_avg_xyz'])}  (cross-check for world axes/Walk Cam)"
    )
    lines.append(
        f"  AC1 raw@252 (Gfx check): {_fmt_xyz(coords['ac1_offset252_xyz'])}"
    )
    if gfx is not None:
        lines.append(
            f"  DisplayIdx=(main:{gfx.mainDisplayIndex}, sec:{gfx.secondaryDisplayIndex}) | "
            f"Lights={gfx.lightsStage} Blinkers=(L:{gfx.directionLightsLeft}, R:{gfx.directionLightsRight}) | "
            f"Rain={gfx.rainIntensity} Grip={gfx.trackGripStatus}"
        )

    # 5. Trailing / Unknown Bytes & Live Diff Watch
    lines.append("-" * 88)
    lines.append("[5] TRAILING / UNMAPPED BYTES & LIVE DIFF WATCH")
    any_trail = False
    for key in ("physics", "graphics", "static"):
        tr = states[key]["trailing_nonzero"]
        if tr:
            any_trail = True
            sample = ", ".join(
                f"@{w['offset']}(i={w['int32']}/f={fmt_float(w['float32'], decimals=2)})"
                for w in tr[:5]
            )
            lines.append(f"  {key} > {states[key]['struct_size']}B ({len(tr)} words): {sample}")
    if not any_trail:
        lines.append("  No non-zero trailing bytes detected past baseline struct sizes.")

    if diff_baselines is not None:
        lines.append("  [DIFF WATCH ACTIVE — press 'd' to reset baseline or 'x' to stop]")
        shown = 0
        for key in ("physics", "graphics", "static"):
            diffs = diff_raw_words(diff_baselines.get(key, b""), states[key]["raw"], max_entries=12)
            # Filter noisy packetId/clock/high-freq physics ticks only if too many
            interesting = [
                d
                for d in diffs
                if field_name_for_offset(key, d["offset"]) not in ("packetId",)
            ]
            if interesting:
                items = ", ".join(
                    f"@{d['offset']}[{field_name_for_offset(key, d['offset'])}]:{d['old_i32']}->{d['new_i32']}(f:{fmt_float(d['new_f32'], decimals=2)})"
                    for d in interesting[:4]
                )
                lines.append(f"    {key}: {items}")
                shown += 1
        if shown == 0:
            lines.append("    No byte changes from baseline yet (pull handbrake / toggle Walk Cam / pause).")

    lines.append("=" * 88)
    lines.append(f" Snapshots saved: {snapshot_count} | Last: {last_event}")
    return "\n".join(lines)


# ============================================================================
# Main loop
# ============================================================================
def parse_args() -> argparse.Namespace:
    default_out = Path(__file__).resolve().parent.parent / "data" / "phase0_snapshots.jsonl"
    parser = argparse.ArgumentParser(
        description="EifelRP Phase 0 — Read-only Windows shared-memory telemetry probe for ACE 0.10."
    )
    parser.add_argument(
        "--hz",
        type=float,
        default=8.0,
        help="Console refresh rate in Hz (default: 8.0, clamped to 1..20).",
    )
    parser.add_argument(
        "--output",
        type=Path,
        default=default_out,
        help=f"JSONL snapshot output path (default: {default_out}).",
    )
    parser.add_argument(
        "--once",
        action="store_true",
        help="Probe once, print a single readout, and exit (useful for smoke-testing).",
    )
    parser.add_argument(
        "--no-beep",
        action="store_true",
        help="Disable the short confirmation beep when F8 saves a snapshot.",
    )
    return parser.parse_args()


def main() -> int:
    args = parse_args()
    hz = max(1.0, min(20.0, float(args.hz)))
    period = 1.0 / hz
    use_ansi = enable_ansi_console()

    channels = {
        key: SharedMemoryChannel(key, names, struct_cls)
        for key, (names, struct_cls) in STANDARD_MAP_CANDIDATES.items()
    }

    snapshot_count = 0
    last_event = f"Ready -> {args.output}"
    prev_snapshot_raws: dict[str, bytes] = {}
    diff_baselines: dict[str, bytes] | None = None
    f8_was_down = False
    last_f8_snap_ts = 0.0
    last_bonus_probe = 0.0
    bonus_maps: list[dict[str, Any]] = []

    # Clear any stale latched F8 press from before launch
    user32.GetAsyncKeyState(VK_F8)

    def _trigger_f8_snapshot(now_ts: float) -> None:
        nonlocal snapshot_count, prev_snapshot_raws, last_event, last_f8_snap_ts
        fresh_states = {k: ch.read_state(now_ts) for k, ch in channels.items()}
        snapshot_count += 1
        label = f"f8_snap_{snapshot_count:03d}"
        write_snapshot(
            args.output, label, "global_f8", fresh_states, bonus_maps, prev_snapshot_raws
        )
        prev_snapshot_raws = {k: fresh_states[k]["raw"] for k in fresh_states}
        last_f8_snap_ts = now_ts
        last_event = f"Saved [{label}] via F8 -> {args.output.name}"
        if not args.no_beep:
            try:
                winsound.Beep(1046, 65)
            except RuntimeError:
                pass

    def _poll_f8(now_ts: float) -> bool:
        nonlocal f8_was_down
        state = user32.GetAsyncKeyState(VK_F8)
        is_down = bool(state & 0x8000)
        was_pressed = bool(state & 0x0001)
        fired = False
        if ((is_down and not f8_was_down) or was_pressed) and (now_ts - last_f8_snap_ts) >= 0.35:
            _trigger_f8_snapshot(now_ts)
            fired = True
        f8_was_down = is_down
        return fired

    try:
        if args.once:
            now = time.monotonic()
            states = {k: ch.read_state(now) for k, ch in channels.items()}
            bonus_maps = probe_bonus_maps()
            print(render_frame(states, bonus_maps, snapshot_count, last_event, None, hz))
            return 0

        if use_ansi:
            sys.stdout.write("\x1b[2J\x1b[H")
            sys.stdout.flush()

        while True:
            loop_start = time.monotonic()

            if loop_start - last_bonus_probe > 5.0:
                bonus_maps = probe_bonus_maps()
                last_bonus_probe = loop_start

            states = {k: ch.read_state(loop_start) for k, ch in channels.items()}

            # Global F8 hotkey (catches even quick taps via latched bit + 15ms sub-polling)
            _poll_f8(loop_start)

            # Non-blocking console key handling
            if msvcrt.kbhit():
                ch_key = msvcrt.getwch()
                if ch_key in ("\x00", "\xe0"):
                    # Consume extended key scan code (arrows, F-keys)
                    if msvcrt.kbhit():
                        msvcrt.getwch()
                    continue
                if ch_key in ("q", "Q", "\x03"):
                    break
                elif ch_key in ("\r", "\n", "l", "L"):
                    # Prompt for a custom label
                    sys.stdout.write("\nEnter snapshot label (empty = 'manual'): ")
                    sys.stdout.flush()
                    try:
                        user_label = input().strip()
                    except EOFError:
                        user_label = ""
                    snapshot_count += 1
                    label = user_label or f"manual_{snapshot_count:03d}"
                    # Re-read fresh frame right when saving
                    fresh_now = time.monotonic()
                    fresh_states = {k: c.read_state(fresh_now) for k, c in channels.items()}
                    write_snapshot(
                        args.output, label, "console_enter", fresh_states, bonus_maps, prev_snapshot_raws
                    )
                    prev_snapshot_raws = {k: fresh_states[k]["raw"] for k in fresh_states}
                    last_event = f"Saved [{label}] -> {args.output.name}"
                    if use_ansi:
                        sys.stdout.write("\x1b[2J\x1b[H")
                        sys.stdout.flush()
                elif ch_key in ("d", "D"):
                    diff_baselines = {k: states[k]["raw"] for k in states}
                    last_event = "Captured byte-diff baseline (watching live changes)"
                elif ch_key in ("x", "X"):
                    diff_baselines = None
                    last_event = "Stopped byte-diff watch"

            frame = render_frame(
                states, bonus_maps, snapshot_count, last_event, diff_baselines, hz
            )
            if use_ansi:
                # Pad lines to clear leftover characters without full-screen flicker
                padded = "\n".join(line + "\x1b[K" for line in frame.splitlines())
                sys.stdout.write("\x1b[H" + padded + "\x1b[J")
                sys.stdout.flush()
            else:
                os.system("cls")
                print(frame, flush=True)

            # Sub-sleep in 15ms slices so quick F8 taps are never missed
            deadline = loop_start + period
            while True:
                now_ts = time.monotonic()
                if now_ts >= deadline:
                    break
                if _poll_f8(now_ts):
                    break
                if msvcrt.kbhit():
                    break
                time.sleep(min(0.015, deadline - now_ts))

    except KeyboardInterrupt:
        pass
    finally:
        for ch in channels.values():
            ch.close()
        print(f"\nExited cleanly. Total snapshots saved: {snapshot_count} ({args.output})")

    return 0


if __name__ == "__main__":
    raise SystemExit(main())
