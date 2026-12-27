import { useState } from "react";
import { AlertCircle, ArrowRight, Check, Globe2, Loader2, LockKeyhole } from "lucide-react";
import type { DevicePlatform } from "@/lib/platform";
import { platformLabel } from "@/lib/platform";

interface LoginPageProps {
  configured: boolean;
  busy: boolean;
  error: string | null;
  platform: DevicePlatform;
  onGoogleLogin: () => Promise<void>;
  onLocalPreview: () => void;
}

export function LoginPage({
  configured,
  busy,
  error,
  platform,
  onGoogleLogin,
  onLocalPreview,
}: LoginPageProps) {
  const [showSetup, setShowSetup] = useState(false);

  return (
    <main className="relative flex min-h-full items-center justify-center overflow-hidden bg-canvas px-5 py-10">
      <div className="pointer-events-none absolute -left-28 -top-28 size-80 rounded-full bg-rose-soft blur-3xl opacity-80" />
      <div className="pointer-events-none absolute -bottom-36 -right-28 size-96 rounded-full bg-rose-border/40 blur-3xl" />
      <section className="relative z-10 w-full max-w-[440px] rounded-[28px] border border-line bg-white p-7 shadow-[0_24px_80px_rgba(20,22,27,0.10)] sm:p-9">
        <div className="flex items-center justify-between">
          <a href="/" className="flex items-center gap-2.5 text-ink no-underline">
            <span className="flex size-10 items-center justify-center overflow-hidden rounded-2xl border border-line bg-white p-1 shadow-sm">
              <img src="/claus-logo.png" alt="" className="size-full object-contain" />
            </span>
            <span className="font-display text-[20px] font-bold tracking-tight">Claus</span>
          </a>
          <span className="inline-flex items-center gap-1.5 rounded-full border border-rose-border bg-rose-soft px-2.5 py-1 text-[11px] font-semibold text-rose-brand">
            <LockKeyhole className="size-3" /> Private sign-in
          </span>
        </div>

        <div className="mt-10">
          <p className="font-display text-[11px] font-semibold uppercase tracking-[0.12em] text-rose-brand">
            Your personal AI workspace
          </p>
          <h1 className="mt-2 font-display text-[34px] font-bold leading-tight tracking-[-0.035em] text-ink">
            Welcome to Claus
          </h1>
          <p className="mt-2 text-[14px] leading-relaxed text-muted">
            Sign in to keep your conversations and activity connected to your account.
          </p>
        </div>

        <div className="mt-7 rounded-2xl border border-line bg-paper px-4 py-3.5">
          <div className="flex items-start gap-3">
            <Globe2 className="mt-0.5 size-4 shrink-0 text-rose-brand" />
            <div>
              <p className="text-[13px] font-semibold text-ink">
                Using Claus on {platformLabel(platform)}
              </p>
              <p className="mt-0.5 text-[12px] leading-relaxed text-muted">
                {platform === "macos"
                  ? "macOS app and device controls are available on this Mac."
                  : "Your device is detected automatically. macOS app and file controls are disabled here for now."}
              </p>
            </div>
          </div>
        </div>

        {error && (
          <div role="alert" className="mt-4 flex gap-2 rounded-xl border border-rose-border bg-rose-soft px-3.5 py-3 text-[12px] leading-relaxed text-ink">
            <AlertCircle className="mt-0.5 size-4 shrink-0 text-rose-brand" />
            <span>{error}</span>
          </div>
        )}

        <button
          type="button"
          disabled={!configured || busy}
          onClick={() => void onGoogleLogin()}
          className="mt-6 flex h-12 w-full items-center justify-center gap-3 rounded-xl border border-line bg-white px-4 text-[14px] font-semibold text-ink shadow-xs transition hover:border-rose-border hover:bg-rose-soft/50 disabled:cursor-not-allowed disabled:opacity-55"
        >
          {busy ? (
            <Loader2 className="size-4 animate-spin text-rose-brand" />
          ) : (
            <svg aria-hidden="true" viewBox="0 0 48 48" className="size-[18px]">
              <path fill="#EA4335" d="M24 9.5c3.54 0 6.71 1.22 9.21 3.6l6.85-6.85C35.9 2.38 30.47 0 24 0 14.62 0 6.51 5.38 2.56 13.22l7.98 6.19C12.43 13.72 17.74 9.5 24 9.5Z" transform="translate(0 5)" />
              <path fill="#4285F4" d="M46.98 24.55c0-1.57-.15-3.09-.38-4.55H24v9.02h12.94c-.58 2.96-2.26 5.48-4.76 7.18l7.73 6C44.42 38.01 46.98 31.93 46.98 24.55Z" />
              <path fill="#FBBC05" d="M10.53 28.59A14.4 14.4 0 0 1 9.75 24c0-1.59.27-3.12.76-4.59l-7.98-6.19A23.92 23.92 0 0 0 0 24c0 3.88.93 7.56 2.56 10.78l7.97-6.19Z" transform="translate(0 5)" />
              <path fill="#34A853" d="M24 48c6.47 0 11.91-2.13 15.88-5.8l-7.73-6c-2.13 1.44-4.86 2.3-8.15 2.3-6.26 0-11.57-4.22-13.47-9.91l-7.98 6.19C6.51 42.62 14.62 48 24 48Z" />
            </svg>
          )}
          Continue with Google
          {!busy && <ArrowRight className="size-4 text-subtle" />}
        </button>

        {!configured && (
          <div className="mt-3 text-center">
            <p className="text-[12px] leading-relaxed text-muted">
              Google sign-in needs a Supabase project configuration.
            </p>
            <button
              type="button"
              onClick={() => setShowSetup((current) => !current)}
              className="mt-1 text-[12px] font-medium text-rose-brand underline-offset-4 hover:underline"
            >
              {showSetup ? "Hide setup details" : "Show setup details"}
            </button>
            {showSetup && (
              <p className="mt-2 rounded-lg bg-well px-3 py-2 text-left font-mono text-[11px] leading-relaxed text-muted">
                Set VITE_SUPABASE_URL and VITE_SUPABASE_ANON_KEY in frontend/.env.local.
              </p>
            )}
          </div>
        )}

        <div className="my-6 flex items-center gap-3">
          <span className="h-px flex-1 bg-line" />
          <span className="text-[10px] font-semibold uppercase tracking-[0.1em] text-subtle">or</span>
          <span className="h-px flex-1 bg-line" />
        </div>

        <button
          type="button"
          onClick={onLocalPreview}
          className="flex h-11 w-full items-center justify-center gap-2 rounded-xl bg-rose-brand px-4 text-[13px] font-semibold text-white transition hover:bg-rose-brand-hover"
        >
          <Check className="size-4" />
          Continue in local preview
        </button>
        <p className="mt-2 text-center text-[11px] leading-relaxed text-muted">
          Preview uses this device’s local Claus data. It is not linked to a Google account.
        </p>

        <p className="mt-7 text-center text-[11px] text-subtle">
          Your Google password is handled by Google and is never seen by Claus.
        </p>
      </section>
    </main>
  );
}
