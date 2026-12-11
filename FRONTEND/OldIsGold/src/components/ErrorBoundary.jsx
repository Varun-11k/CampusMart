import { Component } from 'react'

class ErrorBoundary extends Component {
  constructor(props) {
    super(props)
    this.state = { failed: false }
  }

  static getDerivedStateFromError() {
    return { failed: true }
  }

  componentDidCatch(error) {
    console.error('CampusMart UI error:', error)
  }

  render() {
    if (this.state.failed) {
      return <main className="form-panel">
        <h1>Something went wrong</h1>
        <p className="form-copy">CampusMart could not display this page. Please refresh and try again.</p>
        <button className="primary-button" type="button" onClick={() => window.location.reload()}>
          Refresh page
        </button>
      </main>
    }

    return this.props.children
  }
}

export default ErrorBoundary
