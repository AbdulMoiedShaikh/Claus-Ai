from __future__ import annotations

from typing import Any, Literal

from pydantic import BaseModel, Field


class HealthResponse(BaseModel):
    status: Literal["ok"] = "ok"
    version: str
    gemini_configured: bool
    gemini_source: str
    openrouter_configured: bool = False
    openrouter_source: str = "none"
    sklearn_available: bool
    data_dir: str
    auth_required: bool
    uptime_seconds: float


class ActionCard(BaseModel):
    id: str
    action_type: str
    title: str
    summary: str
    target: str | None = None
    status: Literal["completed", "requires_confirmation", "cancelled", "failed", "running"]
    result_message: str
    requires_confirmation: bool = False
    confirmation_token: str | None = None
    confirmation_phrase: str | None = None
    confirmation_expires_at: str | None = None
    metadata: dict[str, Any] = Field(default_factory=dict)
    created_at: str


class MessageOut(BaseModel):
    id: str
    conversation_id: str
    role: Literal["user", "assistant", "system"]
    content: str
    status: Literal["complete", "streaming", "cancelled", "error"]
    model: str | None = None
    actions: list[ActionCard] = Field(default_factory=list)
    error: str | None = None
    created_at: str


class ConversationSummary(BaseModel):
    id: str
    title: str
    model: str
    message_count: int
    last_message_preview: str = ""
    created_at: str
    updated_at: str


class ConversationDetail(BaseModel):
    id: str
    title: str
    model: str
    created_at: str
    updated_at: str
    messages: list[MessageOut]


class ConversationCreateRequest(BaseModel):
    title: str = Field(default="New chat", min_length=1, max_length=120)
    model: str | None = Field(default=None, max_length=80)


class ConversationRenameRequest(BaseModel):
    title: str = Field(min_length=1, max_length=120)


class SendMessageRequest(BaseModel):
    content: str = Field(min_length=1, max_length=16000)
    model: str | None = Field(default=None, max_length=80)
    document_ids: list[str] = Field(default_factory=list, max_length=10)
    request_id: str | None = Field(default=None, max_length=80)
    source: Literal["text", "voice"] = "text"
    speak_reply: bool = False
    platform: Literal["macos", "windows", "android", "ios", "linux", "unknown"] = "macos"


class CancelRequest(BaseModel):
    request_id: str = Field(min_length=1, max_length=80)


class SendMessageResponse(BaseModel):
    conversation: ConversationSummary
    user_message: MessageOut
    assistant_message: MessageOut
    actions: list[ActionCard] = Field(default_factory=list)


class NoteCreateRequest(BaseModel):
    text: str = Field(min_length=1, max_length=4000)


class NoteUpdateRequest(BaseModel):
    text: str = Field(min_length=1, max_length=4000)


class NoteOut(BaseModel):
    id: str
    text: str
    created_at: str


class ReminderCreateRequest(BaseModel):
    text: str = Field(min_length=1, max_length=500)
    due_at: str = Field(min_length=1, max_length=64)


class ReminderOut(BaseModel):
    id: str
    text: str
    due_at: str
    created_at: str = ""


class TimerCreateRequest(BaseModel):
    label: str = Field(default="Timer", min_length=1, max_length=100)
    duration_seconds: int | None = Field(default=None, gt=0, le=365 * 86400)
    duration_text: str | None = Field(default=None, max_length=80)


class TimerOut(BaseModel):
    id: str
    label: str
    duration_seconds: float
    remaining_seconds: float
    started_at: str
    ends_at: str
    status: Literal["running", "completed", "cancelled"]


class ActionExecuteRequest(BaseModel):
    action_type: Literal[
        "open_app",
        "close_app",
        "open_file",
        "close_file",
        "open_website",
        "close_website",
        "play_music",
        "get_time",
        "shutdown_mac",
    ]
    target: str | None = Field(default=None, max_length=300)
    conversation_id: str | None = Field(default=None, max_length=80)
    platform: Literal["macos", "windows", "android", "ios", "linux", "unknown"] = "macos"


class ActionConfirmRequest(BaseModel):
    confirmation_token: str = Field(min_length=1, max_length=128)
    confirmed: bool
    confirmation_phrase: str | None = Field(default=None, max_length=64)
    platform: Literal["macos", "windows", "android", "ios", "linux", "unknown"] = "macos"


class SiteOut(BaseModel):
    name: str
    url: str
    domain: str


class LearningExampleCreateRequest(BaseModel):
    text: str = Field(min_length=1, max_length=500)
    intent: str = Field(min_length=1, max_length=100)
    source: Literal["text", "speech", "feedback"] = "text"


class LearningPredictRequest(BaseModel):
    text: str = Field(min_length=1, max_length=500)


class CodeAgentAskRequest(BaseModel):
    question: str = Field(min_length=1, max_length=4000)


class DocumentFolderRequest(BaseModel):
    path: str = Field(min_length=1, max_length=2000)


class LearningExampleOut(BaseModel):
    id: int
    text: str
    intent: str
    source: str
    created_at: str


class LearningPredictionOut(BaseModel):
    text: str
    predicted_intent: str | None
    confidence: float
    fitted: bool


class LearningStatsOut(BaseModel):
    sklearn_available: bool
    error: str | None = None
    fitted: bool
    example_count: int
    intent_count: int
    intents: list[dict[str, Any]]
    db_path: str
    model_path: str
    legacy_jarvis_example_count: int


class PreferencesUpdateRequest(BaseModel):
    model: str | None = Field(default=None, max_length=80)
    wake_phrase_enabled: bool | None = None
    tts_enabled: bool | None = None
    ambient_canvas_enabled: bool | None = None
    retain_audio_consent: bool | None = None
    speech_language: str | None = Field(default=None, min_length=2, max_length=16)


class ApiKeyUpdateRequest(BaseModel):
    api_key: str = Field(min_length=12, max_length=512)


class SettingsStatusOut(BaseModel):
    api_key_configured: bool
    api_key_source: str
    openrouter_key_configured: bool = False
    openrouter_key_source: str = "none"
    keychain_available: bool
    available_models: list[str]
    gemini_models: list[str] = Field(default_factory=list)
    openrouter_models: list[str] = Field(default_factory=list)
    preferences: dict[str, Any]
    storage_paths: dict[str, str]
    voice: dict[str, Any]


class VoiceListenRequest(BaseModel):
    timeout_seconds: int = Field(default=6, ge=2, le=15)
    phrase_time_limit: int = Field(default=10, ge=2, le=20)
    language: str | None = Field(default=None, min_length=2, max_length=16)


class VoiceSpeakRequest(BaseModel):
    text: str = Field(min_length=1, max_length=1500)


class NotificationOut(BaseModel):
    id: str
    kind: str
    title: str
    message: str
    read: bool
    created_at: str
