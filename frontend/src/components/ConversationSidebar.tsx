import { useState } from "react";
import { Check, Pencil, Plus, Search, Trash2, X } from "lucide-react";
import { cn } from "@/lib/cn";
import type { ConversationSummary } from "@/types/api";

interface ConversationSidebarProps {
  conversations: ConversationSummary[];
  activeId: string | null;
  searchQuery: string;
  onSearchChange: (q: string) => void;
  onSelect: (id: string) => void;
  onCreate: () => void;
  onRename: (id: string, title: string) => Promise<void>;
  onDelete: (id: string) => Promise<void>;
  loading?: boolean;
}

function relativeTime(iso: string): string {
  const then = new Date(iso).getTime();
  if (Number.isNaN(then)) return "";
  const diff = Math.max(0, Date.now() - then) / 1000;
  if (diff < 60) return "now";
  if (diff < 3600) return `${Math.floor(diff / 60)}m`;
  if (diff < 86400) return `${Math.floor(diff / 3600)}h`;
  return new Date(iso).toLocaleDateString(undefined, { month: "short", day: "numeric" });
}

export function ConversationSidebar({
  conversations,
  activeId,
  searchQuery,
  onSearchChange,
  onSelect,
  onCreate,
  onRename,
  onDelete,
  loading,
}: ConversationSidebarProps) {
  const [editingId, setEditingId] = useState<string | null>(null);
  const [draftTitle, setDraftTitle] = useState("");
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);

  const startEdit = (c: ConversationSummary) => {
    setEditingId(c.id);
    setDraftTitle(c.title);
    setConfirmDeleteId(null);
  };

  const commitEdit = async (id: string) => {
    const trimmed = draftTitle.trim();
    if (!trimmed) {
      setEditingId(null);
      return;
    }
    await onRename(id, trimmed);
    setEditingId(null);
  };

  return (
    <aside
      aria-label="Conversation history"
      className="flex w-64 shrink-0 flex-col border-r border-line bg-surface/90 h-full"
    >
      <div className="p-3.5 pb-2.5 flex items-center justify-between gap-2">
        <div className="flex items-center gap-2 min-w-0">
          <span className="font-display text-[15px] font-bold tracking-tight text-ink truncate">
            Claus
          </span>
          <span className="rounded-full bg-well px-1.5 py-0.5 font-mono text-[10px] font-medium text-muted">
            macOS
          </span>
        </div>
        <button
          type="button"
          onClick={onCreate}
          className="flex h-8 items-center gap-1.5 rounded-full bg-rose-brand px-3 text-[12px] font-medium text-white shadow-xs transition-colors hover:bg-rose-brand-hover"
          title="New conversation (⌘N)"
        >
          <Plus className="size-3.5" strokeWidth={2.5} />
          New
        </button>
      </div>

      {/* Search input */}
      <div className="px-3.5 pb-3">
        <div className="relative flex items-center">
          <Search className="pointer-events-none absolute left-2.5 size-3.5 text-subtle" />
          <input
            type="search"
            value={searchQuery}
            onChange={(e) => onSearchChange(e.target.value)}
            placeholder="Search history..."
            aria-label="Search conversations"
            className="h-8 w-full rounded-lg border border-line bg-canvas pl-8 pr-3 text-[12.5px] text-ink placeholder:text-subtle transition-colors focus:border-rose-border focus:bg-surface focus:outline-none"
          />
        </div>
      </div>

      <div className="px-3.5 pb-1.5 flex items-center justify-between">
        <span className="font-display text-[11px] font-semibold uppercase tracking-[0.06em] text-muted">
          Threads
        </span>
        <span className="font-mono text-[10px] text-subtle">{conversations.length}</span>
      </div>

      {/* Conversation list */}
      <div className="flex-1 overflow-y-auto px-2 pb-4 space-y-0.5">
        {loading && conversations.length === 0 && (
          <div className="px-2 py-6 text-center text-[12.5px] text-muted">Loading threads...</div>
        )}
        {!loading && conversations.length === 0 && (
          <div className="mx-1.5 mt-2 rounded-xl border border-dashed border-line bg-canvas/70 px-3 py-5 text-center">
            <p className="text-[12.5px] font-medium text-ink">
              {searchQuery ? "No matching threads" : "No conversations yet"}
            </p>
            <p className="mt-1 text-[11.5px] text-muted">
              {searchQuery ? "Try a different keyword." : "Start a new chat or run a Mac command."}
            </p>
          </div>
        )}

        {conversations.map((conv) => {
          const isActive = conv.id === activeId;
          const isEditing = editingId === conv.id;
          const isConfirmingDelete = confirmDeleteId === conv.id;

          return (
            <div
              key={conv.id}
              className={cn(
                "group relative rounded-xl transition-colors border",
                isActive
                  ? "bg-rose-soft border-rose-border"
                  : "border-transparent hover:bg-well/80",
              )}
            >
              {isEditing ? (
                <div className="flex items-center gap-1 p-1.5">
                  <input
                    autoFocus
                    type="text"
                    value={draftTitle}
                    onChange={(e) => setDraftTitle(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === "Enter") void commitEdit(conv.id);
                      if (e.key === "Escape") setEditingId(null);
                    }}
                    className="h-7 flex-1 min-w-0 rounded-md border border-rose-border bg-surface px-2 text-[12.5px] text-ink focus:outline-none"
                  />
                  <button
                    type="button"
                    onClick={() => void commitEdit(conv.id)}
                    aria-label="Save title"
                    className="flex size-7 items-center justify-center rounded-md bg-rose-brand text-white hover:bg-rose-brand-hover"
                  >
                    <Check className="size-3.5" />
                  </button>
                  <button
                    type="button"
                    onClick={() => setEditingId(null)}
                    aria-label="Cancel rename"
                    className="flex size-7 items-center justify-center rounded-md text-muted hover:bg-well"
                  >
                    <X className="size-3.5" />
                  </button>
                </div>
              ) : isConfirmingDelete ? (
                <div className="flex items-center justify-between gap-2 px-2.5 py-2">
                  <span className="text-[11.5px] font-medium text-rose-brand truncate">
                    Delete thread?
                  </span>
                  <div className="flex items-center gap-1 shrink-0">
                    <button
                      type="button"
                      onClick={() => {
                        void onDelete(conv.id);
                        setConfirmDeleteId(null);
                      }}
                      className="rounded-md bg-rose-brand px-2 py-0.5 text-[11px] font-medium text-white hover:bg-rose-brand-hover"
                    >
                      Delete
                    </button>
                    <button
                      type="button"
                      onClick={() => setConfirmDeleteId(null)}
                      className="rounded-md border border-line bg-surface px-2 py-0.5 text-[11px] text-muted hover:text-ink"
                    >
                      Keep
                    </button>
                  </div>
                </div>
              ) : (
                <button
                  type="button"
                  onClick={() => onSelect(conv.id)}
                  className="w-full text-left px-2.5 py-2 rounded-xl"
                >
                  <div className="flex items-start justify-between gap-2">
                    <span
                      className={cn(
                        "text-[13px] font-medium leading-snug line-clamp-1",
                        isActive ? "text-ink" : "text-ink/90",
                      )}
                    >
                      {conv.title}
                    </span>
                    <span className="shrink-0 font-mono text-[10px] text-subtle mt-0.5">
                      {relativeTime(conv.updated_at)}
                    </span>
                  </div>
                  {conv.last_message_preview && (
                    <p className="mt-0.5 text-[11.5px] text-muted line-clamp-1 pr-10">
                      {conv.last_message_preview}
                    </p>
                  )}
                </button>
              )}

              {!isEditing && !isConfirmingDelete && (
                <div className="absolute right-1.5 bottom-1.5 hidden group-hover:flex items-center gap-0.5 rounded-md bg-surface/95 border border-line p-0.5 shadow-xs">
                  <button
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation();
                      startEdit(conv);
                    }}
                    title="Rename"
                    aria-label={`Rename ${conv.title}`}
                    className="flex size-6 items-center justify-center rounded text-muted hover:bg-well hover:text-ink"
                  >
                    <Pencil className="size-3" />
                  </button>
                  <button
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation();
                      setConfirmDeleteId(conv.id);
                    }}
                    title="Delete"
                    aria-label={`Delete ${conv.title}`}
                    className="flex size-6 items-center justify-center rounded text-muted hover:bg-rose-soft hover:text-rose-brand"
                  >
                    <Trash2 className="size-3" />
                  </button>
                </div>
              )}
            </div>
          );
        })}
      </div>
    </aside>
  );
}
