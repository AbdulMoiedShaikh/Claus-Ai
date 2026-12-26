from __future__ import annotations

import json
import os
import stat
from pathlib import Path
from typing import Literal

from dotenv import dotenv_values

try:
    import keyring
    from keyring.errors import KeyringError

    KEYRING_AVAILABLE = True
except ImportError:
    keyring = None
    KeyringError = Exception
    KEYRING_AVAILABLE = False


APP_SUPPORT_DIR = Path.home() / "Library" / "Application Support" / "Claus"
PROJECT_DIR = Path(__file__).resolve().parent.parent
PROJECT_ENV_PATH = PROJECT_DIR / ".env"

CHAT_DB_PATH = APP_SUPPORT_DIR / "claus_chat.db"
SECRETS_FALLBACK_PATH = APP_SUPPORT_DIR / "secrets.json"

KEYRING_SERVICE = "ClausAI"
GEMINI_KEY_NAME = "GEMINI_API_KEY"
OPENROUTER_KEY_NAME = "OPENROUTER_API_KEY"
OPENROUTER_BASE_URL = "https://openrouter.ai/api/v1"

DEFAULT_MODEL = "gemini-2.5-flash"
GEMINI_MODELS = [
    "gemini-2.5-flash",
    "gemini-2.5-pro",
    "gemini-2.0-flash",
]
OPENROUTER_NEMOTRON_MODELS = [
    "nvidia/nemotron-3.5-lightning:free",
    "nvidia/nemotron-3-ultra-550b-a55b:free",
    "nvidia/nemotron-3.5-super-vl:free",
    "nvidia/nemotron-3-nano-omni-30b-a3b-reasoning:free",
]
AVAILABLE_MODELS = [*GEMINI_MODELS, *OPENROUTER_NEMOTRON_MODELS]

DEFAULT_ALLOWED_ORIGINS = [
    "tauri://localhost",
    "http://tauri.localhost",
    "https://tauri.localhost",
    "http://127.0.0.1:5173",
    "http://localhost:5173",
    "http://127.0.0.1:1420",
    "http://localhost:1420",
]

ApiKeySource = Literal["keychain", "env", "dotenv", "file", "none"]
ProviderId = Literal["gemini", "openrouter"]


def get_provider_for_model(model: str | None) -> ProviderId:
    """Route model IDs containing '/' (e.g. nvidia/nemotron-...) to OpenRouter, else Gemini."""
    cleaned = (model or "").strip()
    if "/" in cleaned:
        return "openrouter"
    return "gemini"


def normalize_model(model: str | None) -> str:
    cleaned = (model or "").strip()
    if cleaned == "gemini-3.8-flash":
        return DEFAULT_MODEL
    return cleaned or DEFAULT_MODEL


def ensure_app_support_dir() -> Path:
    APP_SUPPORT_DIR.mkdir(parents=True, exist_ok=True)
    return APP_SUPPORT_DIR


def get_allowed_origins() -> list[str]:
    extra = os.getenv("CLAUS_ALLOWED_ORIGINS", "")
    origins = list(DEFAULT_ALLOWED_ORIGINS)
    for item in extra.split(","):
        cleaned = item.strip()
        if cleaned and cleaned not in origins:
            origins.append(cleaned)
    return origins


def _read_dotenv_secret(env_name: str) -> str | None:
    """Read a named secret from project .env at runtime without logging or printing it."""
    if not PROJECT_ENV_PATH.exists():
        return None
    try:
        values = dotenv_values(PROJECT_ENV_PATH)
        raw = values.get(env_name)
        return raw.strip() if isinstance(raw, str) and raw.strip() else None
    except Exception:
        return None


def _read_file_fallback_secret(env_name: str) -> str | None:
    if not SECRETS_FALLBACK_PATH.exists():
        return None
    try:
        data = json.loads(SECRETS_FALLBACK_PATH.read_text(encoding="utf-8"))
        raw = data.get(env_name) if isinstance(data, dict) else None
        return raw.strip() if isinstance(raw, str) and raw.strip() else None
    except Exception:
        return None


