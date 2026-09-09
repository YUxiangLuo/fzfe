import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
    Card,
    InputNumber,
    Button,
    Space,
    Select,
    message,
    Spin,
    Alert,
    Typography,
    Progress,
    Row,
    Col,
    Tooltip
} from 'antd';
import {
    SaveOutlined,
    ReloadOutlined,
    InfoCircleOutlined
} from '@ant-design/icons';
import { apiClient } from '../../../../utils/apiClient';
import type { GradeWeights as GradeWeightsApi } from '../../types';
import type { components } from '../../../../generated/api-schema';
import { isAbortError, getErrorMessage } from '../../utils/error';
import { useTermManagedClasses } from '../../utils/useTermManagedClasses';
import AcademicTermSelect from '../AcademicTermSelect';

const { Title, Text } = Typography;

type FlowKey =
    | 'exp_flow_demand_data_preparation'
    | 'exp_flow_demand_descriptive_stats'
    | 'exp_flow_demand_model_selection'
    | 'exp_flow_demand_generate_results'
    | 'exp_flow_production_inventory_calc'
    | 'exp_flow_production_service_level'
    | 'exp_flow_production_variable_calc'
    | 'exp_flow_production_plan_creation'
    | 'exp_flow_report_submission';

type TopLevelKey = 'exp_flow_weight' | 'knowledge_test_weight' | 'model_quality_weight' | 'report_quality_weight';

interface FlowItem {
    key: FlowKey;
    label: string;
}

interface TopLevelItem {
    key: TopLevelKey;
    label: string;
    color: string;
}

const FLOW_ITEMS: FlowItem[] = [
    { key: 'exp_flow_demand_data_preparation', label: '需求预测 - 数据准备' },
    { key: 'exp_flow_demand_descriptive_stats', label: '需求预测 - 描述性统计' },
    { key: 'exp_flow_demand_model_selection', label: '需求预测 - 模型选择' },
    { key: 'exp_flow_demand_generate_results', label: '需求预测 - 结果生成' },
    { key: 'exp_flow_production_inventory_calc', label: '生产计划 - 库存计算' },
    { key: 'exp_flow_production_service_level', label: '生产计划 - 服务水平' },
    { key: 'exp_flow_production_variable_calc', label: '生产计划 - 变量计算' },
    { key: 'exp_flow_production_plan_creation', label: '生产计划 - 计划创建' },
    { key: 'exp_flow_report_submission', label: '报告提交' },
];

const TOP_LEVEL_ITEMS: TopLevelItem[] = [
    { key: 'exp_flow_weight', label: '实验流程', color: '#0958d9' },
    { key: 'knowledge_test_weight', label: '知识点测试', color: '#237804' },
    { key: 'model_quality_weight', label: '模型选择', color: '#ad6800' },
    { key: 'report_quality_weight', label: '实验报告', color: '#c41d7f' },
];

const DEFAULT_WEIGHTS: GradeWeightsApi = {
    exp_flow_weight: 40,
    exp_flow_demand_data_preparation: 5,
    exp_flow_demand_descriptive_stats: 5,
    exp_flow_demand_model_selection: 10,
    exp_flow_demand_generate_results: 10,
    exp_flow_production_inventory_calc: 10,
    exp_flow_production_service_level: 5,
    exp_flow_production_variable_calc: 5,
    exp_flow_production_plan_creation: 15,
    exp_flow_report_submission: 35,
    knowledge_test_weight: 20,
    model_quality_weight: 20,
    report_quality_weight: 20,
};

