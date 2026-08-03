import React, {
    useCallback,
    useLayoutEffect,
    useMemo,
    useRef,
    useState,
} from 'react';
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

interface ClassAverageChartGeometry {
    axisWidth: number;
    marginLeft: number;
    marginRight: number;
    plotWidth: number;
}

const MIN_PLOT_WIDTH = 72;
const MAX_RESERVED_PLOT_WIDTH = 180;
const PLOT_WIDTH_RATIO = 0.38;
const MIN_READABLE_AXIS_WIDTH = 56;

export const getClassAverageChartGeometry = (
    containerWidth: number,
    preferredAxisWidth: number,
): ClassAverageChartGeometry => {
    const width = Number.isFinite(containerWidth)
        ? Math.max(0, Math.floor(containerWidth))
        : 0;
    const marginLeft = width >= 640 ? 16 : 0;
    const marginRight = width >= 640 ? 24 : 8;
    const usableWidth = Math.max(0, width - marginLeft - marginRight);

    // Reserve a useful plotting region first. On very narrow containers the
    // reservation scales down while still leaving part of the width for a
    // recognizable, ellipsized class label.
    const desiredPlotWidth = Math.min(
        MAX_RESERVED_PLOT_WIDTH,
        Math.max(MIN_PLOT_WIDTH, usableWidth * PLOT_WIDTH_RATIO),
    );
    const minimumAxisShare = Math.min(
        MIN_READABLE_AXIS_WIDTH,
        usableWidth * 0.3,
    );
    const reservedPlotWidth = Math.min(
        desiredPlotWidth,
        Math.max(0, usableWidth - minimumAxisShare),
    );
    const maximumAxisWidth = Math.max(0, usableWidth - reservedPlotWidth);
    const axisFloor = Math.min(MIN_READABLE_AXIS_WIDTH, maximumAxisWidth);
    const axisWidth = Math.round(Math.min(
        maximumAxisWidth,
        Math.max(axisFloor, preferredAxisWidth),
    ));

    return {
        axisWidth,
        marginLeft,
        marginRight,
        plotWidth: Math.max(0, usableWidth - axisWidth),
    };
};

export const useObservedWidth = (elementRef: React.RefObject<HTMLDivElement | null>) => {
    const [width, setWidth] = useState(0);

    useLayoutEffect(() => {
        const element = elementRef.current;
        if (!element) return undefined;

        const updateWidth = (nextWidth: number) => {
            const normalizedWidth = Number.isFinite(nextWidth)
                ? Math.max(0, Math.floor(nextWidth))
                : 0;
            setWidth((currentWidth) => (
                currentWidth === normalizedWidth ? currentWidth : normalizedWidth
            ));
        };

        updateWidth(element.getBoundingClientRect().width);
        if (typeof ResizeObserver === 'undefined') {
            // ResizeObserver is available in supported evergreen browsers.
            // Keep a window-resize fallback for older embedded browsers and
            // DOM-like test environments instead of failing the whole page.
            const handleWindowResize = () => {
                updateWidth(element.getBoundingClientRect().width);
            };
            window.addEventListener('resize', handleWindowResize);
            return () => window.removeEventListener('resize', handleWindowResize);
        }

        const observer = new ResizeObserver((entries) => {
            const entry = entries[0];
            if (entry) updateWidth(entry.contentRect.width);
        });
        observer.observe(element);
        return () => observer.disconnect();
    }, [elementRef]);

    return width;
};

const formatTooltipNumber = (value: unknown): string => {
    const numericValue = Array.isArray(value) ? Number(value[0]) : Number(value);
    return Number.isFinite(numericValue) ? numericValue.toFixed(2) : '—';
};

const ClassAverageScoreChart: React.FC<ClassAverageScoreChartProps> = ({ data, colors }) => {
    const containerRef = useRef<HTMLDivElement>(null);
    const containerWidth = useObservedWidth(containerRef);
    const preferredAxisWidth = useMemo(
        () => getClassNameAxisWidth(data.map(({ name }) => name)),
        [data],
    );
    const geometry = useMemo(
        () => getClassAverageChartGeometry(containerWidth, preferredAxisWidth),
        [containerWidth, preferredAxisWidth],
    );
    const formatAxisLabel = useCallback(
        (label: string) => formatClassNameAxisLabel(
            String(label),
            Math.max(12, geometry.axisWidth - 16),
        ),
        [geometry.axisWidth],
    );

    return (
        <div
            ref={containerRef}
            className="h-full w-full min-w-0"
            style={{ minWidth: 0 }}
            role="region"
            aria-label="各班级平均分对比图"
        >
            <ResponsiveContainer width="100%" height="100%" minWidth={0}>
                <BarChart
                    data={data}
                    layout="vertical"
                    margin={{
                        top: 5,
                        right: geometry.marginRight,
                        left: geometry.marginLeft,
                        bottom: 5,
                    }}
                >
                    <CartesianGrid strokeDasharray="3 3" horizontal={false} strokeOpacity={0.2} />
                    <XAxis type="number" domain={[0, 100]} />
                    <YAxis
                        dataKey="name"
                        type="category"
                        width={geometry.axisWidth}
                        tick={{ fontSize: 12 }}
                        tickFormatter={formatAxisLabel}
                    />
                    <RechartsTooltip
                        wrapperStyle={{
                            maxWidth: geometry.plotWidth,
                        }}
                        contentStyle={{
                            boxSizing: 'border-box',
                            maxWidth: geometry.plotWidth,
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
