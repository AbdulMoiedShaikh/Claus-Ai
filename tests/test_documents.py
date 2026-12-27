from __future__ import annotations

import json
import sys
from io import BytesIO
from pathlib import Path
from types import ModuleType

import pytest
from docx import Document
from fastapi.testclient import TestClient

from backend.actions import ActionEngine
from backend.app import create_app
from backend.documents import DocumentError, DocumentLibrary
from backend.gemini_service import CancellationRegistry, GeminiNotConfiguredError
from backend.local_model import LocalDocumentModel, LocalModelError
from claus_learning_hub import LearningHub


def _library(tmp_path: Path) -> tuple[DocumentLibrary, Path]:
    drive = tmp_path / "drive"
    drive.mkdir()
    library = DocumentLibrary(
        db_path=tmp_path / "documents.db",
        settings_path=tmp_path / "documents-settings.json",
    )
    library.configure_folder(str(drive))
    return library, drive / "Claus AI"


def test_text_documents_are_stored_retrieved_deduplicated_and_removed(tmp_path):
    library, drive_root = _library(tmp_path)
    content = b"Project Atlas launches in April. The support team is based in Pune."

    first = library.add_document("../project-notes.txt", content)
    duplicate = library.add_document("renamed.txt", content)

    assert first["id"] == duplicate["id"]
    stored = drive_root / "Documents" / f"{first['id']}.txt"
    assert stored.read_bytes() == content
    excerpts = library.retrieve("When does Project Atlas launch?", [first["id"]])
    assert "launches in April" in excerpts[0]["text"]
    assert excerpts[0]["name"] == "project-notes.txt"
    assert library.delete_document(first["id"]) is True
    assert not stored.exists()
    with pytest.raises(DocumentError, match="No readable text"):
        library.retrieve("When does it launch?", [first["id"]])


def test_document_validation_and_drive_folder_switch(tmp_path):
    library, _ = _library(tmp_path)

    for filename, content, expected in (
        ("notes.csv", b"not supported", "Only PDF"),
        ("notes.txt", b"\xff", "UTF-8"),
        ("notes.pdf", b"not a pdf", "valid, text-based PDF"),
    ):
        with pytest.raises(DocumentError, match=expected):
            library.add_document(filename, content)

    library.add_document("notes.txt", b"Keep files in one Drive folder.")
    other_drive = tmp_path / "other-drive"
    other_drive.mkdir()
    with pytest.raises(DocumentError, match="Reconnect the original Drive folder"):
        library.configure_folder(str(other_drive))


def test_docx_text_is_extracted(tmp_path):
    library, _ = _library(tmp_path)
    buffer = BytesIO()
    document = Document()
    document.add_paragraph("The launch date is 18 September.")
    document.save(buffer)

    result = library.add_document("schedule.docx", buffer.getvalue())
    excerpts = library.retrieve("What is the launch date?", [result["id"]])

    assert "18 September" in excerpts[0]["text"]


def test_summary_retrieval_samples_across_a_long_document(tmp_path):
    library, _ = _library(tmp_path)
    text = "\n".join(
        f"SECTION {index}: Important project detail. " + ("background context " * 75)
        for index in range(12)
    )
    document = library.add_document("long.txt", text.encode())

    excerpts = library.retrieve("Summarize this document.", [document["id"]])
    training_chunks = library.training_chunks(limit=4)

    assert len(excerpts) == 6
    assert "SECTION 0" in excerpts[0]["text"]
    assert any("SECTION 11" in item["text"] for item in excerpts)
    assert len(training_chunks) == 4
    assert "SECTION 0" in training_chunks[0]["text"]
    assert "SECTION 11" in training_chunks[-1]["text"]


class FakeGemini:
    def __init__(self):
        self.cancellations = CancellationRegistry()
        self.generate_calls = 0
        self.stream_calls = 0

    def generate(self, *, history, prompt, model=None):
        self.generate_calls += 1
        raise GeminiNotConfiguredError("Gemini should not be used for document questions.")

    def stream(self, *, history, prompt, model=None, cancel_event=None):
        self.stream_calls += 1
        yield "Gemini fallback must not run."


class FakeLocalModel:
    def __init__(self, *, fail=False):
        self.fail = fail
        self.received_excerpts = []

    def status(self):
        return {
            "model": "test-local",
            "platform_supported": True,
            "mlx_installed": True,
            "ready": True,
            "base_model_downloaded": True,
            "adapter_trained": False,
            "training": {"status": "idle", "message": "Idle"},
            "message": "Ready",
        }

    def answer(self, question, excerpts, *, history=None):
        self.received_excerpts = excerpts
        if self.fail:
            raise LocalModelError("Local model unavailable.")
        return f"Local answer from {excerpts[0]['name']}."

    def start_training(self):
        return {"status": "preparing", "message": "Training"}

    def stop_training(self):
        return None


def _document_client(tmp_path, library, local_model, gemini):
    token = "documents-test-token"
    hub = LearningHub(
        db_path=tmp_path / "learning.db",
        model_path=tmp_path / "learning.pkl",
        migrate_legacy=False,
    )
    actions = ActionEngine(
        learning_hub=hub,
        notes_data_path=tmp_path / "assistant-data.json",
        shutdown_fn=lambda: None,
        open_app_fn=lambda _name: None,
        open_url_fn=lambda _url: True,
        play_music_fn=lambda _query: "https://example.test",
    )
    app = create_app(
        api_token=token,
        chat_db_path=tmp_path / "chat.db",
        notes_data_path=tmp_path / "assistant-data.json",
        learning_hub=hub,
        gemini_service=gemini,
        action_engine=actions,
        document_library=library,
        local_document_model=local_model,
        start_background_services=False,
    )
    return TestClient(app), {"Authorization": f"Bearer {token}"}


