import React, { useState, useEffect, useRef } from "react";
import {
    App as AntdApp,
    Table,
    Button,
    Space,
    Modal,
    Form,
    Input,
    Upload,
    Card,
    Typography,
    Alert
} from "antd";
import {
    PlusOutlined,
    EditOutlined,
    DeleteOutlined,
    DownloadOutlined,
    UploadOutlined,
} from "@ant-design/icons";
import type { UploadFile } from 'antd/es/upload/interface';
import type { ExperimentData } from "../types";
import { apiClient } from "../../../utils/apiClient";
import { downloadFileWithAuth } from "../../../utils/authFile";
import { formatAdminDateTime } from "../utils/dateTime";
import { DATASET_DELETION_WARNING } from "../utils/deletionWarnings";
import {
    createExclusiveActionGate,
    createLatestRequestGate,
} from "../utils/latestRequestGate";

const { TextArea } = Input;
const { Title, Text } = Typography;

const DATASET_NAME_MIN_LENGTH = 2;
const MAX_DATASET_NAME_LENGTH = 100;
const MAX_DATASET_NOTES_LENGTH = 200;
const MAX_DATASET_FILE_SIZE = 50 * 1024 * 1024; // 50MB
const MAX_DATASET_ROWS = 100_000;
const MAX_DATASET_SEGMENTS = 1_000;
const MAX_DATASET_SEGMENT_ROWS = 10_000;
export const DATASET_UPLOAD_TIMEOUT_MS = 120_000;
const ALLOWED_DATASET_EXTENSIONS = [".csv"];
type DatasetRefreshResult = "applied" | "failed" | "stale";

const stripHttpStatusPrefix = (message: string): string =>
    message.replace(/^HTTP\s+\d{3}(?:\s+[^-]+)?\s*-\s*/i, '').trim();

export const getDatasetUploadErrorMessage = (error: unknown): string => {
    const payload = typeof error === 'object' && error !== null
        ? (error as { payload?: unknown }).payload
        : null;
    const payloadRecord = typeof payload === 'object' && payload !== null
        ? payload as Record<string, unknown>
        : null;

    if (typeof payloadRecord?.message === 'string' && payloadRecord.message.trim()) {
        return payloadRecord.message.trim();
    }

    const missingHeaders = Array.isArray(payloadRecord?.missing_headers)
        ? payloadRecord.missing_headers.filter(
            (value): value is string => typeof value === 'string' && value.trim().length > 0,
        )
        : [];
    if (missingHeaders.length > 0) {
        return `缺少必需列：${missingHeaders.join('、')}`;
    }

    if (typeof payloadRecord?.error === 'string' && payloadRecord.error.trim()) {
        return payloadRecord.error.trim();
    }

    if (error instanceof Error && error.message.trim()) {
        return stripHttpStatusPrefix(error.message) || '上传失败，请检查文件后重试';
    }

    return '上传失败，请检查文件后重试';
};

