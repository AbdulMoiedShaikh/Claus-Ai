from __future__ import annotations

import hashlib
import json
import os
import re
import sqlite3
import stat
import uuid
from datetime import datetime, timezone
from contextlib import contextmanager
from io import BytesIO
from pathlib import Path
from typing import Any, Iterator
from zipfile import BadZipFile, ZipFile

MAX_DOCUMENT_BYTES = 20 * 1024 * 1024
MAX_DOCUMENTS_PER_UPLOAD = 10
MAX_EXTRACTED_CHARS = 8 * 1024 * 1024
MAX_DOCX_ENTRIES = 2000
MAX_DOCX_EXPANDED_BYTES = 50 * 1024 * 1024
CHUNK_SIZE = 1800
CHUNK_OVERLAP = 220
SUPPORTED_SUFFIXES = {".pdf", ".docx", ".txt"}
STOP_WORDS = {
    "about", "after", "also", "and", "are", "can", "for", "from", "how",
    "into", "that", "the", "their", "then", "there", "this", "what", "when",
    "where", "which", "with", "would",
}


class DocumentError(ValueError):
    pass


def _now() -> str:
    return datetime.now(timezone.utc).isoformat()


def _safe_name(value: str) -> str:
    name = Path(value.replace("\\", "/")).name.strip()
    name = re.sub(r"[^A-Za-z0-9._ -]", "_", name).strip(" .")
    return name[:160] or "document"


