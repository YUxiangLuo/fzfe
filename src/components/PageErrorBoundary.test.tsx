/// <reference lib="dom" />
import { lazy, Suspense, useState } from 'react';
import { afterEach, beforeEach, describe, expect, it, spyOn } from 'bun:test';
import { fireEvent, render, waitFor } from '@testing-library/react';
import { Link, MemoryRouter, Route, Routes } from 'react-router';
import { PageErrorBoundary } from './PageErrorBoundary';
import { RouteErrorBoundary } from './RouteErrorBoundary';

let fail = true;
function Page() {
    if (fail) throw new Error('render failed');
    return <p>页面恢复</p>;
}
let log: ReturnType<typeof spyOn>;
beforeEach(() => { fail = true; log = spyOn(console, 'error').mockImplementation(() => {}); });
afterEach(() => log.mockRestore());

describe('page error recovery', () => {
    it('contains rendering failures, focuses the fallback and supports manual retry', async () => {
        const view = render(<PageErrorBoundary><Page /></PageErrorBoundary>);
        expect(view.getByRole('heading', { name: '页面暂时无法显示' })).toBeTruthy();
        expect(document.activeElement).toBe(view.getByRole('alert'));
        expect(log).toHaveBeenCalled();
        fail = false;
        fireEvent.click(view.getByRole('button', { name: '重试当前页面' }));
        await view.findByText('页面恢复');
        expect(view.queryByRole('alert')).toBeNull();
    });

    it('preserves state above the boundary and clears a failed route when navigating away', async () => {
        function Shell() {
            const [draft, setDraft] = useState('');
            return <>
                <input aria-label="未保存内容" value={draft} onChange={event => setDraft(event.target.value)} />
                <Link to="/failed">进入故障页</Link><Link to="/good">返回正常页</Link>
                <RouteErrorBoundary><Routes>
                    <Route path="/failed" element={<Page />} />
                    <Route path="/good" element={<p>正常页面</p>} />
                </Routes></RouteErrorBoundary>
            </>;
        }
        const view = render(<MemoryRouter initialEntries={['/good']}><Shell /></MemoryRouter>);
        fireEvent.change(view.getByRole('textbox'), { target: { value: '保留草稿' } });
        fireEvent.click(view.getByRole('link', { name: '进入故障页' }));
        await view.findByRole('alert');
        expect((view.getByRole('textbox') as HTMLInputElement).value).toBe('保留草稿');
        fireEvent.click(view.getByRole('link', { name: '返回正常页' }));
        await view.findByText('正常页面');
        expect(view.queryByRole('alert')).toBeNull();
        expect((view.getByRole('textbox') as HTMLInputElement).value).toBe('保留草稿');
    });

    it('handles a rejected lazy import with a refresh action instead of retrying the cached rejection', async () => {
        const LazyPage = lazy(async () => { throw new TypeError('Failed to fetch dynamically imported module'); });
        const reload = spyOn(window.location, 'reload').mockImplementation(() => {});
        try {
            const view = render(<PageErrorBoundary><Suspense fallback="加载中"><LazyPage /></Suspense></PageErrorBoundary>);
            await view.findByRole('heading', { name: '页面加载失败' });
            expect(view.queryByRole('button', { name: '重试当前页面' })).toBeNull();
            expect(reload).not.toHaveBeenCalled();
            fireEvent.click(view.getByRole('button', { name: '刷新页面' }));
            expect(reload).toHaveBeenCalledTimes(1);
        } finally { reload.mockRestore(); }
    });

    it('contains non-Error values thrown by child code', () => {
        function Broken(): never { throw 'non-Error failure'; }
        const view = render(<PageErrorBoundary><Broken /></PageErrorBoundary>);
        expect(view.getByRole('heading', { name: '页面暂时无法显示' })).toBeTruthy();
    });

    it('does not repeatedly mount a broken page without a user action', async () => {
        const view = render(<PageErrorBoundary><Page /></PageErrorBoundary>);
        const initialLogs = log.mock.calls.length;
        await waitFor(() => expect(view.getByRole('alert')).toBeTruthy());
        expect(log.mock.calls.length).toBe(initialLogs);
        fireEvent.click(view.getByRole('button', { name: '重试当前页面' }));
        expect(view.getByRole('alert')).toBeTruthy();
    });
});
