import { useEffect, useRef, useState } from "react";
import {
  ArrowRight,
  ChevronDown,
  Loader2,
  Mic,
  MicOff,
  Plus,
  Square,
} from "lucide-react";
import { cn } from "@/lib/cn";
import type { VoicePhase } from "@/types/api";

export interface RadiantPromptInputProps {
  value: string;
  onChange: (value: string) => void;
  onSubmit: (value?: string) => void;
  onStop?: () => void;
  placeholder?: string;
  disabled?: boolean;
  isStreaming?: boolean;
  model: string;
  availableModels: string[];
  onModelChange: (model: string) => void;
  geminiConfigured: boolean;
  openrouterConfigured: boolean;
  documentMode?: boolean;
  voicePhase: VoicePhase;
  voiceAvailable: boolean;
  voiceUnavailableReason?: string | null;
  onMicClick: () => void;
  onInsertQuickCommand?: (snippet: string) => void;
  variant?: "hero" | "composer";
  className?: string;
}

const QUICK_COMMANDS = [
  { label: "Open an app", snippet: "open Safari" },
  { label: "Open a website", snippet: "open website GitHub" },
  { label: "Save a note", snippet: "note " },
  { label: "Set a timer", snippet: "set timer 5 minutes" },
  { label: "Schedule a reminder", snippet: "remind me in 10 minutes to " },
  { label: "Play on YouTube Music", snippet: "play " },
  { label: "Teach Claus an intent", snippet: "learn open brave as open_app" },
  { label: "Shut down Mac", snippet: "shutdown mac" },
];

