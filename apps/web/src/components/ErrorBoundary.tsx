import { Component, type ErrorInfo, type ReactNode } from "react";

interface ErrorBoundaryProps {
  readonly children: ReactNode;
}

interface ErrorBoundaryState {
  readonly error: Error | null;
}

/**
 * 顶层错误边界：任一页面在渲染期抛错时，整棵树会被 React 卸载成白屏。
 * 这里把错误信息渲染出来，既能诊断也能避免"白屏没有任何线索"。
 *
 * 注意：只捕获渲染/lifecycle 期错误，事件回调与异步 Promise 的异常需自行处理。
 */
export class ErrorBoundary extends Component<ErrorBoundaryProps, ErrorBoundaryState> {
  override state: ErrorBoundaryState = { error: null };

  static getDerivedStateFromError(error: Error): ErrorBoundaryState {
    return { error };
  }

  override componentDidCatch(error: Error, info: ErrorInfo): void {
    console.error("[ui] render error:", error, info.componentStack);
  }

  override render(): ReactNode {
    const { error } = this.state;
    if (error === null) return this.props.children;

    return (
      <div
        style={{
          minHeight: "100vh",
          padding: "32px 24px",
          background: "#fff",
          color: "#111827",
          fontFamily: "ui-monospace, SFMono-Regular, Menlo, monospace",
          fontSize: 13,
          lineHeight: 1.6,
        }}
      >
        <h2 style={{ margin: "0 0 12px", fontSize: 16, color: "#b91c1c" }}>界面渲染失败</h2>
        <p style={{ margin: "0 0 16px", color: "#4b5563" }}>
          下面这条错误信息就是白屏的原因，把它发给开发者即可定位。
        </p>
        <pre style={{ margin: "0 0 16px", whiteSpace: "pre-wrap", wordBreak: "break-word" }}>
          {error.message}
        </pre>
        <details>
          <summary style={{ cursor: "pointer", color: "#4b5563" }}>堆栈</summary>
          <pre
            style={{ whiteSpace: "pre-wrap", wordBreak: "break-word", fontSize: 12, opacity: 0.75 }}
          >
            {error.stack ?? "(无堆栈)"}
          </pre>
        </details>
        <p style={{ marginTop: 20, color: "#6b7280" }}>
          恢复方式：刷新页面；若仍失败，先在控制台执行 <code>localStorage.clear()</code> 清掉本地
          token 再刷新。
        </p>
      </div>
    );
  }
}
