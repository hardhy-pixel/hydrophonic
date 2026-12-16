import { Component, type ReactNode } from 'react'

/**
 * Catches a crash in one screen so the rest of the app (and the tab bar) keeps working.
 * `resetKey` changes on navigation, which clears the error when the user moves on.
 */
export class ErrorBoundary extends Component<{ resetKey: string; children: ReactNode }, { error?: Error; key: string }> {
  state: { error?: Error; key: string } = { key: this.props.resetKey }

  static getDerivedStateFromError(error: Error) {
    return { error }
  }

  static getDerivedStateFromProps(props: { resetKey: string }, state: { error?: Error; key: string }) {
    return props.resetKey !== state.key ? { error: undefined, key: props.resetKey } : null
  }

  componentDidCatch(error: Error) {
    console.error(error)
  }

  render() {
    if (!this.state.error) return this.props.children
    return (
      <div className="page">
        <h1>Something went wrong</h1>
        <p>This screen hit an error. Your data is saved on this device.</p>
        <p className="note">{this.state.error.message}</p>
        <div className="buttons">
          <button className="primary" onClick={() => location.reload()}>
            Reload
          </button>
        </div>
      </div>
    )
  }
}
