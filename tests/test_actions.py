from __future__ import annotations

import pytest

from backend.actions import ActionEngine, CONFIRMATION_PHRASE, find_known_site, parse_direct_command
from claus_learning_hub import LearningHub


def _make_engine(tmp_path):
    events = {"shutdown": 0, "opened_apps": [], "opened_urls": [], "music": []}
    hub = LearningHub(
        db_path=tmp_path / "learning.db",
        model_path=tmp_path / "model.pkl",
        migrate_legacy=False,
    )
    engine = ActionEngine(
        learning_hub=hub,
        notes_data_path=tmp_path / "notes.json",
        shutdown_fn=lambda: events.__setitem__("shutdown", events["shutdown"] + 1),
        open_app_fn=lambda name: events["opened_apps"].append(name),
        open_url_fn=lambda url: (events["opened_urls"].append(url) or True),
        play_music_fn=lambda q: (events["music"].append(q) or f"https://music.youtube.com/search?q={q}"),
    )
    return engine, events


def test_parse_direct_commands():
    assert parse_direct_command("note Buy milk") == ("add_note", {"text": "Buy milk"})
    assert parse_direct_command("show notes") == ("list_notes", {})
    assert parse_direct_command("set timer 5 minutes") == ("set_timer", {"duration_text": "5 minutes"})
    assert parse_direct_command("remind me in 10 minutes to stretch") == (
        "add_reminder",
        {"raw_command": "remind me in 10 minutes to stretch"},
    )
    assert parse_direct_command("shut down my mac") == ("shutdown_mac", {})
    assert parse_direct_command("open GitHub") == ("open_website", {"target": "GitHub"})
    assert parse_direct_command("open Calculator") == ("open_app", {"target": "Calculator"})
    assert parse_direct_command("play lo-fi beats") == ("play_music", {"target": "lo-fi beats"})
    assert parse_direct_command("learn open brave as open_app") == (
        "learn_example",
        {"text": "open brave", "intent": "open_app"},
    )
    assert parse_direct_command("ask What is FastAPI?") is None
    assert parse_direct_command("Explain quantum entanglement") is None
    assert parse_direct_command("hey claus open Safari", allow_wake_phrase=True) == (
        "open_app",
        {"target": "Safari"},
    )


def test_unknown_action_rejected(tmp_path):
    engine, _ = _make_engine(tmp_path)
    with pytest.raises(ValueError, match="allowlist"):
        engine.execute("run_shell_command", {"cmd": "rm -rf /"})


def test_shutdown_requires_explicit_confirmation(tmp_path):
    engine, events = _make_engine(tmp_path)
    card = engine.execute("shutdown_mac")
    assert card["status"] == "requires_confirmation"
    assert card["requires_confirmation"] is True
    assert card["confirmation_token"]
    assert events["shutdown"] == 0

    # Wrong phrase must fail without shutting down
    with pytest.raises(ValueError, match="confirm shutdown"):
        engine.confirm(card["confirmation_token"], confirmed=True, confirmation_phrase="yes")
    assert events["shutdown"] == 0

    # Re-issue token because failed lookup/pop removes token for safety (single-use)
    card2 = engine.execute("shutdown_mac")
    cancelled = engine.confirm(card2["confirmation_token"], confirmed=False)
    assert cancelled["status"] == "cancelled"
    assert events["shutdown"] == 0

    # Valid confirmation executes exactly once
    card3 = engine.execute("shutdown_mac")
    done = engine.confirm(
        card3["confirmation_token"],
        confirmed=True,
        confirmation_phrase=CONFIRMATION_PHRASE,
    )
    assert done["status"] == "completed"
    assert events["shutdown"] == 1

    # Reusing token fails
    with pytest.raises(LookupError):
        engine.confirm(
            card3["confirmation_token"],
            confirmed=True,
            confirmation_phrase=CONFIRMATION_PHRASE,
        )


def test_known_site_lookup_and_execution(tmp_path):
    engine, events = _make_engine(tmp_path)
    site = find_known_site("github.com")
    assert site is not None
    assert site[0] == "GitHub"

    card = engine.execute("open_website", {"target": "GitHub"})
    assert card["status"] == "completed"
    assert events["opened_urls"] == ["https://github.com/"]

    missing = engine.execute("open_website", {"target": "not-a-known-site.invalid"})
    assert missing["status"] == "failed"


def test_notes_and_music_actions(tmp_path):
    engine, events = _make_engine(tmp_path)
    note_card = engine.execute("add_note", {"text": "Test note"})
    assert note_card["status"] == "completed"

    list_card = engine.execute("list_notes")
    assert list_card["status"] == "completed"
    assert "Test note" in list_card["result_message"]

    music_card = engine.execute("play_music", {"target": "Nujabes"})
    assert music_card["status"] == "completed"
    assert events["music"] == ["Nujabes"]
