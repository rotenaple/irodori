import React from 'react';

interface ErrorBoundaryState {
  error: Error | null;
}

export class ErrorBoundary extends React.Component<React.PropsWithChildren, ErrorBoundaryState> {
  state: ErrorBoundaryState = { error: null };

  static getDerivedStateFromError(error: Error): ErrorBoundaryState {
    return { error };
  }

  componentDidCatch(error: Error, info: React.ErrorInfo) {
    console.error('Unhandled application error', error, info.componentStack);
  }

  render() {
    if (this.state.error) {
      return (
        <div className="h-full flex items-center justify-center bg-white p-6">
          <div className="max-w-md w-full rounded-2xl border border-slate-200 shadow-sm p-6 space-y-4">
            <h1 className="text-lg font-bold text-slate-800">Something went wrong</h1>
            <p className="text-sm text-slate-500">
              The current image or palette could not be rendered. Reload to start over.
            </p>
            <pre className="text-xs bg-slate-50 rounded-lg p-3 overflow-auto text-red-600">
              {this.state.error.message}
            </pre>
            <button
              onClick={() => window.location.reload()}
              className="w-full bg-ink text-white rounded-xl py-3 font-bold uppercase tracking-widest text-ui-xs hover:bg-black"
            >
              Reload
            </button>
          </div>
        </div>
      );
    }

    return this.props.children;
  }
}
