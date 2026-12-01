"""Marine Bio engine: species profiles, OBIS occurrence maps, habitat suitability simulation."""

import logging
import re
from datetime import datetime
from typing import Any

from fastapi import APIRouter

from ..llm import LLMUnavailableError, complete, extract_json
from ..schemas import (
    SpeciesInfoResponse,
    SpeciesMapResponse,
    SpeciesQuery,
    SuitabilityQuery,
    SuitabilityResponse,
)
from ..services.marine import get_conditions
from ..services.obis import ObisError, fetch_occurrences

logger = logging.getLogger("floatchat.species")
router = APIRouter(tags=["marine-bio"])

BINOMIAL_RE = re.compile(r"^[A-Z][a-z]+ [a-z]+(?: [a-z]+)?$")
# A number not directly preceded by a digit, so "10-25" -> 10, 25 (not 10, -25)
NUMBER_RE = re.compile(r"(?<![\d.])-?\d+(?:\.\d+)?")

# IPCC-style presets added on top of the user's manual offsets
YEAR_PRESETS: dict[str, dict[str, float]] = {
    "Current": {"temp": 0.0, "ph": 0.0, "oxy": 0.0, "fish": 0.0, "poll": 0.0},
    "2030": {"temp": 0.5, "ph": -0.05, "oxy": -1.0, "fish": 0.3, "poll": 0.0},
    "2050": {"temp": 1.5, "ph": -0.15, "oxy": -2.0, "fish": 0.5, "poll": 0.3},
    "2100": {"temp": 3.0, "ph": -0.3, "oxy": -5.0, "fish": 0.5, "poll": 0.6},
}


def parse_temp_range(temp_str: str) -> tuple[float, float, str]:
    """'10-25°C' -> (10, 25, '10.0°C – 25.0°C'). Falls back to 10–25 °C if nothing parses."""
    text = temp_str.replace("−", "-").replace("–", " ").replace("—", " ")
    nums = [float(n) for n in NUMBER_RE.findall(text)]
    if "°f" in text.lower() or "fahrenheit" in text.lower():
        nums = [(n - 32) * 5 / 9 for n in nums]
    if len(nums) >= 2:
        lo, hi = min(nums[:2]), max(nums[:2])
    elif len(nums) == 1:
        lo, hi = nums[0] - 5, nums[0] + 5
    else:
        lo, hi = 10.0, 25.0
    return lo, hi, f"{lo:.1f}°C – {hi:.1f}°C"


def _level(value: float, labels: list[str]) -> str:
    return labels[min(int(value * len(labels)), len(labels) - 1)]


def _season(lat: float, month: int) -> str:
    north = {12: "Winter", 1: "Winter", 2: "Winter", 3: "Spring", 4: "Spring", 5: "Spring",
             6: "Summer", 7: "Summer", 8: "Summer", 9: "Autumn", 10: "Autumn", 11: "Autumn"}
    flip = {"Winter": "Summer", "Summer": "Winter", "Spring": "Autumn", "Autumn": "Spring"}
    season = north[month]
    return season if lat >= 0 else flip[season]


@router.post("/species-info", response_model=SpeciesInfoResponse)
async def species_info(data: SpeciesQuery) -> SpeciesInfoResponse:
    prompt = """You are a marine biologist. Return ONLY a JSON object with these string fields:
scientific_name, common_name, habitat_type, depth_range, temperature_preference (as a numeric range
in °C, e.g. "10-25°C"), educational_brief (2 sentences), detailed_explanation (Markdown, 3-5 short
paragraphs with headings covering habitat, behaviour, diet and conservation status).
If the query is not a real marine organism, set scientific_name to "UNKNOWN"."""
    try:
        raw = await complete(
            [{"role": "system", "content": prompt}, {"role": "user", "content": f"Species: {data.query}"}],
            temperature=0.3,
            max_tokens=1200,
        )
        parsed = extract_json(raw)
        if not parsed:
            raise ValueError("The AI returned an unreadable species profile.")
    except (LLMUnavailableError, ValueError) as exc:
        return SpeciesInfoResponse(
            scientific_name="Unknown", common_name=data.query, habitat_type="N/A", depth_range="N/A",
            temperature_preference="N/A", educational_brief="", detailed_explanation="", error=str(exc),
        )

    fields = SpeciesInfoResponse.model_fields
    clean = {k: str(parsed.get(k) or "Unknown") for k in fields if k != "error"}
    if clean["scientific_name"].upper() == "UNKNOWN":
        clean["error"] = f"'{data.query}' doesn't look like a known marine species. Try a more specific name."
    return SpeciesInfoResponse(**clean)


async def _resolve_scientific_name(query: str) -> str:
    if BINOMIAL_RE.match(query):
        return query
    prompt = f"""Give the scientific (binomial) name for the marine organism '{query}'.
Return ONLY the name. If the query is too generic (e.g. "jellyfish") or unknown, return UNKNOWN.
Examples: "moon jellyfish" -> Aurelia aurita; "great white shark" -> Carcharodon carcharias."""
    name = await complete([{"role": "user", "content": prompt}], temperature=0.0, max_tokens=30)
    return name.strip().strip(".\"'`*").splitlines()[0].strip()


@router.post("/species-map", response_model=SpeciesMapResponse)
async def species_map(data: SpeciesQuery) -> SpeciesMapResponse:
    try:
        scientific_name = await _resolve_scientific_name(data.query)
    except LLMUnavailableError as exc:
        return SpeciesMapResponse(scientific_name=data.query, count=0, points=[], error=str(exc))

    if "UNKNOWN" in scientific_name.upper() or len(scientific_name) < 3:
        return SpeciesMapResponse(
            scientific_name="Unknown", count=0, points=[],
            error="Species name is too generic. Try a specific name such as 'Aurelia aurita'.",
        )

    try:
        total, points = await fetch_occurrences(scientific_name)
    except ObisError as exc:
        return SpeciesMapResponse(scientific_name=scientific_name, count=0, points=[], error=str(exc))

    if not points:
        return SpeciesMapResponse(
            scientific_name=scientific_name, count=0, points=[],
            error=f"No OBIS occurrence records with coordinates were found for '{scientific_name}'.",
        )
    return SpeciesMapResponse(scientific_name=scientific_name, count=total, points=points)