const GradeWeights: React.FC = () => {
    const {
        terms,
        selectedTermId,
        setSelectedTermId,
        classes,
        isLoading: isLoadingClasses,
        isLoadingTerms,
        error: classLoadError,
    } = useTermManagedClasses();
    const [selectedClassId, setSelectedClassId] = useState<string>('');
    const [weights, setWeights] = useState<GradeWeightsApi | null>(null);
    const [expectedWeights, setExpectedWeights] = useState<GradeWeightsApi | null>(null);
    const [reloadCount, setReloadCount] = useState(0);
    const [loadedClassId, setLoadedClassId] = useState<string | null>(null);
    const [isLoadingWeights, setIsLoadingWeights] = useState(false);
    const [isSaving, setIsSaving] = useState(false);
    const [error, setError] = useState<string | null>(null);
    const loadRequestIdRef = useRef(0);

    const invalidateLoadedPolicy = useCallback(() => {
        loadRequestIdRef.current += 1;
        setWeights(null);
        setExpectedWeights(null);
        setLoadedClassId(null);
        setError(null);
    }, []);

    useEffect(() => {
        const firstClass = classes[0];
        const nextClassId = firstClass ? String(firstClass.class_id) : '';
        invalidateLoadedPolicy();
        setSelectedClassId(nextClassId);
    }, [classes, invalidateLoadedPolicy]);

    const handleTermChange = useCallback((termId: number) => {
        if (termId === selectedTermId) return;
        invalidateLoadedPolicy();
        setSelectedTermId(termId);
    }, [invalidateLoadedPolicy, selectedTermId, setSelectedTermId]);

    const handleClassChange = useCallback((classId: string) => {
        if (classId === selectedClassId) return;
        invalidateLoadedPolicy();
        setSelectedClassId(classId);
    }, [invalidateLoadedPolicy, selectedClassId]);

    // Fetch weights
    useEffect(() => {
        if (!selectedClassId) {
            invalidateLoadedPolicy();
            setIsLoadingWeights(false);
            return;
        }

        const controller = new AbortController();
        const requestId = ++loadRequestIdRef.current;

        const fetchWeights = async () => {
            setIsLoadingWeights(true);
            setWeights(null);
            setLoadedClassId(null);
            setError(null);
            try {
                const data = await apiClient.get<GradeWeightsApi>(
                    `/classes/${selectedClassId}/grading-policy`,
                    { signal: controller.signal },
                );
                if (controller.signal.aborted || requestId !== loadRequestIdRef.current) return;
                if (!data) throw new Error('服务器未返回成绩权重');
                setWeights(data);
                setExpectedWeights(data);
                setLoadedClassId(selectedClassId);
            } catch (err: unknown) {
                if (isAbortError(err)) return;
                if (!controller.signal.aborted && requestId === loadRequestIdRef.current) {
                    setWeights(null);
                    setLoadedClassId(null);
                    setError(getErrorMessage(err, '获取成绩权重失败'));
                }
            } finally {
                if (!controller.signal.aborted && requestId === loadRequestIdRef.current) {
                    setIsLoadingWeights(false);
                }
            }
        };

        fetchWeights();
        return () => {
            controller.abort();
            if (loadRequestIdRef.current === requestId) loadRequestIdRef.current += 1;
        };
    }, [invalidateLoadedPolicy, selectedClassId, reloadCount]);

    const isPolicyReady = Boolean(
        selectedClassId
        && loadedClassId === selectedClassId
        && weights
        && expectedWeights
        && !isLoadingWeights
        && !error,
    );

    // Calculate totals
    const topLevelTotal = useMemo(() => {
        if (!weights) return null;
        return TOP_LEVEL_ITEMS.reduce((sum, item) => sum + (weights[item.key] || 0), 0);
    }, [weights]);

    const flowDetailTotal = useMemo(() => {
        if (!weights) return null;
        return FLOW_ITEMS.reduce((sum, item) => sum + (weights[item.key] || 0), 0);
    }, [weights]);

    // Handle weight change
    const handleTopLevelChange = (key: TopLevelKey, value: number | null) => {
        setWeights(prev => prev ? ({ ...prev, [key]: value || 0 }) : prev);
    };

    const handleFlowChange = (key: FlowKey, value: number | null) => {
        setWeights(prev => prev ? ({ ...prev, [key]: value || 0 }) : prev);
    };

    // Reset to defaults
    const resetToDefaults = () => {
        if (!isPolicyReady) return;
        setWeights({ ...DEFAULT_WEIGHTS });
        message.info('已恢复默认权重');
    };

    // Save weights
    const saveWeights = async () => {
        if (!isPolicyReady || !weights || !expectedWeights || !loadedClassId) {
            message.warning('当前班级成绩权重尚未成功加载，请刷新后重试');
            return;
        }

        if (topLevelTotal !== 100) {
            message.error('顶层权重总和必须为 100%');
            return;
        }

        if (flowDetailTotal !== 100) {
            message.error('流程细节权重总和必须为 100%');
            return;
        }

        const requestId = loadRequestIdRef.current;
        setIsSaving(true);
        try {
            const endpoint = `/classes/${loadedClassId}/grading-policy`;
            const payload = { ...weights, expected_weights: expectedWeights } satisfies components['schemas']['UpdateGradeWeightsRequest'];
            const updated = await apiClient.put<GradeWeightsApi>(endpoint, payload);
            if (requestId !== loadRequestIdRef.current) return;
            if (!updated) throw new Error('服务器未返回保存后的成绩权重，请重新加载确认');
            setWeights(updated);
            setExpectedWeights(updated);
            message.success('权重保存成功');
        } catch (err: unknown) {
            if (requestId !== loadRequestIdRef.current) return;
            if (err instanceof Error && 'status' in err && err.status === 409) {
                setError('成绩权重已被其他操作修改。请点击“重新加载”，获取最新权重后再编辑保存。');
            }
            message.error(getErrorMessage(err, '保存失败'));
        } finally {
            setIsSaving(false);
        }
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
            <div className="teacher-page-header" style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 16 }}>
                <Title level={2} style={{ marginBottom: 0, fontSize: 24 }}>成绩权重设置</Title>
                <Space wrap>
                    <Button disabled={!selectedClassId || isSaving} onClick={() => {
                        invalidateLoadedPolicy();
                        setReloadCount(value => value + 1);
                    }}>重新加载</Button>
                    <Button
                        icon={<ReloadOutlined />}
                        onClick={resetToDefaults}
                        disabled={!isPolicyReady || isSaving}
                    >
                        恢复默认
                    </Button>
                    <Button
                        type="primary"
                        icon={<SaveOutlined />}
                        onClick={saveWeights}
                        loading={isSaving}
                        disabled={!isPolicyReady || isSaving}
                    >
                        保存设置
                    </Button>
                </Space>
            </div>

            {/* Class selector */}
            <Card style={{ marginBottom: 16 }}>
                <Space wrap>
                    <AcademicTermSelect
                        terms={terms}
                        value={selectedTermId}
                        onChange={handleTermChange}
                        loading={isLoadingTerms}
                    />
                    <Text strong>选择班级：</Text>
                    <Select
                        aria-label="选择班级"
                        value={selectedClassId}
                        onChange={handleClassChange}
                        style={{ width: 200 }}
                        placeholder="请选择班级"
                        loading={isLoadingClasses}
                        options={classes.map(c => ({ value: String(c.class_id), label: c.class_name }))}
                    />
                </Space>
            </Card>

            {(classLoadError || error) && <Alert description={classLoadError || error} type="error" showIcon style={{ marginBottom: 16 }} />}

            <Spin spinning={isLoadingWeights}>
                {/* Top Level Weights */}
                <Card title="顶层权重" style={{ marginBottom: 16 }}>
                    <Alert
                        title={topLevelTotal === null ? '总计：—' : `总计：${topLevelTotal}%`}
                        type={topLevelTotal === 100 ? 'success' : 'warning'}
                        showIcon
                        style={{ marginBottom: 16 }}
                    />
                    <Row gutter={[16, 16]}>
                        {TOP_LEVEL_ITEMS.map(item => (
                            <Col span={6} key={item.key}>
                                <Card size="small" style={{ borderTop: `3px solid ${item.color}` }}>
                                    <div style={{ marginBottom: 8 }}>
                                        <Text strong>{item.label}</Text>
                                    </div>
                                    <InputNumber
                                        aria-label={`${item.label}权重百分比`}
                                        min={0}
                                        max={100}
                                        value={weights?.[item.key]}
                                        onChange={(val) => handleTopLevelChange(item.key, val)}
                                        disabled={!isPolicyReady || isSaving}
                                        suffix="%"
                                        style={{ width: '100%' }}
                                    />
                                    <Progress
                                        aria-label={`${item.label}权重`}
                                        percent={weights?.[item.key] ?? 0}
                                        strokeColor={item.color}
                                        showInfo={false}
                                        style={{ marginTop: 8 }}
                                    />
                                </Card>
                            </Col>
                        ))}
                    </Row>
                </Card>

                {/* Flow Detail Weights */}
                <Card
                    title={
                        <Space>
                            <span>实验流程细节权重</span>
                            <Tooltip title="占实验流程总分的百分比">
                                <InfoCircleOutlined />
                            </Tooltip>
                        </Space>
                    }
                >
                    <Alert
                        title={flowDetailTotal === null ? '总计：—' : `总计：${flowDetailTotal}%`}
                        type={flowDetailTotal === 100 ? 'success' : 'warning'}
                        showIcon
                        style={{ marginBottom: 16 }}
                    />
                    <Row gutter={[16, 16]}>
                        {FLOW_ITEMS.map(item => (
                            <Col span={8} key={item.key}>
                                <Card size="small">
                                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 8 }}>
                                        <Text>{item.label}</Text>
                                        <InputNumber
                                            aria-label={`${item.label}权重百分比`}
                                            min={0}
                                            max={100}
                                            value={weights?.[item.key]}
                                            onChange={(val) => handleFlowChange(item.key, val)}
                                            disabled={!isPolicyReady || isSaving}
                                            suffix="%"
                                            style={{ width: 100 }}
                                        />
                                    </div>
                                    <Progress
                                        aria-label={`${item.label}权重`}
                                        percent={weights?.[item.key] ?? 0}
                                        strokeColor="#0958d9"
                                        showInfo={false}
                                    />
                                </Card>
                            </Col>
                        ))}
                    </Row>
                </Card>
            </Spin>
        </div>
    );
};

export default GradeWeights;
