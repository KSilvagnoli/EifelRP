#!/usr/bin/env python3
"""
EifelRP — Phase 0 Read-Only Game Directory Recon
==================================================
Strictly read-only inspector for Assetto Corsa EVO 0.10 installation and
user config folders. Never modifies, creates, or deletes any game files.

Outputs a compact recon report to data/phase0_file_report.txt covering:
  1. Top-level folder structure & file counts/sizes
  2. File extension breakdown & archive header inspection (loose vs packed)
  3. Car ID lists, track/Eifel/Free Roam metadata, and 2D map/tile images
  4. 0.10 Player Radio folder/config structure (install dir + ACE user dirs)
"""

from __future__ import annotations

import argparse
from collections import defaultdict
from datetime import datetime, timezone
import json
import os
from pathlib import Path
import sys
from typing import Any

DEFAULT_GAME_DIR = Path(
    r"C:\Program Files (x86)\Steam\steamapps\common\Assetto Corsa EVO"
)

TEXT_EXTENSIONS = {
    ".json",
    ".ini",
    ".cfg",
    ".xml",
    ".txt",
    ".csv",
    ".tsv",
    ".yaml",
    ".yml",
    ".toml",
    ".m3u",
    ".m3u8",
    ".pls",
    ".manifest",
    ".list",
}

IMAGE_EXTENSIONS = {
    ".png",
    ".jpg",
    ".jpeg",
    ".webp",
    ".dds",
    ".tga",
    ".bmp",
    ".svg",
    ".ktx",
    ".ktx2",
    ".tif",
    ".tiff",
}

ARCHIVE_EXTENSIONS = {
    ".kunos",
    ".pak",
    ".bin",
    ".arc",
    ".vfs",
    ".dat",
    ".bundle",
    ".ucas",
    ".utoc",
    ".bank",
    ".pck",
    ".zip",
    ".7z",
    ".wad",
}

CAR_KEYWORDS = ("car", "cars", "vehicle", "vehicles", "garage", "showroom", "dealer")
TRACK_EIFEL_KEYWORDS = (
    "eifel",
    "nordschleife",
    "nurburgring",
    "freeroam",
    "free_roam",
    "openworld",
    "open_world",
    "track",
    "tracks",
    "circuit",
    "poi",
    "blitzer",
    "speedtrap",
    "village",
)
MAP_IMAGE_KEYWORDS = (
    "map",
    "minimap",
    "radar",
    "tile",
    "tiles",
    "overview",
    "atlas",
    "satellite",
    "eifel",
    "nordschleife",
    "nurburgring",
)
RADIO_KEYWORDS = (
    "radio",
    "station",
    "stations",
    "playlist",
    "playlists",
    "stream",
    "streams",
    "podcast",
    "music",
    "audio",
    "fmod",
    "wwise",
    ".m3u",
    ".m3u8",
    ".pls",
    ".bank",
)


def fmt_size(num_bytes: int) -> str:
    size = float(num_bytes)
    for unit in ("B", "KB", "MB", "GB", "TB"):
        if size < 1024.0 or unit == "TB":
            return f"{size:.2f} {unit}" if unit != "B" else f"{int(size)} B"
        size /= 1024.0
    return f"{num_bytes} B"


def read_magic_header(path: Path, nbytes: int = 16) -> str:
    try:
        with path.open("rb") as fh:
            data = fh.read(nbytes)
        hex_part = data.hex(" ")
        ascii_part = "".join(chr(b) if 32 <= b <= 126 else "." for b in data)
        return f"hex=[{hex_part}] ascii=[{ascii_part}]"
    except OSError as exc:
        return f"<unreadable: {exc}>"


