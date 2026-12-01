"""Live ocean conditions from Open-Meteo (free, no key).

Marine API  -> sea_surface_temperature, wave_height, wind_wave_height
Forecast API -> wind_speed_10m (the marine API has no wind variables)
"""

import asyncio
import logging
import math
import random
import time
from typing import Any, Optional

import httpx

logger = logging.getLogger("floatchat.marine")

MARINE_URL = "https://marine-api.open-meteo.com/v1/marine"
FORECAST_URL = "https://api.open-meteo.com/v1/forecast"

_http: Optional[httpx.AsyncClient] = None


def http_client() -> httpx.AsyncClient:
    global _http
    if _http is None or _http.is_closed:
        _http = httpx.AsyncClient(timeout=httpx.Timeout(8.0, connect=4.0))
    return _http


async def close_http_client() -> None:
    if _http is not None and not _http.is_closed:
        await _http.aclose()


async def _get_json(url: str, params: dict[str, Any]) -> Optional[Any]:
    try:
        resp = await http_client().get(url, params=params)
    except httpx.HTTPError as exc:
        logger.info("Open-Meteo request failed: %s", exc)
        return None
    if resp.status_code != 200:
        logger.info("Open-Meteo returned %s: %s", resp.status_code, resp.text[:200])
        return None
    return resp.json()


async def _marine_point(lat: float, lng: float) -> Optional[dict[str, float]]:
    data = await _get_json(
        MARINE_URL,
        {
            "latitude": round(lat, 3),
            "longitude": round(lng, 3),
            "current": "sea_surface_temperature,wave_height,wind_wave_height",
        },
    )
    current = (data or {}).get("current") or {}
    sst = current.get("sea_surface_temperature")
    if sst is None:
        return None  # point is on land / outside the ocean model grid
    return {
        "temp": float(sst),
        "wave_height": float(current.get("wave_height") or 0.0),
        "wind_wave": float(current.get("wind_wave_height") or 0.0),
        "lat": lat,
        "lng": lng,
    }


async def _wind_speed(lat: float, lng: float) -> Optional[float]:
    data = await _get_json(
        FORECAST_URL,
        {"latitude": round(lat, 3), "longitude": round(lng, 3), "current": "wind_speed_10m", "wind_speed_unit": "kn"},
    )
    value = ((data or {}).get("current") or {}).get("wind_speed_10m")
    return float(value) if value is not None else None


def estimate_sst(lat: float) -> float:
    """Crude climatological sea-surface temperature by latitude (used only as a fallback)."""
    return round(max(-1.8, 28.0 * math.cos(math.radians(lat)) ** 1.6 - 1.0), 1)


async def get_conditions(lat: float, lng: float) -> dict[str, Any]:
    """Current sea conditions at (lat, lng).

    If the point is on land, searches a ring of points ~25 km away for the nearest water.
    Falls back to a latitude-based estimate (flagged with source='estimated').
    """
    point_task = asyncio.create_task(_marine_point(lat, lng))
    wind_task = asyncio.create_task(_wind_speed(lat, lng))

    marine = await point_task
    if marine is None:
        step = 0.25
        offsets = [(dy, dx) for dy in (-step, 0, step) for dx in (-step, 0, step) if (dy, dx) != (0, 0)]
        candidates = [
            _marine_point(lat + dy, lng + dx) for dy, dx in offsets if -90 <= lat + dy <= 90 and -180 <= lng + dx <= 180
        ]
        for result in await asyncio.gather(*candidates):
            if result is not None:
                marine = result
                break

    wind = await wind_task

    if marine is None:
        return {
            "temp": estimate_sst(lat),
            "wave_height": 0.0,
            "wind_wave": 0.0,
            "wind_speed": wind if wind is not None else 0.0,
            "source": "estimated",
        }
    return {
        "temp": marine["temp"],
        "wave_height": marine["wave_height"],
        "wind_wave": marine["wind_wave"],
        "wind_speed": wind if wind is not None else 0.0,
        "source": "open-meteo",
    }


# ------------------------------------------------------------------ globe data layer

# Offshore sample points across the major basins (all in open water)
LIVE_SAMPLE_POINTS: list[tuple[float, float]] = [
    (34.0, 141.0), (20.0, 150.0), (0.0, 160.0), (-20.0, 170.0), (40.0, -130.0),
    (20.0, -140.0), (0.0, -120.0), (-30.0, -100.0), (-45.0, -150.0), (38.0, -70.0),
    (25.0, -60.0), (45.0, -35.0), (10.0, -30.0), (-15.0, -25.0), (-35.0, -40.0),
    (58.0, -20.0), (15.0, 65.0), (12.0, 88.0), (-10.0, 80.0), (-30.0, 60.0),
    (-50.0, 30.0), (-60.0, -60.0), (35.0, 18.0), (5.0, 110.0), (-35.0, 115.0),
]

_ocean_cache: dict[str, Any] = {"at": 0.0, "data": None}
OCEAN_CACHE_TTL_S = 15 * 60


async def _fetch_live_samples() -> list[dict[str, Any]]:
    """One batched Open-Meteo call for all sample points."""
    lats = ",".join(str(p[0]) for p in LIVE_SAMPLE_POINTS)
    lngs = ",".join(str(p[1]) for p in LIVE_SAMPLE_POINTS)
    data = await _get_json(
        MARINE_URL,
        {"latitude": lats, "longitude": lngs, "current": "sea_surface_temperature,wave_height,wind_wave_height"},
    )
    if data is None:
        return []
    rows = data if isinstance(data, list) else [data]
    floats: list[dict[str, Any]] = []
    for (lat, lng), row in zip(LIVE_SAMPLE_POINTS, rows):
        current = row.get("current") or {}
        sst = current.get("sea_surface_temperature")
        if sst is None:
            continue
        floats.append(
            {
                "LATITUDE": lat,
                "LONGITUDE": lng,
                "TEMP": round(float(sst), 1),
                "PSU": None,
                "DOXY": None,
                "WAVE_HEIGHT": round(float(current.get("wave_height") or 0.0), 2),
                "WIND_WAVE": round(float(current.get("wind_wave_height") or 0.0), 2),
                "SOURCE": "live",
            }
        )
    return floats


def _simulated_floats(count: int = 200, seed: int = 42) -> list[dict[str, Any]]:
    """Deterministic synthetic float field (stable between requests) for a denser globe."""
    rng = random.Random(seed)
    floats = []
    for _ in range(count):
        lat = rng.uniform(-70, 70)
        lng = rng.uniform(-180, 180)
        temp = estimate_sst(lat) + rng.uniform(-1.5, 1.5)
        floats.append(
            {
                "LATITUDE": round(lat, 3),
                "LONGITUDE": round(lng, 3),
                "TEMP": round(temp, 1),
                "PSU": round(rng.uniform(33.5, 36.8), 1),
                # Colder water holds more oxygen (µmol/kg)
                "DOXY": round(330 - temp * 6 + rng.uniform(-15, 15)),
                "WAVE_HEIGHT": round(0.5 + abs(lat) / 40 + rng.uniform(0, 1.5), 2),
                "WIND_WAVE": round(rng.uniform(0.1, 1.0), 2),
                "SOURCE": "simulated",
            }
        )
    return floats


async def ocean_data_layer() -> list[dict[str, Any]]:
    now = time.monotonic()
    if _ocean_cache["data"] is not None and now - _ocean_cache["at"] < OCEAN_CACHE_TTL_S:
        return _ocean_cache["data"]
    floats = await _fetch_live_samples() + _simulated_floats()
    _ocean_cache.update(at=now, data=floats)
    return floats
