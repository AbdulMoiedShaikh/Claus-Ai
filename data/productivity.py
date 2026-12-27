import json
import re
import threading
import time
import uuid
from dataclasses import dataclass
from datetime import datetime, timedelta, timezone
from pathlib import Path
from typing import Any, Callable


APP_SUPPORT_DIR = Path.home() / "Library" / "Application Support" / "Claus"
_DATA_FILE = APP_SUPPORT_DIR / "assistant_data.json"
_DATA_LOCK = threading.RLock()
_DURATION = re.compile(
    r"(?:for\s+)?(\d+)\s*(seconds?|secs?|s|minutes?|mins?|m|hours?|hrs?|h|days?|d)",
    re.IGNORECASE,
)


def get_data_file_path() -> Path:
    return _DATA_FILE


def _now_iso() -> str:
    return datetime.now().astimezone().isoformat()


def _parse_iso(value: str) -> datetime:
    dt = datetime.fromisoformat(value)
    if dt.tzinfo is not None:
        return dt.astimezone().replace(tzinfo=None)
    return dt


def _ensure_item_ids(items: list[dict[str, Any]], prefix: str) -> tuple[list[dict[str, Any]], bool]:
    changed = False
    normalized: list[dict[str, Any]] = []
    for idx, item in enumerate(items, 1):
        if not isinstance(item, dict) or not isinstance(item.get("text"), str):
            raise ValueError("Claus notes/reminders data has an invalid entry format.")
        copy = dict(item)
        if not copy.get("id"):
            seed = f"{prefix}:{idx}:{copy.get('text', '')}:{copy.get('created_at', copy.get('due_at', ''))}"
            copy["id"] = str(uuid.uuid5(uuid.NAMESPACE_URL, seed))
            changed = True
        normalized.append(copy)
    return normalized, changed


def _load_data(path: Path | None = None) -> dict[str, list[dict[str, Any]]]:
    data_file = path or _DATA_FILE
    if not data_file.exists():
        return {"notes": [], "reminders": []}

    try:
        data = json.loads(data_file.read_text(encoding="utf-8"))
    except json.JSONDecodeError as exc:
        raise ValueError(f"Claus notes/reminders file is malformed JSON: {data_file}") from exc
    except OSError as exc:
        raise OSError(f"Unable to read Claus notes/reminders file: {data_file}") from exc

    if (
        not isinstance(data, dict)
        or not isinstance(data.get("notes"), list)
        or not isinstance(data.get("reminders"), list)
    ):
        raise ValueError("Claus notes/reminders data has an invalid format.")

    notes, _ = _ensure_item_ids(data["notes"], "note")
    reminders, _ = _ensure_item_ids(data["reminders"], "reminder")
    return {"notes": notes, "reminders": reminders}


def _save_data(data: dict[str, list[dict[str, Any]]], path: Path | None = None) -> None:
    data_file = path or _DATA_FILE
    data_file.parent.mkdir(parents=True, exist_ok=True)
    temporary_file = data_file.with_suffix(".tmp")
    temporary_file.write_text(json.dumps(data, indent=2), encoding="utf-8")
    temporary_file.replace(data_file)


def parse_duration(text: str) -> timedelta:
    match = _DURATION.fullmatch(text.strip())
    if not match:
        raise ValueError("Use a duration like 10 seconds, 5 minutes, or 2 hours.")

    amount = int(match.group(1))
    if amount <= 0:
        raise ValueError("Duration must be greater than zero.")
    if amount > 365 * 86400:
        raise ValueError("Duration is too large.")

    unit = match.group(2).casefold()[0]
    seconds = amount * {"s": 1, "m": 60, "h": 3600, "d": 86400}[unit]
    if seconds > 365 * 86400:
        raise ValueError("Duration must be 365 days or less.")
    return timedelta(seconds=seconds)


def parse_reminder(command: str) -> tuple[str, datetime]:
    match = re.fullmatch(r"remind me in (.+?) to (.+)", command.strip(), re.IGNORECASE)
    if not match:
        raise ValueError("Say: remind me in 10 minutes to take a break.")

    text = match.group(2).strip()
    if not text:
        raise ValueError("Include what you want to be reminded about.")
    return text, datetime.now() + parse_duration(match.group(1))


def add_note(text: str, *, data_path: Path | None = None) -> int:
    text = text.strip()
    if not text:
        raise ValueError("Say note followed by the note text.")
    with _DATA_LOCK:
        data = _load_data(data_path)
        data["notes"].append(
            {
                "id": str(uuid.uuid4()),
                "text": text,
                "created_at": _now_iso(),
            }
        )
        _save_data(data, data_path)
        return len(data["notes"])