def preview_text_file(path: Path, max_bytes: int = 131072, max_lines: int = 16) -> list[str]:
    """Read-only preview of a small structured/text file."""
    try:
        size = path.stat().st_size
        if size == 0:
            return ["    <empty file>"]
        if size > max_bytes:
            return [f"    <skipped preview: {fmt_size(size)} > {fmt_size(max_bytes)}>"]

        raw = path.read_bytes()
        # Reject likely binary files
        if b"\x00" in raw[:512]:
            return ["    <binary content detected; preview skipped>"]

        text = raw.decode("utf-8", errors="replace")
        if path.suffix.lower() == ".json":
            try:
                parsed = json.loads(text)
                if isinstance(parsed, dict):
                    keys = list(parsed.keys())
                    summary = f"    JSON object ({len(keys)} top-level keys): {keys[:20]}"
                    out = [summary]
                    for k in keys[:6]:
                        v = parsed[k]
                        if isinstance(v, list):
                            sample = v[:3]
                            out.append(f"      - {k}: list[{len(v)}] sample={repr(sample)[:140]}")
                        elif isinstance(v, dict):
                            out.append(f"      - {k}: dict[{len(v)}] keys={list(v.keys())[:10]}")
                        else:
                            out.append(f"      - {k}: {repr(v)[:140]}")
                    return out
                elif isinstance(parsed, list):
                    sample = repr(parsed[:3])[:180]
                    return [f"    JSON array (len={len(parsed)}): sample={sample}"]
            except json.JSONDecodeError:
                pass

        lines = text.splitlines()
        out = [f"    {line[:160]}" for line in lines[:max_lines]]
        if len(lines) > max_lines:
            out.append(f"    ... ({len(lines) - max_lines} more lines)")
        return out
    except OSError as exc:
        return [f"    <read error: {exc}>"]


def matches_any(text: str, keywords: tuple[str, ...]) -> bool:
    low = text.lower()
    return any(kw in low for kw in keywords)


