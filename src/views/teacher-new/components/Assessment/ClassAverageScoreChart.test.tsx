/// <reference lib="dom" />
/// <reference types="bun-types" />

import type { CSSProperties, ReactNode } from 'react';
import { act, render, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, mock } from 'bun:test';
import { resolve } from 'node:path';

const LONG_CLASS_NAME = '超长班级名称用于验证移动端平均分柱状图仍然可读';

interface ChartMargin {
    left: number;
    right: number;
}

mock.module('recharts', () => ({
    ResponsiveContainer: ({
        children,
        minWidth,
    }: {
        children?: ReactNode;
        minWidth?: number;
    }) => (
        <div data-testid="responsive-container" data-min-width={minWidth}>
            {children}
        </div>
    ),
    BarChart: ({
        children,
        margin,
    }: {
        children?: ReactNode;
        margin: ChartMargin;
    }) => (
        <div
            data-testid="average-bar-chart"
            data-margin-left={margin.left}
            data-margin-right={margin.right}
        >
            {children}
        </div>
    ),
    YAxis: ({
        width,
        tickFormatter,
    }: {
        width: number;
        tickFormatter: (label: string) => string;
    }) => (
        <div
            data-testid="class-name-axis"
            data-axis-width={width}
            data-formatted-label={tickFormatter(LONG_CLASS_NAME)}
        />
    ),
    Tooltip: ({
        contentStyle,
        labelFormatter,
        labelStyle,
        wrapperStyle,
    }: {
        contentStyle: CSSProperties;
        labelFormatter: (label: string) => string;
        labelStyle: CSSProperties;
        wrapperStyle: CSSProperties;
    }) => (
        <div
            data-testid="average-tooltip"
            data-full-label={labelFormatter(LONG_CLASS_NAME)}
            data-content-max-width={contentStyle.maxWidth}
            data-wrapper-max-width={wrapperStyle.maxWidth}
            data-box-sizing={contentStyle.boxSizing}
            data-white-space={contentStyle.whiteSpace}
            data-overflow-wrap={contentStyle.overflowWrap}
            data-label-overflow-wrap={labelStyle.overflowWrap}
        />
    ),
    Bar: ({ children }: { children?: ReactNode }) => <div>{children}</div>,
    CartesianGrid: () => null,
    Cell: () => null,
    XAxis: () => null,
}));

const componentPath = resolve(import.meta.dir, './ClassAverageScoreChart');
const { default: ClassAverageScoreChart } = await import(
    `${componentPath}?responsive-geometry-test`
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
        const contentRect = {
            x: 0,
            y: 0,
            top: 0,
            right: width,
            bottom: 300,
            left: 0,
            width,
            height: 300,
            toJSON: () => ({}),
        } as DOMRectReadOnly;
        this.callback([{
            target: this.target,
            contentRect,
        } as ResizeObserverEntry], this as unknown as ResizeObserver);
    }
}

const readGeometry = (view: ReturnType<typeof render>, containerWidth: number) => {
    const chart = view.getByTestId('average-bar-chart');
    const axis = view.getByTestId('class-name-axis');
    const marginLeft = Number(chart.getAttribute('data-margin-left'));
    const marginRight = Number(chart.getAttribute('data-margin-right'));
    const axisWidth = Number(axis.getAttribute('data-axis-width'));

    return {
        axisWidth,
        marginLeft,
        marginRight,
        plotWidth: containerWidth - marginLeft - marginRight - axisWidth,
        formattedLabel: axis.getAttribute('data-formatted-label') ?? '',
    };
};

