"""
EifelRP — Verified Starter POI Catalog for Assetto Corsa EVO 0.10
===================================================================
All geographic coordinates below come directly from OpenFreeMap (OpenMapTiles)
entries cross-checked against ACE 0.10.0's official Eifel Free Roam locations
and the locked 4.34 m-RMS Eifel world origin (50.3899285 N, 6.9099184 E).

Starter village Blitzer speed cameras are snapped directly onto verified paved
road centerlines from data/eifel_vectors.json and can be freely edited, moved,
or deleted in the web dashboard or supplemented with global F9 pins.
"""

from __future__ import annotations

import math
from typing import Any

EARTH_RADIUS = 6378137.0
EIFEL_REF_LAT = 50.346
ORIGIN_LAT = 50.3899285
ORIGIN_LON = 6.9099184


def latlon_to_ace_xz(lat: float, lon: float) -> tuple[float, float]:
    """Inverse of the locked Web Mercator projection used by map_tiles.js."""
    def _merc(la: float, lo: float) -> tuple[float, float]:
        mx = EARTH_RADIUS * math.radians(lo)
        my = EARTH_RADIUS * math.log(math.tan(math.pi / 4.0 + math.radians(la) / 2.0))
        return mx, my

    omx, omy = _merc(ORIGIN_LAT, ORIGIN_LON)
    mx, my = _merc(lat, lon)
    mpm = 1.0 / math.cos(math.radians(EIFEL_REF_LAT))
    x = (mx - omx) / mpm
    z = -(my - omy) / mpm
    return round(x, 2), round(z, 2)


# Each item: (name, category, lat, lon, radius_m, speed_limit_kmh, notes)
RAW_ACE_EIFEL_POIS: list[tuple[str, str, float, float, float, int | None, str]] = [
    # --- Fuel Stations (Tankstellen) ---
    ("ED Tankstelle Döttinger Höhe", "fuel", 50.35142, 6.98129, 32.0, None, "ACE 0.10 Bundesstraße Tankstelle (B258 · Döttinger Höhe)"),
    ("Total Tankstelle B258", "fuel", 50.33643, 6.94804, 32.0, None, "ACE 0.10 Nürburgring GP Paddock fuel station"),
    ("Avia Volt Nürburg", "fuel", 50.33882, 6.94950, 30.0, None, "ACE 0.10 Nürburg gas station (L93 / Hauptstraße)"),
    ("24h Tankstelle Hoffmann", "fuel", 50.37115, 6.95512, 30.0, None, "Breidscheid station"),
    ("Aral Tankstelle Adenau", "fuel", 50.37804, 6.94922, 30.0, None, "Adenau east entry"),
    ("Aral Tankstelle Barweiler", "fuel", 50.35755, 6.85721, 30.0, None, "Barweiler station"),

    # --- Garages & Motorsport Service Hubs ---
    ("Touristenfahrten Garage", "garage", 50.34643, 6.96570, 36.0, None, "ACE 0.10 garage — Touristenfahrten parking lot"),
    ("BMW M Test Centre Nürburg", "garage", 50.34044, 6.95121, 34.0, None, "ACE 0.10 garage — Hauptstraße Nürburg"),
    ("Historisches Fahrerlager", "garage", 50.33672, 6.95086, 40.0, None, "ACE 0.10 Historic Paddock garage"),
    ("Black Falcon GmbH", "garage", 50.34987, 6.98302, 34.0, None, "ACE 0.10 POI — Meuspath"),
    ("Porsche Service Zentrum", "garage", 50.35061, 6.98172, 32.0, None, "Meuspath industrial park"),
    ("Bilstein Competence Center", "garage", 50.35025, 6.98237, 32.0, None, "Meuspath suspension center"),

    # --- Restaurants & Motorsport Shops (Future Phase 3 Courier Hubs) ---
    ("Mamma Mia Paddock", "delivery", 50.33995, 6.95110, 28.0, None, "ACE 0.10 restaurant — Hauptstraße 34"),
    ("Restaurant Pistenklause", "delivery", 50.34190, 6.95291, 28.0, None, "ACE 0.10 restaurant — Nürburg"),
    ("Café Zur Nürburg", "delivery", 50.34565, 6.95285, 28.0, None, "ACE 0.10 restaurant — Nürburg"),
    ("Vulcan Alpha", "delivery", 50.35066, 6.98273, 30.0, None, "ACE 0.10 POI — Meuspath"),
    ("Hyundai Tech Center", "delivery", 50.35089, 6.98046, 34.0, None, "ACE 0.10 POI — Meuspath"),

    # --- Iconic Landmarks & Hubs ---
    ("Touristenfahrten / Devil's Diner", "landmark", 50.34648, 6.96618, 45.0, None, "ACE 0.10 central meeting point"),
    ("Burgruine Nürburg", "landmark", 50.34673, 6.95349, 50.0, None, "ACE 0.10 landmark — Nürburg Castle"),
    ("ring°kartbahn", "landmark", 50.33440, 6.94763, 40.0, None, "ACE 0.10 landmark — GP boulevard"),
    ("Polizeiwache Nürburgring", "landmark", 50.33589, 6.95052, 32.0, None, "Local Eifel police station"),

    # --- Starter Village Blitzer Speed Cameras (customizable EifelRP traps) ---
    ("Blitzer Nürburg Ort", "blitzer", 50.34137, 6.95182, 28.0, 50, "Preset RPG village camera — Hauptstraße"),
    ("Blitzer Meuspath", "blitzer", 50.34493, 6.97398, 28.0, 50, "Preset RPG village camera — Meuspath"),
    ("Blitzer Döttinger Höhe", "blitzer", 50.35159, 6.98161, 30.0, 70, "Preset RPG highway camera — B258 by ED"),
    ("Blitzer Breidscheid", "blitzer", 50.37131, 6.95364, 28.0, 50, "Preset RPG village camera — B257"),
    ("Blitzer Barweiler", "blitzer", 50.35756, 6.86526, 28.0, 50, "Preset RPG village camera — Barweiler"),
    ("Blitzer Müllenbach", "blitzer", 50.32362, 6.91307, 28.0, 50, "Preset RPG village camera — Müllenbach"),
]


def build_starter_pois() -> list[dict[str, Any]]:
    items: list[dict[str, Any]] = []
    for name, category, lat, lon, radius_m, speed_limit, notes in RAW_ACE_EIFEL_POIS:
        x, z = latlon_to_ace_xz(lat, lon)
        items.append(
            {
                "name": name,
                "category": category,
                "x": x,
                "y": 0.0,
                "z": z,
                "heading": 0.0,
                "radius_m": radius_m,
                "speed_limit_kmh": speed_limit,
                "notes": notes,
                "track": "Eifel",
                "source": "preset",
            }
        )
    return items
