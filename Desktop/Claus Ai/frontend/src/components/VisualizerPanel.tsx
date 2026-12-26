import { useEffect, useState, type ReactNode } from "react";
import { RotateCcw } from "lucide-react";
import { PlotReveal, usePlotPhase } from "@/components/plot-reveal";
import { cn } from "@/lib/cn";
import type { MetricsResponse } from "@/types/api";

interface VisualizerPanelProps {
  metrics: MetricsResponse | null;
  onRefresh: () => Promise<void>;
}

const NUMBER = /\d[\d,]*(?:\.\d+)?/g;

function useFigure() {
  const sketch = usePlotPhase() === "sketch";
  return (real: string) =>
    sketch
      ? real.replace(NUMBER, (n) => (n.includes(".") ? `0.${"0".repeat(n.split(".")[1].length)}` : "0"))
      : real;
}

function Staggered({ delay, layer, children }: { delay: number; layer: number; children: ReactNode }) {
  const [started, setStarted] = useState(delay === 0);
  useEffect(() => {
    if (started) return;
    const t = setTimeout(() => setStarted(true), delay);
    return () => clearTimeout(t);
  }, [delay, started]);

  return started ? (
    <div className="relative w-full" style={{ zIndex: layer }}>
      <PlotReveal annotate={false} morph ready className="w-full">
        {children}
      </PlotReveal>
    </div>
  ) : (
    <div className="invisible w-full">{children}</div>
  );
}

function Card({ children, className }: { children: ReactNode; className?: string }) {
  return (
    <article
      data-plot-frame
      className={cn(
        "flex flex-col rounded-xl border border-line bg-card p-5 shadow-[0_2px_8px_rgb(2_6_23/0.05)]",
        className,
      )}
    >
      {children}
    </article>
  );
}

function HeroTrend({ metrics }: { metrics: MetricsResponse }) {
  const sketch = usePlotPhase() === "sketch";
  const figure = useFigure();
  const points =
    metrics.daily_messages.length > 0
      ? metrics.daily_messages
      : [
          { day: "Day 1", count: 0 },
          { day: "Day 2", count: 0 },
          { day: "Day 3", count: 0 },
          { day: "Day 4", count: 0 },
        ];
  const counts = points.map((p) => p.count);
  const max = Math.max(1, ...counts);
  const avg = counts.reduce((a, b) => a + b, 0) / counts.length;
  const W = 680;
  const H = 130;

  const ys = sketch ? counts.map(() => avg) : counts;
  const step = ys.length > 1 ? W / (ys.length - 1) : W;
  const d = ys.reduce((acc, y, i) => {
    const px = i * step;
    const py = H - (y / max) * (H - 18) - 8;
    if (i === 0) return `M${px} ${py}`;
    const prevY = H - (ys[i - 1] / max) * (H - 18) - 8;
    const mid = px - step / 2;
    return `${acc} C${mid} ${prevY} ${mid} ${py} ${px} ${py}`;
  }, "");

  return (
    <Card>
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <h3 className="flex items-center gap-1.5 text-[16px] font-semibold text-ink">
            <span data-plot="title">Message activity</span>
          </h3>
          <p className="mt-1 text-[13px] text-mid">
            <span data-plot="">Live local SQLite history across recent days</span>
          </p>
        </div>
        <div className="text-right">
          <p className="flex items-center justify-end gap-2">
            <span data-plot="metric" className="text-[28px] leading-8 font-bold tracking-[-0.02em] tabular-nums">
              {figure(String(metrics.messages))}
            </span>
            <span data-plot="chip" className="rounded-md bg-blue-1 px-2 py-0.5 font-mono text-[11px] font-semibold text-blue-5">
              {metrics.gemini_configured ? "Gemini ready" : "Local mode"}
            </span>
          </p>
          <p data-plot="sub" className="mt-1 text-[12px] text-mid tabular-nums">
            {figure(`${metrics.conversations} threads · ${metrics.actions_total} actions`)}
          </p>
        </div>
      </div>

      <svg
        data-plot="trend"
        data-plot-kind="box"
        viewBox={`0 0 ${W} ${H}`}
        className="mt-5 w-full h-[130px] overflow-visible"
        preserveAspectRatio="none"
      >
        <defs>
          <linearGradient id="claus-trend-fill" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0" stopColor="var(--blue-4)" stopOpacity=".18" />
            <stop offset="1" stopColor="var(--blue-4)" stopOpacity="0" />
          </linearGradient>
        </defs>
        {[0.25, 0.5, 0.75].map((f) => (
          <line key={f} x1="0" x2={W} y1={H * f} y2={H * f} stroke="var(--line)" />
        ))}
        <path d={`${d} V${H} H0 Z`} fill="url(#claus-trend-fill)" />
        <path d={d} fill="none" stroke="var(--blue-4)" strokeWidth="2.2" />
      </svg>
      <div className="mt-2 flex justify-between font-mono text-[11px] text-mid">
        {points.map((p) => (
          <span key={p.day}>{p.day.slice(5) || p.day}</span>
        ))}
      </div>
    </Card>
  );
}

