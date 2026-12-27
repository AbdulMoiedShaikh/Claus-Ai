import { lazy, Suspense, useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  AlertCircle,
  AppWindow,
  Check,
  Copy,
  KeyRound,
  Layers,
  Loader2,
  Mic,
  Music,
  RefreshCw,
  RotateCcw,
  Sparkles,
  StickyNote,
  Volume2,
  VolumeX,
  X,
} from "lucide-react";
import { AboutPanel } from "@/components/AboutPanel";
import { ActionCard } from "@/components/ActionCard";
import { AmbientTubesCanvas } from "@/components/AmbientTubesCanvas";
import { ConfirmModal } from "@/components/ConfirmModal";
import { ConversationSidebar } from "@/components/ConversationSidebar";
import { DocumentsPanel } from "@/components/DocumentsPanel";
import { LearningPanel } from "@/components/LearningPanel";
import { LoginPage } from "@/components/LoginPage";
import { NavRail } from "@/components/NavRail";
import { NotesPanel } from "@/components/NotesPanel";
import { RadiantPromptInput } from "@/components/RadiantPromptInput";
import { RemindersPanel } from "@/components/RemindersPanel";
import { RightRail } from "@/components/RightRail";
import { SettingsPanel } from "@/components/SettingsPanel";
import { SitesPanel } from "@/components/SitesPanel";
import { TimersPanel } from "@/components/TimersPanel";
import { VisualizerPanel } from "@/components/VisualizerPanel";
import { api, ApiError, restartDesktopBackend } from "@/lib/api";
import { cn } from "@/lib/cn";
import { detectDevicePlatform, platformLabel } from "@/lib/platform";
import {
  isSupabaseConfigured,
  recordActivity,
  startDesktopAuthCallback,
  supabase,
} from "@/lib/supabase";
import type { ActivityDetails, Session } from "@/lib/supabase";
import {
  playMicErrorSound,
  playMicRecognizedSound,
  playMicStartSound,
  playMicStopSound,
} from "@/lib/sounds";
import type {
  ActionCard as ActionCardType,
  ChatMessage,
  ConversationSummary,
  HealthResponse,
  LearningExample,
  LearningStats,
  MetricsResponse,
  NavSection,
  NoteItem,
  NotificationItem,
  Preferences,
  ReminderItem,
  SettingsStatus,
  SiteItem,
  TimerItem,
  VoicePhase,
} from "@/types/api";

const MarkdownRenderer = lazy(() =>
  import("@/components/MarkdownRenderer").then((module) => ({
    default: module.MarkdownRenderer,
  })),
);

const CodeAgentPanel = lazy(() =>
  import("@/components/CodeAgentPanel").then((module) => ({
    default: module.CodeAgentPanel,
  })),
);

const CAPABILITY_CARDS = [
  {
    icon: AppWindow,
    title: "Mac Apps & Sites",
    desc: "Open or close apps, files & known websites",
    prompt: "open website GitHub",
  },
  {
    icon: StickyNote,
    title: "Notes & Reminders",
    desc: "Save local notes & schedule due alerts",
    prompt: "remind me in 15 minutes to take a short break",
  },
  {
    icon: Music,
    title: "Timers & Music",
    desc: "Live countdowns & YouTube Music search",
    prompt: "set timer 5 minutes",
  },
];

const QUICK_FOLLOWUPS = [
  "show notes",
  "show reminders",
  "the time",
  "What can Claus do on macOS?",
];