def _chunks(text: str) -> list[str]:
    clean = re.sub(r"\s+", " ", text).strip()
    result: list[str] = []
    start = 0
    while start < len(clean):
        end = min(start + CHUNK_SIZE, len(clean))
        if end < len(clean):
            boundary = clean.rfind(" ", start + CHUNK_SIZE // 2, end)
            if boundary > start:
                end = boundary
        part = clean[start:end].strip()
        if part:
            result.append(part)
        if end == len(clean):
            break
        start = max(start + 1, end - CHUNK_OVERLAP)
    return result


def _extract(filename: str, content: bytes) -> tuple[list[tuple[int | None, str]], int | None]:
    suffix = Path(filename).suffix.lower()
    if suffix not in SUPPORTED_SUFFIXES:
        raise DocumentError("Only PDF, DOCX, and TXT files are supported.")
    if suffix == ".txt":
        try:
            text = content.decode("utf-8-sig")
        except UnicodeDecodeError as exc:
            raise DocumentError(f"{filename} is not valid UTF-8 text.") from exc
        pages = [(None, text)]
        page_count = None
    elif suffix == ".pdf":
        try:
            from pypdf import PdfReader
            from pypdf.errors import PdfReadError
        except ImportError as exc:
            raise DocumentError("PDF support is not installed. Reinstall Claus dependencies and retry.") from exc
        try:
            reader = PdfReader(BytesIO(content), strict=True)
            if len(reader.pages) > 5000:
                raise DocumentError(f"{filename} contains too many pages to process.")
            pages = []
            total_chars = 0
            for index, page in enumerate(reader.pages):
                text = page.extract_text() or ""
                total_chars += len(text)
                if total_chars > MAX_EXTRACTED_CHARS:
                    raise DocumentError(f"{filename} contains too much text to process.")
                pages.append((index + 1, text))
        except DocumentError:
            raise
        except (PdfReadError, OSError, ValueError) as exc:
            raise DocumentError(f"Could not read {filename}. Make sure it is a valid, text-based PDF.") from exc
        page_count = len(reader.pages)
    else:
        try:
            from docx import Document
            from docx.opc.exceptions import PackageNotFoundError
        except ImportError as exc:
            raise DocumentError("DOCX support is not installed. Reinstall Claus dependencies and retry.") from exc
        try:
            with ZipFile(BytesIO(content)) as archive:
                entries = archive.infolist()
                if len(entries) > MAX_DOCX_ENTRIES:
                    raise DocumentError(f"{filename} contains too many embedded files to process.")
                if sum(entry.file_size for entry in entries) > MAX_DOCX_EXPANDED_BYTES:
                    raise DocumentError(f"{filename} expands beyond the document size limit.")
            document = Document(BytesIO(content))
            text = "\n".join(paragraph.text for paragraph in document.paragraphs)
            for table in document.tables:
                text += "\n" + "\n".join(
                    " | ".join(cell.text for cell in row.cells) for row in table.rows
                )
            if len(text) > MAX_EXTRACTED_CHARS:
                raise DocumentError(f"{filename} contains too much text to process.")
        except DocumentError:
            raise
        except (PackageNotFoundError, BadZipFile, OSError, ValueError) as exc:
            raise DocumentError(f"Could not read {filename}. Make sure it is a valid DOCX file.") from exc
        pages = [(None, text)]
        page_count = None

    if not any(text.strip() for _, text in pages):
        raise DocumentError(f"{filename} contains no extractable text. Scanned PDFs need OCR first.")
    return pages, page_count


class DocumentLibrary:
    def __init__(self, *, db_path: Path, settings_path: Path) -> None:
        self.db_path = Path(db_path)
        self.settings_path = Path(settings_path)
        self._ensure_db()

    @contextmanager
    def _connect(self) -> Iterator[sqlite3.Connection]:
        self.db_path.parent.mkdir(parents=True, exist_ok=True)
        conn = sqlite3.connect(self.db_path, timeout=10.0)
        os.chmod(self.db_path, stat.S_IRUSR | stat.S_IWUSR)
        conn.row_factory = sqlite3.Row
        conn.execute("PRAGMA foreign_keys = ON")
        try:
            yield conn
            conn.commit()
        finally:
            conn.close()

    def _ensure_db(self) -> None:
        with self._connect() as conn:
            conn.execute(
                """CREATE TABLE IF NOT EXISTS documents (
                    id TEXT PRIMARY KEY,
                    name TEXT NOT NULL,
                    stored_name TEXT NOT NULL,
                    sha256 TEXT NOT NULL UNIQUE,
                    size_bytes INTEGER NOT NULL,
                    page_count INTEGER,
                    created_at TEXT NOT NULL
                )"""
            )
            conn.execute(
                """CREATE TABLE IF NOT EXISTS document_chunks (
                    id INTEGER PRIMARY KEY AUTOINCREMENT,
                    document_id TEXT NOT NULL REFERENCES documents(id) ON DELETE CASCADE,
                    page_number INTEGER,
                    ordinal INTEGER NOT NULL,
                    text TEXT NOT NULL
                )"""
            )

    def _configured_root(self) -> Path | None:
        if not self.settings_path.exists():
            return None
        try:
            settings = json.loads(self.settings_path.read_text(encoding="utf-8"))
            configured = Path(settings["root"]).expanduser()
        except (OSError, UnicodeError, json.JSONDecodeError, KeyError, TypeError) as exc:
            raise DocumentError("Could not read the saved Google Drive folder setting.") from exc
        return configured if configured.is_dir() else None

    def configure_folder(self, path: str) -> dict[str, Any]:
        candidate = Path(path).expanduser()
        if not candidate.is_dir():
            raise DocumentError("Choose an existing Google Drive for Desktop folder.")
        try:
            root = (
                candidate if candidate.name.casefold() == "claus ai" else candidate / "Claus AI"
            ).resolve()
            if self.list_documents() and not self._documents_exist_in(root):
                raise DocumentError(
                    "Reconnect the original Drive folder or move the existing Claus AI folder before changing folders."
                )
            for name in ("Documents", "Training", "Models"):
                (root / name).mkdir(parents=True, exist_ok=True)
            probe = root / ".claus-write-check"
            probe.write_text("", encoding="utf-8")
            probe.unlink()
        except OSError as exc:
            raise DocumentError("Claus cannot write to that folder. Choose a writable Drive folder.") from exc

        try:
            self.settings_path.parent.mkdir(parents=True, exist_ok=True)
            temporary = self.settings_path.with_suffix(".tmp")
            temporary.write_text(json.dumps({"root": str(root)}), encoding="utf-8")
            temporary.replace(self.settings_path)
        except OSError as exc:
            raise DocumentError("Could not save the selected Google Drive folder.") from exc
        return self.status()

    def _documents_exist_in(self, root: Path) -> bool:
        try:
            if self._configured_root() == root:
                return True
        except DocumentError:
            pass
        with self._connect() as conn:
            rows = conn.execute("SELECT stored_name, sha256 FROM documents").fetchall()
        if not rows:
            return True
        for row in rows:
            stored_path = root / "Documents" / Path(str(row["stored_name"])).name
            try:
                digest = hashlib.sha256()
                with stored_path.open("rb") as source:
                    for block in iter(lambda: source.read(64 * 1024), b""):
                        digest.update(block)
            except OSError:
                return False
            if digest.hexdigest() != str(row["sha256"]):
                return False
        return True

    def status(self) -> dict[str, Any]:
        root = self._configured_root()
        return {
            "configured": root is not None,
            "folder": str(root) if root else None,
            "document_count": len(self.list_documents()),
        }

    def require_root(self) -> Path:
        root = self._configured_root()
        if root is None:
            raise DocumentError("Choose an available Google Drive for Desktop folder before adding documents.")
        return root

    def list_documents(self) -> list[dict[str, Any]]:
        with self._connect() as conn:
            rows = conn.execute(
                """SELECT id, name, size_bytes, page_count, created_at
                   FROM documents ORDER BY created_at DESC"""
            ).fetchall()
        return [dict(row) for row in rows]

    def add_document(self, filename: str, content: bytes) -> dict[str, Any]:
        if len(content) > MAX_DOCUMENT_BYTES:
            raise DocumentError("Each document must be 20 MB or smaller.")
        if not content:
            raise DocumentError("The selected file is empty.")
        root = self.require_root()
        name = _safe_name(filename)
        pages, page_count = _extract(name, content)
        digest = hashlib.sha256(content).hexdigest()

        with self._connect() as conn:
            existing = conn.execute("SELECT id FROM documents WHERE sha256 = ?", (digest,)).fetchone()
        if existing:
            return next(item for item in self.list_documents() if item["id"] == existing["id"])

        document_id = str(uuid.uuid4())
        stored_name = f"{document_id}{Path(name).suffix.lower()}"
        documents_dir = root / "Documents"
        documents_dir.mkdir(parents=True, exist_ok=True)
        destination = documents_dir / stored_name
        temporary = destination.with_suffix(destination.suffix + ".tmp")
        try:
            temporary.write_bytes(content)
            temporary.replace(destination)
        except OSError as exc:
            raise DocumentError("Could not store the document in the selected Drive folder.") from exc

        try:
            with self._connect() as conn:
                conn.execute(
                    """INSERT INTO documents
                       (id, name, stored_name, sha256, size_bytes, page_count, created_at)
                       VALUES (?, ?, ?, ?, ?, ?, ?)""",
                    (document_id, name, stored_name, digest, len(content), page_count, _now()),
                )
                ordinal = 0
                for page_number, page_text in pages:
                    for text in _chunks(page_text):
                        conn.execute(
                            """INSERT INTO document_chunks
                               (document_id, page_number, ordinal, text) VALUES (?, ?, ?, ?)""",
                            (document_id, page_number, ordinal, text),
                        )
                        ordinal += 1
        except sqlite3.Error:
            destination.unlink(missing_ok=True)
            raise
        return next(item for item in self.list_documents() if item["id"] == document_id)

    def delete_document(self, document_id: str) -> bool:
        root = self._configured_root()
        with self._connect() as conn:
            row = conn.execute(
                "SELECT stored_name FROM documents WHERE id = ?", (document_id,)
            ).fetchone()
            if row is None:
                return False
            if root is None:
                raise DocumentError("Reconnect the selected Google Drive folder before removing documents.")
            stored_name = Path(str(row["stored_name"])).name
            (root / "Documents" / stored_name).unlink(missing_ok=True)
            conn.execute("DELETE FROM document_chunks WHERE document_id = ?", (document_id,))
            conn.execute("DELETE FROM documents WHERE id = ?", (document_id,))
        return True

    def retrieve(self, question: str, document_ids: list[str], *, limit: int = 6) -> list[dict[str, Any]]:
        ids = list(dict.fromkeys(document_ids))
        if not ids or len(ids) > MAX_DOCUMENTS_PER_UPLOAD:
            raise DocumentError("Select between 1 and 10 documents for a question.")
        placeholders = ",".join("?" for _ in ids)
        with self._connect() as conn:
            rows = conn.execute(
                f"""SELECT c.document_id, c.page_number, c.ordinal, c.text, d.name
                    FROM document_chunks c JOIN documents d ON d.id = c.document_id
                    WHERE c.document_id IN ({placeholders})""",
                ids,
            ).fetchall()
        if not rows:
            raise DocumentError("No readable text was found in the selected documents.")
        summary_request = bool(
            re.search(r"\b(summar(?:y|ize|ise)|overview|key points|main points)\b", question, re.I)
        )
        if summary_request:
            sampled: list[sqlite3.Row] = []
            per_document = max(1, limit // len(ids))
            for document_id in ids:
                document_rows = sorted(
                    (row for row in rows if row["document_id"] == document_id),
                    key=lambda row: int(row["ordinal"]),
                )
                if len(document_rows) <= per_document:
                    sampled.extend(document_rows)
                    continue
                positions = {
                    round(index * (len(document_rows) - 1) / max(1, per_document - 1))
                    for index in range(per_document)
                }
                sampled.extend(document_rows[position] for position in sorted(positions))
            rows = sampled[:limit]
        terms = [
            term for term in re.findall(r"[a-z0-9]{2,}", question.casefold())
            if term not in STOP_WORDS
        ]

        def score(row: sqlite3.Row) -> tuple[int, int, int]:
            content = str(row["text"]).casefold()
            return (sum(content.count(term) for term in terms), -int(row["ordinal"]), -len(content))

        ranked = sorted(rows, key=score, reverse=True)
        matched = [row for row in ranked if score(row)[0] > 0]
        chosen = (rows if summary_request else matched or ranked)[:limit]
        return [
            {
                "document_id": str(row["document_id"]),
                "name": str(row["name"]),
                "page_number": row["page_number"],
                "text": str(row["text"]),
            }
            for row in chosen
        ]

    def training_chunks(self, *, limit: int = 160) -> list[dict[str, Any]]:
        limit = max(1, limit)
        with self._connect() as conn:
            rows = conn.execute(
                """WITH RECURSIVE ranked AS (
                       SELECT c.document_id, c.page_number, c.ordinal, c.text, d.name,
                              ROW_NUMBER() OVER (
                                  ORDER BY d.created_at ASC, d.id ASC, c.ordinal ASC
                              ) AS row_number,
                              COUNT(*) OVER () AS total_rows
                       FROM document_chunks c
                       JOIN documents d ON d.id = c.document_id
                   ),
                   totals AS (
                       SELECT COUNT(*) AS total_rows FROM ranked
                   ),
                   sample_positions(sample_index, sample_count, total_rows) AS (
                       SELECT 0, MIN(?, total_rows), total_rows
                       FROM totals
                       WHERE total_rows > 0
                       UNION ALL
                       SELECT sample_index + 1, sample_count, total_rows
                       FROM sample_positions
                       WHERE sample_index + 1 < sample_count
                   ),
                   targets AS (
                       SELECT CAST(
                           ROUND(sample_index * (total_rows - 1.0) / MAX(1, sample_count - 1))
                           AS INTEGER
                       ) + 1 AS row_number
                       FROM sample_positions
                   )
                   SELECT document_id, page_number, ordinal, text, name
                   FROM ranked
                   WHERE row_number IN (SELECT row_number FROM targets)
                   ORDER BY row_number""",
                (limit,),
            ).fetchall()
        return [dict(row) for row in rows]

    def storage_directories(self) -> dict[str, Path]:
        root = self.require_root()
        return {
            "training": root / "Training",
            "models": root / "Models",
        }
