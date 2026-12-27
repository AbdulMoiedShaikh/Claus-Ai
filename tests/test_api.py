from __future__ import annotations

from datetime import datetime, timedelta

from fastapi.testclient import TestClient

from backend.actions import ActionEngine
from backend.app import create_app
from backend.gemini_service import GeminiNotConfiguredError
from claus_learning_hub import LearningHub


class FakeGemini:
    def __init__(self, should_fail_missing=False):
        from backend.gemini_service import CancellationRegistry

        self.cancellations = CancellationRegistry()
        self.should_fail_missing = should_fail_missing

    def generate(self, *, history, prompt, model=None):
        if self.should_fail_missing:
            raise GeminiNotConfiguredError("API key missing")
        return f"Echo: {prompt}"

    def stream(self, *, history, prompt, model=None, cancel_event=None):
        if self.should_fail_missing:
            raise GeminiNotConfiguredError("API key missing")
        for part in ["Hello ", "from ", f"Claus ({prompt})"]:
            if cancel_event and cancel_event.is_set():
                return
            yield part


def _build_client(tmp_path, *, token="secret-test-token", missing_key=False):
    hub = LearningHub(
        db_path=tmp_path / "learning.db",
        model_path=tmp_path / "learning.pkl",
        migrate_legacy=False,
    )
    shutdown_calls = []
    engine = ActionEngine(
        learning_hub=hub,
        notes_data_path=tmp_path / "assistant_data.json",
        shutdown_fn=lambda: shutdown_calls.append(True),
        open_app_fn=lambda name: None,
        open_url_fn=lambda url: True,
        play_music_fn=lambda q: f"https://music.youtube.com/search?q={q}",
    )
    app = create_app(
        api_token=token,
        chat_db_path=tmp_path / "chat.db",
        notes_data_path=tmp_path / "assistant_data.json",
        learning_hub=hub,
        gemini_service=FakeGemini(should_fail_missing=missing_key),
        action_engine=engine,
        start_background_services=False,
    )
    return TestClient(app), {"Authorization": f"Bearer {token}"}, shutdown_calls


def test_auth_required_and_health_open(tmp_path):
    client, headers, _ = _build_client(tmp_path)
    health = client.get("/api/health")
    assert health.status_code == 200
    assert health.json()["status"] == "ok"
    assert health.json()["auth_required"] is True

    assert client.get("/api/conversations").status_code == 401
    assert client.get("/api/conversations", headers={"Authorization": "Bearer wrong"}).status_code == 401
    assert client.get("/api/conversations", headers=headers).status_code == 200


def test_conversations_crud_and_search(tmp_path):
    client, headers, _ = _build_client(tmp_path)
    created = client.post("/api/conversations", json={"title": "New chat"}, headers=headers)
    assert created.status_code == 201
    cid = created.json()["id"]

    reply = client.post(
        f"/api/conversations/{cid}/messages",
        json={"content": "Explain FastAPI dependency injection"},
        headers=headers,
    )
    assert reply.status_code == 200
    assert "Echo: Explain FastAPI" in reply.json()["assistant_message"]["content"]

    search = client.get("/api/conversations?q=FastAPI", headers=headers)
    assert search.status_code == 200
    assert len(search.json()) == 1

    renamed = client.patch(f"/api/conversations/{cid}", json={"title": "FastAPI Notes"}, headers=headers)
    assert renamed.status_code == 200
    assert renamed.json()["title"] == "FastAPI Notes"

    deleted = client.delete(f"/api/conversations/{cid}", headers=headers)
    assert deleted.status_code == 200
    assert client.get(f"/api/conversations/{cid}", headers=headers).status_code == 404


def test_streaming_chat_and_local_command_without_gemini(tmp_path):
    client, headers, _ = _build_client(tmp_path, missing_key=True)
    cid = client.post("/api/conversations", json={}, headers=headers).json()["id"]

    # Local command succeeds even when Gemini API key is missing!
    with client.stream(
        "POST",
        f"/api/conversations/{cid}/messages/stream",
        json={"content": "note Buy coffee beans"},
        headers=headers,
    ) as resp:
        assert resp.status_code == 200
        body = "".join(resp.iter_text())
    assert "event: action" in body
    assert "Buy coffee beans" in body

    notes = client.get("/api/notes", headers=headers)
    assert notes.status_code == 200
    assert notes.json()[0]["text"] == "Buy coffee beans"

    # Gemini prompt reports clean error without crashing
    fail = client.post(
        f"/api/conversations/{cid}/messages",
        json={"content": "What is the capital of Japan?"},
        headers=headers,
    )
    assert fail.status_code == 503
    assert fail.json()["code"] == "missing_api_key"


