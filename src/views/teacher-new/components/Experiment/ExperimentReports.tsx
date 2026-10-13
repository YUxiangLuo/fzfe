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
    Space,
    Statistic,
    Row,
    Col,
    Button,
    message,
    Tooltip
} from 'antd';
import {
    SearchOutlined,
    FileTextOutlined,
    CheckCircleOutlined,
    SyncOutlined,
    DownloadOutlined,
    ExportOutlined,
    FileZipOutlined,
    EditOutlined
} from '@ant-design/icons';
import { apiClient } from '../../../../utils/apiClient';
import { createAuthObjectUrl, openFileWithAuth } from '../../../../utils/authFile';
import { useObjectUrl } from '../../../../hooks/useObjectUrl';
import type { ExperimentReport } from '../../types';
import { formatDateTime } from '../../utils/format';
import { isAbortError, getErrorMessage } from '../../utils/error';
import ReviewReportModal from './ReviewReportModal';
import { useTermManagedClasses } from '../../utils/useTermManagedClasses';
import { compareNullableNumber, type SortOrder } from '../../utils/sort';
import {
    calculateOfficialReportAverage,
    getOfficialReportGrade,
    getReportActionLabel,
    getCurrentReportFeedback,
    getCurrentReportGrader,
    getReportReviewTarget,
    mergeReviewedReportRow,
} from '../../utils/reportReview';
import {
    commitExportScopeChange,
    createLatestObjectUrlRequest,
} from '../../utils/latestObjectUrlRequest';
import { REPORT_STATUS_COLORS } from '../../utils/gradeStatus';
import AcademicTermSelect from '../AcademicTermSelect';

const { Title, Text } = Typography;
const REPORT_ARCHIVE_DOWNLOAD_FILENAME = '当前有效实验报告.zip';
const REPORT_CSV_DOWNLOAD_FILENAME = '实验报告导出.csv';

const STATUS_META: Record<string, { label: string; color: string }> = {
    submitted: { label: '待评分', color: '#0958d9' },
    graded: { label: '已评分', color: '#237804' },
    rejected: { label: '已驳回', color: '#a8071a' },
    redo_in_progress: { label: '重做中', color: REPORT_STATUS_COLORS.redoInProgress },
    draft: { label: '未提交', color: 'default' },
};

