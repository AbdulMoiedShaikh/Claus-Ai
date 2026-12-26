from __future__ import annotations

import json
import threading
from typing import Any, Iterator

import httpx

from backend.config import OPENROUTER_BASE_URL, get_openrouter_api_key
from backend.gemini_service import (
    CancellationRegistry,
    GeminiNotConfiguredError,
    GeminiRequestError,
    SYSTEM_INSTRUCTION,
)

DEFAULT_OPENROUTER_MODEL = "nvidia/nemotron-3.5-lightning:free"


def _format_messages(history: list[dict[str, Any]], prompt: str) -> list[dict[str, str]]:
    messages: list[dict[str, str]] = [{"role": "system", "content": SYSTEM_INSTRUCTION}]
    for msg in history[-24:]:
        role = msg.get("role")
        content = str(msg.get("content") or "").strip()
        if not content or role not in {"user", "assistant"}:
            continue
        messages.append({"role": role, "content": content})
    messages.append({"role": "user", "content": prompt})
    return messages


def _friendly_http_error(status_code: int, body_text: str) -> tuple[str, bool]:
    detail = ""
    try:
        parsed = json.loads(body_text)
        err = parsed.get("error")
        if isinstance(err, dict) and err.get("message"):
            detail = str(err["message"]).strip()
    except Exception:
        detail = ""

    if status_code in {401, 403}:
        return (
            "Your OpenRouter API key was rejected. Verify OPENROUTER_API_KEY in Settings.",
            False,
        )
    if status_code == 402:
        return (
            "OpenRouter reported insufficient credits for this model. Choose a `:free` Nemotron model or add credits.",
            False,
        )
    if status_code == 404:
        return (
            f"The OpenRouter model was not found{f' ({detail})' if detail else ''}. Choose another Nemotron model in Settings.",
            False,
        )
    if status_code == 429:
        return (
            "OpenRouter rate limit reached for this free model. Wait a moment and retry.",
            True,
        )
    return (
        f"OpenRouter returned an error (HTTP {status_code}){f': {detail[:140]}' if detail else ''}. Please retry.",
        status_code >= 500,
    )


class OpenRouterService:
    """OpenAI-compatible OpenRouter client for NVIDIA Nemotron & other OpenRouter models."""

    def __init__(self, cancellations: CancellationRegistry | None = None) -> None:
        self.cancellations = cancellations or CancellationRegistry()

    def _headers(self, api_key: str) -> dict[str, str]:
        return {
            "Authorization": f"Bearer {api_key}",
            "Content-Type": "application/json",
            "HTTP-Referer": "http://127.0.0.1",
            "X-Title": "Claus AI",
        }

    def generate(
        self,
        *,
        history: list[dict[str, Any]],
        prompt: str,
        model: str | None = None,
    ) -> str:
        api_key, _ = get_openrouter_api_key()
        if not api_key:
            raise GeminiNotConfiguredError(
                "OpenRouter API key is not configured. Add OPENROUTER_API_KEY in Settings to use Nemotron."
            )
        chosen_model = (model or DEFAULT_OPENROUTER_MODEL).strip() or DEFAULT_OPENROUTER_MODEL
        payload = {
            "model": chosen_model,
            "messages": _format_messages(history, prompt),
            "stream": False,
        }
        try:
            with httpx.Client(timeout=60.0) as client:
                resp = client.post(
                    f"{OPENROUTER_BASE_URL}/chat/completions",
                    headers=self._headers(api_key),
                    json=payload,
                )
        except httpx.HTTPError as exc:
            raise GeminiRequestError(
                "Network error while contacting OpenRouter. Check your connection and retry.",
                retryable=True,
            ) from exc

        if resp.status_code >= 400:
            msg, retryable = _friendly_http_error(resp.status_code, resp.text)
            raise GeminiRequestError(msg, retryable=retryable)

        try:
            data = resp.json()
            text = (
                data.get("choices", [{}])[0]
                .get("message", {})
                .get("content", "")
            )
            if isinstance(text, list):
                text = "".join(
                    str(part.get("text", "")) for part in text if isinstance(part, dict)
                )
            text = str(text or "").strip()
        except Exception as exc:
            raise GeminiRequestError(
                "OpenRouter returned an unexpected response payload.", retryable=True
            ) from exc

        if not text:
            raise GeminiRequestError("OpenRouter returned an empty response.", retryable=True)
        return text

    def stream(
        self,
        *,
        history: list[dict[str, Any]],
        prompt: str,
        model: str | None = None,
        cancel_event: threading.Event | None = None,
    ) -> Iterator[str]:
        api_key, _ = get_openrouter_api_key()
        if not api_key:
            raise GeminiNotConfiguredError(
                "OpenRouter API key is not configured. Add OPENROUTER_API_KEY in Settings to use Nemotron."
            )
        chosen_model = (model or DEFAULT_OPENROUTER_MODEL).strip() or DEFAULT_OPENROUTER_MODEL
        payload = {
            "model": chosen_model,
            "messages": _format_messages(history, prompt),
            "stream": True,
        }
        emitted = False
        try:
            with httpx.Client(timeout=httpx.Timeout(connect=15.0, read=90.0, write=15.0, pool=15.0)) as client:
                with client.stream(
                    "POST",
                    f"{OPENROUTER_BASE_URL}/chat/completions",
                    headers=self._headers(api_key),
                    json=payload,
                ) as resp:
                    if resp.status_code >= 400:
                        body = resp.read().decode("utf-8", errors="replace")
                        msg, retryable = _friendly_http_error(resp.status_code, body)
                        raise GeminiRequestError(msg, retryable=retryable)

                    for line in resp.iter_lines():
                        if cancel_event is not None and cancel_event.is_set():
                            return
                        if not line:
                            continue
                        if not line.startswith("data:"):
                            continue
                        raw = line[5:].strip()
                        if raw == "[DONE]":
                            break
                        try:
                            chunk = json.loads(raw)
                        except json.JSONDecodeError:
                            continue
                        if isinstance(chunk, dict) and chunk.get("error"):
                            err_msg = chunk["error"].get("message", "OpenRouter streaming error.")
                            raise GeminiRequestError(str(err_msg), retryable=True)
                        choices = chunk.get("choices") or []
                        if not choices:
                            continue
                        delta = choices[0].get("delta") or {}
                        text = delta.get("content") or ""
                        if text:
                            emitted = True
                            yield str(text)
        except GeminiRequestError:
            raise
        except httpx.HTTPError as exc:
            if cancel_event is not None and cancel_event.is_set():
                return
            raise GeminiRequestError(
                "Interrupted or unreachable connection to OpenRouter. Please retry.",
                retryable=True,
            ) from exc

        if not emitted and not (cancel_event and cancel_event.is_set()):
            raise GeminiRequestError("OpenRouter returned an empty response.", retryable=True)
