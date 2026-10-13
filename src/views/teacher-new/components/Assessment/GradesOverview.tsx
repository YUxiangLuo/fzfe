import React, { useEffect, useMemo, useState, useCallback, useRef } from 'react';
import {
    Card,
    Table,
    Select,
    Input,
    Tag,
    Spin,
    Alert,
    Typography,
    Statistic,
    Row,
    Col,
    Button,
    Progress,
    message
} from 'antd';
import {
    SearchOutlined,
    TeamOutlined,
    TrophyOutlined,
    DownloadOutlined,
    RiseOutlined,
    FallOutlined,
    BarChartOutlined,
    PieChartOutlined
} from '@ant-design/icons';
import {
    ResponsiveContainer,
    XAxis,
    YAxis,
    CartesianGrid,
    Tooltip as RechartsTooltip,
    Legend,
    PieChart,
    Pie,
    Cell,
    RadarChart,
    PolarGrid,
    PolarAngleAxis,
    PolarRadiusAxis,
    Radar,
    LineChart,
    Line
} from 'recharts';
import { apiClient } from '../../../../utils/apiClient';
import { createAuthObjectUrl } from '../../../../utils/authFile';
import { useObjectUrl } from '../../../../hooks/useObjectUrl';
import type { components } from '../../../../generated/api-schema';
import type { StudentGradeOverview } from '../../types';
import FinalBreakdown from './FinalBreakdown';
import {
    getEvaluationBadge,
    getScoreLevel,
    GRADED_SCORE_LEVELS,
    SCORE_COLORS,
    type GradedScoreLevel,
} from '../../utils/gradeStatus';
import {
    buildGradeScoreDistribution,
    calculateSingleClassGradeStats,
    formatGradeScore,
    formatOfficialGradeScore,
    getGradedGradeRows,
    getOfficialGradeScore,
    isGradeOverviewRowExpandable,
} from '../../utils/gradeOverview';
import { isAbortError, getErrorMessage } from '../../utils/error';
import { listManagedClassGradeSummaries } from '../../utils/portalApi';
import { compareNaturalText, compareNullableNumber, type SortOrder } from '../../utils/sort';
import { useTermManagedClasses } from '../../utils/useTermManagedClasses';
import AcademicTermSelect from '../AcademicTermSelect';
import {
    commitExportScopeChange,
    createLatestObjectUrlRequest,
} from '../../utils/latestObjectUrlRequest';
import GradeDetailToggle from './GradeDetailToggle';
import GradeExportSuccessAlert from './GradeExportSuccessAlert';
import {
    GRADE_TABLE_COLUMN_LAYOUT,
    GRADE_TABLE_SCROLL_X,
    SINGLE_CLASS_CHART_COLUMN_SPAN,
} from './gradeTableLayout';
import ClassAverageScoreChart from './ClassAverageScoreChart';
import ClassCompletionStatusChart from './ClassCompletionStatusChart';
import ScoreHistogramChart from './ScoreHistogramChart';

const { Title, Text } = Typography;

const ALL_CLASSES = 'all';

type ClassSummary = components['schemas']['ClassGradeSummary'];
type ReadyClassSummary = components['schemas']['ReadyClassGradeSummary'];

const SCORE_RANGE_LABELS: Record<GradedScoreLevel, string> = {
    excellent: '≥90',
    good: '80-89',
    average: '70-79',
    pass: '60-69',
    fail: '<60',
};

// Chart colors
const CHART_COLORS = ['#0958d9', '#237804', '#ad6800', '#cf1322', '#531dab', '#c41d7f'];

const formatTooltipNumber = (value: unknown, fractionDigits = 0): string => {
    const numericValue = Array.isArray(value) ? Number(value[0]) : Number(value);
    return Number.isFinite(numericValue) ? numericValue.toFixed(fractionDigits) : '—';
};

