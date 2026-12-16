"""
EifelRP — FM Radio & GPS Local Station Discovery
==================================================
Provides authentic Eifel / Nürburgring regional FM presets (with real
transmitter coordinates and official HTTPS Icecast/MP3 streams) plus live
GPS Local Station Discovery & city/station search via the public
Radio Browser API and OpenStreetMap Nominatim geocoding.

Strictly stdlib-only and read-only relative to Assetto Corsa EVO.
"""

from __future__ import annotations

import json
import math
import time
from typing import Any
from urllib.error import URLError
from urllib.parse import urlencode
from urllib.request import Request, urlopen

from backend import APP_VERSION
from backend.seed_pois import EIFEL_REF_LAT, EARTH_RADIUS, ORIGIN_LAT, ORIGIN_LON

USER_AGENT = f"EifelRP/{APP_VERSION} (+https://github.com/stralec/EifelRP)"
_LAST_NOMINATIM_TS = 0.0
_NOMINATIM_MIN_GAP_SEC = 1.15
DEFAULT_EIFEL_LAT = 50.34648  # Touristenfahrten / Devil's Diner
DEFAULT_EIFEL_LON = 6.96618

RADIO_BROWSER_MIRRORS: tuple[str, ...] = (
    "https://de1.api.radio-browser.info",
    "https://fi1.api.radio-browser.info",
    "https://at1.api.radio-browser.info",
    "https://nl1.api.radio-browser.info",
)

SUPPORTED_AUDIO_CODECS = {"MP3", "AAC", "AAC+", "OGG", "OPUS", "FLAC", ""}

DEFAULT_CARPLAY_CONFIG: dict[str, Any] = {
    "volume": 0.55,
    "auto_pause_outside_game": True,
    "last_station_id": "eifel_nbr",
}

