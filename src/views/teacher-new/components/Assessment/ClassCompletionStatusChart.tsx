import React, { useCallback, useMemo } from 'react';
import {
    Bar,
    BarChart,
    CartesianGrid,
    Legend,
    ResponsiveContainer,
    Tooltip as RechartsTooltip,
    XAxis,
    YAxis,
} from 'recharts';
import { REPORT_STATUS_COLORS } from '../../utils/gradeStatus';
import {
    formatClassNameAxisLabel,
    getClassNameAxisWidth,
} from '../../utils/gradeOverview';

export interface ClassCompletionStatusDatum {
    name: string;
    graded: number;
    submitted: number;
    rejected: number;
    notSubmitted: number;
}

interface ClassCompletionStatusChartProps {
    data: ClassCompletionStatusDatum[];
}

const formatCount = (value: unknown): string => {
    const numericValue = Array.isArray(value) ? Number(value[0]) : Number(value);
    return Number.isFinite(numericValue) ? numericValue.toFixed(0) : '—';
};

const ClassCompletionStatusChart: React.FC<ClassCompletionStatusChartProps> = ({ data }) => {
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
            aria-label="各班级完成情况图"
        >
            <ResponsiveContainer width="100%" height="100%">
                <BarChart
                    data={data}
                    layout="vertical"
                    margin={{ top: 4, right: 24, left: 16, bottom: 4 }}
                >
                    <CartesianGrid strokeDasharray="3 3" horizontal={false} strokeOpacity={0.2} />
                    <XAxis type="number" allowDecimals={false} />
                    <YAxis
                        dataKey="name"
                        type="category"
                        interval={0}
                        width={axisWidth}
                        tick={{ fontSize: 12 }}
                        tickFormatter={formatAxisLabel}
                    />
                    <RechartsTooltip
                        contentStyle={{
                            borderRadius: 8,
                            border: 'none',
                            boxShadow: '0 4px 12px rgba(0,0,0,0.1)',
                        }}
                        cursor={{ fill: 'rgba(255,255,255,0.05)' }}
                        formatter={(value, name) => [`${formatCount(value)} 人`, name]}
                    />
                    <Legend verticalAlign="top" height={48} />
                    <Bar dataKey="graded" name="已评分" stackId="a" fill={REPORT_STATUS_COLORS.graded} barSize={24} />
                    <Bar dataKey="submitted" name="待评分" stackId="a" fill={REPORT_STATUS_COLORS.submitted} barSize={24} />
                    <Bar dataKey="rejected" name="待重做/重做中" stackId="a" fill={REPORT_STATUS_COLORS.rejected} barSize={24} />
                    <Bar
                        dataKey="notSubmitted"
                        name="未提交"
                        stackId="a"
                        fill={REPORT_STATUS_COLORS.notSubmitted}
                        radius={[0, 4, 4, 0]}
                        barSize={24}
                    />
                </BarChart>
            </ResponsiveContainer>
        </div>
    );
};

export default ClassCompletionStatusChart;
