import React, { useCallback, useMemo } from 'react';
import {
    Bar,
    BarChart,
    CartesianGrid,
    Cell,
    ResponsiveContainer,
    Tooltip as RechartsTooltip,
    XAxis,
    YAxis,
} from 'recharts';
import {
    formatClassNameAxisLabel,
    getClassNameAxisWidth,
} from '../../utils/gradeOverview';

export interface ClassAverageScoreDatum {
    name: string;
    avg: number;
}

interface ClassAverageScoreChartProps {
    data: ClassAverageScoreDatum[];
    colors: readonly string[];
}

const DESKTOP_TOOLTIP_MAX_WIDTH = 320;

const formatTooltipNumber = (value: unknown): string => {
    const numericValue = Array.isArray(value) ? Number(value[0]) : Number(value);
    return Number.isFinite(numericValue) ? numericValue.toFixed(2) : '—';
};

const ClassAverageScoreChart: React.FC<ClassAverageScoreChartProps> = ({ data, colors }) => {
    const axisWidth = useMemo(
        () => getClassNameAxisWidth(data.map(({ name }) => name)),
        [data],
    );
    const formatAxisLabel = useCallback(
        (label: string) => formatClassNameAxisLabel(
            String(label),
            Math.max(12, axisWidth - 16),
        ),
        [axisWidth],
    );

    return (
        <div
            className="h-full w-full"
            role="region"
            aria-label="各班级平均分对比图"
        >
            <ResponsiveContainer width="100%" height="100%">
                <BarChart
                    data={data}
                    layout="vertical"
                    margin={{ top: 5, right: 24, left: 16, bottom: 5 }}
                >
                    <CartesianGrid strokeDasharray="3 3" horizontal={false} strokeOpacity={0.2} />
                    <XAxis type="number" domain={[0, 100]} />
                    <YAxis
                        dataKey="name"
                        type="category"
                        width={axisWidth}
                        tick={{ fontSize: 12 }}
                        tickFormatter={formatAxisLabel}
                    />
                    <RechartsTooltip
                        wrapperStyle={{ maxWidth: DESKTOP_TOOLTIP_MAX_WIDTH }}
                        contentStyle={{
                            boxSizing: 'border-box',
                            maxWidth: DESKTOP_TOOLTIP_MAX_WIDTH,
                            overflowWrap: 'anywhere',
                            whiteSpace: 'normal',
                            borderRadius: 8,
                            border: 'none',
                            boxShadow: '0 4px 12px rgba(0,0,0,0.1)',
                        }}
                        labelStyle={{ overflowWrap: 'anywhere' }}
                        cursor={{ fill: 'rgba(255,255,255,0.05)' }}
                        labelFormatter={(label) => String(label)}
                        formatter={(value) => [`${formatTooltipNumber(value)} 分`, '平均分']}
                    />
                    <Bar dataKey="avg" name="平均分" radius={[0, 4, 4, 0]} barSize={20}>
                        {data.map((_, index) => (
                            <Cell
                                key={`cell-${index}`}
                                fill={colors[index % colors.length] ?? '#0958d9'}
                            />
                        ))}
                    </Bar>
                </BarChart>
            </ResponsiveContainer>
        </div>
    );
};

export default ClassAverageScoreChart;