# Authentic FM stations received around Nürburg, Adenau, Meuspath & Eifel
# Each entry uses official HTTPS streams + real transmitter coordinates.
EIFEL_FM_STATIONS: list[dict[str, Any]] = [
    {
        "id": "eifel_nbr",
        "name": "Radio Nürburgring @ RPR1.",
        "freq": "87.7 FM",
        "city": "Nürburg",
        "country": "Germany",
        "genre": "Motorsport & Rock",
        "accent": "#ef4444",
        "lat": 50.3356,
        "lon": 6.9475,
        "stream_url": "https://streams.rpr1.de/rpr-nbr-128-mp3",
        "fallback_url": "https://stream.rpr1.de/koblenz/mp3-128/private",
        "bitrate": 128,
        "source": "preset",
    },
    {
        "id": "eifel_swr3",
        "name": "SWR3",
        "freq": "94.8 FM",
        "city": "Linz / Eifel",
        "country": "Germany",
        "genre": "Pop & Rock",
        "accent": "#f59e0b",
        "lat": 50.5660,
        "lon": 7.2830,
        "stream_url": "https://swr-swr3-live.sslcast.addradio.de/swr/swr3/live/mp3/128/stream.mp3",
        "fallback_url": "https://liveradio.swr.de/sw282p3/swr3/play.mp3",
        "bitrate": 128,
        "source": "preset",
    },
    {
        "id": "eifel_rpr1",
        "name": "RPR1. Koblenz",
        "freq": "103.5 FM",
        "city": "Ahrweiler / Eifel",
        "country": "Germany",
        "genre": "Hits & Eifel Traffic",
        "accent": "#eab308",
        "lat": 50.5330,
        "lon": 7.0950,
        "stream_url": "https://stream.rpr1.de/koblenz/mp3-128/private",
        "fallback_url": "https://stream.rpr1.de/webradio/mp3-128/private",
        "bitrate": 128,
        "source": "preset",
    },
    {
        "id": "eifel_swr1",
        "name": "SWR1 Rheinland-Pfalz",
        "freq": "92.4 FM",
        "city": "Linz / RLP",
        "country": "Germany",
        "genre": "Classic Hits & Info",
        "accent": "#3b82f6",
        "lat": 50.5660,
        "lon": 7.2830,
        "stream_url": "https://liveradio.swr.de/sw282p3/swr1rp/play.mp3",
        "fallback_url": "",
        "bitrate": 128,
        "source": "preset",
    },
    {
        "id": "eifel_bigfm",
        "name": "bigFM Rheinland-Pfalz",
        "freq": "104.9 FM",
        "city": "Ahrweiler",
        "country": "Germany",
        "genre": "Hip-Hop, Beats & Charts",
        "accent": "#f97316",
        "lat": 50.5330,
        "lon": 7.0950,
        "stream_url": "https://stream.bigfm.de/rlp/mp3-128",
        "fallback_url": "https://stream.bigfm.de/deutschland/mp3-128/onlineradiobox",
        "bitrate": 128,
        "source": "preset",
    },
    {
        "id": "eifel_rockland",
        "name": "Rockland Radio",
        "freq": "88.3 FM",
        "city": "Koblenz",
        "country": "Germany",
        "genre": "Classic & Modern Rock",
        "accent": "#dc2626",
        "lat": 50.3569,
        "lon": 7.5890,
        "stream_url": "https://streams.rockland.de/koblenz/mp3-192/direkt/",
        "fallback_url": "https://streams.rockland.de/mainz/mp3-192/direkt/",
        "bitrate": 192,
        "source": "preset",
    },
    {
        "id": "eifel_euskirchen",
        "name": "Radio Euskirchen",
        "freq": "99.7 FM",
        "city": "Euskirchen",
        "country": "Germany",
        "genre": "Local Eifel & Pop",
        "accent": "#22c55e",
        "lat": 50.6606,
        "lon": 6.7873,
        "stream_url": "https://stream.lokalradio.nrw/444z7d3",
        "fallback_url": "https://radioeuskirchen--di--nacs-ais-lgc--05--cdn.cast.addradio.de/radioeuskirchen/live/mp3/high",
        "bitrate": 128,
        "source": "preset",
    },
    {
        "id": "eifel_koblenz",
        "name": "Antenne Koblenz",
        "freq": "98.0 FM",
        "city": "Koblenz",
        "country": "Germany",
        "genre": "Regional Hits",
        "accent": "#06b6d4",
        "lat": 50.3569,
        "lon": 7.5890,
        "stream_url": "https://mp3ad.antennekoblenz.c.nmdn.net/fs_antennekoblenz/livestream.mp3",
        "fallback_url": "",
        "bitrate": 128,
        "source": "preset",
    },
    {
        "id": "eifel_1live",
        "name": "1LIVE (WDR)",
        "freq": "102.4 FM",
        "city": "Bonn / NRW",
        "country": "Germany",
        "genre": "Pop, Dance & Indie",
        "accent": "#a855f7",
        "lat": 50.7374,
        "lon": 7.0982,
        "stream_url": "https://wdr-1live-live.icecastssl.wdr.de/wdr/1live/live/mp3/128/stream.mp3",
        "fallback_url": "",
        "bitrate": 128,
        "source": "preset",
    },
    {
        "id": "eifel_wdr2",
        "name": "WDR 2 Rheinland",
        "freq": "100.4 FM",
        "city": "Bonn / Eifel",
        "country": "Germany",
        "genre": "Pop, Rock & News",
        "accent": "#0ea5e9",
        "lat": 50.7374,
        "lon": 7.0982,
        "stream_url": "https://wdr-wdr2-rheinland.icecastssl.wdr.de/wdr/wdr2/rheinland/mp3/128/stream.mp3",
        "fallback_url": "",
        "bitrate": 128,
        "source": "preset",
    },
    {
        "id": "eifel_dlf",
        "name": "Deutschlandfunk",
        "freq": "102.7 FM",
        "city": "Köln / National",
        "country": "Germany",
        "genre": "News & Talk",
        "accent": "#64748b",
        "lat": 50.9375,
        "lon": 6.9603,
        "stream_url": "https://st01.sslstream.dlf.de/dlf/01/128/mp3/stream.mp3?aggregator=web",
        "fallback_url": "",
        "bitrate": 128,
        "source": "preset",
    },
]


