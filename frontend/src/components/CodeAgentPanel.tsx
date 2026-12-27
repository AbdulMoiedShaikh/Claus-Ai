import { useEffect, useState } from "react";
import { AlertCircle, ArrowUp, Code2, FileCode2, Loader2, ShieldCheck, Sparkles } from "lucide-react";
import { MarkdownRenderer } from "@/components/MarkdownRenderer";
import { api } from "@/lib/api";
import type { CodeAgentAnswer, CodeAgentStatus } from "@/types/api";

const EXAMPLES = [
  "Explain how the FastAPI chat streaming works.",
  "Find the tests for platform action gating.",
  "Suggest a focused fix for the invalid Gemini model migration.",
];

export function CodeAgentPanel() {
  const [status, setStatus] = useState<CodeAgentStatus | null>(null);
  const [question, setQuestion] = useState("");
  const [answer, setAnswer] = useState<CodeAgentAnswer | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    let active = true;
    void api.codeAgentStatus()
      .then((nextStatus) => {
        if (active) setStatus(nextStatus);
      })
      .catch((err: unknown) => {
        if (active) setError(err instanceof Error ? err.message : "Could not check local Qwen.");
      });
    return () => {
      active = false;
    };
  }, []);

  const submit = async (event: React.FormEvent) => {
    event.preventDefault();
    const prompt = question.trim();
    if (!prompt || busy) return;
    setBusy(true);
    setError(null);
    setAnswer(null);
    try {
      setAnswer(await api.askCodeAgent(prompt));
      setQuestion("");
    } catch (err) {
      setError(err instanceof Error ? err.message : "Local code assistant request failed.");
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="mx-auto flex min-h-full w-full max-w-[900px] flex-col gap-6 px-5 py-8">
      <header>
        <div className="flex items-center gap-2 font-display text-[11px] font-semibold uppercase tracking-[0.1em] text-rose-brand">
          <Code2 className="size-4" />
          <span>Local coding assistant</span>
        </div>
        <div className="mt-1 flex flex-wrap items-center gap-3">
          <h1 className="font-display text-[30px] font-bold tracking-tight text-ink">Claus Code</h1>
          <span className="rounded-full border border-line bg-surface px-2.5 py-1 font-mono text-[11px] text-muted">
            Qwen2.5-Coder-7B · Ollama
          </span>
        </div>
        <p className="mt-1 text-[13px] leading-relaxed text-muted">
          Ask questions about the Claus workspace. Relevant source excerpts go only to your local Ollama model.
        </p>
      </header>

      <section className="flex items-start gap-3 rounded-2xl border border-rose-border bg-rose-soft px-4 py-3.5">
        <ShieldCheck className="mt-0.5 size-4 shrink-0 text-rose-brand" />
        <p className="text-[12px] leading-relaxed text-ink">
          Read-only mode: Claus Code can inspect eligible source files and suggest patches. It does not edit files, run commands, or read environment files, databases, dependencies, or build output. Review suggestions before applying them.
        </p>
      </section>

      {status && (
        <div className={`flex items-center gap-2 rounded-xl border px-3.5 py-2.5 text-[12px] ${
          status.connected && status.model_available
            ? "border-line bg-surface text-muted"
            : "border-rose-border bg-rose-soft text-ink"
        }`}>
          {status.connected && status.model_available ? (
            <Sparkles className="size-3.5 text-rose-brand" />
          ) : (
            <AlertCircle className="size-3.5 text-rose-brand" />
          )}
          <span>{status.message}</span>
          {status.workspace && <span className="ml-auto font-mono text-subtle">{status.workspace}</span>}
        </div>
      )}

      {error && (
        <div role="alert" className="flex items-start gap-2 rounded-xl border border-rose-border bg-rose-soft px-3.5 py-3 text-[12px] text-ink">
          <AlertCircle className="mt-0.5 size-4 shrink-0 text-rose-brand" />
          {error}
        </div>
      )}

      {!answer && (
        <div className="grid gap-2 sm:grid-cols-3">
          {EXAMPLES.map((example) => (
            <button
              key={example}
              type="button"
              onClick={() => setQuestion(example)}
              className="rounded-xl border border-line bg-surface p-3 text-left text-[12px] leading-relaxed text-muted transition hover:border-rose-border hover:text-ink"
            >
              {example}
            </button>
          ))}
        </div>
      )}

      {answer && (
        <section className="rounded-2xl border border-line bg-surface p-5 shadow-xs">
          <div className="mb-4 flex items-center gap-2 border-b border-line pb-3">
            <Sparkles className="size-4 text-rose-brand" />
            <span className="font-display text-[13px] font-semibold text-ink">Qwen’s response</span>
            <span className="ml-auto font-mono text-[10px] text-subtle">{answer.model}</span>
          </div>
          <MarkdownRenderer content={answer.answer} />
          {answer.context_files.length > 0 && (
            <div className="mt-5 border-t border-line pt-3">
              <p className="mb-2 flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-wide text-muted">
                <FileCode2 className="size-3.5" />
                Workspace files referenced
              </p>
              <div className="flex flex-wrap gap-1.5">
                {answer.context_files.map((file) => (
                  <code key={file} className="rounded-md bg-well px-2 py-1 font-mono text-[10px] text-ink">
                    {file}
                  </code>
                ))}
              </div>
            </div>
          )}
        </section>
      )}

      {busy && (
        <p role="status" className="flex items-center gap-2 text-[12px] text-muted">
          <Loader2 className="size-3.5 animate-spin text-rose-brand" />
          Qwen is analyzing local source files. The first response may take longer while the model loads.
        </p>
      )}

      <form onSubmit={(event) => void submit(event)} className="mt-auto">
        <label htmlFor="code-agent-question" className="mb-2 block text-[12px] font-medium text-muted">
          Ask about this codebase
        </label>
        <div className="flex items-end gap-2 rounded-2xl border border-line bg-surface p-2 shadow-xs focus-within:border-rose-brand">
          <textarea
            id="code-agent-question"
            value={question}
            onChange={(event) => setQuestion(event.target.value)}
            onKeyDown={(event) => {
              if (event.key === "Enter" && !event.shiftKey) {
                event.preventDefault();
                event.currentTarget.form?.requestSubmit();
              }
            }}
            placeholder="Describe a bug, ask about a file, or request a proposed patch..."
            rows={3}
            maxLength={4000}
            disabled={busy}
            className="min-h-[76px] flex-1 resize-y bg-transparent px-2 py-1.5 text-[13px] leading-relaxed text-ink outline-none placeholder:text-subtle disabled:opacity-60"
          />
          <button
            type="submit"
            disabled={!question.trim() || busy}
            aria-label="Ask Claus Code"
            className="flex size-10 shrink-0 items-center justify-center rounded-xl bg-rose-brand text-white transition hover:bg-rose-brand-hover disabled:cursor-not-allowed disabled:opacity-45"
          >
            {busy ? <Loader2 className="size-4 animate-spin" /> : <ArrowUp className="size-4" />}
          </button>
        </div>
        <p className="mt-1.5 text-right text-[10px] text-subtle">Enter to send · Shift+Enter for a new line</p>
      </form>
    </div>
  );
}
