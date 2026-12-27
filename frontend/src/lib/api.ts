import type {
  ActionCard,
  ChatMessage,
  CodeAgentAnswer,
  CodeAgentStatus,
  ConversationDetail,
  ConversationSummary,
  DocumentLibraryResponse,
  HealthResponse,
  LearningExample,
  LearningPrediction,
  LearningStats,
  LocalDocumentModelStatus,
  MetricsResponse,
  NoteItem,
  NotificationItem,
  Preferences,
  ReminderItem,
  SettingsStatus,
  SiteItem,
  TimerItem,
  TrainingJob,
  VoiceStatus,
} from "@/types/api";
import { detectDevicePlatform, type DevicePlatform } from "@/lib/platform";

interface RuntimeConfig {
  baseUrl: string;
  token: string | null;
}

declare global {
  interface Window {
    __TAURI_INTERNALS__?: {
      invoke: (cmd: string, args?: Record<string, unknown>) => Promise<unknown>;
    };
  }
}

let config: RuntimeConfig = {
  baseUrl: (import.meta.env.VITE_CLAUS_API_URL as string | undefined) || "",
  token: (import.meta.env.VITE_CLAUS_API_TOKEN as string | undefined) || null,
};

let initialized = false;

export async function initApiClient(): Promise<RuntimeConfig> {
  if (initialized) return config;

  // Inside Tauri 2 desktop shell, ask Rust backend supervisor for loopback port + per-launch token
  if (typeof window !== "undefined" && window.__TAURI_INTERNALS__?.invoke) {
    try {
      const info = (await window.__TAURI_INTERNALS__.invoke("get_backend_connection")) as {
        base_url: string;
        token: string;
      };
      if (info?.base_url) {
        config = {
          baseUrl: info.base_url.replace(/\/$/, ""),
          token: info.token || null,
        };
      }
    } catch {
      // Surface backend startup failure in health check rather than silently faking success
    }
  } else if (typeof window !== "undefined") {
    const params = new URLSearchParams(window.location.search);
    const paramToken = params.get("token");
    if (paramToken && !config.token) {
      config.token = paramToken;
    }
  }

  initialized = true;
  return config;
}

export async function restartDesktopBackend(): Promise<void> {
  if (typeof window !== "undefined" && window.__TAURI_INTERNALS__?.invoke) {
    initialized = false;
    await window.__TAURI_INTERNALS__.invoke("restart_backend");
    await initApiClient();
  }
}

export function isTauriRuntime(): boolean {
  return typeof window !== "undefined" && Boolean(window.__TAURI_INTERNALS__?.invoke);
}

export class ApiError extends Error {
  status: number;
  code?: string;
  retryable?: boolean;

  constructor(message: string, status: number, code?: string, retryable?: boolean) {
    super(message);
    this.name = "ApiError";
    this.status = status;
    this.code = code;
    this.retryable = retryable;
  }
}

function buildHeaders(extra?: Record<string, string>): Record<string, string> {
  const headers: Record<string, string> = {
    "Content-Type": "application/json",
    ...extra,
  };
  if (config.token) {
    headers["Authorization"] = `Bearer ${config.token}`;
  }
  return headers;
}

async function request<T>(path: string, init?: RequestInit): Promise<T> {
  await initApiClient();
  const res = await fetch(`${config.baseUrl}${path}`, {
    ...init,
    headers: buildHeaders(init?.headers as Record<string, string> | undefined),
  });
  if (!res.ok) {
    let detail = `Request failed (${res.status})`;
    let code: string | undefined;
    let retryable: boolean | undefined;
    try {
      const body = await res.json();
      if (body?.detail) detail = String(body.detail);
      if (body?.code) code = String(body.code);
      if (typeof body?.retryable === "boolean") retryable = body.retryable;
    } catch {
      // ignore non-JSON body
    }
    throw new ApiError(detail, res.status, code, retryable);
  }
  return res.json() as Promise<T>;
}

export interface StreamCallbacks {
  onStart?: (payload: {
    request_id: string;
    conversation: ConversationSummary;
    user_message: ChatMessage;
    assistant_message: ChatMessage;
  }) => void;
  onAction?: (action: ActionCard) => void;
  onDelta?: (text: string) => void;
  onError?: (err: { code: string; message: string; retryable: boolean }) => void;
  onDone?: (payload: {
    request_id: string;
    status: ChatMessage["status"];
    assistant_message: ChatMessage;
    conversation: ConversationSummary;
  }) => void;
}

