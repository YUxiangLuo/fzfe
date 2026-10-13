import React, { useEffect, useMemo, useState } from 'react';
import {
    Card,
    Table,
    Select,
    Input,
    Tag,
    Spin,
    Alert,
    Typography,
    Space,
    Statistic,
    Row,
    Col
} from 'antd';
import {
    SearchOutlined,
    ClockCircleOutlined,
    TeamOutlined,
    ExperimentOutlined,
    FieldTimeOutlined
} from '@ant-design/icons';
import { apiClient } from '../../../../utils/apiClient';
import type { StudentExperimentLog } from '../../types';
import { formatDateTime, formatDuration } from '../../utils/format';
import { isAbortError, getErrorMessage } from '../../utils/error';
import { useTermManagedClasses } from '../../utils/useTermManagedClasses';
import AcademicTermSelect from '../AcademicTermSelect';

const { Title, Text } = Typography;

// Search debounce delay (ms)
const SEARCH_DEBOUNCE_DELAY = 300;

interface StudentExperimentSummary {
    studentId: number;
    studentUsername: string;
    studentName: string;
    totalExperiments: number;
    totalDurationSeconds: number;
    averageDurationSeconds: number;
    lastActivityAt: string | null;
    experiments: StudentExperimentDetailSummary[];
}

interface StudentExperimentDetailSummary {
    experimentId: number;
    status: string;
    startTime: string | null;
    lastActivityAt: string | null;
    completionTime: string | null;
    durationSeconds: number;
    currentStep: number | null;
    highestCompletedStep: number | null;
    industry: string | null;
    company: string | null;
    product: string | null;
}

