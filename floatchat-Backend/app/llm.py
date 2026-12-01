"""Thin wrapper around the OpenAI-compatible client plus helpers for parsing model output."""

import json
import logging
import re
from typing import Any, Optional

from openai import AsyncOpenAI

from .config import settings

logger = logging.getLogger("floatchat.llm")


class LLMUnavailableError(RuntimeError):
    """Raised when the model cannot be reached or no API key is configured."""


_client: Optional[AsyncOpenAI] = None


def get_client() -> AsyncOpenAI:
    global _client
    if not settings.llm_api_key:
        raise LLMUnavailableError(
            "No LLM API key configured. Set OPENROUTER_API_KEY in the backend environment."
        )
    if _client is None:
        _client = AsyncOpenAI(
            base_url=settings.llm_base_url,
            api_key=settings.llm_api_key,
            timeout=settings.llm_timeout_s,
            max_retries=1,
            default_headers={"HTTP-Referer": settings.site_url, "X-Title": "FloatChat"},
        )
    return _client


# Reasoning models spend tokens "thinking" before answering, so tiny limits can
# produce empty replies. Free models cost nothing, so keep a generous floor.
MIN_MAX_TOKENS = 1500


async def _complete_once(model: str, messages: list[dict[str, str]], temperature: float, max_tokens: int) -> str:
    response = await get_client().chat.completions.create(
        model=model, messages=messages, temperature=temperature, max_tokens=max_tokens
    )
    content = (response.choices[0].message.content or "").strip() if response.choices else ""
    # Some reasoning models wrap their chain of thought in <think> tags
    content = re.sub(r"<think>.*?</think>", "", content, flags=re.DOTALL).strip()
    if not content:
        raise LLMUnavailableError(f"{model} returned an empty response")
    return content


async def complete(
    messages: list[dict[str, str]],
    *,
    temperature: float = 0.2,
    max_tokens: Optional[int] = None,
) -> str:
    """Run a chat completion, falling back through settings.llm_models until one answers."""
    get_client()  # raises early if no API key is configured
    limit = max(max_tokens or 0, MIN_MAX_TOKENS)
    errors: list[str] = []
    for model in settings.llm_models:
        try:
            return await _complete_once(model, messages, temperature, limit)
        except Exception as exc:  # model retired, rate-limited, provider error, empty reply
            logger.warning("LLM model %s failed: %s", model, exc)
            errors.append(f"{model}: {exc}")
    raise LLMUnavailableError("All configured models failed. " + " | ".join(errors)[:500])


def extract_json(raw_text: str) -> Optional[dict[str, Any]]:
    """Pull the first JSON object out of a model reply (handles ``` fences and stray prose)."""
    text = re.sub(r"<think>.*?</think>", "", raw_text or "", flags=re.DOTALL).strip()
    fenced = re.search(r"```(?:json)?\s*(.*?)```", text, flags=re.DOTALL)
    if fenced:
        text = fenced.group(1).strip()

    start, end = text.find("{"), text.rfind("}")
    if start == -1 or end <= start:
        return None
    try:
        parsed = json.loads(text[start : end + 1])
    except json.JSONDecodeError as exc:
        logger.info("Could not parse JSON from model output: %s", exc)
        return None
    return parsed if isinstance(parsed, dict) else None


def strip_markdown_fence(text: str) -> str:
    """Remove a single surrounding ```markdown fence if the model added one."""
    fenced = re.search(r"```(?:markdown|md)?\s*(.*?)```", text, flags=re.DOTALL)
    return fenced.group(1).strip() if fenced else text.strip()
