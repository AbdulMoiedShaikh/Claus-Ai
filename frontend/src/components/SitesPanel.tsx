import { useMemo, useState } from "react";
import { ExternalLink, Globe, Search, XCircle } from "lucide-react";
import type { SiteItem } from "@/types/api";

interface SitesPanelProps {
  sites: SiteItem[];
  onOpenSite: (name: string) => Promise<void>;
  onCloseSite: (name: string) => Promise<void>;
}

export function SitesPanel({ sites, onOpenSite, onCloseSite }: SitesPanelProps) {
  const [query, setQuery] = useState("");
  const [busyName, setBusyName] = useState<string | null>(null);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return sites;
    return sites.filter(
      (s) => s.name.toLowerCase().includes(q) || s.domain.toLowerCase().includes(q),
    );
  }, [sites, query]);

  const run = async (name: string, fn: (n: string) => Promise<void>) => {
    setBusyName(name);
    try {
      await fn(name);
    } finally {
      setBusyName(null);
    }
  };

  return (
    <div className="mx-auto w-full max-w-[760px] px-5 py-8">
      <div className="flex items-center gap-2 text-rose-brand font-display text-[11px] font-semibold uppercase tracking-[0.08em]">
        <Globe className="size-3.5" />
        <span>Website Directory</span>
      </div>
      <h1 className="mt-1 font-display text-[30px] font-bold tracking-tight text-ink">
        Known Websites
      </h1>
      <p className="mt-1 text-[14px] text-muted">
        {sites.length} pre-indexed sites from <code className="font-mono text-[12px]">data/sites.py</code>.
        Open in your default browser or close matching Safari/Chrome tabs.
      </p>

      <div className="relative mt-6">
        <Search className="pointer-events-none absolute left-3.5 top-3 size-4 text-subtle" />
        <input
          type="search"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder="Search websites (e.g. GitHub, YouTube, MDN)..."
          aria-label="Search known websites"
          className="h-10 w-full rounded-xl border border-line bg-surface pl-10 pr-4 text-[14px] text-ink placeholder:text-subtle focus:border-rose-brand focus:outline-none"
        />
      </div>

      <div className="mt-5 grid grid-cols-1 sm:grid-cols-2 gap-2.5">
        {filtered.map((site) => (
          <div
            key={site.name}
            className="flex items-center justify-between gap-3 rounded-2xl border border-line bg-surface px-4 py-3 transition-colors hover:border-rose-border/80"
          >
            <div className="min-w-0">
              <p className="truncate text-[13.5px] font-semibold text-ink">{site.name}</p>
              <p className="truncate font-mono text-[11px] text-muted">{site.domain}</p>
            </div>
            <div className="flex shrink-0 items-center gap-1.5">
              <button
                type="button"
                disabled={busyName === site.name}
                onClick={() => void run(site.name, onOpenSite)}
                title={`Open ${site.name}`}
                aria-label={`Open ${site.name}`}
                className="flex h-7 items-center gap-1 rounded-full bg-rose-soft px-2.5 text-[11.5px] font-medium text-rose-brand hover:bg-rose-brand hover:text-white disabled:opacity-50"
              >
                <ExternalLink className="size-3" />
                Open
              </button>
              <button
                type="button"
                disabled={busyName === site.name}
                onClick={() => void run(site.name, onCloseSite)}
                title={`Close ${site.name} tab`}
                aria-label={`Close ${site.name} tab`}
                className="flex size-7 items-center justify-center rounded-full border border-line bg-canvas text-muted hover:border-rose-border hover:text-rose-brand disabled:opacity-50"
              >
                <XCircle className="size-3.5" />
              </button>
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}
