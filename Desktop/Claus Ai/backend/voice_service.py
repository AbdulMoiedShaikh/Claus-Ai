from __future__ import annotations

import importlib.util
import re
import shutil
import subprocess
import threading
from typing import Any


def _strip_markdown_for_speech(text: str) -> str:
    """Turn Markdown replies into clean spoken prose for macOS `say`."""
    cleaned = re.sub(r"```[\s\S]*?```", " Code block shown on screen. ", text)
    cleaned = re.sub(r"`([^`]+)`", r"\1", cleaned)
    cleaned = re.sub(r"\[([^\]]+)\]\([^\)]+\)", r"\1", cleaned)
    cleaned = re.sub(r"^#{1,6}\s+", "", cleaned, flags=re.MULTILINE)
    cleaned = re.sub(r"[*_~]+", "", cleaned)
    cleaned = re.sub(r"^\s*[-*+]\s+", "", cleaned, flags=re.MULTILINE)
    cleaned = re.sub(r"\s+", " ", cleaned).strip()
    return cleaned


class VoiceService:
    """Opt-in, one-shot macOS voice helper.

    Never activates the microphone automatically, never runs an infinite loop,
    and never stores or retains recorded audio bytes.
    """

    def __init__(self) -> None:
        self._lock = threading.Lock()
        self._cancel_event = threading.Event()
        self._tts_proc: subprocess.Popen[Any] | None = None

    def status(self) -> dict[str, Any]:
        sr_available = importlib.util.find_spec("speech_recognition") is not None
        pyaudio_available = importlib.util.find_spec("pyaudio") is not None
        say_available = shutil.which("say") is not None
        reason: str | None = None
        if not sr_available:
            reason = "SpeechRecognition package is not installed."
        elif not pyaudio_available:
            reason = "PyAudio is not installed in the backend environment. Install PortAudio (`brew install portaudio`) and `pip install PyAudio`."
        return {
            "available": sr_available and pyaudio_available,
            "speech_recognition_installed": sr_available,
            "pyaudio_installed": pyaudio_available,
            "tts_available": say_available,
            "retains_audio": False,
            "always_on_listening": False,
            "unavailable_reason": reason,
        }

    def listen_once(
        self,
        *,
        timeout_seconds: int = 6,
        phrase_time_limit: int = 10,
        language: str = "en-in",
    ) -> dict[str, Any]:
        info = self.status()
        if not info["available"]:
            raise RuntimeError(info["unavailable_reason"] or "Microphone capture is unavailable.")

        if not self._lock.acquire(blocking=False):
            raise RuntimeError("Claus is already listening. Stop the current capture first.")

        self._cancel_event.clear()
        try:
            import speech_recognition as sr

            recognizer = sr.Recognizer()
            recognizer.pause_threshold = 0.8

            try:
                with sr.Microphone() as source:
                    if self._cancel_event.is_set():
                        return {"transcript": "", "cancelled": True}
                    recognizer.adjust_for_ambient_noise(source, duration=0.2)
                    if self._cancel_event.is_set():
                        return {"transcript": "", "cancelled": True}
                    audio = recognizer.listen(
                        source,
                        timeout=timeout_seconds,
                        phrase_time_limit=phrase_time_limit,
                    )
            except sr.WaitTimeoutError:
                return {"transcript": "", "cancelled": False, "empty": True}
            except OSError as exc:
                raise PermissionError(
                    "Microphone access failed or was denied. Enable Microphone access for Claus in "
                    "System Settings → Privacy & Security → Microphone."
                ) from exc

            if self._cancel_event.is_set():
                return {"transcript": "", "cancelled": True}

            try:
                transcript = recognizer.recognize_google(audio, language=language)
                return {"transcript": transcript.strip(), "cancelled": False, "empty": not transcript.strip()}
            except sr.UnknownValueError:
                return {"transcript": "", "cancelled": False, "empty": True}
            except sr.RequestError as exc:
                raise RuntimeError(
                    "Speech recognition service could not be reached. Check your internet connection."
                ) from exc
        finally:
            self._lock.release()

    def cancel_listen(self) -> None:
        self._cancel_event.set()
        self.stop_speaking()

    def speak(self, text: str) -> bool:
        if not shutil.which("say"):
            return False
        cleaned = _strip_markdown_for_speech(text or "")
        if not cleaned:
            return False
        self.stop_speaking()
        # Run macOS `say` non-blocking so UI/API requests never stall
        self._tts_proc = subprocess.Popen(["say", cleaned[:1500]])
        return True

    def stop_speaking(self) -> None:
        proc = self._tts_proc
        self._tts_proc = None
        if proc is not None and proc.poll() is None:
            proc.terminate()
