export type ActionStatus =
  | "completed"
  | "requires_confirmation"
  | "cancelled"
  | "failed"
  | "running";

export interface ActionCard {
  id: string;
  action_type: string;
  title: string;
  summary: string;
  target?: string | null;
  status: ActionStatus;
  result_message: string;
  requires_confirmation: boolean;
  confirmation_token?: string | null;
  confirmation_phrase?: string | null;
  confirmation_expires_at?: string | null;
  metadata?: Record<string, unknown>;
  created_at: string;
}

export interface ChatMessage {
  id: string;
  conversation_id: string;
  role: "user" | "assistant" | "system";
  content: string;
  status: "complete" | "streaming" | "cancelled" | "error";
  model?: string | null;
  actions: ActionCard[];
  error?: string | null;
  created_at: string;
}

export interface ConversationSummary {
  id: string;
  title: string;
  model: string;
  message_count: number;
  last_message_preview: string;
  created_at: string;
  updated_at: string;
}

export interface ConversationDetail {
  id: string;
  title: string;
  model: string;
  created_at: string;
  updated_at: string;
  messages: ChatMessage[];
}

export interface HealthResponse {
  status: "ok";
  version: string;
  gemini_configured: boolean;
  gemini_source: string;
  openrouter_configured: boolean;
  openrouter_source: string;
  sklearn_available: boolean;
  data_dir: string;
  auth_required: boolean;
  uptime_seconds: number;
}

export interface NoteItem {
  id: string;
  text: string;
  created_at: string;
}

export interface ReminderItem {
  id: string;
  text: string;
  due_at: string;
  created_at: string;
}

export interface TimerItem {
  id: string;
  label: string;
  duration_seconds: number;
  remaining_seconds: number;
  started_at: string;
  ends_at: string;
  status: "running" | "completed" | "cancelled";
}

export interface SiteItem {
  name: string;
  url: string;
  domain: string;
}

export interface LearningExample {
  id: number;
  text: string;
  intent: string;
  source: string;
  created_at: string;
}

export interface LearningPrediction {
  text: string;
  predicted_intent: string | null;
  confidence: number;
  fitted: boolean;
}

export interface LearningStats {
  sklearn_available: boolean;
  error?: string | null;
  fitted: boolean;
  example_count: number;
  intent_count: number;
  intents: { intent: string; count: number }[];
  db_path: string;
  model_path: string;
  legacy_jarvis_example_count: number;
}

export interface VoiceStatus {
  available: boolean;
  speech_recognition_installed: boolean;
  pyaudio_installed: boolean;
  tts_available: boolean;
  retains_audio: boolean;
  always_on_listening: boolean;
  unavailable_reason?: string | null;
}

export interface Preferences {
  model: string;
  wake_phrase_enabled: boolean;
  tts_enabled: boolean;
  ambient_canvas_enabled: boolean;
  retain_audio_consent: boolean;
  speech_language: string;
}

export interface SettingsStatus {
  api_key_configured: boolean;
  api_key_source: string;
  openrouter_key_configured: boolean;
  openrouter_key_source: string;
  keychain_available: boolean;
  available_models: string[];
  gemini_models?: string[];
  openrouter_models?: string[];
  preferences: Preferences;
  storage_paths: Record<string, string>;
  voice: VoiceStatus;
}

export interface CodeAgentStatus {
  connected: boolean;
  model_available: boolean;
  model: string;
  workspace: string;
  message: string;
}

export interface CodeAgentAnswer {
  answer: string;
  model: string;
  context_files: string[];
}

export interface DocumentItem {
  id: string;
  name: string;
  size_bytes: number;
  page_count: number | null;
  created_at: string;
}

export interface TrainingJob {
  status: "idle" | "preparing" | "training" | "complete" | "cancelled" | "error";
  message: string;
  updated_at?: string;
  error?: string | null;
}

export interface LocalDocumentModelStatus {
  model: string;
  platform_supported: boolean;
  mlx_installed: boolean;
  ready: boolean;
  adapter_trained: boolean;
  training: TrainingJob;
  message: string;
}

export interface DocumentLibraryResponse {
  configured: boolean;
  folder: string | null;
  document_count: number;
  documents: DocumentItem[];
  model: LocalDocumentModelStatus;
  uploaded?: DocumentItem[];
  errors?: { name: string; error: string }[];
  training?: TrainingJob | null;
}

export interface NotificationItem {
  id: string;
  kind: string;
  title: string;
  message: string;
  read: boolean;
  created_at: string;
}

export interface MetricsResponse {
  conversations: number;
  messages: number;
  user_messages: number;
  assistant_messages: number;
  actions_total: number;
  action_breakdown: { action_type: string; count: number }[];
  daily_messages: { day: string; count: number }[];
  notes_count: number;
  reminders_count: number;
  active_timers: number;
  total_timers: number;
  known_sites_count: number;
  learning_examples: number;
  learning_intents: number;
  learning_fitted: boolean;
  learning_intent_breakdown: { intent: string; count: number }[];
  gemini_configured: boolean;
  uptime_seconds: number;
}

export type NavSection =
  | "chat"
  | "notes"
  | "reminders"
  | "timers"
  | "learning"
  | "sites"
  | "visualizer"
  | "code"
  | "settings"
  | "about";

export type VoicePhase =
  | "idle"
  | "requesting_permission"
  | "listening"
  | "transcribing"
  | "processing"
  | "error";
