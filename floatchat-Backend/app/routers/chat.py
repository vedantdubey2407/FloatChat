"""Conversational assistant that can also steer the globe camera.

The server keeps no per-user state: the client sends its active route (mission),
current camera position and recent chat history with every message.
"""

import json
import logging
import re

from fastapi import APIRouter

from ..llm import LLMUnavailableError, complete
from ..schemas import CameraState, ChatRequest, ChatResponse, FlyToCommand
from ..services.geo import format_coord, geocode

logger = logging.getLogger("floatchat.chat")
router = APIRouter(tags=["chat"])

ZOOM_IN_RE = re.compile(r"\bzoom(?:\s+me)?\s+in\b", re.IGNORECASE)
ZOOM_OUT_RE = re.compile(r"\bzoom(?:\s+me)?\s+out\b", re.IGNORECASE)
LOOKUP_RE = re.compile(r"\[LOOKUP:\s*([^\]]+)\]")
COMMAND_RE = re.compile(r"\[COMMAND:\s*(\{.*?\})\s*\]", re.DOTALL)

SYSTEM_PROMPT = """You are FloatChat, an ocean mission controller and marine knowledge assistant
embedded next to a 3D globe.

{mission_context}

RULES
1. Route questions: if the user asks about the current route / origin / destination, use the ACTIVE ROUTE data above.
2. Planning a new route: if the user asks you to plan a route between two places, reply exactly:
   "To plan a route, click 'Route Planner' and select two points on the globe."
3. Navigation: ONLY when the user explicitly asks to move the map ("zoom to", "go to", "show me",
   "fly to", "take me to", "navigate to" a place), reply with just: [LOOKUP: <place name>]
   Never use LOOKUP for informational questions such as "where do dolphins live?".
4. To point the camera at the active route's origin or destination, append
   [COMMAND: {{"lat": <lat>, "lng": <lng>, "zoom": 0.8}}] to your answer.
5. Otherwise answer marine biology, oceanography, climate, shipping and geography questions directly
   and concisely (2-4 sentences). You do NOT have live weather data; say so if asked.
6. For location questions you may end with: "Would you like me to show you <place> on the map?"
"""


def _mission_context(req: ChatRequest) -> str:
    if not req.mission:
        return "ACTIVE ROUTE: none."
    m = req.mission
    return (
        "ACTIVE ROUTE:\n"
        f"- Origin: {m.origin.name} ({format_coord(m.origin.lat, m.origin.lng)}; lat={m.origin.lat:.3f}, lng={m.origin.lng:.3f})\n"
        f"- Destination: {m.destination.name} ({format_coord(m.destination.lat, m.destination.lng)}; "
        f"lat={m.destination.lat:.3f}, lng={m.destination.lng:.3f})\n"
        f"- Summary: {m.summary or 'n/a'}"
    )


def _relative_zoom(camera: CameraState, factor: float, reply: str) -> ChatResponse:
    zoom = min(max(camera.zoom * factor, 0.15), 2.5)
    return ChatResponse(reply=reply, command=FlyToCommand(lat=camera.lat, lng=camera.lng, zoom=zoom))


@router.post("/chat", response_model=ChatResponse)
async def chat(req: ChatRequest) -> ChatResponse:
    camera = req.camera or CameraState()

    # Cheap deterministic commands don't need the model
    if ZOOM_IN_RE.search(req.message):
        return _relative_zoom(camera, 0.6, "Zooming in.")
    if ZOOM_OUT_RE.search(req.message):
        return _relative_zoom(camera, 1.4, "Pulling back to a wider view.")

    messages = [{"role": "system", "content": SYSTEM_PROMPT.format(mission_context=_mission_context(req))}]
    for turn in req.history[-8:]:
        messages.append({"role": "user" if turn.role == "user" else "assistant", "content": turn.text})
    messages.append({"role": "user", "content": req.message})

    try:
        raw_reply = await complete(messages, temperature=0.2, max_tokens=400)
    except LLMUnavailableError as exc:
        logger.warning("Chat unavailable: %s", exc)
        return ChatResponse(reply="⚠️ The AI assistant is unavailable right now. Please try again in a moment.")

    lookup = LOOKUP_RE.search(raw_reply)
    if lookup:
        place = lookup.group(1).strip()
        coords = await geocode(place)
        if not coords:
            return ChatResponse(reply=f"I couldn't find '{place}' on the charts.")
        return ChatResponse(
            reply=f"Flying to {place} ({format_coord(coords['lat'], coords['lng'])}).",
            command=FlyToCommand(lat=coords["lat"], lng=coords["lng"], zoom=0.6),
        )

    command = None
    cmd_match = COMMAND_RE.search(raw_reply)
    if cmd_match:
        try:
            payload = json.loads(cmd_match.group(1))
            command = FlyToCommand(
                lat=float(payload["lat"]), lng=float(payload["lng"]), zoom=float(payload.get("zoom", 0.8))
            )
        except (ValueError, KeyError, TypeError) as exc:
            logger.info("Ignoring malformed COMMAND from model: %s", exc)
        raw_reply = raw_reply.replace(cmd_match.group(0), "").strip()

    return ChatResponse(reply=raw_reply or "Done.", command=command)
