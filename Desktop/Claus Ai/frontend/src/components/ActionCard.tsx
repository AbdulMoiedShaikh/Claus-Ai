import {
  AlertTriangle,
  AppWindow,
  Bell,
  Brain,
  CheckCircle2,
  Clock,
  FileText,
  Globe,
  Music,
  Power,
  StickyNote,
  Timer,
  XCircle,
} from "lucide-react";
import { cn } from "@/lib/cn";
import type { ActionCard as ActionCardType } from "@/types/api";

interface ActionCardProps {
  action: ActionCardType;
  badgeNumber?: number;
  highlighted?: boolean;
  onSelect?: () => void;
  onRequestConfirm?: (action: ActionCardType) => void;
}

const ACTION_ICON_MAP: Record<string, typeof Globe> = {
  open_app: AppWindow,
  close_app: AppWindow,
  open_file: FileText,
  close_file: FileText,
  open_website: Globe,
  close_website: Globe,
  play_music: Music,
  get_time: Clock,
  add_note: StickyNote,
  list_notes: StickyNote,
  set_timer: Timer,
  add_reminder: Bell,
  list_reminders: Bell,
  learn_example: Brain,
  shutdown_mac: Power,
};

export function ActionCard({
  action,
  badgeNumber,
  highlighted = false,
  onSelect,
  onRequestConfirm,
}: ActionCardProps) {
  const Icon = ACTION_ICON_MAP[action.action_type] || CheckCircle2;
  const domain =
    typeof action.metadata?.domain === "string" ? action.metadata.domain : null;
  const url = typeof action.metadata?.url === "string" ? action.metadata.url : null;

  const isConfirm = action.status === "requires_confirmation";
  const isFailed = action.status === "failed";
  const isCancelled = action.status === "cancelled";

  return (
    <div
      onClick={onSelect}
      className={cn(
        "rounded-2xl border p-4 transition-all",
        highlighted || isConfirm
          ? "bg-rose-soft border-rose-border shadow-[0_2px_10px_-4px_rgb(225_29_72/0.12)]"
          : "bg-surface border-line shadow-[0_1px_4px_rgb(20_22_27/0.04)]",
        onSelect && "cursor-pointer hover:border-rose-border",
      )}
    >
      <div className="flex items-start justify-between gap-3">
        <div className="flex items-start gap-3 min-w-0">
          <div
            className={cn(
              "mt-0.5 flex size-9 shrink-0 items-center justify-center rounded-xl border",
              highlighted || isConfirm || isFailed
                ? "border-rose-border bg-surface text-rose-brand"
                : "border-line bg-canvas text-ink",
            )}
          >
            <Icon className="size-4" strokeWidth={2} />
          </div>
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2">
              <h4 className="font-display text-[14px] font-semibold text-ink">{action.title}</h4>
              <span
                className={cn(
                  "rounded-full px-2 py-0.5 font-mono text-[10px] font-medium",
                  isConfirm
                    ? "bg-rose-brand text-white"
                    : isFailed
                      ? "bg-rose-soft text-rose-brand border border-rose-border"
                      : isCancelled
                        ? "bg-well text-muted"
                        : "bg-well text-ink",
                )}
              >
                {action.status.replace("_", " ")}
              </span>
            </div>
            <p className="mt-0.5 text-[12.5px] text-muted">{action.summary}</p>
            {domain && (
              <p className="mt-1 font-mono text-[11px] text-muted truncate">
                {url ? (
                  <a
                    href={url}
                    target="_blank"
                    rel="noopener noreferrer"
                    onClick={(e) => e.stopPropagation()}
                    className="hover:text-rose-brand underline decoration-line underline-offset-2"
                  >
                    {domain}
                  </a>
                ) : (
                  domain
                )}
              </p>
            )}
          </div>
        </div>

        {badgeNumber !== undefined && (
          <span
            className={cn(
              "flex size-6 shrink-0 items-center justify-center rounded-full font-mono text-[11px] font-semibold",
              highlighted || isConfirm
                ? "bg-rose-brand text-white"
                : "bg-well text-muted",
            )}
          >
            {badgeNumber}
          </span>
        )}
      </div>

      <div className="mt-3 flex items-start gap-2 rounded-xl border border-line/70 bg-surface/80 px-3 py-2 text-[12.5px] text-ink/90">
        {isConfirm ? (
          <AlertTriangle className="size-4 shrink-0 text-rose-brand mt-0.5" />
        ) : isFailed || isCancelled ? (
          <XCircle className="size-4 shrink-0 text-rose-brand mt-0.5" />
        ) : (
          <CheckCircle2 className="size-4 shrink-0 text-muted mt-0.5" />
        )}
        <p className="whitespace-pre-wrap leading-relaxed">{action.result_message}</p>
      </div>

      {isConfirm && action.confirmation_token && onRequestConfirm && (
        <div className="mt-3 flex items-center justify-end gap-2">
          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              onRequestConfirm(action);
            }}
            className="flex h-8 items-center gap-1.5 rounded-full bg-rose-brand px-4 text-[12px] font-medium text-white shadow-xs transition-colors hover:bg-rose-brand-hover"
          >
            <Power className="size-3.5" />
            Review & Confirm Shutdown
          </button>
        </div>
      )}
    </div>
  );
}
