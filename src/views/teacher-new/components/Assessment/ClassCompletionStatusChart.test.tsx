/// <reference lib="dom" />
/// <reference types="bun-types" />

import type { ReactNode } from 'react';
import { act, render, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, mock } from 'bun:test';
import { resolve } from 'node:path';

const LONG_CLASS_NAME = '超长班级名称用于验证完成情况图在窄屏下仍然可读';

mock.module('recharts', () => ({
    ResponsiveContainer: ({ children, minWidth }: { children?: ReactNode; minWidth?: number }) => (
        <div data-testid="responsive-container" data-min-width={minWidth}>{children}</div>
    ),
    BarChart: ({ children, layout }: { children?: ReactNode; layout?: string }) => (
        <div data-testid="completion-bar-chart" data-layout={layout}>{children}</div>
    ),
    YAxis: ({
        width,
        interval,
        tickFormatter,
    }: {
        width: number;
        interval: number;
        tickFormatter: (label: string) => string;
    }) => (
        <div
            data-testid="class-name-axis"
            data-axis-width={width}
            data-interval={interval}
            data-formatted-label={tickFormatter(LONG_CLASS_NAME)}
        />
    ),
    Legend: ({ verticalAlign, height }: { verticalAlign?: string; height?: number }) => (
        <div data-testid="completion-legend" data-align={verticalAlign} data-height={height} />
    ),
    Bar: ({ dataKey, name }: { dataKey: string; name: string }) => (
        <div data-testid={`series-${dataKey}`} data-name={name} />
    ),
    Cell: () => null,
    CartesianGrid: () => null,
    Tooltip: () => null,
    XAxis: () => null,
}));

const componentPath = resolve(import.meta.dir, './ClassCompletionStatusChart');
const { default: ClassCompletionStatusChart } = await import(
    `${componentPath}?responsive-completion-chart-test`
);

class ControlledResizeObserver {
    static instances: ControlledResizeObserver[] = [];

    private target: Element | null = null;

    constructor(private readonly callback: ResizeObserverCallback) {
        ControlledResizeObserver.instances.push(this);
    }

    observe(target: Element) {
        this.target = target;
    }

    unobserve() {}

    disconnect() {
        this.target = null;
    }

    resize(width: number) {
        if (!this.target) throw new Error('ResizeObserver target is not registered');
        this.callback([{
            target: this.target,
            contentRect: {
                x: 0,
                y: 0,
                top: 0,
                right: width,
                bottom: 300,
                left: 0,
                width,
                height: 300,
                toJSON: () => ({}),
            } as DOMRectReadOnly,
        } as ResizeObserverEntry], this as unknown as ResizeObserver);
    }
}

describe('ClassCompletionStatusChart', () => {
    beforeEach(() => {
        ControlledResizeObserver.instances = [];
        Object.defineProperty(globalThis, 'ResizeObserver', {
            configurable: true,
            writable: true,
            value: ControlledResizeObserver,
        });
    });

    it('keeps every class label and the legend in dedicated chart space', async () => {
        const view = render(
            <ClassCompletionStatusChart
                data={[{
                    name: LONG_CLASS_NAME,
                    graded: 2,
                    submitted: 1,
                    rejected: 2,
                    notSubmitted: 1,
                }]}
            />,
        );
        const observer = ControlledResizeObserver.instances[0];
        expect(observer).toBeDefined();
        act(() => observer!.resize(320));

        await waitFor(() => {
            expect(Number(view.getByTestId('class-name-axis').getAttribute('data-axis-width')))
                .toBeGreaterThan(0);
        });

        expect(view.getByRole('region', { name: '各班级完成情况图' })).toBeTruthy();
        expect(view.getByTestId('completion-bar-chart').getAttribute('data-layout')).toBe('vertical');
        expect(view.getByTestId('class-name-axis').getAttribute('data-interval')).toBe('0');
        expect(view.getByTestId('class-name-axis').getAttribute('data-formatted-label')).toEndWith('…');
        expect(view.getByTestId('completion-legend').getAttribute('data-align')).toBe('top');
        expect(view.getByTestId('completion-legend').getAttribute('data-height')).toBe('48');
        expect(view.getByTestId('responsive-container').getAttribute('data-min-width')).toBe('0');
        expect(view.getByTestId('series-rejected').getAttribute('data-name')).toBe('待重做/重做中');
    });
});
