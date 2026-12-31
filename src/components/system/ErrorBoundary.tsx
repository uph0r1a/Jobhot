import i18n from '../../i18n';
import { Component, type ErrorInfo, type ReactNode } from 'react';
import { useLocation } from 'react-router-dom';
import Button from '../ui/Button';
import SystemPage from '../ui/SystemPage';
import { reportError } from '../../lib/errorReporting';

/** A lazy page that cannot be fetched: the visitor still holds the old page while the server already has a new build with new file names (DEP-08). */
export const isChunkLoadError = (error: unknown): boolean => {
    const text = error instanceof Error ? `${error.name} ${error.message}` : String(error);
    return /Failed to fetch dynamically imported module|Importing a module script failed|error loading dynamically imported module|ChunkLoadError|Loading chunk \d+ failed/i.test(text);
};

interface BoundaryProps {
    children: ReactNode;
    /** Changes with every navigation; the boundary forgets its error when it changes, so one broken page does not break the rest of the site. */
    resetKey?: string;
}

interface BoundaryState {
    error: unknown;
    failed: boolean;
}

/** 500: a page threw while rendering (or its code could not be loaded). It replaces the page with a message and the way out, and sends the error to the tracker if the visitor agreed. */
export class ErrorBoundary extends Component<BoundaryProps, BoundaryState> {
    override state: BoundaryState = { error: null, failed: false };

    static getDerivedStateFromError(error: unknown): BoundaryState {
        return { error, failed: true };
    }

    override componentDidCatch(error: unknown, info: ErrorInfo): void {
        reportError(error);
        if (import.meta.env.DEV) console.error(error, info.componentStack);
    }

    override componentDidUpdate(previous: BoundaryProps): void {
        if (this.state.failed && previous.resetKey !== this.props.resetKey) this.setState({ error: null, failed: false });
    }

    override render(): ReactNode {
        if (!this.state.failed) return this.props.children;

        const outdated = isChunkLoadError(this.state.error);
        return (
            <SystemPage
                code="500"
                standalone
                title={outdated ? i18n.t('Đã có phiên bản mới của JobHot') : i18n.t('Đã xảy ra lỗi')}
                actions={
                    <>
                        <Button size="lg" onClick={() => window.location.reload()}>
                            {i18n.t('Tải lại trang')}
                        </Button>
                        <Button as="a" href="/" size="lg" variant="secondary">
                            {i18n.t('Về trang chủ')}
                        </Button>
                    </>
                }
            >
                {outdated
                    ? i18n.t('Trang này cần tải một phần mới của ứng dụng. Hãy tải lại trang để tiếp tục.')
                    : i18n.t('Trang bị lỗi và chưa hiển thị được. Dữ liệu của bạn không bị mất. Hãy tải lại trang; nếu lỗi còn, vui lòng thử lại sau ít phút.')}
            </SystemPage>
        );
    }
}

/** The boundary of the whole app: inside the router so that moving to another page clears the error. */
export const RouteErrorBoundary = ({ children }: { children: ReactNode }) => {
    const { key, pathname } = useLocation();
    return <ErrorBoundary resetKey={`${key}${pathname}`}>{children}</ErrorBoundary>;
};
