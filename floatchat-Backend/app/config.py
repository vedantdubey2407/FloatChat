"""Runtime configuration, read once from environment variables (.env supported)."""

import os
from dataclasses import dataclass, field

from dotenv import load_dotenv

load_dotenv()

VERSION = "5.2.0"


def _split_csv(value: str) -> list[str]:
    return [item.strip().rstrip("/") for item in value.split(",") if item.strip()]


@dataclass(frozen=True)
class Settings:
    # LLM (OpenRouter by default, any OpenAI-compatible endpoint works)
    llm_api_key: str = field(
        default_factory=lambda: os.getenv("OPENROUTER_API_KEY") or os.getenv("OPENAI_API_KEY") or ""
    )
    llm_base_url: str = field(
        default_factory=lambda: os.getenv("OPENAI_BASE_URL", "https://openrouter.ai/api/v1")
    )
    # Primary model. "openrouter/free" is OpenRouter's Free Models Router: it picks a
    # currently-available free model, so a single model being retired can't break the app.
    llm_model: str = field(default_factory=lambda: os.getenv("LLM_MODEL", "openrouter/free").strip())
    # Tried in order if the primary model errors, is rate-limited or returns nothing
    llm_fallback_models: list[str] = field(
        default_factory=lambda: _split_csv(os.getenv("LLM_FALLBACK_MODELS", "openrouter/free"))
    )
    llm_timeout_s: float = field(default_factory=lambda: float(os.getenv("LLM_TIMEOUT_S", "45")))

    # Public site URL, sent to OpenRouter as the HTTP-Referer
    site_url: str = field(default_factory=lambda: os.getenv("SITE_URL", "http://localhost:3000"))

    # CORS: comma-separated list of allowed frontend origins, "*" allows any
    allowed_origins: list[str] = field(
        default_factory=lambda: _split_csv(
            os.getenv("ALLOWED_ORIGINS", "http://localhost:3000,https://float-chat-kohl.vercel.app")
        )
    )

    # Nominatim requires an identifying user agent
    geocoder_user_agent: str = field(
        default_factory=lambda: os.getenv("GEOCODER_USER_AGENT", "floatchat-marine-engine/5.1")
    )

    # Default vessel speed (knots) for route timing
    vessel_speed_kn: float = 20.0

    @property
    def llm_models(self) -> list[str]:
        """Primary model followed by fallbacks, without duplicates."""
        ordered = [self.llm_model, *self.llm_fallback_models]
        return list(dict.fromkeys(m for m in ordered if m))


settings = Settings()