def test_non_macos_platform_cannot_run_macos_actions(tmp_path):
    client, headers, shutdown_calls = _build_client(tmp_path, missing_key=True)
    cid = client.post("/api/conversations", json={}, headers=headers).json()["id"]

    with client.stream(
        "POST",
        f"/api/conversations/{cid}/messages/stream",
        json={"content": "open app Calculator", "platform": "windows"},
        headers=headers,
    ) as response:
        body = "".join(response.iter_text())
    assert response.status_code == 200
    assert "only on macOS" in body
    assert "event: action" not in body

    direct = client.post(
        "/api/actions/execute",
        json={"action_type": "open_app", "target": "Calculator", "platform": "android"},
        headers=headers,
    )
    assert direct.status_code == 403

    shutdown = client.post(
        "/api/actions/execute",
        json={"action_type": "shutdown_mac"},
        headers=headers,
    )
    confirmed = client.post(
        "/api/actions/confirm",
        json={
            "confirmation_token": shutdown.json()["confirmation_token"],
            "confirmed": True,
            "confirmation_phrase": "confirm shutdown",
            "platform": "windows",
        },
        headers=headers,
    )
    assert confirmed.status_code == 403
    assert shutdown_calls == []


def test_notes_reminders_timers_and_shutdown_gate(tmp_path):
    client, headers, shutdown_calls = _build_client(tmp_path)

    # Notes CRUD
    n = client.post("/api/notes", json={"text": "Review PR"}, headers=headers)
    assert n.status_code == 201
    nid = n.json()["id"]
    assert client.patch(f"/api/notes/{nid}", json={"text": "Review PR #4"}, headers=headers).status_code == 200
    assert client.delete(f"/api/notes/{nid}", headers=headers).status_code == 200

    # Reminders CRUD
    future = (datetime.now() + timedelta(hours=2)).isoformat()
    r = client.post("/api/reminders", json={"text": "Call Sam", "due_at": future}, headers=headers)
    assert r.status_code == 201
    rid = r.json()["id"]
    assert len(client.get("/api/reminders", headers=headers).json()) == 1
    assert client.delete(f"/api/reminders/{rid}", headers=headers).status_code == 200

    # Timer create + cancel + delete
    t = client.post("/api/timers", json={"label": "Tea", "duration_seconds": 60}, headers=headers)
    assert t.status_code == 201
    tid = t.json()["id"]
    assert client.post(f"/api/timers/{tid}/cancel", headers=headers).json()["status"] == "cancelled"
    assert client.delete(f"/api/timers/{tid}", headers=headers).status_code == 200

    # Shutdown action requires confirmation via /api/actions/confirm
    sd = client.post("/api/actions/execute", json={"action_type": "shutdown_mac"}, headers=headers)
    assert sd.status_code == 200
    token = sd.json()["confirmation_token"]
    assert sd.json()["requires_confirmation"] is True
    assert shutdown_calls == []

    bad = client.post(
        "/api/actions/confirm",
        json={"confirmation_token": token, "confirmed": True, "confirmation_phrase": "nope"},
        headers=headers,
    )
    assert bad.status_code == 400
    assert shutdown_calls == []

    sd2 = client.post("/api/actions/execute", json={"action_type": "shutdown_mac"}, headers=headers)
    ok = client.post(
        "/api/actions/confirm",
        json={
            "confirmation_token": sd2.json()["confirmation_token"],
            "confirmed": True,
            "confirmation_phrase": "confirm shutdown",
        },
        headers=headers,
    )
    assert ok.status_code == 200
    assert ok.json()["status"] == "completed"
    assert shutdown_calls == [True]


