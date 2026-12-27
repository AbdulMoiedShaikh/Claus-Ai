import { useState } from "react";
import { Brain, Database, Plus, RefreshCw, Sparkles, Trash2 } from "lucide-react";
import type { LearningExample, LearningPrediction, LearningStats } from "@/types/api";

interface LearningPanelProps {
  stats: LearningStats | null;
  examples: LearningExample[];
  onAdd: (text: string, intent: string) => Promise<void>;
  onDelete: (id: number) => Promise<void>;
  onPredict: (text: string) => Promise<LearningPrediction>;
  onRetrain: () => Promise<void>;
  onImportLegacy: () => Promise<void>;
  error?: string | null;
}

export function LearningPanel({
  stats,
  examples,
  onAdd,
  onDelete,
  onPredict,
  onRetrain,
  onImportLegacy,
  error,
}: LearningPanelProps) {
  const [text, setText] = useState("");
  const [intent, setIntent] = useState("");
  const [probe, setProbe] = useState("");
  const [prediction, setPrediction] = useState<LearningPrediction | null>(null);
  const [busy, setBusy] = useState(false);

  const handleAdd = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!text.trim() || !intent.trim() || busy) return;
    setBusy(true);
    try {
      await onAdd(text.trim(), intent.trim());
      setText("");
      setIntent("");
    } finally {
      setBusy(false);
    }
  };

  const handleTest = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!probe.trim()) return;
    const res = await onPredict(probe.trim());
    setPrediction(res);
  };

  return (
    <div className="mx-auto w-full max-w-[760px] px-5 py-8">
      <div className="flex items-center gap-2 text-rose-brand font-display text-[11px] font-semibold uppercase tracking-[0.08em]">
        <Brain className="size-3.5" />
        <span>scikit-learn Intent Hub</span>
      </div>
      <div className="mt-1 flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="font-display text-[30px] font-bold tracking-tight text-ink">
            Intent Learning
          </h1>
          <p className="mt-1 text-[14px] text-muted">
            Teach Claus custom phrases and test the local TF-IDF + SGDClassifier model.
          </p>
        </div>
        <button
          type="button"
          onClick={() => void onRetrain()}
          className="flex h-9 items-center gap-1.5 rounded-full border border-line bg-surface px-4 text-[12.5px] font-medium text-ink hover:border-rose-border hover:bg-rose-soft hover:text-rose-brand"
        >
          <RefreshCw className="size-3.5" />
          Retrain
        </button>
      </div>

      {error && (
        <div className="mt-4 rounded-xl border border-rose-border bg-rose-soft px-4 py-2.5 text-[13px] text-rose-brand">
          {error}
        </div>
      )}

      {stats && !stats.sklearn_available && (
        <div className="mt-4 rounded-xl border border-rose-border bg-rose-soft px-4 py-3 text-[13px] text-rose-brand">
          scikit-learn is unavailable in the backend environment: {stats.error || "Install scikit-learn."}
        </div>
      )}

      {/* Stats row */}
      {stats && (
        <div className="mt-6 grid grid-cols-2 sm:grid-cols-4 gap-3">
          {[
            { label: "Examples", value: stats.example_count },
            { label: "Intents", value: stats.intent_count },
            { label: "Model", value: stats.fitted ? "Fitted" : "Needs 2+" },
            { label: "scikit-learn", value: stats.sklearn_available ? "Ready" : "Missing" },
          ].map((s) => (
            <div key={s.label} className="rounded-2xl border border-line bg-surface p-3.5">
              <p className="text-[11.5px] font-medium text-muted">{s.label}</p>
              <p className="mt-1 font-display text-[20px] font-bold text-ink tabular-nums">
                {s.value}
              </p>
            </div>
          ))}
        </div>
      )}

      {stats && stats.legacy_jarvis_example_count > 0 && (
        <div className="mt-4 flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-line bg-surface p-4">
          <div className="flex items-center gap-2.5 text-[13px] text-ink">
            <Database className="size-4 text-rose-brand shrink-0" />
            <span>
              Found <strong>{stats.legacy_jarvis_example_count}</strong> legacy example(s) in{" "}
              <code className="font-mono text-[11.5px] text-muted">data/jarvis_learning.db</code>{" "}
              (original file is never modified).
            </span>
          </div>
          <button
            type="button"
            onClick={() => void onImportLegacy()}
            className="rounded-full border border-rose-border bg-rose-soft px-3 py-1 text-[12px] font-medium text-rose-brand hover:bg-rose-brand hover:text-white"
          >
            Import copy
          </button>
        </div>
      )}

      {/* Add example form */}
      <form
        onSubmit={(e) => void handleAdd(e)}
        className="mt-6 rounded-2xl border border-line bg-surface p-4 space-y-3"
      >
        <p className="font-display text-[13px] font-semibold text-ink">Add training example</p>
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <input
            type="text"
            value={text}
            onChange={(e) => setText(e.target.value)}
            placeholder='Phrase (e.g. "launch brave")'
            className="h-10 rounded-xl border border-line bg-canvas px-3.5 text-[13.5px] text-ink focus:border-rose-brand focus:bg-surface focus:outline-none"
          />
          <input
            type="text"
            value={intent}
            onChange={(e) => setIntent(e.target.value)}
            placeholder='Intent (e.g. "open_app")'
            className="h-10 rounded-xl border border-line bg-canvas px-3.5 font-mono text-[13px] text-ink focus:border-rose-brand focus:bg-surface focus:outline-none"
          />
        </div>
        <div className="flex justify-end">
          <button
            type="submit"
            disabled={!text.trim() || !intent.trim() || busy}
            className="flex h-9 items-center gap-1.5 rounded-full bg-rose-brand px-4 text-[12.5px] font-medium text-white hover:bg-rose-brand-hover disabled:opacity-45"
          >
            <Plus className="size-3.5" />
            Save Example
          </button>
        </div>
      </form>

      {/* Prediction tester */}
      <form
        onSubmit={(e) => void handleTest(e)}
        className="mt-4 rounded-2xl border border-line bg-surface p-4 space-y-3"
      >
        <p className="font-display text-[13px] font-semibold text-ink">Test intent classifier</p>
        <div className="flex gap-2">
          <input
            type="text"
            value={probe}
            onChange={(e) => setProbe(e.target.value)}
            placeholder="Try a phrase like 'open browser'..."
            className="h-10 flex-1 rounded-xl border border-line bg-canvas px-3.5 text-[13.5px] text-ink focus:border-rose-brand focus:bg-surface focus:outline-none"
          />
          <button
            type="submit"
            disabled={!probe.trim()}
            className="flex h-10 items-center gap-1.5 rounded-full border border-rose-border bg-rose-soft px-4 text-[12.5px] font-medium text-rose-brand hover:bg-rose-brand hover:text-white disabled:opacity-45"
          >
            <Sparkles className="size-3.5" />
            Predict
          </button>
        </div>
        {prediction && (
          <div className="rounded-xl border border-line bg-canvas px-3.5 py-2.5 text-[13px]">
            {prediction.fitted && prediction.predicted_intent ? (
              <div className="flex items-center justify-between gap-2">
                <span>
                  Predicted:{" "}
                  <code className="rounded bg-rose-soft px-1.5 py-0.5 font-mono text-[12px] font-semibold text-rose-brand">
                    {prediction.predicted_intent}
                  </code>
                </span>
                <span className="font-mono text-[12px] text-muted">
                  {(prediction.confidence * 100).toFixed(1)}% confidence
                </span>
              </div>
            ) : (
              <p className="text-muted">
                Add at least 2 distinct intents to fit the classifier.
              </p>
            )}
          </div>
        )}
      </form>

      {/* Examples list */}
      <h2 className="mt-8 mb-3 font-display text-[13px] font-semibold uppercase tracking-[0.06em] text-muted">
        Stored Examples ({examples.length})
      </h2>
      <div className="rounded-2xl border border-line bg-surface divide-y divide-line overflow-hidden">
        {examples.length === 0 ? (
          <p className="p-6 text-center text-[13px] text-muted">
            No training examples yet. Add one above or use{" "}
            <code className="font-mono text-rose-brand">learn phrase as intent</code> in chat.
          </p>
        ) : (
          examples.map((ex) => (
            <div
              key={ex.id}
              className="flex items-center justify-between gap-3 px-4 py-3 text-[13px]"
            >
              <div className="min-w-0">
                <p className="font-medium text-ink truncate">{ex.text}</p>
                <div className="mt-0.5 flex items-center gap-2">
                  <span className="rounded bg-rose-soft px-1.5 py-0.5 font-mono text-[10.5px] font-medium text-rose-brand">
                    {ex.intent}
                  </span>
                  <span className="font-mono text-[10.5px] text-subtle">{ex.source}</span>
                </div>
              </div>
              <button
                type="button"
                onClick={() => void onDelete(ex.id)}
                aria-label={`Delete example ${ex.text}`}
                className="flex size-7 items-center justify-center rounded-lg text-muted hover:bg-rose-soft hover:text-rose-brand"
              >
                <Trash2 className="size-3.5" />
              </button>
            </div>
          ))
        )}
      </div>
    </div>
  );
}