def ace_xz_to_latlon(x: float, z: float) -> tuple[float, float]:
    """Convert ACE 0.10 Eifel world (X, Z) meters to real WGS84 (lat, lon)."""
    omx = EARTH_RADIUS * math.radians(ORIGIN_LON)
    omy = EARTH_RADIUS * math.log(math.tan(math.pi / 4.0 + math.radians(ORIGIN_LAT) / 2.0))
    mpm = 1.0 / math.cos(math.radians(EIFEL_REF_LAT))
    mx = omx + float(x) * mpm
    my = omy - float(z) * mpm
    lon = math.degrees(mx / EARTH_RADIUS)
    lat = math.degrees(2.0 * math.atan(math.exp(my / EARTH_RADIUS)) - math.pi / 2.0)
    return round(lat, 5), round(lon, 5)


def haversine_km(lat1: float, lon1: float, lat2: float, lon2: float) -> float:
    """Great-circle distance in kilometers between two WGS84 coordinates."""
    r = 6371.0
    p1 = math.radians(lat1)
    p2 = math.radians(lat2)
    dp = math.radians(lat2 - lat1)
    dl = math.radians(lon2 - lon1)
    a = math.sin(dp / 2.0) ** 2 + math.cos(p1) * math.cos(p2) * math.sin(dl / 2.0) ** 2
    return r * 2.0 * math.atan2(math.sqrt(a), math.sqrt(max(0.0, 1.0 - a)))


def get_eifel_presets(ref_lat: float = DEFAULT_EIFEL_LAT, ref_lon: float = DEFAULT_EIFEL_LON) -> list[dict[str, Any]]:
    """Return curated Eifel FM stations annotated with distance_km from (ref_lat, ref_lon)."""
    out: list[dict[str, Any]] = []
    for st in EIFEL_FM_STATIONS:
        item = dict(st)
        item["distance_km"] = round(haversine_km(ref_lat, ref_lon, float(st["lat"]), float(st["lon"])), 1)
        out.append(item)
    return out


def sanitize_station_record(raw: dict[str, Any]) -> dict[str, Any]:
    """Validate and normalize a station dict for favorites / playback."""
    name = str(raw.get("name") or "").strip()[:80]
    stream_url = str(raw.get("stream_url") or raw.get("url_resolved") or raw.get("url") or "").strip()
    if not name:
        raise ValueError("Station name is required.")
    if not (stream_url.startswith("https://") or stream_url.startswith("http://")):
        raise ValueError("Stream URL must start with https:// or http://.")
    sid = str(raw.get("id") or "").strip()[:64]
    if not sid:
        sid = f"custom_{abs(hash(stream_url)) % 10000000:07d}"
    fallback_url = str(raw.get("fallback_url") or "").strip()
    if fallback_url and not (fallback_url.startswith("https://") or fallback_url.startswith("http://")):
        fallback_url = ""
    lat_val = raw.get("lat")
    lon_val = raw.get("lon")
    try:
        lat = float(lat_val) if lat_val is not None and str(lat_val) != "" else None
        lon = float(lon_val) if lon_val is not None and str(lon_val) != "" else None
    except (TypeError, ValueError):
        lat, lon = None, None
    try:
        bitrate = max(0, min(1024, int(raw.get("bitrate") or 0)))
    except (TypeError, ValueError):
        bitrate = 0
    return {
        "id": sid,
        "name": name,
        "freq": str(raw.get("freq") or "WEB").strip()[:18] or "WEB",
        "city": str(raw.get("city") or raw.get("state") or "").strip()[:48],
        "country": str(raw.get("country") or "").strip()[:40],
        "genre": str(raw.get("genre") or "Radio").strip()[:56] or "Radio",
        "accent": str(raw.get("accent") or "#38bdf8").strip()[:16] or "#38bdf8",
        "lat": lat,
        "lon": lon,
        "stream_url": stream_url,
        "fallback_url": fallback_url,
        "bitrate": bitrate,
        "source": str(raw.get("source") or "saved").strip()[:16] or "saved",
    }


def _http_get_json(url: str, *, timeout: float = 5.5) -> Any:
    req = Request(url, headers={"User-Agent": USER_AGENT, "Accept": "application/json"})
    with urlopen(req, timeout=timeout) as resp:
        raw = resp.read().decode("utf-8", errors="replace")
    return json.loads(raw)