const ExperimentLogs: React.FC = () => {
    const {
        terms,
        selectedTermId,
        setSelectedTermId,
        classes,
        isLoading: isLoadingClasses,
        isLoadingTerms,
        error: classLoadError,
    } = useTermManagedClasses();
    const [logRows, setLogs] = useState<StudentExperimentLog[]>([]);
    const [loadedScope, setLoadedScope] = useState('');
    const [selectedClassId, setSelectedClassId] = useState<string>('');
    const [searchTerm, setSearchTerm] = useState('');
    const [debouncedSearchTerm, setDebouncedSearchTerm] = useState('');
    const [isLoadingLogs, setIsLoadingLogs] = useState(false);
    const [error, setError] = useState<string | null>(null);
    const scope = `${selectedTermId}:${selectedClassId}`;
    const hasSelectedClass = classes.some(c => c.term_id === selectedTermId && String(c.class_id) === selectedClassId);
    const hasCurrentData = hasSelectedClass && loadedScope === scope && !isLoadingLogs && !isLoadingClasses && !error;
    const logs = useMemo(() => hasCurrentData ? logRows : [], [hasCurrentData, logRows]);

    // Debounced search
    useEffect(() => {
        const handler = window.setTimeout(() => {
            setDebouncedSearchTerm(searchTerm.trim().toLowerCase());
        }, SEARCH_DEBOUNCE_DELAY);

        return () => {
            window.clearTimeout(handler);
        };
    }, [searchTerm]);

    useEffect(() => {
        const firstClass = classes[0];
        setSelectedClassId(firstClass ? String(firstClass.class_id) : '');
        if (!firstClass) setLogs([]);
    }, [classes]);

    // Fetch logs
    useEffect(() => {
        if (!hasSelectedClass) {
            setLogs([]);
            setLoadedScope('');
            setIsLoadingLogs(false);
            setError(null);
            return;
        }

        const controller = new AbortController();

        const fetchLogs = async () => {
            setIsLoadingLogs(true);
            setError(null);
            try {
                const data = await apiClient.get<StudentExperimentLog[]>(`/classes/${selectedClassId}/experiment-runs`, { signal: controller.signal });
                if (controller.signal.aborted) return;
                setLogs(data || []);
                setLoadedScope(scope);
            } catch (err: unknown) {
                if (isAbortError(err)) return;
                if (!controller.signal.aborted) {
                    setError(getErrorMessage(err, '获取日志数据失败'));
                    setLogs([]);
                }
            } finally {
                if (!controller.signal.aborted) {
                    setIsLoadingLogs(false);
                }
            }
        };

        fetchLogs();
        return () => { controller.abort(); };
    }, [selectedClassId, scope, hasSelectedClass]);

    // Transform logs to summary format
    const summaries = useMemo((): StudentExperimentSummary[] => {
        return logs.map(log => {
            const experiments = log.experiments || [];
            const totalDuration = experiments.reduce(
                (sum, exp) => sum + (exp.total_active_duration_seconds || 0),
                0
            );

            return {
                studentId: log.student_id,
                studentUsername: log.username,
                studentName: log.full_name,
                totalExperiments: experiments.length,
                totalDurationSeconds: totalDuration,
                averageDurationSeconds: experiments.length > 0 ? totalDuration / experiments.length : 0,
                lastActivityAt: experiments.length > 0
                    ? experiments.reduce((latest, exp) => {
                        const expTime = exp.last_activity_at ? new Date(exp.last_activity_at).getTime() : 0;
                        const latestTime = latest ? new Date(latest).getTime() : 0;
                        return expTime > latestTime ? exp.last_activity_at : latest;
                    }, null as string | null)
                    : null,
                experiments: experiments.map(exp => ({
                    experimentId: exp.experiment_id,
                    status: exp.status,
                    startTime: exp.start_time,
                    lastActivityAt: exp.last_activity_at,
                    completionTime: exp.completion_time,
                    durationSeconds: exp.total_active_duration_seconds || 0,
                    currentStep: exp.current_step,
                    highestCompletedStep: exp.highest_completed_step,
                    industry: exp.selected_industry,
                    company: exp.selected_company,
                    product: exp.selected_product,
                })),
            };
        });
    }, [logs]);

    // Filter by search (using debounced value)
    const filteredSummaries = useMemo(() => {
        if (!debouncedSearchTerm) return summaries;
        return summaries.filter(s =>
            s.studentUsername.toLowerCase().includes(debouncedSearchTerm) ||
            s.studentName.toLowerCase().includes(debouncedSearchTerm)
        );
    }, [summaries, debouncedSearchTerm]);

    // Overall statistics
    const totalStudents = summaries.length;
    const totalExperiments = summaries.reduce((sum, s) => sum + s.totalExperiments, 0);
    const totalDurationSeconds = summaries.reduce((sum, s) => sum + s.totalDurationSeconds, 0);
    const averageDurationPerExperiment = totalExperiments > 0 ? Math.round(totalDurationSeconds / totalExperiments) : 0;

    // Map status
    const mapStatus = (status: string) => {
        const statusMap: Record<string, { label: string; color: string }> = {
            'Completed': { label: '已完成', color: '#237804' },
            'In Progress': { label: '进行中', color: '#0958d9' },
            'Not Started': { label: '未开始', color: 'default' },
        };
        return statusMap[status] || { label: status, color: 'default' };
    };

    // Table columns
    const columns = [
        {
            title: '学号',
            dataIndex: 'studentUsername',
            key: 'studentUsername',
            width: 120,
            sorter: (a: StudentExperimentSummary, b: StudentExperimentSummary) =>
                a.studentUsername.localeCompare(b.studentUsername),
        },
        {
            title: '姓名',
            dataIndex: 'studentName',
            key: 'studentName',
            width: 100,
        },
        {
            title: '实验次数',
            dataIndex: 'totalExperiments',
            key: 'totalExperiments',
            width: 100,
            sorter: (a: StudentExperimentSummary, b: StudentExperimentSummary) =>
                a.totalExperiments - b.totalExperiments,
        },
        {
            title: '总时长',
            key: 'totalDuration',
            width: 120,
            render: (_: unknown, record: StudentExperimentSummary) => formatDuration(record.totalDurationSeconds),
            sorter: (a: StudentExperimentSummary, b: StudentExperimentSummary) =>
                a.totalDurationSeconds - b.totalDurationSeconds,
        },
        {
            title: '平均时长',
            key: 'averageDuration',
            width: 120,
            render: (_: unknown, record: StudentExperimentSummary) => formatDuration(record.averageDurationSeconds),
        },
        {
            title: '最后活动时间',
            dataIndex: 'lastActivityAt',
            key: 'lastActivityAt',
            width: 180,
            render: (value: string | null) => formatDateTime(value),
            sorter: (a: StudentExperimentSummary, b: StudentExperimentSummary) => {
                const dateA = a.lastActivityAt ? new Date(a.lastActivityAt).getTime() : 0;
                const dateB = b.lastActivityAt ? new Date(b.lastActivityAt).getTime() : 0;
                return dateA - dateB;
            },
        },
    ];

    // Expanded row for experiment details
    const expandedRowRender = (record: StudentExperimentSummary) => {
        const detailColumns = [
            {
                title: '实验ID',
                dataIndex: 'experimentId',
                key: 'experimentId',
                width: 80,
            },
            {
                title: '状态',
                dataIndex: 'status',
                key: 'status',
                width: 100,
                render: (status: string) => {
                    const mapped = mapStatus(status);
                    return <Tag color={mapped.color} variant={mapped.color === 'default' ? 'filled' : 'solid'}>{mapped.label}</Tag>;
                },
            },
            {
                title: '行业',
                dataIndex: 'industry',
                key: 'industry',
                width: 100,
                render: (text: string | null) => text || '—',
            },
            {
                title: '公司',
                dataIndex: 'company',
                key: 'company',
                width: 100,
                render: (text: string | null) => text || '—',
            },
            {
                title: '产品',
                dataIndex: 'product',
                key: 'product',
                width: 100,
                render: (text: string | null) => text || '—',
            },
            {
                title: '时长',
                key: 'duration',
                width: 100,
                render: (_: unknown, detail: StudentExperimentDetailSummary) => formatDuration(detail.durationSeconds),
            },
            {
                title: '开始时间',
                dataIndex: 'startTime',
                key: 'startTime',
                width: 160,
                render: (value: string | null) => formatDateTime(value),
            },
        ];

        return (
            <Card size="small" style={{ margin: '8px 0' }}>
                <Table
                    dataSource={record.experiments}
                    columns={detailColumns}
                    rowKey="experimentId"
                    size="small"
                    pagination={false}
                    locale={{ emptyText: '暂无实验记录' }}
                />
            </Card>
        );
    };

    if (isLoadingClasses) {
        return (
            <div style={{ display: 'flex', justifyContent: 'center', alignItems: 'center', height: 300 }}>
                <Spin size="large">
                    <div style={{ padding: 50, textAlign: 'center' }}>加载中...</div>
                </Spin>
            </div>
        );
    }

    return (
        <div>
            <Title level={2} style={{ marginBottom: 24, fontSize: 24 }}>实验日志</Title>

            {/* Statistics Cards */}
            <Row gutter={16} style={{ marginBottom: 24 }}>
                <Col span={6}>
                    <Card>
                        <Statistic
                            title="总学生数"
                            value={hasCurrentData ? totalStudents : '—'}
                            prefix={<TeamOutlined />}
                            suffix={<Text type="secondary" style={{ fontSize: 12 }}>当前班级</Text>}
                        />
                    </Card>
                </Col>
                <Col span={6}>
                    <Card>
                        <Statistic
                            title="总实验次数"
                            value={hasCurrentData ? totalExperiments : '—'}
                            styles={{ content: { color: '#237804' } }}
                            prefix={<ExperimentOutlined />}
                        />
                    </Card>
                </Col>
                <Col span={6}>
                    <Card>
                        <Statistic
                            title="总时长"
                            value={hasCurrentData ? formatDuration(totalDurationSeconds) : '—'}
                            styles={{ content: { color: '#0958d9' } }}
                            prefix={<ClockCircleOutlined />}
                        />
                    </Card>
                </Col>
                <Col span={6}>
                    <Card>
                        <Statistic
                            title="平均每次实验时长"
                            value={hasCurrentData ? formatDuration(averageDurationPerExperiment) : '—'}
                            styles={{ content: { color: '#ad6800' } }}
                            prefix={<FieldTimeOutlined />}
                        />
                    </Card>
                </Col>
            </Row>

            {/* Filters */}
            <Card style={{ marginBottom: 16 }}>
                <Space size="large" wrap>
                    <div>
                        <AcademicTermSelect
                            terms={terms}
                            value={selectedTermId}
                            onChange={setSelectedTermId}
                            loading={isLoadingTerms}
                        />
                    </div>
                    <div>
                        <Text strong style={{ marginRight: 8 }}>选择班级</Text>
                        <Select
                            aria-label="选择班级"
                            value={selectedClassId}
                            onChange={setSelectedClassId}
                            style={{ width: 200 }}
                            placeholder="请选择班级"
                            loading={isLoadingClasses}
                            options={classes.map(c => ({ value: String(c.class_id), label: c.class_name }))}
                        />
                    </div>
                    <div>
                        <Text strong style={{ marginRight: 8 }}>搜索学生</Text>
                        <Input
                            prefix={<SearchOutlined />}
                            placeholder="学号或姓名"
                            value={searchTerm}
                            onChange={e => setSearchTerm(e.target.value)}
                            style={{ width: 200 }}
                            allowClear
                        />
                    </div>
                </Space>
            </Card>

            {(classLoadError || error) && <Alert description={classLoadError || error} type="error" showIcon style={{ marginBottom: 16 }} />}

            {/* Logs Table */}
            <Card>
                <Table
                    dataSource={filteredSummaries}
                    columns={columns}
                    rowKey="studentId"
                    loading={isLoadingLogs}
                    expandable={{
                        columnTitle: '日志详情',
                        expandedRowRender,
                        rowExpandable: (record) => record.experiments.length > 0,
                    }}
                    pagination={{ defaultPageSize: 10, showTotal: (total) => `共 ${total} 名学生` }}
                    locale={{ emptyText: classLoadError ? '班级加载失败，请重试' : classes.length === 0 ? '当前学期暂无可管理的班级，请联系教师或管理员' : selectedClassId ? '暂无数据' : '请先选择班级' }}
                />
            </Card>
        </div>
    );
};

export default ExperimentLogs;
