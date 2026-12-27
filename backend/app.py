from __future__ import annotations

import asyncio
import json
import subprocess
import time
import uuid
from contextlib import asynccontextmanager
from datetime import datetime
from pathlib import Path
from typing import Any, AsyncIterator

from fastapi import FastAPI, File, HTTPException, Query, UploadFile, status
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import JSONResponse, StreamingResponse

from backend import APP_VERSION
from backend.code_agent import (
    CodeAgentRequestError,
    CodeAgentService,
    CodeAgentUnavailableError,
)
from backend.documents import (
    MAX_DOCUMENTS_PER_UPLOAD,
    MAX_DOCUMENT_BYTES,
    DocumentError,
    DocumentLibrary,
)
from backend.local_model import LocalDocumentModel, LocalModelError
from backend.actions import (
    MACOS_ONLY_ACTIONS,
    ActionEngine,
    list_known_sites,
    parse_direct_command,
)
from backend.config import (
    APP_SUPPORT_DIR,
    AVAILABLE_MODELS,
    CHAT_DB_PATH,
    DEFAULT_MODEL,
    GEMINI_MODELS,
    OPENROUTER_NEMOTRON_MODELS,
    clear_gemini_api_key,
    clear_openrouter_api_key,
    get_allowed_origins,
    get_gemini_key_status,
    get_openrouter_key_status,
    get_provider_for_model,
    normalize_model,
    set_gemini_api_key,
    set_openrouter_api_key,
)
from backend.gemini_service import (
    GeminiNotConfiguredError,
    GeminiRequestError,
    GeminiService,
)
from backend.openrouter_service import OpenRouterService
from backend.schemas import (
    ActionConfirmRequest,
    ActionExecuteRequest,
    ApiKeyUpdateRequest,
    CancelRequest,
    CodeAgentAskRequest,
    ConversationCreateRequest,
    ConversationRenameRequest,
    DocumentFolderRequest,
    HealthResponse,
    LearningExampleCreateRequest,
    LearningPredictRequest,
    NoteCreateRequest,
    NoteUpdateRequest,
    PreferencesUpdateRequest,
    ReminderCreateRequest,
    SendMessageRequest,
    TimerCreateRequest,
    VoiceListenRequest,
    VoiceSpeakRequest,
)
from backend.security import create_auth_dependency
from backend.storage import ChatStorage
from backend.voice_service import VoiceService
from claus_learning_hub import LearningHub, hub as default_learning_hub
from data import (
    cancel_all_timers,
    cancel_timer,
    create_note,
    create_reminder,
    create_timer,
    delete_note,
    delete_reminder,
    dismiss_timer,
    get_data_file_path,
    list_notes,
    list_reminders,
    list_timers,
    parse_duration,
    start_reminder_service,
    stop_reminder_service,
    update_note,
)


def _sse(event: str, data: dict[str, Any]) -> str:
    return f"event: {event}\ndata: {json.dumps(data)}\n\n"


def _send_macos_notification(title: str, message: str) -> None:
    """Best-effort macOS native notification without interpolating untrusted scripts."""
    safe_title = (title or "Claus AI")[:80]
    safe_msg = (message or "")[:200]
    script = (
        "on run argv\n"
        "  display notification (item 2 of argv) with title (item 1 of argv)\n"
        "end run"
    )
    try:
        subprocess.Popen(
            ["osascript", "-e", script, "--", safe_title, safe_msg],
            stdout=subprocess.DEVNULL,
            stderr=subprocess.DEVNULL,
        )
    except Exception:
        pass


