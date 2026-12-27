import { useCallback, useEffect, useRef, useState } from "react";
import { open } from "@tauri-apps/plugin-dialog";
import {
  ChevronDown,
  FileText,
  FolderOpen,
  Loader2,
  RefreshCw,
  Trash2,
  Upload,
} from "lucide-react";
import { api, isTauriRuntime } from "@/lib/api";
import type { DocumentItem, DocumentLibraryResponse, TrainingJob } from "@/types/api";

interface DocumentsPanelProps {
  onSelectionChange: (ids: string[]) => void;
}

function formatSize(bytes: number): string {
  return bytes < 1024 * 1024
    ? `${Math.max(1, Math.round(bytes / 1024))} KB`
    : `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

export function DocumentsPanel({ onSelectionChange }: DocumentsPanelProps) {
  const [library, setLibrary] = useState<DocumentLibraryResponse | null>(null);
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [expanded, setExpanded] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const selectedRef = useRef<string[]>([]);

  const updateSelection = useCallback((ids: string[]) => {
    selectedRef.current = ids;
    setSelectedIds(ids);
    onSelectionChange(ids);
  }, [onSelectionChange]);

  const refresh = useCallback(async () => {
    const current = await api.listDocuments();
    setLibrary(current);
    const availableIds = new Set(current.documents.map((document) => document.id));
    updateSelection(selectedRef.current.filter((id) => availableIds.has(id)));
    if (!current.configured) setExpanded(true);
  }, [updateSelection]);

  useEffect(() => {
    void refresh().catch((err: unknown) => {
      setError(err instanceof Error ? err.message : "Could not load your document library.");
    });
  }, [refresh]);

  const training = library?.model.training;
  useEffect(() => {
    if (training?.status !== "preparing" && training?.status !== "training") return;
    const timer = window.setInterval(() => {
      void refresh().catch((err: unknown) => {
        setError(err instanceof Error ? err.message : "Could not refresh model status.");
      });
    }, 3000);
    return () => window.clearInterval(timer);
  }, [training?.status, refresh]);

  const chooseFolder = async () => {
    if (!isTauriRuntime()) {
      setError("Open Claus AI for Mac to choose your Google Drive for Desktop folder.");
      return;
    }
    setError(null);
    try {
      const path = await open({
        directory: true,
        multiple: false,
        title: "Choose a Google Drive for Desktop folder",
      });
      if (typeof path !== "string") return;
      setBusy(true);
      await api.setDocumentsFolder(path);
      await refresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not set the Drive folder.");
    } finally {
      setBusy(false);
    }
  };

  const uploadFiles = async (files: FileList | null) => {
    if (!files?.length) return;
    setBusy(true);
    setError(null);
    try {
      const response = await api.uploadDocuments(Array.from(files));
      setLibrary(response);
      const uploadedIds = response.uploaded?.map((document) => document.id) ?? [];
      const nextIds = [...new Set([...selectedRef.current, ...uploadedIds])];
      updateSelection(nextIds);
      const fileErrors = response.errors?.map(({ name, error: detail }) => `${name}: ${detail}`);
      if (fileErrors?.length) setError(fileErrors.join(" · "));
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not upload documents.");
    } finally {
      setBusy(false);
      if (fileInputRef.current) fileInputRef.current.value = "";
    }
  };

  const toggleDocument = (documentId: string) => {
    if (!selectedRef.current.includes(documentId) && selectedRef.current.length >= 10) {
      setError("Select no more than 10 documents for one question.");
      return;
    }
    const next = selectedRef.current.includes(documentId)
      ? selectedRef.current.filter((id) => id !== documentId)
      : [...selectedRef.current, documentId];
    updateSelection(next);
  };

  const removeDocument = async (document: DocumentItem) => {
    const accepted = window.confirm(
      `Remove ${document.name} from Claus and its Google Drive folder? A trained model may still retain information until it is retrained.`,
    );
    if (!accepted) return;
    setBusy(true);
    setError(null);
    try {
      await api.deleteDocument(document.id);
      await refresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not remove this document.");
    } finally {
      setBusy(false);
    }
  };

  const trainModel = async () => {
    setBusy(true);
    setError(null);
    try {
      const job: TrainingJob = await api.trainDocumentModel();
      setLibrary((current) =>
        current ? { ...current, model: { ...current.model, training: job } } : current,
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not update the local model.");
    } finally {
      setBusy(false);
    }
  };

  const selectedCount = selectedIds.length;
  const trainingBusy = training?.status === "preparing" || training?.status === "training";

  return (
    <section className="relative z-20 w-full max-w-[760px] rounded-2xl border border-line bg-surface/95 shadow-xs">
      <div className="flex flex-wrap items-center justify-between gap-2 px-3.5 py-2.5">
        <button
          type="button"
          onClick={() => setExpanded((value) => !value)}
          aria-expanded={expanded}
          className="flex min-w-0 items-center gap-2 text-left"
        >
          <FileText className="size-4 shrink-0 text-blue-600" />
          <span className="truncate text-[13px] font-medium text-ink">My documents</span>
          <span className="text-[11px] text-muted">
            {library?.document_count ?? 0} saved{selectedCount ? ` · ${selectedCount} selected` : ""}
          </span>
          <ChevronDown className={`size-3.5 text-muted transition-transform ${expanded ? "rotate-180" : ""}`} />
        </button>
        <div className="flex items-center gap-1.5">
          <button
            type="button"
            onClick={() => void chooseFolder()}
            disabled={busy || trainingBusy}
            className="inline-flex h-7 items-center gap-1.5 rounded-full border border-line px-2.5 text-[11.5px] text-ink hover:bg-well disabled:opacity-50"
          >
            <FolderOpen className="size-3.5" />
            {library?.configured ? "Drive folder" : "Choose Drive folder"}
          </button>
          {library?.configured && (
            <>
              <input
                ref={fileInputRef}
                type="file"
                accept=".pdf,.docx,.txt"
                multiple
                className="hidden"
                onChange={(event) => void uploadFiles(event.currentTarget.files)}
              />
              <button
                type="button"
                onClick={() => fileInputRef.current?.click()}
                disabled={busy || trainingBusy}
                className="inline-flex h-7 items-center gap-1.5 rounded-full bg-ink px-2.5 text-[11.5px] font-medium text-white hover:bg-ink/85 disabled:opacity-50"
              >
                {busy ? <Loader2 className="size-3.5 animate-spin" /> : <Upload className="size-3.5" />}
                Add files
              </button>
            </>
          )}
        </div>
      </div>

      {expanded && (
        <div className="space-y-3 border-t border-line px-3.5 py-3">
          <p className="text-[11.5px] leading-relaxed text-muted">
            Add up to 10 PDF, DOCX, or TXT files per upload (20 MB each). Claus stores the originals,
            training data, and fine-tuned
            adapter in a <span className="font-medium text-ink">Claus AI</span> folder inside your
            selected Drive folder. Document questions use the local model, not Gemini or Qwen.
            New files are searchable immediately, and Claus starts a local fine-tune after upload.
            Questions pause while the model is training.
            Google Drive for Desktop syncs these files to your Google account.
            Scanned PDFs need OCR before upload.
          </p>
          {!library?.configured && (
            <p className="rounded-lg bg-well px-3 py-2 text-[11.5px] text-muted">
              Select a folder that Google Drive for Desktop syncs. The small base model is also
              downloaded into that folder the first time it is used.
            </p>
          )}
          {library?.folder && (
            <p className="break-all font-mono text-[10.5px] text-subtle">{library.folder}</p>
          )}
          {library?.model && (
            <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg bg-well px-3 py-2">
              <div className="min-w-0">
                <p className="text-[11.5px] font-medium text-ink">
                  {library.model.adapter_trained ? "Fine-tuned local model" : "Local base model"}
                  <span className="ml-1.5 font-mono text-[10px] text-muted">SmolLM2 · 1.7B</span>
                </p>
                <p className="text-[10.5px] text-muted">
                  {trainingBusy
                    ? training?.message
                    : training?.status === "error"
                      ? training.error || training.message
                      : library.model.message}
                </p>
              </div>
              <button
                type="button"
                onClick={() => void trainModel()}
                disabled={busy || trainingBusy || !library.documents.length}
                className="inline-flex h-7 shrink-0 items-center gap-1.5 rounded-full border border-line bg-surface px-2.5 text-[11px] font-medium text-ink hover:bg-canvas disabled:opacity-50"
              >
                {trainingBusy ? (
                  <Loader2 className="size-3.5 animate-spin" />
                ) : (
                  <RefreshCw className="size-3.5" />
                )}
                Update model
              </button>
            </div>
          )}
          {library?.documents.length ? (
            <ul className="max-h-40 space-y-1 overflow-y-auto">
              {library.documents.map((document) => (
                <li key={document.id} className="flex items-center gap-2 rounded-lg px-2 py-1.5 hover:bg-well">
                  <input
                    type="checkbox"
                    checked={selectedIds.includes(document.id)}
                    onChange={() => toggleDocument(document.id)}
                    aria-label={`Use ${document.name} for document questions`}
                    className="size-3.5 accent-blue-600"
                  />
                  <span className="min-w-0 flex-1 truncate text-[11.5px] text-ink">{document.name}</span>
                  <span className="shrink-0 text-[10px] text-muted">{formatSize(document.size_bytes)}</span>
                  <button
                    type="button"
                    onClick={() => void removeDocument(document)}
                    disabled={busy || trainingBusy}
                    aria-label={`Remove ${document.name}`}
                    title="Remove from Claus and Drive"
                    className="rounded-md p-1 text-muted hover:bg-rose-soft hover:text-rose-brand disabled:opacity-50"
                  >
                    <Trash2 className="size-3.5" />
                  </button>
                </li>
              ))}
            </ul>
          ) : (
            library?.configured && (
              <p className="py-1 text-[11.5px] text-muted">No documents yet. Add files to begin.</p>
            )
          )}
        </div>
      )}
      {error && (
        <p role="alert" className="border-t border-rose-border px-3.5 py-2 text-[11.5px] text-rose-brand">
          {error}
        </p>
      )}
    </section>
  );
}