export const api = {
  health: () => request<HealthResponse>("/api/health"),
  codeAgentStatus: () => request<CodeAgentStatus>("/api/code-agent/status"),
  askCodeAgent: (question: string) =>
    request<CodeAgentAnswer>("/api/code-agent/ask", {
      method: "POST",
      body: JSON.stringify({ question }),
    }),

  listConversations: (query = "") =>
    request<ConversationSummary[]>(
      `/api/conversations${query ? `?q=${encodeURIComponent(query)}` : ""}`,
    ),
  createConversation: (title = "New chat", model?: string) =>
    request<ConversationSummary>("/api/conversations", {
      method: "POST",
      body: JSON.stringify({ title, model }),
    }),
  getConversation: (id: string) => request<ConversationDetail>(`/api/conversations/${id}`),
  renameConversation: (id: string, title: string) =>
    request<ConversationSummary>(`/api/conversations/${id}`, {
      method: "PATCH",
      body: JSON.stringify({ title }),
    }),
  deleteConversation: (id: string) =>
    request<{ deleted: boolean; id: string }>(`/api/conversations/${id}`, {
      method: "DELETE",
    }),

  async streamMessage(
    conversationId: string,
    body: {
      content: string;
      model?: string;
      document_ids?: string[];
      request_id: string;
      source?: "text" | "voice";
      speak_reply?: boolean;
      platform?: DevicePlatform;
    },
    callbacks: StreamCallbacks,
    signal?: AbortSignal,
  ): Promise<void> {
    await initApiClient();
    const res = await fetch(`${config.baseUrl}/api/conversations/${conversationId}/messages/stream`, {
      method: "POST",
      headers: buildHeaders({ Accept: "text/event-stream" }),
      body: JSON.stringify(body),
      signal,
    });
    if (!res.ok || !res.body) {
      let detail = `Failed to reach Claus backend (${res.status})`;
      try {
        const errBody = await res.json();
        if (errBody?.detail) detail = String(errBody.detail);
      } catch {
        // ignore
      }
      throw new ApiError(detail, res.status, undefined, res.status >= 500);
    }

    const reader = res.body.getReader();
    const decoder = new TextDecoder();
    let buffer = "";

    const dispatchBlock = (block: string) => {
      const lines = block.split("\n");
      let eventName = "message";
      const dataLines: string[] = [];
      for (const line of lines) {
        if (line.startsWith("event:")) eventName = line.slice(6).trim();
        else if (line.startsWith("data:")) dataLines.push(line.slice(5).trim());
      }
      if (!dataLines.length) return;
      try {
        const parsed = JSON.parse(dataLines.join("\n"));
        if (eventName === "start") callbacks.onStart?.(parsed);
        else if (eventName === "action") callbacks.onAction?.(parsed.action);
        else if (eventName === "delta") callbacks.onDelta?.(parsed.text || "");
        else if (eventName === "error") callbacks.onError?.(parsed);
        else if (eventName === "done") callbacks.onDone?.(parsed);
      } catch {
        // ignore malformed chunk
      }
    };

    while (true) {
      const { value, done } = await reader.read();
      if (done) break;
      buffer += decoder.decode(value, { stream: true });
      const parts = buffer.split("\n\n");
      buffer = parts.pop() ?? "";
      for (const part of parts) {
        if (part.trim()) dispatchBlock(part);
      }
    }
    if (buffer.trim()) dispatchBlock(buffer);
  },

  listDocuments: () => request<DocumentLibraryResponse>("/api/documents"),
  setDocumentsFolder: (path: string) =>
    request<{ configured: boolean; folder: string | null; document_count: number }>(
      "/api/documents/folder",
      { method: "POST", body: JSON.stringify({ path }) },
    ),
  async uploadDocuments(files: File[]): Promise<DocumentLibraryResponse> {
    await initApiClient();
    const form = new FormData();
    files.forEach((file) => form.append("files", file));
    const headers: Record<string, string> = { Accept: "application/json" };
    if (config.token) headers.Authorization = `Bearer ${config.token}`;
    const res = await fetch(`${config.baseUrl}/api/documents/upload`, {
      method: "POST",
      headers,
      body: form,
    });
    if (!res.ok) {
      let detail = `Request failed (${res.status})`;
      try {
        const body = await res.json();
        if (body?.detail) {
          detail = Array.isArray(body.detail)
            ? body.detail.map((item: { msg?: string }) => item.msg ?? "Invalid upload").join(", ")
            : String(body.detail);
        }
      } catch {
        // Preserve the HTTP status if the backend returned a non-JSON error.
      }
      throw new ApiError(detail, res.status);
    }
    return res.json() as Promise<DocumentLibraryResponse>;
  },
  deleteDocument: (id: string) =>
    request<{ deleted: boolean; id: string }>(`/api/documents/${encodeURIComponent(id)}`, {
      method: "DELETE",
    }),
  documentModelStatus: () => request<LocalDocumentModelStatus>("/api/documents/model"),
  trainDocumentModel: () =>
    request<TrainingJob>("/api/documents/train", { method: "POST" }),

  cancelStream: (requestId: string) =>
    request<{ request_id: string; cancelled: boolean }>("/api/chat/cancel", {
      method: "POST",
      body: JSON.stringify({ request_id: requestId }),
    }),

  executeAction: (actionType: string, target?: string, conversationId?: string) =>
    request<ActionCard>("/api/actions/execute", {
      method: "POST",
      body: JSON.stringify({
        action_type: actionType,
        target: target ?? null,
        conversation_id: conversationId ?? null,
        platform: detectDevicePlatform(),
      }),
    }),

  confirmAction: (confirmationToken: string, confirmed: boolean, confirmationPhrase?: string) =>
    request<ActionCard>("/api/actions/confirm", {
      method: "POST",
      body: JSON.stringify({
        confirmation_token: confirmationToken,
        confirmed,
        confirmation_phrase: confirmationPhrase ?? null,
        platform: detectDevicePlatform(),
      }),
    }),

  listActionHistory: (limit = 30) => request<ActionCard[]>(`/api/actions/history?limit=${limit}`),
  listSites: (query = "") =>
    request<SiteItem[]>(`/api/sites${query ? `?q=${encodeURIComponent(query)}` : ""}`),

  listNotes: () => request<NoteItem[]>("/api/notes"),
  createNote: (text: string) =>
    request<NoteItem>("/api/notes", { method: "POST", body: JSON.stringify({ text }) }),
  updateNote: (id: string, text: string) =>
    request<NoteItem>(`/api/notes/${id}`, { method: "PATCH", body: JSON.stringify({ text }) }),
  deleteNote: (id: string) => request<{ deleted: boolean }>(`/api/notes/${id}`, { method: "DELETE" }),

  listReminders: () => request<ReminderItem[]>("/api/reminders"),
  createReminder: (text: string, due_at: string) =>
    request<ReminderItem>("/api/reminders", {
      method: "POST",
      body: JSON.stringify({ text, due_at }),
    }),
  deleteReminder: (id: string) =>
    request<{ deleted: boolean }>(`/api/reminders/${id}`, { method: "DELETE" }),

  listTimers: () => request<TimerItem[]>("/api/timers"),
  createTimer: (payload: { label?: string; duration_seconds?: number; duration_text?: string }) =>
    request<TimerItem>("/api/timers", { method: "POST", body: JSON.stringify(payload) }),
  cancelTimer: (id: string) =>
    request<TimerItem>(`/api/timers/${id}/cancel`, { method: "POST" }),
  deleteTimer: (id: string) =>
    request<{ deleted: boolean }>(`/api/timers/${id}`, { method: "DELETE" }),

  listNotifications: () => request<NotificationItem[]>("/api/notifications"),
  markNotificationsRead: () =>
    request<{ marked_read: number }>("/api/notifications/read", { method: "POST" }),

  learningStats: () => request<LearningStats>("/api/learning/stats"),
  listLearningExamples: () => request<LearningExample[]>("/api/learning/examples"),
  addLearningExample: (text: string, intent: string, source: "text" | "speech" | "feedback" = "text") =>
    request<LearningExample>("/api/learning/examples", {
      method: "POST",
      body: JSON.stringify({ text, intent, source }),
    }),
  deleteLearningExample: (id: number) =>
    request<{ deleted: boolean }>(`/api/learning/examples/${id}`, { method: "DELETE" }),
  predictIntent: (text: string) =>
    request<LearningPrediction>("/api/learning/predict", {
      method: "POST",
      body: JSON.stringify({ text }),
    }),
  retrainLearning: () => request<LearningStats>("/api/learning/retrain", { method: "POST" }),
  importLegacyLearning: () =>
    request<{ imported: number; stats: LearningStats }>("/api/learning/import-legacy", {
      method: "POST",
    }),

  voiceStatus: () => request<VoiceStatus>("/api/voice/status"),
  voiceListen: (language?: string) =>
    request<{ transcript: string; cancelled: boolean; empty?: boolean }>("/api/voice/listen", {
      method: "POST",
      body: JSON.stringify({ timeout_seconds: 6, phrase_time_limit: 10, language }),
    }),
  voiceCancel: () => request<{ cancelled: boolean }>("/api/voice/cancel", { method: "POST" }),
  voiceSpeak: (text: string) =>
    request<{ speaking: boolean }>("/api/voice/speak", {
      method: "POST",
      body: JSON.stringify({ text }),
    }),
  voiceStopSpeaking: () =>
    request<{ stopped: boolean }>("/api/voice/stop-speaking", { method: "POST" }),

  getMetrics: () => request<MetricsResponse>("/api/metrics"),
  getSettings: () => request<SettingsStatus>("/api/settings"),
  updatePreferences: (updates: Partial<Preferences>) =>
    request<Preferences>("/api/settings/preferences", {
      method: "PATCH",
      body: JSON.stringify(updates),
    }),
  setApiKey: (apiKey: string) =>
    request<{ configured: boolean; source: string }>("/api/settings/api-key", {
      method: "POST",
      body: JSON.stringify({ api_key: apiKey }),
    }),
  clearApiKey: () =>
    request<{ removed: boolean; configured: boolean; source: string }>("/api/settings/api-key", {
      method: "DELETE",
    }),
  setOpenRouterKey: (apiKey: string) =>
    request<{ configured: boolean; source: string }>("/api/settings/openrouter-key", {
      method: "POST",
      body: JSON.stringify({ api_key: apiKey }),
    }),
  clearOpenRouterKey: () =>
    request<{ removed: boolean; configured: boolean; source: string }>(
      "/api/settings/openrouter-key",
      { method: "DELETE" },
    ),
};
