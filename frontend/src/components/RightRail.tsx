import { Bell, CheckCircle2, Globe, Timer, Zap } from "lucide-react";
import { cn } from "@/lib/cn";
import type { ActionCard, ReminderItem, TimerItem } from "@/types/api";

interface RightRailProps {
  actions: ActionCard[];
  activeActionId: string | null;
  onSelectAction: (id: string) => void;
  timers: TimerItem[];
  reminders: ReminderItem[];
  onOpenSection: (section: "timers" | "reminders" | "sites") => void;
  onRequestConfirm?: (action: ActionCard) => void;
}

function formatSeconds(sec: number): string {
  const s = Math.max(0, Math.round(sec));
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const r = s % 60;
  if (h > 0) return `${h}:${String(m).padStart(2, "0")}:${String(r).padStart(2, "0")}`;
  return `${m}:${String(r).padStart(2, "0")}`;
}

export function RightRail({
  actions,
  activeActionId,
  onSelectAction,
  timers,
  reminders,
  onOpenSection,
  onRequestConfirm,
}: RightRailProps) {
  const runningTimers = timers.filter((t) => t.status === "running");

  return (
    <aside
      aria-label="Context and actions"
      className="hidden lg:flex w-[320px] shrink-0 flex-col border-l border-line bg-canvas/60 h-full overflow-y-auto px-4 py-5"
    >
      {/* Active thread Actions / Sources list */}
      <div className="flex items-center justify-between mb-3">
        <h2 className="font-display text-[14px] font-semibold text-ink flex items-center gap-2">
          <span>Actions &amp; Context</span>
          <span className="font-mono text-[12px] font-medium text-muted">
            {actions.length}
          </span>
        </h2>
        <Zap className="size-3.5 text-rose-brand" />
      </div>

      {actions.length === 0 ? (
        <div className="rounded-2xl border border-line bg-surface p-4 text-[12.5px] text-muted leading-relaxed">
          <p className="font-medium text-ink">No actions in this thread yet</p>
          <p className="mt-1">
            When you open apps, sites, notes, timers, reminders, or music, validated action cards
            will appear here with numbered references.
          </p>
        </div>
      ) : (
        <div className="space-y-2.5">
          {actions.slice(0, 8).map((action, index) => {
            const isSelected = action.id === activeActionId || (activeActionId === null && index === 0);
            const domain =
              typeof action.metadata?.domain === "string" ? action.metadata.domain : action.action_type;
            return (
              <button
                key={action.id}
                type="button"
                onClick={() => {
                  onSelectAction(action.id);
                  if (action.status === "requires_confirmation" && onRequestConfirm) {
                    onRequestConfirm(action);
                  }
                }}
                className={cn(
                  "w-full text-left rounded-2xl border p-3.5 transition-all",
                  isSelected
                    ? "bg-rose-soft border-rose-border"
                    : "bg-surface border-line hover:border-rose-border/70",
                )}
              >
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <div className="flex items-center gap-1.5">
                      <CheckCircle2
                        className={cn(
                          "size-3.5 shrink-0",
                          isSelected ? "text-rose-brand" : "text-subtle",
                        )}
                      />
                      <span className="truncate text-[13px] font-semibold text-ink">
                        {action.title}
                      </span>
                    </div>
                    <p className="mt-0.5 font-mono text-[10.5px] text-muted truncate">
                      {domain}
                    </p>
                  </div>
                  <span
                    className={cn(
                      "flex size-5 shrink-0 items-center justify-center rounded-full font-mono text-[10px] font-semibold",
                      isSelected ? "bg-rose-brand text-white" : "bg-well text-muted",
                    )}
                  >
                    {index + 1}
                  </span>
                </div>
                <p className="mt-2 text-[12px] leading-snug text-ink/80 line-clamp-2">
                  {action.result_message}
                </p>
              </button>
            );
          })}
        </div>
      )}

      {/* Live Timers section */}
      <div className="mt-6 pt-5 border-t border-line">
        <div className="flex items-center justify-between mb-2.5">
          <h3 className="font-display text-[13px] font-semibold text-ink flex items-center gap-1.5">
            <Timer className="size-3.5 text-muted" />
            Active Timers
            <span className="font-mono text-[11px] text-muted">{runningTimers.length}</span>
          </h3>
          <button
            type="button"
            onClick={() => onOpenSection("timers")}
            className="text-[11.5px] font-medium text-rose-brand hover:text-rose-brand-hover"
          >
            Manage
          </button>
        </div>
        {runningTimers.length === 0 ? (
          <p className="text-[12px] text-subtle">No running timers.</p>
        ) : (
          <div className="space-y-2">
            {runningTimers.slice(0, 3).map((t) => (
              <div
                key={t.id}
                className="flex items-center justify-between rounded-xl border border-line bg-surface px-3 py-2"
              >
                <span className="text-[12.5px] font-medium text-ink truncate">{t.label}</span>
                <span className="font-mono text-[12.5px] font-semibold text-rose-brand tabular-nums">
                  {formatSeconds(t.remaining_seconds)}
                </span>
              </div>
            ))}
          </div>
        )}
      </div>

      {/* Pending Reminders */}
      <div className="mt-5 pt-5 border-t border-line">
        <div className="flex items-center justify-between mb-2.5">
          <h3 className="font-display text-[13px] font-semibold text-ink flex items-center gap-1.5">
            <Bell className="size-3.5 text-muted" />
            Reminders
            <span className="font-mono text-[11px] text-muted">{reminders.length}</span>
          </h3>
          <button
            type="button"
            onClick={() => onOpenSection("reminders")}
            className="text-[11.5px] font-medium text-rose-brand hover:text-rose-brand-hover"
          >
            View all
          </button>
        </div>
        {reminders.length === 0 ? (
          <p className="text-[12px] text-subtle">No pending reminders.</p>
        ) : (
          <div className="space-y-2">
            {reminders.slice(0, 3).map((r) => (
              <div
                key={r.id}
                className="rounded-xl border border-line bg-surface px-3 py-2"
              >
                <p className="text-[12.5px] font-medium text-ink line-clamp-1">{r.text}</p>
                <p className="mt-0.5 font-mono text-[10.5px] text-muted">
                  {new Date(r.due_at).toLocaleString(undefined, {
                    month: "short",
                    day: "numeric",
                    hour: "numeric",
                    minute: "2-digit",
                  })}
                </p>
              </div>
            ))}
          </div>
        )}
      </div>

      {/* Quick shortcut to known sites */}
      <button
        type="button"
        onClick={() => onOpenSection("sites")}
        className="mt-6 flex w-full items-center justify-center gap-2 rounded-xl border border-line bg-surface px-3 py-2.5 text-[12.5px] font-medium text-ink transition-colors hover:border-rose-border hover:bg-rose-soft hover:text-rose-brand"
      >
        <Globe className="size-3.5" />
        Browse known websites
      </button>
    </aside>
  );
}