def create_note(text: str, *, data_path: Path | None = None) -> dict[str, Any]:
    text = text.strip()
    if not text:
        raise ValueError("Note text cannot be empty.")
    with _DATA_LOCK:
        data = _load_data(data_path)
        entry = {
            "id": str(uuid.uuid4()),
            "text": text,
            "created_at": _now_iso(),
        }
        data["notes"].append(entry)
        _save_data(data, data_path)
        return entry


def list_notes(*, data_path: Path | None = None) -> list[dict[str, Any]]:
    with _DATA_LOCK:
        notes = _load_data(data_path)["notes"]
        return [
            {
                "id": note["id"],
                "text": note["text"],
                "created_at": note.get("created_at") or "",
            }
            for note in notes
        ]


def update_note(note_id: str, text: str, *, data_path: Path | None = None) -> dict[str, Any] | None:
    text = text.strip()
    if not text:
        raise ValueError("Note text cannot be empty.")
    with _DATA_LOCK:
        data = _load_data(data_path)
        for note in data["notes"]:
            if note["id"] == note_id:
                note["text"] = text
                note["updated_at"] = _now_iso()
                _save_data(data, data_path)
                return dict(note)
    return None


def delete_note(note_id: str, *, data_path: Path | None = None) -> bool:
    with _DATA_LOCK:
        data = _load_data(data_path)
        before = len(data["notes"])
        data["notes"] = [note for note in data["notes"] if note["id"] != note_id]
        if len(data["notes"]) == before:
            return False
        _save_data(data, data_path)
        return True


def get_notes() -> list[str]:
    return [note["text"] for note in list_notes()]


def add_reminder(text: str, due_at: datetime, *, data_path: Path | None = None) -> None:
    create_reminder(text, due_at, data_path=data_path)


def create_reminder(
    text: str, due_at: datetime, *, data_path: Path | None = None
) -> dict[str, Any]:
    text = text.strip()
    if not text:
        raise ValueError("Reminder text cannot be empty.")
    with _DATA_LOCK:
        data = _load_data(data_path)
        entry = {
            "id": str(uuid.uuid4()),
            "text": text,
            "due_at": due_at.isoformat(),
            "created_at": _now_iso(),
        }
        data["reminders"].append(entry)
        _save_data(data, data_path)
        return entry


def list_reminders(*, data_path: Path | None = None) -> list[dict[str, Any]]:
    with _DATA_LOCK:
        reminders = _load_data(data_path)["reminders"]
        return sorted(
            [
                {
                    "id": r["id"],
                    "text": r["text"],
                    "due_at": r["due_at"],
                    "created_at": r.get("created_at") or "",
                }
                for r in reminders
            ],
            key=lambda item: item["due_at"],
        )


def delete_reminder(reminder_id: str, *, data_path: Path | None = None) -> bool:
    with _DATA_LOCK:
        data = _load_data(data_path)
        before = len(data["reminders"])
        data["reminders"] = [r for r in data["reminders"] if r["id"] != reminder_id]
        if len(data["reminders"]) == before:
            return False
        _save_data(data, data_path)
        return True


def get_reminders() -> list[str]:
    return [
        f"{reminder['text']} at {_parse_iso(reminder['due_at']).strftime('%b %d, %I:%M %p')}"
        for reminder in list_reminders()
    ]


def _take_due_reminders(*, data_path: Path | None = None) -> list[dict[str, Any]]:
    now = datetime.now()
    with _DATA_LOCK:
        data = _load_data(data_path)
        due: list[dict[str, Any]] = []
        remaining: list[dict[str, Any]] = []
        for reminder in data["reminders"]:
            try:
                due_dt = _parse_iso(reminder["due_at"])
            except ValueError:
                remaining.append(reminder)
                continue
            if due_dt <= now:
                due.append(reminder)
            else:
                remaining.append(reminder)
        if due:
            data["reminders"] = remaining
            _save_data(data, data_path)
    return due


# Managed reminder watcher lifecycle
_REMINDER_STOP = threading.Event()
_REMINDER_THREAD: threading.Thread | None = None
_REMINDER_LOCK = threading.Lock()


def _watch_reminders(
    notify: Callable[[str], None],
    on_due: Callable[[dict[str, Any]], None] | None = None,
    poll_interval: float = 1.0,
) -> None:
    while not _REMINDER_STOP.wait(poll_interval):
        try:
            due_items = _take_due_reminders()
        except (OSError, ValueError):
            continue
        for reminder in due_items:
            try:
                notify(f"Reminder: {reminder['text']}")
            except Exception:
                pass
            if on_due is not None:
                try:
                    on_due(reminder)
                except Exception:
                    pass