def _get_secret(env_name: str) -> tuple[str | None, ApiKeySource]:
    """Return (secret_value, source). Never log or serialize secret_value."""
    if KEYRING_AVAILABLE and keyring is not None:
        try:
            stored = keyring.get_password(KEYRING_SERVICE, env_name)
            if stored and stored.strip():
                return stored.strip(), "keychain"
        except KeyringError:
            pass

    file_key = _read_file_fallback_secret(env_name)
    if file_key:
        return file_key, "file"

    env_key = os.getenv(env_name, "").strip()
    if env_key:
        return env_key, "env"

    dotenv_key = _read_dotenv_secret(env_name)
    if dotenv_key:
        return dotenv_key, "dotenv"

    return None, "none"


def _set_secret(env_name: str, api_key: str) -> ApiKeySource:
    cleaned = (api_key or "").strip()
    if not cleaned:
        raise ValueError("API key cannot be empty.")
    if len(cleaned) < 12 or len(cleaned) > 512 or "\n" in cleaned or "\r" in cleaned:
        raise ValueError("API key format looks invalid.")

    if KEYRING_AVAILABLE and keyring is not None:
        try:
            keyring.set_password(KEYRING_SERVICE, env_name, cleaned)
            return "keychain"
        except KeyringError:
            pass

    ensure_app_support_dir()
    existing: dict[str, str] = {}
    if SECRETS_FALLBACK_PATH.exists():
        try:
            loaded = json.loads(SECRETS_FALLBACK_PATH.read_text(encoding="utf-8"))
            if isinstance(loaded, dict):
                existing = {str(k): str(v) for k, v in loaded.items()}
        except Exception:
            existing = {}
    existing[env_name] = cleaned
    tmp = SECRETS_FALLBACK_PATH.with_suffix(".tmp")
    tmp.write_text(json.dumps(existing), encoding="utf-8")
    os.chmod(tmp, stat.S_IRUSR | stat.S_IWUSR)
    tmp.replace(SECRETS_FALLBACK_PATH)
    os.chmod(SECRETS_FALLBACK_PATH, stat.S_IRUSR | stat.S_IWUSR)
    return "file"


def _clear_secret(env_name: str) -> bool:
    removed = False
    if KEYRING_AVAILABLE and keyring is not None:
        try:
            existing = keyring.get_password(KEYRING_SERVICE, env_name)
            if existing:
                keyring.delete_password(KEYRING_SERVICE, env_name)
                removed = True
        except KeyringError:
            pass

    if SECRETS_FALLBACK_PATH.exists():
        try:
            loaded = json.loads(SECRETS_FALLBACK_PATH.read_text(encoding="utf-8"))
            if isinstance(loaded, dict) and env_name in loaded:
                del loaded[env_name]
                if loaded:
                    tmp = SECRETS_FALLBACK_PATH.with_suffix(".tmp")
                    tmp.write_text(json.dumps(loaded), encoding="utf-8")
                    os.chmod(tmp, stat.S_IRUSR | stat.S_IWUSR)
                    tmp.replace(SECRETS_FALLBACK_PATH)
                else:
                    SECRETS_FALLBACK_PATH.unlink()
                removed = True
        except OSError:
            pass
    return removed


def get_gemini_api_key() -> tuple[str | None, ApiKeySource]:
    return _get_secret(GEMINI_KEY_NAME)


def get_gemini_key_status() -> dict[str, object]:
    key, source = get_gemini_api_key()
    return {
        "configured": bool(key),
        "source": source,
        "keychain_available": KEYRING_AVAILABLE,
    }


def set_gemini_api_key(api_key: str) -> ApiKeySource:
    return _set_secret(GEMINI_KEY_NAME, api_key)


def clear_gemini_api_key() -> bool:
    return _clear_secret(GEMINI_KEY_NAME)


def get_openrouter_api_key() -> tuple[str | None, ApiKeySource]:
    return _get_secret(OPENROUTER_KEY_NAME)


def get_openrouter_key_status() -> dict[str, object]:
    key, source = get_openrouter_api_key()
    return {
        "configured": bool(key),
        "source": source,
        "keychain_available": KEYRING_AVAILABLE,
    }


def set_openrouter_api_key(api_key: str) -> ApiKeySource:
    return _set_secret(OPENROUTER_KEY_NAME, api_key)


def clear_openrouter_api_key() -> bool:
    return _clear_secret(OPENROUTER_KEY_NAME)


def is_provider_configured(provider: ProviderId) -> bool:
    if provider == "openrouter":
        return bool(get_openrouter_api_key()[0])
    return bool(get_gemini_api_key()[0])
