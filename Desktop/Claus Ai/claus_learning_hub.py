from __future__ import annotations

import pickle
import shutil
import sqlite3
import threading
from datetime import datetime, timezone
from pathlib import Path
from typing import Any

try:
    from sklearn.feature_extraction.text import TfidfVectorizer
    from sklearn.linear_model import SGDClassifier
    from sklearn.pipeline import FeatureUnion

    SKLEARN_AVAILABLE = True
    SKLEARN_ERROR: str | None = None
except ImportError as exc:
    SKLEARN_AVAILABLE = False
    SKLEARN_ERROR = str(exc)


PROJECT_DIR = Path(__file__).resolve().parent
LEGACY_DB_PATH = PROJECT_DIR / "data" / "Claus_learning.db"
LEGACY_JARVIS_DB_PATH = PROJECT_DIR / "data" / "jarvis_learning.db"

APP_SUPPORT_DIR = Path.home() / "Library" / "Application Support" / "Claus"
DB_PATH = APP_SUPPORT_DIR / "Claus_learning.db"
MODEL_PATH = APP_SUPPORT_DIR / "Claus_learning_model.pkl"


def _utc_now_iso() -> str:
    return datetime.now(timezone.utc).isoformat()


def _connect(db_path: Path) -> sqlite3.Connection:
    db_path.parent.mkdir(parents=True, exist_ok=True)
    conn = sqlite3.connect(db_path, timeout=10.0)
    conn.row_factory = sqlite3.Row
    conn.execute(
        """CREATE TABLE IF NOT EXISTS examples (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            text TEXT NOT NULL,
            intent TEXT NOT NULL,
            source TEXT NOT NULL DEFAULT 'text',
            created_at TEXT NOT NULL
        )"""
    )
    conn.commit()
    return conn


def _migrate_legacy_db_once(target_db: Path) -> None:
    """Safely copy legacy repo DB into Application Support without modifying the original."""
    if target_db.exists():
        return
    if LEGACY_DB_PATH.exists():
        target_db.parent.mkdir(parents=True, exist_ok=True)
        shutil.copy2(LEGACY_DB_PATH, target_db)


def get_legacy_jarvis_example_count() -> int:
    if not LEGACY_JARVIS_DB_PATH.exists():
        return 0
    try:
        conn = sqlite3.connect(f"file:{LEGACY_JARVIS_DB_PATH}?mode=ro", uri=True)
        try:
            row = conn.execute("SELECT COUNT(*) FROM examples").fetchone()
            return int(row[0]) if row else 0
        finally:
            conn.close()
    except sqlite3.Error:
        return 0


