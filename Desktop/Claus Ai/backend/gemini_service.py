from __future__ import annotations

import threading
from typing import Any, Iterator

from google import genai
from google.genai import errors, types

from backend.config import DEFAULT_MODEL, get_gemini_api_key

SYSTEM_INSTRUCTION = (
    "You are Claus, a calm, dependable macOS desktop AI assistant. "
    "Provide clear, accurate, well-structured Markdown responses with concise headings, lists, and code blocks when useful. "
    "Never claim you executed a macOS action yourself; users trigger desktop actions through Claus's validated command cards."
)


class GeminiNotConfiguredError(RuntimeError):
    """Raised when no Gemini API key is configured."""


class GeminiRequestError(RuntimeError):
    """Raised when Gemini returns an API or network error."""

    def __init__(self, message: str, *, retryable: bool = True) -> None:
        super().__init__(message)
        self.retryable = retryable


class CancellationRegistry:
    """Thread-safe registry for cancelling in-flight chat streams."""

    def __init__(self) -> None:
        self._lock = threading.Lock()
        self._events: dict[str, threading.Event] = {}

    def register(self, request_id: str) -> threading.Event:
        event = threading.Event()
        with self._lock:
            self._events[request_id] = event
        return event

    def cancel(self, request_id: str) -> bool:
        with self._lock:
            event = self._events.get(request_id)
            if event is None:
                return False
            event.set()
            return True

    def unregister(self, request_id: str) -> None:
        with self._lock:
            self._events.pop(request_id, None)


def _format_contents(history: list[dict[str, Any]], prompt: str) -> list[types.Content]:
    contents: list[types.Content] = []
    # Keep the most recent 24 messages for context efficiency
    for msg in history[-24:]:
        role = msg.get("role")
        text = str(msg.get("content") or "").strip()
        if not text or role not in {"user", "assistant"}:
            continue
        gemini_role = "user" if role == "user" else "model"
        contents.append(types.Content(role=gemini_role, parts=[types.Part.from_text(text=text)]))
    contents.append(types.Content(role="user", parts=[types.Part.from_text(text=prompt)]))
    return contents


def _friendly_api_error(exc: errors.APIError) -> tuple[str, bool]:
    code = getattr(exc, "code", None)
    status = str(getattr(exc, "status", "") or "")
    raw_message = str(exc)
    if (
        code == 400
        and ("API_KEY_INVALID" in raw_message or "API key not valid" in raw_message)
    ):
        return (
            "Your Gemini API key is invalid. Open Settings, replace it with a valid Gemini API key, and retry.",
            False,
        )
    if code in {401, 403} or "PERMISSION_DENIED" in status or "UNAUTHENTICATED" in status:
        return (
            "Your Gemini API key was rejected. Verify it in Settings and try again.",
            False,
        )
    if code == 404 or "NOT_FOUND" in status:
        return (
            "The selected Gemini model is not available for your API key. Choose another model in Settings.",
            False,
        )
    if code == 429 or "RESOURCE_EXHAUSTED" in status:
        return (
            "Gemini rate limit or quota reached. Wait a moment and retry.",
            True,
        )
    return (
        "Google Gemini returned an error while generating a response. Please retry.",
        True,
    )


class GeminiService:
    def __init__(self) -> None:
        self.cancellations = CancellationRegistry()

    def generate(
        self,
        *,
        history: list[dict[str, Any]],
        prompt: str,
        model: str | None = None,
    ) -> str:
        api_key, _ = get_gemini_api_key()
        if not api_key:
            raise GeminiNotConfiguredError(
                "Gemini API key is not configured. Add your key in Settings to chat with Gemini."
            )
        chosen_model = (model or DEFAULT_MODEL).strip() or DEFAULT_MODEL
        client = genai.Client(api_key=api_key)
        try:
            response = client.models.generate_content(
                model=chosen_model,
                contents=_format_contents(history, prompt),
                config=types.GenerateContentConfig(system_instruction=SYSTEM_INSTRUCTION),
            )
            text = (response.text or "").strip()
            if not text:
                raise GeminiRequestError("Gemini returned an empty response.", retryable=True)
            return text
        except errors.APIError as exc:
            msg, retryable = _friendly_api_error(exc)
            raise GeminiRequestError(msg, retryable=retryable) from exc
        except GeminiRequestError:
            raise
        except Exception as exc:
            raise GeminiRequestError(
                "Network error while contacting Google Gemini. Check your connection and retry.",
                retryable=True,
            ) from exc
        finally:
            client.close()

    def stream(
        self,
        *,
        history: list[dict[str, Any]],
        prompt: str,
        model: str | None = None,
        cancel_event: threading.Event | None = None,
    ) -> Iterator[str]:
        api_key, _ = get_gemini_api_key()
        if not api_key:
            raise GeminiNotConfiguredError(
                "Gemini API key is not configured. Add your key in Settings to chat with Gemini."
            )
        chosen_model = (model or DEFAULT_MODEL).strip() or DEFAULT_MODEL
        client = genai.Client(api_key=api_key)
        emitted = False
        try:
            stream_iter = client.models.generate_content_stream(
                model=chosen_model,
                contents=_format_contents(history, prompt),
                config=types.GenerateContentConfig(system_instruction=SYSTEM_INSTRUCTION),
            )
            for chunk in stream_iter:
                if cancel_event is not None and cancel_event.is_set():
                    return
                text = getattr(chunk, "text", None) or ""
                if text:
                    emitted = True
                    yield text
            if not emitted and not (cancel_event and cancel_event.is_set()):
                raise GeminiRequestError("Gemini returned an empty response.", retryable=True)
        except errors.APIError as exc:
            msg, retryable = _friendly_api_error(exc)
            raise GeminiRequestError(msg, retryable=retryable) from exc
        except GeminiRequestError:
            raise
        except Exception as exc:
            if cancel_event is not None and cancel_event.is_set():
                return
            raise GeminiRequestError(
                "Interrupted or unreachable connection to Google Gemini. Please retry.",
                retryable=True,
            ) from exc
        finally:
            client.close()
