import { Component, type ErrorInfo, type ReactNode } from 'react';

interface Props {
  children: ReactNode;
}

interface State {
  hasError: boolean;
  message: string;
}

export default class ErrorBoundary extends Component<Props, State> {
  constructor(props: Props) {
    super(props);
    this.state = { hasError: false, message: '' };
  }

  static getDerivedStateFromError(error: Error): State {
    return {
      hasError: true,
      message: error.message || 'An unexpected runtime error occurred.',
    };
  }

  componentDidCatch(error: Error, info: ErrorInfo): void {
    console.error('Application ErrorBoundary:', error, info);
  }

  render() {
    if (this.state.hasError) {
      return (
        <div className="min-h-screen bg-slate-950 flex items-center justify-center p-6">
          <div className="max-w-lg w-full bg-slate-900 border border-rose-800/70 rounded-lg p-6 space-y-4">
            <h2 className="text-lg font-semibold text-slate-100">
              Runtime Protection Notice
            </h2>
            <p className="text-sm text-slate-300">
              An operation was halted to protect data integrity or permissions.
            </p>
            <pre className="p-3 text-xs font-mono bg-slate-950 text-slate-200 border border-slate-800 rounded-md overflow-x-auto max-h-48">
              {this.state.message}
            </pre>
            <button
              type="button"
              onClick={() => this.setState({ hasError: false, message: '' })}
              className="px-4 py-2 text-xs font-medium text-white bg-blue-600 hover:bg-blue-500 rounded-md"
            >
              Return to Network
            </button>
          </div>
        </div>
      );
    }
    return this.props.children;
  }
}
