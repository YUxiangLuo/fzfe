/// <reference lib="dom" />
/// <reference types="bun-types" />

import type { CSSProperties, ReactNode } from 'react';
import { render } from '@testing-library/react';
import { describe, expect, it, mock } from 'bun:test';
import { resolve } from 'node:path';

const LONG_CLASS_NAME = '超长班级名称用于验证固定平均分柱状图标签截断';

mock.module('recharts', () => ({
    ResponsiveContainer: ({ children }: { children?: ReactNode }) => (
        <div data-testid="chart-container">{children}</div>
    ),
    BarChart: ({ children, margin }: { children?: ReactNode; margin: Record<string, number> }) => (
        <div data-testid="average-bar-chart" data-margin={JSON.stringify(margin)}>{children}</div>
    ),
    YAxis: ({ width, tickFormatter }: { width: number; tickFormatter: (label: string) => string }) => (
        <div
            data-testid="class-name-axis"
            data-axis-width={width}
            data-formatted-label={tickFormatter(LONG_CLASS_NAME)}
        />
    ),
    Tooltip: ({
        contentStyle,
        labelFormatter,
        wrapperStyle,
    }: {
        contentStyle: CSSProperties;
        labelFormatter: (label: string) => string;
        wrapperStyle: CSSProperties;
    }) => (
        <div
            data-testid="average-tooltip"
            data-full-label={labelFormatter(LONG_CLASS_NAME)}
            data-content-max-width={contentStyle.maxWidth}
            data-wrapper-max-width={wrapperStyle.maxWidth}
        />
    ),
    Bar: ({ children }: { children?: ReactNode }) => <div>{children}</div>,
    CartesianGrid: () => null,
    Cell: () => null,
    XAxis: () => null,
}));

const componentPath = resolve(import.meta.dir, './ClassAverageScoreChart');
const { default: ClassAverageScoreChart } = await import(
    `${componentPath}?desktop-geometry-test`
);

describe('ClassAverageScoreChart desktop geometry', () => {
    it('uses fixed desktop margins, label space, and tooltip bounds', () => {
        const view = render(
            <ClassAverageScoreChart
                data={[{ name: LONG_CLASS_NAME, avg: 88.5 }]}
                colors={['#0958d9']}
            />,
        );

        expect(view.getByRole('region', { name: '各班级平均分对比图' })).toBeTruthy();
        expect(view.getByTestId('average-bar-chart').getAttribute('data-margin'))
            .toBe(JSON.stringify({ top: 5, right: 24, left: 16, bottom: 5 }));
        expect(view.getByTestId('class-name-axis').getAttribute('data-axis-width')).toBe('232');
        expect(view.getByTestId('class-name-axis').getAttribute('data-formatted-label')).toEndWith('…');
        expect(view.getByTestId('average-tooltip').getAttribute('data-content-max-width')).toBe('320');
        expect(view.getByTestId('average-tooltip').getAttribute('data-wrapper-max-width')).toBe('320');
        expect(view.getByTestId('average-tooltip').getAttribute('data-full-label')).toBe(LONG_CLASS_NAME);
    });
});
