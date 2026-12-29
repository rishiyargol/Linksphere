import { ArrowUpRight, Compass, FolderKanban, Home, MessageSquare, Search, Star } from 'lucide-react';
import type { LinkItem, NavTab } from '../types/linksphere';
import { hexToRgba } from '../lib/colors';

interface FloatingDockProps {
  activeTab: NavTab;
  onSelectTab: (tab: NavTab) => void;
  lastOpenedLink: LinkItem | null;
  onReopenLastLink: (link: LinkItem) => void;
  onOpenAiDrawer: () => void;
}

const NAV_ITEMS: Array<{ id: NavTab; label: string; icon: typeof Home }> = [
  { id: 'home', label: 'Home', icon: Home },
  { id: 'user', label: 'Rate', icon: Star },
  { id: 'discover', label: 'Discover', icon: Compass },
  { id: 'collections', label: 'Collections', icon: FolderKanban },
  { id: 'search', label: 'Search', icon: Search },
];

export function FloatingDock({
  activeTab,
  onSelectTab,
  lastOpenedLink,
  onReopenLastLink,
  onOpenAiDrawer,
}: FloatingDockProps) {
  return (
    <div className="fixed bottom-0 left-0 right-0 z-40 pointer-events-none px-3 sm:px-6 pb-safe flex flex-col items-center gap-2">
      {/* Small floating panel above bottom bar showing last opened link + AI drawer trigger */}
      <div className="pointer-events-auto w-full max-w-md flex items-center gap-2">
        {lastOpenedLink ? (
          <button
            type="button"
            onClick={() => onReopenLastLink(lastOpenedLink)}
            className="flex-1 min-w-0 glass-floating rounded-2xl px-3 py-2 flex items-center gap-3 hover:border-sky-400/50 transition-all active:scale-[0.99] cursor-pointer text-left"
          >
            <span
              aria-hidden="true"
              className="w-8 h-8 rounded-xl shrink-0 flex items-center justify-center text-white font-display font-bold text-xs"
              style={{
                background: `linear-gradient(135deg, ${lastOpenedLink.coverColor}, #0B1221)`,
                boxShadow: `0 6px 16px -6px ${hexToRgba(lastOpenedLink.coverColor, 0.7)}`,
              }}
            >
              {lastOpenedLink.domain.slice(0, 2).toUpperCase()}
            </span>
            <div className="min-w-0 flex-1">
              <p className="text-[11px] text-slate-500 dark:text-slate-400 leading-none mb-0.5 truncate">
                Last opened · {lastOpenedLink.domain}
              </p>
              <p className="text-xs sm:text-sm font-medium text-slate-900 dark:text-slate-100 truncate">
                {lastOpenedLink.title}
              </p>
            </div>
            <ArrowUpRight className="w-4 h-4 text-sky-500 dark:text-sky-400 shrink-0" />
          </button>
        ) : (
          <div className="flex-1" />
        )}

        <button
          type="button"
          onClick={onOpenAiDrawer}
          aria-label="Open Gemini research chat"
          className="glass-floating h-[48px] px-3.5 rounded-2xl flex items-center gap-2 text-xs sm:text-sm font-medium text-slate-900 dark:text-slate-100 hover:border-sky-400/60 hover:text-sky-600 dark:hover:text-sky-300 transition-all whitespace-nowrap shrink-0 cursor-pointer"
        >
          <MessageSquare className="w-4 h-4 text-sky-500 dark:text-sky-400" />
          <span>Ask AI</span>
        </button>
      </div>

      {/* Floating Bottom Navigation Bar */}
      <nav
        aria-label="Primary navigation"
        className="pointer-events-auto w-full max-w-lg glass-floating rounded-3xl p-1.5 grid grid-cols-5 gap-1"
      >
        {NAV_ITEMS.map(({ id, label, icon: Icon }) => {
          const isActive = activeTab === id;
          return (
            <button
              key={id}
              type="button"
              onClick={() => onSelectTab(id)}
              aria-current={isActive ? 'page' : undefined}
              className={`min-h-[46px] rounded-2xl flex flex-col items-center justify-center gap-0.5 transition-all cursor-pointer ${
                isActive
                  ? 'bg-sky-500/18 dark:bg-sky-400/18 text-sky-700 dark:text-sky-300'
                  : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100 hover:bg-slate-200/40 dark:hover:bg-slate-800/40'
              }`}
            >
              <Icon className="w-[18px] h-[18px]" strokeWidth={isActive ? 2.25 : 1.75} />
              <span className="text-[11px] font-medium whitespace-nowrap">{label}</span>
            </button>
          );
        })}
      </nav>
    </div>
  );
}
