import { useState } from "react";
import {
  CheckCircle2,
  Eye,
  EyeOff,
  KeyRound,
  LogOut,
  Mic,
  RefreshCw,
  Settings,
  Shield,
  Trash2,
} from "lucide-react";
import { isTauriRuntime } from "@/lib/api";
import type { Preferences, SettingsStatus } from "@/types/api";

interface SettingsPanelProps {
  settings: SettingsStatus | null;
  onSaveApiKey: (key: string) => Promise<void>;
  onClearApiKey: () => Promise<void>;
  onSaveOpenRouterKey: (key: string) => Promise<void>;
  onClearOpenRouterKey: () => Promise<void>;
  onUpdatePrefs: (updates: Partial<Preferences>) => Promise<void>;
  onRestartBackend: () => Promise<void>;
  statusMessage?: string | null;
  error?: string | null;
  accountEmail: string | null;
  deviceLabel: string;
  onSignOut: () => Promise<void>;
}

export function SettingsPanel({
  settings,
  onSaveApiKey,
  onClearApiKey,
  onSaveOpenRouterKey,
  onClearOpenRouterKey,
  onUpdatePrefs,
  onRestartBackend,
  statusMessage,
  error,
  accountEmail,
  deviceLabel,
  onSignOut,
}: SettingsPanelProps) {
  const [apiKeyDraft, setApiKeyDraft] = useState("");
  const [showKey, setShowKey] = useState(false);
  const [savingKey, setSavingKey] = useState(false);
  const [orKeyDraft, setOrKeyDraft] = useState("");
  const [showOrKey, setShowOrKey] = useState(false);
  const [savingOrKey, setSavingOrKey] = useState(false);
  const [customModel, setCustomModel] = useState("");
  const [restarting, setRestarting] = useState(false);

  if (!settings) {
    return (
      <div className="mx-auto w-full max-w-[760px] px-5 py-10 text-muted text-[14px]">
        Loading settings...
      </div>
    );
  }

  const handleSaveKey = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!apiKeyDraft.trim() || savingKey) return;
    setSavingKey(true);
    try {
      await onSaveApiKey(apiKeyDraft.trim());
      setApiKeyDraft("");
      setShowKey(false);
    } finally {
      setSavingKey(false);
    }
  };

  const handleSaveOrKey = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!orKeyDraft.trim() || savingOrKey) return;
    setSavingOrKey(true);
    try {
      await onSaveOpenRouterKey(orKeyDraft.trim());
      setOrKeyDraft("");
      setShowOrKey(false);
    } finally {
      setSavingOrKey(false);
    }
  };

  const Toggle = ({
    checked,
    onChange,
    label,
    desc,
  }: {
    checked: boolean;
    onChange: (next: boolean) => void;
    label: string;
    desc: string;
  }) => (
    <div className="flex items-start justify-between gap-4 py-3">
      <div>
        <p className="text-[13.5px] font-medium text-ink">{label}</p>
        <p className="mt-0.5 text-[12px] text-muted leading-relaxed">{desc}</p>
      </div>
      <button
        type="button"
        role="switch"
        aria-checked={checked}
        onClick={() => onChange(!checked)}
        className={`relative mt-0.5 h-6 w-11 shrink-0 rounded-full transition-colors ${
          checked ? "bg-rose-brand" : "bg-line"
        }`}
      >
        <span
          className={`absolute top-0.5 left-0.5 size-5 rounded-full bg-white shadow-xs transition-transform ${
            checked ? "translate-x-5" : "translate-x-0"
          }`}
        />
      </button>
    </div>
  );

  return (
    <div className="mx-auto w-full max-w-[760px] px-5 py-8 space-y-6">
      <div>
        <div className="flex items-center gap-2 text-rose-brand font-display text-[11px] font-semibold uppercase tracking-[0.08em]">
          <Settings className="size-3.5" />
          <span>Configuration</span>
        </div>
        <h1 className="mt-1 font-display text-[30px] font-bold tracking-tight text-ink">
          Settings
        </h1>
        <p className="mt-1 text-[14px] text-muted">
          Secrets stay strictly on the local FastAPI backend and are never exposed to the UI.
        </p>
      </div>

      {statusMessage && (
        <div className="flex items-center gap-2 rounded-xl border border-rose-border bg-rose-soft px-4 py-2.5 text-[13px] text-ink">
          <CheckCircle2 className="size-4 text-rose-brand shrink-0" />
          {statusMessage}
        </div>
      )}
      {error && (
        <div className="rounded-xl border border-rose-border bg-rose-soft px-4 py-2.5 text-[13px] text-rose-brand">
          {error}
        </div>
      )}

      <section className="flex flex-wrap items-center justify-between gap-4 rounded-2xl border border-line bg-surface p-5">
        <div>
          <div className="flex items-center gap-2">
            <Shield className="size-4 text-rose-brand" />
            <h2 className="font-display text-[16px] font-semibold text-ink">Account & activity</h2>
          </div>
          <p className="mt-1 text-[12.5px] text-muted">
            {accountEmail
              ? `Signed in as ${accountEmail}. Chat and app activity sync securely to your account.`
              : "Local preview is active. Activity stays on this device until you sign in."}
          </p>
          <p className="mt-1 text-[11.5px] text-subtle">
            Detected device: {deviceLabel}. Device controls are currently macOS-only.
          </p>
        </div>
        <button
          type="button"
          onClick={() => void onSignOut()}
          className="flex h-9 shrink-0 items-center gap-2 rounded-full border border-line px-4 text-[12px] font-medium text-ink hover:border-rose-border hover:bg-rose-soft hover:text-rose-brand"
        >
          <LogOut className="size-3.5" />
          {accountEmail ? "Sign out" : "Exit preview"}
        </button>
      </section>

      {/* Gemini API Key */}
      <section className="rounded-2xl border border-line bg-surface p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <KeyRound className="size-4 text-rose-brand" />
            <h2 className="font-display text-[16px] font-semibold text-ink">Gemini API Key</h2>
          </div>
          <span
            className={`rounded-full px-2.5 py-0.5 font-mono text-[11px] font-medium ${
              settings.api_key_configured
                ? "bg-rose-soft text-rose-brand border border-rose-border"
                : "bg-well text-muted"
            }`}
          >
            {settings.api_key_configured
              ? `Configured (${settings.api_key_source})`
              : "Not configured"}
          </span>
        </div>

        <p className="text-[12.5px] text-muted leading-relaxed">
          {settings.keychain_available
            ? "Keys saved here are stored in your macOS Keychain via keyring. Existing keys in `.env` or environment variables continue to work without being printed or copied."
            : "Keys saved here are written to a restricted (0600) local file inside Application Support."}
        </p>

        <form onSubmit={(e) => void handleSaveKey(e)} className="flex flex-wrap gap-2">
          <div className="relative flex-1 min-w-[220px]">
            <input
              type={showKey ? "text" : "password"}
              value={apiKeyDraft}
              onChange={(e) => setApiKeyDraft(e.target.value)}
              placeholder="Paste new GEMINI_API_KEY..."
              autoComplete="off"
              className="h-10 w-full rounded-xl border border-line bg-canvas pl-3.5 pr-10 font-mono text-[12.5px] text-ink focus:border-rose-brand focus:bg-surface focus:outline-none"
            />
            <button
              type="button"
              onClick={() => setShowKey((s) => !s)}
              aria-label={showKey ? "Hide key input" : "Show key input"}
              className="absolute right-2.5 top-2.5 text-muted hover:text-ink"
            >
              {showKey ? <EyeOff className="size-4" /> : <Eye className="size-4" />}
            </button>
          </div>
          <button
            type="submit"
            disabled={!apiKeyDraft.trim() || savingKey}
            className="h-10 rounded-full bg-rose-brand px-5 text-[13px] font-medium text-white hover:bg-rose-brand-hover disabled:opacity-45"
          >
            {savingKey ? "Saving..." : "Save Key"}
          </button>
          {settings.api_key_configured &&
            (settings.api_key_source === "keychain" || settings.api_key_source === "file") && (
              <button
                type="button"
                onClick={() => void onClearApiKey()}
                aria-label="Remove saved API key"
                className="flex h-10 items-center gap-1.5 rounded-full border border-line px-4 text-[12.5px] font-medium text-muted hover:border-rose-border hover:text-rose-brand"
              >
                <Trash2 className="size-3.5" />
                Remove
              </button>
            )}
        </form>

        <div className="pt-2 border-t border-line space-y-3">
          <label className="flex flex-wrap items-center justify-between gap-2 text-[13px]">
            <span className="font-medium text-ink">Default AI model</span>
            <select
              value={settings.preferences.model}
              onChange={(e) => void onUpdatePrefs({ model: e.target.value })}
              className="h-9 rounded-lg border border-line bg-canvas px-3 font-mono text-[12px] text-ink focus:border-rose-brand focus:outline-none max-w-full"
            >
              {settings.available_models.map((m) => (
                <option key={m} value={m}>
                  {m.includes("/") ? `OpenRouter: ${m}` : `Gemini: ${m}`}
                </option>
              ))}
              {!settings.available_models.includes(settings.preferences.model) && (
                <option value={settings.preferences.model}>
                  Custom: {settings.preferences.model}
                </option>
              )}
            </select>
          </label>
          <form
            onSubmit={(e) => {
              e.preventDefault();
              if (!customModel.trim()) return;
              void onUpdatePrefs({ model: customModel.trim() });
              setCustomModel("");
            }}
            className="flex flex-wrap gap-2"
          >
            <input
              type="text"
              value={customModel}
              onChange={(e) => setCustomModel(e.target.value)}
              placeholder="Custom OpenRouter ID (e.g. nvidia/nemotron-...)"
              className="h-9 flex-1 min-w-[220px] rounded-lg border border-line bg-canvas px-3 font-mono text-[12px] text-ink focus:border-rose-brand focus:bg-surface focus:outline-none"
            />
            <button
              type="submit"
              disabled={!customModel.trim()}
              className="h-9 rounded-full border border-line bg-canvas px-4 text-[12px] font-medium text-ink hover:border-rose-border hover:bg-rose-soft hover:text-rose-brand disabled:opacity-45"
            >
              Use Model
            </button>
          </form>
        </div>
      </section>

      {/* OpenRouter API Key (for NVIDIA Nemotron models) */}
      <section className="rounded-2xl border border-line bg-surface p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <KeyRound className="size-4 text-rose-brand" />
            <h2 className="font-display text-[16px] font-semibold text-ink">
              OpenRouter API Key (Nemotron)
            </h2>
          </div>
          <span
            className={`rounded-full px-2.5 py-0.5 font-mono text-[11px] font-medium ${
              settings.openrouter_key_configured
                ? "bg-rose-soft text-rose-brand border border-rose-border"
                : "bg-well text-muted"
            }`}
          >
            {settings.openrouter_key_configured
              ? `Configured (${settings.openrouter_key_source})`
              : "Not configured"}
          </span>
        </div>

        <p className="text-[12.5px] text-muted leading-relaxed">
          Required only when using an <code className="font-mono text-ink">nvidia/nemotron-*</code>{" "}
          (or other OpenRouter) model instead of Gemini. Stored securely in macOS Keychain (or{" "}
          <code className="font-mono text-ink">OPENROUTER_API_KEY</code> in <code className="font-mono text-ink">.env</code>).
        </p>

        <form onSubmit={(e) => void handleSaveOrKey(e)} className="flex flex-wrap gap-2">
          <div className="relative flex-1 min-w-[220px]">
            <input
              type={showOrKey ? "text" : "password"}
              value={orKeyDraft}
              onChange={(e) => setOrKeyDraft(e.target.value)}
              placeholder="Paste OPENROUTER_API_KEY (sk-or-...)..."
              autoComplete="off"
              className="h-10 w-full rounded-xl border border-line bg-canvas pl-3.5 pr-10 font-mono text-[12.5px] text-ink focus:border-rose-brand focus:bg-surface focus:outline-none"
            />
            <button
              type="button"
              onClick={() => setShowOrKey((s) => !s)}
              aria-label={showOrKey ? "Hide OpenRouter key input" : "Show OpenRouter key input"}
              className="absolute right-2.5 top-2.5 text-muted hover:text-ink"
            >
              {showOrKey ? <EyeOff className="size-4" /> : <Eye className="size-4" />}
            </button>
          </div>
          <button
            type="submit"
            disabled={!orKeyDraft.trim() || savingOrKey}
            className="h-10 rounded-full bg-rose-brand px-5 text-[13px] font-medium text-white hover:bg-rose-brand-hover disabled:opacity-45"
          >
            {savingOrKey ? "Saving..." : "Save Key"}
          </button>
          {settings.openrouter_key_configured &&
            (settings.openrouter_key_source === "keychain" ||
              settings.openrouter_key_source === "file") && (
              <button
                type="button"
                onClick={() => void onClearOpenRouterKey()}
                aria-label="Remove saved OpenRouter API key"
                className="flex h-10 items-center gap-1.5 rounded-full border border-line px-4 text-[12.5px] font-medium text-muted hover:border-rose-border hover:text-rose-brand"
              >
                <Trash2 className="size-3.5" />
                Remove
              </button>
            )}
        </form>
      </section>

      {/* Voice & Microphone */}
      <section className="rounded-2xl border border-line bg-surface p-5">
        <div className="flex items-center gap-2 mb-2">
          <Mic className="size-4 text-rose-brand" />
          <h2 className="font-display text-[16px] font-semibold text-ink">Voice &amp; Speech</h2>
        </div>
        {!settings.voice.available && (
          <div className="mb-3 rounded-xl border border-rose-border bg-rose-soft px-3.5 py-2.5 text-[12.5px] text-ink">
            <strong>Microphone capture unavailable:</strong> {settings.voice.unavailable_reason}
          </div>
        )}
        <div className="divide-y divide-line">
          <Toggle
            checked={settings.preferences.tts_enabled}
            onChange={(v) => void onUpdatePrefs({ tts_enabled: v })}
            label="Speak replies with macOS Say"
            desc="Uses built-in macOS speech synthesis to read assistant replies and due reminders aloud."
          />
          <Toggle
            checked={settings.preferences.wake_phrase_enabled}
            onChange={(v) => void onUpdatePrefs({ wake_phrase_enabled: v })}
            label="Recognize wake prefix ('hey claus' / 'claus')"
            desc="Strips the wake phrase from manually submitted commands or voice transcripts. Does not enable always-on background listening."
          />
          <Toggle
            checked={settings.preferences.ambient_canvas_enabled}
            onChange={(v) => void onUpdatePrefs({ ambient_canvas_enabled: v })}
            label="Ambient cursor ribbons on empty chat"
            desc="Toggles the subtle local-only Canvas animation behind the 'How can I help?' screen."
          />
        </div>
      </section>

      {/* Privacy & Backend */}
      <section className="rounded-2xl border border-line bg-surface p-5 space-y-4">
        <div className="flex items-center gap-2">
          <Shield className="size-4 text-rose-brand" />
          <h2 className="font-display text-[16px] font-semibold text-ink">Privacy &amp; Backend</h2>
        </div>
        <div className="rounded-xl bg-canvas border border-line p-3.5 space-y-1.5 text-[12px] text-muted">
          <p>• API listens strictly on loopback (<code className="font-mono text-ink">127.0.0.1</code>) with per-launch token authentication.</p>
          <p>• Audio is never recorded on launch and never retained on disk after one-shot transcription.</p>
          <p>• Access logs are disabled so prompts, transcripts, and API keys are never written to console logs.</p>
        </div>

        <div className="space-y-1.5 text-[11.5px]">
          <p className="font-display font-semibold text-ink text-[12.5px]">Local storage locations</p>
          {Object.entries(settings.storage_paths).map(([label, path]) => (
            <div key={label} className="flex flex-col sm:flex-row sm:justify-between gap-1 rounded-lg bg-canvas px-3 py-1.5">
              <span className="text-muted capitalize">{label.replace(/_/g, " ")}</span>
              <span className="font-mono text-[10.5px] text-ink break-all">{path}</span>
            </div>
          ))}
        </div>

        {isTauriRuntime() && (
          <div className="pt-2 border-t border-line flex justify-end">
            <button
              type="button"
              disabled={restarting}
              onClick={async () => {
                setRestarting(true);
                try {
                  await onRestartBackend();
                } finally {
                  setRestarting(false);
                }
              }}
              className="flex h-9 items-center gap-1.5 rounded-full border border-line bg-canvas px-4 text-[12.5px] font-medium text-ink hover:border-rose-border hover:bg-rose-soft hover:text-rose-brand disabled:opacity-50"
            >
              <RefreshCw className={`size-3.5 ${restarting ? "animate-spin" : ""}`} />
              Restart Local Backend
            </button>
          </div>
        )}
      </section>
    </div>
  );
}
