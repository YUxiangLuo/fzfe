import { Component, createRef, type ErrorInfo, type ReactNode } from 'react';

interface Props {
    children: ReactNode;
    resetKey?: string;
}
interface State {
    error: Error | null;
}

const isModuleLoadError = (error: Error) =>
    error.name === 'ChunkLoadError'
    || /loading (?:css )?chunk|dynamically imported module|importing a module script|failed to load module script/i.test(error.message);

/** Keeps a failed page recoverable without resetting providers above it. */
export class PageErrorBoundary extends Component<Props, State> {
    override state: State = { error: null };
    private fallbackRef = createRef<HTMLDivElement>();

    static getDerivedStateFromError(error: unknown): State {
        return { error: error instanceof Error ? error : new Error(String(error)) };
    }

    override componentDidCatch(error: Error, info: ErrorInfo) {
        console.error('Page rendering failed', error, info.componentStack);
        this.fallbackRef.current?.focus();
    }

    override componentDidUpdate(previousProps: Props) {
        if (this.state.error && previousProps.resetKey !== this.props.resetKey) {
            this.setState({ error: null });
        }
    }

    override render() {
        const { error } = this.state;
        if (!error) return this.props.children;
        const moduleLoadFailed = isModuleLoadError(error);
        return (
            <div ref={this.fallbackRef} role="alert" tabIndex={-1}
                className="m-6 rounded-xl border border-red-200 bg-white p-8 text-gray-900 shadow-sm">
                <h2 className="text-xl font-semibold">
                    {moduleLoadFailed ? '页面加载失败' : '页面暂时无法显示'}
                </h2>
                <p className="mt-3 text-gray-600">
                    {moduleLoadFailed
                        ? '请检查网络连接后刷新页面，重新加载页面内容。'
                        : '可以重试当前页面，或通过导航进入其他页面。仍无法恢复时，请刷新页面。'}
                </p>
                <p className="mt-2 text-sm text-gray-600">刷新可能丢失尚未保存的输入。</p>
                <div className="mt-6 flex gap-3">
                    {!moduleLoadFailed && (
                        <button type="button" onClick={() => this.setState({ error: null })}
                            className="rounded-lg bg-blue-700 px-4 py-2 font-medium text-white hover:bg-blue-800 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue-700">
                            重试当前页面
                        </button>
                    )}
                    <button type="button" onClick={() => window.location.reload()}
                        className="rounded-lg border border-gray-300 px-4 py-2 font-medium hover:bg-gray-50 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue-700">
                        刷新页面
                    </button>
                </div>
            </div>
        );
    }
}
