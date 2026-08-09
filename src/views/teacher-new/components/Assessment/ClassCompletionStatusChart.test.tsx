/// <reference lib="dom" />
/// <reference types="bun-types" />

import type { ReactNode } from 'react';
import { render } from '@testing-library/react';
import { describe, expect, it, mock } from 'bun:test';
import { resolve } from 'node:path';

const LONG_CLASS_NAME = '超长班级名称用于验证固定完成情况图标签截断';

mock.module('recharts', () => ({
    ResponsiveContainer: ({ children }: { children?: ReactNode }) => (
        <div data-testid="chart-container">{children}</div>
    ),
    BarChart: ({ children, layout, margin }: {
        children?: ReactNode;
        layout?: string;
        margin: Record<string, number>;
    }) => (
        <div
            data-testid="completion-bar-chart"
            data-layout={layout}
            data-margin={JSON.stringify(margin)}
        >
            {children}
        </div>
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
    CartesianGrid: () => null,
    Tooltip: () => null,
    XAxis: () => null,
}));

const componentPath = resolve(import.meta.dir, './ClassCompletionStatusChart');
const { default: ClassCompletionStatusChart } = await import(
    `${componentPath}?desktop-completion-chart-test`
);

describe('ClassCompletionStatusChart desktop geometry', () => {
    it('keeps every class label and the legend in fixed desktop chart space', () => {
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

        expect(view.getByRole('region', { name: '各班级完成情况图' })).toBeTruthy();
        expect(view.getByTestId('completion-bar-chart').getAttribute('data-layout')).toBe('vertical');
        expect(view.getByTestId('completion-bar-chart').getAttribute('data-margin'))
            .toBe(JSON.stringify({ top: 4, right: 24, left: 16, bottom: 4 }));
        expect(view.getByTestId('class-name-axis').getAttribute('data-axis-width')).toBe('232');
        expect(view.getByTestId('class-name-axis').getAttribute('data-interval')).toBe('0');
        expect(view.getByTestId('class-name-axis').getAttribute('data-formatted-label')).toEndWith('…');
        expect(view.getByTestId('completion-legend').getAttribute('data-align')).toBe('top');
        expect(view.getByTestId('completion-legend').getAttribute('data-height')).toBe('48');
        expect(view.getByTestId('series-rejected').getAttribute('data-name')).toBe('待重做/重做中');
    });
});