def test_document_chat_uses_local_model_without_gemini_or_openrouter(tmp_path):
    library, _ = _library(tmp_path)
    document = library.add_document(
        "project.txt", b"The launch is scheduled for 18 September in Pune."
    )
    model = FakeLocalModel()
    gemini = FakeGemini()
    client, headers = _document_client(tmp_path, library, model, gemini)

    conversation = client.post("/api/conversations", json={}, headers=headers).json()
    response = client.post(
        f"/api/conversations/{conversation['id']}/messages",
        json={
            "content": "When is the launch?",
            "document_ids": [document["id"]],
        },
        headers=headers,
    )

    assert response.status_code == 200
    assert response.json()["assistant_message"]["model"] == "claus-local-docs"
    assert response.json()["assistant_message"]["content"] == "Local answer from project.txt."
    assert "18 September" in model.received_excerpts[0]["text"]
    assert gemini.generate_calls == 0
    assert gemini.stream_calls == 0


def test_streaming_document_chat_uses_local_model_without_provider_fallback(tmp_path):
    library, _ = _library(tmp_path)
    document = library.add_document("project.txt", b"The event is on 18 September.")
    model = FakeLocalModel()
    gemini = FakeGemini()
    client, headers = _document_client(tmp_path, library, model, gemini)
    conversation = client.post("/api/conversations", json={}, headers=headers).json()

    with client.stream(
        "POST",
        f"/api/conversations/{conversation['id']}/messages/stream",
        json={
            "content": "When is the event?",
            "document_ids": [document["id"]],
            "request_id": "local-document-request",
        },
        headers=headers,
    ) as response:
        body = "".join(response.iter_text())

    assert response.status_code == 200
    assert "Local answer from project.txt." in body
    assert "claus-local-docs" in body
    assert gemini.stream_calls == 0


def test_document_chat_surfaces_local_model_failure_without_provider_fallback(tmp_path):
    library, _ = _library(tmp_path)
    document = library.add_document("project.txt", b"Private local document content.")
    gemini = FakeGemini()
    client, headers = _document_client(tmp_path, library, FakeLocalModel(fail=True), gemini)
    conversation = client.post("/api/conversations", json={}, headers=headers).json()

    response = client.post(
        f"/api/conversations/{conversation['id']}/messages",
        json={"content": "Summarize this.", "document_ids": [document["id"]]},
        headers=headers,
    )

    assert response.status_code == 503
    assert response.json()["code"] == "local_model_unavailable"
    assert gemini.generate_calls == 0
    assert gemini.stream_calls == 0


def test_upload_endpoint_requires_auth_and_indexes_file(tmp_path):
    library, drive_root = _library(tmp_path)
    client, headers = _document_client(tmp_path, library, FakeLocalModel(), FakeGemini())

    assert client.get("/api/documents").status_code == 401
    response = client.post(
        "/api/documents/upload",
        files=[("files", ("meeting.txt", b"Decisions are stored locally.", "text/plain"))],
        headers=headers,
    )

    assert response.status_code == 200
    body = response.json()
    assert body["document_count"] == 1
    assert body["documents"][0]["name"] == "meeting.txt"
    assert body["model"]["training"]["status"] == "preparing"
    assert (drive_root / "Documents" / f"{body['documents'][0]['id']}.txt").is_file()


def test_fine_tuning_keeps_only_answers_quoted_from_the_source(tmp_path):
    library, _ = _library(tmp_path)
    model = LocalDocumentModel(library)
    generated = iter(
        [
            '{"question":"When is the launch?","answer":"18 September"}',
            '{"question":"What is the budget?","answer":"$10 million"}',
        ]
    )
    model._generate = lambda *_args, **_kwargs: next(generated)
    chunks = [
        {"name": "plan.txt", "text": "The launch is on 18 September."},
        {"name": "plan.txt", "text": "The launch is on 18 September."},
    ]

    examples = model._training_examples(chunks)

    assert len(examples) == 1
    assert examples[0]["messages"][-1]["content"] == "18 September"


def test_base_model_retries_incomplete_weights_without_legacy_hub_error(monkeypatch, tmp_path):
    library, drive_root = _library(tmp_path)
    model = LocalDocumentModel(library)
    model_path = drive_root / "Models" / "base-model"
    model_path.mkdir(parents=True)
    (model_path / "config.json").write_text("{}", encoding="utf-8")
    (model_path / "model.safetensors.index.json").write_text(
        json.dumps({"weight_map": {"layer.weight": "model.safetensors"}}),
        encoding="utf-8",
    )
    (model_path / "model.safetensors").write_bytes(b"")
    calls = []

    hub = ModuleType("huggingface_hub")

    def snapshot_download(**kwargs):
        calls.append(kwargs)
        (model_path / "model.safetensors").write_bytes(b"model weights")

    hub.snapshot_download = snapshot_download
    monkeypatch.setitem(sys.modules, "huggingface_hub", hub)
    monkeypatch.setitem(sys.modules, "huggingface_hub.errors", ModuleType("huggingface_hub.errors"))

    assert model._ensure_base_model() == model_path
    assert calls[0]["force_download"] is True