def scan_game_directory(game_dir: Path) -> dict[str, Any]:
    total_files = 0
    total_dirs = 0
    total_bytes = 0

    top_files: list[tuple[str, int]] = []
    top_dirs: dict[str, dict[str, Any]] = {}
    ext_stats: dict[str, dict[str, Any]] = defaultdict(
        lambda: {"count": 0, "bytes": 0, "sample": ""}
    )

    archives: list[tuple[str, int, Path]] = []
    car_hits: list[tuple[str, int, Path]] = []
    track_eifel_hits: list[tuple[str, int, Path]] = []
    map_image_hits: list[tuple[str, int, Path]] = []
    radio_hits: list[tuple[str, int, Path]] = []
    radio_dirs: list[str] = []
    walk_errors: list[str] = []

    def _on_error(err: OSError) -> None:
        walk_errors.append(str(err))

    # Immediate top-level inspection
    try:
        for entry in sorted(game_dir.iterdir(), key=lambda p: p.name.lower()):
            try:
                if entry.is_dir():
                    sub_preview = []
                    try:
                        sub_preview = sorted(
                            [c.name for c in entry.iterdir() if c.is_dir()],
                            key=str.lower,
                        )[:8]
                    except OSError:
                        pass
                    top_dirs[entry.name] = {
                        "files": 0,
                        "dirs": 0,
                        "bytes": 0,
                        "subfolders_sample": sub_preview,
                    }
                elif entry.is_file():
                    top_files.append((entry.name, entry.stat().st_size))
            except OSError as exc:
                walk_errors.append(f"{entry}: {exc}")
    except OSError as exc:
        walk_errors.append(f"{game_dir}: {exc}")

    # Full read-only recursive walk
    for root, dirnames, filenames in os.walk(game_dir, onerror=_on_error):
        root_path = Path(root)
        rel_root = root_path.relative_to(game_dir)
        top_key = rel_root.parts[0] if rel_root.parts else None

        total_dirs += len(dirnames)
        if top_key and top_key in top_dirs:
            top_dirs[top_key]["dirs"] += len(dirnames)

        for dname in dirnames:
            rel_d = str(rel_root / dname) if rel_root.parts else dname
            if matches_any(rel_d, RADIO_KEYWORDS):
                radio_dirs.append(rel_d)

        for fname in filenames:
            fpath = root_path / fname
            rel_str = str(rel_root / fname) if rel_root.parts else fname
            try:
                fsize = fpath.stat().st_size
            except OSError as exc:
                walk_errors.append(f"{fpath}: {exc}")
                continue

            total_files += 1
            total_bytes += fsize
            if top_key and top_key in top_dirs:
                top_dirs[top_key]["files"] += 1
                top_dirs[top_key]["bytes"] += fsize

            ext = fpath.suffix.lower() or "<no_ext>"
            st = ext_stats[ext]
            st["count"] += 1
            st["bytes"] += fsize
            if not st["sample"]:
                st["sample"] = rel_str

            # Archive candidates (known archive ext or large opaque file >= 50 MB)
            if ext in ARCHIVE_EXTENSIONS or fsize >= 50 * 1024 * 1024:
                archives.append((rel_str, fsize, fpath))

            # Category matches
            if matches_any(rel_str, CAR_KEYWORDS) and (
                ext in TEXT_EXTENSIONS or ext in (".db", ".sqlite", ".sqlite3", ".bin", ".kunos")
            ):
                car_hits.append((rel_str, fsize, fpath))

            if matches_any(rel_str, TRACK_EIFEL_KEYWORDS):
                track_eifel_hits.append((rel_str, fsize, fpath))

            if ext in IMAGE_EXTENSIONS and matches_any(rel_str, MAP_IMAGE_KEYWORDS):
                map_image_hits.append((rel_str, fsize, fpath))

            if matches_any(rel_str, RADIO_KEYWORDS):
                radio_hits.append((rel_str, fsize, fpath))

    return {
        "total_files": total_files,
        "total_dirs": total_dirs,
        "total_bytes": total_bytes,
        "top_files": top_files,
        "top_dirs": top_dirs,
        "ext_stats": dict(ext_stats),
        "archives": sorted(archives, key=lambda x: x[1], reverse=True),
        "car_hits": sorted(car_hits, key=lambda x: x[0].lower()),
        "track_eifel_hits": sorted(track_eifel_hits, key=lambda x: x[0].lower()),
        "map_image_hits": sorted(map_image_hits, key=lambda x: x[0].lower()),
        "radio_dirs": sorted(set(radio_dirs), key=str.lower),
        "radio_hits": sorted(radio_hits, key=lambda x: x[0].lower()),
        "walk_errors": walk_errors,
    }


def discover_user_ace_dirs() -> list[Path]:
    """Locate standard Windows ACE user config/save directories (read-only)."""
    candidates: list[Path] = []
    home = Path.home()
    env_local = os.environ.get("LOCALAPPDATA")
    env_roam = os.environ.get("APPDATA")

    raw_paths = [
        home / "Documents" / "ACE",
        home / "OneDrive" / "Documents" / "ACE",
        home / "Saved Games" / "ACE",
        home / "Documents" / "Assetto Corsa EVO",
        home / "Saved Games" / "Assetto Corsa EVO",
    ]
    if env_local:
        raw_paths.extend([Path(env_local) / "ACE", Path(env_local) / "Assetto Corsa EVO"])
    if env_roam:
        raw_paths.extend([Path(env_roam) / "ACE", Path(env_roam) / "Assetto Corsa EVO"])

    seen: set[Path] = set()
    for p in raw_paths:
        try:
            resolved = p.resolve()
        except OSError:
            continue
        if resolved not in seen and resolved.is_dir():
            seen.add(resolved)
            candidates.append(resolved)
    return candidates


