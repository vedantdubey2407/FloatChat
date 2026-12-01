"""Health and status endpoints (also useful for waking a sleeping Render instance)."""

from datetime import datetime, timezone
from typing import Any

import httpx
from fastapi import APIRouter

from ..config import VERSION, settings
from ..services.marine import http_client

router = APIRouter(tags=["system"])


@router.get("/")
async def root() -> dict[str, str]:
    return {"status": "FloatChat API online", "version": VERSION, "docs": "/docs"}


@router.get("/health")
async def health() -> dict[str, Any]:
    return {
        "status": "healthy",
        "version": VERSION,
        "llm_configured": bool(settings.llm_api_key),
        "model": settings.llm_model,
        "fallback_models": settings.llm_fallback_models,
        "timestamp": datetime.now(timezone.utc).isoformat(),
    }


@router.get("/api-status")
async def api_status() -> dict[str, str]:
    """Reachability of the free upstream data APIs (does not spend LLM credits)."""

    async def check(url: str) -> str:
        try:
            resp = await http_client().get(url, timeout=6.0)
            return "healthy" if resp.status_code < 500 else "unhealthy"
        except httpx.HTTPError:
            return "unreachable"

    return {
        "llm": "configured" if settings.llm_api_key else "missing API key",
        "llm_models": ", ".join(settings.llm_models),
        "obis": await check("https://api.obis.org/v3/taxon/Aurelia%20aurita"),
        "open_meteo_marine": await check(
            "https://marine-api.open-meteo.com/v1/marine?latitude=0&longitude=-30&current=wave_height"
        ),
    }