export function RadiantPromptInput({
  value,
  onChange,
  onSubmit,
  onStop,
  placeholder = "Ask anything, or run a Mac command...",
  disabled = false,
  isStreaming = false,
  model,
  availableModels,
  onModelChange,
  geminiConfigured,
  openrouterConfigured,
  documentMode = false,
  voicePhase,
  voiceAvailable,
  voiceUnavailableReason,
  onMicClick,
  variant = "composer",
  className,
}: RadiantPromptInputProps) {
  const textareaRef = useRef<HTMLTextAreaElement>(null);
  const [quickMenuOpen, setQuickMenuOpen] = useState(false);
  const [modelMenuOpen, setModelMenuOpen] = useState(false);

  // Auto-grow textarea cleanly
  useEffect(() => {
    const el = textareaRef.current;
    if (!el) return;
    el.style.height = "auto";
    el.style.height = `${Math.min(el.scrollHeight, 180)}px`;
  }, [value]);

  const handleKeyDown = (e: React.KeyboardEvent<HTMLTextAreaElement>) => {
    if (e.key === "Enter" && !e.shiftKey) {
      e.preventDefault();
      if (isStreaming) return;
      if (value.trim() && !disabled) {
        onSubmit();
      }
    }
  };

  const isListening =
    voicePhase === "listening" ||
    voicePhase === "requesting_permission" ||
    voicePhase === "transcribing";

  const isOpenRouterModel = model.includes("/");
  const activeProviderReady = documentMode || (isOpenRouterModel ? openrouterConfigured : geminiConfigured);
  const geminiList = availableModels.filter((m) => !m.includes("/"));
  const openrouterList = availableModels.filter((m) => m.includes("/"));
  const shortModelLabel = documentMode
    ? "Claus Local · Docs"
    : isOpenRouterModel
    ? model.split("/").pop()?.replace(":free", " (free)") || model
    : model;

  const micLabel =
    voicePhase === "requesting_permission"
      ? "Requesting mic permission..."
      : voicePhase === "listening"
        ? "Listening — click to stop"
        : voicePhase === "transcribing"
          ? "Transcribing speech..."
          : voicePhase === "processing"
            ? "Processing..."
            : voiceAvailable
              ? "Voice input (opt-in)"
              : voiceUnavailableReason || "Microphone unavailable";

  return (
    <div className={cn("relative w-full", className)}>
      <div
        className={cn(
          "radiant-input-wrapper relative bg-surface/95 backdrop-blur-md transition-shadow duration-300",
          variant === "hero"
            ? "rounded-[24px] shadow-[0_8px_30px_-12px_rgb(20_22_27/0.12)]"
            : "rounded-2xl shadow-[0_4px_20px_-10px_rgb(20_22_27/0.10)]",
        )}
      >
        {/* Rotating kinetic conic-gradient border */}
        <div
          className={cn(
            "radiant-input-border",
            variant === "hero" ? "rounded-[24px]" : "rounded-2xl",
          )}
        />

        <div className={cn("relative z-10 flex flex-col", variant === "hero" ? "p-3.5" : "p-3")}>
          <textarea
            ref={textareaRef}
            rows={variant === "hero" ? 2 : 1}
            value={value}
            onChange={(e) => onChange(e.target.value)}
            onKeyDown={handleKeyDown}
            disabled={disabled}
            placeholder={placeholder}
            aria-label="Prompt input"
            className={cn(
              "w-full resize-none bg-transparent px-1.5 py-1 text-ink placeholder:text-subtle focus:outline-none leading-relaxed",
              variant === "hero" ? "text-[16px] min-h-[54px]" : "text-[14.5px] min-h-[28px]",
            )}
          />

          {/* Bottom action bar */}
          <div className="mt-2 flex items-center justify-between gap-2 pt-1 border-t border-line/60">
            <div className="flex items-center gap-1.5">
              {/* Quick command menu (+) */}
              <div className="relative">
                <button
                  type="button"
                  onClick={() => {
                    setQuickMenuOpen((prev) => !prev);
                    setModelMenuOpen(false);
                  }}
                  aria-label="Insert quick Claus command"
                  title="Quick commands"
                  className={cn(
                    "flex size-8 items-center justify-center rounded-full text-muted transition-colors hover:bg-well hover:text-ink",
                    quickMenuOpen && "bg-well text-ink",
                  )}
                >
                  <Plus className="size-4" strokeWidth={2.1} />
                </button>
                {quickMenuOpen && (
                  <div
                    role="menu"
                    className="absolute bottom-10 left-0 z-30 w-56 rounded-xl border border-line bg-surface p-1.5 shadow-[0_12px_32px_-8px_rgb(20_22_27/0.16)]"
                  >
                    <p className="px-2.5 py-1 font-display text-[10px] font-semibold uppercase tracking-[0.06em] text-muted">
                      Quick commands
                    </p>
                    {QUICK_COMMANDS.map((cmd) => (
                      <button
                        key={cmd.label}
                        type="button"
                        role="menuitem"
                        onClick={() => {
                          onChange(cmd.snippet);
                          setQuickMenuOpen(false);
                          textareaRef.current?.focus();
                        }}
                        className="flex w-full items-center justify-between rounded-lg px-2.5 py-1.5 text-left text-[12.5px] text-ink hover:bg-rose-soft hover:text-rose-brand"
                      >
                        <span>{cmd.label}</span>
                        <span className="font-mono text-[10px] text-subtle truncate max-w-[82px]">
                          {cmd.snippet.trim()}
                        </span>
                      </button>
                    ))}
                  </div>
                )}
              </div>

              {/* Model pill chip with rose dot + caret */}
              <div className="relative">
                <button
                  type="button"
                  disabled={documentMode}
                  onClick={() => {
                    setModelMenuOpen((prev) => !prev);
                    setQuickMenuOpen(false);
                  }}
                  title={documentMode ? "Selected document questions use Claus's local model" : "Choose chat model"}
                  aria-label={documentMode ? "Local document model selected" : "Select chat model"}
                  className="flex h-7 items-center gap-1.5 rounded-full border border-line bg-canvas px-2.5 text-[12px] font-medium text-ink transition-colors hover:bg-well disabled:cursor-default"
                >
                  <span
                    className={cn(
                      "size-2 rounded-full",
                      documentMode ? "bg-blue-600" : activeProviderReady ? "bg-rose-brand" : "bg-amber-500",
                    )}
                  />
                  <span className="font-mono text-[11px] max-w-[170px] truncate">
                    {shortModelLabel}
                  </span>
                  <ChevronDown className="size-3 text-muted" />
                </button>
                {modelMenuOpen && !documentMode && (
                  <div
                    role="menu"
                    className="absolute bottom-9 left-0 z-30 w-72 rounded-xl border border-line bg-surface p-1.5 shadow-[0_12px_32px_-8px_rgb(20_22_27/0.16)]"
                  >
                    <p className="px-2.5 py-1 font-display text-[10px] font-semibold uppercase tracking-[0.06em] text-muted flex items-center justify-between">
                      <span>Gemini</span>
                      <span className={geminiConfigured ? "text-rose-brand" : "text-amber-600"}>
                        {geminiConfigured ? "ready" : "no key"}
                      </span>
                    </p>
                    {geminiList.map((m) => (
                      <button
                        key={m}
                        type="button"
                        role="menuitem"
                        onClick={() => {
                          onModelChange(m);
                          setModelMenuOpen(false);
                        }}
                        className={cn(
                          "flex w-full items-center justify-between rounded-lg px-2.5 py-1.5 text-left font-mono text-[11.5px] transition-colors",
                          m === model
                            ? "bg-rose-soft text-rose-brand font-medium"
                            : "text-ink hover:bg-well",
                        )}
                      >
                        <span className="truncate">{m}</span>
                        {m === model && <span className="size-1.5 shrink-0 rounded-full bg-rose-brand" />}
                      </button>
                    ))}
                    {openrouterList.length > 0 && (
                      <>
                        <div className="my-1.5 border-t border-line" />
                        <p className="px-2.5 py-1 font-display text-[10px] font-semibold uppercase tracking-[0.06em] text-muted flex items-center justify-between">
                          <span>OpenRouter · Nemotron</span>
                          <span className={openrouterConfigured ? "text-rose-brand" : "text-amber-600"}>
                            {openrouterConfigured ? "ready" : "no key"}
                          </span>
                        </p>
                        {openrouterList.map((m) => (
                          <button
                            key={m}
                            type="button"
                            role="menuitem"
                            onClick={() => {
                              onModelChange(m);
                              setModelMenuOpen(false);
                            }}
                            className={cn(
                              "flex w-full items-center justify-between gap-2 rounded-lg px-2.5 py-1.5 text-left font-mono text-[11px] transition-colors",
                              m === model
                                ? "bg-rose-soft text-rose-brand font-medium"
                                : "text-ink hover:bg-well",
                            )}
                          >
                            <span className="truncate">{m}</span>
                            {m === model && <span className="size-1.5 shrink-0 rounded-full bg-rose-brand" />}
                          </button>
                        ))}
                      </>
                    )}
                    {!activeProviderReady && (
                      <p className="mt-1 border-t border-line px-2.5 py-1.5 text-[10.5px] text-muted leading-snug">
                        {isOpenRouterModel
                          ? "Add OPENROUTER_API_KEY in Settings to use Nemotron."
                          : "Add GEMINI_API_KEY in Settings to use Gemini."}{" "}
                        Local Mac actions still work.
                      </p>
                    )}
                  </div>
                )}
              </div>
            </div>

            <div className="flex items-center gap-1.5">
              {/* Keyboard shortcut hint */}
              <span className="hidden sm:inline font-mono text-[10px] text-subtle mr-1">
                ↵ Send · ⇧↵ Line
              </span>

              {/* Opt-in Mic button */}
              <button
                type="button"
                onClick={onMicClick}
                disabled={disabled || isStreaming}
                title={micLabel}
                aria-label={micLabel}
                aria-pressed={isListening}
                className={cn(
                  "flex size-8 items-center justify-center rounded-full transition-colors",
                  isListening
                    ? "bg-rose-soft text-rose-brand ring-2 ring-rose-border animate-pulse"
                    : voicePhase === "error"
                      ? "bg-rose-soft text-rose-brand"
                      : voiceAvailable
                        ? "text-muted hover:bg-well hover:text-ink"
                        : "text-subtle opacity-60 hover:bg-well",
                )}
              >
                {voicePhase === "transcribing" || voicePhase === "requesting_permission" ? (
                  <Loader2 className="size-4 animate-spin" />
                ) : voiceAvailable ? (
                  <Mic className="size-4" strokeWidth={2} />
                ) : (
                  <MicOff className="size-4" strokeWidth={1.8} />
                )}
              </button>

              {/* Round rose send / stop button */}
              {isStreaming ? (
                <button
                  type="button"
                  onClick={onStop}
                  aria-label="Stop generating"
                  title="Stop generating"
                  className="flex size-8 items-center justify-center rounded-full bg-ink text-white shadow-xs transition-transform hover:scale-105 active:scale-95"
                >
                  <Square className="size-3.5 fill-current" />
                </button>
              ) : (
                <button
                  type="button"
                  onClick={() => onSubmit()}
                  disabled={!value.trim() || disabled}
                  aria-label="Send message"
                  title="Send message"
                  className={cn(
                    "flex size-8 items-center justify-center rounded-full transition-all",
                    value.trim() && !disabled
                      ? "bg-rose-brand text-white shadow-xs hover:bg-rose-brand-hover hover:scale-105 active:scale-95"
                      : "bg-well text-subtle cursor-not-allowed",
                  )}
                >
                  <ArrowRight className="size-4" strokeWidth={2.3} />
                </button>
              )}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
