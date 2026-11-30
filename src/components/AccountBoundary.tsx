import { Component, type ReactNode } from 'react'

type State = { failed: boolean }

// Keeps a failed account chunk (new deploy, flaky network) from taking the whole tunnel down with it.
export class AccountBoundary extends Component<{ children: ReactNode }, State> {
  state: State = { failed: false }

  static getDerivedStateFromError(): State {
    return { failed: true }
  }

  componentDidCatch(error: unknown) {
    console.error(error)
  }

  render() {
    if (this.state.failed) {
      return (
        <section className="group">
          <h2>Account</h2>
          <p className="muted">Account sign-in is unavailable right now.</p>
        </section>
      )
    }
    return this.props.children
  }
}