function ProductivityTile({ metrics }: { metrics: MetricsResponse }) {
  const sketch = usePlotPhase() === "sketch";
  const figure = useFigure();
  const rows = [
    { label: "Notes", count: metrics.notes_count, fill: "bg-blue-5" },
    { label: "Reminders", count: metrics.reminders_count, fill: "bg-blue-4" },
    { label: "Active timers", count: metrics.active_timers, fill: "bg-blue-3" },
    { label: "Learned examples", count: metrics.learning_examples, fill: "bg-blue-2" },
  ];
  const max = Math.max(1, ...rows.map((r) => r.count));

  return (
    <Card className="h-[260px]">
      <h3 className="text-[15px] font-semibold text-ink">
        <span data-plot="title">Local workspace</span>
      </h3>
      <p className="mt-3 text-[28px] font-bold tracking-[-0.02em] tabular-nums">
        <span data-plot="metric">
          {figure(String(metrics.notes_count + metrics.reminders_count + metrics.active_timers))}
        </span>
      </p>
      <p data-plot="sub" className="text-[12px] text-mid">
        Active notes, reminders &amp; timers
      </p>

      <div data-plot="bars" className="mt-auto space-y-2.5">
        {rows.map((r) => (
          <div key={r.label} className="space-y-1">
            <div className="flex justify-between text-[12px]">
              <span data-plot="" className="text-ink/85">{r.label}</span>
              <span data-plot="" className="font-mono text-mid tabular-nums">{figure(String(r.count))}</span>
            </div>
            <div className="h-2 w-full overflow-hidden rounded-full bg-well">
              <div
                className={cn("h-full rounded-full hatch", r.fill)}
                style={{ width: `${sketch ? 45 : Math.max(r.count > 0 ? 10 : 0, (r.count / max) * 100)}%` }}
              />
            </div>
          </div>
        ))}
      </div>
    </Card>
  );
}

function ActionsTile({ metrics }: { metrics: MetricsResponse }) {
  const sketch = usePlotPhase() === "sketch";
  const figure = useFigure();
  const breakdown =
    metrics.action_breakdown.length > 0
      ? metrics.action_breakdown.slice(0, 5)
      : [{ action_type: "No actions yet", count: 0 }];
  const max = Math.max(1, ...breakdown.map((b) => b.count));

  return (
    <Card className="h-[260px]">
      <h3 className="text-[15px] font-semibold text-ink">
        <span data-plot="title">Validated actions</span>
      </h3>
      <p className="mt-3 text-[28px] font-bold tracking-[-0.02em] tabular-nums">
        <span data-plot="metric">{figure(String(metrics.actions_total))}</span>
      </p>
      <p data-plot="sub" className="text-[12px] text-mid">
        Allowlisted macOS &amp; local executions
      </p>

      <div data-plot="columns" className="mt-auto flex h-[110px] items-end gap-2">
        {breakdown.map((b, i) => (
          <div key={b.action_type} className="flex h-full flex-1 flex-col justify-end gap-1">
            <div className="flex h-full items-end rounded-lg bg-well overflow-hidden">
              <div
                className={cn("w-full rounded-lg hatch", i === 0 ? "bg-blue-5" : i === 1 ? "bg-blue-4" : "bg-blue-2")}
                style={{ height: `${sketch ? 50 : Math.max(b.count > 0 ? 14 : 6, (b.count / max) * 100)}%` }}
              />
            </div>
            <span className="truncate text-center font-mono text-[9.5px] text-mid">
              {b.action_type.replace("_", " ")}
            </span>
          </div>
        ))}
      </div>
    </Card>
  );
}

