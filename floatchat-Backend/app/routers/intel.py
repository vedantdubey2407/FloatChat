"""War Room and Situation Room AI reports."""

import json
import logging
from collections import Counter
from datetime import datetime, timezone
from typing import Any

from fastapi import APIRouter, HTTPException

from ..llm import LLMUnavailableError, complete, strip_markdown_fence
from ..schemas import SituationSnapshot, StormPayload
from ..services.geo import format_coord

logger = logging.getLogger("floatchat.intel")
router = APIRouter(tags=["intelligence"])


def _threat_level(wind: int) -> str:
    if wind >= 96:
        return "CRITICAL"
    if wind >= 64:
        return "HIGH"
    if wind >= 34:
        return "MODERATE"
    return "LOW"


@router.post("/analyze")
async def analyze_storm(data: StormPayload) -> dict[str, Any]:
    """Tactical SITREP for one historical storm in the War Room replay."""
    prompt = f"""You are a senior naval intelligence officer. Write a short tactical SITREP in Markdown.

DATA (historical replay, NOAA HURDAT2)
- Storm: {data.name} ({data.category}), phase: {data.lifecycle}
- Max sustained wind: {data.wind} kt
- Position: {format_coord(data.lat, data.lng)}
- Simulated commercial vessels inside the storm radius: {data.affected_ships}

GUIDANCE
- High wind -> hull stress, green water, capsize risk; recommend minimum safe distance.
- Low wind but many vessels -> traffic congestion and collision risk.
- Use headings: ### Situation, ### Threat Assessment, ### Recommended Actions. Under 200 words."""
    try:
        sitrep = await complete(
            [{"role": "system", "content": prompt}, {"role": "user", "content": "Generate SITREP."}],
            temperature=0.2,
            max_tokens=500,
        )
    except LLMUnavailableError as exc:
        raise HTTPException(status_code=503, detail=f"AI analyst is unavailable: {exc}. Please retry.") from exc

    return {
        "status": "analysis_complete",
        "sitrep": strip_markdown_fence(sitrep),
        "metadata": {
            "storm_name": data.name,
            "analysis_timestamp": datetime.now(timezone.utc).isoformat(),
            "threat_level": _threat_level(data.wind),
        },
    }


@router.post("/analyze-situation")
async def analyze_situation(data: SituationSnapshot) -> dict[str, str]:
    """Strategic SITREP for whatever the user has placed on the Situation Room globe."""
    if not data.entities:
        return {
            "analysis": "## NEXUS SITREP\nNo assets on the map yet. Deploy ships and threats on the globe, then request a report."
        }

    counts = Counter(e.type for e in data.entities)
    entity_list = [
        {"type": e.type, "name": e.name, "position": format_coord(e.position.lat, e.position.lng), "radius_nm": e.radiusNm}
        for e in data.entities
    ]
    interaction_log = [{"type": i.type, "desc": i.description, "severity": i.severityScore} for i in data.active_interactions]

    prompt = f"""You are NEXUS, a strategic naval intelligence AI.

The commander's map shows: {counts.get('SHIP', 0)} ships, {counts.get('PIRACY', 0)} piracy zones,
{counts.get('STORM', 0)} storms, {counts.get('POLITICAL', 0)} sanctioned/political zones.
GLOBAL RISK SCORE: {data.global_risk_score} (sum of active interaction severities; 0 = no ship inside a threat zone).

If the risk score is 0 but threats exist, do NOT say "all clear": say vigilance is required and discuss proximity.
If the risk score is above 0, focus on the active interactions first.

Write Markdown with exactly these sections:
## NEXUS SITREP
**GLOBAL RISK SCORE:** {data.global_risk_score}
### 1. Tactical Overview
### 2. Critical Intersections
### 3. Threat Prioritisation
### 4. Strategic Recommendations
### 5. Predictive Outlook
Keep it under 300 words."""
    user_content = (
        f"ENTITIES: {json.dumps(entity_list)}\n"
        f"ACTIVE INTERACTIONS: {json.dumps(interaction_log) if interaction_log else 'none'}"
    )
    try:
        analysis = await complete(
            [{"role": "system", "content": prompt}, {"role": "user", "content": user_content}],
            temperature=0.2,
            max_tokens=800,
        )
    except LLMUnavailableError as exc:
        raise HTTPException(status_code=503, detail=f"NEXUS AI is unavailable: {exc}. Please retry.") from exc
    return {"analysis": strip_markdown_fence(analysis)}