def scan_user_ace_dir(user_dir: Path) -> dict[str, Any]:
    """Compact read-only scan of an ACE user directory (skipping huge MoTeC logs)."""
    top_entries: list[str] = []
    config_files: list[tuple[str, int, Path]] = []
    radio_files: list[tuple[str, int, Path]] = []
    radio_dirs: list[str] = []
    motec_skipped = 0

    for entry in sorted(user_dir.iterdir(), key=lambda p: p.name.lower()):
        kind = "DIR " if entry.is_dir() else "FILE"
        size_str = "" if entry.is_dir() else f" ({fmt_size(entry.stat().st_size)})"
        top_entries.append(f"{kind} {entry.name}{size_str}")

    for root, dirnames, filenames in os.walk(user_dir):
        root_path = Path(root)
        rel_root = root_path.relative_to(user_dir)

        # Skip walking deep into MoTeC telemetry log dumps
        if rel_root.parts and rel_root.parts[0].lower() == "motec":
            motec_skipped += len(filenames)
            continue

        for dname in dirnames:
            rel_d = str(rel_root / dname) if rel_root.parts else dname
            if matches_any(rel_d, RADIO_KEYWORDS):
                radio_dirs.append(rel_d)

        for fname in filenames:
            fpath = root_path / fname
            rel_str = str(rel_root / fname) if rel_root.parts else fname
            ext = fpath.suffix.lower()
            try:
                fsize = fpath.stat().st_size
            except OSError:
                continue

            if matches_any(rel_str, RADIO_KEYWORDS):
                radio_files.append((rel_str, fsize, fpath))
            elif ext in TEXT_EXTENSIONS:
                config_files.append((rel_str, fsize, fpath))

    return {
        "path": user_dir,
        "top_entries": top_entries,
        "config_files": sorted(config_files, key=lambda x: x[0].lower()),
        "radio_dirs": sorted(set(radio_dirs), key=str.lower),
        "radio_files": sorted(radio_files, key=lambda x: x[0].lower()),
        "motec_skipped": motec_skipped,
    }


