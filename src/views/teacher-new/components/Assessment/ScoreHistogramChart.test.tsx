/// <reference lib="dom" />
/// <reference types="bun-types" />

import type { ReactNode } from 'react';
import { render } from '@testing-library/react';
import { describe, expect, it, mock } from 'bun:test';
import { resolve } from 'node:path';

mock.module('recharts', () => ({
    ResponsiveContainer: ({ children, minWidth }: { children?: ReactNode; minWidth?: number }) => (
        <div data-testid="responsive-container" data-min-width={minWidth}>{children}</div>
    ),
    BarChart: ({
        children,
        data,
        layout,
    }: {
        children?: ReactNode;
        data: Array<{ label: string; count: number }>;
        layout?: string;
    }) => (
        <div
            data-testid="histogram-chart"
            data-layout={layout}
            data-labels={data.map(({ label }) => label).join('|')}
        >
            {children}
        </div>
    ),
    YAxis: ({ interval }: { interval: number }) => (
        <div data-testid="score-range-axis" data-interval={interval} />
    ),
    Bar: () => null,
    CartesianGrid: () => null,
    Tooltip: () => null,
    XAxis: ({ domain, ticks }: { domain: [number, number]; ticks?: number[] }) => (
        <div
            data-testid="student-count-axis"
            data-domain={domain.join('|')}
            data-ticks={ticks?.join('|') ?? ''}
        />
    ),
}));

const componentPath = resolve(import.meta.dir, './ScoreHistogramChart');
const { default: ScoreHistogramChart } = await import(
    `${componentPath}?score-histogram-chart-test`
);

describe('ScoreHistogramChart', () => {
    it('renders every ten-point score bin on an explicit category axis', () => {
        const data = Array.from({ length: 10 }, (_, index) => ({
            label: `${index * 10}-${index === 9 ? 100 : (index + 1) * 10}`,
            count: index === 6 || index === 8 ? 1 : 0,
        }));
        const view = render(<ScoreHistogramChart data={data} />);

        expect(view.getByRole('region', { name: '总分区间分布图' })).toBeTruthy();
        expect(view.getByTestId('histogram-chart').getAttribute('data-layout')).toBe('vertical');
        expect(view.getByTestId('histogram-chart').getAttribute('data-labels'))
            .toBe('0-10|10-20|20-30|30-40|40-50|50-60|60-70|70-80|80-90|90-100');
        expect(view.getByTestId('score-range-axis').getAttribute('data-interval')).toBe('0');
        expect(view.getByTestId('student-count-axis').getAttribute('data-domain')).toBe('0|1');
        expect(view.getByTestId('student-count-axis').getAttribute('data-ticks')).toBe('0|1');
        expect(view.getByTestId('responsive-container').getAttribute('data-min-width')).toBe('0');
    });
});
