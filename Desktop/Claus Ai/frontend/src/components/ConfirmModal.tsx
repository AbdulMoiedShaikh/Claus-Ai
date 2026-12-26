import { useState } from "react";
import { AlertTriangle, Power, X } from "lucide-react";
import type { ActionCard } from "@/types/api";

interface ConfirmModalProps {
  action: ActionCard;
  busy?: boolean;
  error?: string | null;
  onConfirm: (phrase: string) => void;
  onCancel: () => void;
}

export function ConfirmModal({ action, busy, error, onConfirm, onCancel }: ConfirmModalProps) {
  const requiredPhrase = action.confirmation_phrase || "confirm shutdown";
  const [phrase, setPhrase] = useState("");
  const matched = phrase.trim().toLowerCase() === requiredPhrase.toLowerCase();

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="confirm-modal-title"
      className="fixed inset-0 z-50 flex items-center justify-center bg-ink/35 p-4 backdrop-blur-xs"
    >
      <div className="w-full max-w-md rounded-2xl border border-rose-border bg-surface p-6 shadow-[0_24px_60px_-20px_rgb(20_22_27/0.28)]">
        <div className="flex items-start justify-between gap-3">
          <div className="flex items-center gap-3">
            <span className="flex size-10 items-center justify-center rounded-xl bg-rose-soft text-rose-brand border border-rose-border">
              <AlertTriangle className="size-5" />
            </span>
            <div>
              <h2
                id="confirm-modal-title"
                className="font-display text-[17px] font-bold text-ink"
              >
                {action.title}
              </h2>
              <p className="text-[12.5px] text-muted">Destructive macOS system action</p>
            </div>
          </div>
          <button
            type="button"
            onClick={onCancel}
            aria-label="Close confirmation dialog"
            className="flex size-8 items-center justify-center rounded-lg text-muted hover:bg-well hover:text-ink"
          >
            <X className="size-4" />
          </button>
        </div>

        <p className="mt-4 text-[13.5px] leading-relaxed text-ink/90">
          This will ask macOS System Events to shut down your computer immediately. Save any open
          work before continuing.
        </p>

        <div className="mt-4">
          <label
            htmlFor="shutdown-phrase"
            className="block text-[12px] font-medium text-muted mb-1.5"
          >
            Type{" "}
            <span className="rounded bg-rose-soft px-1.5 py-0.5 font-mono text-[11.5px] font-semibold text-rose-brand">
              {requiredPhrase}
            </span>{" "}
            to proceed
          </label>
          <input
            id="shutdown-phrase"
            type="text"
            autoFocus
            value={phrase}
            onChange={(e) => setPhrase(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter" && matched && !busy) onConfirm(phrase);
              if (e.key === "Escape") onCancel();
            }}
            placeholder={requiredPhrase}
            className="h-10 w-full rounded-xl border border-line bg-canvas px-3.5 font-mono text-[13px] text-ink focus:border-rose-brand focus:bg-surface focus:outline-none"
          />
        </div>

        {error && (
          <p className="mt-3 rounded-lg border border-rose-border bg-rose-soft px-3 py-2 text-[12px] text-rose-brand">
            {error}
          </p>
        )}

        <div className="mt-5 flex items-center justify-end gap-2">
          <button
            type="button"
            onClick={onCancel}
            disabled={busy}
            className="h-9 rounded-full border border-line bg-surface px-4 text-[13px] font-medium text-ink hover:bg-well"
          >
            Cancel
          </button>
          <button
            type="button"
            onClick={() => onConfirm(phrase)}
            disabled={!matched || busy}
            className="flex h-9 items-center gap-1.5 rounded-full bg-rose-brand px-4 text-[13px] font-medium text-white shadow-xs transition-colors hover:bg-rose-brand-hover disabled:cursor-not-allowed disabled:opacity-45"
          >
            <Power className="size-3.5" />
            {busy ? "Shutting down..." : "Confirm Shutdown"}
          </button>
        </div>
      </div>
    </div>
  );
}