class LearningHub:
    def __init__(
        self,
        db_path: Path | None = None,
        model_path: Path | None = None,
        *,
        migrate_legacy: bool = True,
    ) -> None:
        self.db_path = Path(db_path) if db_path is not None else DB_PATH
        self.model_path = Path(model_path) if model_path is not None else MODEL_PATH
        self._migrate_legacy = migrate_legacy and (db_path is None)
        self._lock = threading.RLock()
        self._initialized = False
        self.vectorizer: Any = None
        self.classifier: Any = None
        self._fitted = False
        self._last_error: str | None = SKLEARN_ERROR

    def _ensure_ready(self) -> None:
        with self._lock:
            if self._initialized:
                return
            if self._migrate_legacy:
                _migrate_legacy_db_once(self.db_path)
            conn = _connect(self.db_path)
            conn.close()
            if SKLEARN_AVAILABLE:
                self._init_estimators()
                self._load_or_train()
            self._initialized = True

    def _init_estimators(self) -> None:
        self.vectorizer = FeatureUnion([
            ("word", TfidfVectorizer(analyzer="word", ngram_range=(1, 2))),
            ("char", TfidfVectorizer(analyzer="char_wb", ngram_range=(3, 5))),
        ])
        self.classifier = SGDClassifier(loss="log_loss", random_state=42)

    def _load_or_train(self) -> None:
        if not SKLEARN_AVAILABLE:
            self._fitted = False
            self._last_error = SKLEARN_ERROR
            return
        if self.model_path.exists():
            try:
                with open(self.model_path, "rb") as handle:
                    state = pickle.load(handle)
                if isinstance(state, dict) and "vectorizer" in state and "classifier" in state:
                    self.vectorizer = state["vectorizer"]
                    self.classifier = state["classifier"]
                    self._fitted = bool(state.get("fitted", False))
                    self._last_error = None
                    return
            except Exception:
                self._init_estimators()
        self._train_from_db()

    def _train_from_db(self) -> bool:
        if not SKLEARN_AVAILABLE:
            self._fitted = False
            self._last_error = SKLEARN_ERROR
            return False
        conn = _connect(self.db_path)
        try:
            rows = conn.execute("SELECT text, intent FROM examples ORDER BY id ASC").fetchall()
        finally:
            conn.close()

        if not rows:
            self._fitted = False
            self._last_error = None
            return False

        texts = [str(r["text"]) for r in rows]
        labels = [str(r["intent"]) for r in rows]
        classes = sorted(set(labels))
        if len(classes) < 2:
            self._fitted = False
            self._last_error = None
            return False

        self._init_estimators()
        X = self.vectorizer.fit_transform(texts)
        self.classifier.partial_fit(X, labels, classes=classes)
        self._fitted = True
        self._last_error = None
        self._save()
        return True

    def add_example(self, text: str, intent: str, source: str = "text") -> dict[str, Any]:
        clean_text = (text or "").strip()
        clean_intent = (intent or "").strip()
        clean_source = (source or "text").strip() or "text"
        if not clean_text or not clean_intent:
            raise ValueError("Both text and intent are required.")
        if len(clean_text) > 500 or len(clean_intent) > 100:
            raise ValueError("Text or intent exceeds maximum allowed length.")
        if clean_source not in {"text", "speech", "feedback", "import"}:
            clean_source = "text"

        self._ensure_ready()
        created_at = _utc_now_iso()
        with self._lock:
            conn = _connect(self.db_path)
            try:
                cur = conn.execute(
                    "INSERT INTO examples (text, intent, source, created_at) VALUES (?, ?, ?, ?)",
                    (clean_text, clean_intent, clean_source, created_at),
                )
                conn.commit()
                row_id = int(cur.lastrowid or 0)
            finally:
                conn.close()
            self._incremental(clean_text, clean_intent)
        return {
            "id": row_id,
            "text": clean_text,
            "intent": clean_intent,
            "source": clean_source,
            "created_at": created_at,
        }

    def list_examples(self, limit: int = 200) -> list[dict[str, Any]]:
        self._ensure_ready()
        safe_limit = max(1, min(int(limit), 1000))
        with self._lock:
            conn = _connect(self.db_path)
            try:
                rows = conn.execute(
                    "SELECT id, text, intent, source, created_at FROM examples ORDER BY id DESC LIMIT ?",
                    (safe_limit,),
                ).fetchall()
            finally:
                conn.close()
        return [dict(r) for r in rows]

    def delete_example(self, example_id: int) -> bool:
        self._ensure_ready()
        with self._lock:
            conn = _connect(self.db_path)
            try:
                cur = conn.execute("DELETE FROM examples WHERE id = ?", (int(example_id),))
                conn.commit()
                deleted = cur.rowcount > 0
            finally:
                conn.close()
            if deleted:
                self._train_from_db()
        return deleted

    def import_legacy_jarvis_examples(self) -> int:
        """Explicitly copy examples from legacy data/jarvis_learning.db without modifying it."""
        if not LEGACY_JARVIS_DB_PATH.exists():
            return 0
        self._ensure_ready()
        src = sqlite3.connect(f"file:{LEGACY_JARVIS_DB_PATH}?mode=ro", uri=True)
        src.row_factory = sqlite3.Row
        try:
            rows = src.execute("SELECT text, intent, source, created_at FROM examples").fetchall()
        finally:
            src.close()

        imported = 0
        with self._lock:
            conn = _connect(self.db_path)
            try:
                existing = {
                    (str(r["text"]).casefold(), str(r["intent"]).casefold())
                    for r in conn.execute("SELECT text, intent FROM examples").fetchall()
                }
                for row in rows:
                    key = (str(row["text"]).casefold(), str(row["intent"]).casefold())
                    if key in existing:
                        continue
                    conn.execute(
                        "INSERT INTO examples (text, intent, source, created_at) VALUES (?, ?, ?, ?)",
                        (str(row["text"]), str(row["intent"]), "import", str(row["created_at"])),
                    )
                    existing.add(key)
                    imported += 1
                conn.commit()
            finally:
                conn.close()
            if imported > 0:
                self._train_from_db()
        return imported

    def retrain(self) -> dict[str, Any]:
        self._ensure_ready()
        with self._lock:
            trained = self._train_from_db()
            return self.get_stats() | {"retrained": trained}

    def _incremental(self, text: str, intent: str) -> None:
        if not SKLEARN_AVAILABLE:
            return
        if not self._fitted:
            self._train_from_db()
            return
        try:
            X = self.vectorizer.transform([text])
            classes = list(self.classifier.classes_)
            if intent not in classes:
                self._train_from_db()
                return
            self.classifier.partial_fit(X, [intent])
            self._save()
        except Exception:
            self._train_from_db()

    def predict(self, text: str) -> tuple[str | None, float]:
        clean_text = (text or "").strip()
        if not clean_text:
            return None, 0.0
        self._ensure_ready()
        with self._lock:
            if not SKLEARN_AVAILABLE or not self._fitted:
                return None, 0.0
            try:
                X = self.vectorizer.transform([clean_text])
                proba = self.classifier.predict_proba(X)[0]
                idx = int(proba.argmax())
                return str(self.classifier.classes_[idx]), float(proba[idx])
            except Exception:
                return None, 0.0

    def _save(self) -> None:
        try:
            self.model_path.parent.mkdir(parents=True, exist_ok=True)
            tmp_path = self.model_path.with_suffix(".tmp")
            with open(tmp_path, "wb") as handle:
                pickle.dump(
                    {
                        "vectorizer": self.vectorizer,
                        "classifier": self.classifier,
                        "fitted": self._fitted,
                    },
                    handle,
                )
            tmp_path.replace(self.model_path)
        except OSError:
            pass

    def feedback(self, text: str, predicted: str | None, actual: str, source: str = "feedback") -> dict[str, Any]:
        example = self.add_example(text, actual, source=source)
        return {
            "id": example["id"],
            "text": example["text"],
            "predicted": predicted,
            "actual": actual,
        }

    def get_stats(self) -> dict[str, Any]:
        self._ensure_ready()
        with self._lock:
            conn = _connect(self.db_path)
            try:
                total = int(conn.execute("SELECT COUNT(*) FROM examples").fetchone()[0])
                intent_rows = conn.execute(
                    "SELECT intent, COUNT(*) as count FROM examples GROUP BY intent ORDER BY count DESC, intent ASC"
                ).fetchall()
            finally:
                conn.close()
        intents = [{"intent": str(r["intent"]), "count": int(r["count"])} for r in intent_rows]
        return {
            "sklearn_available": SKLEARN_AVAILABLE,
            "error": self._last_error,
            "fitted": self._fitted,
            "example_count": total,
            "intent_count": len(intents),
            "intents": intents,
            "db_path": str(self.db_path),
            "model_path": str(self.model_path),
            "legacy_jarvis_example_count": get_legacy_jarvis_example_count(),
        }


# Lazy-initialized singleton safe to import with zero side effects
hub = LearningHub()
