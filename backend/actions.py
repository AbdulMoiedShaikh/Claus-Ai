from __future__ import annotations

import datetime as dt
import secrets
import subprocess
import threading
import time
import uuid
import webbrowser
from dataclasses import dataclass
from pathlib import Path
from typing import Any, Callable
from urllib.parse import urlparse

from claus_learning_hub import LearningHub
from data import (
    close_app,
    close_file,
    close_website,
    create_note,
    create_reminder,
    create_timer,
    list_notes,
    list_reminders,
    open_app,
    open_file,
    parse_duration,
    parse_reminder,
    play_music,
    shutdown_mac,
    sites,
)


ALLOWED_ACTIONS = {
    "open_app",
    "close_app",
    "open_file",
    "close_file",
    "open_website",
    "close_website",
    "play_music",
    "get_time",
    "add_note",
    "list_notes",
    "set_timer",
    "add_reminder",
    "list_reminders",
    "learn_example",
    "shutdown_mac",
}

MACOS_ONLY_ACTIONS = frozenset(
    {"open_app", "close_app", "open_file", "close_file", "shutdown_mac"}
)

CONFIRMATION_TTL_SECONDS = 120
CONFIRMATION_PHRASE = "confirm shutdown"


def _utc_now() -> str:
    return dt.datetime.now(dt.timezone.utc).isoformat()


def find_known_site(name: str) -> tuple[str, str] | None:
    needle = (name or "").strip().casefold()
    if not needle:
        return None
    for site_name, url in sites:
        if site_name.casefold() == needle:
            return site_name, url
    # Fallback: match exact domain label without scheme
    for site_name, url in sites:
        host = (urlparse(url).hostname or "").casefold()
        bare = host.removeprefix("www.")
        if needle == bare or needle == host:
            return site_name, url
    return None


def list_known_sites() -> list[dict[str, str]]:
    result: list[dict[str, str]] = []
    for name, url in sites:
        domain = (urlparse(url).hostname or url).removeprefix("www.")
        result.append({"name": name, "url": url, "domain": domain})
    return result


def parse_direct_command(
    raw_text: str, *, allow_wake_phrase: bool = False
) -> tuple[str, dict[str, Any]] | None:
    """Parse explicit local Claus commands matching main.py behavior.

    Returns (action_type, args) or None when the prompt should go to Gemini.
    Never returns arbitrary shell/code execution actions.
    """
    command = (raw_text or "").strip()
    if not command:
        return None
    lower = command.casefold()

    if allow_wake_phrase:
        for wake_phrase in ("hey claus", "claus"):
            if lower == wake_phrase:
                return None
            if any(
                lower.startswith(wake_phrase + sep)
                for sep in (" ", ",", ".", ":", "!", "?")
            ):
                command = command[len(wake_phrase):].lstrip(" ,.!?:;")
                lower = command.casefold()
                break

    if lower.startswith("ask "):
        return None

    if lower.startswith("note "):
        return ("add_note", {"text": command[len("note "):].strip()})
    if lower in {"show notes", "list notes"}:
        return ("list_notes", {})
    if lower.startswith("set timer "):
        return ("set_timer", {"duration_text": command[len("set timer "):].strip()})
    if lower.startswith("remind me "):
        return ("add_reminder", {"raw_command": command})
    if lower in {"show reminders", "list reminders"}:
        return ("list_reminders", {})

    if lower in {
        "shutdown",
        "shut down",
        "shut down mac",
        "shut down my mac",
        "shutdown my mac",
    }:
        return ("shutdown_mac", {})

    if lower.startswith("close file "):
        return ("close_file", {"target": command[len("close file "):].strip()})
    if lower.startswith("close "):
        name = command[len("close "):].strip()
        force_app = name.casefold().startswith("app ")
        force_website = name.casefold().startswith("website ")
        if force_app:
            name = name[len("app "):].strip()
            return ("close_app", {"target": name})
        if force_website:
            name = name[len("website "):].strip()
            return ("close_website", {"target": name})
        site = find_known_site(name)
        if site:
            return ("close_website", {"target": site[0]})
        return ("close_app", {"target": name})

    if lower.startswith("open file "):
        return ("open_file", {"target": command[len("open file "):].strip()})
    if lower.startswith("play "):
        song = command[len("play "):].strip()
        if song:
            return ("play_music", {"target": song})
        return None

    if lower in {"the time", "what time is it", "what is the time", "time"} or "the time" in lower and len(lower) < 30:
        return ("get_time", {})

    if lower.startswith("open app "):
        return ("open_app", {"target": command[len("open app "):].strip()})
    if lower.startswith("open website "):
        return ("open_website", {"target": command[len("open website "):].strip()})
    if lower.startswith("open "):
        name = command[len("open "):].strip()
        if not name:
            return None
        site = find_known_site(name)
        if site:
            return ("open_website", {"target": site[0]})
        return ("open_app", {"target": name})

    if lower.startswith("learn "):
        payload = command[len("learn "):].strip()
        if " as " in payload:
            text, intent = payload.rsplit(" as ", 1)
            return ("learn_example", {"text": text.strip(), "intent": intent.strip()})
        return ("learn_example", {"text": "", "intent": ""})

    return None


