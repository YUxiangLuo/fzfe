import React from 'react';
import {
    Bar,
    BarChart,
    CartesianGrid,
    ResponsiveContainer,
    Tooltip as RechartsTooltip,
    XAxis,
    YAxis,
} from 'recharts';

export interface ScoreHistogramDatum {
    label: string;
    count: number;
}

interface ScoreHistogramChartProps {
    data: ScoreHistogramDatum[];
}

const formatCount = (value: unknown): string => {
    const numericValue = Array.isArray(value) ? Number(value[0]) : Number(value);
    return Number.isFinite(numericValue) ? numericValue.toFixed(0) : '—';
};

const ScoreHistogramChart: React.FC<ScoreHistogramChartProps> = ({ data }) => {
    const maxCount = Math.max(1, ...data.map(({ count }) => count));
    const ticks = maxCount <= 5
        ? Array.from({ length: maxCount + 1 }, (_, index) => index)
        : undefined;

    return (
        <div className="h-full w-full min-w-0" role="region" aria-label="总分区间分布图">
            <ResponsiveContainer width="100%" height="100%" minWidth={0}>
                <BarChart
                    data={data}
                    layout="vertical"
                    margin={{ top: 8, right: 20, left: 4, bottom: 4 }}
                >
                    <CartesianGrid strokeDasharray="3 3" horizontal={false} strokeOpacity={0.2} />
                    <XAxis
                        type="number"
                        allowDecimals={false}
                        tickLine={false}
                        domain={[0, maxCount]}
                        ticks={ticks}
                    />
                    <YAxis
                        dataKey="label"
                        type="category"
                        interval={0}
                        width={54}
                        tickLine={false}
                        tick={{ fontSize: 10 }}
                    />
                    <RechartsTooltip formatter={(value) => [`${formatCount(value)} 人`, '人数']} />
                    <Bar
                        dataKey="count"
                        fill="#0958d9"
                        radius={[0, 6, 6, 0]}
                        barSize={14}
                        name="人数"
                    />
                </BarChart>
            </ResponsiveContainer>
        </div>
    );
};

export default ScoreHistogramChart;
