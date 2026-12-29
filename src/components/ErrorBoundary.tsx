import { Component, type ErrorInfo, type ReactNode } from 'react';
import { RefreshCw } from 'lucide-react';

interface Props {
  children: ReactNode;
}

interface State {
  hasError: boolean;
  message: string;
}

export class ErrorBoundary extends Component<Props, State> {
  state: State = {
    hasError: false,
    message: '',
  };

  static getDerivedStateFromError(error: Error): State {
    return {
      hasError: true,
      message: error.message || 'An unexpected error occurred.',
    };
  }

  componentDidCatch(error: Error, info: ErrorInfo) {
    console.error('LinkSphere UI Error:', error, info.componentStack);
  }

  render() {
    if (!this.state.hasError) {
      return this.props.children;
    }

    let friendly = 'Something went wrong while rendering LinkSphere.';
    try {
      const parsed = JSON.parse(this.state.message);
      if (parsed?.error) {
        friendly = `Cloud sync encountered an issue: ${parsed.error}`;
      }
    } catch {
      if (this.state.message.length < 220) {
        friendly = this.state.message;
      }
    }

    return (
      <div className="min-h-screen flex items-center justify-center p-6 bg-[#F4F7FB] dark:bg-[#070B14] text-slate-900 dark:text-slate-100">
        <div className="max-w-md w-full rounded-3xl glass-panel p-8 text-center">
          <h1 className="font-display text-2xl font-bold tracking-tight mb-2">
            Unable to display this view
          </h1>
          <p className="text-sm text-slate-600 dark:text-slate-400 mb-6">{friendly}</p>
          <button
            type="button"
            onClick={() => this.setState({ hasError: false, message: '' })}
            className="inline-flex items-center gap-2 px-5 py-2.5 rounded-xl bg-sky-500 text-slate-950 font-semibold text-sm hover:bg-sky-400 transition-colors cursor-pointer"
          >
            <RefreshCw className="w-4 h-4" />
            Reload View
          </button>
        </div>
      </div>
    );
  }
}