def _query_radio_browser(params: dict[str, Any], *, timeout: float = 5.5) -> list[dict[str, Any]]:
    qs = urlencode({k: v for k, v in params.items() if v is not None and v != ""})
    last_err: Exception | None = None
    for base in RADIO_BROWSER_MIRRORS:
        try:
            data = _http_get_json(f"{base}/json/stations/search?{qs}", timeout=timeout)
            if isinstance(data, list):
                return data
        except (URLError, TimeoutError, OSError, json.JSONDecodeError) as exc:
            last_err = exc
            continue
    if last_err is not None:
        raise RuntimeError(f"Radio directory unreachable ({last_err})")
    return []


def _geocode_via_photon(q: str, *, timeout: float = 4.5) -> dict[str, Any] | None:
    """Resolve a city / town / ZIP via Photon (OSM-based, friendly for distributed apps)."""
    qs = urlencode({"q": q, "limit": 1})
    try:
        data = _http_get_json(f"https://photon.komoot.io/api/?{qs}", timeout=timeout)
    except Exception:
        return None
    feats = data.get("features") if isinstance(data, dict) else None
    if not isinstance(feats, list) or not feats:
        return None
    f0 = feats[0] if isinstance(feats[0], dict) else {}
    geom = f0.get("geometry") if isinstance(f0.get("geometry"), dict) else {}
    coords = geom.get("coordinates")
    props = f0.get("properties") if isinstance(f0.get("properties"), dict) else {}
    if not isinstance(coords, list) or len(coords) < 2:
        return None
    try:
        lon = float(coords[0])
        lat = float(coords[1])
    except (TypeError, ValueError):
        return None
    label = (
        props.get("city")
        or props.get("name")
        or props.get("town")
        or props.get("county")
        or props.get("state")
        or q
    )
    cc = str(props.get("countrycode") or "").upper()
    return {"lat": round(lat, 5), "lon": round(lon, 5), "label": str(label), "country_code": cc}


def _geocode_place(query: str, *, timeout: float = 4.5) -> dict[str, Any] | None:
    """Resolve a city / town / ZIP code to WGS84 (lat, lon) via Photon with throttled OSM Nominatim fallback."""
    global _LAST_NOMINATIM_TS
    q = query.strip()
    if len(q) < 2:
        return None

    # 1. Primary: Photon (OSM data, avoids public Nominatim's strict global 1 req/s shared limit)
    hit_photon = _geocode_via_photon(q, timeout=timeout)
    if hit_photon is not None:
        return hit_photon

    # 2. Fallback: Nominatim (explicit Enter/Go searches only, locally throttled >= 1.15 s)
    now = time.monotonic()
    if (now - _LAST_NOMINATIM_TS) < _NOMINATIM_MIN_GAP_SEC:
        return None
    _LAST_NOMINATIM_TS = now

    qs = urlencode({"q": q, "format": "json", "limit": 1, "addressdetails": 1})
    try:
        rows = _http_get_json(f"https://nominatim.openstreetmap.org/search?{qs}", timeout=timeout)
    except Exception:
        return None
    if not isinstance(rows, list) or not rows:
        return None
    hit = rows[0]
    try:
        lat = float(hit["lat"])
        lon = float(hit["lon"])
    except (KeyError, TypeError, ValueError):
        return None
    addr = hit.get("address") if isinstance(hit.get("address"), dict) else {}
    label = (
        addr.get("city")
        or addr.get("town")
        or addr.get("village")
        or addr.get("municipality")
        or addr.get("county")
        or addr.get("state")
        or str(hit.get("display_name") or q).split(",")[0].strip()
    )
    cc = str(addr.get("country_code") or "").upper()
    return {"lat": round(lat, 5), "lon": round(lon, 5), "label": str(label), "country_code": cc}


