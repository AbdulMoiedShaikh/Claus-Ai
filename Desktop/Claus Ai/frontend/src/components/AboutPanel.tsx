import { Info, Lock, ShieldCheck, Sparkles, Terminal } from "lucide-react";
import type { HealthResponse } from "@/types/api";

interface AboutPanelProps {
  health: HealthResponse | null;
}

export function AboutPanel({ health }: AboutPanelProps) {
  return (
    <div className="mx-auto w-full max-w-[760px] px-5 py-8 space-y-6">
      <div className="flex items-center gap-4">
        <div className="flex size-16 items-center justify-center rounded-2xl border border-line bg-surface p-2 shadow-xs overflow-hidden">
          <img
            src="/claus-logo.png"
            alt="Claus AI logo"
            className="h-full w-full object-contain"
          />
        </div>
        <div>
          <div className="flex items-center gap-2">
            <h1 className="font-display text-[28px] font-bold tracking-tight text-ink">
              Claus AI
            </h1>
            <span className="rounded-full bg-rose-soft border border-rose-border px-2.5 py-0.5 font-mono text-[11px] font-semibold text-rose-brand">
              v{health?.version || "0.1.0"}
            </span>
          </div>
          <p className="text-[14px] text-muted">
            macOS desktop AI assistant powered by FastAPI, Gemini, scikit-learn, and React.
          </p>
        </div>
      </div>

      <section className="rounded-2xl border border-line bg-surface p-5 space-y-3">
        <h2 className="font-display text-[15px] font-semibold text-ink flex items-center gap-2">
          <ShieldCheck className="size-4 text-rose-brand" />
          macOS Permissions Guide
        </h2>
        <p className="text-[13px] text-muted leading-relaxed">
          Claus requests permissions only when you run a feature that needs them. If macOS denies
          access, the app continues working and reports an actionable error.
        </p>
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 text-[12.5px]">
          <div className="rounded-xl border border-line bg-canvas p-3">
            <p className="font-semibold text-ink">Microphone</p>
            <p className="mt-1 text-muted">
              System Settings → Privacy &amp; Security → Microphone. Used only when you click the
              mic button.
            </p>
          </div>
          <div className="rounded-xl border border-line bg-canvas p-3">
            <p className="font-semibold text-ink">Automation</p>
            <p className="mt-1 text-muted">
              Needed for System Events (closing apps, confirmed shutdown) and Safari/Chrome tab
              closing.
            </p>
          </div>
          <div className="rounded-xl border border-line bg-canvas p-3">
            <p className="font-semibold text-ink">Accessibility</p>
            <p className="mt-1 text-muted">
              Needed only for closing specific open file windows via their window close button.
            </p>
          </div>
        </div>
      </section>

      <section className="rounded-2xl border border-line bg-surface p-5 space-y-3">
        <h2 className="font-display text-[15px] font-semibold text-ink flex items-center gap-2">
          <Lock className="size-4 text-rose-brand" />
          Local Data Storage
        </h2>
        <p className="text-[13px] text-muted leading-relaxed">
          All conversations, notes, reminders, preferences, and intent-learning databases are stored
          locally under{" "}
          <code className="font-mono text-[12px] text-ink">
            {health?.data_dir || "~/Library/Application Support/Claus"}
          </code>
          . Original databases in <code className="font-mono text-[12px]">data/</code> are never
          overwritten or deleted.
        </p>
      </section>

      <section className="rounded-2xl border border-line bg-surface p-5 space-y-3">
        <h2 className="font-display text-[15px] font-semibold text-ink flex items-center gap-2">
          <Terminal className="size-4 text-rose-brand" />
          Supported Local Commands
        </h2>
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 font-mono text-[11.5px]">
          {[
            "open Safari",
            "close app Slack",
            "open website GitHub",
            "close website YouTube",
            "open file report.pdf",
            "close file report.pdf",
            "play lo-fi beats",
            "note Buy milk",
            "show notes",
            "set timer 5 minutes",
            "remind me in 10 minutes to stretch",
            "show reminders",
            "the time",
            "learn launch arc as open_app",
            "shutdown mac (confirmed)",
          ].map((cmd) => (
            <div key={cmd} className="rounded-lg border border-line bg-canvas px-3 py-1.5 text-ink">
              {cmd}
            </div>
          ))}
        </div>
      </section>

      <p className="flex items-center gap-1.5 text-[12px] text-subtle">
        <Sparkles className="size-3.5 text-rose-brand" />
        <Info className="size-3.5 hidden" />
        Built to preserve and elevate your existing Claus AI Python modules.
      </p>
    </div>
  );
}