describe('ClassAverageScoreChart responsive geometry', () => {
    beforeEach(() => {
        ControlledResizeObserver.instances = [];
        Object.defineProperty(globalThis, 'ResizeObserver', {
            configurable: true,
            writable: true,
            value: ControlledResizeObserver,
        });
    });

    it('keeps readable labels and a positive plotting region at narrow widths', async () => {
        const view = render(
            <ClassAverageScoreChart
                data={[{ name: LONG_CLASS_NAME, avg: 88.5 }]}
                colors={['#0958d9']}
            />,
        );
        const observer = ControlledResizeObserver.instances[0];
        expect(observer).toBeDefined();
        expect(view.getByRole('region', { name: '各班级平均分对比图' })).toBeTruthy();

        for (const width of [320, 375]) {
            act(() => observer!.resize(width));
            await waitFor(() => {
                expect(Number(
                    view.getByTestId('class-name-axis').getAttribute('data-axis-width'),
                )).toBeGreaterThan(0);
            });

            const geometry = readGeometry(view, width);
            expect(geometry.plotWidth).toBeGreaterThanOrEqual(72);
            expect(geometry.plotWidth / width).toBeGreaterThan(0.3);
            expect(geometry.formattedLabel.startsWith('超长班级')).toBeTrue();
            expect(geometry.formattedLabel.endsWith('…')).toBeTrue();
            expect(geometry).toMatchObject(width === 320
                ? { axisWidth: 193, marginLeft: 0, marginRight: 8, plotWidth: 119 }
                : { axisWidth: 228, marginLeft: 0, marginRight: 8, plotWidth: 139 });
        }

        expect(view.getByTestId('responsive-container').getAttribute('data-min-width')).toBe('0');
    });

    it('uses the preferred desktop label space while preserving the full tooltip label', async () => {
        const view = render(
            <ClassAverageScoreChart
                data={[{ name: LONG_CLASS_NAME, avg: 88.5 }]}
                colors={['#0958d9']}
            />,
        );
        const observer = ControlledResizeObserver.instances[0];
        act(() => observer!.resize(800));

        await waitFor(() => {
            expect(
                view.getByTestId('class-name-axis').getAttribute('data-axis-width'),
            ).toBe('232');
        });
        const geometry = readGeometry(view, 800);
        expect(geometry.plotWidth).toBeGreaterThan(400);
        expect(geometry.formattedLabel.startsWith('超长班级')).toBeTrue();
        expect(view.getByTestId('average-tooltip').getAttribute('data-full-label'))
            .toBe(LONG_CLASS_NAME);
    });

    it('constrains and wraps the tooltip inside the plot at a 320px viewport card width', async () => {
        const view = render(
            <ClassAverageScoreChart
                data={[{ name: LONG_CLASS_NAME, avg: 88.5 }]}
                colors={['#0958d9']}
            />,
        );
        const observer = ControlledResizeObserver.instances[0];
        // The live 320px teacher viewport leaves a 232px chart content box
        // after page and card padding.
        act(() => observer!.resize(232));

        await waitFor(() => {
            expect(view.getByTestId('average-tooltip').getAttribute('data-content-max-width'))
                .toBe('85');
        });

        const geometry = readGeometry(view, 232);
        const tooltip = view.getByTestId('average-tooltip');
        const tooltipMaxWidth = Number(tooltip.getAttribute('data-content-max-width'));
        expect(geometry).toMatchObject({
            axisWidth: 139,
            marginLeft: 0,
            marginRight: 8,
            plotWidth: 85,
        });
        expect(tooltip.getAttribute('data-wrapper-max-width')).toBe('85');
        expect(tooltip.getAttribute('data-box-sizing')).toBe('border-box');
        expect(tooltip.getAttribute('data-white-space')).toBe('normal');
        expect(tooltip.getAttribute('data-overflow-wrap')).toBe('anywhere');
        expect(tooltip.getAttribute('data-label-overflow-wrap')).toBe('anywhere');
        expect(geometry.marginLeft + geometry.axisWidth + tooltipMaxWidth + geometry.marginRight)
            .toBeLessThanOrEqual(232);
        expect(tooltip.getAttribute('data-full-label')).toBe(LONG_CLASS_NAME);
    });

    it('falls back to window measurements when ResizeObserver is unavailable', async () => {
        Object.defineProperty(globalThis, 'ResizeObserver', {
            configurable: true,
            writable: true,
            value: undefined,
        });
        const originalGetBoundingClientRect = HTMLElement.prototype.getBoundingClientRect;
        HTMLElement.prototype.getBoundingClientRect = () => ({
            x: 0,
            y: 0,
            top: 0,
            right: 320,
            bottom: 300,
            left: 0,
            width: 320,
            height: 300,
            toJSON: () => ({}),
        });

        try {
            const view = render(
                <ClassAverageScoreChart
                    data={[{ name: LONG_CLASS_NAME, avg: 88.5 }]}
                    colors={['#0958d9']}
                />,
            );

            await waitFor(() => {
                expect(readGeometry(view, 320).plotWidth).toBe(119);
            });
        } finally {
            HTMLElement.prototype.getBoundingClientRect = originalGetBoundingClientRect;
        }
    });
});