def _normalize_rb_station(
    row: dict[str, Any],
    *,
    ref_lat: float | None = None,
    ref_lon: float | None = None,
) -> dict[str, Any] | None:
    if not isinstance(row, dict):
        return None
    if int(row.get("hls") or 0) == 1:
        return None  # Skip HLS .m3u8 playlists (direct MP3/AAC/OGG streams play natively in WebView2)
    url = str(row.get("url_resolved") or row.get("url") or "").strip()
    if not url.startswith("https://"):
        return None
    low_url = url.lower()
    if low_url.endswith(".m3u8") or low_url.endswith(".pls") or low_url.endswith(".m3u"):
        return None
    codec = str(row.get("codec") or "").upper().strip()
    if codec and codec not in SUPPORTED_AUDIO_CODECS:
        return None
    name = " ".join(str(row.get("name") or "").split())[:72]
    if not name:
        return None

    uid = str(row.get("stationuuid") or "").strip()
    sid = f"rb_{uid[:16]}" if uid else f"rb_{abs(hash(url)) % 10000000:07d}"
    tags = [t.strip().title() for t in str(row.get("tags") or "").split(",") if t.strip()][:2]
    genre = " · ".join(tags) if tags else (codec or "Live Radio")
    city = str(row.get("state") or "").strip()[:40]
    country = str(row.get("country") or row.get("countrycode") or "").strip()[:36]

    slat: float | None = None
    slon: float | None = None
    try:
        if row.get("geo_lat") is not None and row.get("geo_long") is not None:
            slat = float(row["geo_lat"])
            slon = float(row["geo_long"])
    except (TypeError, ValueError):
        slat, slon = None, None

    dist_km: float | None = None
    if ref_lat is not None and ref_lon is not None and slat is not None and slon is not None:
        dist_km = round(haversine_km(ref_lat, ref_lon, slat, slon), 1)

    try:
        bitrate = max(0, int(row.get("bitrate") or 0))
    except (TypeError, ValueError):
        bitrate = 0

    return {
        "id": sid,
        "name": name,
        "freq": f"{bitrate}k" if bitrate >= 32 else (codec or "LIVE"),
        "city": city or country,
        "country": country,
        "genre": genre,
        "accent": "#38bdf8",
        "lat": slat,
        "lon": slon,
        "distance_km": dist_km,
        "stream_url": url,
        "fallback_url": "",
        "bitrate": bitrate,
        "votes": int(row.get("clickcount") or 0),
        "source": "directory",
    }


