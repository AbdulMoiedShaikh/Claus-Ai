import { useState } from "react";
import { Check, Pencil, Plus, StickyNote, Trash2, X } from "lucide-react";
import type { NoteItem } from "@/types/api";

interface NotesPanelProps {
  notes: NoteItem[];
  onCreate: (text: string) => Promise<void>;
  onUpdate: (id: string, text: string) => Promise<void>;
  onDelete: (id: string) => Promise<void>;
  error?: string | null;
}

export function NotesPanel({ notes, onCreate, onUpdate, onDelete, error }: NotesPanelProps) {
  const [text, setText] = useState("");
  const [saving, setSaving] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editDraft, setEditDraft] = useState("");

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!text.trim() || saving) return;
    setSaving(true);
    try {
      await onCreate(text.trim());
      setText("");
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="mx-auto w-full max-w-[760px] px-5 py-8">
      <div className="flex items-center gap-2 text-rose-brand font-display text-[11px] font-semibold uppercase tracking-[0.08em]">
        <StickyNote className="size-3.5" />
        <span>Local Notes</span>
      </div>
      <h1 className="mt-1 font-display text-[30px] font-bold tracking-tight text-ink">
        Notes
      </h1>
      <p className="mt-1 text-[14px] text-muted">
        Stored locally in Application Support. Works offline even when Gemini is unavailable.
      </p>

      {error && (
        <div className="mt-4 rounded-xl border border-rose-border bg-rose-soft px-4 py-2.5 text-[13px] text-rose-brand">
          {error}
        </div>
      )}

      <form
        onSubmit={(e) => void handleSubmit(e)}
        className="mt-6 rounded-2xl border border-line bg-surface p-3 shadow-[0_2px_10px_-6px_rgb(20_22_27/0.08)]"
      >
        <textarea
          rows={2}
          value={text}
          onChange={(e) => setText(e.target.value)}
          placeholder="Write a quick note..."
          aria-label="New note text"
          className="w-full resize-none bg-transparent px-1 py-1 text-[14.5px] text-ink placeholder:text-subtle focus:outline-none"
        />
        <div className="mt-2 flex justify-end border-t border-line pt-2">
          <button
            type="submit"
            disabled={!text.trim() || saving}
            className="flex h-8 items-center gap-1.5 rounded-full bg-rose-brand px-4 text-[12.5px] font-medium text-white transition-colors hover:bg-rose-brand-hover disabled:opacity-45"
          >
            <Plus className="size-3.5" />
            {saving ? "Saving..." : "Add Note"}
          </button>
        </div>
      </form>

      <div className="mt-6 space-y-3">
        {notes.length === 0 ? (
          <div className="rounded-2xl border border-dashed border-line bg-surface/60 px-6 py-10 text-center">
            <StickyNote className="mx-auto size-6 text-subtle" />
            <p className="mt-2 text-[14px] font-medium text-ink">No saved notes yet</p>
            <p className="mt-1 text-[12.5px] text-muted">
              Add one above, or type <code className="font-mono text-rose-brand">note ...</code> in
              chat.
            </p>
          </div>
        ) : (
          notes.map((note, idx) => (
            <div
              key={note.id}
              className="group rounded-2xl border border-line bg-surface p-4 shadow-[0_1px_3px_rgb(20_22_27/0.03)] transition-colors hover:border-rose-border/70"
            >
              {editingId === note.id ? (
                <div className="space-y-2">
                  <textarea
                    rows={2}
                    autoFocus
                    value={editDraft}
                    onChange={(e) => setEditDraft(e.target.value)}
                    className="w-full rounded-xl border border-rose-border bg-canvas px-3 py-2 text-[14px] text-ink focus:outline-none"
                  />
                  <div className="flex justify-end gap-2">
                    <button
                      type="button"
                      onClick={() => setEditingId(null)}
                      className="flex h-7 items-center gap-1 rounded-full border border-line px-3 text-[12px] text-muted hover:bg-well"
                    >
                      <X className="size-3" /> Cancel
                    </button>
                    <button
                      type="button"
                      onClick={async () => {
                        if (editDraft.trim()) await onUpdate(note.id, editDraft.trim());
                        setEditingId(null);
                      }}
                      className="flex h-7 items-center gap-1 rounded-full bg-rose-brand px-3 text-[12px] font-medium text-white hover:bg-rose-brand-hover"
                    >
                      <Check className="size-3" /> Save
                    </button>
                  </div>
                </div>
              ) : (
                <div className="flex items-start justify-between gap-4">
                  <div className="min-w-0">
                    <div className="flex items-center gap-2 mb-1">
                      <span className="rounded-full bg-rose-soft px-2 py-0.5 font-mono text-[10px] font-semibold text-rose-brand">
                        #{idx + 1}
                      </span>
                      {note.created_at && (
                        <span className="font-mono text-[10.5px] text-subtle">
                          {new Date(note.created_at).toLocaleString()}
                        </span>
                      )}
                    </div>
                    <p className="whitespace-pre-wrap text-[14px] leading-relaxed text-ink">
                      {note.text}
                    </p>
                  </div>
                  <div className="flex shrink-0 items-center gap-1 opacity-0 group-hover:opacity-100 focus-within:opacity-100 transition-opacity">
                    <button
                      type="button"
                      onClick={() => {
                        setEditingId(note.id);
                        setEditDraft(note.text);
                      }}
                      aria-label="Edit note"
                      className="flex size-7 items-center justify-center rounded-lg text-muted hover:bg-well hover:text-ink"
                    >
                      <Pencil className="size-3.5" />
                    </button>
                    <button
                      type="button"
                      onClick={() => void onDelete(note.id)}
                      aria-label="Delete note"
                      className="flex size-7 items-center justify-center rounded-lg text-muted hover:bg-rose-soft hover:text-rose-brand"
                    >
                      <Trash2 className="size-3.5" />
                    </button>
                  </div>
                </div>
              )}
            </div>
          ))
        )}
      </div>
    </div>
  );
}