def test_invalid_gemini_key_error_is_actionable():
    from backend.gemini_service import _friendly_api_error

    class InvalidKeyError:
        code = 400
        status = "INVALID_ARGUMENT"

        def __str__(self):
            return "400 API_KEY_INVALID: API key not valid"

    message, retryable = _friendly_api_error(InvalidKeyError())  # type: ignore[arg-type]
    assert "invalid" in message.lower()
    assert "Settings" in message
    assert retryable is False


def test_code_agent_routes_require_auth_and_return_local_answer(tmp_path):
    hub = LearningHub(
        db_path=tmp_path / "learning.db",
        model_path=tmp_path / "learning.pkl",
        migrate_legacy=False,
    )

    class FakeCodeAgent:
        def status(self):
            return {
                "connected": True,
                "model_available": True,
                "model": "qwen2.5-coder:7b",
                "workspace": "Claus Ai",
                "message": "Qwen is ready.",
            }

        def ask(self, question):
            return {
                "answer": f"Local answer: {question}",
                "model": "qwen2.5-coder:7b",
                "context_files": ["backend/app.py"],
            }

    app = create_app(
        api_token="code-agent-test-token",
        chat_db_path=tmp_path / "chat.db",
        notes_data_path=tmp_path / "notes.json",
        learning_hub=hub,
        code_agent_service=FakeCodeAgent(),
        start_background_services=False,
    )
    client = TestClient(app)
    headers = {"Authorization": "Bearer code-agent-test-token"}

    assert client.get("/api/code-agent/status").status_code == 401
    assert client.get("/api/code-agent/status", headers=headers).json()["model_available"]
    response = client.post(
        "/api/code-agent/ask",
        json={"question": "Explain chat routing"},
        headers=headers,
    )
    assert response.status_code == 200
    assert response.json()["answer"] == "Local answer: Explain chat routing"
    assert response.json()["context_files"] == ["backend/app.py"]


def test_openrouter_nemotron_provider_routing(tmp_path):
    from backend.config import get_provider_for_model

    assert get_provider_for_model("nvidia/nemotron-3.5-lightning:free") == "openrouter"
    assert get_provider_for_model("gemini-2.5-flash") == "gemini"

    class FakeOpenRouter:
        def __init__(self):
            from backend.gemini_service import CancellationRegistry

            self.cancellations = CancellationRegistry()
            self.models_seen = []

        def generate(self, *, history, prompt, model=None):
            self.models_seen.append(model)
            return f"Nemotron({model}): {prompt}"

        def stream(self, *, history, prompt, model=None, cancel_event=None):
            self.models_seen.append(model)
            yield f"Nemotron stream ({model})"

    hub = LearningHub(
        db_path=tmp_path / "learning.db",
        model_path=tmp_path / "learning.pkl",
        migrate_legacy=False,
    )
    fake_or = FakeOpenRouter()
    app = create_app(
        api_token="tok",
        chat_db_path=tmp_path / "chat.db",
        notes_data_path=tmp_path / "notes.json",
        learning_hub=hub,
        gemini_service=FakeGemini(should_fail_missing=True),
        openrouter_service=fake_or,
        start_background_services=False,
    )
    client = TestClient(app)
    headers = {"Authorization": "Bearer tok"}
    cid = client.post(
        "/api/conversations",
        json={"model": "nvidia/nemotron-3.5-lightning:free"},
        headers=headers,
    ).json()["id"]

    # Should route to OpenRouter even though Gemini key is missing!
    resp = client.post(
        f"/api/conversations/{cid}/messages",
        json={"content": "Say hi from Nemotron"},
        headers=headers,
    )
    assert resp.status_code == 200
    assert "Nemotron(nvidia/nemotron-3.5-lightning:free)" in resp.json()["assistant_message"]["content"]
    assert fake_or.models_seen == ["nvidia/nemotron-3.5-lightning:free"]


def test_strip_markdown_for_speech():
    from backend.voice_service import _strip_markdown_for_speech

    cleaned = _strip_markdown_for_speech(
        "## Title\nHere is **bold** and `code` and [link](https://example.com).\n```py\nprint(1)\n```"
    )
    assert "**" not in cleaned
    assert "`" not in cleaned
    assert "https://" not in cleaned
    assert "bold" in cleaned
    assert "code" in cleaned
    assert "Code block shown on screen." in cleaned
