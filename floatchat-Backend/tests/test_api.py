"""Offline tests: the LLM and external HTTP APIs are mocked, so no keys or network are needed.

Run from floatchat-Backend/:  python -m pytest -q
"""

import json

import pytest
from fastapi.testclient import TestClient

from app import llm
from app.main import app
from app.routers import chat as chat_router
from app.routers import navigation, species
from app.services.geo import haversine_nm


@pytest.fixture
def client():
    return TestClient(app)


@pytest.fixture
def fake_conditions(monkeypatch):
    async def _conditions(lat, lng):
        return {"temp": 18.0, "wave_height": 1.2, "wind_wave": 0.4, "wind_speed": 12.0, "source": "open-meteo"}

    monkeypatch.setattr(navigation, "get_conditions", _conditions)
    monkeypatch.setattr(species, "get_conditions", _conditions)


def mock_llm(monkeypatch, reply):
    async def _complete(messages, **kwargs):
        if isinstance(reply, Exception):
            raise reply
        return reply

    for module in (chat_router, navigation, species):
        monkeypatch.setattr(module, "complete", _complete)


# ---------------------------------------------------------------- helpers


def test_parse_temp_range_handles_hyphenated_ranges():
    assert species.parse_temp_range("10-25°C")[:2] == (10.0, 25.0)
    assert species.parse_temp_range("-2 to 30 °C")[:2] == (-2.0, 30.0)
    assert species.parse_temp_range("around 20")[:2] == (15.0, 25.0)
    assert species.parse_temp_range("unknown")[:2] == (10.0, 25.0)


def test_extract_json_from_fenced_reply():
    assert llm.extract_json('Sure!\n```json\n{"a": 1}\n```') == {"a": 1}
    assert llm.extract_json("no json here") is None


def test_haversine_mumbai_to_sydney():
    # Roughly 5,500 nm great-circle
    assert 5300 < haversine_nm(19.0, 72.8, -33.8, 151.2) < 5700


# ---------------------------------------------------------------- endpoints


def test_health(client):
    body = client.get("/health").json()
    assert body["status"] == "healthy"


def test_chat_zoom_in_uses_client_camera_without_llm(client, monkeypatch):
    mock_llm(monkeypatch, AssertionError("LLM should not be called"))
    res = client.post("/chat", json={"message": "zoom in", "camera": {"lat": 10, "lng": 20, "zoom": 2.0}})
    cmd = res.json()["command"]
    assert cmd == {"type": "fly_to", "lat": 10, "lng": 20, "zoom": pytest.approx(1.2)}


def test_chat_lookup_geocodes(client, monkeypatch):
    mock_llm(monkeypatch, "[LOOKUP: Tokyo]")

    async def _geocode(place):
        return {"lat": 35.68, "lng": 139.69}

    monkeypatch.setattr(chat_router, "geocode", _geocode)
    body = client.post("/chat", json={"message": "fly to Tokyo"}).json()
    assert body["command"]["lat"] == 35.68
    assert "Tokyo" in body["reply"]


def test_chat_strips_command_tag_and_uses_mission(client, monkeypatch):
    captured = {}

    async def _complete(messages, **kwargs):
        captured["system"] = messages[0]["content"]
        return 'Your destination is Sydney. [COMMAND: {"lat": -33.8, "lng": 151.2, "zoom": 0.8}]'

    monkeypatch.setattr(chat_router, "complete", _complete)
    mission = {
        "origin": {"lat": 19.0, "lng": 72.8, "name": "Mumbai"},
        "destination": {"lat": -33.8, "lng": 151.2, "name": "Sydney"},
        "summary": "test",
    }
    body = client.post("/chat", json={"message": "where am I going?", "mission": mission}).json()
    assert "Sydney" in captured["system"]
    assert body["reply"] == "Your destination is Sydney."
    assert body["command"]["lat"] == -33.8


def test_chat_survives_llm_outage(client, monkeypatch):
    mock_llm(monkeypatch, llm.LLMUnavailableError("down"))
    body = client.post("/chat", json={"message": "hello"}).json()
    assert "unavailable" in body["reply"]
    assert body["command"] is None