def format_report(
    game_dir: Path,
    game_scan: dict[str, Any] | None,
    user_scans: list[dict[str, Any]],
) -> str:
    lines: list[str] = []
    now_utc = datetime.now(timezone.utc).isoformat()
    lines.append("=" * 84)
    lines.append("EIFELRP — PHASE 0 READ-ONLY GAME DIRECTORY RECON REPORT")
    lines.append(f"Generated (UTC): {now_utc}")
    lines.append(f"Target Game Dir: {game_dir}")
    lines.append("=" * 84)

    if game_scan is None:
        lines.append("")
        lines.append("[ERROR] Target Assetto Corsa EVO directory was not found.")
        lines.append("Pass your Steam install path explicitly, e.g.:")
        lines.append(
            '  python tools\\phase0_file_scan.py "D:\\SteamLibrary\\steamapps\\common\\Assetto Corsa EVO"'
        )
    else:
        # 1. Top-level overview
        lines.append("")
        lines.append("[1] TOP-LEVEL STRUCTURE & SUMMARY")
        lines.append(
            f"  Total files: {game_scan['total_files']:,} | "
            f"Total folders: {game_scan['total_dirs']:,} | "
            f"Total size: {fmt_size(game_scan['total_bytes'])}"
        )
        lines.append("  Top-level files:")
        for name, sz in game_scan["top_files"][:30]:
            lines.append(f"    - {name:<42} {fmt_size(sz):>12}")
        if len(game_scan["top_files"]) > 30:
            lines.append(f"    ... ({len(game_scan['top_files']) - 30} more top-level files)")

        lines.append("  Top-level folders:")
        for dname, info in sorted(game_scan["top_dirs"].items(), key=lambda x: x[0].lower()):
            subs = ", ".join(info["subfolders_sample"])
            sub_txt = f" | subdirs: [{subs}]" if subs else ""
            lines.append(
                f"    - {dname + '/':<28} files={info['files']:>6,}  "
                f"size={fmt_size(info['bytes']):>11}{sub_txt}"
            )

        # 2. Extensions & Archive inspection
        lines.append("")
        lines.append("[2] FILE EXTENSIONS (TOP 25 BY SIZE) & ARCHIVE CHECK")
        by_size = sorted(
            game_scan["ext_stats"].items(), key=lambda kv: kv[1]["bytes"], reverse=True
        )
        for ext, st in by_size[:25]:
            lines.append(
                f"  {ext:<14} count={st['count']:>6,}  size={fmt_size(st['bytes']):>11}  "
                f"sample={st['sample']}"
            )

        archives = game_scan["archives"]
        lines.append("")
        lines.append(f"  Largest archive / packed candidates ({len(archives)} total, showing top 12):")
        if not archives:
            lines.append("    None detected (assets may be loose or use uncommon extensions).")
        else:
            for rel, sz, fpath in archives[:12]:
                magic = read_magic_header(fpath, 16)
                lines.append(f"    - {rel} ({fmt_size(sz)})")
                lines.append(f"        {magic}")

        # 3. Cars, Tracks / Eifel, and 2D Map / Tile Images
        lines.append("")
        lines.append("[3] CARS, TRACK / EIFEL METADATA & 2D MAP / TILE IMAGES")

        def _dump_hits(title: str, hits: list[tuple[str, int, Path]], limit: int = 35) -> None:
            lines.append(f"  -- {title} ({len(hits)} matches, showing up to {limit}) --")
            if not hits:
                lines.append("    <none found by filename/path>")
                return
            for rel, sz, _fp in hits[:limit]:
                lines.append(f"    - {rel} ({fmt_size(sz)})")
            if len(hits) > limit:
                lines.append(f"    ... ({len(hits) - limit} more matches)")

        _dump_hits("Car Metadata / Lists", game_scan["car_hits"], limit=35)
        _dump_hits("Track / Eifel / Free Roam Files", game_scan["track_eifel_hits"], limit=45)
        _dump_hits("2D Map / Minimap / Radar / Tile Images", game_scan["map_image_hits"], limit=40)

        # Preview readable text/JSON/INI metadata files from car + track/eifel hits
        preview_candidates: list[tuple[str, int, Path]] = []
        seen_rel: set[str] = set()
        for bucket in (game_scan["track_eifel_hits"], game_scan["car_hits"]):
            for rel, sz, fp in bucket:
                if rel not in seen_rel and fp.suffix.lower() in TEXT_EXTENSIONS:
                    seen_rel.add(rel)
                    preview_candidates.append((rel, sz, fp))
        lines.append("")
        lines.append(
            f"  -- Readable Car/Track/Eifel Config Previews ({len(preview_candidates)} found, showing up to 10) --"
        )
        if not preview_candidates:
            lines.append("    <no loose readable text/JSON/INI metadata files found>")
        else:
            for rel, sz, fp in preview_candidates[:10]:
                lines.append(f"  * {rel} ({fmt_size(sz)}):")
                lines.extend(preview_text_file(fp))

        # 4. Radio in install dir
        lines.append("")
        lines.append("[4] 0.10 PLAYER RADIO RECON (INSTALL DIRECTORY)")
        if game_scan["radio_dirs"]:
            lines.append(f"  Matching folders ({len(game_scan['radio_dirs'])}):")
            for rd in game_scan["radio_dirs"][:25]:
                lines.append(f"    - {rd}/")
        else:
            lines.append("  Matching folders: <none>")

        _dump_hits("Radio / Audio / Playlist Files in Install Dir", game_scan["radio_hits"], limit=35)
        radio_text = [
            (r, s, p) for (r, s, p) in game_scan["radio_hits"] if p.suffix.lower() in TEXT_EXTENSIONS
        ]
        if radio_text:
            lines.append("  -- Readable Radio Config Previews (Install Dir) --")
            for rel, sz, fp in radio_text[:8]:
                lines.append(f"  * {rel} ({fmt_size(sz)}):")
                lines.extend(preview_text_file(fp))

        if game_scan["walk_errors"]:
            lines.append("")
            lines.append(f"  Walk warnings/errors ({len(game_scan['walk_errors'])}):")
            for err in game_scan["walk_errors"][:10]:
                lines.append(f"    - {err}")

    # 5. User ACE directories (Documents / Saved Games / AppData)
    lines.append("")
    lines.append("[5] ACE USER / CONFIG DIRECTORIES (RADIO & LOCAL SETTINGS RECON)")
    if not user_scans:
        lines.append("  No standard ACE user directories scanned or found.")
    else:
        for us in user_scans:
            lines.append(f"  >> {us['path']}")
            lines.append("     Top-level contents:")
            for entry in us["top_entries"][:25]:
                lines.append(f"       - {entry}")
            if us["motec_skipped"]:
                lines.append(f"       (Skipped {us['motec_skipped']:,} files inside MoTec/)")
            if us["radio_dirs"]:
                lines.append("     Radio-related folders:")
                for rd in us["radio_dirs"][:15]:
                    lines.append(f"       - {rd}/")
            if us["radio_files"]:
                lines.append("     Radio-related files:")
                for rel, sz, fp in us["radio_files"][:20]:
                    lines.append(f"       - {rel} ({fmt_size(sz)})")
                    if fp.suffix.lower() in TEXT_EXTENSIONS:
                        lines.extend("  " + ln for ln in preview_text_file(fp, max_lines=12))
            if us["config_files"]:
                lines.append(
                    f"     Other text/config files ({len(us['config_files'])}, showing up to 25):"
                )
                for rel, sz, _fp in us["config_files"][:25]:
                    lines.append(f"       - {rel} ({fmt_size(sz)})")

    lines.append("")
    lines.append("=" * 84)
    lines.append("END OF PHASE 0 FILE REPORT")
    lines.append("=" * 84)
    return "\n".join(lines) + "\n"


