"""Request/response models shared by the routers."""

from typing import Any, Literal, Optional

from pydantic import BaseModel, Field, field_validator


class GeoPoint(BaseModel):
    lat: float = Field(..., ge=-90, le=90)
    lng: float = Field(..., ge=-180, le=180)


# ---------------------------------------------------------------- chat


class ChatTurn(BaseModel):
    role: Literal["user", "ai"]
    text: str = Field(..., max_length=4000)


class MissionPlace(GeoPoint):
    name: str = "Unknown"


class MissionContext(BaseModel):
    """Active route, sent by the client so the server stays stateless per user."""

    origin: MissionPlace
    destination: MissionPlace
    summary: str = ""


class CameraState(BaseModel):
    lat: float = 0.0
    lng: float = 0.0
    zoom: float = Field(2.2, gt=0)


class ChatRequest(BaseModel):
    message: str = Field(..., min_length=1, max_length=2000)
    history: list[ChatTurn] = Field(default_factory=list, max_length=20)
    mission: Optional[MissionContext] = None
    camera: Optional[CameraState] = None


class FlyToCommand(BaseModel):
    type: Literal["fly_to"] = "fly_to"
    lat: float
    lng: float
    zoom: float


class ChatResponse(BaseModel):
    reply: str
    command: Optional[FlyToCommand] = None


# ---------------------------------------------------------------- navigation


class SentinelRequest(BaseModel):
    context: str = Field(..., max_length=2000)


class RouteRequest(BaseModel):
    start_lat: float = Field(..., ge=-90, le=90)
    start_lng: float = Field(..., ge=-180, le=180)
    end_lat: float = Field(..., ge=-90, le=90)
    end_lng: float = Field(..., ge=-180, le=180)
    vessel_speed: float = Field(20.0, gt=0, le=60)


class RouteComparisonRequest(BaseModel):
    chosen_route: dict[str, Any]
    alternate_routes: list[dict[str, Any]]
    vessel_speed: float = 20.0


# ---------------------------------------------------------------- intelligence


class StormPayload(BaseModel):
    name: str
    wind: int
    lat: float
    lng: float
    category: str
    lifecycle: str
    affected_ships: int = 0


class Entity(BaseModel):
    id: str
    type: str
    name: str
    position: GeoPoint
    radiusNm: float
    severity: str
    attributes: dict[str, Any] = Field(default_factory=dict)


class Interaction(BaseModel):
    entityA: str
    entityB: str
    type: str
    severityScore: int
    description: str


class SituationSnapshot(BaseModel):
    entities: list[Entity] = Field(default_factory=list, max_length=200)
    active_interactions: list[Interaction] = Field(default_factory=list, max_length=500)
    global_risk_score: int = 0


# ---------------------------------------------------------------- species


class SpeciesQuery(BaseModel):
    query: str = Field(..., min_length=1, max_length=120, description="Species name or query")

    @field_validator("query")
    @classmethod
    def validate_query_length(cls, v: str) -> str:
        if len(v.strip()) < 2:
            raise ValueError("Query must be at least 2 characters")
        return v.strip()


class SpeciesInfoResponse(BaseModel):
    scientific_name: str
    common_name: str
    habitat_type: str
    depth_range: str
    temperature_preference: str
    educational_brief: str
    detailed_explanation: str
    error: Optional[str] = None


class SpeciesMapResponse(BaseModel):
    scientific_name: str
    count: int
    points: list[dict[str, Any]]
    error: Optional[str] = None


class SuitabilityQuery(BaseModel):
    species_temp_str: str = Field(..., description="Temperature range string, e.g. '10-25°C'")
    lat: float = Field(..., ge=-90, le=90)
    lng: float = Field(..., ge=-180, le=180)
    year: Literal["Current", "2030", "2050", "2100"] = "Current"
    temp_offset: float = Field(0.0, ge=-5, le=10)
    ph_offset: float = Field(0.0, ge=-1, le=1)
    oxygen_offset: float = Field(0.0, ge=-50, le=50)
    fishing_pressure: float = Field(0.0, ge=0, le=1)
    pollution_level: float = Field(0.0, ge=0, le=1)

    @field_validator("species_temp_str")
    @classmethod
    def validate_temp_str(cls, v: str) -> str:
        if not v or len(v.strip()) < 1:
            raise ValueError("Temperature string must be provided")
        return v.strip()


class SuitabilityResponse(BaseModel):
    status: str
    score: str
    env: dict[str, Any]
    prediction: dict[str, Any]
    reason: Optional[str] = None
    climate_impacts: Optional[list[str]] = None
    live_waves: Optional[float] = None
    live_wind: Optional[float] = None
    season: Optional[str] = None
    bio_range: Optional[str] = None
    data_source: Optional[str] = None
    error: Optional[str] = None