function SystemTile({ metrics }: { metrics: MetricsResponse }) {
  const figure = useFigure();
  const mins = Math.floor(metrics.uptime_seconds / 60);
  const secs = Math.round(metrics.uptime_seconds % 60);

  return (
    <Card className="h-[220px]">
      <h3 className="text-[15px] font-semibold text-ink">
        <span data-plot="title">Backend &amp; directory</span>
      </h3>
      <div className="mt-4 grid grid-cols-2 gap-3">
        <div>
          <p className="text-[11.5px] text-mid">Known sites</p>
          <p data-plot="metric" className="mt-0.5 text-[24px] font-bold tabular-nums">
            {figure(String(metrics.known_sites_count))}
          </p>
        </div>
        <div>
          <p className="text-[11.5px] text-mid">Uptime</p>
          <p data-plot="metric" className="mt-0.5 text-[24px] font-bold tabular-nums">
            {figure(`${mins}m ${secs}s`)}
          </p>
        </div>
        <div>
          <p className="text-[11.5px] text-mid">Intent classes</p>
          <p data-plot="" className="mt-0.5 text-[18px] font-semibold tabular-nums">
            {figure(String(metrics.learning_intents))}
          </p>
        </div>
        <div>
          <p className="text-[11.5px] text-mid">Classifier</p>
          <p data-plot="" className="mt-0.5 text-[14px] font-semibold text-blue-5">
            {metrics.learning_fitted ? "Fitted" : "Training"}
          </p>
        </div>
      </div>
    </Card>
  );
}

export function VisualizerPanel({ metrics, onRefresh }: VisualizerPanelProps) {
  const [run, setRun] = useState(1);

  const replay = async () => {
    await onRefresh();
    setRun((r) => r + 1);
  };

  if (!metrics) {
    return (
      <div className="mx-auto w-full max-w-[820px] px-5 py-12 text-center text-muted text-[14px]">
        Loading live Claus metrics...
      </div>
    );
  }

  return (
    <div className="relative min-h-full bg-paper/70 px-5 py-8">
      <div className="mx-auto w-full max-w-[820px]">
        <div className="flex flex-wrap items-center justify-between gap-3 mb-6">
          <PlotReveal key={`head-${run}`} annotate={false} className="w-fit">
            <div>
              <p className="font-mono text-[11px] uppercase tracking-[0.08em] text-plot">
                Blueprint Telemetry
              </p>
              <h1 data-plot="" className="font-display text-[28px] font-bold tracking-tight text-ink">
                Claus Performance Visualiser
              </h1>
            </div>
          </PlotReveal>
          <PlotReveal key={`badge-${run}`} annotate={false} className="w-fit">
            <span
              data-plot-frame
              className="inline-flex h-8 items-center gap-2 rounded-lg border border-line bg-card px-3 font-mono text-[11.5px] text-mid"
            >
              <span className="size-2 rounded-full bg-plot" />
              Live local data
            </span>
          </PlotReveal>
        </div>

        <div className="flex flex-col gap-4">
          <Staggered key={`trend-${run}`} delay={200} layer={4}>
            <HeroTrend metrics={metrics} />
          </Staggered>
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <Staggered key={`prod-${run}`} delay={950} layer={3}>
              <ProductivityTile metrics={metrics} />
            </Staggered>
            <Staggered key={`act-${run}`} delay={1550} layer={2}>
              <ActionsTile metrics={metrics} />
            </Staggered>
          </div>
          <Staggered key={`sys-${run}`} delay={2100} layer={1}>
            <SystemTile metrics={metrics} />
          </Staggered>
        </div>
      </div>

      {/* Floating Replay button matching the design prompt */}
      <button
        type="button"
        onClick={() => void replay()}
        className="fixed right-6 bottom-6 z-40 flex h-10 items-center gap-2 rounded-full bg-ink px-5 text-[13.5px] font-medium text-paper shadow-[0_2px_8px_rgb(2_6_23/0.12),0_16px_40px_-12px_rgb(2_6_23/0.3)] transition-transform hover:scale-105 active:scale-95"
      >
        <RotateCcw className="size-4" />
        Replay
      </button>
    </div>
  );
}