const ExperimentReports: React.FC = () => {
    const {
        terms,
        selectedTermId,
        setSelectedTermId,
        classes,
        isLoading: isLoadingClasses,
        isLoadingTerms,
        error: classLoadError,
    } = useTermManagedClasses();
    const [reportRows, setReports] = useState<ExperimentReport[]>([]);
    const [loadedScope, setLoadedScope] = useState('');
    const [selectedClassId, setSelectedClassId] = useState<string>('');
    const [searchTerm, setSearchTerm] = useState('');
    const [isLoadingReports, setIsLoadingReports] = useState(false);
    const [error, setError] = useState<string | null>(null);
    const [reportsRefreshVersion, setReportsRefreshVersion] = useState(0);
    const scope = `${selectedTermId}:${selectedClassId}`;
    const hasSelectedClass = classes.some(c => c.term_id === selectedTermId && String(c.class_id) === selectedClassId);
    const hasCurrentData = hasSelectedClass && loadedScope === scope && !isLoadingReports && !isLoadingClasses && !error;
    const reports = useMemo(() => hasCurrentData ? reportRows : [], [hasCurrentData, reportRows]);

    // Pagination state
    const [currentPage, setCurrentPage] = useState(1);
    const [pageSize, setPageSize] = useState(10);

    // Review modal state
    const [reviewModalOpen, setReviewModalOpen] = useState(false);
    const [selectedReport, setSelectedReport] = useState<ExperimentReport | null>(null);

    // CSV export state
    const [isExportingCsv, setIsExportingCsv] = useState(false);
    const { url: exportedCsvUrl, setUrl: setExportedCsvUrl, clearUrl: clearExportedCsvUrl } = useObjectUrl();
    const csvExportRequestRef = useRef(createLatestObjectUrlRequest());

    // Reports archive export state
    const [isExportingReports, setIsExportingReports] = useState(false);
    const { url: exportedFileUrl, setUrl: setExportedFileUrl, clearUrl: clearExportedFileUrl } = useObjectUrl();
    const reportsExportRequestRef = useRef(createLatestObjectUrlRequest());

    const invalidateExports = useCallback(() => {
        csvExportRequestRef.current.invalidate();
        reportsExportRequestRef.current.invalidate();
        setIsExportingCsv(false);
        setIsExportingReports(false);
        clearExportedCsvUrl();
        clearExportedFileUrl();
    }, [clearExportedCsvUrl, clearExportedFileUrl]);

    const handleTermChange = useCallback((termId: number) => {
        commitExportScopeChange(termId, invalidateExports, (nextTermId) => {
            setSelectedClassId('');
            setSelectedTermId(nextTermId);
        });
    }, [invalidateExports, setSelectedTermId]);

    const handleClassChange = useCallback((classId: string) => {
        commitExportScopeChange(classId, invalidateExports, setSelectedClassId);
    }, [invalidateExports]);

    useEffect(() => {
        invalidateExports();
    }, [selectedClassId, invalidateExports]);

    useEffect(() => () => {
            csvExportRequestRef.current.invalidate();
            reportsExportRequestRef.current.invalidate();
    }, []);

    useEffect(() => {
        const firstClass = classes[0];
        handleClassChange(firstClass ? String(firstClass.class_id) : '');
        if (!firstClass) setReports([]);
    }, [classes, handleClassChange]);

    // Fetch reports
    useEffect(() => {
        if (!hasSelectedClass) {
            setReports([]);
            setLoadedScope('');
            setIsLoadingReports(false);
            setError(null);
            return;
        }

        const controller = new AbortController();

        const fetchReports = async () => {
            setIsLoadingReports(true);
            setError(null);
            try {
                const data = await apiClient.get<ExperimentReport[]>(`/classes/${selectedClassId}/reports`, { signal: controller.signal });
                if (controller.signal.aborted) return;
                setReports(data || []);
                setLoadedScope(scope);
            } catch (err: unknown) {
                if (isAbortError(err)) return;
                if (!controller.signal.aborted) {
                    setError(getErrorMessage(err, '获取报告数据失败'));
                    setReports([]);
                }
            } finally {
                if (!controller.signal.aborted) {
                    setIsLoadingReports(false);
                }
            }
        };

        fetchReports();
        return () => { controller.abort(); };
    }, [selectedClassId, scope, hasSelectedClass, reportsRefreshVersion]);

    // Filter reports
    const filteredReports = useMemo(() => {
        if (!searchTerm.trim()) return reports;
        const query = searchTerm.trim().toLowerCase();
        return reports.filter(r =>
            r.username.toLowerCase().includes(query) ||
            r.full_name.toLowerCase().includes(query)
        );
    }, [reports, searchTerm]);
    const hasClassReports = reports.length > 0;
    const hasExportableReportPdf = useMemo(
        () => reports.some((report) => (
            (report.status === 'submitted' || report.status === 'graded')
            && Boolean(report.pdf_file_path)
            && report.pdf_file_available !== false
        )),
        [reports],
    );

    useEffect(() => {
        setCurrentPage(1);
    }, [selectedClassId, searchTerm]);

    useEffect(() => {
        const maxPage = Math.max(1, Math.ceil(filteredReports.length / pageSize));
        if (currentPage > maxPage) {
            setCurrentPage(maxPage);
        }
    }, [filteredReports.length, currentPage, pageSize]);

    // Get report status
    const getReportStatus = (report: ExperimentReport): string => {
        if (report.status === 'redo_in_progress') return 'redo_in_progress';
        if (!report.report_id) return 'draft';
        if (report.status === 'rejected') return 'rejected';
        if (report.status === 'graded') return 'graded';
        if (report.status === 'submitted') return 'submitted';
        return 'draft';
    };

    // Statistics
    const stats = useMemo(() => {
        const total = reports.length;
        const submittedReports = reports.filter(r => ['submitted', 'graded'].includes(r.status || ''));
        const pendingReports = reports.filter(r => r.status === 'submitted');
        const gradedReports = reports.filter(r => r.status === 'graded');
        const retryRequiredReports = reports.filter(r =>
            r.status === 'rejected' || r.status === 'redo_in_progress'
        );

        const officialAverage = calculateOfficialReportAverage(gradedReports);
        const averageGrade = officialAverage === null ? '—' : officialAverage.toFixed(1);

        return {
            total,
            submitted: submittedReports.length,
            pendingReview: pendingReports.length,
            reviewed: gradedReports.length,
            averageGrade,
            retryRequiredReportsCount: retryRequiredReports.length,
        };
    }, [reports]);

    // Export CSV
    const handleExportCsv = useCallback(async () => {
        if (!selectedClassId || !hasClassReports || isExportingCsv) return;
        const request = csvExportRequestRef.current;
        const ticket = request.begin();
        setIsExportingCsv(true);
        clearExportedCsvUrl();
        try {
            const response = await apiClient.get<{ file_path: string }>(
                `/classes/${selectedClassId}/report-export.csv`,
                { signal: ticket.signal },
            );

            if (!response || !response.file_path) {
                throw new Error('导出失败：服务器未返回文件地址');
            }
            if (!request.isCurrent(ticket)) return;

            const objectUrl = await createAuthObjectUrl(response.file_path, ticket.signal);
            if (request.publish(ticket, objectUrl, setExportedCsvUrl)) {
                message.success('导出成功');
            }
        } catch (err: unknown) {
            if (isAbortError(err) || !request.isCurrent(ticket)) return;
            message.error(getErrorMessage(err, '导出 CSV 失败，请稍后再试。'));
        } finally {
            if (request.finish(ticket)) setIsExportingCsv(false);
        }
    }, [selectedClassId, hasClassReports, isExportingCsv, clearExportedCsvUrl, setExportedCsvUrl]);

    // Export all reports as ZIP
    const handleExportReports = useCallback(async () => {
        if (!selectedClassId || !hasExportableReportPdf || isExportingReports) return;
        const request = reportsExportRequestRef.current;
        const ticket = request.begin();
        setIsExportingReports(true);
        clearExportedFileUrl();
        try {
            const response = await apiClient.get<{ file_path: string }>(
                `/classes/${selectedClassId}/report-archive`,
                { signal: ticket.signal },
            );

            if (!response || !response.file_path) {
                throw new Error('导出失败：服务器未返回文件地址');
            }
            if (!request.isCurrent(ticket)) return;

            const objectUrl = await createAuthObjectUrl(response.file_path, ticket.signal);
            if (request.publish(ticket, objectUrl, setExportedFileUrl)) {
                message.success('报告文件导出成功');
            }
        } catch (err: unknown) {
            if (isAbortError(err) || !request.isCurrent(ticket)) return;
            message.error(getErrorMessage(err, '导出实验报告失败，请稍后再试。'));
        } finally {
            if (request.finish(ticket)) setIsExportingReports(false);
        }
    }, [selectedClassId, hasExportableReportPdf, isExportingReports, clearExportedFileUrl, setExportedFileUrl]);

    // Download report
    const handleDownload = (report: ExperimentReport) => {
        if (!report.pdf_file_path || report.pdf_file_available === false) {
            message.warning('报告文件不存在');
            return;
        }
        openFileWithAuth(report.pdf_file_path).catch((err: unknown) => {
            message.error(getErrorMessage(err, '下载失败'));
        });
    };

    // Open review modal
    const openReviewModal = (report: ExperimentReport) => {
        const reviewTarget = getReportReviewTarget(report);
        if (!reviewTarget) {
            message.warning('原驳回报告暂不可用，请刷新列表后重试。');
            return;
        }
        setSelectedReport(reviewTarget);
        setReviewModalOpen(true);
    };

    // Close review modal
    const closeReviewModal = () => {
        setReviewModalOpen(false);
        setSelectedReport(null);
    };

    // Handle review success
    const handleReviewSuccess = (updatedReport: ExperimentReport) => {
        invalidateExports();
        setReports(prev =>
            prev.map(r =>
                r.report_id === updatedReport.report_id
                    ? mergeReviewedReportRow(r, updatedReport)
                    : r
            )
        );
    };

    const handleReviewConflict = () => {
        closeReviewModal();
        invalidateExports();
        setReportsRefreshVersion((version) => version + 1);
    };

    // Table columns
    const columns = [
        {
            title: '序号',
            key: 'index',
            width: 70,
            render: (_: unknown, __: unknown, index: number) => (currentPage - 1) * pageSize + index + 1,
        },
        {
            title: '状态',
            key: 'status',
            width: 100,
            render: (_: unknown, record: ExperimentReport) => {
                const status = getReportStatus(record);
                const meta = STATUS_META[status] || { label: status, color: 'default' };
                return (
                    <Space direction="vertical" size={0}>
                        <Tag color={meta.color} variant={meta.color === 'default' ? 'filled' : 'solid'}>{meta.label}</Tag>
                        {record.rejected_report && (
                            <Text type="secondary" style={{ fontSize: 12 }}>含原驳回记录</Text>
                        )}
                    </Space>
                );
            },
            sorter: (a: ExperimentReport, b: ExperimentReport) =>
                getReportStatus(a).localeCompare(getReportStatus(b)),
        },
        {
            title: '姓名',
            dataIndex: 'full_name',
            key: 'full_name',
            width: 100,
        },
        {
            title: '学号',
            dataIndex: 'username',
            key: 'username',
            width: 120,
            sorter: (a: ExperimentReport, b: ExperimentReport) => a.username.localeCompare(b.username),
        },
        {
            title: '提交时间',
            dataIndex: 'submitted_at',
            key: 'submitted_at',
            width: 180,
            render: (value: string | null) => formatDateTime(value),
            sorter: (a: ExperimentReport, b: ExperimentReport) => {
                const aTime = a.submitted_at ? new Date(a.submitted_at).getTime() : 0;
                const bTime = b.submitted_at ? new Date(b.submitted_at).getTime() : 0;
                return aTime - bTime;
            },
        },
        {
            title: '报告得分',
            dataIndex: 'grade',
            key: 'grade',
            width: 100,
            render: (_grade: number | null, record: ExperimentReport) => getOfficialReportGrade(record.status, record.grade) ?? '—',
            sorter: (a: ExperimentReport, b: ExperimentReport, sortOrder: SortOrder) =>
                compareNullableNumber(
                    getOfficialReportGrade(a.status, a.grade),
                    getOfficialReportGrade(b.status, b.grade),
                    sortOrder,
                ),
        },
        {
            title: '评语',
            dataIndex: 'feedback',
            key: 'feedback',
            width: 200,
            ellipsis: true,
            render: (_feedback: string | null, record: ExperimentReport) => getCurrentReportFeedback(record),
        },
        {
            title: '评阅人',
            dataIndex: 'grader_name',
            key: 'grader_name',
            width: 100,
            render: (_name: string | null, record: ExperimentReport) => getCurrentReportGrader(record),
        },
        {
            title: '操作',
            key: 'action',
            width: 180,
            render: (_: unknown, record: ExperimentReport) => {
                const isPdfMissing = Boolean(record.pdf_file_path && record.pdf_file_available === false);
                const reviewTarget = getReportReviewTarget(record);
                const actionLabel = getReportActionLabel(record);

                return (
                    <Space>
                        {record.pdf_file_path && (
                            <Tooltip title={isPdfMissing ? '服务器上的 PDF 文件缺失' : '下载报告'}>
                                <Button
                                    type="link"
                                    icon={<DownloadOutlined />}
                                    disabled={isPdfMissing}
                                    onClick={() => handleDownload(record)}
                                >
                                    {isPdfMissing ? '文件缺失' : '下载'}
                                </Button>
                            </Tooltip>
                        )}
                        {reviewTarget && (
                            <Tooltip title={actionLabel}>
                                <Button
                                    type="primary"
                                    ghost
                                    icon={<EditOutlined />}
                                    aria-label={actionLabel}
                                    onClick={() => openReviewModal(record)}
                                >
                                    {actionLabel}
                                </Button>
                            </Tooltip>
                        )}
                    </Space>
                );
            },
        },
    ];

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
            <Title level={2} style={{ marginBottom: 24, fontSize: 24 }}>实验报告</Title>

            {/* Statistics */}
            <Row gutter={16} style={{ marginBottom: 24 }}>
                <Col span={6}>
                    <Card>
                        <Statistic
                            title="学生总数"
                            value={hasCurrentData ? stats.total : '—'}
                            prefix={<FileTextOutlined />}
                            suffix={<Text type="secondary" style={{ fontSize: 12 }}>当前班级</Text>}
                        />
                    </Card>
                </Col>
                <Col span={6}>
                    <Card>
                        <Statistic
                            title="当前有效提交"
                            value={hasCurrentData ? stats.submitted : '—'}
                            valueStyle={{ color: '#237804' }}
                            prefix={<CheckCircleOutlined />}
                            suffix={
                                stats.retryRequiredReportsCount > 0 ? (
                                    <Text type="secondary" style={{ fontSize: 12 }}>
                                        (另有 {stats.retryRequiredReportsCount} 人待重做或重做中)
                                    </Text>
                                ) : null
                            }
                        />
                    </Card>
                </Col>
                <Col span={6}>
                    <Card>
                        <Statistic
                            title="待评分"
                            value={hasCurrentData ? stats.pendingReview : '—'}
                            valueStyle={{ color: '#0958d9' }}
                            prefix={<SyncOutlined />}
                            suffix={<Text type="secondary" style={{ fontSize: 12 }}>待评阅</Text>}
                        />
                    </Card>
                </Col>
                <Col span={6}>
                    <Card>
                        <Statistic
                            title="报告平均得分"
                            value={hasCurrentData ? stats.averageGrade : '—'}
                            valueStyle={{ color: '#531dab' }}
                            prefix={<FileTextOutlined />}
                            suffix={<Text type="secondary" style={{ fontSize: 12 }}>分</Text>}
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
                            onChange={handleTermChange}
                            loading={isLoadingTerms}
                        />
                    </div>
                    <div>
                        <Text strong style={{ marginRight: 8 }}>选择班级</Text>
                        <Select
                            aria-label="选择班级"
                            value={selectedClassId}
                            onChange={handleClassChange}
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
                    <div style={{ marginLeft: 'auto' }}>
                        <Space>
                            {exportedFileUrl ? (
                                <Button
                                    type="primary"
                                    icon={<DownloadOutlined />}
                                    href={exportedFileUrl}
                                    download={REPORT_ARCHIVE_DOWNLOAD_FILENAME}
                                >
                                    下载报告文件
                                </Button>
                            ) : (
                                <Tooltip title={hasExportableReportPdf ? undefined : '当前班级没有可导出的待评分或已评分 PDF'}>
                                    <span>
                                        <Button
                                            icon={<FileZipOutlined />}
                                            onClick={handleExportReports}
                                            loading={isExportingReports}
                                            disabled={!selectedClassId || !hasExportableReportPdf}
                                        >
                                            导出当前有效报告
                                        </Button>
                                    </span>
                                </Tooltip>
                            )}
                            {exportedCsvUrl ? (
                                <Button
                                    type="primary"
                                    icon={<DownloadOutlined />}
                                    href={exportedCsvUrl}
                                    download={REPORT_CSV_DOWNLOAD_FILENAME}
                                >
                                    下载 CSV
                                </Button>
                            ) : (
                                <Button
                                    icon={<ExportOutlined />}
                                    onClick={handleExportCsv}
                                    loading={isExportingCsv}
                                    disabled={!selectedClassId || !hasClassReports}
                                >
                                    导出 CSV
                                </Button>
                            )}
                        </Space>
                    </div>
                </Space>
            </Card>

            {(classLoadError || error) && <Alert description={classLoadError || error} type="error" showIcon style={{ marginBottom: 16 }} />}

            {/* Reports Table */}
            <Card>
                <Table
                    dataSource={filteredReports}
                    columns={columns}
                    rowKey={(record) => `${record.user_id}-${record.report_id || 'no-report'}`}
                    loading={isLoadingReports}
                    pagination={{
                        current: currentPage,
                        pageSize,
                        onChange: (page, size) => { setCurrentPage(page); setPageSize(size); },
                        showTotal: (total) => `共 ${total} 份报告`,
                    }}
                    locale={{ emptyText: classLoadError ? '班级加载失败，请重试' : classes.length === 0 ? '当前学期暂无可管理的班级，请联系教师或管理员' : selectedClassId ? '暂无数据' : '请先选择班级' }}
                />
            </Card>

            {/* Review Modal */}
            <ReviewReportModal
                open={reviewModalOpen}
                report={selectedReport}
                onClose={closeReviewModal}
                onSuccess={handleReviewSuccess}
                onStatusConflict={handleReviewConflict}
            />
        </div>
    );
};

export default ExperimentReports;
