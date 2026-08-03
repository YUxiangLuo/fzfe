import React, { useState, useMemo, useCallback } from 'react';
import {
    Modal,
    Row,
    Col,
    Button,
    Input,
    InputNumber,
    Collapse,
    Descriptions,
    Divider,
    Space,
    Typography,
    Alert,
    message,
    Grid,
} from 'antd';
import {
    FileTextOutlined,
    CloseCircleOutlined,
    DownOutlined,
    UpOutlined,
} from '@ant-design/icons';
import { apiClient } from '../../../../utils/apiClient';
import { openFileWithAuth } from '../../../../utils/authFile';
import { useAuthObjectUrl } from '../../../../hooks/useAuthObjectUrl';
import type { ExperimentReport } from '../../types';
import { formatDateTime } from '../../utils/format';
import { getErrorMessage } from '../../utils/error';
import {
    buildReportRejectionPayload,
    getFeedbackMutation,
    getOptionalScoreMutation,
    getReportModalTitle,
    isReportStatusConflict,
    REJECTION_CONFIRM_COLOR,
} from '../../utils/reportReview';

const { Title, Text } = Typography;
const { TextArea } = Input;

// 实验步骤评分字段定义
const EXP_FLOW_SCORE_FIELDS = [
    { key: 'exp_flow_demand_data_preparation', label: '需求预测 - 数据准备', group: 'demand' },
    { key: 'exp_flow_demand_descriptive_stats', label: '需求预测 - 描述性统计', group: 'demand' },
    { key: 'exp_flow_demand_model_selection', label: '需求预测 - 模型选择', group: 'demand' },
    { key: 'exp_flow_demand_generate_results', label: '需求预测 - 生成预测结果', group: 'demand' },
    { key: 'exp_flow_production_inventory_calc', label: '生产计划 - 库存变量计算', group: 'production' },
    { key: 'exp_flow_production_service_level', label: '生产计划 - 服务水平计算', group: 'production' },
    { key: 'exp_flow_production_variable_calc', label: '生产计划 - 生产变量计算', group: 'production' },
    { key: 'exp_flow_production_plan_creation', label: '生产计划 - 制定计划', group: 'production' },
];

interface ReviewReportModalProps {
    open: boolean;
    report: ExperimentReport | null;
    onClose: () => void;
    onSuccess: (updatedReport: ExperimentReport) => void;
    onStatusConflict?: () => void;
}