def parse_args() -> argparse.Namespace:
    default_out = Path(__file__).resolve().parent.parent / "data" / "phase0_file_report.txt"
    parser = argparse.ArgumentParser(
        description="EifelRP Phase 0 — Strictly read-only Assetto Corsa EVO directory scanner."
    )
    parser.add_argument(
        "game_dir",
        nargs="?",
        type=Path,
        default=DEFAULT_GAME_DIR,
        help=f"Assetto Corsa EVO install path (default: {DEFAULT_GAME_DIR}).",
    )
    parser.add_argument(
        "--output",
        type=Path,
        default=default_out,
        help=f"Report output file path (default: {default_out}).",
    )
    parser.add_argument(
        "--no-user-dirs",
        action="store_true",
        help="Skip read-only scan of Windows Documents/Saved Games/AppData ACE folders.",
    )
    return parser.parse_args()


def main() -> int:
    args = parse_args()
    game_dir: Path = args.game_dir
    out_path: Path = args.output

    print(f"[Phase 0 File Scan] Target game dir: {game_dir}")
    game_scan: dict[str, Any] | None = None
    if game_dir.is_dir():
        print("  Scanning install directory (read-only)...")
        game_scan = scan_game_directory(game_dir)
    else:
        print(f"  [!] Game directory not found: {game_dir}")

    user_scans: list[dict[str, Any]] = []
    if not args.no_user_dirs:
        user_dirs = discover_user_ace_dirs()
        for ud in user_dirs:
            print(f"  Scanning ACE user dir (read-only): {ud}")
            user_scans.append(scan_user_ace_dir(ud))

    report = format_report(game_dir, game_scan, user_scans)
    out_path.parent.mkdir(parents=True, exist_ok=True)
    out_path.write_text(report, encoding="utf-8")

    print(f"\nReport written to: {out_path}")
    if game_scan is not None:
        print(
            f"Summary: {game_scan['total_files']:,} files ({fmt_size(game_scan['total_bytes'])}), "
            f"{len(game_scan['archives'])} archive candidates, "
            f"{len(game_scan['track_eifel_hits'])} track/Eifel hits, "
            f"{len(game_scan['map_image_hits'])} map image hits, "
            f"{len(game_scan['radio_hits'])} install radio hits."
        )
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
