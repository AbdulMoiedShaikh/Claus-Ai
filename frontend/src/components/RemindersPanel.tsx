import { useState } from "react";
import { Bell, CalendarClock, Plus, Trash2 } from "lucide-react";
import type { NotificationItem, ReminderItem } from "@/types/api";

interface RemindersPanelProps {
  reminders: ReminderItem[];
  notifications: NotificationItem[];
  onCreate: (text: string, dueAtIso: string) => Promise<void>;
  onDelete: (id: string) => Promise<void>;
  onMarkAllRead: () => Promise<void>;
  error?: string | null;
}

function defaultDueInput(): string {
  const d = new Date(Date.now() + 30 * 60 * 1000);
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

export function RemindersPanel({
  reminders,
  notifications,
  onCreate,
  onDelete,
  onMarkAllRead,
  error,
}: RemindersPanelProps) {
  const [text, setText] = useState("");
  const [dueAt, setDueAt] = useState(defaultDueInput);
  const [saving, setSaving] = useState(false);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!text.trim() || !dueAt || saving) return;
    setSaving(true);
    try {
      await onCreate(text.trim(), new Date(dueAt).toISOString());
      setText("");
      setDueAt(defaultDueInput());
    } finally {
      setSaving(false);
    }
  };

  const reminderNotifs = notifications.filter((n) => n.kind === "reminder" || n.kind === "timer");

  return (
    <div className="mx-auto w-full max-w-[760px] px-5 py-8">
      <div className="flex items-center gap-2 text-rose-brand font-display text-[11px] font-semibold uppercase tracking-[0.08em]">
        <Bell className="size-3.5" />
        <span>Scheduler</span>
      </div>
      <h1 className="mt-1 font-display text-[30px] font-bold tracking-tight text-ink">
        Reminders
      </h1>
      <p className="mt-1 text-[14px] text-muted">
        Claus watches pending reminders in the background and fires a native macOS notification
        when due.
      </p>

      {error && (
        <div className="mt-4 rounded-xl border border-rose-border bg-rose-soft px-4 py-2.5 text-[13px] text-rose-brand">
          {error}
        </div>
      )}

      <form
        onSubmit={(e) => void handleSubmit(e)}
        className="mt-6 rounded-2xl border border-line bg-surface p-4 shadow-[0_2px_10px_-6px_rgb(20_22_27/0.08)] space-y-3"
      >
        <input
          type="text"
          value={text}
          onChange={(e) => setText(e.target.value)}
          placeholder="What should Claus remind you about?"
          aria-label="Reminder text"
          className="h-10 w-full rounded-xl border border-line bg-canvas px-3.5 text-[14px] text-ink placeholder:text-subtle focus:border-rose-brand focus:bg-surface focus:outline-none"
        />
        <div className="flex flex-wrap items-center justify-between gap-3">
          <label className="flex items-center gap-2 text-[12.5px] text-muted">
            <CalendarClock className="size-4" />
            <input
              type="datetime-local"
              value={dueAt}
              onChange={(e) => setDueAt(e.target.value)}
              className="h-9 rounded-lg border border-line bg-canvas px-2.5 font-mono text-[12px] text-ink focus:border-rose-brand focus:outline-none"
            />
          </label>
          <button
            type="submit"
            disabled={!text.trim() || !dueAt || saving}
            className="flex h-9 items-center gap-1.5 rounded-full bg-rose-brand px-4 text-[12.5px] font-medium text-white hover:bg-rose-brand-hover disabled:opacity-45"
          >
            <Plus className="size-3.5" />
            {saving ? "Scheduling..." : "Add Reminder"}
          </button>
        </div>
      </form>

      <h2 className="mt-8 mb-3 font-display text-[13px] font-semibold uppercase tracking-[0.06em] text-muted">
        Pending ({reminders.length})
      </h2>
      <div className="space-y-2.5">
        {reminders.length === 0 ? (
          <div className="rounded-2xl border border-dashed border-line bg-surface/60 px-6 py-8 text-center">
            <p className="text-[13.5px] font-medium text-ink">All caught up</p>
            <p className="mt-1 text-[12.5px] text-muted">
              Type <code className="font-mono text-rose-brand">remind me in 10 minutes to stretch</code>{" "}
              in chat or add one above.
            </p>
          </div>
        ) : (
          reminders.map((r) => (
            <div
              key={r.id}
              className="flex items-center justify-between gap-4 rounded-2xl border border-line bg-surface px-4 py-3.5"
            >
              <div className="min-w-0">
                <p className="text-[14px] font-medium text-ink">{r.text}</p>
                <p className="mt-0.5 font-mono text-[11.5px] text-rose-brand">
                  Due {new Date(r.due_at).toLocaleString()}
                </p>
              </div>
              <button
                type="button"
                onClick={() => void onDelete(r.id)}
                aria-label="Delete reminder"
                className="flex size-8 items-center justify-center rounded-lg text-muted hover:bg-rose-soft hover:text-rose-brand"
              >
                <Trash2 className="size-4" />
              </button>
            </div>
          ))
        )}
      </div>

      {reminderNotifs.length > 0 && (
        <div className="mt-8">
          <div className="flex items-center justify-between mb-3">
            <h2 className="font-display text-[13px] font-semibold uppercase tracking-[0.06em] text-muted">
              Recent Alerts
            </h2>
            <button
              type="button"
              onClick={() => void onMarkAllRead()}
              className="text-[12px] font-medium text-rose-brand hover:text-rose-brand-hover"
            >
              Mark all read
            </button>
          </div>
          <div className="space-y-2">
            {reminderNotifs.slice(0, 8).map((n) => (
              <div
                key={n.id}
                className={`rounded-xl border px-3.5 py-2.5 text-[13px] ${
                  n.read ? "border-line bg-surface text-muted" : "border-rose-border bg-rose-soft text-ink"
                }`}
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="font-medium">{n.title}</span>
                  <span className="font-mono text-[10.5px] text-subtle">
                    {new Date(n.created_at).toLocaleTimeString()}
                  </span>
                </div>
                <p className="mt-0.5 text-[12.5px]">{n.message}</p>
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}
