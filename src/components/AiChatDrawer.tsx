import { useEffect, useRef, useState } from 'react';
import {
  Brain,
  ExternalLink,
  Globe,
  Loader2,
  Plus,
  Send,
  X,
  Zap,
} from 'lucide-react';
import type { ChatMessage, ChatPersona, GeminiMode, LinkItem } from '../types/linksphere';

interface AiChatDrawerProps {
  open: boolean;
  onClose: () => void;
  contextLink: LinkItem | null;
  onClearContextLink: () => void;
  messages: ChatMessage[];
  persona: ChatPersona;
  mode: GeminiMode;
  onChangePersona: (p: ChatPersona) => void;
  onChangeMode: (m: GeminiMode) => void;
  onSendMessage: (text: string) => Promise<void>;
  onNewThread: () => void;
  isSending: boolean;
  error: string;
}

const PERSONAS: Array<{ id: ChatPersona; label: string }> = [
  { id: 'curator', label: 'Curator' },
  { id: 'analyst', label: 'Analyst' },
  { id: 'summarizer', label: 'Summarizer' },
];

const MODES: Array<{ id: GeminiMode; label: string; icon: typeof Zap }> = [
  { id: 'fast', label: 'Fast', icon: Zap },
  { id: 'search', label: 'Search', icon: Globe },
  { id: 'thinking', label: 'Deep think', icon: Brain },
];