@router.post("/analyze-suitability", response_model=SuitabilityResponse)
async def analyze_suitability(data: SuitabilityQuery) -> SuitabilityResponse:
    min_temp, max_temp, bio_range = parse_temp_range(data.species_temp_str)
    conditions = await get_conditions(data.lat, data.lng)
    preset = YEAR_PRESETS[data.year]

    live_temp = conditions["temp"]
    sim_temp = live_temp + data.temp_offset + preset["temp"]
    sim_ph = 8.1 + data.ph_offset + preset["ph"]
    sim_oxy = 100 + data.oxygen_offset + preset["oxy"]
    sim_fish = max(data.fishing_pressure, preset["fish"])
    sim_poll = max(data.pollution_level, preset["poll"])

    # Thermal suitability: inside the range, within 3 °C of an edge, or outside it
    if min_temp <= sim_temp <= max_temp:
        score = "HIGH" if min_temp + 1 <= sim_temp <= max_temp - 1 else "MEDIUM"
    elif min_temp - 3 <= sim_temp <= max_temp + 3:
        score = "MEDIUM"
    else:
        score = "LOW"

    fish_text = _level(sim_fish, ["Low", "Moderate", "High", "Critical"])
    poll_text = _level(sim_poll, ["Clean", "Low", "Moderate", "Severe"])

    climate_impacts: list[str] = []
    if sim_temp > max_temp:
        climate_impacts.append(f"Temperature exceeds the species' range by {sim_temp - max_temp:.1f}°C")
    elif sim_temp < min_temp:
        climate_impacts.append(f"Temperature is below the species' range by {min_temp - sim_temp:.1f}°C")
    if sim_ph < 7.95:
        climate_impacts.append(f"Ocean acidification lowers pH to {sim_ph:.2f}")
    if sim_oxy < 97:
        climate_impacts.append(f"Dissolved oxygen at {sim_oxy:.0f}% of today's baseline")
    if sim_fish >= 0.5:
        climate_impacts.append(f"{fish_text} fishing pressure on the population")
    if sim_poll >= 0.5:
        climate_impacts.append(f"{poll_text} pollution degrading habitat")

    prompt = f"""You are a marine scientist. Return ONLY JSON:
{{"survival_chance": "High | Moderate | Low | Critical",
  "population_trend": "Increasing | Stable | Declining | Collapsing",
  "key_risk": "Thermal Stress | Acidification | Overfishing | Habitat Loss | Deoxygenation | None",
  "explanation": "One or two sentences on the main pressure."}}

Species thermal range: {bio_range}
Scenario {data.year}: water {sim_temp:.1f}°C (today {live_temp:.1f}°C), pH {sim_ph:.2f}, oxygen {sim_oxy:.0f}% of baseline,
fishing pressure {fish_text}, pollution {poll_text}. Thermal suitability score: {score}."""

    prediction: dict[str, Any] | None = None
    try:
        raw = await complete([{"role": "user", "content": prompt}], temperature=0.0, max_tokens=200)
        prediction = extract_json(raw)
    except LLMUnavailableError as exc:
        logger.info("Suitability prediction falling back to rules: %s", exc)
    if not prediction:
        # Rule-based fallback so the UI still gets a coherent answer
        survival = {"HIGH": "High", "MEDIUM": "Moderate", "LOW": "Low"}[score]
        if len(climate_impacts) >= 3:
            survival = "Critical" if score == "LOW" else "Low"
        prediction = {
            "survival_chance": survival,
            "population_trend": "Stable" if survival == "High" else "Declining",
            "key_risk": "Thermal Stress" if score != "HIGH" else ("Overfishing" if sim_fish >= 0.5 else "None"),
            "explanation": climate_impacts[0] if climate_impacts else "Conditions sit within the species' preferred range.",
        }
    for key, default in (("survival_chance", "Unknown"), ("population_trend", "Unknown"),
                         ("key_risk", "Unknown"), ("explanation", "")):
        prediction.setdefault(key, default)

    reason = f"Species adapted to {bio_range}. Water now {live_temp:.1f}°C"
    if abs(sim_temp - live_temp) > 0.05:
        reason += f", projected {sim_temp:.1f}°C"
    reason += f". Primary risk: {prediction['key_risk']}."

    season = _season(data.lat, datetime.now().month)
    live_waves = round(conditions["wave_height"], 1)
    live_wind = round(conditions["wind_speed"], 1)
    source = "Open-Meteo live sea-surface data" if conditions["source"] == "open-meteo" else "Latitude-based estimate (no ocean data at this point)"

    return SuitabilityResponse(
        status="success",
        score=score,
        env={
            "live_temp": round(live_temp, 1),
            "sim_temp": round(sim_temp, 1),
            "sim_ph": round(sim_ph, 2),
            "sim_oxy": round(sim_oxy, 1),
            "sim_fish": fish_text,
            "sim_poll": poll_text,
            "year": data.year,
            "bio_range": bio_range,
            "season": season,
            "live_waves": live_waves,
            "live_wind": live_wind,
        },
        prediction=prediction,
        reason=reason,
        climate_impacts=climate_impacts or None,
        live_waves=live_waves,
        live_wind=live_wind,
        season=season,
        bio_range=bio_range,
        data_source=source,
    )
