import { useState } from "react";
import { CheckCircle2, Play, Square, Timer, Trash2 } from "lucide-react";
import { cn } from "@/lib/cn";
import type { TimerItem } from "@/types/api";

interface TimersPanelProps {
  timers: TimerItem[];
  onCreate: (payload: { label: string; duration_text: string }) => Promise<void>;
  onCancel: (id: string) => Promise<void>;
  onDismiss: (id: string) => Promise<void>;
  error?: string | null;
}

const PRESETS = [
  { label: "1 min", text: "1 minute" },
  { label: "5 min", text: "5 minutes" },
  { label: "15 min", text: "15 minutes" },
  { label: "25 min", text: "25 minutes" },
];

function formatCountdown(seconds: number): string {
  const total = Math.max(0, Math.round(seconds));
  const h = Math.floor(total / 3600);
  const m = Math.floor((total % 3600) / 60);
  const s = total % 60;
  if (h > 0) return `${h}:${String(m).padStart(2, "0")}:${String(s).padStart(2, "0")}`;
  return `${String(m).padStart(2, "0")}:${String(s).padStart(2, "0")}`;
}

export function TimersPanel({ timers, onCreate, onCancel, onDismiss, error }: TimersPanelProps) {
  const [label, setLabel] = useState("Focus");
  const [durationText, setDurationText] = useState("5 minutes");
  const [busy, setBusy] = useState(false);

  const start = async (e?: React.FormEvent, customText?: string, customLabel?: string) => {
    e?.preventDefault();
    const target = (customText ?? durationText).trim();
    if (!target || busy) return;
    setBusy(true);
    try {
      await onCreate({ label: (customLabel ?? label).trim() || "Timer", duration_text: target });
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="mx-auto w-full max-w-[760px] px-5 py-8">
      <div className="flex items-center gap-2 text-rose-brand font-display text-[11px] font-semibold uppercase tracking-[0.08em]">
        <Timer className="size-3.5" />
        <span>Countdown</span>
      </div>
      <h1 className="mt-1 font-display text-[30px] font-bold tracking-tight text-ink">
        Timers
      </h1>
      <p className="mt-1 text-[14px] text-muted">
        Start one or more timers with live remaining time and native completion notifications.
      </p>

      {error && (
        <div className="mt-4 rounded-xl border border-rose-border bg-rose-soft px-4 py-2.5 text-[13px] text-rose-brand">
          {error}
        </div>
      )}

      <form
        onSubmit={(e) => void start(e)}
        className="mt-6 rounded-2xl border border-line bg-surface p-4 shadow-[0_2px_10px_-6px_rgb(20_22_27/0.08)]"
      >
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <input
            type="text"
            value={label}
            onChange={(e) => setLabel(e.target.value)}
            placeholder="Label (e.g. Tea, Stretch)"
            aria-label="Timer label"
            className="h-10 rounded-xl border border-line bg-canvas px-3.5 text-[14px] text-ink focus:border-rose-brand focus:bg-surface focus:outline-none"
          />
          <input
            type="text"
            value={durationText}
            onChange={(e) => setDurationText(e.target.value)}
            placeholder="e.g. 10 seconds, 5 minutes, 1 hour"
            aria-label="Timer duration"
            className="h-10 rounded-xl border border-line bg-canvas px-3.5 font-mono text-[13px] text-ink focus:border-rose-brand focus:bg-surface focus:outline-none"
          />
        </div>
        <div className="mt-3 flex flex-wrap items-center justify-between gap-2">
          <div className="flex flex-wrap gap-1.5">
            {PRESETS.map((p) => (
              <button
                key={p.label}
                type="button"
                onClick={() => void start(undefined, p.text, label || p.label)}
                className="rounded-full border border-line bg-canvas px-3 py-1 font-mono text-[11.5px] text-ink transition-colors hover:border-rose-border hover:bg-rose-soft hover:text-rose-brand"
              >
                {p.label}
              </button>
            ))}
          </div>
          <button
            type="submit"
            disabled={!durationText.trim() || busy}
            className="flex h-9 items-center gap-1.5 rounded-full bg-rose-brand px-4 text-[12.5px] font-medium text-white hover:bg-rose-brand-hover disabled:opacity-45"
          >
            <Play className="size-3.5 fill-current" />
            Start Timer
          </button>
        </div>
      </form>

      <div className="mt-6 space-y-3">
        {timers.length === 0 ? (
          <div className="rounded-2xl border border-dashed border-line bg-surface/60 px-6 py-10 text-center">
            <Timer className="mx-auto size-6 text-subtle" />
            <p className="mt-2 text-[14px] font-medium text-ink">No active timers</p>
            <p className="mt-1 text-[12.5px] text-muted">
              Choose a quick preset above or say <code className="font-mono text-rose-brand">set timer 5 minutes</code>.
            </p>
          </div>
        ) : (
          timers.map((t) => {
            const pct =
              t.duration_seconds > 0
                ? Math.min(100, Math.max(0, ((t.duration_seconds - t.remaining_seconds) / t.duration_seconds) * 100))
                : 100;
            return (
              <div
                key={t.id}
                className={cn(
                  "rounded-2xl border p-4",
                  t.status === "completed"
                    ? "border-rose-border bg-rose-soft"
                    : "border-line bg-surface",
                )}
              >
                <div className="flex items-center justify-between gap-4">
                  <div className="min-w-0">
                    <div className="flex items-center gap-2">
                      <span className="font-display text-[15px] font-semibold text-ink">
                        {t.label}
                      </span>
                      <span
                        className={cn(
                          "rounded-full px-2 py-0.5 font-mono text-[10px] font-medium",
                          t.status === "running"
                            ? "bg-rose-soft text-rose-brand border border-rose-border"
                            : t.status === "completed"
                              ? "bg-rose-brand text-white"
                              : "bg-well text-muted",
                        )}
                      >
                        {t.status}
                      </span>
                    </div>
                    <p className="mt-0.5 font-mono text-[11px] text-muted">
                      Duration: {formatCountdown(t.duration_seconds)}
                    </p>
                  </div>
                  <div className="flex items-center gap-3">
                    <span className="font-mono text-[26px] font-semibold tracking-tight text-ink tabular-nums">
                      {t.status === "completed" ? (
                        <span className="flex items-center gap-1.5 text-[15px] text-rose-brand">
                          <CheckCircle2 className="size-5" /> Done
                        </span>
                      ) : (
                        formatCountdown(t.remaining_seconds)
                      )}
                    </span>
                    {t.status === "running" ? (
                      <button
                        type="button"
                        onClick={() => void onCancel(t.id)}
                        aria-label="Cancel timer"
                        title="Cancel timer"
                        className="flex size-8 items-center justify-center rounded-lg border border-line bg-canvas text-ink hover:border-rose-border hover:bg-rose-soft hover:text-rose-brand"
                      >
                        <Square className="size-3.5 fill-current" />
                      </button>
                    ) : (
                      <button
                        type="button"
                        onClick={() => void onDismiss(t.id)}
                        aria-label="Dismiss timer"
                        title="Dismiss timer"
                        className="flex size-8 items-center justify-center rounded-lg text-muted hover:bg-well hover:text-ink"
                      >
                        <Trash2 className="size-4" />
                      </button>
                    )}
                  </div>
                </div>
                <div className="mt-3 h-1.5 w-full overflow-hidden rounded-full bg-well">
                  <div
                    className="h-full rounded-full bg-rose-brand transition-all duration-500"
                    style={{ width: `${t.status === "completed" ? 100 : pct}%` }}
                  />
                </div>
              </div>
            );
          })
        )}
      </div>
    </div>
  );
}