def create_app(
    *,
    api_token: str | None = None,
    chat_db_path: Path | None = None,
    notes_data_path: Path | None = None,
    learning_hub: LearningHub | None = None,
    gemini_service: GeminiService | None = None,
    openrouter_service: OpenRouterService | None = None,
    action_engine: ActionEngine | None = None,
    voice_service: VoiceService | None = None,
    code_agent_service: CodeAgentService | None = None,
    document_library: DocumentLibrary | None = None,
    local_document_model: LocalDocumentModel | None = None,
    documents_db_path: Path | None = None,
    documents_settings_path: Path | None = None,
    start_background_services: bool = True,
) -> FastAPI:
    started_at = time.time()
    storage = ChatStorage(chat_db_path or CHAT_DB_PATH)
    lh = learning_hub or default_learning_hub
    gemini = gemini_service or GeminiService()
    openrouter = openrouter_service or OpenRouterService(cancellations=gemini.cancellations)
    voice = voice_service or VoiceService()
    code_agent = code_agent_service or CodeAgentService()
    documents = document_library or DocumentLibrary(
        db_path=documents_db_path or APP_SUPPORT_DIR / "documents.db",
        settings_path=documents_settings_path or APP_SUPPORT_DIR / "documents.json",
    )
    local_model = local_document_model or LocalDocumentModel(documents)

    def _select_provider(model: str | None):
        return openrouter if get_provider_for_model(model) == "openrouter" else gemini

    def _notify(kind: str, title: str, message: str) -> None:
        try:
            storage.add_notification(kind, title, message)
        except Exception:
            pass
        _send_macos_notification(title, message)
        try:
            if storage.get_preferences().get("tts_enabled"):
                voice.speak(message)
        except Exception:
            pass

    actions = action_engine or ActionEngine(
        learning_hub=lh,
        notify_callback=_notify,
        notes_data_path=notes_data_path,
    )

    @asynccontextmanager
    async def lifespan(_app: FastAPI):
        if start_background_services:
            start_reminder_service(
                lambda msg: _notify("reminder", "Claus Reminder", msg)
            )
        try:
            yield
        finally:
            local_model.stop_training()
            voice.cancel_listen()
            if start_background_services:
                stop_reminder_service()
                cancel_all_timers()

    app = FastAPI(
        title="Claus AI Backend",
        version=APP_VERSION,
        docs_url="/api/docs",
        redoc_url=None,
        lifespan=lifespan,
    )

    app.add_middleware(
        CORSMiddleware,
        allow_origins=get_allowed_origins(),
        allow_credentials=False,
        allow_methods=["GET", "POST", "PUT", "PATCH", "DELETE", "OPTIONS"],
        allow_headers=["Authorization", "Content-Type", "X-Claus-Token"],
    )

    auth = [create_auth_dependency(api_token)]

    # Attach services for testability / inspection
    app.state.storage = storage
    app.state.actions = actions
    app.state.gemini = gemini
    app.state.openrouter = openrouter
    app.state.voice = voice
    app.state.code_agent = code_agent
    app.state.learning_hub = lh
    app.state.documents = documents
    app.state.local_document_model = local_model

    # ── Health (public loopback check for startup readiness probe) ──
    @app.get("/api/health", response_model=HealthResponse, tags=["system"])
    def health() -> HealthResponse:
        key_status = get_gemini_key_status()
        or_status = get_openrouter_key_status()
        stats = lh.get_stats()
        return HealthResponse(
            version=APP_VERSION,
            gemini_configured=bool(key_status["configured"]),
            gemini_source=str(key_status["source"]),
            openrouter_configured=bool(or_status["configured"]),
            openrouter_source=str(or_status["source"]),
            sklearn_available=bool(stats["sklearn_available"]),
            data_dir=str(APP_SUPPORT_DIR),
            auth_required=bool(api_token),
            uptime_seconds=round(max(0.0, time.time() - started_at), 2),
        )

    # ── Conversations & Chat ──
    @app.get("/api/conversations", dependencies=auth, tags=["chat"])
    def list_conversations(q: str = Query(default="", max_length=200)) -> list[dict[str, Any]]:
        return storage.list_conversations(q)

    @app.post(
        "/api/conversations",
        dependencies=auth,
        status_code=status.HTTP_201_CREATED,
        tags=["chat"],
    )
    def create_conversation(body: ConversationCreateRequest) -> dict[str, Any]:
        return storage.create_conversation(title=body.title, model=body.model)

    @app.get("/api/conversations/{conversation_id}", dependencies=auth, tags=["chat"])
    def get_conversation(conversation_id: str) -> dict[str, Any]:
        conv = storage.get_conversation(conversation_id)
        if conv is None:
            raise HTTPException(status_code=404, detail="Conversation not found.")
        return conv

    @app.patch("/api/conversations/{conversation_id}", dependencies=auth, tags=["chat"])
    def rename_conversation(conversation_id: str, body: ConversationRenameRequest) -> dict[str, Any]:
        try:
            updated = storage.rename_conversation(conversation_id, body.title)
        except ValueError as exc:
            raise HTTPException(status_code=400, detail=str(exc)) from exc
        if updated is None:
            raise HTTPException(status_code=404, detail="Conversation not found.")
        return updated

    @app.delete("/api/conversations/{conversation_id}", dependencies=auth, tags=["chat"])
    def delete_conversation(conversation_id: str) -> dict[str, Any]:
        if not storage.delete_conversation(conversation_id):
            raise HTTPException(status_code=404, detail="Conversation not found.")
        return {"deleted": True, "id": conversation_id}

    @app.post("/api/conversations/{conversation_id}/messages", dependencies=auth, tags=["chat"])
    def send_message(conversation_id: str, body: SendMessageRequest) -> dict[str, Any]:
        conv = storage.get_conversation(conversation_id)
        if conv is None:
            raise HTTPException(status_code=404, detail="Conversation not found.")

        prefs = storage.get_preferences()
        chosen_model = normalize_model(body.model or conv["model"] or prefs["model"])
        user_msg = storage.add_message(
            conversation_id,
            "user",
            body.content.strip(),
            model="claus-local-docs" if body.document_ids else chosen_model,
            auto_title=True,
        )

        # Check explicit allowlisted command first (works without Gemini!)
        parsed = parse_direct_command(
            body.content, allow_wake_phrase=bool(prefs.get("wake_phrase_enabled"))
        )
        if parsed is not None:
            action_type, args = parsed
            if body.platform != "macos" and action_type in MACOS_ONLY_ACTIONS:
                message = "Device controls are currently available only on macOS."
                assistant_msg = storage.add_message(
                    conversation_id,
                    "assistant",
                    message,
                    status="complete",
                    model="claus-local",
                )
                return {
                    "conversation": storage.get_conversation_summary(conversation_id),
                    "user_message": user_msg,
                    "assistant_message": assistant_msg,
                    "actions": [],
                }
            card = actions.execute(
                action_type, args, source=body.source, conversation_id=conversation_id
            )
            storage.record_action_event(card, conversation_id=conversation_id)
            assistant_msg = storage.add_message(
                conversation_id,
                "assistant",
                card["result_message"],
                status="complete" if card["status"] != "failed" else "error",
                model="claus-local",
                actions=[card],
                error=card["result_message"] if card["status"] == "failed" else None,
            )
            if body.speak_reply or prefs.get("tts_enabled"):
                voice.speak(card["result_message"])
            return {
                "conversation": storage.get_conversation_summary(conversation_id),
                "user_message": user_msg,
                "assistant_message": assistant_msg,
                "actions": [card],
            }

        history = conv["messages"]
        if body.document_ids:
            try:
                excerpts = documents.retrieve(body.content.strip(), body.document_ids)
                answer = local_model.answer(body.content.strip(), excerpts, history=history)
            except DocumentError as exc:
                raise HTTPException(status_code=400, detail=str(exc)) from exc
            except LocalModelError as exc:
                assistant_msg = storage.add_message(
                    conversation_id,
                    "assistant",
                    "",
                    status="error",
                    model="claus-local-docs",
                    error=str(exc),
                )
                return JSONResponse(
                    status_code=503,
                    content={
                        "detail": str(exc),
                        "code": "local_model_unavailable",
                        "retryable": True,
                        "conversation": storage.get_conversation_summary(conversation_id),
                        "user_message": user_msg,
                        "assistant_message": assistant_msg,
                    },
                )
            assistant_msg = storage.add_message(
                conversation_id, "assistant", answer, status="complete", model="claus-local-docs"
            )
            if body.speak_reply or prefs.get("tts_enabled"):
                voice.speak(answer)
            return {
                "conversation": storage.get_conversation_summary(conversation_id),
                "user_message": user_msg,
                "assistant_message": assistant_msg,
                "actions": [],
            }

        provider = _select_provider(chosen_model)
        try:
            answer = provider.generate(history=history, prompt=body.content.strip(), model=chosen_model)
            assistant_msg = storage.add_message(
                conversation_id, "assistant", answer, status="complete", model=chosen_model
            )
            if body.speak_reply or prefs.get("tts_enabled"):
                voice.speak(answer)
            return {
                "conversation": storage.get_conversation_summary(conversation_id),
                "user_message": user_msg,
                "assistant_message": assistant_msg,
                "actions": [],
            }
        except GeminiNotConfiguredError as exc:
            assistant_msg = storage.add_message(
                conversation_id, "assistant", "", status="error", model=chosen_model, error=str(exc)
            )
            return JSONResponse(
                status_code=503,
                content={
                    "detail": str(exc),
                    "code": "missing_api_key",
                    "retryable": False,
                    "conversation": storage.get_conversation_summary(conversation_id),
                    "user_message": user_msg,
                    "assistant_message": assistant_msg,
                },
            )
        except GeminiRequestError as exc:
            assistant_msg = storage.add_message(
                conversation_id, "assistant", "", status="error", model=chosen_model, error=str(exc)
            )
            return JSONResponse(
                status_code=502,
                content={
                    "detail": str(exc),
                    "code": "gemini_error",
                    "retryable": exc.retryable,
                    "conversation": storage.get_conversation_summary(conversation_id),
                    "user_message": user_msg,
                    "assistant_message": assistant_msg,
                },
            )

    @app.post("/api/conversations/{conversation_id}/messages/stream", dependencies=auth, tags=["chat"])
    async def stream_message(conversation_id: str, body: SendMessageRequest) -> StreamingResponse:
        conv = storage.get_conversation(conversation_id)
        if conv is None:
            raise HTTPException(status_code=404, detail="Conversation not found.")

        request_id = body.request_id or str(uuid.uuid4())
        prefs = storage.get_preferences()
        chosen_model = normalize_model(body.model or conv["model"] or prefs["model"])
        history = conv["messages"]
        prompt = body.content.strip()

        user_msg = storage.add_message(
            conversation_id,
            "user",
            prompt,
            model="claus-local-docs" if body.document_ids else chosen_model,
            auto_title=True,
        )
        assistant_msg = storage.add_message(
            conversation_id,
            "assistant",
            "",
            status="streaming",
            model="claus-local-docs" if body.document_ids else chosen_model,
        )

        async def event_stream() -> AsyncIterator[str]:
            yield _sse(
                "start",
                {
                    "request_id": request_id,
                    "conversation": storage.get_conversation_summary(conversation_id),
                    "user_message": user_msg,
                    "assistant_message": assistant_msg,
                },
            )

            # 1) Explicit allowlisted local action route (works offline / without Gemini)
            parsed = parse_direct_command(
                prompt, allow_wake_phrase=bool(prefs.get("wake_phrase_enabled"))
            )
            if parsed is not None:
                action_type, args = parsed
                if body.platform != "macos" and action_type in MACOS_ONLY_ACTIONS:
                    message = "Device controls are currently available only on macOS."
                    updated = storage.update_message(
                        assistant_msg["id"],
                        content=message,
                        status="complete",
                    )
                    yield _sse("delta", {"text": message})
                    yield _sse(
                        "done",
                        {
                            "request_id": request_id,
                            "status": updated["status"] if updated else "complete",
                            "assistant_message": updated,
                            "conversation": storage.get_conversation_summary(conversation_id),
                        },
                    )
                    return
                card = actions.execute(
                    action_type, args, source=body.source, conversation_id=conversation_id
                )
                storage.record_action_event(card, conversation_id=conversation_id)
                updated = storage.update_message(
                    assistant_msg["id"],
                    content=card["result_message"],
                    status="complete" if card["status"] != "failed" else "error",
                    actions=[card],
                    error=card["result_message"] if card["status"] == "failed" else None,
                )
                if body.speak_reply or prefs.get("tts_enabled"):
                    voice.speak(card["result_message"])
                yield _sse("action", {"action": card})
                yield _sse("delta", {"text": card["result_message"]})
                yield _sse(
                    "done",
                    {
                        "request_id": request_id,
                        "status": updated["status"] if updated else "complete",
                        "assistant_message": updated,
                        "conversation": storage.get_conversation_summary(conversation_id),
                    },
                )
                return

            if body.document_ids:
                try:
                    excerpts = documents.retrieve(prompt, body.document_ids)
                    answer = await asyncio.to_thread(
                        local_model.answer, prompt, excerpts, history=history
                    )
                    updated = storage.update_message(
                        assistant_msg["id"],
                        content=answer,
                        status="complete",
                    )
                    if updated:
                        updated["model"] = "claus-local-docs"
                    if body.speak_reply or prefs.get("tts_enabled"):
                        voice.speak(answer)
                    for offset in range(0, len(answer), 160):
                        yield _sse("delta", {"text": answer[offset : offset + 160]})
                    yield _sse(
                        "done",
                        {
                            "request_id": request_id,
                            "status": "complete",
                            "assistant_message": updated,
                            "conversation": storage.get_conversation_summary(conversation_id),
                        },
                    )
                except (DocumentError, LocalModelError) as exc:
                    error_code = (
                        "document_error" if isinstance(exc, DocumentError) else "local_model_unavailable"
                    )
                    updated = storage.update_message(
                        assistant_msg["id"],
                        content="",
                        status="error",
                        error=str(exc),
                    )
                    yield _sse(
                        "error",
                        {"code": error_code, "message": str(exc), "retryable": isinstance(exc, LocalModelError)},
                    )
                    yield _sse(
                        "done",
                        {
                            "request_id": request_id,
                            "status": "error",
                            "assistant_message": updated,
                            "conversation": storage.get_conversation_summary(conversation_id),
                        },
                    )
                return

            # 2) Streaming Gemini generation with cancellation
            cancel_event = gemini.cancellations.register(request_id)
            loop = asyncio.get_running_loop()
            queue: asyncio.Queue[tuple[str, Any]] = asyncio.Queue()

            def _worker() -> None:
                provider = _select_provider(chosen_model)
                try:
                    for chunk in provider.stream(
                        history=history,
                        prompt=prompt,
                        model=chosen_model,
                        cancel_event=cancel_event,
                    ):
                        loop.call_soon_threadsafe(queue.put_nowait, ("delta", chunk))
                    loop.call_soon_threadsafe(queue.put_nowait, ("end", None))
                except GeminiNotConfiguredError as exc:
                    loop.call_soon_threadsafe(
                        queue.put_nowait,
                        ("error", {"code": "missing_api_key", "message": str(exc), "retryable": False}),
                    )
                except GeminiRequestError as exc:
                    loop.call_soon_threadsafe(
                        queue.put_nowait,
                        ("error", {"code": "gemini_error", "message": str(exc), "retryable": exc.retryable}),
                    )
                except Exception:
                    loop.call_soon_threadsafe(
                        queue.put_nowait,
                        ("error", {"code": "unexpected_error", "message": "Streaming failed unexpectedly.", "retryable": True}),
                    )

            worker_task = asyncio.create_task(asyncio.to_thread(_worker))
            chunks: list[str] = []
            final_status = "complete"
            final_error: str | None = None

            try:
                while True:
                    kind, payload = await queue.get()
                    if kind == "delta":
                        chunks.append(payload)
                        yield _sse("delta", {"text": payload})
                    elif kind == "error":
                        final_status = "error"
                        final_error = payload["message"]
                        yield _sse("error", payload)
                        break
                    elif kind == "end":
                        break
                if cancel_event.is_set() and final_status != "error":
                    final_status = "cancelled"
            finally:
                gemini.cancellations.unregister(request_id)
                await worker_task

            full_text = "".join(chunks)
            updated = storage.update_message(
                assistant_msg["id"],
                content=full_text,
                status=final_status,
                error=final_error,
            )
            if final_status == "complete" and full_text and (body.speak_reply or prefs.get("tts_enabled")):
                voice.speak(full_text)
            yield _sse(
                "done",
                {
                    "request_id": request_id,
                    "status": final_status,
                    "assistant_message": updated,
                    "conversation": storage.get_conversation_summary(conversation_id),
                },
            )

        return StreamingResponse(
            event_stream(),
            media_type="text/event-stream",
            headers={
                "Cache-Control": "no-cache",
                "Connection": "keep-alive",
                "X-Accel-Buffering": "no",
            },
        )

    @app.post("/api/chat/cancel", dependencies=auth, tags=["chat"])
    def cancel_stream(body: CancelRequest) -> dict[str, Any]:
        cancelled = gemini.cancellations.cancel(body.request_id)
        return {"request_id": body.request_id, "cancelled": cancelled}

    # ── Local document library ──
    @app.get("/api/documents", dependencies=auth, tags=["documents"])
    def list_documents() -> dict[str, Any]:
        return {
            **documents.status(),
            "documents": documents.list_documents(),
            "model": local_model.status(),
        }

    @app.post("/api/documents/folder", dependencies=auth, tags=["documents"])
    def configure_documents_folder(body: DocumentFolderRequest) -> dict[str, Any]:
        try:
            return documents.configure_folder(body.path)
        except DocumentError as exc:
            raise HTTPException(status_code=400, detail=str(exc)) from exc

    @app.post("/api/documents/upload", dependencies=auth, tags=["documents"])
    async def upload_documents(files: list[UploadFile] = File(...)) -> dict[str, Any]:
        if not files or len(files) > MAX_DOCUMENTS_PER_UPLOAD:
            raise HTTPException(
                status_code=400,
                detail=f"Choose between 1 and {MAX_DOCUMENTS_PER_UPLOAD} files per upload.",
            )
        existing_ids = {item["id"] for item in documents.list_documents()}
        uploaded: list[dict[str, Any]] = []
        errors: list[dict[str, str]] = []
        for file in files:
            name = file.filename or "document"
            content = await file.read(MAX_DOCUMENT_BYTES + 1)
            try:
                uploaded.append(documents.add_document(name, content))
            except DocumentError as exc:
                errors.append({"name": name, "error": str(exc)})
            finally:
                await file.close()
        if not uploaded:
            raise HTTPException(
                status_code=400,
                detail="No documents were added. " + "; ".join(item["error"] for item in errors),
            )
        training: dict[str, Any] | None = None
        if any(item["id"] not in existing_ids for item in uploaded):
            try:
                training = local_model.start_training()
            except LocalModelError as exc:
                training = {"status": "error", "message": str(exc), "error": str(exc)}
        else:
            training = local_model.status()["training"]
        model_status = local_model.status()
        model_status["training"] = training
        return {
            **documents.status(),
            "documents": documents.list_documents(),
            "uploaded": uploaded,
            "errors": errors,
            "model": model_status,
        }

    @app.delete("/api/documents/{document_id}", dependencies=auth, tags=["documents"])
    def delete_document(document_id: str) -> dict[str, Any]:
        try:
            if not documents.delete_document(document_id):
                raise HTTPException(status_code=404, detail="Document not found.")
        except DocumentError as exc:
            raise HTTPException(status_code=400, detail=str(exc)) from exc
        return {"deleted": True, "id": document_id}

    @app.get("/api/documents/model", dependencies=auth, tags=["documents"])
    def local_document_model_status() -> dict[str, Any]:
        return local_model.status()

    @app.post("/api/documents/train", dependencies=auth, tags=["documents"])
    def train_local_document_model() -> dict[str, Any]:
        try:
            return local_model.start_training()
        except LocalModelError as exc:
            raise HTTPException(status_code=503, detail=str(exc)) from exc

    # ── Actions & Confirmation ──
    @app.post("/api/actions/execute", dependencies=auth, tags=["actions"])
    def execute_action(body: ActionExecuteRequest) -> dict[str, Any]:
        if body.action_type in MACOS_ONLY_ACTIONS and body.platform != "macos":
            raise HTTPException(
                status_code=403,
                detail="Device controls are currently available only on macOS.",
            )
        try:
            card = actions.execute(
                body.action_type,
                {"target": body.target} if body.target is not None else {},
                conversation_id=body.conversation_id,
            )
        except ValueError as exc:
            raise HTTPException(status_code=400, detail=str(exc)) from exc
        storage.record_action_event(card, conversation_id=body.conversation_id)
        return card

    @app.post("/api/actions/confirm", dependencies=auth, tags=["actions"])
    def confirm_action(body: ActionConfirmRequest) -> dict[str, Any]:
        if body.platform != "macos":
            raise HTTPException(
                status_code=403,
                detail="Device controls are currently available only on macOS.",
            )
        try:
            card = actions.confirm(
                body.confirmation_token,
                confirmed=body.confirmed,
                confirmation_phrase=body.confirmation_phrase,
            )
        except LookupError as exc:
            raise HTTPException(status_code=404, detail=str(exc)) from exc
        except ValueError as exc:
            raise HTTPException(status_code=400, detail=str(exc)) from exc
        storage.record_action_event(card)
        return card

    @app.get("/api/actions/history", dependencies=auth, tags=["actions"])
    def list_action_history(limit: int = Query(default=40, ge=1, le=200)) -> list[dict[str, Any]]:
        return storage.list_action_events(limit)

    @app.get("/api/sites", dependencies=auth, tags=["actions"])
    def get_sites(q: str = Query(default="", max_length=100)) -> list[dict[str, str]]:
        all_sites = list_known_sites()
        needle = q.strip().casefold()
        if not needle:
            return all_sites
        return [
            s for s in all_sites
            if needle in s["name"].casefold() or needle in s["domain"].casefold()
        ]

    # ── Notes ──
    @app.get("/api/notes", dependencies=auth, tags=["productivity"])
    def api_list_notes() -> list[dict[str, Any]]:
        try:
            return list_notes(data_path=notes_data_path)
        except (OSError, ValueError) as exc:
            raise HTTPException(status_code=500, detail=str(exc)) from exc

    @app.post(
        "/api/notes",
        dependencies=auth,
        status_code=status.HTTP_201_CREATED,
        tags=["productivity"],
    )
    def api_create_note(body: NoteCreateRequest) -> dict[str, Any]:
        try:
            return create_note(body.text, data_path=notes_data_path)
        except ValueError as exc:
            raise HTTPException(status_code=400, detail=str(exc)) from exc
        except OSError as exc:
            raise HTTPException(status_code=500, detail=str(exc)) from exc

    @app.patch("/api/notes/{note_id}", dependencies=auth, tags=["productivity"])
    def api_update_note(note_id: str, body: NoteUpdateRequest) -> dict[str, Any]:
        try:
            updated = update_note(note_id, body.text, data_path=notes_data_path)
        except ValueError as exc:
            raise HTTPException(status_code=400, detail=str(exc)) from exc
        if updated is None:
            raise HTTPException(status_code=404, detail="Note not found.")
        return updated

    @app.delete("/api/notes/{note_id}", dependencies=auth, tags=["productivity"])
    def api_delete_note(note_id: str) -> dict[str, Any]:
        if not delete_note(note_id, data_path=notes_data_path):
            raise HTTPException(status_code=404, detail="Note not found.")
        return {"deleted": True, "id": note_id}

    # ── Reminders ──
    @app.get("/api/reminders", dependencies=auth, tags=["productivity"])
    def api_list_reminders() -> list[dict[str, Any]]:
        try:
            return list_reminders(data_path=notes_data_path)
        except (OSError, ValueError) as exc:
            raise HTTPException(status_code=500, detail=str(exc)) from exc

    @app.post(
        "/api/reminders",
        dependencies=auth,
        status_code=status.HTTP_201_CREATED,
        tags=["productivity"],
    )
    def api_create_reminder(body: ReminderCreateRequest) -> dict[str, Any]:
        try:
            due_dt = datetime.fromisoformat(body.due_at.replace("Z", "+00:00"))
            if due_dt.tzinfo is not None:
                due_dt = due_dt.astimezone().replace(tzinfo=None)
        except ValueError as exc:
            raise HTTPException(status_code=400, detail="Invalid ISO date/time for due_at.") from exc
        try:
            return create_reminder(body.text, due_dt, data_path=notes_data_path)
        except ValueError as exc:
            raise HTTPException(status_code=400, detail=str(exc)) from exc
        except OSError as exc:
            raise HTTPException(status_code=500, detail=str(exc)) from exc

    @app.delete("/api/reminders/{reminder_id}", dependencies=auth, tags=["productivity"])
    def api_delete_reminder(reminder_id: str) -> dict[str, Any]:
        if not delete_reminder(reminder_id, data_path=notes_data_path):
            raise HTTPException(status_code=404, detail="Reminder not found.")
        return {"deleted": True, "id": reminder_id}

    # ── Timers ──
    @app.get("/api/timers", dependencies=auth, tags=["productivity"])
    def api_list_timers() -> list[dict[str, Any]]:
        return list_timers()

    @app.post(
        "/api/timers",
        dependencies=auth,
        status_code=status.HTTP_201_CREATED,
        tags=["productivity"],
    )
    def api_create_timer(body: TimerCreateRequest) -> dict[str, Any]:
        try:
            if body.duration_seconds is not None:
                from datetime import timedelta

                duration = timedelta(seconds=body.duration_seconds)
            elif body.duration_text:
                duration = parse_duration(body.duration_text)
            else:
                raise HTTPException(
                    status_code=400, detail="Provide duration_seconds or duration_text."
                )

            return create_timer(
                duration,
                lambda msg: _notify("timer", "Claus Timer", msg),
                label=body.label,
            )
        except ValueError as exc:
            raise HTTPException(status_code=400, detail=str(exc)) from exc

    @app.post("/api/timers/{timer_id}/cancel", dependencies=auth, tags=["productivity"])
    def api_cancel_timer(timer_id: str) -> dict[str, Any]:
        cancelled = cancel_timer(timer_id)
        if cancelled is None:
            raise HTTPException(status_code=404, detail="Timer not found.")
        return cancelled

    @app.delete("/api/timers/{timer_id}", dependencies=auth, tags=["productivity"])
    def api_dismiss_timer(timer_id: str) -> dict[str, Any]:
        if not dismiss_timer(timer_id):
            raise HTTPException(status_code=404, detail="Timer not found.")
        return {"deleted": True, "id": timer_id}

    # ── Notifications ──
    @app.get("/api/notifications", dependencies=auth, tags=["productivity"])
    def api_list_notifications() -> list[dict[str, Any]]:
        return storage.list_notifications()

    @app.post("/api/notifications/read", dependencies=auth, tags=["productivity"])
    def api_mark_notifications_read() -> dict[str, Any]:
        count = storage.mark_notifications_read()
        return {"marked_read": count}

    # ── Learning Hub ──
    @app.get("/api/learning/stats", dependencies=auth, tags=["learning"])
    def api_learning_stats() -> dict[str, Any]:
        return lh.get_stats()

    @app.get("/api/learning/examples", dependencies=auth, tags=["learning"])
    def api_learning_examples(limit: int = Query(default=200, ge=1, le=1000)) -> list[dict[str, Any]]:
        return lh.list_examples(limit=limit)

    @app.post(
        "/api/learning/examples",
        dependencies=auth,
        status_code=status.HTTP_201_CREATED,
        tags=["learning"],
    )
    def api_add_learning_example(body: LearningExampleCreateRequest) -> dict[str, Any]:
        try:
            return lh.add_example(body.text, body.intent, source=body.source)
        except ValueError as exc:
            raise HTTPException(status_code=400, detail=str(exc)) from exc

    @app.delete("/api/learning/examples/{example_id}", dependencies=auth, tags=["learning"])
    def api_delete_learning_example(example_id: int) -> dict[str, Any]:
        if not lh.delete_example(example_id):
            raise HTTPException(status_code=404, detail="Learning example not found.")
        return {"deleted": True, "id": example_id}

    @app.post("/api/learning/predict", dependencies=auth, tags=["learning"])
    def api_predict_intent(body: LearningPredictRequest) -> dict[str, Any]:
        intent, confidence = lh.predict(body.text)
        stats = lh.get_stats()
        return {
            "text": body.text,
            "predicted_intent": intent,
            "confidence": round(confidence, 4),
            "fitted": bool(stats["fitted"]),
        }

    @app.post("/api/learning/retrain", dependencies=auth, tags=["learning"])
    def api_retrain_learning() -> dict[str, Any]:
        return lh.retrain()

    @app.post("/api/learning/import-legacy", dependencies=auth, tags=["learning"])
    def api_import_legacy_examples() -> dict[str, Any]:
        imported = lh.import_legacy_jarvis_examples()
        return {"imported": imported, "stats": lh.get_stats()}

    # ── Voice (opt-in only) ──
    @app.get("/api/voice/status", dependencies=auth, tags=["voice"])
    def api_voice_status() -> dict[str, Any]:
        return voice.status()

    @app.post("/api/voice/listen", dependencies=auth, tags=["voice"])
    async def api_voice_listen(body: VoiceListenRequest) -> dict[str, Any]:
        lang = body.language or str(storage.get_preferences().get("speech_language", "en-in"))
        try:
            return await asyncio.to_thread(
                voice.listen_once,
                timeout_seconds=body.timeout_seconds,
                phrase_time_limit=body.phrase_time_limit,
                language=lang,
            )
        except PermissionError as exc:
            raise HTTPException(status_code=403, detail=str(exc)) from exc
        except RuntimeError as exc:
            raise HTTPException(status_code=503, detail=str(exc)) from exc

    @app.post("/api/voice/cancel", dependencies=auth, tags=["voice"])
    def api_voice_cancel() -> dict[str, Any]:
        voice.cancel_listen()
        return {"cancelled": True}

    @app.post("/api/voice/speak", dependencies=auth, tags=["voice"])
    def api_voice_speak(body: VoiceSpeakRequest) -> dict[str, Any]:
        spoken = voice.speak(body.text)
        return {"speaking": spoken}

    @app.post("/api/voice/stop-speaking", dependencies=auth, tags=["voice"])
    def api_voice_stop_speaking() -> dict[str, Any]:
        voice.stop_speaking()
        return {"stopped": True}

    # ── Metrics for Performance Visualiser (real local data) ──
    @app.get("/api/metrics", dependencies=auth, tags=["system"])
    def api_metrics() -> dict[str, Any]:
        chat_metrics = storage.get_metrics()
        learning_stats = lh.get_stats()
        notes_count = 0
        reminders_count = 0
        try:
            notes_count = len(list_notes(data_path=notes_data_path))
            reminders_count = len(list_reminders(data_path=notes_data_path))
        except (OSError, ValueError):
            pass
        timers = list_timers()
        active_timers = sum(1 for t in timers if t["status"] == "running")
        key_status = get_gemini_key_status()
        return {
            **chat_metrics,
            "notes_count": notes_count,
            "reminders_count": reminders_count,
            "active_timers": active_timers,
            "total_timers": len(timers),
            "known_sites_count": len(list_known_sites()),
            "learning_examples": learning_stats["example_count"],
            "learning_intents": learning_stats["intent_count"],
            "learning_fitted": learning_stats["fitted"],
            "learning_intent_breakdown": learning_stats["intents"],
            "gemini_configured": bool(key_status["configured"]),
            "uptime_seconds": round(max(0.0, time.time() - started_at), 2),
        }

    # ── Settings & Privacy ──
    @app.get("/api/code-agent/status", dependencies=auth, tags=["code-agent"])
    def code_agent_status() -> dict[str, Any]:
        return code_agent.status()

    @app.post("/api/code-agent/ask", dependencies=auth, tags=["code-agent"])
    def code_agent_ask(body: CodeAgentAskRequest) -> dict[str, Any]:
        try:
            return code_agent.ask(body.question)
        except CodeAgentUnavailableError as exc:
            raise HTTPException(status_code=503, detail=str(exc)) from exc
        except CodeAgentRequestError as exc:
            raise HTTPException(status_code=502, detail=str(exc)) from exc

    @app.get("/api/settings", dependencies=auth, tags=["settings"])
    def api_get_settings() -> dict[str, Any]:
        key_status = get_gemini_key_status()
        or_status = get_openrouter_key_status()
        stats = lh.get_stats()
        return {
            "api_key_configured": bool(key_status["configured"]),
            "api_key_source": str(key_status["source"]),
            "openrouter_key_configured": bool(or_status["configured"]),
            "openrouter_key_source": str(or_status["source"]),
            "keychain_available": bool(key_status["keychain_available"]),
            "available_models": AVAILABLE_MODELS,
            "gemini_models": GEMINI_MODELS,
            "openrouter_models": OPENROUTER_NEMOTRON_MODELS,
            "preferences": storage.get_preferences(),
            "storage_paths": {
                "app_support_dir": str(APP_SUPPORT_DIR),
                "chat_db": str(storage.db_path),
                "notes_and_reminders": str(notes_data_path or get_data_file_path()),
                "learning_db": str(stats["db_path"]),
                "learning_model": str(stats["model_path"]),
            },
            "voice": voice.status(),
        }

    @app.patch("/api/settings/preferences", dependencies=auth, tags=["settings"])
    def api_update_preferences(body: PreferencesUpdateRequest) -> dict[str, Any]:
        updates = body.model_dump(exclude_none=True)
        return storage.update_preferences(updates)

    @app.post("/api/settings/api-key", dependencies=auth, tags=["settings"])
    def api_set_key(body: ApiKeyUpdateRequest) -> dict[str, Any]:
        try:
            source = set_gemini_api_key(body.api_key)
        except ValueError as exc:
            raise HTTPException(status_code=400, detail=str(exc)) from exc
        return {"configured": True, "source": source}

    @app.delete("/api/settings/api-key", dependencies=auth, tags=["settings"])
    def api_delete_key() -> dict[str, Any]:
        removed = clear_gemini_api_key()
        status_after = get_gemini_key_status()
        return {
            "removed": removed,
            "configured": bool(status_after["configured"]),
            "source": str(status_after["source"]),
        }

    @app.post("/api/settings/openrouter-key", dependencies=auth, tags=["settings"])
    def api_set_openrouter_key(body: ApiKeyUpdateRequest) -> dict[str, Any]:
        try:
            source = set_openrouter_api_key(body.api_key)
        except ValueError as exc:
            raise HTTPException(status_code=400, detail=str(exc)) from exc
        return {"configured": True, "source": source}

    @app.delete("/api/settings/openrouter-key", dependencies=auth, tags=["settings"])
    def api_delete_openrouter_key() -> dict[str, Any]:
        removed = clear_openrouter_api_key()
        status_after = get_openrouter_key_status()
        return {
            "removed": removed,
            "configured": bool(status_after["configured"]),
            "source": str(status_after["source"]),
        }

    return app
