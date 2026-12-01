"""Live Ops endpoints: globe data layer, Sentinel point analysis, route planning."""

import asyncio
import json
import logging
import math
from typing import Any

from fastapi import APIRouter, HTTPException

from ..llm import LLMUnavailableError, complete, extract_json
from ..schemas import RouteComparisonRequest, RouteRequest, SentinelRequest
from ..services.geo import format_coord, haversine_nm
from ..services.marine import get_conditions, ocean_data_layer

logger = logging.getLogger("floatchat.navigation")
router = APIRouter(tags=["live-ops"])


@router.get("/ocean-data")
async def ocean_data() -> dict[str, Any]:
    """Points for the Live Ops globe. Each point has SOURCE = 'live' (Open-Meteo) or 'simulated'."""
    return {"data": await ocean_data_layer()}


@router.post("/sentinel")
async def sentinel(data: SentinelRequest) -> dict[str, str]:
    prompt = """You are Sentinel AI. Analyse one ocean observation (temperature °C, salinity PSU,
dissolved oxygen µmol/kg, wave height m). Missing values mean "not measured".
THRESHOLDS: Temp > 29°C -> cyclone-fuel risk. Oxygen < 60 -> hypoxic / dead zone.
Salinity < 31 or > 38 -> density anomaly. Waves > 4 m -> rough sea state.
Reply with a verdict NORMAL, WARNING or CRITICAL in bold, then one sentence of explanation."""
    try:
        alert = await complete(
            [{"role": "system", "content": prompt}, {"role": "user", "content": f"DATA: {data.context}"}],
            temperature=0.1,
            max_tokens=150,
        )
    except LLMUnavailableError as exc:
        return {"alert": f"⚠️ Sentinel analysis is unavailable: {exc}."}
    return {"alert": alert}


def _midpoint(lat1: float, lng1: float, lat2: float, lng2: float) -> tuple[float, float]:
    """Great-circle midpoint."""
    p1, p2 = math.radians(lat1), math.radians(lat2)
    l1, dl = math.radians(lng1), math.radians(lng2 - lng1)
    bx, by = math.cos(p2) * math.cos(dl), math.cos(p2) * math.sin(dl)
    lat = math.atan2(math.sin(p1) + math.sin(p2), math.sqrt((math.cos(p1) + bx) ** 2 + by**2))
    lng = l1 + math.atan2(by, math.cos(p1) + bx)
    return math.degrees(lat), (math.degrees(lng) + 540) % 360 - 180


def _risk_from_waves(max_wave: float) -> str:
    if max_wave >= 6:
        return "DANGER"
    if max_wave >= 3.5:
        return "CAUTION"
    return "SAFE"


