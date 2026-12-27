import {
  Activity,
  Bell,
  Brain,
  Code2,
  Globe,
  Info,
  Menu,
  MessageSquare,
  PanelLeft,
  Settings,
  StickyNote,
  Timer,
} from "lucide-react";
import { cn } from "@/lib/cn";
import type { NavSection } from "@/types/api";

interface NavRailProps {
  active: NavSection;
  onSelect: (section: NavSection) => void;
  sidebarOpen: boolean;
  onToggleSidebar: () => void;
  unreadNotifications: number;
  pendingReminders: number;
  activeTimers: number;
  geminiConfigured: boolean;
}

const NAV_ITEMS: { id: NavSection; label: string; icon: typeof MessageSquare }[] = [
  { id: "chat", label: "Chat", icon: MessageSquare },
  { id: "notes", label: "Notes", icon: StickyNote },
  { id: "reminders", label: "Reminders", icon: Bell },
  { id: "timers", label: "Timers", icon: Timer },
  { id: "code", label: "Code AI", icon: Code2 },
  { id: "learning", label: "Intent Hub", icon: Brain },
  { id: "sites", label: "Websites", icon: Globe },
  { id: "visualizer", label: "Performance", icon: Activity },
];

const BOTTOM_ITEMS: { id: NavSection; label: string; icon: typeof Settings }[] = [
  { id: "settings", label: "Settings", icon: Settings },
  { id: "about", label: "About", icon: Info },
];

export function NavRail({
  active,
  onSelect,
  sidebarOpen,
  onToggleSidebar,
  unreadNotifications,
  pendingReminders,
  activeTimers,
  geminiConfigured,
}: NavRailProps) {
  const badgeFor = (id: NavSection): number => {
    if (id === "reminders") return pendingReminders || unreadNotifications;
    if (id === "timers") return activeTimers;
    return 0;
  };

  return (
    <>
      {/* Desktop slim 64px left icon-only nav rail */}
      <nav
        aria-label="Primary navigation"
        className="hidden md:flex w-16 shrink-0 flex-col items-center border-r border-line bg-surface py-4 select-none"
      >
        {/* Rose brand sparkle glyph */}
        <button
          type="button"
          onClick={() => onSelect("chat")}
          title="Claus AI"
          aria-label="Claus AI Home"
          className="mb-5 flex size-10 items-center justify-center overflow-hidden rounded-xl border border-line bg-white p-1 transition-colors hover:border-rose-border"
        >
          <img src="/claus-logo.png" alt="" className="size-full object-contain" />
        </button>

        {/* Sidebar toggle when in Chat */}
        <button
          type="button"
          onClick={onToggleSidebar}
          title={sidebarOpen ? "Hide chat history" : "Show chat history"}
          aria-label={sidebarOpen ? "Hide chat history" : "Show chat history"}
          aria-pressed={sidebarOpen}
          className={cn(
            "mb-3 flex size-9 items-center justify-center rounded-lg transition-colors",
            sidebarOpen ? "bg-well text-ink" : "text-muted hover:bg-well hover:text-ink",
          )}
        >
          <PanelLeft className="size-[18px]" strokeWidth={1.8} />
        </button>

        <div className="my-1 h-px w-7 bg-line" />

        {/* Main navigation */}
        <div className="mt-2 flex flex-1 flex-col items-center gap-1.5 w-full">
          {NAV_ITEMS.map(({ id, label, icon: Icon }) => {
            const isActive = active === id;
            const badge = badgeFor(id);
            return (
              <button
                key={id}
                type="button"
                onClick={() => onSelect(id)}
                title={label}
                aria-label={label}
                aria-current={isActive ? "page" : undefined}
                className={cn(
                  "relative flex h-10 w-full items-center justify-center transition-colors",
                  isActive ? "text-rose-brand" : "text-muted hover:text-ink",
                )}
              >
                {isActive && (
                  <span
                    aria-hidden
                    className="absolute left-0 top-2 bottom-2 w-[3px] rounded-r-full bg-rose-brand"
                  />
                )}
                <span
                  className={cn(
                    "relative flex size-9 items-center justify-center rounded-lg transition-colors",
                    isActive ? "bg-rose-soft" : "hover:bg-well",
                  )}
                >
                  <Icon className="size-[19px]" strokeWidth={isActive ? 2.1 : 1.75} />
                  {badge > 0 && (
                    <span className="absolute -top-0.5 -right-0.5 flex min-w-4 h-4 items-center justify-center rounded-full bg-rose-brand px-1 font-mono text-[9px] font-semibold text-white">
                      {badge > 9 ? "9+" : badge}
                    </span>
                  )}
                </span>
              </button>
            );
          })}
        </div>

        {/* Bottom settings / about + status dot */}
        <div className="flex flex-col items-center gap-1.5 w-full pt-3 border-t border-line">
          {BOTTOM_ITEMS.map(({ id, label, icon: Icon }) => {
            const isActive = active === id;
            return (
              <button
                key={id}
                type="button"
                onClick={() => onSelect(id)}
                title={label}
                aria-label={label}
                aria-current={isActive ? "page" : undefined}
                className={cn(
                  "relative flex h-10 w-full items-center justify-center transition-colors",
                  isActive ? "text-rose-brand" : "text-muted hover:text-ink",
                )}
              >
                {isActive && (
                  <span
                    aria-hidden
                    className="absolute left-0 top-2 bottom-2 w-[3px] rounded-r-full bg-rose-brand"
                  />
                )}
                <span
                  className={cn(
                    "relative flex size-9 items-center justify-center rounded-lg transition-colors",
                    isActive ? "bg-rose-soft" : "hover:bg-well",
                  )}
                >
                  <Icon className="size-[19px]" strokeWidth={isActive ? 2.1 : 1.75} />
                  {id === "settings" && !geminiConfigured && (
                    <span
                      title="Gemini API key not configured"
                      className="absolute top-1.5 right-1.5 size-2 rounded-full bg-amber-500 ring-2 ring-surface"
                    />
                  )}
                </span>
              </button>
            );
          })}
        </div>
      </nav>

      {/* Mobile / narrow window top bar */}
      <header className="flex md:hidden h-13 shrink-0 items-center gap-2 border-b border-line bg-surface px-3">
        <button
          type="button"
          onClick={onToggleSidebar}
          aria-label="Toggle navigation and history"
          className="flex size-9 items-center justify-center rounded-lg text-muted hover:bg-well hover:text-ink"
        >
          <Menu className="size-5" />
        </button>
        <div className="flex items-center gap-2 mr-auto">
          <span className="flex size-7 items-center justify-center overflow-hidden rounded-lg border border-line bg-white p-0.5">
            <img src="/claus-logo.png" alt="" className="size-full object-contain" />
          </span>
          <span className="font-display text-[15px] font-bold tracking-tight">Claus AI</span>
        </div>
        <div className="flex items-center gap-1 overflow-x-auto no-scrollbar">
          {[...NAV_ITEMS.slice(0, 5), BOTTOM_ITEMS[0]].map(({ id, label, icon: Icon }) => (
            <button
              key={id}
              type="button"
              onClick={() => onSelect(id)}
              aria-label={label}
              title={label}
              className={cn(
                "flex size-8 items-center justify-center rounded-lg transition-colors",
                active === id ? "bg-rose-soft text-rose-brand" : "text-muted hover:bg-well",
              )}
            >
              <Icon className="size-4" />
            </button>
          ))}
        </div>
      </header>
    </>
  );
}
