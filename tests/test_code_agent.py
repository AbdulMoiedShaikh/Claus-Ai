from __future__ import annotations

from pathlib import Path

from backend.code_agent import CodeAgentService, retrieve_workspace_context


def test_workspace_retrieval_ignores_secrets_and_dependencies(tmp_path: Path):
    (tmp_path / "backend").mkdir()
    (tmp_path / "node_modules" / "backend").mkdir(parents=True)
    (tmp_path / "backend" / "routes.py").write_text(
        'def create_route():\n    return "route implementation"\n'
        'API_KEY = "AIza123456789012345678901234567890"\n',
        encoding="utf-8",
    )
    (tmp_path / "backend" / ".env.local").write_text(
        "UNIQUE_PRIVATE_VALUE", encoding="utf-8"
    )
    (tmp_path / "node_modules" / "backend" / "routes.py").write_text(
        "dependency implementation", encoding="utf-8"
    )

    context = retrieve_workspace_context("explain route implementation", tmp_path)

    assert [item.path for item in context] == ["backend/routes.py"]
    assert "route implementation" in context[0].content
    assert "AIza" not in context[0].content
    assert "UNIQUE_PRIVATE_VALUE" not in context[0].content
    assert "dependency implementation" not in context[0].content


def test_workspace_retrieval_prefers_files_matching_query_content(tmp_path: Path):
    (tmp_path / "backend").mkdir()
    (tmp_path / "backend" / "app.py").write_text(
        "def stream_chat_endpoint():\n    return 'chat streaming endpoint'\n",
        encoding="utf-8",
    )
    (tmp_path / "main.py").write_text(
        "def main():\n    print('unrelated command line entry point')\n",
        encoding="utf-8",
    )

    context = retrieve_workspace_context("chat streaming endpoint", tmp_path)

    assert context[0].path == "backend/app.py"


def test_code_agent_uses_local_ollama_and_returns_referenced_paths(tmp_path, monkeypatch):
    source = tmp_path / "service.py"
    source.write_text("def calculate_total(items):\n    return sum(items)\n", encoding="utf-8")
    seen: dict[str, object] = {}

    class Response:
        status_code = 200

        def json(self):
            return {"message": {"content": "Use `sum` for the total."}}

    def fake_post(url, *, json, timeout, trust_env):
        seen["url"] = url
        seen["payload"] = json
        seen["timeout"] = timeout
        seen["trust_env"] = trust_env
        return Response()

    monkeypatch.setattr("backend.code_agent.httpx.post", fake_post)
    service = CodeAgentService(workspace_root=tmp_path)

    answer = service.ask("How does calculate_total work?")

    assert seen["url"] == "http://127.0.0.1:11434/api/chat"
    assert seen["trust_env"] is False
    assert answer["answer"] == "Use `sum` for the total."
    assert answer["context_files"] == ["service.py"]
    assert "calculate_total" in str(seen["payload"])
    assert seen["payload"]["options"] == {
        "temperature": 0.1,
        "num_ctx": 4096,
        "num_predict": 384,
    }
    assert "instead of guessing" in seen["payload"]["messages"][0]["content"]


def test_code_agent_reports_ollama_connection_failure(tmp_path, monkeypatch):
    import httpx
    import pytest

    from backend.code_agent import CodeAgentUnavailableError

    def fail_post(*args, **kwargs):
        raise httpx.ConnectError("connection refused")

    monkeypatch.setattr("backend.code_agent.httpx.post", fail_post)
    service = CodeAgentService(workspace_root=tmp_path)

    with pytest.raises(CodeAgentUnavailableError, match="Start Ollama"):
        service.ask("Explain this project")
