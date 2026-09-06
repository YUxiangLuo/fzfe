import type { ReactNode } from 'react';
import { useLocation } from 'react-router';
import { PageErrorBoundary } from './PageErrorBoundary';

export function RouteErrorBoundary({ children }: { children: ReactNode }) {
    const location = useLocation();
    return (
        <PageErrorBoundary resetKey={`${location.pathname}${location.search}${location.hash}`}>
            {children}
        </PageErrorBoundary>
    );
}