export function App() {
  const platform = useMemo(() => detectDevicePlatform(), []);
  const [authReady, setAuthReady] = useState(false);
  const [authSession, setAuthSession] = useState<Session | null>(null);
  const [localPreview, setLocalPreview] = useState(false);
  const [authBusy, setAuthBusy] = useState(false);
  const [authError, setAuthError] = useState<string | null>(null);
  const canUseApp = Boolean(authSession || localPreview);
  const [section, setSection] = useState<NavSection>("chat");
  const [sidebarOpen, setSidebarOpen] = useState(true);
  const [answerTab, setAnswerTab] = useState<"answer" | "actions">("answer");

  // Connectivity & config
  const [health, setHealth] = useState<HealthResponse | null>(null);
  const [backendError, setBackendError] = useState<string | null>(null);
  const [settings, setSettings] = useState<SettingsStatus | null>(null);
  const [settingsMessage, setSettingsMessage] = useState<string | null>(null);
  const [settingsError, setSettingsError] = useState<string | null>(null);

  // Conversations & active thread
  const [conversations, setConversations] = useState<ConversationSummary[]>([]);
  const [searchQuery, setSearchQuery] = useState("");
  const [activeConvId, setActiveConvId] = useState<string | null>(null);
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [selectedDocumentIds, setSelectedDocumentIds] = useState<string[]>([]);
  const [loadingThreads, setLoadingThreads] = useState(true);

  // Composer & streaming
  const [composerValue, setComposerValue] = useState("");
  const [isStreaming, setIsStreaming] = useState(false);
  const [activeRequestId, setActiveRequestId] = useState<string | null>(null);
  const abortRef = useRef<AbortController | null>(null);
  const [chatError, setChatError] = useState<string | null>(null);
  const [copiedMsgId, setCopiedMsgId] = useState<string | null>(null);
  const [activeActionId, setActiveActionId] = useState<string | null>(null);
  const scrollBottomRef = useRef<HTMLDivElement>(null);

  // Voice state (always opt-in, never auto-started)
  const [voicePhase, setVoicePhase] = useState<VoicePhase>("idle");
  const [voiceBanner, setVoiceBanner] = useState<string | null>(null);
  const [pendingTranscript, setPendingTranscript] = useState<string | null>(null);
  const [isSpeaking, setIsSpeaking] = useState(false);

  // Productivity & auxiliary data
  const [notes, setNotes] = useState<NoteItem[]>([]);
  const [reminders, setReminders] = useState<ReminderItem[]>([]);
  const [timers, setTimers] = useState<TimerItem[]>([]);
  const [notifications, setNotifications] = useState<NotificationItem[]>([]);
  const [sites, setSites] = useState<SiteItem[]>([]);
  const [learningStats, setLearningStats] = useState<LearningStats | null>(null);
  const [learningExamples, setLearningExamples] = useState<LearningExample[]>([]);
  const [metrics, setMetrics] = useState<MetricsResponse | null>(null);
  const [panelError, setPanelError] = useState<string | null>(null);

  // Destructive confirmation dialog
  const [confirmAction, setConfirmAction] = useState<ActionCardType | null>(null);
  const [confirmBusy, setConfirmBusy] = useState(false);
  const [confirmError, setConfirmError] = useState<string | null>(null);

  // Toast banner for due reminders / action feedback
  const [toast, setToast] = useState<{ message: string; tone?: "info" | "error" } | null>(null);
  const showToast = useCallback((message: string, tone: "info" | "error" = "info") => {
    setToast({ message, tone });
    setTimeout(() => {
      setToast((curr) => (curr?.message === message ? null : curr));
    }, 3600);
  }, []);

  const logCloudActivity = useCallback(
    (eventType: string, details: ActivityDetails) => {
      if (!authSession) return;
      void recordActivity(eventType, platform, details).catch((err: unknown) => {
        showToast(
          err instanceof Error ? err.message : "Could not sync account activity.",
          "error",
        );
      });
    },
    [authSession, platform, showToast],
  );

  useEffect(() => {
    if (!supabase) {
      setAuthReady(true);
      return;
    }

    let active = true;
    let stopDesktopCallback: (() => void) | null = null;
    const { data } = supabase.auth.onAuthStateChange((_event, session) => {
      setAuthSession(session);
      setAuthReady(true);
      if (!session) setLocalPreview(false);
    });

    void (async () => {
      try {
        const stop = await startDesktopAuthCallback(setAuthError);
        if (active) stopDesktopCallback = stop;
        else stop?.();
        const { data: sessionData, error } = await supabase.auth.getSession();
        if (error) throw error;
        if (active) {
          setAuthSession(sessionData.session);
          setAuthReady(true);
        }
      } catch (err) {
        if (active) {
          setAuthError(err instanceof Error ? err.message : "Could not restore sign-in.");
          setAuthReady(true);
        }
      }
    })();

    return () => {
      active = false;
      stopDesktopCallback?.();
      data.subscription.unsubscribe();
    };
  }, []);

  const handleGoogleLogin = async () => {
    if (!supabase) return;
    setAuthError(null);
    setAuthBusy(true);
    try {
      const desktop = typeof window !== "undefined" && Boolean(window.__TAURI_INTERNALS__?.invoke);
      const { data, error } = await supabase.auth.signInWithOAuth({
        provider: "google",
        options: {
          redirectTo: desktop ? "claus://auth/callback" : window.location.origin,
          skipBrowserRedirect: desktop,
          queryParams: { prompt: "select_account" },
        },
      });
      if (error) throw error;
      if (desktop && data.url) {
        const { openUrl } = await import("@tauri-apps/plugin-opener");
        await openUrl(data.url);
      }
    } catch (err) {
      setAuthError(err instanceof Error ? err.message : "Google sign-in could not be started.");
    } finally {
      setAuthBusy(false);
    }
  };

  const handleSignOut = async () => {
    setAuthError(null);
    if (supabase && authSession) {
      const { error } = await supabase.auth.signOut();
      if (error) {
        setAuthError(error.message);
        return;
      }
    }
    setAuthSession(null);
    setLocalPreview(false);
  };

  const refreshProductivity = useCallback(async () => {
    try {
      const [n, r, t, notif] = await Promise.all([
        api.listNotes(),
        api.listReminders(),
        api.listTimers(),
        api.listNotifications(),
      ]);
      setNotes(n);
      setReminders(r);
      setTimers(t);
      setNotifications(notif);
    } catch {
      // keep previous state on transient failure
    }
  }, []);

  const refreshConversations = useCallback(async (q = searchQuery) => {
    try {
      const list = await api.listConversations(q);
      setConversations(list);
    } catch (err) {
      if (err instanceof ApiError) {
        setBackendError(err.message);
      }
    } finally {
      setLoadingThreads(false);
    }
  }, [searchQuery]);

  const refreshMetrics = useCallback(async () => {
    try {
      setMetrics(await api.getMetrics());
    } catch {
      // ignore
    }
  }, []);

  const refreshLearning = useCallback(async () => {
    try {
      const [stats, examples] = await Promise.all([
        api.learningStats(),
        api.listLearningExamples(),
      ]);
      setLearningStats(stats);
      setLearningExamples(examples);
    } catch (err) {
      setPanelError(err instanceof Error ? err.message : "Failed to load learning data.");
    }
  }, []);

  const bootstrap = useCallback(async () => {
    setBackendError(null);
    try {
      const h = await api.health();
      setHealth(h);
      const [s, convs, siteList] = await Promise.all([
        api.getSettings(),
        api.listConversations(""),
        api.listSites(""),
      ]);
      setSettings(s);
      setConversations(convs);
      setSites(siteList);
      await Promise.all([refreshProductivity(), refreshLearning(), refreshMetrics()]);
    } catch (err) {
      setBackendError(
        err instanceof Error
          ? err.message
          : "Unable to connect to the local Claus FastAPI backend.",
      );
    } finally {
      setLoadingThreads(false);
    }
  }, [refreshLearning, refreshMetrics, refreshProductivity]);

  useEffect(() => {
    if (canUseApp) void bootstrap();
    else setLoadingThreads(false);
  }, [bootstrap, canUseApp]);

  // Search conversations debounce
  useEffect(() => {
    if (!health) return;
    const t = setTimeout(() => {
      void refreshConversations(searchQuery);
    }, 180);
    return () => clearTimeout(t);
  }, [searchQuery, health, refreshConversations]);

  // Poll live timers fast when running, slow otherwise
  const hasRunningTimer = timers.some((t) => t.status === "running");
  useEffect(() => {
    if (!health) return;
    const interval = hasRunningTimer ? 1000 : 12000;
    const id = setInterval(() => {
      void refreshProductivity();
    }, interval);
    return () => clearInterval(id);
  }, [health, hasRunningTimer, refreshProductivity]);

  // Refresh visualizer metrics when opened
  useEffect(() => {
    if (section === "visualizer" && health) {
      void refreshMetrics();
    } else if (section === "learning" && health) {
      void refreshLearning();
    }
    setPanelError(null);
  }, [section, health, refreshLearning, refreshMetrics]);

  // Auto-scroll on new messages / streaming deltas
  useEffect(() => {
    if (section === "chat" && messages.length > 0) {
      scrollBottomRef.current?.scrollIntoView({ behavior: "smooth", block: "end" });
    }
  }, [messages, section]);

  // Global macOS keyboard shortcuts
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "n") {
        e.preventDefault();
        setSection("chat");
        setActiveConvId(null);
        setMessages([]);
        setChatError(null);
      } else if (e.key === "Escape") {
        if (confirmAction) {
          setConfirmAction(null);
        } else if (voicePhase === "listening") {
          void handleCancelVoice();
        }
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  });

  const handleSelectConversation = async (id: string) => {
    setSection("chat");
    setChatError(null);
    setActiveConvId(id);
    setAnswerTab("answer");
    setActiveActionId(null);
    try {
      const detail = await api.getConversation(id);
      setMessages(detail.messages);
    } catch (err) {
      setChatError(err instanceof Error ? err.message : "Failed to load conversation.");
    }
  };

  const handleNewChat = () => {
    setSection("chat");
    setActiveConvId(null);
    setMessages([]);
    setChatError(null);
    setPendingTranscript(null);
    setActiveActionId(null);
  };

  const handleRenameConversation = async (id: string, title: string) => {
    try {
      await api.renameConversation(id, title);
      await refreshConversations();
    } catch (err) {
      showToast(err instanceof Error ? err.message : "Rename failed.", "error");
    }
  };

  const handleDeleteConversation = async (id: string) => {
    try {
      await api.deleteConversation(id);
      if (activeConvId === id) {
        setActiveConvId(null);
        setMessages([]);
      }
      await refreshConversations();
    } catch (err) {
      showToast(err instanceof Error ? err.message : "Delete failed.", "error");
    }
  };

  const handleStopStream = async () => {
    if (activeRequestId) {
      try {
        await api.cancelStream(activeRequestId);
      } catch {
        // abort fetch below anyway
      }
    }
    abortRef.current?.abort();
    setIsStreaming(false);
    setActiveRequestId(null);
  };

  const sendPrompt = async (
    overrideText?: string,
    source: "text" | "voice" = "text",
    options?: { speakReply?: boolean },
  ) => {
    const content = (overrideText ?? composerValue).trim();
    if (!content || isStreaming) return;
    const localDocumentMode = selectedDocumentIds.length > 0;
    const shouldSpeak = Boolean(options?.speakReply || source === "voice");

    setSection("chat");
    setChatError(null);
    setPendingTranscript(null);
    setComposerValue("");
    setAnswerTab("answer");

    let targetConvId = activeConvId;
    try {
      if (!targetConvId) {
        const created = await api.createConversation("New chat", settings?.preferences.model);
        targetConvId = created.id;
        setActiveConvId(created.id);
        setConversations((prev) => [created, ...prev]);
      }
    } catch (err) {
      setChatError(err instanceof Error ? err.message : "Could not create conversation.");
      setComposerValue(content);
      return;
    }

    const requestId = crypto.randomUUID();
    const abort = new AbortController();
    abortRef.current = abort;
    setIsStreaming(true);
    setActiveRequestId(requestId);
    if (!localDocumentMode) {
      logCloudActivity("chat.prompt", {
        content,
        conversation_id: targetConvId,
        request_id: requestId,
        source,
        model: settings?.preferences.model ?? null,
      });
    }

    const tempUserId = `temp-u-${requestId}`;
    const tempAsstId = `temp-a-${requestId}`;
    const nowIso = new Date().toISOString();

    setMessages((prev) => [
      ...prev,
      {
        id: tempUserId,
        conversation_id: targetConvId!,
        role: "user",
        content,
        status: "complete",
        actions: [],
        created_at: nowIso,
      },
      {
        id: tempAsstId,
        conversation_id: targetConvId!,
        role: "assistant",
        content: "",
        status: "streaming",
        model: localDocumentMode ? "claus-local-docs" : settings?.preferences.model,
        actions: [],
        created_at: nowIso,
      },
    ]);

    try {
      await api.streamMessage(
        targetConvId,
        {
          content,
          model: settings?.preferences.model,
          document_ids: selectedDocumentIds,
          request_id: requestId,
          source,
          speak_reply: shouldSpeak,
          platform,
        },
        {
          onStart: ({ user_message, assistant_message, conversation }) => {
            setConversations((prev) => [
              conversation,
              ...prev.filter((c) => c.id !== conversation.id),
            ]);
            setMessages((prev) =>
              prev.map((m) =>
                m.id === tempUserId
                  ? user_message
                  : m.id === tempAsstId
                    ? { ...assistant_message, status: "streaming" }
                    : m,
              ),
            );
          },
          onAction: (action) => {
            logCloudActivity("device.action", {
              action_type: action.action_type,
              title: action.title,
              status: action.status,
              target: action.target ?? null,
              result: action.result_message,
              conversation_id: targetConvId,
            });
            setActiveActionId(action.id);
            setMessages((prev) =>
              prev.map((m) =>
                m.id === tempAsstId || (m.role === "assistant" && m.status === "streaming")
                  ? { ...m, actions: [...m.actions, action] }
                  : m,
              ),
            );
            if (action.status === "requires_confirmation") {
              setConfirmAction(action);
              setConfirmError(null);
            }
            void refreshProductivity();
            if (action.action_type === "learn_example") void refreshLearning();
          },
          onDelta: (text) => {
            setMessages((prev) =>
              prev.map((m) =>
                m.id === tempAsstId || (m.role === "assistant" && m.status === "streaming")
                  ? { ...m, content: m.content + text }
                  : m,
              ),
            );
          },
          onError: (err) => {
            setChatError(err.message);
            setMessages((prev) =>
              prev.map((m) =>
                m.id === tempAsstId || (m.role === "assistant" && m.status === "streaming")
                  ? { ...m, status: "error", error: err.message }
                  : m,
              ),
            );
          },
          onDone: ({ assistant_message, conversation }) => {
            if (assistant_message?.content && !localDocumentMode) {
              logCloudActivity("chat.reply", {
                content: assistant_message.content,
                conversation_id: conversation.id,
                message_id: assistant_message.id,
                model: assistant_message.model ?? null,
              });
            }
            setConversations((prev) => [
              conversation,
              ...prev.filter((c) => c.id !== conversation.id),
            ]);
            if (assistant_message) {
              setMessages((prev) =>
                prev.map((m) =>
                  m.id === assistant_message.id || m.id === tempAsstId
                    ? assistant_message
                    : m,
                ),
              );
              if (
                shouldSpeak &&
                assistant_message.status === "complete" &&
                assistant_message.content
              ) {
                setIsSpeaking(true);
              }
            }
            void refreshMetrics();
          },
        },
        abort.signal,
      );
    } catch (err) {
      if ((err as Error).name !== "AbortError") {
        const msg = err instanceof Error ? err.message : "Failed to send message.";
        setChatError(msg);
        setMessages((prev) =>
          prev.map((m) =>
            m.id === tempAsstId || (m.role === "assistant" && m.status === "streaming")
              ? { ...m, status: "error", error: msg }
              : m,
          ),
        );
      } else {
        setMessages((prev) =>
          prev.map((m) =>
            m.id === tempAsstId || (m.role === "assistant" && m.status === "streaming")
              ? { ...m, status: "cancelled" }
              : m,
          ),
        );
      }
    } finally {
      setIsStreaming(false);
      setActiveRequestId(null);
      abortRef.current = null;
    }
  };

  const handleCancelVoice = async () => {
    playMicStopSound();
    try {
      await api.voiceCancel();
    } catch {
      // ignore
    }
    setVoicePhase("idle");
    setVoiceBanner(null);
    setIsSpeaking(false);
  };

  const handleStopSpeaking = async () => {
    try {
      await api.voiceStopSpeaking();
    } catch {
      // ignore
    }
    setIsSpeaking(false);
  };

  const handleReadAloud = async (text: string) => {
    try {
      const res = await api.voiceSpeak(text);
      if (res.speaking) setIsSpeaking(true);
    } catch {
      showToast("Speech synthesis unavailable.", "error");
    }
  };

  const handleMicClick = async () => {
    if (voicePhase === "listening" || voicePhase === "requesting_permission") {
      await handleCancelVoice();
      return;
    }
    if (!settings?.voice.available) {
      playMicErrorSound();
      setVoicePhase("error");
      setVoiceBanner(
        settings?.voice.unavailable_reason ||
          "Microphone capture is unavailable in this environment.",
      );
      return;
    }

    // Let the full opening chime finish before microphone capture begins.
    void handleStopSpeaking();
    playMicStartSound();
    setVoicePhase("listening");
    setVoiceBanner("Listening... Speak now — Claus will send and answer automatically.");
    await new Promise((resolve) => setTimeout(resolve, 320));

    try {
      const res = await api.voiceListen(settings.preferences.speech_language);
      if (res.cancelled) {
        setVoicePhase("idle");
        setVoiceBanner(null);
        return;
      }
      if (!res.transcript) {
        playMicErrorSound();
        setVoicePhase("idle");
        setVoiceBanner("No speech was detected. Click the mic and try again.");
        return;
      }
      // Hands-free: play confirmation chime, send immediately, and speak Claus's reply aloud!
      playMicRecognizedSound();
      setVoicePhase("idle");
      setPendingTranscript(null);
      setVoiceBanner(`Heard: "${res.transcript}"`);
      setTimeout(() => {
        setVoiceBanner((curr) => (curr === `Heard: "${res.transcript}"` ? null : curr));
      }, 3000);
      await sendPrompt(res.transcript, "voice", { speakReply: true });
    } catch (err) {
      playMicErrorSound();
      setVoicePhase("error");
      setVoiceBanner(
        err instanceof Error
          ? err.message
          : "Microphone permission was denied or speech recognition failed.",
      );
    }
  };

  const handleConfirmShutdown = async (phrase: string) => {
    if (!confirmAction?.confirmation_token) return;
    setConfirmBusy(true);
    setConfirmError(null);
    try {
      const updated = await api.confirmAction(
        confirmAction.confirmation_token,
        true,
        phrase,
      );
      logCloudActivity("device.action", {
        action_type: updated.action_type,
        status: updated.status,
        target: updated.target ?? null,
        result: updated.result_message,
        confirmation: "confirmed",
      });
      setMessages((prev) =>
        prev.map((m) => ({
          ...m,
          actions: m.actions.map((a) => (a.id === confirmAction.id ? updated : a)),
        })),
      );
      setConfirmAction(null);
      showToast(updated.result_message);
    } catch (err) {
      setConfirmError(err instanceof Error ? err.message : "Confirmation failed.");
    } finally {
      setConfirmBusy(false);
    }
  };

  const handleCancelShutdown = async () => {
    if (confirmAction?.confirmation_token) {
      try {
        const updated = await api.confirmAction(confirmAction.confirmation_token, false);
        logCloudActivity("device.action", {
          action_type: updated.action_type,
          status: updated.status,
          target: updated.target ?? null,
          result: updated.result_message,
          confirmation: "cancelled",
        });
        setMessages((prev) =>
          prev.map((m) => ({
            ...m,
            actions: m.actions.map((a) => (a.id === confirmAction.id ? updated : a)),
          })),
        );
      } catch {
        // ignore if already expired
      }
    }
    setConfirmAction(null);
    setConfirmError(null);
  };

  const threadActions = useMemo(
    () => messages.flatMap((m) => m.actions || []),
    [messages],
  );

  const latestUserQuestion = useMemo(() => {
    for (let i = messages.length - 1; i >= 0; i--) {
      if (messages[i].role === "user") return messages[i].content;
    }
    return "";
  }, [messages]);

  const unreadNotifications = notifications.filter((n) => !n.read).length;

  const handleCopyMessage = async (id: string, text: string) => {
    try {
      await navigator.clipboard.writeText(text);
      setCopiedMsgId(id);
      setTimeout(() => setCopiedMsgId(null), 1500);
    } catch {
      showToast("Clipboard unavailable.", "error");
    }
  };

  const handleModelChange = async (model: string) => {
    try {
      const prefs = await api.updatePreferences({ model });
      setSettings((s) => (s ? { ...s, preferences: prefs } : s));
    } catch (err) {
      showToast(err instanceof Error ? err.message : "Could not update model.", "error");
    }
  };

  const currentModel = settings?.preferences.model || "gemini-2.5-flash";
  const availableModels = settings?.available_models || [currentModel];
  const geminiConfigured = Boolean(health?.gemini_configured || settings?.api_key_configured);
  const openrouterConfigured = Boolean(
    health?.openrouter_configured || settings?.openrouter_key_configured,
  );
  const activeProviderConfigured = currentModel.includes("/")
    ? openrouterConfigured
    : geminiConfigured;
  const visibleCapabilityCards =
    platform === "macos"
      ? CAPABILITY_CARDS
      : [
          {
            icon: AppWindow,
            title: "Websites",
            desc: "Open known websites from Claus",
            prompt: "open website GitHub",
          },
          ...CAPABILITY_CARDS.slice(1),
        ];

  if (!authReady) {
    return (
      <main className="flex min-h-full items-center justify-center bg-canvas">
        <Loader2 className="size-6 animate-spin text-rose-brand" aria-label="Loading sign-in" />
      </main>
    );
  }

  if (!canUseApp) {
    return (
      <LoginPage
        configured={isSupabaseConfigured}
        busy={authBusy}
        error={authError}
        platform={platform}
        onGoogleLogin={handleGoogleLogin}
        onLocalPreview={() => setLocalPreview(true)}
      />
    );
  }

  return (
    <div className="flex h-svh w-full flex-col md:flex-row overflow-hidden bg-canvas text-ink">
      {/* LEFT: Slim 64px Icon Nav Rail (+ mobile top bar) */}
      <NavRail
        active={section}
        onSelect={(s) => setSection(s)}
        sidebarOpen={sidebarOpen}
        onToggleSidebar={() => setSidebarOpen((o) => !o)}
        unreadNotifications={unreadNotifications}
        pendingReminders={reminders.length}
        activeTimers={timers.filter((t) => t.status === "running").length}
        geminiConfigured={geminiConfigured || openrouterConfigured}
      />

      {/* Toggleable conversation sidebar */}
      {sidebarOpen && section === "chat" && (
        <div className="hidden md:flex h-full shrink-0">
          <ConversationSidebar
            conversations={conversations}
            activeId={activeConvId}
            searchQuery={searchQuery}
            onSearchChange={setSearchQuery}
            onSelect={(id) => void handleSelectConversation(id)}
            onCreate={handleNewChat}
            onRename={handleRenameConversation}
            onDelete={handleDeleteConversation}
            loading={loadingThreads}
          />
        </div>
      )}

      {/* CENTER: Main content column */}
      <main className="relative flex-1 min-w-0 h-full overflow-y-auto">
        {/* Backend connection failure banner */}
        {backendError && (
          <div className="sticky top-0 z-30 border-b border-rose-border bg-rose-soft px-4 py-2.5">
            <div className="mx-auto flex max-w-[760px] flex-wrap items-center justify-between gap-2 text-[13px]">
              <span className="flex items-center gap-2 text-rose-brand font-medium">
                <AlertCircle className="size-4 shrink-0" />
                {backendError}
              </span>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => void bootstrap()}
                  className="flex h-7 items-center gap-1 rounded-full border border-rose-border bg-surface px-3 text-[11.5px] font-medium text-ink hover:bg-well"
                >
                  <RefreshCw className="size-3" /> Retry
                </button>
                <button
                  type="button"
                  onClick={async () => {
                    await restartDesktopBackend();
                    await bootstrap();
                  }}
                  className="flex h-7 items-center gap-1 rounded-full bg-rose-brand px-3 text-[11.5px] font-medium text-white hover:bg-rose-brand-hover"
                >
                  Restart Backend
                </button>
              </div>
            </div>
          </div>
        )}

        {/* Toast feedback */}
        {toast && (
          <div
            role="status"
            className={cn(
              "fixed top-4 right-4 z-50 rounded-xl border px-4 py-2.5 text-[13px] font-medium shadow-md",
              toast.tone === "error"
                ? "border-rose-border bg-rose-soft text-rose-brand"
                : "border-line bg-surface text-ink",
            )}
          >
            {toast.message}
          </div>
        )}

        {/* Quick Stop Speaking pill while Claus talks aloud */}
        {isSpeaking && (
          <button
            type="button"
            onClick={() => void handleStopSpeaking()}
            className="fixed bottom-5 right-5 z-40 flex h-9 items-center gap-2 rounded-full border border-rose-border bg-rose-soft px-4 text-[12.5px] font-medium text-rose-brand shadow-md transition-colors hover:bg-rose-brand hover:text-white"
          >
            <VolumeX className="size-4" />
            Stop speaking
          </button>
        )}

        {section === "chat" && (
          <>
            <div className="relative z-20 flex justify-center px-5 pt-4">
              <DocumentsPanel onSelectionChange={setSelectedDocumentIds} />
            </div>
            {messages.length === 0 ? (
              /* ── First-run / Empty State ("How can I help?") with Radiant Prompt Input ── */
              <div className="relative flex min-h-full flex-col items-center justify-center px-5 py-12 overflow-hidden">
                <AmbientTubesCanvas
                  enabled={Boolean(settings?.preferences.ambient_canvas_enabled)}
                />
                <div className="relative z-10 flex w-full max-w-[700px] flex-col items-center gap-8">
                  <div className="text-center space-y-3">
                    <div className="inline-flex items-center gap-1.5 rounded-full border border-rose-border bg-rose-soft px-3 py-1 font-display text-[11px] font-semibold uppercase tracking-[0.08em] text-rose-brand">
                      <Sparkles className="size-3" />
                      Claus AI for {platformLabel(platform)}
                    </div>
                    <h1 className="font-display text-[40px] sm:text-[52px] font-bold leading-[1.08] tracking-[-0.03em] text-ink">
                      How can I help?
                    </h1>
                    <p className="mx-auto max-w-md text-[15px] text-muted leading-relaxed">
                      Ask Claus anything, or manage websites, notes, reminders, timers, and music on{" "}
                      {platformLabel(platform)}. Mac app and file controls are currently available
                      only on macOS.
                    </p>
                  </div>

                  {/* Missing API key notice (local commands still work!) */}
                  {health && !activeProviderConfigured && (
                    <div className="flex w-full items-center justify-between gap-3 rounded-2xl border border-rose-border bg-rose-soft px-4 py-3 text-[13px]">
                      <div className="flex items-center gap-2.5 text-ink">
                        <KeyRound className="size-4 shrink-0 text-rose-brand" />
                        <span>
                          {currentModel.includes("/")
                            ? "No OpenRouter API key configured for Nemotron. Local Mac commands still work."
                            : "No Gemini API key configured. Local Mac commands still work."}
                        </span>
                      </div>
                      <button
                        type="button"
                        onClick={() => setSection("settings")}
                        className="shrink-0 rounded-full bg-rose-brand px-3 py-1 text-[12px] font-medium text-white hover:bg-rose-brand-hover"
                      >
                        Configure
                      </button>
                    </div>
                  )}

                  {/* Voice transcript review before send */}
                  {pendingTranscript && (
                    <div className="w-full rounded-2xl border border-rose-border bg-surface p-3.5 shadow-xs">
                      <div className="flex items-center justify-between gap-2 mb-1.5">
                        <span className="flex items-center gap-1.5 font-display text-[11px] font-semibold uppercase tracking-[0.06em] text-rose-brand">
                          <Mic className="size-3.5" /> Review recognized transcript
                        </span>
                        <button
                          type="button"
                          onClick={() => setPendingTranscript(null)}
                          className="text-muted hover:text-ink"
                          aria-label="Discard transcript"
                        >
                          <X className="size-3.5" />
                        </button>
                      </div>
                      <p className="text-[14px] text-ink mb-2.5">&ldquo;{pendingTranscript}&rdquo;</p>
                      <div className="flex justify-end gap-2">
                        <button
                          type="button"
                          onClick={() => {
                            setComposerValue(pendingTranscript);
                            setPendingTranscript(null);
                          }}
                          className="h-7 rounded-full border border-line px-3 text-[12px] text-ink hover:bg-well"
                        >
                          Edit first
                        </button>
                        <button
                          type="button"
                          onClick={() => void sendPrompt(pendingTranscript, "voice")}
                          className="h-7 rounded-full bg-rose-brand px-3.5 text-[12px] font-medium text-white hover:bg-rose-brand-hover"
                        >
                          Send command
                        </button>
                      </div>
                    </div>
                  )}

                  {voiceBanner && (
                    <div className="flex w-full items-center justify-between gap-2 rounded-xl border border-line bg-surface px-3.5 py-2 text-[12.5px] text-muted">
                      <span className="flex items-center gap-2">
                        {voicePhase === "listening" && (
                          <Loader2 className="size-3.5 animate-spin text-rose-brand" />
                        )}
                        {voiceBanner}
                      </span>
                      <button
                        type="button"
                        onClick={() => {
                          setVoiceBanner(null);
                          setVoicePhase("idle");
                        }}
                        aria-label="Dismiss voice notice"
                      >
                        <X className="size-3.5" />
                      </button>
                    </div>
                  )}

                  <RadiantPromptInput
                    variant="hero"
                    value={composerValue}
                    onChange={setComposerValue}
                    onSubmit={(v) => void sendPrompt(v)}
                    onStop={() => void handleStopStream()}
                    isStreaming={isStreaming}
                    model={currentModel}
                    availableModels={availableModels}
                    onModelChange={(m) => void handleModelChange(m)}
                    geminiConfigured={geminiConfigured}
                    openrouterConfigured={openrouterConfigured}
                    documentMode={selectedDocumentIds.length > 0}
                    voicePhase={voicePhase}
                    voiceAvailable={Boolean(settings?.voice.available)}
                    voiceUnavailableReason={settings?.voice.unavailable_reason}
                    onMicClick={() => void handleMicClick()}
                    placeholder="Ask anything, or try 'open GitHub', 'note ...', 'set timer 5 minutes'..."
                  />

                  {/* Capabilities Grid */}
                  <div className="grid w-full grid-cols-1 sm:grid-cols-3 gap-3">
                    {visibleCapabilityCards.map(({ icon: Icon, title, desc, prompt }) => (
                      <button
                        key={title}
                        type="button"
                        onClick={() => setComposerValue(prompt)}
                        className="group rounded-2xl border border-line bg-surface p-4 text-left transition-all hover:border-rose-border hover:bg-rose-soft/40 shadow-[0_1px_3px_rgb(20_22_27/0.03)]"
                      >
                        <span className="flex size-8 items-center justify-center rounded-lg bg-well text-ink group-hover:bg-rose-soft group-hover:text-rose-brand transition-colors">
                          <Icon className="size-4" />
                        </span>
                        <h3 className="mt-3 font-display text-[14px] font-semibold text-ink">
                          {title}
                        </h3>
                        <p className="mt-0.5 text-[12px] text-muted leading-snug">{desc}</p>
                      </button>
                    ))}
                  </div>
                </div>
              </div>
            ) : (
              /* ── Active Answer / Conversation Column (max-760px Perplexity-inspired layout) ── */
              <div className="mx-auto flex min-h-full w-full max-w-[760px] flex-col px-5 pt-7 pb-8">
                {/* Answer Eyebrow + Heading */}
                <div className="flex items-center gap-1.5 text-rose-brand font-display text-[11px] font-semibold uppercase tracking-[0.08em]">
                  <Sparkles className="size-3.5" />
                  <span>Answer</span>
                </div>
                <h1 className="mt-1.5 font-display text-[26px] sm:text-[30px] font-bold leading-tight tracking-[-0.02em] text-ink">
                  {latestUserQuestion || "Conversation"}
                </h1>

                {/* Answer / Actions Tabs with rose underline */}
                <div className="mt-4 flex items-center gap-6 border-b border-line">
                  <button
                    type="button"
                    onClick={() => setAnswerTab("answer")}
                    className={cn(
                      "pb-2.5 text-[13.5px] font-medium transition-colors border-b-2 -mb-px",
                      answerTab === "answer"
                        ? "border-rose-brand text-ink"
                        : "border-transparent text-muted hover:text-ink",
                    )}
                  >
                    Answer
                  </button>
                  <button
                    type="button"
                    onClick={() => setAnswerTab("actions")}
                    className={cn(
                      "flex items-center gap-1.5 pb-2.5 text-[13.5px] font-medium transition-colors border-b-2 -mb-px",
                      answerTab === "actions"
                        ? "border-rose-brand text-ink"
                        : "border-transparent text-muted hover:text-ink",
                    )}
                  >
                    <span>Actions</span>
                    <span className="rounded-full bg-well px-1.5 py-0.5 font-mono text-[10px] text-muted">
                      {threadActions.length}
                    </span>
                  </button>
                </div>

                {/* Source / Action chip strip */}
                {threadActions.length > 0 && answerTab === "answer" && (
                  <div className="mt-4 flex items-center gap-2 overflow-x-auto no-scrollbar pb-1">
                    {threadActions.slice(0, 6).map((act, idx) => {
                      const domain =
                        typeof act.metadata?.domain === "string"
                          ? act.metadata.domain
                          : act.action_type;
                      return (
                        <button
                          key={act.id}
                          type="button"
                          onClick={() => setActiveActionId(act.id)}
                          className={cn(
                            "flex shrink-0 items-center gap-1.5 rounded-full border px-3 py-1 text-[12px] transition-colors",
                            activeActionId === act.id
                              ? "border-rose-border bg-rose-soft text-ink"
                              : "border-line bg-surface text-ink hover:border-rose-border",
                          )}
                        >
                          <span className="font-mono text-[11px] text-muted">{domain}</span>
                          <span className="flex size-4 items-center justify-center rounded-full bg-rose-brand font-mono text-[9.5px] font-semibold text-white">
                            {idx + 1}
                          </span>
                        </button>
                      );
                    })}
                    {threadActions.length > 6 && (
                      <button
                        type="button"
                        onClick={() => setAnswerTab("actions")}
                        className="shrink-0 rounded-full border border-line bg-well px-2.5 py-1 font-mono text-[11px] text-muted hover:text-ink"
                      >
                        +{threadActions.length - 6}
                      </button>
                    )}
                  </div>
                )}

                {/* Main tab body */}
                {answerTab === "actions" ? (
                  <div className="mt-5 space-y-3 flex-1">
                    {threadActions.length === 0 ? (
                      <p className="rounded-2xl border border-line bg-surface p-6 text-center text-[13.5px] text-muted">
                        No validated actions executed in this thread yet.
                      </p>
                    ) : (
                      threadActions.map((act, idx) => (
                        <ActionCard
                          key={act.id}
                          action={act}
                          badgeNumber={idx + 1}
                          highlighted={act.id === activeActionId}
                          onSelect={() => setActiveActionId(act.id)}
                          onRequestConfirm={(a) => {
                            setConfirmAction(a);
                            setConfirmError(null);
                          }}
                        />
                      ))
                    )}
                  </div>
                ) : (
                  <div className="mt-5 flex-1 space-y-6">
                    {messages.map((msg, idx) => {
                      const isUser = msg.role === "user";
                      const prevUserText =
                        !isUser && idx > 0 && messages[idx - 1].role === "user"
                          ? messages[idx - 1].content
                          : "";
                      return (
                        <article key={msg.id} className="space-y-2.5">
                          <div className="flex items-center justify-between gap-2">
                            <div className="flex items-center gap-2">
                              <span
                                className={cn(
                                  "font-display text-[12px] font-semibold uppercase tracking-[0.05em]",
                                  isUser ? "text-muted" : "text-rose-brand",
                                )}
                              >
                                {isUser ? "You" : "Claus"}
                              </span>
                              {msg.model && !isUser && (
                                <span className="rounded-full bg-well px-2 py-0.5 font-mono text-[10px] text-muted">
                                  {msg.model}
                                </span>
                              )}
                              <span className="font-mono text-[10.5px] text-subtle">
                                {new Date(msg.created_at).toLocaleTimeString([], {
                                  hour: "2-digit",
                                  minute: "2-digit",
                                })}
                              </span>
                            </div>

                            {!isUser && msg.content && msg.status !== "streaming" && (
                              <div className="flex items-center gap-1">
                                <button
                                  type="button"
                                  onClick={() => void handleReadAloud(msg.content)}
                                  title="Read aloud"
                                  className="flex h-6 items-center gap-1 rounded-md px-1.5 text-[11px] text-muted hover:bg-well hover:text-ink"
                                >
                                  <Volume2 className="size-3" /> Speak
                                </button>
                                <button
                                  type="button"
                                  onClick={() => void handleCopyMessage(msg.id, msg.content)}
                                  title="Copy reply"
                                  className="flex h-6 items-center gap-1 rounded-md px-1.5 text-[11px] text-muted hover:bg-well hover:text-ink"
                                >
                                  {copiedMsgId === msg.id ? (
                                    <>
                                      <Check className="size-3 text-rose-brand" /> Copied
                                    </>
                                  ) : (
                                    <>
                                      <Copy className="size-3" /> Copy
                                    </>
                                  )}
                                </button>
                                {prevUserText && (
                                  <button
                                    type="button"
                                    disabled={isStreaming}
                                    onClick={() => void sendPrompt(prevUserText)}
                                    title="Retry"
                                    className="flex h-6 items-center gap-1 rounded-md px-1.5 text-[11px] text-muted hover:bg-well hover:text-ink disabled:opacity-40"
                                  >
                                    <RotateCcw className="size-3" /> Retry
                                  </button>
                                )}
                              </div>
                            )}
                          </div>

                          {isUser ? (
                            <div className="rounded-2xl border border-line bg-surface px-4 py-3 text-[14.5px] leading-relaxed text-ink">
                              {msg.content}
                            </div>
                          ) : (
                            <div className="space-y-3">
                              {msg.actions.map((act) => (
                                <ActionCard
                                  key={act.id}
                                  action={act}
                                  highlighted={act.id === activeActionId}
                                  onSelect={() => setActiveActionId(act.id)}
                                  onRequestConfirm={(a) => {
                                    setConfirmAction(a);
                                    setConfirmError(null);
                                  }}
                                />
                              ))}

                              {msg.content ? (
                                <div className="prose-claus">
                                  <Suspense fallback={<p className="text-muted">Loading response…</p>}>
                                    <MarkdownRenderer content={msg.content} />
                                  </Suspense>
                                </div>
                              ) : msg.status === "streaming" ? (
                                <div className="flex items-center gap-2 text-[13px] text-muted py-1">
                                  <Loader2 className="size-4 animate-spin text-rose-brand" />
                                  Thinking...
                                </div>
                              ) : null}

                              {msg.status === "streaming" && msg.content && (
                                <span
                                  aria-hidden
                                  className="inline-block h-4 w-1.5 rounded-xs bg-rose-brand animate-pulse align-middle"
                                />
                              )}

                              {msg.status === "cancelled" && (
                                <p className="font-mono text-[11px] text-subtle">
                                  Response stopped by user.
                                </p>
                              )}

                              {msg.status === "error" && msg.error && (
                                <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-rose-border bg-rose-soft px-3.5 py-2.5 text-[12.5px] text-rose-brand">
                                  <span>{msg.error}</span>
                                  {msg.error.toLowerCase().includes("api key") ? (
                                    <button
                                      type="button"
                                      onClick={() => setSection("settings")}
                                      className="rounded-full bg-rose-brand px-3 py-1 text-[11.5px] font-medium text-white"
                                    >
                                      Open Settings
                                    </button>
                                  ) : prevUserText ? (
                                    <button
                                      type="button"
                                      onClick={() => void sendPrompt(prevUserText)}
                                      className="rounded-full border border-rose-border bg-surface px-3 py-1 text-[11.5px] font-medium text-ink"
                                    >
                                      Retry
                                    </button>
                                  ) : null}
                                </div>
                              )}
                            </div>
                          )}
                        </article>
                      );
                    })}
                    <div ref={scrollBottomRef} />
                  </div>
                )}

                {/* Related quick actions */}
                {!isStreaming && answerTab === "answer" && (
                  <div className="mt-8 pt-5 border-t border-line">
                    <div className="flex items-center gap-1.5 font-display text-[11px] font-semibold uppercase tracking-[0.08em] text-muted mb-2">
                      <Layers className="size-3.5" />
                      <span>Related</span>
                    </div>
                    <div className="divide-y divide-line border-t border-b border-line">
                      {QUICK_FOLLOWUPS.map((q) => (
                        <button
                          key={q}
                          type="button"
                          onClick={() => void sendPrompt(q)}
                          className="group flex w-full items-center justify-between py-2.5 text-left text-[13.5px] text-ink transition-colors hover:bg-surface/70 px-1 rounded-lg"
                        >
                          <span className="flex items-center gap-2.5">
                            <span className="font-mono text-[15px] text-subtle group-hover:text-rose-brand">
                              +
                            </span>
                            <span>{q}</span>
                          </span>
                          <span className="text-subtle group-hover:text-ink">›</span>
                        </button>
                      ))}
                    </div>
                  </div>
                )}

                {/* Inline voice transcript review / error bar */}
                {pendingTranscript && (
                  <div className="mt-5 rounded-2xl border border-rose-border bg-surface p-3.5">
                    <div className="flex items-center justify-between mb-1">
                      <span className="flex items-center gap-1.5 font-display text-[11px] font-semibold uppercase tracking-[0.06em] text-rose-brand">
                        <Mic className="size-3.5" /> Review transcript
                      </span>
                      <button
                        type="button"
                        onClick={() => setPendingTranscript(null)}
                        aria-label="Discard transcript"
                      >
                        <X className="size-3.5 text-muted" />
                      </button>
                    </div>
                    <p className="text-[13.5px] text-ink mb-2">&ldquo;{pendingTranscript}&rdquo;</p>
                    <div className="flex justify-end gap-2">
                      <button
                        type="button"
                        onClick={() => {
                          setComposerValue(pendingTranscript);
                          setPendingTranscript(null);
                        }}
                        className="h-7 rounded-full border border-line px-3 text-[12px] text-ink"
                      >
                        Edit
                      </button>
                      <button
                        type="button"
                        onClick={() => void sendPrompt(pendingTranscript, "voice")}
                        className="h-7 rounded-full bg-rose-brand px-3.5 text-[12px] font-medium text-white"
                      >
                        Send
                      </button>
                    </div>
                  </div>
                )}

                {voiceBanner && (
                  <div className="mt-4 flex items-center justify-between gap-2 rounded-xl border border-line bg-surface px-3.5 py-2 text-[12.5px] text-muted">
                    <span className="flex items-center gap-2">
                      {voicePhase === "listening" && (
                        <Loader2 className="size-3.5 animate-spin text-rose-brand" />
                      )}
                      {voiceBanner}
                    </span>
                    <button
                      type="button"
                      onClick={() => {
                        setVoiceBanner(null);
                        setVoicePhase("idle");
                      }}
                      aria-label="Dismiss"
                    >
                      <X className="size-3.5" />
                    </button>
                  </div>
                )}

                {chatError && (
                  <p className="mt-4 rounded-xl border border-rose-border bg-rose-soft px-3.5 py-2 text-[12.5px] text-rose-brand">
                    {chatError}
                  </p>
                )}

                {/* Bottom composer in normal document flow (never covers the answer!) */}
                <div className="mt-6">
                  <RadiantPromptInput
                    variant="composer"
                    value={composerValue}
                    onChange={setComposerValue}
                    onSubmit={(v) => void sendPrompt(v)}
                    onStop={() => void handleStopStream()}
                    isStreaming={isStreaming}
                    model={currentModel}
                    availableModels={availableModels}
                    onModelChange={(m) => void handleModelChange(m)}
                    geminiConfigured={geminiConfigured}
                    openrouterConfigured={openrouterConfigured}
                    documentMode={selectedDocumentIds.length > 0}
                    voicePhase={voicePhase}
                    voiceAvailable={Boolean(settings?.voice.available)}
                    voiceUnavailableReason={settings?.voice.unavailable_reason}
                    onMicClick={() => void handleMicClick()}
                    placeholder="Ask a follow-up or run a Mac command..."
                  />
                </div>
              </div>
            )}
          </>
        )}

        {section === "notes" && (
          <NotesPanel
            notes={notes}
            error={panelError}
            onCreate={async (text) => {
              setPanelError(null);
              try {
                await api.createNote(text);
                logCloudActivity("notes.created", { content: text });
                await refreshProductivity();
              } catch (err) {
                setPanelError(err instanceof Error ? err.message : "Could not save note.");
              }
            }}
            onUpdate={async (id, text) => {
              setPanelError(null);
              try {
                await api.updateNote(id, text);
                logCloudActivity("notes.updated", { note_id: id, content: text });
                await refreshProductivity();
              } catch (err) {
                setPanelError(err instanceof Error ? err.message : "Could not update note.");
              }
            }}
            onDelete={async (id) => {
              setPanelError(null);
              try {
                await api.deleteNote(id);
                logCloudActivity("notes.deleted", { note_id: id });
                await refreshProductivity();
              } catch (err) {
                setPanelError(err instanceof Error ? err.message : "Could not delete note.");
              }
            }}
          />
        )}

        {section === "reminders" && (
          <RemindersPanel
            reminders={reminders}
            notifications={notifications}
            error={panelError}
            onCreate={async (text, dueAt) => {
              setPanelError(null);
              try {
                await api.createReminder(text, dueAt);
                logCloudActivity("reminders.created", { content: text, due_at: dueAt });
                await refreshProductivity();
                showToast("Reminder scheduled.");
              } catch (err) {
                setPanelError(err instanceof Error ? err.message : "Could not schedule reminder.");
              }
            }}
            onDelete={async (id) => {
              await api.deleteReminder(id);
              logCloudActivity("reminders.deleted", { reminder_id: id });
              await refreshProductivity();
            }}
            onMarkAllRead={async () => {
              await api.markNotificationsRead();
              await refreshProductivity();
            }}
          />
        )}

        {section === "timers" && (
          <TimersPanel
            timers={timers}
            error={panelError}
            onCreate={async (payload) => {
              setPanelError(null);
              try {
                await api.createTimer(payload);
                logCloudActivity("timers.created", {
                  label: payload.label ?? null,
                  duration_text: payload.duration_text ?? null,
                });
                await refreshProductivity();
              } catch (err) {
                setPanelError(err instanceof Error ? err.message : "Invalid timer duration.");
              }
            }}
            onCancel={async (id) => {
              await api.cancelTimer(id);
              logCloudActivity("timers.cancelled", { timer_id: id });
              await refreshProductivity();
            }}
            onDismiss={async (id) => {
              await api.deleteTimer(id);
              logCloudActivity("timers.dismissed", { timer_id: id });
              await refreshProductivity();
            }}
          />
        )}

        {section === "learning" && (
          <LearningPanel
            stats={learningStats}
            examples={learningExamples}
            error={panelError}
            onAdd={async (text, intent) => {
              setPanelError(null);
              try {
                await api.addLearningExample(text, intent, "text");
                await refreshLearning();
                showToast(`Learned "${text}" as ${intent}.`);
              } catch (err) {
                setPanelError(err instanceof Error ? err.message : "Failed to save example.");
              }
            }}
            onDelete={async (id) => {
              await api.deleteLearningExample(id);
              await refreshLearning();
            }}
            onPredict={(text) => api.predictIntent(text)}
            onRetrain={async () => {
              await api.retrainLearning();
              await refreshLearning();
              showToast("Intent model retrained.");
            }}
            onImportLegacy={async () => {
              const res = await api.importLegacyLearning();
              await refreshLearning();
              showToast(`Imported ${res.imported} legacy example(s).`);
            }}
          />
        )}

        {section === "sites" && (
          <SitesPanel
            sites={sites}
            onOpenSite={async (name) => {
              const card = await api.executeAction("open_website", name);
              logCloudActivity("device.action", {
                action_type: card.action_type,
                target: name,
                status: card.status,
                result: card.result_message,
              });
              showToast(card.result_message, card.status === "failed" ? "error" : "info");
            }}
            onCloseSite={async (name) => {
              const card = await api.executeAction("close_website", name);
              logCloudActivity("device.action", {
                action_type: card.action_type,
                target: name,
                status: card.status,
                result: card.result_message,
              });
              showToast(card.result_message, card.status === "failed" ? "error" : "info");
            }}
          />
        )}

        {section === "visualizer" && (
          <VisualizerPanel metrics={metrics} onRefresh={refreshMetrics} />
        )}

        {section === "code" && (
          <Suspense
            fallback={
              <div className="flex min-h-full items-center justify-center">
                <Loader2 className="size-5 animate-spin text-rose-brand" />
              </div>
            }
          >
            <CodeAgentPanel />
          </Suspense>
        )}

        {section === "settings" && (
          <SettingsPanel
            settings={settings}
            statusMessage={settingsMessage}
            error={settingsError}
            accountEmail={authSession?.user.email ?? null}
            deviceLabel={platformLabel(platform)}
            onSignOut={handleSignOut}
            onSaveApiKey={async (key) => {
              setSettingsError(null);
              setSettingsMessage(null);
              try {
                const res = await api.setApiKey(key);
                setSettings(await api.getSettings());
                setHealth(await api.health());
                setSettingsMessage(`Gemini API key saved securely (${res.source}).`);
              } catch (err) {
                setSettingsError(err instanceof Error ? err.message : "Could not save key.");
              }
            }}
            onClearApiKey={async () => {
              setSettingsError(null);
              setSettingsMessage(null);
              await api.clearApiKey();
              setSettings(await api.getSettings());
              setHealth(await api.health());
              setSettingsMessage("Saved Gemini API key removed.");
            }}
            onSaveOpenRouterKey={async (key) => {
              setSettingsError(null);
              setSettingsMessage(null);
              try {
                const res = await api.setOpenRouterKey(key);
                setSettings(await api.getSettings());
                setHealth(await api.health());
                setSettingsMessage(`OpenRouter API key saved securely (${res.source}).`);
              } catch (err) {
                setSettingsError(
                  err instanceof Error ? err.message : "Could not save OpenRouter key.",
                );
              }
            }}
            onClearOpenRouterKey={async () => {
              setSettingsError(null);
              setSettingsMessage(null);
              await api.clearOpenRouterKey();
              setSettings(await api.getSettings());
              setHealth(await api.health());
              setSettingsMessage("Saved OpenRouter API key removed.");
            }}
            onUpdatePrefs={async (updates) => {
              setSettingsError(null);
              const prefs = await api.updatePreferences(updates);
              setSettings((s) => (s ? { ...s, preferences: prefs } : s));
            }}
            onRestartBackend={async () => {
              await restartDesktopBackend();
              await bootstrap();
              setSettingsMessage("Local backend restarted.");
            }}
          />
        )}

        {section === "about" && <AboutPanel health={health} />}
      </main>

      {/* RIGHT: 320px Contextual Rail */}
      {section === "chat" && (
        <RightRail
          actions={threadActions}
          activeActionId={activeActionId}
          onSelectAction={setActiveActionId}
          timers={timers}
          reminders={reminders}
          onOpenSection={(s) => setSection(s)}
          onRequestConfirm={(a) => {
            setConfirmAction(a);
            setConfirmError(null);
          }}
        />
      )}

      {/* Deliberate confirmation modal for destructive macOS actions */}
      {confirmAction && (
        <ConfirmModal
          action={confirmAction}
          busy={confirmBusy}
          error={confirmError}
          onConfirm={(phrase) => void handleConfirmShutdown(phrase)}
          onCancel={() => void handleCancelShutdown()}
        />
      )}
    </div>
  );
}
