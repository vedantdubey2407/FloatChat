"""Geography helpers: distances, coordinate formatting and (async-safe) geocoding."""

import asyncio
import logging
import math
from typing import Optional

from geopy.exc import GeopyError
from geopy.geocoders import Nominatim

from ..config import settings

logger = logging.getLogger("floatchat.geo")

EARTH_RADIUS_NM = 3440.065

_geolocator = Nominatim(user_agent=settings.geocoder_user_agent, timeout=5)
# Nominatim's usage policy allows at most 1 request per second
_geocode_lock = asyncio.Lock()


def haversine_nm(lat1: float, lng1: float, lat2: float, lng2: float) -> float:
    """Great-circle distance in nautical miles."""
    p1, p2 = math.radians(lat1), math.radians(lat2)
    dlat = p2 - p1
    dlng = math.radians(lng2 - lng1)
    a = math.sin(dlat / 2) ** 2 + math.cos(p1) * math.cos(p2) * math.sin(dlng / 2) ** 2
    return 2 * EARTH_RADIUS_NM * math.asin(math.sqrt(a))


def format_coord(lat: float, lng: float) -> str:
    """45.5, -73.2 -> '45.50°N, 73.20°W'."""
    return f"{abs(lat):.2f}°{'N' if lat >= 0 else 'S'}, {abs(lng):.2f}°{'E' if lng >= 0 else 'W'}"


_geocode_cache: dict[str, Optional[tuple[float, float]]] = {}
_GEOCODE_CACHE_MAX = 512


def _geocode_sync(query: str) -> Optional[tuple[float, float]]:
    location = _geolocator.geocode(query)
    return (location.latitude, location.longitude) if location else None


async def geocode(query: str) -> Optional[dict[str, float]]:
    """Resolve a place name to coordinates without blocking the event loop."""
    key = query.strip().lower()
    if key not in _geocode_cache:
        try:
            async with _geocode_lock:
                result = await asyncio.to_thread(_geocode_sync, query.strip())
                await asyncio.sleep(1)  # respect Nominatim's 1 req/s limit
        except (GeopyError, OSError) as exc:
            logger.warning("Geocoding failed for %r: %s", query, exc)
            return None
        if len(_geocode_cache) >= _GEOCODE_CACHE_MAX:
            _geocode_cache.pop(next(iter(_geocode_cache)))
        _geocode_cache[key] = result
    result = _geocode_cache[key]
    return {"lat": result[0], "lng": result[1]} if result else None