def test_plan_route_uses_computed_distance(client, monkeypatch, fake_conditions):
    report = {
        "basic_info": {"origin": {"name": "Mumbai"}, "destination": {"name": "Sydney"},
                       "primary_route_name": "Via Indian Ocean", "distance_nm": 99, "risk_level": "SAFE"},
        "risk_breakdown": [], "weather_notes": "calm", "estimated_fuel_tons": 0,
        "alternate_routes": [{"route_name": "Alt", "rejection_reason": "longer"}], "captain_summary": "ok",
    }
    mock_llm(monkeypatch, json.dumps(report))
    body = client.post("/plan-route", json={"start_lat": 19.0, "start_lng": 72.8, "end_lat": -33.8, "end_lng": 151.2}).json()
    info = body["basic_info"]
    # The model's absurd 99 nm is replaced with a physically possible distance
    assert info["distance_nm"] >= info["great_circle_nm"] > 5000
    assert info["estimated_time_days"] == round(info["distance_nm"] / 20 / 24, 1)
    assert body["good_to_have"]["fuel_estimation"]["estimated_fuel_tons"] > 0


def test_plan_route_reports_llm_outage(client, monkeypatch, fake_conditions):
    mock_llm(monkeypatch, llm.LLMUnavailableError("down"))
    res = client.post("/plan-route", json={"start_lat": 0, "start_lng": 0, "end_lat": 10, "end_lng": 10})
    assert res.status_code == 503


def test_suitability_year_presets_and_fallback(client, monkeypatch, fake_conditions):
    mock_llm(monkeypatch, llm.LLMUnavailableError("down"))
    payload = {"species_temp_str": "10-25°C", "lat": 10, "lng": 10}
    now = client.post("/analyze-suitability", json={**payload, "year": "Current"}).json()
    future = client.post("/analyze-suitability", json={**payload, "year": "2100"}).json()
    assert now["env"]["sim_temp"] == 18.0
    assert future["env"]["sim_temp"] == 21.0
    assert future["env"]["sim_ph"] < now["env"]["sim_ph"]
    assert now["score"] == "HIGH"
    assert now["prediction"]["survival_chance"] == "High"


def test_species_map_skips_llm_for_scientific_names(client, monkeypatch):
    mock_llm(monkeypatch, AssertionError("LLM should not be called"))

    async def _fetch(name, size=500):
        return 2, [{"lat": 1, "lng": 2}, {"lat": 3, "lng": 4}]

    monkeypatch.setattr(species, "fetch_occurrences", _fetch)
    body = client.post("/species-map", json={"query": "Aurelia aurita"}).json()
    assert body["scientific_name"] == "Aurelia aurita"
    assert body["count"] == 2


# ---------------------------------------------------------------- model fallback


def test_llm_falls_back_to_next_model(monkeypatch):
    import asyncio

    async def _no_sleep(_):
        return None

    monkeypatch.setattr(llm.asyncio, "sleep", _no_sleep)

    from app.config import settings

    calls = []

    async def _once(model, messages, temperature, max_tokens):
        calls.append((model, max_tokens))
        if model == "dead/model":
            raise RuntimeError("provider error")
        return f"answer from {model}"

    monkeypatch.setattr(llm, "_complete_once", _once)
    monkeypatch.setattr(llm, "get_client", lambda: None)
    monkeypatch.setattr(type(settings), "llm_models", property(lambda self: ["dead/model", "openrouter/free"]))

    result = asyncio.run(llm.complete([{"role": "user", "content": "hi"}], max_tokens=100))
    assert result == "answer from openrouter/free"
    # The dead model is retried, then the fallback answers
    assert [c[0] for c in calls] == ["dead/model"] * llm.ATTEMPTS_PER_MODEL + ["openrouter/free"]
    assert all(c[1] >= llm.MIN_MAX_TOKENS for c in calls)


def test_llm_raises_when_every_model_fails(monkeypatch):
    import asyncio

    async def _no_sleep(_):
        return None

    monkeypatch.setattr(llm.asyncio, "sleep", _no_sleep)

    from app.config import settings

    async def _once(model, messages, temperature, max_tokens):
        raise RuntimeError("down")

    monkeypatch.setattr(llm, "_complete_once", _once)
    monkeypatch.setattr(llm, "get_client", lambda: None)
    monkeypatch.setattr(type(settings), "llm_models", property(lambda self: ["a/one", "b/two"]))

    with pytest.raises(llm.LLMUnavailableError):
        asyncio.run(llm.complete([{"role": "user", "content": "hi"}]))


def test_default_model_chain_is_deduplicated():
    from app.config import Settings

    s = Settings(llm_model="openrouter/free", llm_fallback_models=["openrouter/free", "x/y:free"])
    assert s.llm_models == ["openrouter/free", "x/y:free"]


def test_route_503_explains_reason(client, monkeypatch, fake_conditions):
    mock_llm(monkeypatch, llm.LLMUnavailableError("the free model is rate-limited right now"))
    res = client.post("/plan-route", json={"start_lat": 0, "start_lng": 0, "end_lat": 10, "end_lng": 10})
    assert res.status_code == 503
    assert "rate-limited" in res.json()["detail"]
