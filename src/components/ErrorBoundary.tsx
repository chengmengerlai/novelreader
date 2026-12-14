import { Component, type ErrorInfo, type ReactNode } from 'react'

interface ErrorBoundaryProps {
  children: ReactNode
}

interface ErrorBoundaryState {
  hasError: boolean
}

export class ErrorBoundary extends Component<ErrorBoundaryProps, ErrorBoundaryState> {
  state: ErrorBoundaryState = { hasError: false }

  static getDerivedStateFromError(): ErrorBoundaryState {
    return { hasError: true }
  }

  componentDidCatch(error: Error, info: ErrorInfo) {
    console.error('拾页遇到了一个未处理的错误', error, info)
  }

  render() {
    if (this.state.hasError) {
      return (
        <div className="fatal-screen">
          <div className="fatal-card">
            <span className="fatal-eyebrow">SHIYE READER</span>
            <h1>书页被风吹乱了</h1>
            <p>页面遇到了一点意外。刷新一下，故事通常就能继续。</p>
            <button type="button" className="btn btn-primary" onClick={() => window.location.reload()}>
              重新打开拾页
            </button>
          </div>
        </div>
      )
    }
    return this.props.children
  }
}