@dataclass
class PendingConfirmation:
    token: str
    card_id: str
    action_type: str
    title: str
    summary: str
    target: str | None
    expires_at: float
    conversation_id: str | None


class ActionEngine:
    """Allowlisted, validated macOS & local action executor with confirmation gates and deduplication."""

    def __init__(
        self,
        *,
        learning_hub: LearningHub,
        notify_callback: Callable[[str, str, str], None] | None = None,
        shutdown_fn: Callable[[], None] | None = None,
        open_app_fn: Callable[[str], None] | None = None,
        close_app_fn: Callable[[str], bool] | None = None,
        open_file_fn: Callable[[str], str] | None = None,
        close_file_fn: Callable[[str], bool] | None = None,
        open_url_fn: Callable[[str], bool] | None = None,
        close_website_fn: Callable[[str], bool] | None = None,
        play_music_fn: Callable[[str], str] | None = None,
        notes_data_path: Path | None = None,
    ) -> None:
        self.learning_hub = learning_hub
        self.notify_callback = notify_callback
        self._shutdown_fn = shutdown_fn or shutdown_mac
        self._open_app_fn = open_app_fn or open_app
        self._close_app_fn = close_app_fn or close_app
        self._open_file_fn = open_file_fn or open_file
        self._close_file_fn = close_file_fn or close_file
        self._open_url_fn = open_url_fn or webbrowser.open
        self._close_website_fn = close_website_fn or close_website
        self._play_music_fn = play_music_fn or play_music
        self._notes_data_path = notes_data_path

        self._lock = threading.Lock()
        self._inflight: set[str] = set()
        self._pending: dict[str, PendingConfirmation] = {}

    def _prune_expired(self) -> None:
        now = time.time()
        expired = [tok for tok, item in self._pending.items() if item.expires_at <= now]
        for tok in expired:
            del self._pending[tok]

    def _card(
        self,
        action_type: str,
        title: str,
        summary: str,
        status: str,
        result_message: str,
        *,
        target: str | None = None,
        requires_confirmation: bool = False,
        confirmation_token: str | None = None,
        confirmation_phrase: str | None = None,
        confirmation_expires_at: str | None = None,
        metadata: dict[str, Any] | None = None,
    ) -> dict[str, Any]:
        return {
            "id": str(uuid.uuid4()),
            "action_type": action_type,
            "title": title,
            "summary": summary,
            "target": target,
            "status": status,
            "result_message": result_message,
            "requires_confirmation": requires_confirmation,
            "confirmation_token": confirmation_token,
            "confirmation_phrase": confirmation_phrase,
            "confirmation_expires_at": confirmation_expires_at,
            "metadata": metadata or {},
            "created_at": _utc_now(),
        }

    def execute(
        self,
        action_type: str,
        args: dict[str, Any] | None = None,
        *,
        source: str = "text",
        conversation_id: str | None = None,
    ) -> dict[str, Any]:
        if action_type not in ALLOWED_ACTIONS:
            raise ValueError(f"Action '{action_type}' is not in the Claus allowlist.")

        payload = args or {}
        target = str(payload.get("target") or payload.get("text") or "").strip() or None
        dedup_key = f"{action_type}:{(target or '').casefold()}"

        # Destructive system action always requires deliberate confirmation
        if action_type == "shutdown_mac":
            with self._lock:
                self._prune_expired()
                token = secrets.token_urlsafe(24)
                expires_ts = time.time() + CONFIRMATION_TTL_SECONDS
                expires_iso = dt.datetime.fromtimestamp(expires_ts, tz=dt.timezone.utc).isoformat()
                card = self._card(
                    "shutdown_mac",
                    "Shut down macOS",
                    "System-level destructive action waiting for confirmation.",
                    "requires_confirmation",
                    "Confirmation required before shutting down this Mac. Type or click Confirm Shutdown within 2 minutes.",
                    target="macOS",
                    requires_confirmation=True,
                    confirmation_token=token,
                    confirmation_phrase=CONFIRMATION_PHRASE,
                    confirmation_expires_at=expires_iso,
                )
                self._pending[token] = PendingConfirmation(
                    token=token,
                    card_id=card["id"],
                    action_type="shutdown_mac",
                    title=card["title"],
                    summary=card["summary"],
                    target="macOS",
                    expires_at=expires_ts,
                    conversation_id=conversation_id,
                )
                return card

        # Prevent duplicate concurrent executions of identical action
        with self._lock:
            if dedup_key in self._inflight:
                return self._card(
                    action_type,
                    action_type.replace("_", " ").title(),
                    "Duplicate submission prevented.",
                    "failed",
                    "This action is already running. Wait for it to finish before retrying.",
                    target=target,
                )
            self._inflight.add(dedup_key)

        try:
            return self._dispatch_safe(action_type, payload, source=source)
        finally:
            with self._lock:
                self._inflight.discard(dedup_key)

    def _dispatch_safe(self, action_type: str, payload: dict[str, Any], *, source: str) -> dict[str, Any]:
        if action_type == "get_time":
            now = dt.datetime.now().astimezone()
            formatted = now.strftime("%I:%M:%S %p (%A, %b %d)")
            return self._card(
                "get_time",
                "Current time",
                "Read local macOS clock.",
                "completed",
                f"The time is {formatted}.",
                metadata={"iso": now.isoformat()},
            )

        if action_type == "open_app":
            name = str(payload.get("target") or "").strip()
            if not name:
                return self._card(
                    "open_app", "Open application", "Missing app name.", "failed",
                    "Specify which app to open (for example: open Safari).",
                )
            try:
                self._open_app_fn(name)
                return self._card(
                    "open_app", f"Open {name}", "Launched macOS application.", "completed",
                    f"Opened {name}.", target=name,
                )
            except (ValueError, subprocess.CalledProcessError) as exc:
                return self._card(
                    "open_app", f"Open {name}", "Application launch failed.", "failed",
                    f"Could not find or open '{name}'. ({exc})", target=name,
                )

        if action_type == "close_app":
            name = str(payload.get("target") or "").strip()
            if not name:
                return self._card(
                    "close_app", "Close application", "Missing app name.", "failed",
                    "Specify which app to close.",
                )
            try:
                closed = self._close_app_fn(name)
                if closed:
                    return self._card(
                        "close_app", f"Close {name}", "Quit running application.", "completed",
                        f"Closed {name}.", target=name,
                    )
                return self._card(
                    "close_app", f"Close {name}", "App not matched uniquely.", "failed",
                    f"{name} is not running or matched more than one open app.", target=name,
                )
            except (ValueError, subprocess.CalledProcessError):
                return self._card(
                    "close_app", f"Close {name}", "macOS permission required.", "failed",
                    "Could not quit the app. Grant Automation permission for System Events in System Settings → Privacy & Security → Automation.",
                    target=name,
                )

        if action_type == "open_website":
            name = str(payload.get("target") or "").strip()
            site = find_known_site(name)
            if not site:
                return self._card(
                    "open_website", f"Open {name or 'website'}", "Unknown website.", "failed",
                    f"'{name}' is not in Claus's known websites directory.", target=name or None,
                )
            site_name, url = site
            self._open_url_fn(url)
            domain = (urlparse(url).hostname or url).removeprefix("www.")
            return self._card(
                "open_website", f"Open {site_name}", f"Opened {domain} in default browser.", "completed",
                f"Opened {site_name} ({url}).", target=site_name,
                metadata={"url": url, "domain": domain},
            )

        if action_type == "close_website":
            name = str(payload.get("target") or "").strip()
            site = find_known_site(name)
            if not site:
                return self._card(
                    "close_website", f"Close {name or 'website'}", "Unknown website.", "failed",
                    f"'{name}' is not in Claus's known websites directory.", target=name or None,
                )
            site_name, url = site
            domain = (urlparse(url).hostname or url).removeprefix("www.")
            try:
                closed = self._close_website_fn(url)
                if closed:
                    return self._card(
                        "close_website", f"Close {site_name}", f"Closed browser tab for {domain}.", "completed",
                        f"Closed tab for {site_name}.", target=site_name,
                        metadata={"url": url, "domain": domain},
                    )
                return self._card(
                    "close_website", f"Close {site_name}", "No matching tab open.", "failed",
                    f"No open Safari or Chrome tab matched {site_name}.", target=site_name,
                    metadata={"url": url, "domain": domain},
                )
            except (ValueError, subprocess.CalledProcessError):
                return self._card(
                    "close_website", f"Close {site_name}", "Browser Automation permission required.", "failed",
                    "Allow Claus to control Safari or Google Chrome in System Settings → Privacy & Security → Automation.",
                    target=site_name,
                )

        if action_type == "open_file":
            name = str(payload.get("target") or "").strip()
            try:
                path = self._open_file_fn(name)
                return self._card(
                    "open_file", f"Open {Path(path).name}", "Opened Spotlight-indexed file.", "completed",
                    f"Opened {Path(path).name}.", target=Path(path).name, metadata={"path": path},
                )
            except (FileNotFoundError, ValueError, subprocess.CalledProcessError) as exc:
                return self._card(
                    "open_file", f"Open {name or 'file'}", "Could not open file.", "failed",
                    str(exc), target=name or None,
                )

        if action_type == "close_file":
            name = str(payload.get("target") or "").strip()
            if not name:
                return self._card(
                    "close_file", "Close file", "Missing file name.", "failed",
                    "Specify which open file window to close.",
                )
            try:
                closed = self._close_file_fn(name)
                if closed:
                    return self._card(
                        "close_file", f"Close {name}", "Closed matching window.", "completed",
                        f"Closed window matching {name}.", target=name,
                    )
                return self._card(
                    "close_file", f"Close {name}", "No matching window.", "failed",
                    f"No open file window matched {name}.", target=name,
                )
            except (ValueError, subprocess.CalledProcessError):
                return self._card(
                    "close_file", f"Close {name}", "Accessibility permission required.", "failed",
                    "Allow Claus Accessibility access in System Settings → Privacy & Security → Accessibility.",
                    target=name,
                )

        if action_type == "play_music":
            song = str(payload.get("target") or "").strip()
            try:
                search_url = self._play_music_fn(song)
                return self._card(
                    "play_music", f"YouTube Music: {song}", "Opened search in default browser.", "completed",
                    f"Searching YouTube Music for '{song}'.", target=song,
                    metadata={"url": search_url, "domain": "music.youtube.com"},
                )
            except ValueError as exc:
                return self._card(
                    "play_music", "YouTube Music search", "Invalid query.", "failed", str(exc),
                )

        if action_type == "add_note":
            text = str(payload.get("text") or "").strip()
            try:
                note = create_note(text, data_path=self._notes_data_path)
                return self._card(
                    "add_note", "Saved note", "Stored locally in Application Support.", "completed",
                    f"Saved note: \"{note['text']}\"", target=note["text"], metadata={"note": note},
                )
            except (OSError, ValueError) as exc:
                return self._card("add_note", "Save note", "Could not save note.", "failed", str(exc))

        if action_type == "list_notes":
            try:
                notes = list_notes(data_path=self._notes_data_path)
                summary = (
                    "You have no saved notes yet."
                    if not notes
                    else "\n".join(f"{i}. {n['text']}" for i, n in enumerate(notes, 1))
                )
                return self._card(
                    "list_notes", f"Notes ({len(notes)})", "Loaded saved local notes.", "completed",
                    summary, metadata={"notes": notes},
                )
            except (OSError, ValueError) as exc:
                return self._card("list_notes", "Notes", "Could not load notes.", "failed", str(exc))

        if action_type == "set_timer":
            duration_text = str(payload.get("duration_text") or "").strip()
            label = str(payload.get("label") or "Timer").strip() or "Timer"
            try:
                duration = parse_duration(duration_text)

                def _notify(msg: str) -> None:
                    if self.notify_callback:
                        self.notify_callback("timer", "Timer finished", msg)

                timer = create_timer(duration, _notify, label=label)
                return self._card(
                    "set_timer", f"Timer: {duration_text}", "Countdown started.", "completed",
                    f"Started timer for {duration_text}.", target=duration_text, metadata={"timer": timer},
                )
            except ValueError as exc:
                return self._card("set_timer", "Set timer", "Invalid duration.", "failed", str(exc))

        if action_type == "add_reminder":
            raw_command = str(payload.get("raw_command") or "").strip()
            try:
                text, due_at = parse_reminder(raw_command)
                entry = create_reminder(text, due_at, data_path=self._notes_data_path)
                pretty = due_at.strftime("%b %d, %I:%M %p")
                return self._card(
                    "add_reminder", "Reminder scheduled", f"Due {pretty}.", "completed",
                    f"Reminder set: \"{text}\" for {pretty}.", target=text, metadata={"reminder": entry},
                )
            except (OSError, ValueError) as exc:
                return self._card(
                    "add_reminder", "Schedule reminder", "Invalid reminder format.", "failed", str(exc),
                )

        if action_type == "list_reminders":
            try:
                reminders = list_reminders(data_path=self._notes_data_path)
                summary = (
                    "No pending reminders."
                    if not reminders
                    else "\n".join(
                        f"- {r['text']} ({dt.datetime.fromisoformat(r['due_at']).strftime('%b %d, %I:%M %p')})"
                        for r in reminders
                    )
                )
                return self._card(
                    "list_reminders", f"Pending reminders ({len(reminders)})", "Loaded local reminders.",
                    "completed", summary, metadata={"reminders": reminders},
                )
            except (OSError, ValueError) as exc:
                return self._card("list_reminders", "Reminders", "Could not load reminders.", "failed", str(exc))

        if action_type == "learn_example":
            text = str(payload.get("text") or "").strip()
            intent = str(payload.get("intent") or "").strip()
            try:
                example = self.learning_hub.add_example(text, intent, source=source)
                return self._card(
                    "learn_example", f"Learned intent: {intent}", "Updated local intent model.", "completed",
                    f"Saved example \"{example['text']}\" as intent `{example['intent']}`.",
                    target=intent, metadata={"example": example},
                )
            except ValueError as exc:
                return self._card(
                    "learn_example", "Learn example", "Use format: learn <phrase> as <intent>.",
                    "failed", str(exc),
                )

        raise ValueError(f"Unsupported action '{action_type}'.")

    def confirm(
        self,
        confirmation_token: str,
        *,
        confirmed: bool,
        confirmation_phrase: str | None = None,
    ) -> dict[str, Any]:
        with self._lock:
            self._prune_expired()
            pending = self._pending.pop(confirmation_token, None)

        if pending is None:
            raise LookupError("Confirmation token is invalid or has expired.")

        if not confirmed:
            return self._card(
                pending.action_type,
                pending.title,
                "Cancelled by user.",
                "cancelled",
                "Shutdown cancelled. No system action was performed.",
                target=pending.target,
            )

        if pending.action_type == "shutdown_mac":
            normalized = (confirmation_phrase or "").strip().casefold().strip(" .!?")
            if normalized != CONFIRMATION_PHRASE:
                raise ValueError(f"Type '{CONFIRMATION_PHRASE}' to confirm macOS shutdown.")
            try:
                self._shutdown_fn()
                return self._card(
                    "shutdown_mac",
                    "Shut down macOS",
                    "Shutdown request sent to System Events.",
                    "completed",
                    "macOS shutdown initiated.",
                    target="macOS",
                )
            except subprocess.CalledProcessError:
                return self._card(
                    "shutdown_mac",
                    "Shut down macOS",
                    "macOS Automation permission required.",
                    "failed",
                    "Shutdown failed. Allow Claus to control System Events in System Settings → Privacy & Security → Automation.",
                    target="macOS",
                )

        raise ValueError(f"Confirmation not supported for action '{pending.action_type}'.")
