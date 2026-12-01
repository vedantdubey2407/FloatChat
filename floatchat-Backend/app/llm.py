"""Thin wrapper around the OpenAI-compatible client plus helpers for parsing model output."""

import asyncio
import json
import logging
import re
from typing import Any, Optional

import openai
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
            max_retries=0,  # retries are handled in complete()
            default_headers={"HTTP-Referer": settings.site_url, "X-Title": "FloatChat"},
        )
    return _client


# Free "reasoning" models think before answering and that thinking counts against
# max_tokens. Long prompts (e.g. route reports) could use the whole budget on thinking
# and return an empty answer, so keep a generous floor and ask for low reasoning effort.
MIN_MAX_TOKENS = 4000
# openrouter/free picks a different free model each call, so retrying usually helps
ATTEMPTS_PER_MODEL = 3


def describe_error(exc: Exception) -> str:
    """Short, user-safe reason for an LLM failure (no secrets, no raw payloads)."""
    if isinstance(exc, openai.AuthenticationError):
        return "the API key was rejected (check OPENROUTER_API_KEY)"
    if isinstance(exc, openai.PermissionDeniedError):
        return "the API key isn't allowed to use this model"
    if isinstance(exc, openai.RateLimitError):
        return "the free model is rate-limited right now"
    if isinstance(exc, openai.NotFoundError):
        return "the configured model no longer exists"
    if isinstance(exc, openai.APITimeoutError):
        return "the model took too long to answer"
    if isinstance(exc, openai.APIStatusError):
        return f"the AI provider returned HTTP {exc.status_code}"
    if isinstance(exc, openai.APIConnectionError):
        return "couldn't connect to the AI provider"
    if isinstance(exc, LLMUnavailableError):
        return str(exc)
    return type(exc).__name__


async def _complete_once(model: str, messages: list[dict[str, str]], temperature: float, max_tokens: int) -> str:
    response = await get_client().chat.completions.create(
        model=model,
        messages=messages,
        temperature=temperature,
        max_tokens=max_tokens,
        # OpenRouter-specific: keep thinking short on reasoning models (ignored by others)
        extra_body={"reasoning": {"effort": "low", "exclude": True}},
    )
    content = (response.choices[0].message.content or "").strip() if response.choices else ""
    # Some reasoning models wrap their chain of thought in <think> tags
    content = re.sub(r"<think>.*?</think>", "", content, flags=re.DOTALL).strip()
    if not content:
        served_by = getattr(response, "model", model)
        raise LLMUnavailableError(f"the model ({served_by}) returned an empty answer")
    return content


async def complete(
    messages: list[dict[str, str]],
    *,
    temperature: float = 0.2,
    max_tokens: Optional[int] = None,
) -> str:
    """Run a chat completion, retrying and falling back through settings.llm_models."""
    get_client()  # raises early if no API key is configured
    limit = max(max_tokens or 0, MIN_MAX_TOKENS)
    reasons: list[str] = []
    for model in settings.llm_models:
        for attempt in range(1, ATTEMPTS_PER_MODEL + 1):
            try:
                return await _complete_once(model, messages, temperature, limit)
            except (openai.AuthenticationError, openai.PermissionDeniedError) as exc:
                # Retrying won't fix a bad key
                logger.error("LLM auth error on %s: %s", model, exc)
                raise LLMUnavailableError(describe_error(exc)) from exc
            except Exception as exc:  # retired model, rate limit, provider error, empty reply
                reason = describe_error(exc)
                logger.warning("LLM %s attempt %d failed: %s (%s)", model, attempt, reason, exc)
                reasons.append(reason)
                if isinstance(exc, openai.NotFoundError):
                    break  # this model is gone; move to the next one
                if attempt < ATTEMPTS_PER_MODEL:
                    await asyncio.sleep(1.5 * attempt)
    raise LLMUnavailableError(reasons[-1] if reasons else "no model configured")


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
