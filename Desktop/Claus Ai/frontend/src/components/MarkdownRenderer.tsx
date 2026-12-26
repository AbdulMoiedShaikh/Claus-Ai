import { useMemo, useState } from "react";
import ReactMarkdown from "react-markdown";
import remarkGfm from "remark-gfm";
import rehypeSanitize from "rehype-sanitize";
import hljs from "highlight.js/lib/common";
import { Check, Copy } from "lucide-react";

interface MarkdownRendererProps {
  content: string;
}

function CodeBlock({ language, code }: { language?: string; code: string }) {
  const [copied, setCopied] = useState(false);

  const highlighted = useMemo(() => {
    try {
      if (language && hljs.getLanguage(language)) {
        return hljs.highlight(code, { language }).value;
      }
      return hljs.highlightAuto(code).value;
    } catch {
      return code
        .replace(/&/g, "&amp;")
        .replace(/</g, "&lt;")
        .replace(/>/g, "&gt;");
    }
  }, [code, language]);

  const handleCopy = async () => {
    try {
      await navigator.clipboard.writeText(code);
      setCopied(true);
      setTimeout(() => setCopied(false), 1600);
    } catch {
      // ignore clipboard errors
    }
  };

  return (
    <div className="my-4 overflow-hidden rounded-xl border border-line bg-canvas">
      <div className="flex items-center justify-between border-b border-line bg-surface px-3.5 py-2">
        <span className="font-mono text-[11px] font-medium uppercase tracking-wide text-muted">
          {language || "code"}
        </span>
        <button
          type="button"
          onClick={() => void handleCopy()}
          className="flex items-center gap-1.5 rounded-md border border-line bg-canvas px-2 py-0.5 text-[11px] font-medium text-muted transition-colors hover:bg-well hover:text-ink"
        >
          {copied ? (
            <>
              <Check className="size-3 text-rose-brand" />
              Copied
            </>
          ) : (
            <>
              <Copy className="size-3" />
              Copy
            </>
          )}
        </button>
      </div>
      <pre className="overflow-x-auto p-3.5 text-[12.5px] leading-relaxed font-mono">
        <code
          className={language ? `hljs language-${language}` : "hljs"}
          dangerouslySetInnerHTML={{ __html: highlighted }}
        />
      </pre>
    </div>
  );
}

export function MarkdownRenderer({ content }: MarkdownRendererProps) {
  return (
    <div className="text-[14.5px] leading-[1.68] text-ink space-y-3 break-words">
      <ReactMarkdown
        remarkPlugins={[remarkGfm]}
        rehypePlugins={[rehypeSanitize]}
        components={{
          h1: ({ children }) => (
            <h2 className="font-display text-[20px] font-bold tracking-tight text-ink pt-2">
              {children}
            </h2>
          ),
          h2: ({ children }) => (
            <h3 className="font-display text-[17px] font-semibold tracking-tight text-ink pt-2">
              {children}
            </h3>
          ),
          h3: ({ children }) => (
            <h4 className="font-display text-[15px] font-semibold text-ink pt-1.5">{children}</h4>
          ),
          p: ({ children }) => <p className="text-ink/95">{children}</p>,
          ul: ({ children }) => <ul className="space-y-1.5 pl-5 list-disc marker:text-rose-brand">{children}</ul>,
          ol: ({ children }) => <ol className="space-y-1.5 pl-5 list-decimal marker:text-rose-brand marker:font-mono marker:text-[12px]">{children}</ol>,
          li: ({ children }) => <li className="pl-0.5">{children}</li>,
          a: ({ href, children }) => (
            <a
              href={href}
              target="_blank"
              rel="noopener noreferrer"
              className="text-rose-brand underline decoration-rose-border underline-offset-2 hover:text-rose-brand-hover"
            >
              {children}
            </a>
          ),
          blockquote: ({ children }) => (
            <blockquote className="border-l-2 border-rose-brand bg-rose-soft/50 rounded-r-lg px-3.5 py-2 text-mid italic">
              {children}
            </blockquote>
          ),
          table: ({ children }) => (
            <div className="my-4 overflow-x-auto rounded-2xl border border-line bg-surface shadow-[0_1px_3px_rgb(20_22_27/0.04)]">
              <table className="w-full border-collapse text-left text-[13px]">{children}</table>
            </div>
          ),
          thead: ({ children }) => (
            <thead className="border-b border-line bg-canvas/70 text-[12px] font-display font-semibold text-ink">
              {children}
            </thead>
          ),
          th: ({ children }) => <th className="px-4 py-2.5">{children}</th>,
          td: ({ children }) => (
            <td className="border-t border-line px-4 py-2.5 align-top text-ink/90">{children}</td>
          ),
          code: ({ className, children, ...props }) => {
            const match = /language-([\w-]+)/.exec(className || "");
            const raw = String(children ?? "").replace(/\n$/, "");
            const isBlock = Boolean(match) || raw.includes("\n");
            if (isBlock) {
              return <CodeBlock language={match?.[1]} code={raw} />;
            }
            return (
              <code
                {...props}
                className="rounded-md border border-line bg-well/80 px-1.5 py-0.5 font-mono text-[12.5px] text-rose-brand-hover"
              >
                {children}
              </code>
            );
          },
          hr: () => <hr className="my-4 border-line" />,
        }}
      >
        {content}
      </ReactMarkdown>
    </div>
  );
}