@router.post("/plan-route")
async def plan_route(data: RouteRequest) -> dict[str, Any]:
    gc_nm = haversine_nm(data.start_lat, data.start_lng, data.end_lat, data.end_lng)
    if gc_nm < 1:
        raise HTTPException(status_code=422, detail="Origin and destination are the same point.")

    mid_lat, mid_lng = _midpoint(data.start_lat, data.start_lng, data.end_lat, data.end_lng)
    start_c, mid_c, end_c = await asyncio.gather(
        get_conditions(data.start_lat, data.start_lng),
        get_conditions(mid_lat, mid_lng),
        get_conditions(data.end_lat, data.end_lng),
    )
    samples = [start_c, mid_c, end_c]
    waves = [s["wave_height"] for s in samples]
    winds = [s["wind_speed"] for s in samples]

    prompt = f"""You are a naval route-planning decision-support AI.

INPUT
- Origin: {format_coord(data.start_lat, data.start_lng)}
- Destination: {format_coord(data.end_lat, data.end_lng)}
- Great-circle distance: {gc_nm:.0f} nm (real sea routes are longer when land is in the way)
- Vessel speed: {data.vessel_speed:g} knots
- Live sea state (origin / midpoint / destination): waves {waves[0]:.1f} / {waves[1]:.1f} / {waves[2]:.1f} m,
  wind {winds[0]:.0f} / {winds[1]:.0f} / {winds[2]:.0f} kn

TASK: Identify the nearest port or sea area names for origin and destination, estimate a realistic
sea-route distance that avoids land (straits, canals, capes), and assess the risks.
Return ONLY JSON in exactly this shape:
{{
  "basic_info": {{
    "origin": {{"name": "..."}},
    "destination": {{"name": "..."}},
    "primary_route_name": "e.g. Via Suez Canal",
    "distance_nm": 0,
    "risk_level": "SAFE | CAUTION | DANGER"
  }},
  "risk_breakdown": [{{"type": "Weather | Piracy | Traffic | Geopolitical | Navigation", "severity": "LOW | MEDIUM | HIGH", "description": "..."}}],
  "weather_notes": "one or two sentences",
  "estimated_fuel_tons": 0,
  "alternate_routes": [{{"route_name": "...", "rejection_reason": "..."}}],
  "captain_summary": "3-4 sentence briefing"
}}"""

    try:
        raw = await complete(
            [{"role": "system", "content": prompt}, {"role": "user", "content": "Generate the report."}],
            temperature=0.1,
            max_tokens=900,
        )
    except LLMUnavailableError as exc:
        raise HTTPException(status_code=503, detail=f"Route analysis AI is unavailable: {exc}. Please retry.") from exc

    report = extract_json(raw)
    if not report:
        raise HTTPException(status_code=502, detail="The AI returned an unreadable route report. Try again.")

    basic = report.get("basic_info") or {}
    # Trust the model for the shape of the route, but keep the numbers physically sane
    try:
        distance = float(basic.get("distance_nm") or 0)
    except (TypeError, ValueError):
        distance = 0.0
    if not (gc_nm <= distance <= gc_nm * 2.5):
        distance = gc_nm * 1.15
    distance = round(distance)
    days = round(distance / data.vessel_speed / 24, 1)

    llm_risk = str(basic.get("risk_level", "")).upper()
    wave_risk = _risk_from_waves(max(waves))
    order = ["SAFE", "CAUTION", "DANGER"]
    risk_level = max(llm_risk if llm_risk in order else "CAUTION", wave_risk, key=order.index)

    try:
        fuel = round(float(report.get("estimated_fuel_tons") or 0))
    except (TypeError, ValueError):
        fuel = 0
    if fuel <= 0:
        # Rough container-ship figure: ~60 t/day at 20 kn, scaling with speed cubed
        fuel = round(days * 60 * (data.vessel_speed / 20) ** 3)

    origin_name = (basic.get("origin") or {}).get("name") or "Origin"
    dest_name = (basic.get("destination") or {}).get("name") or "Destination"

    return {
        "basic_info": {
            "origin": {"name": origin_name, "coordinates": f"{data.start_lat:.4f}, {data.start_lng:.4f}"},
            "destination": {"name": dest_name, "coordinates": f"{data.end_lat:.4f}, {data.end_lng:.4f}"},
            "primary_route_name": basic.get("primary_route_name") or f"{origin_name} → {dest_name}",
            "distance_nm": distance,
            "great_circle_nm": round(gc_nm),
            "estimated_time_days": days,
            "speed_knots": data.vessel_speed,
            "risk_level": risk_level,
        },
        "risk_breakdown": report.get("risk_breakdown") or [],
        "weather_summary": {
            "avg_wave_height_m": f"{min(waves):.1f}-{max(waves):.1f}",
            "avg_wind_speed_knots": f"{min(winds):.0f}-{max(winds):.0f}",
            "weather_notes": report.get("weather_notes") or "",
            "data_source": "Open-Meteo (live)"
            if all(s["source"] == "open-meteo" for s in samples)
            else "Open-Meteo (partially estimated)",
        },
        "good_to_have": {"fuel_estimation": {"estimated_fuel_tons": fuel}},
        "alternate_routes": report.get("alternate_routes") or [],
        "captain_summary": report.get("captain_summary") or "",
    }


@router.post("/explain-decision")
async def explain_decision(data: RouteComparisonRequest) -> dict[str, Any]:
    prompt = f"""You are a senior maritime navigation officer. Explain why the chosen route beats the alternatives.

CHOSEN: {json.dumps(data.chosen_route)[:3000]}
REJECTED: {json.dumps(data.alternate_routes)[:3000]}
VESSEL SPEED: {data.vessel_speed} kn

Return ONLY JSON:
{{"explain_route_decision": {{
  "chosen_route_reason": "...",
  "rejected_routes": [{{"route_name": "...", "rejection_reason": "..."}}],
  "trade_off_summary": "what was sacrificed, e.g. cost vs safety"
}}}}"""
    fallback = {
        "explain_route_decision": {
            "chosen_route_reason": "Analysis unavailable.",
            "rejected_routes": data.alternate_routes,
            "trade_off_summary": "Manual review required.",
        }
    }
    try:
        raw = await complete(
            [{"role": "system", "content": prompt}, {"role": "user", "content": "Explain the decision."}],
            temperature=0.2,
            max_tokens=600,
        )
    except LLMUnavailableError:
        return fallback
    parsed = extract_json(raw)
    if not parsed or "explain_route_decision" not in parsed:
        return fallback
    return parsed