def start_reminder_service(
    notify: Callable[[str], None],
    on_due: Callable[[dict[str, Any]], None] | None = None,
    poll_interval: float = 1.0,
) -> None:
    global _REMINDER_THREAD
    with _REMINDER_LOCK:
        try:
            overdue = _take_due_reminders()
        except (OSError, ValueError):
            overdue = []
        for reminder in overdue:
            try:
                notify(f"Overdue reminder: {reminder['text']}")
            except Exception:
                pass
            if on_due is not None:
                try:
                    on_due(reminder)
                except Exception:
                    pass

        if _REMINDER_THREAD is not None and _REMINDER_THREAD.is_alive():
            return
        _REMINDER_STOP.clear()
        _REMINDER_THREAD = threading.Thread(
            target=_watch_reminders,
            args=(notify, on_due, poll_interval),
            daemon=True,
            name="claus-reminder-watcher",
        )
        _REMINDER_THREAD.start()


def stop_reminder_service(timeout: float = 2.0) -> None:
    global _REMINDER_THREAD
    with _REMINDER_LOCK:
        _REMINDER_STOP.set()
        thread = _REMINDER_THREAD
        _REMINDER_THREAD = None
    if thread is not None and thread.is_alive():
        thread.join(timeout=timeout)


# Managed timer registry for live desktop countdowns & cancellation
@dataclass
class ManagedTimer:
    id: str
    label: str
    duration_seconds: float
    started_at: float  # monotonic epoch (time.time)
    ends_at: float
    status: str  # "running" | "completed" | "cancelled"
    _handle: threading.Timer | None = None

    def to_dict(self) -> dict[str, Any]:
        now = time.time()
        remaining = max(0.0, self.ends_at - now) if self.status == "running" else 0.0
        return {
            "id": self.id,
            "label": self.label,
            "duration_seconds": round(self.duration_seconds, 2),
            "remaining_seconds": round(remaining, 2),
            "started_at": datetime.fromtimestamp(self.started_at, tz=timezone.utc).isoformat(),
            "ends_at": datetime.fromtimestamp(self.ends_at, tz=timezone.utc).isoformat(),
            "status": self.status,
        }


_TIMERS: dict[str, ManagedTimer] = {}
_TIMERS_LOCK = threading.Lock()


def create_timer(
    duration: timedelta,
    notify: Callable[[str], None] | None = None,
    *,
    label: str = "Timer",
    on_complete: Callable[[dict[str, Any]], None] | None = None,
) -> dict[str, Any]:
    total = duration.total_seconds()
    if total <= 0:
        raise ValueError("Duration must be greater than zero.")
    if total > 365 * 86400:
        raise ValueError("Duration must be 365 days or less.")

    timer_id = str(uuid.uuid4())
    now = time.time()
    clean_label = (label or "Timer").strip() or "Timer"
    entry = ManagedTimer(
        id=timer_id,
        label=clean_label,
        duration_seconds=total,
        started_at=now,
        ends_at=now + total,
        status="running",
    )

    def _finish() -> None:
        with _TIMERS_LOCK:
            current = _TIMERS.get(timer_id)
            if current is None or current.status != "running":
                return
            current.status = "completed"
            snapshot = current.to_dict()
        if notify is not None:
            try:
                msg = (
                    f"Your timer '{clean_label}' is finished."
                    if clean_label != "Timer"
                    else "Your timer is finished."
                )
                notify(msg)
            except Exception:
                pass
        if on_complete is not None:
            try:
                on_complete(snapshot)
            except Exception:
                pass

    handle = threading.Timer(total, _finish)
    handle.daemon = True
    entry._handle = handle

    with _TIMERS_LOCK:
        _TIMERS[timer_id] = entry
        handle.start()
        return entry.to_dict()


def list_timers() -> list[dict[str, Any]]:
    with _TIMERS_LOCK:
        items = [t.to_dict() for t in _TIMERS.values()]
    return sorted(items, key=lambda x: x["started_at"], reverse=True)


def cancel_timer(timer_id: str) -> dict[str, Any] | None:
    with _TIMERS_LOCK:
        entry = _TIMERS.get(timer_id)
        if entry is None:
            return None
        if entry.status == "running":
            entry.status = "cancelled"
            if entry._handle is not None:
                entry._handle.cancel()
        return entry.to_dict()


def dismiss_timer(timer_id: str) -> bool:
    with _TIMERS_LOCK:
        entry = _TIMERS.get(timer_id)
        if entry is None:
            return False
        if entry._handle is not None:
            entry._handle.cancel()
        del _TIMERS[timer_id]
        return True


def cancel_all_timers() -> None:
    with _TIMERS_LOCK:
        for entry in _TIMERS.values():
            if entry.status == "running":
                entry.status = "cancelled"
                if entry._handle is not None:
                    entry._handle.cancel()


def start_timer(duration: timedelta, notify: Callable[[str], None]) -> None:
    create_timer(duration, notify, label="Timer")
