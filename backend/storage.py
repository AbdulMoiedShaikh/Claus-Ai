from __future__ import annotations

import json
import sqlite3
import threading
import uuid
from datetime import datetime, timezone
from pathlib import Path
from typing import Any

from backend.config import DEFAULT_MODEL

DEFAULT_PREFERENCES: dict[str, Any] = {
    "model": DEFAULT_MODEL,
    "wake_phrase_enabled": False,
    "tts_enabled": False,
    "ambient_canvas_enabled": False,
    "retain_audio_consent": False,
    "speech_language": "en-in",
}


def _utc_now() -> str:
    return datetime.now(timezone.utc).isoformat()


class ChatStorage:
    """Thread-safe SQLite WAL storage for conversations, messages, actions, preferences, and notifications."""

    def __init__(self, db_path: Path) -> None:
        self.db_path = Path(db_path)
        self._lock = threading.RLock()
        self._init_schema()
        self._migrate_legacy_preferences()

    def _connect(self) -> sqlite3.Connection:
        self.db_path.parent.mkdir(parents=True, exist_ok=True)
        conn = sqlite3.connect(self.db_path, timeout=10.0, isolation_level=None)
        conn.row_factory = sqlite3.Row
        conn.execute("PRAGMA foreign_keys = ON")
        conn.execute("PRAGMA journal_mode = WAL")
        return conn

    def _init_schema(self) -> None:
        with self._lock:
            conn = self._connect()
            try:
                conn.executescript(
                    """
                    CREATE TABLE IF NOT EXISTS conversations (
                        id TEXT PRIMARY KEY,
                        title TEXT NOT NULL,
                        model TEXT NOT NULL,
                        created_at TEXT NOT NULL,
                        updated_at TEXT NOT NULL
                    );

                    CREATE TABLE IF NOT EXISTS messages (
                        id TEXT PRIMARY KEY,
                        conversation_id TEXT NOT NULL,
                        role TEXT NOT NULL,
                        content TEXT NOT NULL,
                        status TEXT NOT NULL DEFAULT 'complete',
                        model TEXT,
                        actions_json TEXT NOT NULL DEFAULT '[]',
                        error TEXT,
                        created_at TEXT NOT NULL,
                        FOREIGN KEY (conversation_id) REFERENCES conversations(id) ON DELETE CASCADE
                    );
                    CREATE INDEX IF NOT EXISTS idx_messages_conversation
                        ON messages(conversation_id, created_at);

                    CREATE TABLE IF NOT EXISTS action_events (
                        id TEXT PRIMARY KEY,
                        conversation_id TEXT,
                        action_type TEXT NOT NULL,
                        title TEXT NOT NULL,
                        summary TEXT NOT NULL,
                        target TEXT,
                        status TEXT NOT NULL,
                        result_message TEXT NOT NULL,
                        requires_confirmation INTEGER NOT NULL DEFAULT 0,
                        created_at TEXT NOT NULL
                    );

                    CREATE TABLE IF NOT EXISTS notifications (
                        id TEXT PRIMARY KEY,
                        kind TEXT NOT NULL,
                        title TEXT NOT NULL,
                        message TEXT NOT NULL,
                        read INTEGER NOT NULL DEFAULT 0,
                        created_at TEXT NOT NULL
                    );

                    CREATE TABLE IF NOT EXISTS preferences (
                        key TEXT PRIMARY KEY,
                        value_json TEXT NOT NULL,
                        updated_at TEXT NOT NULL
                    );
                    """
                )
            finally:
                conn.close()

    def _migrate_legacy_preferences(self) -> None:
        with self._lock:
            conn = self._connect()
            try:
                now = _utc_now()
                conn.execute(
                    """
                    INSERT INTO preferences (key, value_json, updated_at)
                    VALUES (?, ?, ?)
                    ON CONFLICT(key) DO UPDATE SET
                        value_json = excluded.value_json,
                        updated_at = excluded.updated_at
                    WHERE preferences.value_json = ?
                    """,
                    ("model", json.dumps(DEFAULT_MODEL), now, json.dumps("gemini-3.8-flash")),
                )
            finally:
                conn.close()

    def create_conversation(self, title: str = "New chat", model: str | None = None) -> dict[str, Any]:
        cid = str(uuid.uuid4())
        now = _utc_now()
        clean_title = (title or "New chat").strip() or "New chat"
        chosen_model = (model or self.get_preferences()["model"]).strip() or DEFAULT_MODEL
        with self._lock:
            conn = self._connect()
            try:
                conn.execute("BEGIN")
                conn.execute(
                    "INSERT INTO conversations (id, title, model, created_at, updated_at) VALUES (?, ?, ?, ?, ?)",
                    (cid, clean_title[:120], chosen_model, now, now),
                )
                conn.execute("COMMIT")
            except Exception:
                conn.execute("ROLLBACK")
                raise
            finally:
                conn.close()
        return {
            "id": cid,
            "title": clean_title[:120],
            "model": chosen_model,
            "message_count": 0,
            "last_message_preview": "",
            "created_at": now,
            "updated_at": now,
        }

    def list_conversations(self, query: str = "") -> list[dict[str, Any]]:
        cleaned_query = (query or "").strip()
        with self._lock:
            conn = self._connect()
            try:
                if cleaned_query:
                    pattern = f"%{cleaned_query}%"
                    rows = conn.execute(
                        """
                        SELECT c.id, c.title, c.model, c.created_at, c.updated_at,
                               COUNT(m.id) AS message_count,
                               COALESCE(
                                   (SELECT content FROM messages m2
                                    WHERE m2.conversation_id = c.id
                                    ORDER BY m2.created_at DESC LIMIT 1),
                                   ''
                               ) AS last_message_preview
                        FROM conversations c
                        LEFT JOIN messages m ON m.conversation_id = c.id
                        WHERE c.title LIKE ? OR EXISTS (
                            SELECT 1 FROM messages ms
                            WHERE ms.conversation_id = c.id AND ms.content LIKE ?
                        )
                        GROUP BY c.id
                        ORDER BY c.updated_at DESC
                        """,
                        (pattern, pattern),
                    ).fetchall()
                else:
                    rows = conn.execute(
                        """
                        SELECT c.id, c.title, c.model, c.created_at, c.updated_at,
                               COUNT(m.id) AS message_count,
                               COALESCE(
                                   (SELECT content FROM messages m2
                                    WHERE m2.conversation_id = c.id
                                    ORDER BY m2.created_at DESC LIMIT 1),
                                   ''
                               ) AS last_message_preview
                        FROM conversations c
                        LEFT JOIN messages m ON m.conversation_id = c.id
                        GROUP BY c.id
                        ORDER BY c.updated_at DESC
                        """
                    ).fetchall()
            finally:
                conn.close()
        return [
            {
                "id": str(r["id"]),
                "title": str(r["title"]),
                "model": str(r["model"]),
                "message_count": int(r["message_count"]),
                "last_message_preview": str(r["last_message_preview"])[:140],
                "created_at": str(r["created_at"]),
                "updated_at": str(r["updated_at"]),
            }
            for r in rows
        ]

    def get_conversation_summary(self, conversation_id: str) -> dict[str, Any] | None:
        with self._lock:
            conn = self._connect()
            try:
                row = conn.execute(
                    """
                    SELECT c.id, c.title, c.model, c.created_at, c.updated_at,
                           COUNT(m.id) AS message_count,
                           COALESCE(
                               (SELECT content FROM messages m2
                                WHERE m2.conversation_id = c.id
                                ORDER BY m2.created_at DESC LIMIT 1),
                               ''
                           ) AS last_message_preview
                    FROM conversations c
                    LEFT JOIN messages m ON m.conversation_id = c.id
                    WHERE c.id = ?
                    GROUP BY c.id
                    """,
                    (conversation_id,),
                ).fetchone()
            finally:
                conn.close()
        if row is None:
            return None
        return {
            "id": str(row["id"]),
            "title": str(row["title"]),
            "model": str(row["model"]),
            "message_count": int(row["message_count"]),
            "last_message_preview": str(row["last_message_preview"])[:140],
            "created_at": str(row["created_at"]),
            "updated_at": str(row["updated_at"]),
        }

    def get_conversation(self, conversation_id: str) -> dict[str, Any] | None:
        with self._lock:
            conn = self._connect()
            try:
                conv = conn.execute(
                    "SELECT id, title, model, created_at, updated_at FROM conversations WHERE id = ?",
                    (conversation_id,),
                ).fetchone()
                if conv is None:
                    return None
                msg_rows = conn.execute(
                    """
                    SELECT id, conversation_id, role, content, status, model, actions_json, error, created_at
                    FROM messages
                    WHERE conversation_id = ?
                    ORDER BY created_at ASC, rowid ASC
                    """,
                    (conversation_id,),
                ).fetchall()
            finally:
                conn.close()

        return {
            "id": str(conv["id"]),
            "title": str(conv["title"]),
            "model": str(conv["model"]),
            "created_at": str(conv["created_at"]),
            "updated_at": str(conv["updated_at"]),
            "messages": [self._row_to_message(r) for r in msg_rows],
        }

    def _row_to_message(self, row: sqlite3.Row) -> dict[str, Any]:
        try:
            actions = json.loads(row["actions_json"] or "[]")
            if not isinstance(actions, list):
                actions = []
        except json.JSONDecodeError:
            actions = []
        return {
            "id": str(row["id"]),
            "conversation_id": str(row["conversation_id"]),
            "role": str(row["role"]),
            "content": str(row["content"]),
            "status": str(row["status"]),
            "model": row["model"],
            "actions": actions,
            "error": row["error"],
            "created_at": str(row["created_at"]),
        }

    def rename_conversation(self, conversation_id: str, title: str) -> dict[str, Any] | None:
        clean_title = (title or "").strip()
        if not clean_title:
            raise ValueError("Conversation title cannot be empty.")
        now = _utc_now()
        with self._lock:
            conn = self._connect()
            try:
                conn.execute("BEGIN")
                cur = conn.execute(
                    "UPDATE conversations SET title = ?, updated_at = ? WHERE id = ?",
                    (clean_title[:120], now, conversation_id),
                )
                conn.execute("COMMIT")
                updated = cur.rowcount > 0
            except Exception:
                conn.execute("ROLLBACK")
                raise
            finally:
                conn.close()
        return self.get_conversation_summary(conversation_id) if updated else None

    def delete_conversation(self, conversation_id: str) -> bool:
        with self._lock:
            conn = self._connect()
            try:
                conn.execute("BEGIN")
                cur = conn.execute("DELETE FROM conversations WHERE id = ?", (conversation_id,))
                conn.execute("COMMIT")
                return cur.rowcount > 0
            except Exception:
                conn.execute("ROLLBACK")
                raise
            finally:
                conn.close()

    def add_message(
        self,
        conversation_id: str,
        role: str,
        content: str,
        *,
        status: str = "complete",
        model: str | None = None,
        actions: list[dict[str, Any]] | None = None,
        error: str | None = None,
        auto_title: bool = False,
    ) -> dict[str, Any]:
        mid = str(uuid.uuid4())
        now = _utc_now()
        actions_json = json.dumps(actions or [])
        with self._lock:
            conn = self._connect()
            try:
                conn.execute("BEGIN")
                conn.execute(
                    """
                    INSERT INTO messages (id, conversation_id, role, content, status, model, actions_json, error, created_at)
                    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
                    """,
                    (mid, conversation_id, role, content, status, model, actions_json, error, now),
                )
                if auto_title and role == "user":
                    existing = conn.execute(
                        "SELECT title FROM conversations WHERE id = ?", (conversation_id,)
                    ).fetchone()
                    if existing and str(existing["title"]).strip().lower() in {"new chat", "untitled"}:
                        snippet = " ".join(content.strip().split())[:60]
                        if len(" ".join(content.strip().split())) > 60:
                            snippet += "…"
                        conn.execute(
                            "UPDATE conversations SET title = ?, updated_at = ? WHERE id = ?",
                            (snippet or "New chat", now, conversation_id),
                        )
                    else:
                        conn.execute(
                            "UPDATE conversations SET updated_at = ? WHERE id = ?",
                            (now, conversation_id),
                        )
                else:
                    conn.execute(
                        "UPDATE conversations SET updated_at = ? WHERE id = ?",
                        (now, conversation_id),
                    )
                conn.execute("COMMIT")
            except Exception:
                conn.execute("ROLLBACK")
                raise
            finally:
                conn.close()
        return {
            "id": mid,
            "conversation_id": conversation_id,
            "role": role,
            "content": content,
            "status": status,
            "model": model,
            "actions": actions or [],
            "error": error,
            "created_at": now,
        }

    def update_message(
        self,
        message_id: str,
        *,
        content: str | None = None,
        status: str | None = None,
        actions: list[dict[str, Any]] | None = None,
        error: str | None = None,
    ) -> dict[str, Any] | None:
        fields: list[str] = []
        values: list[Any] = []
        if content is not None:
            fields.append("content = ?")
            values.append(content)
        if status is not None:
            fields.append("status = ?")
            values.append(status)
        if actions is not None:
            fields.append("actions_json = ?")
            values.append(json.dumps(actions))
        if error is not None:
            fields.append("error = ?")
            values.append(error)
        if not fields:
            return None

        values.append(message_id)
        with self._lock:
            conn = self._connect()
            try:
                conn.execute("BEGIN")
                conn.execute(f"UPDATE messages SET {', '.join(fields)} WHERE id = ?", tuple(values))
                row = conn.execute(
                    """
                    SELECT id, conversation_id, role, content, status, model, actions_json, error, created_at
                    FROM messages WHERE id = ?
                    """,
                    (message_id,),
                ).fetchone()
                conn.execute("COMMIT")
            except Exception:
                conn.execute("ROLLBACK")
                raise
            finally:
                conn.close()
        return self._row_to_message(row) if row is not None else None

    def record_action_event(self, card: dict[str, Any], conversation_id: str | None = None) -> None:
        with self._lock:
            conn = self._connect()
            try:
                conn.execute("BEGIN")
                conn.execute(
                    """
                    INSERT INTO action_events (id, conversation_id, action_type, title, summary, target, status, result_message, requires_confirmation, created_at)
                    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
                    """,
                    (
                        card["id"],
                        conversation_id,
                        card["action_type"],
                        card["title"],
                        card["summary"],
                        card.get("target"),
                        card["status"],
                        card["result_message"],
                        1 if card.get("requires_confirmation") else 0,
                        card["created_at"],
                    ),
                )
                conn.execute("COMMIT")
            except Exception:
                conn.execute("ROLLBACK")
                raise
            finally:
                conn.close()

    def list_action_events(self, limit: int = 50) -> list[dict[str, Any]]:
        safe_limit = max(1, min(int(limit), 200))
        with self._lock:
            conn = self._connect()
            try:
                rows = conn.execute(
                    """
                    SELECT id, conversation_id, action_type, title, summary, target, status, result_message, requires_confirmation, created_at
                    FROM action_events
                    ORDER BY created_at DESC
                    LIMIT ?
                    """,
                    (safe_limit,),
                ).fetchall()
            finally:
                conn.close()
        return [
            {
                "id": str(r["id"]),
                "conversation_id": r["conversation_id"],
                "action_type": str(r["action_type"]),
                "title": str(r["title"]),
                "summary": str(r["summary"]),
                "target": r["target"],
                "status": str(r["status"]),
                "result_message": str(r["result_message"]),
                "requires_confirmation": bool(r["requires_confirmation"]),
                "created_at": str(r["created_at"]),
            }
            for r in rows
        ]

    def add_notification(self, kind: str, title: str, message: str) -> dict[str, Any]:
        nid = str(uuid.uuid4())
        now = _utc_now()
        with self._lock:
            conn = self._connect()
            try:
                conn.execute("BEGIN")
                conn.execute(
                    "INSERT INTO notifications (id, kind, title, message, read, created_at) VALUES (?, ?, ?, ?, 0, ?)",
                    (nid, kind, title, message, now),
                )
                conn.execute("COMMIT")
            except Exception:
                conn.execute("ROLLBACK")
                raise
            finally:
                conn.close()
        return {
            "id": nid,
            "kind": kind,
            "title": title,
            "message": message,
            "read": False,
            "created_at": now,
        }

    def list_notifications(self, limit: int = 50) -> list[dict[str, Any]]:
        with self._lock:
            conn = self._connect()
            try:
                rows = conn.execute(
                    "SELECT id, kind, title, message, read, created_at FROM notifications ORDER BY created_at DESC LIMIT ?",
                    (max(1, min(int(limit), 200)),),
                ).fetchall()
            finally:
                conn.close()
        return [
            {
                "id": str(r["id"]),
                "kind": str(r["kind"]),
                "title": str(r["title"]),
                "message": str(r["message"]),
                "read": bool(r["read"]),
                "created_at": str(r["created_at"]),
            }
            for r in rows
        ]

    def mark_notifications_read(self) -> int:
        with self._lock:
            conn = self._connect()
            try:
                conn.execute("BEGIN")
                cur = conn.execute("UPDATE notifications SET read = 1 WHERE read = 0")
                conn.execute("COMMIT")
                return cur.rowcount
            except Exception:
                conn.execute("ROLLBACK")
                raise
            finally:
                conn.close()

    def get_preferences(self) -> dict[str, Any]:
        prefs = dict(DEFAULT_PREFERENCES)
        with self._lock:
            conn = self._connect()
            try:
                rows = conn.execute("SELECT key, value_json FROM preferences").fetchall()
            finally:
                conn.close()
        for row in rows:
            try:
                prefs[str(row["key"])] = json.loads(row["value_json"])
            except json.JSONDecodeError:
                continue
        return prefs

    def update_preferences(self, updates: dict[str, Any]) -> dict[str, Any]:
        allowed = set(DEFAULT_PREFERENCES.keys())
        filtered = {k: v for k, v in updates.items() if k in allowed and v is not None}
        now = _utc_now()
        with self._lock:
            conn = self._connect()
            try:
                conn.execute("BEGIN")
                for key, value in filtered.items():
                    conn.execute(
                        """
                        INSERT INTO preferences (key, value_json, updated_at)
                        VALUES (?, ?, ?)
                        ON CONFLICT(key) DO UPDATE SET value_json = excluded.value_json, updated_at = excluded.updated_at
                        """,
                        (key, json.dumps(value), now),
                    )
                conn.execute("COMMIT")
            except Exception:
                conn.execute("ROLLBACK")
                raise
            finally:
                conn.close()
        return self.get_preferences()

    def get_metrics(self) -> dict[str, Any]:
        with self._lock:
            conn = self._connect()
            try:
                conversations = int(conn.execute("SELECT COUNT(*) FROM conversations").fetchone()[0])
                messages = int(conn.execute("SELECT COUNT(*) FROM messages").fetchone()[0])
                user_messages = int(
                    conn.execute("SELECT COUNT(*) FROM messages WHERE role = 'user'").fetchone()[0]
                )
                assistant_messages = int(
                    conn.execute("SELECT COUNT(*) FROM messages WHERE role = 'assistant'").fetchone()[0]
                )
                actions_total = int(conn.execute("SELECT COUNT(*) FROM action_events").fetchone()[0])
                action_breakdown_rows = conn.execute(
                    "SELECT action_type, COUNT(*) AS count FROM action_events GROUP BY action_type ORDER BY count DESC LIMIT 6"
                ).fetchall()
                daily_rows = conn.execute(
                    """
                    SELECT substr(created_at, 1, 10) AS day, COUNT(*) AS count
                    FROM messages
                    GROUP BY day
                    ORDER BY day DESC
                    LIMIT 7
                    """
                ).fetchall()
            finally:
                conn.close()
        return {
            "conversations": conversations,
            "messages": messages,
            "user_messages": user_messages,
            "assistant_messages": assistant_messages,
            "actions_total": actions_total,
            "action_breakdown": [
                {"action_type": str(r["action_type"]), "count": int(r["count"])}
                for r in action_breakdown_rows
            ],
            "daily_messages": [
                {"day": str(r["day"]), "count": int(r["count"])}
                for r in reversed(daily_rows)
            ],
        }
