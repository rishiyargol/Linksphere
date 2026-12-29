interface ToastProps {
  message: string | null;
}

export function Toast({ message }: ToastProps) {
  if (!message) return null;
  return (
    <div
      role="status"
      aria-live="polite"
      className="fixed top-20 left-1/2 -translate-x-1/2 z-[60] pointer-events-none px-5 py-2.5 rounded-2xl glass-floating text-xs sm:text-sm font-medium text-slate-900 dark:text-slate-100 animate-sheet-up whitespace-nowrap"
    >
      {message}
    </div>
  );
}