const GradesOverview: React.FC = () => {
    const {
        terms,
        selectedTermId,
        setSelectedTermId,
        classes,
        isLoading: isLoadingClasses,
        isLoadingTerms,
        error: classLoadError,
    } = useTermManagedClasses();
    const [grades, setGrades] = useState<StudentGradeOverview[]>([]);
    const [reloadVersion, setReloadVersion] = useState(0);
    const [classSummaries, setClassSummaries] = useState<ClassSummary[]>([]);
    const [selectedClassId, setSelectedClassId] = useState<string>(ALL_CLASSES);
    const [searchTerm, setSearchTerm] = useState('');
    const [isLoadingGrades, setIsLoadingGrades] = useState(false);
    const [error, setError] = useState<string | null>(null);
    const [expandedRowKeys, setExpandedRowKeys] = useState<number[]>([]);
    const fetchRequestIdRef = useRef(0);
    const [isExporting, setIsExporting] = useState(false);
    const { url: exportedFileUrl, setUrl: setExportedFileUrl, clearUrl: clearExportedFileUrl } = useObjectUrl();
    const [exportError, setExportError] = useState<string | null>(null);
    const exportRequestRef = useRef(createLatestObjectUrlRequest());
    const invalidateExports = useCallback(() => {
        exportRequestRef.current.invalidate();
        setIsExporting(false);
        clearExportedFileUrl();
        setExportError(null);
    }, [clearExportedFileUrl]);
    const handleClassChange = useCallback((classId: string) => {
        commitExportScopeChange(classId, invalidateExports, setSelectedClassId);
    }, [invalidateExports]);
    const handleTermChange = useCallback((termId: number) => {
        commitExportScopeChange(termId, invalidateExports, (nextTermId) => {
            setSelectedClassId(ALL_CLASSES);
            setSelectedTermId(nextTermId);
        });
    }, [invalidateExports, setSelectedTermId]);
    const classListKey = useMemo(
        () => classes.map((classInfo) => classInfo.class_id).join(','),
        [classes],
    );

    useEffect(() => {
        if (selectedClassId !== ALL_CLASSES && !classes.some((classInfo) => String(classInfo.class_id) === selectedClassId)) {
            handleClassChange(ALL_CLASSES);
        }
    }, [classes, selectedClassId, handleClassChange]);

    useEffect(() => {
        handleClassChange(ALL_CLASSES);
        setSearchTerm('');
        setGrades([]);
        setClassSummaries([]);
        setExpandedRowKeys([]);
    }, [selectedTermId, handleClassChange]);

    // Fetch grades
    useEffect(() => {
        if (!selectedTermId) {
            setGrades([]);
            setClassSummaries([]);
            return;
        }

        const controller = new AbortController();
        const requestId = ++fetchRequestIdRef.current;

        const fetchGrades = async () => {
            setIsLoadingGrades(true);
            setError(null);
            try {
                if (selectedClassId === ALL_CLASSES) {
                    const summaries = await listManagedClassGradeSummaries<ClassSummary[]>({ signal: controller.signal, termId: selectedTermId });
                    if (requestId !== fetchRequestIdRef.current) return;
                    setClassSummaries(Array.isArray(summaries) ? summaries : []);
                    setGrades([]);
                } else {
                    const data = await apiClient.get<StudentGradeOverview[]>(`/classes/${selectedClassId}/grade-summaries`, { signal: controller.signal });
                    if (requestId !== fetchRequestIdRef.current) return;
                    setGrades(data || []);
                    setClassSummaries([]);
                }
            } catch (err: unknown) {
                if (isAbortError(err)) return;
                if (requestId !== fetchRequestIdRef.current) return;
                setError(getErrorMessage(err, '获取成绩数据失败'));
                setGrades([]);
                setClassSummaries([]);
            } finally {
                if (requestId === fetchRequestIdRef.current && !controller.signal.aborted) {
                    setIsLoadingGrades(false);
                }
            }
        };

        fetchGrades();
        return () => { controller.abort(); };
    }, [selectedClassId, selectedTermId, classListKey, reloadVersion]);

    // Filter by search (only for single class view)
    const filteredGrades = useMemo(() => {
        if (!searchTerm.trim()) return grades;
        const query = searchTerm.trim().toLowerCase();
        return grades.filter(g =>
            g.username.toLowerCase().includes(query) ||
            g.full_name.toLowerCase().includes(query)
        );
    }, [grades, searchTerm]);

    const gradedGrades = useMemo(
        () => getGradedGradeRows(grades),
        [grades],
    );

    // Statistics for single class
    const singleClassStats = useMemo(
        () => calculateSingleClassGradeStats(grades),
        [grades],
    );

    // Score distribution for single class
    const distribution = useMemo(
        () => buildGradeScoreDistribution(grades),
        [grades],
    );

    // Toggle row expansion
    const toggleRow = useCallback((studentId: number) => {
        setExpandedRowKeys(prev =>
            prev.includes(studentId)
                ? prev.filter(id => id !== studentId)
                : [...prev, studentId]
        );
    }, []);

    // Chart data calculations
    const chartData = useMemo(() => {
        const graded = gradedGrades;

        // Trend data (sorted by final score)
        const trendData = [...graded]
            .sort((a, b) => (b.final_score || 0) - (a.final_score || 0))
            .map((g, index) => ({
                rank: index + 1,
                score: g.final_score || 0,
                student: g.full_name || g.username,
            }));

        // Histogram data
        type HistogramBin = { label: string; min: number; max: number; count: number };
        const histogramData: HistogramBin[] = Array.from({ length: 10 }, (_, idx) => {
            const min = idx * 10;
            const max = idx === 9 ? 100 : (idx + 1) * 10;
            return {
                label: `${min}-${max}`,
                min,
                max,
                count: 0,
            };
        });

        graded.forEach(g => {
            const score = g.final_score || 0;
            const idx = Math.min(Math.floor(score / 10), 9);
            if (histogramData[idx]) {
                histogramData[idx].count += 1;
            }
        });

        // Average data for radar chart
        type RadarDatum = { subject: string; A: number; fullMark: number };
        const avgData: RadarDatum[] = [
            { subject: '实验流程', A: 0, fullMark: 100 },
            { subject: '知识测试', A: 0, fullMark: 100 },
            { subject: '模型选择', A: 0, fullMark: 100 },
            { subject: '实验报告', A: 0, fullMark: 100 },
        ];

        const expFlowScores = graded
            .map(g => g.exp_flow_score)
            .filter((s): s is number => s !== null);
        const knowledgeScores = graded
            .map(g => g.knowledge_test)
            .filter((s): s is number => s !== null);
        const modelScores = graded
            .map(g => g.model_quality)
            .filter((s): s is number => s !== null);
        const reportScores = graded
            .map(g => g.report_quality)
            .filter((s): s is number => s !== null);

        if (expFlowScores.length > 0 && avgData[0]) {
            avgData[0].A = parseFloat((expFlowScores.reduce((a, b) => a + b, 0) / expFlowScores.length).toFixed(2));
        }
        if (knowledgeScores.length > 0 && avgData[1]) {
            avgData[1].A = parseFloat((knowledgeScores.reduce((a, b) => a + b, 0) / knowledgeScores.length).toFixed(2));
        }
        if (modelScores.length > 0 && avgData[2]) {
            avgData[2].A = parseFloat((modelScores.reduce((a, b) => a + b, 0) / modelScores.length).toFixed(2));
        }
        if (reportScores.length > 0 && avgData[3]) {
            avgData[3].A = parseFloat((reportScores.reduce((a, b) => a + b, 0) / reportScores.length).toFixed(2));
        }

        return { trendData, histogramData, avgData, gradedCount: graded.length };
    }, [gradedGrades]);

    // Render grade charts
    const renderGradeCharts = () => {
        if (chartData.gradedCount === 0) {
            return (
                <Alert
                    message="暂无成绩图表"
                    description="暂未有评分数据，无法生成图表。"
                    type="info"
                    showIcon
                    className="mb-6"
                />
            );
        }

        return (
            <Row gutter={[16, 16]} className="mb-6">
                {/* Trend Chart */}
                <Col span={24}>
                    <Card title={<><BarChartOutlined /> 总分排序趋势</>} bordered={false}>
                        <div style={{ height: 300 }}>
                            <ResponsiveContainer width="100%" height="100%">
                                <LineChart data={chartData.trendData} margin={{ top: 10, right: 30, left: 0, bottom: 0 }}>
                                    <CartesianGrid strokeDasharray="3 3" strokeOpacity={0.2} />
                                    <XAxis dataKey="rank" tickLine={false} />
                                    <YAxis domain={[0, 100]} tickLine={false} />
                                    <RechartsTooltip formatter={(value) => formatTooltipNumber(value, 2)} labelFormatter={(label) => `排名 ${label}`} />
                                    <Legend />
                                    <Line
                                        type="monotone"
                                        dataKey="score"
                                        stroke="#0958d9"
                                        strokeWidth={2}
                                        dot={{ r: 3 }}
                                        name="总分"
                                    />
                                </LineChart>
                            </ResponsiveContainer>
                        </div>
                    </Card>
                </Col>

                {/* Histogram */}
                <Col span={SINGLE_CLASS_CHART_COLUMN_SPAN}>
                    <Card title={<><BarChartOutlined /> 总分区间分布</>} bordered={false}>
                        <div style={{ height: 300 }}>
                            <ScoreHistogramChart data={chartData.histogramData} />
                        </div>
                    </Card>
                </Col>

                {/* Radar Chart */}
                <Col span={SINGLE_CLASS_CHART_COLUMN_SPAN}>
                    <Card title={<><PieChartOutlined /> 评分维度平均分</>} bordered={false}>
                        <div style={{ height: 300 }}>
                            <ResponsiveContainer width="100%" height="100%">
                                <RadarChart cx="50%" cy="50%" outerRadius="80%" data={chartData.avgData}>
                                    <PolarGrid />
                                    <PolarAngleAxis dataKey="subject" />
                                    <PolarRadiusAxis angle={30} domain={[0, 100]} />
                                    <Radar
                                        name="班级平均"
                                        dataKey="A"
                                        stroke="#237804"
                                        fill="#237804"
                                        fillOpacity={0.3}
                                    />
                                    <RechartsTooltip formatter={(value) => formatTooltipNumber(value, 2)} />
                                    <Legend />
                                </RadarChart>
                            </ResponsiveContainer>
                        </div>
                    </Card>
                </Col>
            </Row>
        );
    };

    // Export grades using backend API
    useEffect(() => {
        invalidateExports();
    }, [selectedClassId, invalidateExports]);

    useEffect(() => () => exportRequestRef.current.invalidate(), []);

    const handleExport = async () => {
        if (!selectedClassId) {
            setExportError('请先选择一个班级');
            return;
        }

        if (selectedClassId === ALL_CLASSES) {
            setExportError('导出功能暂不支持"全部班级"，请选择单个班级进行导出。');
            return;
        }

        const request = exportRequestRef.current;
        const ticket = request.begin();
        setIsExporting(true);
        setExportError(null);
        clearExportedFileUrl();
        try {
            const response = await apiClient.get<{ file_path: string }>(
                `/classes/${selectedClassId}/grade-export.csv`,
                { signal: ticket.signal },
            );

            if (!response || !response.file_path) {
                throw new Error('导出失败：服务器未返回文件地址');
            }
            if (!request.isCurrent(ticket)) return;

            const objectUrl = await createAuthObjectUrl(response.file_path, ticket.signal);
            if (request.publish(ticket, objectUrl, setExportedFileUrl)) {
                message.success('导出成功');
            }
        } catch (err: unknown) {
            if (isAbortError(err) || !request.isCurrent(ticket)) return;
            const errorMessage = getErrorMessage(err, '导出失败，请稍后重试。');
            setExportError(errorMessage);
            message.error(errorMessage);
        } finally {
            if (request.finish(ticket)) setIsExporting(false);
        }
    };

    // Render "All Classes" View
    const renderAllClassesView = () => {
        // Missing load_status is a successful response from the previous backend.
        const readySummaries = classSummaries.filter(
            (summary): summary is ReadyClassSummary => summary.load_status !== 'error',
        );
        const hasUnavailableSummaries = readySummaries.length !== classSummaries.length;
        const barData = readySummaries
            .filter(s => s.average_score !== null)
            .map(s => ({
                name: s.class_name,
                avg: s.average_score!,
            }));
        const stackData = readySummaries.map(s => ({
            name: s.class_name,
            graded: s.graded_count,
            submitted: s.submitted_count,
            rejected: s.rejected_count,
            notSubmitted: s.not_submitted_count,
        }));

        const studentCountPieData = readySummaries.map((s, index) => ({
            name: s.class_name,
            value: s.total_students,
            color: CHART_COLORS[index % CHART_COLORS.length],
        }));

        const submissionRateData = readySummaries.map(s => {
            const submitted = s.graded_count + s.submitted_count;
            return { name: s.class_name, submitted, total: s.total_students };
        });

        return (
            <div className="space-y-6">
                {hasUnavailableSummaries && (
                    <Alert type="warning" showIcon
                        description="部分班级成绩暂不可用，下方图表仅包含成功加载的班级。" />
                )}
                {/* Summary Cards */}
                <Row gutter={[16, 16]}>
                    {classSummaries.map((summary, index) => {
                        if (summary.load_status === 'error') {
                            return (
                                <Col span={6} key={summary.class_id}>
                                    <Card title={summary.class_name} bordered={false}>
                                        <Alert type="error" showIcon
                                            description={summary.load_error === 'missing_grading_policy'
                                                ? '尚未配置评分权重，无法计算成绩汇总。请先完成评分配置。'
                                                : '成绩汇总加载失败，请重试。'} />
                                        <Button className="mt-4" loading={isLoadingGrades}
                                            aria-label={`重试${summary.class_name}成绩汇总`}
                                            onClick={() => setReloadVersion(value => value + 1)}>
                                            重新加载
                                        </Button>
                                    </Card>
                                </Col>
                            );
                        }
                        const submittedTotal = summary.graded_count + summary.submitted_count;
                        const submissionRate = summary.total_students > 0
                            ? ((submittedTotal / summary.total_students) * 100).toFixed(1)
                            : '—';
                        return (
                            <Col span={6} key={summary.class_id}>
                                <Card
                                    hoverable
                                    className="h-full border-l-4 cursor-pointer"
                                    style={{ borderLeftColor: CHART_COLORS[index % CHART_COLORS.length] }}
                                    onClick={() => handleClassChange(String(summary.class_id))}
                                    onKeyDown={(event) => {
                                        if (event.key === 'Enter' || event.key === ' ') {
                                            event.preventDefault();
                                            handleClassChange(String(summary.class_id));
                                        }
                                    }}
                                    role="button"
                                    tabIndex={0}
                                    aria-label={`查看${summary.class_name}成绩详情`}
                                >
                                    <Statistic
                                        title={<Text strong className="text-lg">{summary.class_name}</Text>}
                                        value={summary.average_score !== null ? summary.average_score.toFixed(1) : '—'}
                                        precision={1}
                                        suffix={<span className="text-sm text-gray-600">平均分</span>}
                                    />
                                    <div className="mt-4 flex justify-between text-sm text-gray-500">
                                        <span>总人数: {summary.total_students}</span>
                                        <span>当前有效提交: {submittedTotal}</span>
                                    </div>
                                    {summary.rejected_count > 0 && (
                                        <div className="text-xs text-red-700 mt-1">
                                            待重做/重做中: {summary.rejected_count} 人
                                        </div>
                                    )}
                                    <div className="mt-2 flex justify-between text-sm text-gray-500">
                                        <span>当前有效提交率</span>
                                        <span className="font-bold">{submissionRate === '—' ? submissionRate : `${submissionRate}%`}</span>
                                    </div>
                                    <Progress
                                        aria-label={`${summary.class_name}当前有效报告提交率`}
                                        percent={summary.total_students > 0 ? Math.round((submittedTotal / summary.total_students) * 100) : 0}
                                        size="small"
                                        strokeColor={CHART_COLORS[index % CHART_COLORS.length]}
                                        className="mt-1"
                                    />
                                    <div className="text-center mt-3 text-xs text-blue-700 font-medium">
                                        点击查看详情 →
                                    </div>
                                </Card>
                            </Col>
                        );
                    })}
                </Row>

                {/* Charts */}
                <Row gutter={[16, 16]}>
                    {/* Bar Chart - Average Scores */}
                    <Col span={12}>
                        <Card title={<><BarChartOutlined className="mr-2" />各班级平均分对比</>} bordered={false}>
                            <div className="h-[300px] w-full">
                                {barData.length === 0 ? (
                                    <div className="flex items-center justify-center h-full text-gray-600">暂无数据</div>
                                ) : (
                                    <ClassAverageScoreChart data={barData} colors={CHART_COLORS} />
                                )}
                            </div>
                        </Card>
                    </Col>

                    {/* Stacked Bar Chart - Completion Status */}
                    <Col span={12}>
                        <Card title={<><PieChartOutlined className="mr-2" />各班级完成情况</>} bordered={false}>
                            <div className="h-[300px] w-full">
                                {stackData.length === 0 ? (
                                    <div className="flex items-center justify-center h-full text-gray-600">暂无数据</div>
                                ) : (
                                    <ClassCompletionStatusChart data={stackData} />
                                )}
                            </div>
                        </Card>
                    </Col>

                    {/* Pie Chart - Student Distribution */}
                    <Col span={12}>
                        <Card title={<><TeamOutlined className="mr-2" />各班级人数分布</>} bordered={false}>
                            <div className="w-full">
                                {studentCountPieData.length === 0 ? (
                                    <div className="flex items-center justify-center h-[300px] text-gray-600">暂无数据</div>
                                ) : (
                                    <>
                                    <ResponsiveContainer width="100%" height={240}>
                                        <PieChart>
                                            <RechartsTooltip
                                                contentStyle={{ borderRadius: 8, border: 'none', boxShadow: '0 4px 12px rgba(0,0,0,0.1)' }}
                                                formatter={(value) => `${formatTooltipNumber(value)} 人`}
                                            />
                                            <Pie
                                                data={studentCountPieData}
                                                dataKey="value"
                                                nameKey="name"
                                                cx="50%"
                                                cy="50%"
                                                outerRadius="80%"
                                            >
                                                {studentCountPieData.map((_entry, index) => (
                                                    <Cell key={`cell-${index}`} fill={CHART_COLORS[index % CHART_COLORS.length]} />
                                                ))}
                                            </Pie>
                                        </PieChart>
                                    </ResponsiveContainer>
                                    <ul aria-label="各班级人数" style={{ listStyle: 'none', margin: 0, padding: 0 }}>
                                        {studentCountPieData.map((entry, index) => (
                                            <li key={index} style={{ display: 'flex', alignItems: 'baseline', gap: 8, marginTop: 8 }}>
                                                <span aria-hidden="true" style={{ backgroundColor: entry.color, width: 10, height: 10, flexShrink: 0 }} />
                                                <span style={{ minWidth: 0, overflowWrap: 'anywhere' }}>{entry.name}：{entry.value}人</span>
                                            </li>
                                        ))}
                                    </ul>
                                    </>
                                )}
                            </div>
                        </Card>
                    </Col>

                    {/* Submission Rate Bars */}
                    <Col span={12}>
                        <Card title={<><RiseOutlined className="mr-2" />各班级当前有效提交率对比</>} bordered={false}>
                            <div className="space-y-4 py-2">
                                {submissionRateData.length === 0 ? (
                                    <div className="flex items-center justify-center h-[268px] text-gray-600">暂无数据</div>
                                ) : (
                                    submissionRateData.map((data, index) => {
                                        const rate = data.total > 0 ? (data.submitted / data.total) * 100 : 0;
                                        return (
                                            <div key={index} className="space-y-1">
                                                <div className="flex items-center justify-between text-sm">
                                                    <span className="font-medium">{data.name}</span>
                                                    <span className="font-bold">{rate.toFixed(1)}%</span>
                                                </div>
                                                <div className="flex items-center space-x-2">
                                                    <Progress
                                                        aria-label={`${data.name}当前有效报告提交率`}
                                                        percent={parseFloat(rate.toFixed(1))}
                                                        showInfo={false}
                                                        strokeColor={CHART_COLORS[index % CHART_COLORS.length]}
                                                        trailColor="#f0f0f0"
                                                        size="small"
                                                        className="flex-1"
                                                    />
                                                    <span className="text-xs text-gray-600 w-16 text-right">
                                                        {data.submitted}/{data.total}
                                                    </span>
                                                </div>
                                            </div>
                                        );
                                    })
                                )}
                            </div>
                        </Card>
                    </Col>
                </Row>
            </div>
        );
    };

    // Table columns
    const columns = [
        {
            title: '学号',
            dataIndex: 'username',
            key: 'username',
            width: GRADE_TABLE_COLUMN_LAYOUT.username.width,
            sorter: (a: StudentGradeOverview, b: StudentGradeOverview) =>
                compareNaturalText(a.username, b.username),
        },
        {
            title: '姓名',
            dataIndex: 'full_name',
            key: 'full_name',
            width: GRADE_TABLE_COLUMN_LAYOUT.full_name.width,
        },
        {
            title: '实验流程',
            dataIndex: 'exp_flow_score',
            key: 'exp_flow_score',
            width: GRADE_TABLE_COLUMN_LAYOUT.exp_flow_score.width,
            render: (score: number | null, record: StudentGradeOverview) =>
                formatOfficialGradeScore(score, record),
            sorter: (a: StudentGradeOverview, b: StudentGradeOverview, sortOrder: SortOrder) =>
                compareNullableNumber(
                    getOfficialGradeScore(a.exp_flow_score, a),
                    getOfficialGradeScore(b.exp_flow_score, b),
                    sortOrder,
                ),
        },
        {
            title: '模型质量',
            dataIndex: 'model_quality',
            key: 'model_quality',
            width: GRADE_TABLE_COLUMN_LAYOUT.model_quality.width,
            render: (score: number | null, record: StudentGradeOverview) =>
                formatOfficialGradeScore(score, record),
        },
        {
            title: '知识测试',
            dataIndex: 'knowledge_test',
            key: 'knowledge_test',
            width: GRADE_TABLE_COLUMN_LAYOUT.knowledge_test.width,
            render: (score: number | null, record: StudentGradeOverview) =>
                formatOfficialGradeScore(score, record),
        },
        {
            title: '报告质量',
            dataIndex: 'report_quality',
            key: 'report_quality',
            width: GRADE_TABLE_COLUMN_LAYOUT.report_quality.width,
            render: (score: number | null, record: StudentGradeOverview) =>
                formatOfficialGradeScore(score, record),
        },
        {
            title: '最终成绩',
            dataIndex: 'final_score',
            key: 'final_score',
            width: GRADE_TABLE_COLUMN_LAYOUT.final_score.width,
            fixed: GRADE_TABLE_COLUMN_LAYOUT.final_score.fixed,
            render: (score: number | null, record: StudentGradeOverview) => {
                const officialScore = getOfficialGradeScore(score, record);
                const level = getScoreLevel(officialScore);
                const config = SCORE_COLORS[level];
                return (
                    <Tag color={config?.color || 'default'} variant={config?.color === 'default' ? 'filled' : 'solid'}>
                        {formatGradeScore(officialScore)}
                    </Tag>
                );
            },
            sorter: (a: StudentGradeOverview, b: StudentGradeOverview, sortOrder: SortOrder) =>
                compareNullableNumber(
                    getOfficialGradeScore(a.final_score, a),
                    getOfficialGradeScore(b.final_score, b),
                    sortOrder,
                ),
        },
        {
            title: '报告状态',
            dataIndex: 'report_status',
            key: 'report_status',
            width: GRADE_TABLE_COLUMN_LAYOUT.report_status.width,
            fixed: GRADE_TABLE_COLUMN_LAYOUT.report_status.fixed,
            render: (_: unknown, record: StudentGradeOverview) => {
                const badge = getEvaluationBadge(record);
                return <Tag color={badge.color} variant={badge.color === 'default' ? 'filled' : 'solid'}>{badge.text}</Tag>;
            },
        },
        {
            title: '操作',
            key: 'action',
            width: GRADE_TABLE_COLUMN_LAYOUT.action.width,
            fixed: GRADE_TABLE_COLUMN_LAYOUT.action.fixed,
            render: (_: unknown, record: StudentGradeOverview) => {
                if (!isGradeOverviewRowExpandable(record)) {
                    return <Text type="secondary">—</Text>;
                }
                const isExpanded = expandedRowKeys.includes(record.student_id);
                return (
                    <GradeDetailToggle
                        expanded={isExpanded}
                        onToggle={() => toggleRow(record.student_id)}
                    />
                );
            },
        },
    ];

    if (isLoadingClasses) {
        return (
            <div style={{ display: 'flex', justifyContent: 'center', alignItems: 'center', height: 300 }}>
                <Spin size="large" tip="加载班级数据...">
                    <div style={{ padding: 50 }} />
                </Spin>
            </div>
        );
    }

    return (
        <div>
            <div className="mb-6 flex flex-row items-center justify-between gap-4">
                <Title level={2} style={{ marginBottom: 0, fontSize: 24 }}>成绩总览</Title>
                <div className="flex flex-wrap gap-4">
                    <AcademicTermSelect
                        terms={terms}
                        value={selectedTermId}
                        onChange={handleTermChange}
                        loading={isLoadingTerms}
                        size="large"
                    />
                    <Select
                        aria-label="选择班级"
                        value={selectedClassId}
                        onChange={handleClassChange}
                        style={{ width: 220 }}
                        placeholder="请选择班级"
                        size="large"
                    >
                        <Select.Option value={ALL_CLASSES}>全部班级</Select.Option>
                        {classes.map(c => (
                            <Select.Option key={c.class_id} value={String(c.class_id)}>
                                {c.class_name}
                            </Select.Option>
                        ))}
                    </Select>

                    {selectedClassId !== ALL_CLASSES && (
                        <Button
                            type="primary"
                            icon={<DownloadOutlined />}
                            onClick={handleExport}
                            loading={isExporting}
                            size="large"
                        >
                            导出成绩
                        </Button>
                    )}
                </div>
            </div>

            {(classLoadError || error) && <Alert description={classLoadError || error} type="error" showIcon className="mb-6" />}
            {exportError && <Alert description={exportError} type="error" showIcon className="mb-6" closable onClose={() => setExportError(null)} />}
            {exportedFileUrl && (
                <GradeExportSuccessAlert
                    url={exportedFileUrl}
                    onClose={clearExportedFileUrl}
                />
            )}

            {isLoadingGrades ? (
                <div className="flex justify-center items-center h-64">
                    <Spin size="large" tip="加载成绩数据...">
                        <div style={{ padding: 50 }} />
                    </Spin>
                </div>
            ) : error ? null : selectedClassId === ALL_CLASSES ? (
                renderAllClassesView()
            ) : (
                <>
                    {/* Single Class Statistics */}
                    <Row gutter={16} className="mb-6">
                        <Col span={4}>
                            <Card bordered={false}>
                                <Statistic title="总人数" value={singleClassStats.total} prefix={<TeamOutlined />} />
                            </Card>
                        </Col>
                        <Col span={4}>
                            <Card bordered={false}>
                                <Statistic title="已评分" value={singleClassStats.graded} valueStyle={{ color: '#237804' }} />
                            </Card>
                        </Col>
                        <Col span={4}>
                            <Card bordered={false}>
                                <Statistic title="平均分" value={singleClassStats.avgScore === null ? '—' : singleClassStats.avgScore.toFixed(1)} prefix={<TrophyOutlined />} />
                            </Card>
                        </Col>
                        <Col span={4}>
                            <Card bordered={false}>
                                <Statistic title="最高分" value={singleClassStats.maxScore === null ? '—' : singleClassStats.maxScore.toFixed(1)} prefix={<RiseOutlined />} valueStyle={{ color: '#237804' }} />
                            </Card>
                        </Col>
                        <Col span={4}>
                            <Card bordered={false}>
                                <Statistic title="最低分" value={singleClassStats.minScore === null ? '—' : singleClassStats.minScore.toFixed(1)} prefix={<FallOutlined />} valueStyle={{ color: '#cf1322' }} />
                            </Card>
                        </Col>
                        <Col span={4}>
                            <Card bordered={false} styles={{ body: { padding: '12px 24px' } }}>
                                <Text strong>成绩分布</Text>
                                <div className="mt-2 text-xs space-y-1">
                                    {GRADED_SCORE_LEVELS.map((level) => (
                                        <div key={level} className="flex justify-between">
                                            <span style={{ color: SCORE_COLORS[level].color }}>
                                                {SCORE_RANGE_LABELS[level]} {SCORE_COLORS[level].label}
                                            </span>
                                            <span>{distribution[level] || 0}</span>
                                        </div>
                                    ))}
                                </div>
                            </Card>
                        </Col>
                    </Row>

                    {/* Charts */}
                    {grades.length > 0 && renderGradeCharts()}

                    {/* Grades Table */}
                    <Card
                        bordered={false}
                        className="mt-6 grades-overview-table-card"
                        title="学生成绩明细"
                        extra={(
                            <Input
                                prefix={<SearchOutlined />}
                                placeholder="搜索学号或姓名"
                                value={searchTerm}
                                onChange={e => setSearchTerm(e.target.value)}
                                style={{ width: 250, maxWidth: '100%' }}
                                allowClear
                            />
                        )}
                    >
                        <Table
                            className="grades-overview-table"
                            dataSource={filteredGrades}
                            columns={columns}
                            rowKey="student_id"
                            pagination={{
                                defaultPageSize: 15,
                                showTotal: (total) => `共 ${total} 名学生`,
                                showSizeChanger: true,
                                pageSizeOptions: ['15', '30', '50']
                            }}
                            scroll={{ x: GRADE_TABLE_SCROLL_X }}
                            expandable={{
                                showExpandColumn: false,
                                expandedRowKeys,
                                onExpandedRowsChange: (expandedKeys) => setExpandedRowKeys(expandedKeys as number[]),
                                expandedRowRender: (record) => <FinalBreakdown grade={record} />,
                                rowExpandable: isGradeOverviewRowExpandable,
                            }}
                        />
                    </Card>
                </>
            )}
        </div>
    );
};

export default GradesOverview;
