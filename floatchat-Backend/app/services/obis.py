"""Occurrence records from OBIS (Ocean Biodiversity Information System)."""

import logging
from datetime import datetime
from typing import Any

import httpx

from .marine import http_client

logger = logging.getLogger("floatchat.obis")

OBIS_URL = "https://api.obis.org/v3/occurrence"


class ObisError(RuntimeError):
    pass


def _color_for_year(year: int | None) -> str:
    current_year = datetime.now().year
    if year and year >= current_year - 5:
        return "#00ffcc"  # recent
    if year and year >= current_year - 20:
        return "#3b82f6"  # last two decades
    return "#ff9900"  # older or undated


async def fetch_occurrences(scientific_name: str, size: int = 500) -> tuple[int, list[dict[str, Any]]]:
    """Return (total record count, cleaned map points)."""
    params = {
        "scientificname": scientific_name,
        "size": size,
        "fields": "decimalLatitude,decimalLongitude,eventDate,institutionCode,datasetName",
    }
    try:
        resp = await http_client().get(
            OBIS_URL, params=params, headers={"Accept": "application/json"}, timeout=20.0
        )
    except httpx.TimeoutException as exc:
        raise ObisError("OBIS timed out. The database can be slow, please try again.") from exc
    except httpx.HTTPError as exc:
        raise ObisError(f"Could not reach OBIS: {exc}") from exc

    if resp.status_code == 404:
        return 0, []
    if resp.status_code != 200:
        logger.warning("OBIS error %s: %s", resp.status_code, resp.text[:200])
        raise ObisError(f"OBIS returned status {resp.status_code}. Please try again later.")

    payload = resp.json()
    results = payload.get("results", [])
    total = int(payload.get("total", len(results)))

    points: list[dict[str, Any]] = []
    for record in results:
        try:
            lat = float(record["decimalLatitude"])
            lng = float(record["decimalLongitude"])
        except (KeyError, TypeError, ValueError):
            continue
        if not (-90 <= lat <= 90 and -180 <= lng <= 180) or (lat == 0 and lng == 0):
            continue

        event_date = record.get("eventDate") or ""
        year = int(event_date[:4]) if event_date[:4].isdigit() else None
        points.append(
            {
                "lat": round(lat, 5),
                "lng": round(lng, 5),
                "color": _color_for_year(year),
                "label": scientific_name,
                "type": "observation",
                "details": {
                    "date": event_date or "Unknown",
                    "dataset": record.get("datasetName") or "OBIS",
                    "institution": record.get("institutionCode") or "Unknown",
                    "year": year,
                },
            }
        )
    return total, points