export function AiChatDrawer({
  open,
  onClose,
  contextLink,
  onClearContextLink,
  messages,
  persona,
  mode,
  onChangePersona,
  onChangeMode,
  onSendMessage,
  onNewThread,
  isSending,
  error,
}: AiChatDrawerProps) {
  const [draft, setDraft] = useState('');
  const scrollEndRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (open) {
      scrollEndRef.current?.scrollIntoView({ behavior: 'smooth' });
    }
  }, [open, messages.length, isSending]);

  if (!open) return null;

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    const trimmed = draft.trim();
    if (!trimmed || isSending) return;
    setDraft('');
    await onSendMessage(trimmed);
  }

  return (
    <div className="fixed inset-0 z-50 flex items-end justify-center sm:p-4 animate-fade-in">
      <div
        className="absolute inset-0 bg-slate-950/60 backdrop-blur-xs"
        onClick={onClose}
        aria-hidden="true"
      />

      <aside
        role="dialog"
        aria-modal="true"
        aria-label="LinkSphere Gemini Chat"
        className="relative w-full max-w-2xl h-[82vh] sm:h-[78vh] glass-floating rounded-t-3xl sm:rounded-3xl flex flex-col overflow-hidden animate-sheet-up"
      >
        {/* Drag handle indicator */}
        <div className="pt-2.5 pb-1 flex justify-center sm:hidden">
          <div className="w-10 h-1.5 rounded-full bg-slate-400/50" />
        </div>

        {/* Header */}
        <header className="px-5 py-3.5 border-b border-slate-200/80 dark:border-slate-800/80 flex items-center justify-between gap-3">
          <div>
            <h2 className="font-display text-lg font-semibold tracking-tight text-slate-900 dark:text-slate-100">
              Research assistant
            </h2>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              {mode === 'fast'
                ? 'Fast responses · gemini-3.5-flash-lite'
                : mode === 'search'
                  ? 'Google Search grounded · gemini-helium'
                  : 'High thinking depth · gemini-helium'}
            </p>
          </div>
          <div className="flex items-center gap-1.5">
            <button
              type="button"
              onClick={onNewThread}
              title="New conversation"
              className="min-h-[38px] px-3 rounded-xl text-xs font-medium text-slate-700 dark:text-slate-300 hover:bg-slate-200/60 dark:hover:bg-slate-800/60 inline-flex items-center gap-1.5 transition-colors cursor-pointer"
            >
              <Plus className="w-4 h-4" />
              New
            </button>
            <button
              type="button"
              onClick={onClose}
              aria-label="Close assistant drawer"
              className="min-h-[38px] min-w-[38px] rounded-xl flex items-center justify-center text-slate-500 hover:text-slate-900 dark:hover:text-white hover:bg-slate-200/60 dark:hover:bg-slate-800/60 transition-colors cursor-pointer"
            >
              <X className="w-5 h-5" />
            </button>
          </div>
        </header>

        {/* Role & Mode Controls */}
        <div className="px-5 py-3 border-b border-slate-200/70 dark:border-slate-800/70 flex flex-col sm:flex-row sm:items-center justify-between gap-2.5">
          <div className="flex items-center gap-1 p-1 rounded-xl bg-slate-200/70 dark:bg-slate-900/70">
            {PERSONAS.map((p) => (
              <button
                key={p.id}
                type="button"
                onClick={() => onChangePersona(p.id)}
                className={`px-3 py-1.5 rounded-lg text-xs font-medium transition-colors cursor-pointer whitespace-nowrap ${
                  persona === p.id
                    ? 'bg-white dark:bg-slate-800 text-slate-900 dark:text-sky-300 shadow-xs'
                    : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
                }`}
              >
                {p.label}
              </button>
            ))}
          </div>

          <div className="flex items-center gap-1 p-1 rounded-xl bg-slate-200/70 dark:bg-slate-900/70">
            {MODES.map(({ id, label, icon: Icon }) => (
              <button
                key={id}
                type="button"
                onClick={() => onChangeMode(id)}
                className={`px-2.5 py-1.5 rounded-lg text-xs font-medium inline-flex items-center gap-1.5 transition-colors cursor-pointer whitespace-nowrap ${
                  mode === id
                    ? 'bg-sky-500 text-slate-950'
                    : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
                }`}
              >
                <Icon className="w-3.5 h-3.5" />
                {label}
              </button>
            ))}
          </div>
        </div>

        {/* Linked Context Banner */}
        {contextLink && (
          <div className="px-5 py-2.5 bg-sky-500/10 border-b border-sky-400/20 flex items-center justify-between gap-3">
            <p className="text-xs text-sky-800 dark:text-sky-200 truncate">
              Focused on: <span className="font-medium">{contextLink.title}</span> · {contextLink.domain}
            </p>
            <button
              type="button"
              onClick={onClearContextLink}
              className="text-xs text-sky-700 dark:text-sky-300 hover:underline shrink-0 cursor-pointer"
            >
              Clear
            </button>
          </div>
        )}

        {/* Messages Thread */}
        <div className="flex-1 overflow-y-auto px-5 py-5 space-y-4">
          {messages.length === 0 ? (
            <div className="h-full flex flex-col items-center justify-center text-center px-4 space-y-4">
              <div className="space-y-1.5 max-w-sm">
                <p className="font-display text-lg font-semibold text-slate-900 dark:text-slate-100">
                  Explore your links or the open web
                </p>
                <p className="text-sm text-slate-600 dark:text-slate-400">
                  Switch between Fast replies, live Search grounding, or Deep think reasoning anytime.
                </p>
              </div>
              <div className="flex flex-wrap justify-center gap-2">
                {(contextLink
                  ? [
                      `What are the key ideas behind ${contextLink.title}?`,
                      `Find 3 similar authoritative resources to ${contextLink.domain}`,
                    ]
                  : [
                      'Suggest 4 essential sites for interface craft in 2026',
                      'How should I organize research bookmarks into collections?',
                    ]
                ).map((prompt) => (
                  <button
                    key={prompt}
                    type="button"
                    onClick={() => void onSendMessage(prompt)}
                    className="text-xs text-left px-3.5 py-2.5 rounded-2xl border border-slate-300/80 dark:border-slate-700/80 text-slate-700 dark:text-slate-300 hover:border-sky-400/60 hover:text-sky-700 dark:hover:text-sky-300 transition-colors cursor-pointer"
                  >
                    {prompt}
                  </button>
                ))}
              </div>
            </div>
          ) : (
            messages.map((msg) => (
              <div
                key={msg.id}
                className={`flex ${msg.role === 'user' ? 'justify-end' : 'justify-start'}`}
              >
                <div
                  className={`max-w-[88%] rounded-2xl px-4 py-3 text-sm leading-relaxed space-y-2.5 ${
                    msg.role === 'user'
                      ? 'bg-sky-500 text-slate-950 font-medium'
                      : 'bg-white/80 dark:bg-slate-900/85 border border-slate-200/80 dark:border-slate-800/80 text-slate-900 dark:text-slate-100'
                  }`}
                >
                  {msg.thoughtSummary && (
                    <details className="rounded-xl bg-slate-100 dark:bg-slate-950/60 px-3 py-2 text-xs text-slate-600 dark:text-slate-400">
                      <summary className="cursor-pointer font-medium">Reasoning summary</summary>
                      <p className="mt-1.5 whitespace-pre-wrap">{msg.thoughtSummary}</p>
                    </details>
                  )}
                  <div className="whitespace-pre-wrap">{msg.text}</div>
                  {msg.citations && msg.citations.length > 0 && (
                    <div className="pt-2 border-t border-slate-200/70 dark:border-slate-800 space-y-1">
                      <p className="text-[11px] text-slate-500 dark:text-slate-400">Sources</p>
                      <div className="flex flex-wrap gap-x-3 gap-y-1">
                        {msg.citations.slice(0, 5).map((src) => (
                          <a
                            key={src.url}
                            href={src.url}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="inline-flex items-center gap-1 text-xs text-sky-700 dark:text-sky-300 hover:underline max-w-[240px] truncate"
                          >
                            <ExternalLink className="w-3 h-3 shrink-0" />
                            <span className="truncate">{src.title || src.url}</span>
                          </a>
                        ))}
                      </div>
                    </div>
                  )}
                </div>
              </div>
            ))
          )}

          {isSending && (
            <div className="flex justify-start">
              <div className="rounded-2xl px-4 py-3 bg-white/80 dark:bg-slate-900/85 border border-slate-200/80 dark:border-slate-800/80 inline-flex items-center gap-2 text-sm text-slate-500">
                <Loader2 className="w-4 h-4 animate-spin text-sky-500" />
                {mode === 'thinking' ? 'Thinking deeply…' : mode === 'search' ? 'Searching web…' : 'Responding…'}
              </div>
            </div>
          )}

          {error && (
            <p className="text-xs text-rose-600 dark:text-rose-400 px-2">{error}</p>
          )}
          <div ref={scrollEndRef} />
        </div>

        {/* Composer */}
        <form
          onSubmit={(e) => void handleSubmit(e)}
          className="p-3.5 border-t border-slate-200/80 dark:border-slate-800/80 flex items-center gap-2"
        >
          <input
            type="text"
            value={draft}
            onChange={(e) => setDraft(e.target.value)}
            placeholder="Ask a follow-up question…"
            aria-label="Message Gemini assistant"
            className="flex-1 min-h-[44px] px-4 rounded-2xl bg-slate-200/60 dark:bg-slate-900/80 text-sm text-slate-900 dark:text-slate-100 placeholder:text-slate-500 focus:outline-none focus:ring-2 focus:ring-sky-400/50"
          />
          <button
            type="submit"
            disabled={!draft.trim() || isSending}
            aria-label="Send message"
            className="min-h-[44px] min-w-[44px] rounded-2xl bg-sky-500 hover:bg-sky-400 disabled:opacity-45 text-slate-950 flex items-center justify-center transition-colors cursor-pointer shrink-0"
          >
            <Send className="w-4 h-4" />
          </button>
        </form>
      </aside>
    </div>
  );
}
