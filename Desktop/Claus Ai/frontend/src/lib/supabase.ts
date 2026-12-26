import { createClient, type Session, type SupabaseClient } from "@supabase/supabase-js";
import type { DevicePlatform } from "@/lib/platform";
import { isTauriRuntime } from "@/lib/api";

const supabaseUrl = import.meta.env.VITE_SUPABASE_URL?.trim();
const supabaseAnonKey = import.meta.env.VITE_SUPABASE_ANON_KEY?.trim();

export const isSupabaseConfigured = Boolean(supabaseUrl && supabaseAnonKey);
export const supabase: SupabaseClient | null = isSupabaseConfigured
  ? createClient(supabaseUrl!, supabaseAnonKey!, {
      auth: { flowType: "pkce", autoRefreshToken: true, persistSession: true },
    })
  : null;

export interface ActivityDetails {
  [key: string]: string | number | boolean | null | ActivityDetails | ActivityDetails[];
}

export async function recordActivity(
  eventType: string,
  platform: DevicePlatform,
  details: ActivityDetails,
): Promise<void> {
  if (!supabase) return;
  const { error } = await supabase.from("activity_events").insert({
    event_type: eventType,
    platform,
    details,
  });
  if (error) throw new Error(`Cloud activity sync failed: ${error.message}`);
}

export async function startDesktopAuthCallback(
  onError: (message: string) => void,
): Promise<(() => void) | null> {
  if (!supabase || !isTauriRuntime()) return null;

  const { onOpenUrl, getCurrent } = await import("@tauri-apps/plugin-deep-link");
  const completeCallback = async (urls: URL[]) => {
    for (const url of urls) {
      if (!url.href.startsWith("claus://auth/callback")) continue;
      const code = url.searchParams.get("code");
      if (!code) {
        onError(url.searchParams.get("error_description") ?? "Google sign-in did not complete.");
        continue;
      }
      const { error } = await supabase.auth.exchangeCodeForSession(code);
      if (error) onError(error.message);
    }
  };

  const unlisten = await onOpenUrl((urls) => void completeCallback(urls.map((url) => new URL(url))));
  const current = await getCurrent();
  if (current?.length) await completeCallback(current.map((url) => new URL(url)));
  return unlisten;
}

export type { Session };