class CarPlayDirectory:
    """In-memory TTL cache + Radio Browser / Nominatim GPS discovery client."""

    def __init__(self, *, cache_ttl_sec: float = 180.0) -> None:
        self._cache_ttl = float(cache_ttl_sec)
        self._cache: dict[str, tuple[float, dict[str, Any]]] = {}

    def _get_cached(self, key: str) -> dict[str, Any] | None:
        hit = self._cache.get(key)
        if hit and (time.monotonic() - hit[0]) < self._cache_ttl:
            return dict(hit[1])
        return None

    def _put_cached(self, key: str, value: dict[str, Any]) -> None:
        if len(self._cache) >= 48:
            oldest = min(self._cache.items(), key=lambda kv: kv[1][0])[0]
            self._cache.pop(oldest, None)
        self._cache[key] = (time.monotonic(), dict(value))

    def nearby(
        self,
        lat: float,
        lon: float,
        *,
        radius_km: float = 65.0,
        limit: int = 24,
    ) -> dict[str, Any]:
        """GPS Local Station Discovery: fetch live stations closest to (lat, lon)."""
        rad = max(10.0, min(250.0, float(radius_km)))
        cache_key = f"near:{round(lat, 2)}:{round(lon, 2)}:{int(rad)}"
        cached = self._get_cached(cache_key)
        if cached is not None:
            return cached

        raw_rows: list[dict[str, Any]] = []
        error_msg = ""
        used_radius = rad
        try:
            raw_rows = _query_radio_browser(
                {
                    "geo_lat": round(lat, 5),
                    "geo_long": round(lon, 5),
                    "geo_distance": int(rad * 1000),
                    "hidebroken": "true",
                    "order": "clickcount",
                    "reverse": "true",
                    "limit": 45,
                }
            )
            if len(raw_rows) < 6 and rad < 140.0:
                used_radius = 140.0
                raw_rows = _query_radio_browser(
                    {
                        "geo_lat": round(lat, 5),
                        "geo_long": round(lon, 5),
                        "geo_distance": int(used_radius * 1000),
                        "hidebroken": "true",
                        "order": "clickcount",
                        "reverse": "true",
                        "limit": 45,
                    }
                )
        except RuntimeError as exc:
            error_msg = str(exc)

        stations: list[dict[str, Any]] = []
        seen_urls: set[str] = set()
        seen_names: set[str] = set()

        # Include curated Eifel presets if within range of (lat, lon)
        for st in get_eifel_presets(lat, lon):
            if float(st["distance_km"]) <= max(used_radius, 90.0):
                stations.append(st)
                seen_urls.add(st["stream_url"].lower())
                seen_names.add(st["name"].lower())

        for row in raw_rows:
            norm = _normalize_rb_station(row, ref_lat=lat, ref_lon=lon)
            if norm is None:
                continue
            uk = norm["stream_url"].lower()
            nk = norm["name"].lower()
            if uk in seen_urls or nk in seen_names:
                continue
            seen_urls.add(uk)
            seen_names.add(nk)
            stations.append(norm)

        stations.sort(
            key=lambda s: (
                s["distance_km"] if s.get("distance_km") is not None else 9999.0,
                -(int(s.get("votes") or 0)),
            )
        )
        res = {
            "lat": round(lat, 5),
            "lon": round(lon, 5),
            "radius_km": round(used_radius, 0),
            "stations": stations[:limit],
            "error": error_msg,
        }
        if not error_msg:
            self._put_cached(cache_key, res)
        return res

    def search(
        self,
        query: str,
        *,
        limit: int = 24,
        geocode_city: bool = True,
    ) -> dict[str, Any]:
        """Search global radio by city/ZIP (GPS geo-sync), station name, or genre tag."""
        q = " ".join(str(query or "").split()).strip()
        if not q:
            return {"query": "", "place": None, "stations": [], "error": ""}

        cache_key = f"q:{q.lower()}:{int(geocode_city)}"
        cached = self._get_cached(cache_key)
        if cached is not None:
            return cached

        stations: list[dict[str, Any]] = []
        seen_urls: set[str] = set()
        seen_names: set[str] = set()
        error_msg = ""
        place: dict[str, Any] | None = None

        def _add(item: dict[str, Any] | None) -> None:
            if item is None:
                return
            uk = item["stream_url"].lower()
            nk = item["name"].lower()
            if uk in seen_urls or nk in seen_names:
                return
            seen_urls.add(uk)
            seen_names.add(nk)
            stations.append(item)

        # 1. Local preset quick match
        ql = q.lower()
        for st in get_eifel_presets():
            hay = f"{st['name']} {st['city']} {st['genre']} {st['freq']}".lower()
            if ql in hay:
                _add(st)

        # 2. Direct station name match
        try:
            by_name = _query_radio_browser(
                {
                    "name": q,
                    "hidebroken": "true",
                    "order": "clickcount",
                    "reverse": "true",
                    "limit": 20,
                }
            )
            for row in by_name:
                _add(_normalize_rb_station(row))
        except RuntimeError as exc:
            error_msg = str(exc)

        # 3. GPS Local Station Discovery via city / ZIP geocoding (finds real local FM stations!)
        if geocode_city and not error_msg:
            place = _geocode_place(q)
            if place is not None:
                try:
                    by_geo = _query_radio_browser(
                        {
                            "geo_lat": place["lat"],
                            "geo_long": place["lon"],
                            "geo_distance": 60000,
                            "hidebroken": "true",
                            "order": "clickcount",
                            "reverse": "true",
                            "limit": 25,
                        }
                    )
                    geo_items: list[dict[str, Any]] = []
                    for row in by_geo:
                        norm = _normalize_rb_station(row, ref_lat=place["lat"], ref_lon=place["lon"])
                        if norm is not None:
                            geo_items.append(norm)
                    geo_items.sort(
                        key=lambda s: (
                            s["distance_km"] if s.get("distance_km") is not None else 9999.0,
                            -(int(s.get("votes") or 0)),
                        )
                    )
                    for item in geo_items:
                        _add(item)
                except RuntimeError:
                    pass

        # 4. Genre tag fallback if results are still sparse
        if len(stations) < 8 and not error_msg:
            try:
                by_tag = _query_radio_browser(
                    {
                        "tag": ql,
                        "hidebroken": "true",
                        "order": "clickcount",
                        "reverse": "true",
                        "limit": 15,
                    }
                )
                for row in by_tag:
                    _add(_normalize_rb_station(row))
            except RuntimeError:
                pass

        res = {
            "query": q,
            "place": place,
            "stations": stations[:limit],
            "error": error_msg,
        }
        if not error_msg:
            self._put_cached(cache_key, res)
        return res
