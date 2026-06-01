import { Component, type ErrorInfo, type ReactNode } from 'react'
import { AlertTriangle, RefreshCw } from 'lucide-react'

interface Props {
  children: ReactNode
  /** Route or feature label shown in the error UI */
  label?: string
  onReset?: () => void
}

interface State {
  error: Error | null
}

export class ErrorBoundary extends Component<Props, State> {
  state: State = { error: null }

  static getDerivedStateFromError(error: Error): State {
    return { error }
  }

  componentDidCatch(error: Error, info: ErrorInfo) {
    console.error(`[ErrorBoundary${this.props.label ? `:${this.props.label}` : ''}]`, error, info)
  }

  handleReset = () => {
    this.setState({ error: null })
    this.props.onReset?.()
  }

  render() {
    if (this.state.error) {
      const msg = this.state.error.message
      const isMinified = msg.includes('Minified React error')
      return (
        <div className="flex h-full min-h-[320px] flex-col items-center justify-center gap-4 p-8 text-center bg-bl-bg">
          <AlertTriangle className="h-10 w-10 text-bl-danger" />
          <div className="max-w-md space-y-2">
            <h2 className="text-lg font-semibold text-bl-text">
              {this.props.label ? `${this.props.label} crashed` : 'Something went wrong'}
            </h2>
            <p className="text-sm text-bl-muted leading-relaxed">
              {isMinified
                ? 'A render loop or unexpected error occurred (React error #185 often means too many nested updates). Try reloading this view.'
                : msg}
            </p>
            {import.meta.env.DEV && (
              <pre className="mt-3 max-h-40 overflow-auto rounded-lg border border-bl-border/60 bg-bl-surface p-3 text-left text-[10px] font-mono text-bl-muted whitespace-pre-wrap">
                {this.state.error.stack}
              </pre>
            )}
          </div>
          <button
            type="button"
            onClick={() => {
              this.handleReset()
              window.location.reload()
            }}
            className="inline-flex items-center gap-2 rounded-lg bg-bl-accent px-4 py-2 text-sm font-medium text-white hover:bg-bl-accent-hover"
          >
            <RefreshCw className="h-4 w-4" />
            Reload app
          </button>
        </div>
      )
    }
    return this.props.children
  }
}