const ExperimentDataView: React.FC = () => {
    const { message, modal } = AntdApp.useApp();
    const [datasets, setDatasets] = useState<ExperimentData[]>([]);
    const [isLoading, setIsLoading] = useState(true);
    const [loadError, setLoadError] = useState<string | null>(null);
    const datasetListRequestGate = useRef(createLatestRequestGate());
    const mutationGate = useRef(createExclusiveActionGate());
    const isMountedRef = useRef(true);

    // Modal states
    const [isUploadModalOpen, setIsUploadModalOpen] = useState(false);
    const [isEditModalOpen, setIsEditModalOpen] = useState(false);
    const [editingData, setEditingData] = useState<ExperimentData | null>(null);
    const [isSubmitting, setIsSubmitting] = useState(false);

    const [form] = Form.useForm();
    const [editForm] = Form.useForm();

    const [fileList, setFileList] = useState<UploadFile[]>([]);

    const fetchDatasets = async (): Promise<DatasetRefreshResult> => {
        if (!isMountedRef.current) return "stale";
        const requestId = datasetListRequestGate.current.begin();
        setIsLoading(true);
        try {
            const data = await apiClient.get<ExperimentData[]>("/datasets");
            if (!isMountedRef.current || !datasetListRequestGate.current.isCurrent(requestId)) {
                return "stale";
            }
            setDatasets(data || []);
            setLoadError(null);
            return "applied";
        } catch (err: any) {
            if (!isMountedRef.current || !datasetListRequestGate.current.isCurrent(requestId)) {
                return "stale";
            }
            // Retain the last successful list. Unknown data is not an empty list.
            setLoadError(err instanceof Error ? err.message : "获取数据集失败");
            return "failed";
        } finally {
            if (isMountedRef.current && datasetListRequestGate.current.isCurrent(requestId)) {
                setIsLoading(false);
            }
        }
    };

    useEffect(() => {
        isMountedRef.current = true;
        void fetchDatasets();
        return () => {
            isMountedRef.current = false;
            datasetListRequestGate.current.invalidate();
        };
    }, []);

    const beginMutation = () => {
        if (!isMountedRef.current || !mutationGate.current.tryAcquire()) return false;
        setIsSubmitting(true);
        return true;
    };

    const finishMutation = () => {
        mutationGate.current.release();
        if (isMountedRef.current) setIsSubmitting(false);
    };

    const handleDelete = async (datasetId: number) => {
        modal.confirm({
            title: '确认删除',
            content: DATASET_DELETION_WARNING,
            okText: '删除',
            okType: 'danger',
            cancelText: '取消',
            onOk: async () => {
                if (!beginMutation()) {
                    if (isMountedRef.current) message.warning('正在处理其他数据集操作，请稍候');
                    return;
                }
                try {
                    await apiClient.delete(`/datasets/${datasetId}`);
                    if (!isMountedRef.current) return;
                    datasetListRequestGate.current.invalidate();
                    setDatasets((prev) => prev.filter((d) => d.dataset_id !== datasetId));
                    message.success('删除成功');
                } catch (err: any) {
                    if (isMountedRef.current) message.error(`删除失败: ${err.message}`);
                } finally {
                    finishMutation();
                }
            },
        });
    };

    const handleDownload = async (dataset: ExperimentData) => {
        try {
            const filename = dataset.data_name.toLowerCase().endsWith('.csv')
                ? dataset.data_name
                : `${dataset.data_name}.csv`;
            await downloadFileWithAuth(dataset.file_path, filename);
        } catch (err: any) {
            if (isMountedRef.current) message.error(err.message || '下载失败');
        }
    };

    const handleDownloadTemplate = () => {
        const headers = ['行业名称', '公司名称', '产品名称', '年份', '月份', '销售数量', '数量单位'];
        const examples = [
            ['电子行业', '示例科技', '智能手机', '2023', '1', '1200', '部'],
            ['电子行业', '示例科技', '智能手机', '2023', '2', '1350', '部']
        ];

        const csvContent = [
            headers.join(','),
            ...examples.map(row => row.join(','))
        ].join('\n');

        const blob = new Blob(['\ufeff' + csvContent], { type: 'text/csv;charset=utf-8;' });
        const url = URL.createObjectURL(blob);
        const link = document.createElement('a');
        link.href = url;
        link.download = '实验数据导入模板.csv';

        document.body.appendChild(link);
        link.click();
        document.body.removeChild(link);
        URL.revokeObjectURL(url);
    };

    const handleUpload = async (values: any) => {
        if (fileList.length === 0) {
            message.error('请上传数据文件');
            return;
        }

        const file = (fileList[0]?.originFileObj || fileList[0]) as any;
        if (!file) {
            message.error('无法获取文件对象');
            return;
        }

        if (!beginMutation()) return;
        const formData = new FormData();
        formData.append("file", file);
        formData.append("data_name", values.name.trim());
        formData.append("description", values.notes ? values.notes.trim() : "");

        try {
            const newDataset = await apiClient.postFormData<ExperimentData>("/datasets", formData, {
                timeoutMs: DATASET_UPLOAD_TIMEOUT_MS,
            });
            if (!isMountedRef.current) return;
            // A list request that started before this mutation does not contain
            // the newly created row and must never overwrite the local commit.
            datasetListRequestGate.current.invalidate();
            setDatasets((prev) => [
                newDataset,
                ...prev.filter((dataset) => dataset.dataset_id !== newDataset.dataset_id),
            ]);
            setIsUploadModalOpen(false);
            form.resetFields();
            setFileList([]);
            const refreshResult = await fetchDatasets();
            if (!isMountedRef.current || refreshResult === "stale") return;
            if (refreshResult === "applied") {
                message.success('上传成功');
            } else {
                message.warning('上传成功，但列表刷新失败，请点击重新加载');
            }
        } catch (err: any) {
            if (isMountedRef.current) message.error(`上传失败：${getDatasetUploadErrorMessage(err)}`);
        } finally {
            finishMutation();
        }
    };

    const handleEdit = async (values: any) => {
        if (!editingData) return;

        if (!beginMutation()) return;
        try {
            const updatedDataset = await apiClient.put<ExperimentData>(
                `/datasets/${editingData.dataset_id}`,
                {
                    data_name: values.name.trim(),
                    description: values.notes ? values.notes.trim() : "",
                },
            );
            if (!isMountedRef.current) return;
            datasetListRequestGate.current.invalidate();
            setDatasets((prev) =>
                prev.map((d) =>
                    d.dataset_id === updatedDataset.dataset_id ? updatedDataset : d,
                ),
            );
            setIsEditModalOpen(false);
            setEditingData(null);
            message.success('保存成功');
        } catch (err: any) {
            if (isMountedRef.current) message.error(`保存失败: ${err.message}`);
        } finally {
            finishMutation();
        }
    };

    const openEditModal = (data: ExperimentData) => {
        setEditingData(data);
        editForm.setFieldsValue({
            name: data.data_name,
            notes: data.description
        });
        setIsEditModalOpen(true);
    }

    const columns = [
        {
            title: '数据集名称',
            dataIndex: 'data_name',
            key: 'data_name',
        },
        {
            title: '备注',
            dataIndex: 'description',
            key: 'description',
            render: (text: string | null) => text || '-',
        },
        {
            title: '上传时间',
            dataIndex: 'uploaded_at',
            key: 'uploaded_at',
            render: (text: string) => formatAdminDateTime(text),
        },
        {
            title: '操作',
            key: 'action',
            render: (_: any, record: ExperimentData) => (
                <Space size="middle">
                    <Button
                        icon={<EditOutlined />}
                        onClick={() => openEditModal(record)}
                        type="link"
                        disabled={isLoading || isSubmitting}
                        aria-label={`Edit ${record.data_name}`}
                        title={`Edit ${record.data_name}`}
                    />
                    <Button
                        icon={<DownloadOutlined />}
                        onClick={() => handleDownload(record)}
                        type="link"
                        aria-label={`Download ${record.data_name}`}
                        title={`Download ${record.data_name}`}
                    />
                    <Button
                        icon={<DeleteOutlined />}
                        danger
                        onClick={() => handleDelete(record.dataset_id)}
                        type="link"
                        disabled={isLoading || isSubmitting}
                        aria-label={`Delete ${record.data_name}`}
                        title={`Delete ${record.data_name}`}
                    />
                </Space>
            ),
        },
    ];

    const uploadProps = {
        onRemove: () => {
            setFileList([]);
        },
        beforeUpload: (file: any) => {
            const extension = file.name.slice(file.name.lastIndexOf('.')).toLowerCase();
            if (!ALLOWED_DATASET_EXTENSIONS.includes(extension)) {
                message.error('仅支持上传CSV文件');
                return Upload.LIST_IGNORE;
            }
            if (file.size > MAX_DATASET_FILE_SIZE) {
                message.error('文件大小不能超过50MB');
                return Upload.LIST_IGNORE;
            }
            setFileList([file]);
            return false;
        },
        fileList,
    };

    return (
        <div>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 12, flexWrap: 'wrap', marginBottom: 16 }}>
                <div>
                    <Title level={2} style={{ marginBottom: 0 }}>实验数据管理</Title>
                    <Text type="secondary">管理实验所需的基础数据集，支持上传、更新操作</Text>
                </div>
                <Space>
                    <Button onClick={() => void fetchDatasets()} disabled={isLoading || isSubmitting}>
                        刷新列表
                    </Button>
                    <Button
                        type="primary"
                        icon={<PlusOutlined />}
                        onClick={() => setIsUploadModalOpen(true)}
                        disabled={isLoading || isSubmitting}
                    >
                        新增数据
                    </Button>
                </Space>
            </div>

            <Card>
                {loadError && (
                    <Alert
                        type="error"
                        showIcon
                        title="数据集加载失败"
                        description={`${loadError}${datasets.length ? '。下方保留上次加载的数据。' : ''}`}
                        action={<Button loading={isLoading} disabled={isSubmitting} onClick={() => void fetchDatasets()}>重新加载</Button>}
                        style={{ marginBottom: 16 }}
                    />
                )}
                <Table
                    dataSource={datasets}
                    columns={columns}
                    rowKey="dataset_id"
                    loading={isLoading}
                    locale={loadError ? { emptyText: '数据集尚未加载，请重试' } : undefined}
                    pagination={{ pageSize: 10 }}
                    scroll={{ x: 700 }}
                />
            </Card>

            <Modal
                title="新增实验数据"
                open={isUploadModalOpen}
                onCancel={() => { setIsUploadModalOpen(false); form.resetFields(); setFileList([]); }}
                onOk={() => form.submit()}
                confirmLoading={isSubmitting}
                width={600}
            >
                <Form name="admin_dataset_upload" form={form} layout="vertical" onFinish={handleUpload}>
                    <Form.Item
                        name="name"
                        label="数据集名称"
                        rules={[
                            { required: true, message: '数据集名称不能为空', whitespace: true },
                            { min: DATASET_NAME_MIN_LENGTH, message: `数据集名称至少需要${DATASET_NAME_MIN_LENGTH}个字符` },
                            { max: MAX_DATASET_NAME_LENGTH, message: `数据集名称不能超过${MAX_DATASET_NAME_LENGTH}个字符` }
                        ]}
                    >
                        <Input placeholder="例如：苹果公司2023年销售数据" />
                    </Form.Item>
                    <Form.Item
                        name="notes"
                        label="备注"
                        rules={[{ max: MAX_DATASET_NOTES_LENGTH, message: `备注不能超过${MAX_DATASET_NOTES_LENGTH}个字符` }]}
                    >
                        <TextArea rows={3} placeholder="例如：包含了iPhone, iPad等产品的季度销售数据" />
                    </Form.Item>

                    <Alert
                        title="数据格式要求"
                        description={
                            <div>
                                <div style={{ display: 'flex', justifyContent: 'space-between', marginBottom: 8 }}>
                                    <span>请确保上传的CSV文件包含列标题：行业名称, 公司名称, 产品名称, 年份, 月份, 销售数量, 数量单位</span>
                                    <Button size="small" icon={<DownloadOutlined />} onClick={handleDownloadTemplate}>下载模板</Button>
                                </div>
                            </div>
                        }
                        type="info"
                        showIcon
                        style={{ marginBottom: 24 }}
                    />

                    <Form.Item label="上传数据文件" required>
                        <Upload {...uploadProps} maxCount={1} accept=".csv">
                            <Button icon={<UploadOutlined />}>选择文件</Button>
                        </Upload>
                        <Text type="secondary" style={{ display: 'block', marginTop: 8 }}>
                            仅支持CSV格式；文件不超过50MB；整个CSV最多{MAX_DATASET_ROWS.toLocaleString('en-US')}条数据记录（不含表头），
                            最多{MAX_DATASET_SEGMENTS.toLocaleString('en-US')}个行业/公司/产品组合，每个组合最多
                            {MAX_DATASET_SEGMENT_ROWS.toLocaleString('en-US')}条
                        </Text>
                    </Form.Item>
                </Form>
            </Modal>

            <Modal
                title="修改实验数据"
                open={isEditModalOpen}
                onCancel={() => { setIsEditModalOpen(false); setEditingData(null); editForm.resetFields(); }}
                onOk={() => editForm.submit()}
                confirmLoading={isSubmitting}
            >
                <Form name="admin_dataset_edit" form={editForm} layout="vertical" onFinish={handleEdit}>
                    <Form.Item
                        name="name"
                        label="数据集名称"
                        rules={[
                            { required: true, message: '数据集名称不能为空', whitespace: true },
                            { min: DATASET_NAME_MIN_LENGTH, message: `数据集名称至少需要${DATASET_NAME_MIN_LENGTH}个字符` },
                            { max: MAX_DATASET_NAME_LENGTH, message: `数据集名称不能超过${MAX_DATASET_NAME_LENGTH}个字符` }
                        ]}
                    >
                        <Input />
                    </Form.Item>
                    <Form.Item
                        name="notes"
                        label="备注"
                        rules={[{ max: MAX_DATASET_NOTES_LENGTH, message: `备注不能超过${MAX_DATASET_NOTES_LENGTH}个字符` }]}
                    >
                        <TextArea rows={3} />
                    </Form.Item>
                </Form>
            </Modal>
        </div>
    );
};

export default ExperimentDataView;