const ReviewReportModal: React.FC<ReviewReportModalProps> = ({
    open,
    report,
    onClose,
    onSuccess,
    onStatusConflict,
}) => {
    const screens = Grid.useBreakpoint();
    const isNarrowViewport = screens.lg === false;
    // Review form state
    const [tempScore, setTempScore] = useState<string>('');
    const [tempModelQualityScore, setTempModelQualityScore] = useState<string>('');
    const [tempFeedback, setTempFeedback] = useState('');
    const [rejectReason, setRejectReason] = useState('');
    const [showExpFlowScores, setShowExpFlowScores] = useState(false);
    const [expFlowScores, setExpFlowScores] = useState<Record<string, string>>({
        exp_flow_demand_data_preparation: '',
        exp_flow_demand_descriptive_stats: '',
        exp_flow_demand_model_selection: '',
        exp_flow_demand_generate_results: '',
        exp_flow_production_inventory_calc: '',
        exp_flow_production_service_level: '',
        exp_flow_production_variable_calc: '',
        exp_flow_production_plan_creation: '',
    });
    const [isSaving, setIsSaving] = useState(false);
    const [isPreviewLoadError, setIsPreviewLoadError] = useState(false);
    const [previewErrorMessage, setPreviewErrorMessage] = useState<string | null>(null);
    const isPdfMissing = report?.pdf_file_available === false;
    const handlePreviewLoadError = useCallback((err: unknown) => {
        setIsPreviewLoadError(true);
        setPreviewErrorMessage(getErrorMessage(err, 'PDF 加载失败'));
    }, []);
    const pdfPreviewUrl = useAuthObjectUrl(open && !isPdfMissing ? report?.pdf_file_path : null, {
        onError: handlePreviewLoadError,
        logErrors: false,
    });

    // Reset state when report changes
    React.useEffect(() => {
        if (report) {
            setTempScore(report.grade !== null && report.grade !== undefined ? String(report.grade) : '');
            setTempModelQualityScore(
                report.experiment_grade?.model_quality !== null && report.experiment_grade?.model_quality !== undefined
                    ? String(report.experiment_grade.model_quality)
                    : ''
            );
            setTempFeedback(report.feedback || '');
            setRejectReason('');
            setIsPreviewLoadError(false);
            setPreviewErrorMessage(null);

            const eg = report.experiment_grade;
            setExpFlowScores({
                exp_flow_demand_data_preparation: eg?.exp_flow_demand_data_preparation != null ? String(eg.exp_flow_demand_data_preparation) : '',
                exp_flow_demand_descriptive_stats: eg?.exp_flow_demand_descriptive_stats != null ? String(eg.exp_flow_demand_descriptive_stats) : '',
                exp_flow_demand_model_selection: eg?.exp_flow_demand_model_selection != null ? String(eg.exp_flow_demand_model_selection) : '',
                exp_flow_demand_generate_results: eg?.exp_flow_demand_generate_results != null ? String(eg.exp_flow_demand_generate_results) : '',
                exp_flow_production_inventory_calc: eg?.exp_flow_production_inventory_calc != null ? String(eg.exp_flow_production_inventory_calc) : '',
                exp_flow_production_service_level: eg?.exp_flow_production_service_level != null ? String(eg.exp_flow_production_service_level) : '',
                exp_flow_production_variable_calc: eg?.exp_flow_production_variable_calc != null ? String(eg.exp_flow_production_variable_calc) : '',
                exp_flow_production_plan_creation: eg?.exp_flow_production_plan_creation != null ? String(eg.exp_flow_production_plan_creation) : '',
            });
        }
    }, [open, report]);

    // Validation
    const isScoreValid = useMemo(() => {
        if (!tempScore.trim()) return true;
        const val = Number(tempScore);
        return !Number.isNaN(val) && val >= 0 && val <= 100;
    }, [tempScore]);

    const isModelQualityScoreValid = useMemo(() => {
        if (!tempModelQualityScore.trim()) return true;
        const val = Number(tempModelQualityScore);
        return !Number.isNaN(val) && val >= 0 && val <= 100;
    }, [tempModelQualityScore]);

    const areExpFlowScoresValid = useMemo(() => {
        return Object.values(expFlowScores).every((value) => {
            if (!value.trim()) return true;
            const val = Number(value);
            return !Number.isNaN(val) && val >= 0 && val <= 100;
        });
    }, [expFlowScores]);

    const canSubmitReview = useMemo(() => {
        return isScoreValid && isModelQualityScoreValid && areExpFlowScoresValid;
    }, [isScoreValid, isModelQualityScoreValid, areExpFlowScoresValid]);

    const hasAnyScoringInput = useMemo(() => {
        return Boolean(
            tempScore.trim() ||
            tempModelQualityScore.trim() ||
            Object.values(expFlowScores).some((value) => value.trim())
        );
    }, [tempScore, tempModelQualityScore, expFlowScores]);

    const handleMutationError = useCallback((err: unknown, fallback: string) => {
        if (isReportStatusConflict(err)) {
            message.warning('报告评阅内容已被其他评阅操作更新，正在刷新列表，请重新查看。');
            if (onStatusConflict) {
                onStatusConflict();
            } else {
                onClose();
            }
            return;
        }
        message.error(getErrorMessage(err, fallback));
    }, [onClose, onStatusConflict]);

    // Save review
    const handleSaveReview = async () => {
        if (!report || !report.report_id) return;
        if (!report.review_revision) {
            message.warning('报告评阅版本缺失，正在刷新列表，请重新查看。');
            if (onStatusConflict) onStatusConflict();
            else onClose();
            return;
        }
        if (!canSubmitReview) {
            message.error('请检查评分是否在 0-100 之间');
            return;
        }

        const payload: {
            expected_status: 'submitted' | 'graded';
            expected_review_revision: string;
            grade?: number;
            feedback?: string;
            experiment_grade?: Record<string, number | null>;
            status?: string;
        } = {
            expected_status: report.status === 'graded' ? 'graded' : 'submitted',
            expected_review_revision: report.review_revision,
        };

        if (tempScore.trim()) {
            payload.grade = Number(tempScore);
        }

        // Build experiment_grade object
        const experimentGrade: Record<string, number | null> = {};
        let hasExperimentGrade = false;

        const modelQualityMutation = getOptionalScoreMutation(
            report.experiment_grade?.model_quality,
            tempModelQualityScore,
        );
        if (modelQualityMutation !== undefined) {
            experimentGrade.model_quality = modelQualityMutation;
            hasExperimentGrade = true;
        }

        // Process experiment flow scores
        for (const [key, value] of Object.entries(expFlowScores)) {
            const originalValue = report.experiment_grade?.[
                key as keyof NonNullable<ExperimentReport['experiment_grade']>
            ];
            const mutation = getOptionalScoreMutation(originalValue, value);
            if (mutation !== undefined) {
                experimentGrade[key] = mutation;
                hasExperimentGrade = true;
            }
        }

        if (hasExperimentGrade) {
            payload.experiment_grade = experimentGrade;
        }

        const feedbackMutation = getFeedbackMutation(report.feedback, tempFeedback);
        if (feedbackMutation !== undefined) {
            // Sending an explicit empty string is intentional: the API turns
            // it into NULL so a reviewer can remove an obsolete comment.
            payload.feedback = feedbackMutation;
        }

        if (payload.grade === undefined && !hasExperimentGrade && payload.feedback === undefined) {
            message.error('请至少填写一项成绩或评语');
            return;
        }

        if (hasExperimentGrade && payload.grade === undefined) {
            message.error('填写实验成绩时必须同时填写报告得分');
            return;
        }

        // Only mark as graded if score is submitted
        if (payload.grade !== undefined || hasExperimentGrade) {
            payload.status = 'graded';
        }

        setIsSaving(true);
        try {
            const updatedReport = await apiClient.put(`/reports/${report.report_id}`, payload);
            message.success('评阅结果保存成功');
            onSuccess(updatedReport as ExperimentReport);
            onClose();
        } catch (err: unknown) {
            handleMutationError(err, '保存评阅结果失败');
        } finally {
            setIsSaving(false);
        }
    };

    // Reject report
    const handleReject = () => {
        if (!report || !report.report_id) return;
        if (!report.review_revision) {
            message.warning('报告评阅版本缺失，正在刷新列表，请重新查看。');
            if (onStatusConflict) onStatusConflict();
            else onClose();
            return;
        }

        if (!rejectReason.trim()) {
            message.error('驳回报告时必须填写驳回原因');
            return;
        }

        const reportId = report.report_id;
        const reviewRevision = report.review_revision;
        const reason = rejectReason.trim();
        Modal.confirm({
            title: '确认驳回并要求学生完整重做？',
            content: '本次实验和报告将作废，不再计入正式成绩。旧记录会保留，学生必须从第 1 步创建新的实验并重新提交报告。',
            okText: '确认驳回并要求重做',
            okType: 'danger',
            okButtonProps: {
                style: {
                    backgroundColor: REJECTION_CONFIRM_COLOR,
                    borderColor: REJECTION_CONFIRM_COLOR,
                    color: '#ffffff',
                },
            },
            cancelText: '取消',
            onOk: async () => {
                setIsSaving(true);
                try {
                    const updatedReport = await apiClient.put(
                        `/reports/${reportId}`,
                        buildReportRejectionPayload(reason, reviewRevision),
                    );
                    message.success('报告已驳回，学生需要完整重做实验');
                    onSuccess(updatedReport as ExperimentReport);
                    onClose();
                } catch (err: unknown) {
                    handleMutationError(err, '驳回失败');
                } finally {
                    setIsSaving(false);
                }
            },
        });
    };

    if (!report) return null;
    const pdfFilePath = report.pdf_file_path;
    const isRejectedOrRedo = report.status === 'rejected' || report.status === 'redo_in_progress';
    const previousRejectedReport = report.status === 'redo_in_progress' ? null : report.rejected_report;
    const unavailableSuffix = isRejectedOrRedo
        ? '驳回原因仍可正常查看。'
        : '仍可继续评分或驳回。';
    const previewUnavailableMessage = isPdfMissing
        ? `服务器上的 PDF 文件缺失，${unavailableSuffix}`
        : (previewErrorMessage ? `${previewErrorMessage}，${unavailableSuffix}` : `PDF 加载失败，${unavailableSuffix}`);
    const previousRejectionContext = previousRejectedReport ? (
        <Alert
            type="warning"
            showIcon
            title={report.status === 'rejected'
                ? '上一轮驳回要求（只读）'
                : '原驳回要求（只读）'}
            description={(
                <Space orientation="vertical" size={8} style={{ width: '100%' }}>
                    <Text style={{ whiteSpace: 'pre-wrap' }}>
                        {previousRejectedReport.feedback || '教师未填写驳回原因'}
                    </Text>
                    <Text type="secondary" style={{ fontSize: 12 }}>
                        原报告提交时间：{formatDateTime(previousRejectedReport.submitted_at)}
                        {previousRejectedReport.grader_name
                            ? ` · 驳回人：${previousRejectedReport.grader_name}`
                            : ''}
                    </Text>
                    {previousRejectedReport.pdf_file_path
                        && previousRejectedReport.pdf_file_available !== false ? (
                        <Button
                            type="link"
                            size="small"
                            icon={<FileTextOutlined />}
                            aria-label="查看重做前原报告"
                            style={{
                                color: '#0958d9',
                                paddingInline: 0,
                                width: 'fit-content',
                            }}
                            onClick={() => {
                                openFileWithAuth(previousRejectedReport.pdf_file_path!).catch((err: unknown) => {
                                    message.error(getErrorMessage(err, '打开原报告失败'));
                                });
                            }}
                        >
                            查看重做前原报告
                        </Button>
                    ) : (
                        <Text type="secondary">原报告 PDF 文件不可用</Text>
                    )}
                </Space>
            )}
            style={{ marginBottom: 24, textAlign: 'left' }}
        />
    ) : null;

    return (
        <Modal
            title={getReportModalTitle(report.status, report.full_name || '')}
            open={open}
            onCancel={onClose}
            width={isNarrowViewport ? 'calc(100vw - 16px)' : 'calc(100vw - 48px)'}
            footer={null}
            style={{ top: isNarrowViewport ? 8 : 24, paddingBottom: isNarrowViewport ? 8 : 24, maxWidth: '1600px' }}
            styles={{
                header: { padding: isNarrowViewport ? '12px 16px' : '16px 24px', marginBottom: 0, borderBottom: '1px solid #f0f0f0' },
                container: { height: isNarrowViewport ? 'calc(100vh - 16px)' : 'calc(100vh - 48px)', padding: 0 },
                body: {
                    padding: 0,
                    height: isNarrowViewport ? 'calc(100vh - 72px)' : 'calc(100vh - 105px)',
                    overflow: isNarrowViewport ? 'auto' : 'hidden',
                }
            }}
        >
            <Row style={{ height: isNarrowViewport ? 'auto' : '100%' }}>
                {/* Left side - PDF Preview */}
                <Col
                    xs={24}
                    lg={16}
                    style={{
                        height: isNarrowViewport ? 320 : '100%',
                        padding: isNarrowViewport ? 12 : 24,
                        borderRight: isNarrowViewport ? 'none' : '1px solid #f0f0f0',
                        borderBottom: isNarrowViewport ? '1px solid #f0f0f0' : 'none',
                    }}
                >
                    {pdfFilePath && !isPdfMissing && !isPreviewLoadError ? (
                        <div style={{ height: '100%', background: '#f5f5f5', borderRadius: 8, overflow: 'hidden', position: 'relative' }}>
                            <iframe
                                src={pdfPreviewUrl ?? undefined}
                                title="学生实验报告 PDF 预览"
                                style={{ width: '100%', height: '100%', border: 'none' }}
                                onError={() => setIsPreviewLoadError(true)}
                            />
                        </div>
                    ) : pdfFilePath ? (
                        <div style={{ height: '100%', background: '#f5f5f5', borderRadius: 8, display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
                            <div style={{ width: 'min(520px, 90%)', textAlign: 'center', color: '#595959' }}>
                                <FileTextOutlined style={{ fontSize: 48, marginBottom: 16 }} />
                                <Alert
                                    type={isPdfMissing ? 'warning' : 'error'}
                                    title={isPdfMissing ? '报告文件缺失' : 'PDF 加载失败'}
                                    description={previewUnavailableMessage}
                                    showIcon
                                    style={{ marginBottom: 12, textAlign: 'left' }}
                                />
                                {!isPdfMissing && (
                                    <Button
                                        type="link"
                                        onClick={() => {
                                            if (!pdfFilePath) return;
                                            openFileWithAuth(pdfFilePath).catch((err: unknown) => {
                                                message.error(getErrorMessage(err, '下载失败'));
                                            });
                                        }}
                                    >
                                        点击下载查看
                                    </Button>
                                )}
                            </div>
                        </div>
                    ) : (
                        <div style={{ height: '100%', background: '#f5f5f5', borderRadius: 8, display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
                            <div style={{ textAlign: 'center', color: '#595959' }}>
                                <FileTextOutlined style={{ fontSize: 48, marginBottom: 16 }} />
                                <p>该报告没有可预览的文件</p>
                            </div>
                        </div>
                    )}
                </Col>

                {/* Right side - Review Form */}
                <Col
                    xs={24}
                    lg={8}
                    style={{
                        height: isNarrowViewport ? 'auto' : '100%',
                        padding: isNarrowViewport ? 16 : 24,
                        background: '#fafafa',
                        overflowY: isNarrowViewport ? 'visible' : 'auto',
                    }}
                >
                    {/* Rejected Status */}
                    {isRejectedOrRedo ? (
                        <div style={{ textAlign: 'center', padding: '40px 0' }}>
                            <div style={{
                                width: 80,
                                height: 80,
                                borderRadius: '50%',
                                background: '#fff2f0',
                                display: 'flex',
                                alignItems: 'center',
                                justifyContent: 'center',
                                margin: '0 auto 24px'
                            }}>
                                <CloseCircleOutlined style={{ fontSize: 40, color: '#cf1322' }} />
                            </div>
                            <Title
                                level={2}
                                style={{
                                    color: REJECTION_CONFIRM_COLOR,
                                    fontSize: 20,
                                    lineHeight: 1.4,
                                    marginBottom: 16,
                                }}
                            >
                                {report.status === 'redo_in_progress' ? '学生正在完整重做' : '报告已驳回'}
                            </Title>
                            <Text type="secondary" style={{ display: 'block', marginBottom: 24 }}>
                                本次实验和报告已作废，不计入正式成绩；原始记录已归档。<br />
                                {report.status === 'redo_in_progress'
                                    ? '学生完成新的实验并提交报告后，方可再次评阅。'
                                    : '需等待学生开始重做并提交新的报告后，方可再次评阅。'}
                            </Text>
                            {report.feedback && (
                                <Alert
                                    title="驳回原因"
                                    description={report.feedback}
                                    type="error"
                                    style={{ marginBottom: 24, textAlign: 'left' }}
                                />
                            )}
                            {previousRejectionContext}
                            <Button onClick={onClose} block>
                                关闭
                            </Button>
                        </div>
                    ) : (
                        <>
                            {/* Student Info */}
                            <Descriptions column={1} size="small" style={{ marginBottom: 24 }}>
                                <Descriptions.Item label="学生">{report.full_name}</Descriptions.Item>
                                <Descriptions.Item label="学号">{report.username}</Descriptions.Item>
                                <Descriptions.Item label="提交时间">
                                    {formatDateTime(report.submitted_at)}
                                </Descriptions.Item>
                            </Descriptions>

                            {previousRejectionContext}

                            <Divider />

                            {/* Report Score */}
                            <div style={{ marginBottom: 16 }}>
                                <Text strong>实验报告得分（0-100）</Text>
                                <InputNumber
                                    aria-label="实验报告得分"
                                    min={0}
                                    max={100}
                                    value={tempScore === '' ? undefined : Number(tempScore)}
                                    onChange={(val) => setTempScore(val == null ? '' : String(val))}
                                    style={{ width: '100%', marginTop: 8 }}
                                    placeholder="请输入报告得分"
                                />
                                {!isScoreValid && (
                                    <Text type="danger" style={{ fontSize: 12 }}>分数需在 0-100 之间</Text>
                                )}
                            </div>

                            {/* Model Quality Score */}
                            <div style={{ marginBottom: 16 }}>
                                <Text strong>模型选择得分（0-100）</Text>
                                <InputNumber
                                    aria-label="模型选择得分"
                                    min={0}
                                    max={100}
                                    value={tempModelQualityScore === '' ? undefined : Number(tempModelQualityScore)}
                                    onChange={(val) => setTempModelQualityScore(val == null ? '' : String(val))}
                                    style={{ width: '100%', marginTop: 8 }}
                                    placeholder="请输入模型选择得分"
                                />
                                {!isModelQualityScoreValid && (
                                    <Text type="danger" style={{ fontSize: 12 }}>分数需在 0-100 之间</Text>
                                )}
                            </div>

                            <Divider />

                            {/* Experiment Flow Scores - Collapsible */}
                            <Collapse
                                ghost
                                activeKey={showExpFlowScores ? ['1'] : []}
                                onChange={(keys) => setShowExpFlowScores(keys.length > 0)}
                                style={{ marginBottom: 16 }}
                                items={[{
                                    key: '1',
                                    label: <Text strong>实验步骤评分（可选）</Text>,
                                    extra: showExpFlowScores ? <UpOutlined /> : <DownOutlined />,
                                    children: (
                                        <>
                                    {/* Demand Forecast Group */}
                                    <div style={{ marginBottom: 16 }}>
                                        <Text type="secondary" style={{ fontSize: 12, display: 'block', marginBottom: 8 }}>
                                            需求预测任务：
                                        </Text>
                                        {EXP_FLOW_SCORE_FIELDS.filter(f => f.group === 'demand').map(field => (
                                            <div key={field.key} style={{ marginBottom: 12 }}>
                                                <Text style={{ fontSize: 13 }}>{field.label}</Text>
                                                <InputNumber
                                                    aria-label={`${field.label}评分`}
                                                    min={0}
                                                    max={100}
                                                    value={expFlowScores[field.key] === '' ? undefined : Number(expFlowScores[field.key])}
                                                    onChange={(val) => setExpFlowScores(prev => ({
                                                        ...prev,
                                                        [field.key]: val == null ? '' : String(val)
                                                    }))}
                                                    style={{ width: '100%', marginTop: 4 }}
                                                    placeholder="0-100"
                                                    size="small"
                                                />
                                            </div>
                                        ))}
                                    </div>

                                    {/* Production Planning Group */}
                                    <div>
                                        <Text type="secondary" style={{ fontSize: 12, display: 'block', marginBottom: 8, marginTop: 16 }}>
                                            生产计划决策任务：
                                        </Text>
                                        {EXP_FLOW_SCORE_FIELDS.filter(f => f.group === 'production').map(field => (
                                            <div key={field.key} style={{ marginBottom: 12 }}>
                                                <Text style={{ fontSize: 13 }}>{field.label}</Text>
                                                <InputNumber
                                                    aria-label={`${field.label}评分`}
                                                    min={0}
                                                    max={100}
                                                    value={expFlowScores[field.key] === '' ? undefined : Number(expFlowScores[field.key])}
                                                    onChange={(val) => setExpFlowScores(prev => ({
                                                        ...prev,
                                                        [field.key]: val == null ? '' : String(val)
                                                    }))}
                                                    style={{ width: '100%', marginTop: 4 }}
                                                    placeholder="0-100"
                                                    size="small"
                                                />
                                            </div>
                                        ))}
                                    </div>

                                    {!areExpFlowScoresValid && (
                                        <Text type="danger" style={{ fontSize: 12 }}>所有步骤评分需在 0-100 之间</Text>
                                    )}
                                        </>
                                    ),
                                }]}
                            />

                            <Divider />

                            {/* Feedback */}
                            <div style={{ marginBottom: 16 }}>
                                <Text strong>评语（评分时使用）</Text>
                                <TextArea
                                    aria-label="评语"
                                    value={tempFeedback}
                                    onChange={(e) => setTempFeedback(e.target.value)}
                                    rows={4}
                                    style={{ marginTop: 8 }}
                                    placeholder="请输入评语，可为空"
                                />
                            </div>

                            {/* Action Buttons */}
                            <Space orientation="vertical" style={{ width: '100%' }} size="middle">
                                <Button
                                    type="primary"
                                    onClick={handleSaveReview}
                                    disabled={!canSubmitReview || (hasAnyScoringInput && !tempScore.trim())}
                                    loading={isSaving}
                                    block
                                >
                                    保存评阅结果
                                </Button>
                                {hasAnyScoringInput && !tempScore.trim() && (
                                    <Text type="danger" style={{ fontSize: 12 }}>
                                        填写实验成绩时必须同时填写报告得分
                                    </Text>
                                )}
                                <Button onClick={onClose} block>
                                    取消
                                </Button>
                            </Space>

                            <Divider />

                            {/* Reject Section */}
                            {report.status === 'submitted' && <div style={{
                                background: '#fff2f0',
                                border: '1px solid #ffccc7',
                                borderRadius: 8,
                                padding: 16
                            }}>
                                <Text strong style={{ color: '#cf1322', display: 'block', marginBottom: 8 }}>
                                    驳回原因（驳回时必填）
                                </Text>
                                <TextArea
                                    aria-label="驳回原因"
                                    value={rejectReason}
                                    onChange={(e) => setRejectReason(e.target.value)}
                                    rows={3}
                                    style={{ marginBottom: 8 }}
                                    placeholder="请输入具体的修改建议..."
                                />
                                <Button
                                    danger
                                    style={{ color: REJECTION_CONFIRM_COLOR, borderColor: REJECTION_CONFIRM_COLOR }}
                                    onClick={handleReject}
                                    disabled={isSaving || !rejectReason.trim()}
                                    loading={isSaving}
                                    block
                                >
                                    驳回并要求重做
                                </Button>
                            </div>}
                        </>
                    )}
                </Col>
            </Row>
        </Modal>
    );
};

export default ReviewReportModal;
