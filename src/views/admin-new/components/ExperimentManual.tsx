import React, { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import {
    App as AntdApp,
    Table,
    Button,
    Switch,
    Space,
    Modal,
    Form,
    Input,
    Upload,
    Card,
    Typography
} from "antd";
import {
    PlusOutlined,
    EditOutlined,
    DeleteOutlined,
    DownloadOutlined,
    UploadOutlined,
} from "@ant-design/icons";
import type { UploadFile } from 'antd/es/upload/interface';
import type { ExperimentManual } from "../types";
import { apiClient } from "../../../utils/apiClient";
import { openFileWithAuth } from "../../../utils/authFile";
import { formatAdminDateTime } from "../utils/dateTime";
import { buildManualDeletionWarning } from "../utils/deletionWarnings";
import {
    createExclusiveActionGate,
    createLatestRequestGate,
} from "../utils/latestRequestGate";

const { TextArea } = Input;
const { Title, Text } = Typography;

const MAX_MANUAL_NAME_LENGTH = 100;
const MANUAL_NAME_MIN_LENGTH = 2;
const MAX_MANUAL_NOTES_LENGTH = 200;
const MAX_MANUAL_FILE_SIZE = 20 * 1024 * 1024; // 20MB
const MANUAL_TABLE_SCROLL_REGION_LABEL = "实验手册列表表格，可左右滚动";
type ManualRefreshResult = "applied" | "failed" | "stale";

const syncManualTableScrollAccessibility = (scrollContainer: HTMLElement) => {
    const hasHorizontalOverflow = scrollContainer.clientWidth > 0
        && scrollContainer.scrollWidth > scrollContainer.clientWidth + 1;

    if (hasHorizontalOverflow) {
        scrollContainer.tabIndex = 0;
        scrollContainer.setAttribute("role", "region");
        scrollContainer.setAttribute("aria-label", MANUAL_TABLE_SCROLL_REGION_LABEL);
        return;
    }

    scrollContainer.removeAttribute("tabindex");
    scrollContainer.removeAttribute("role");
    scrollContainer.removeAttribute("aria-label");
};

const ExperimentManualView: React.FC = () => {
    const { message, modal } = AntdApp.useApp();
    const [manuals, setManuals] = useState<ExperimentManual[]>([]);
    const [isLoading, setIsLoading] = useState(true);
    const [pendingManualIds, setPendingManualIds] = useState<ReadonlySet<number>>(() => new Set());
    const manualListRequestGate = useRef(createLatestRequestGate());
    const mutationGate = useRef(createExclusiveActionGate());
    const pendingManualIdsRef = useRef(new Set<number>());
    const isMountedRef = useRef(true);
    const tableContainerRef = useRef<HTMLDivElement>(null);

    // Modal states
    const [isUploadModalOpen, setIsUploadModalOpen] = useState(false);
    const [isEditModalOpen, setIsEditModalOpen] = useState(false);
    const [editingManual, setEditingManual] = useState<ExperimentManual | null>(null);
    const [isSubmitting, setIsSubmitting] = useState(false);

    const [form] = Form.useForm();
    const [editForm] = Form.useForm();

    const [fileList, setFileList] = useState<UploadFile[]>([]);

    const fetchManuals = useCallback(async (options: {
        errorMessage?: string;
        showError?: boolean;
    } = {}): Promise<ManualRefreshResult> => {
        if (!isMountedRef.current) return "stale";
        const requestId = manualListRequestGate.current.begin();
        setIsLoading(true);
        try {
            const data = await apiClient.get<ExperimentManual[]>("/manuals");
            if (!isMountedRef.current || !manualListRequestGate.current.isCurrent(requestId)) return "stale";
            setManuals(data || []);
            return "applied";
        } catch (err: unknown) {
            if (!isMountedRef.current || !manualListRequestGate.current.isCurrent(requestId)) return "stale";
            // Never leave actionable switches backed by a stale snapshot. This
            // is especially important after a successful status mutation whose
            // authoritative refresh failed.
            setManuals([]);
            if (options.showError !== false) {
                const errorMessage = options.errorMessage ?? "获取实验手册失败";
                const detail = err instanceof Error ? err.message : "";
                message.error(detail ? `${errorMessage}: ${detail}` : errorMessage);
            }
            return "failed";
        } finally {
            if (isMountedRef.current && manualListRequestGate.current.isCurrent(requestId)) {
                setIsLoading(false);
            }
        }
    }, [message]);

    const beginMutation = () => {
        if (!isMountedRef.current || !mutationGate.current.tryAcquire()) return false;
        setIsSubmitting(true);
        return true;
    };

    const finishMutation = () => {
        mutationGate.current.release();
        if (isMountedRef.current) setIsSubmitting(false);
    };

    useEffect(() => {
        isMountedRef.current = true;
        void fetchManuals();
        return () => {
            isMountedRef.current = false;
            manualListRequestGate.current.invalidate();
        };
    }, [fetchManuals]);

    useLayoutEffect(() => {
        const scrollContainer = tableContainerRef.current
            ?.querySelector<HTMLElement>(".ant-table-content");
        if (!scrollContainer) return;

        const syncAccessibility = () => syncManualTableScrollAccessibility(scrollContainer);
        syncAccessibility();

        const resizeObserver = typeof ResizeObserver === "undefined"
            ? null
            : new ResizeObserver(syncAccessibility);
        resizeObserver?.observe(scrollContainer);
        window.addEventListener("resize", syncAccessibility);

        return () => {
            resizeObserver?.disconnect();
            window.removeEventListener("resize", syncAccessibility);
        };
    }, [isLoading, manuals]);

    const handleStatusToggle = async (manual: ExperimentManual, checked: boolean) => {
        const manualId = manual.manual_id;
        // Activating one manual deactivates the others. Serialize every status
        // mutation, not only duplicate clicks on one row, so network completion
        // order cannot reverse the administrator's visible choice.
        if (!beginMutation()) return;

        pendingManualIdsRef.current.add(manualId);
        setPendingManualIds(new Set(pendingManualIdsRef.current));
        try {
            await apiClient.put(
                `/manuals/${manualId}`,
                { is_active: checked }
            );
            if (!isMountedRef.current) return;
            // Refetch to get accurate state for all manuals (server may
            // deactivate others when one is activated).
            const refreshResult = await fetchManuals({ showError: false });
            if (!isMountedRef.current || refreshResult === "stale") return;
            if (refreshResult === "applied") {
                message.success('状态更新成功');
            } else {
                message.warning('状态已更新，但刷新手册列表失败，请手动刷新页面');
            }
        } catch (err: unknown) {
            if (isMountedRef.current) {
                const detail = err instanceof Error ? err.message : "未知错误";
                message.error(`状态更新失败: ${detail}`);
            }
        } finally {
            pendingManualIdsRef.current.delete(manualId);
            if (isMountedRef.current) {
                setPendingManualIds(new Set(pendingManualIdsRef.current));
            }
            finishMutation();
        }
    };

    const handleDelete = async (manual: ExperimentManual) => {
        modal.confirm({
            title: '确认删除',
            content: buildManualDeletionWarning(manual.is_active === 1),
            okText: '删除',
            okType: 'danger',
            cancelText: '取消',
            onOk: async () => {
                if (!beginMutation()) {
                    if (isMountedRef.current) message.warning('正在处理其他手册操作，请稍候');
                    return;
                }
                try {
                    await apiClient.delete(`/manuals/${manual.manual_id}`);
                    if (!isMountedRef.current) return;
                    manualListRequestGate.current.invalidate();
                    setManuals(prev => prev.filter((m) => m.manual_id !== manual.manual_id));
                    message.success('删除成功');
                } catch (err: any) {
                    if (isMountedRef.current) message.error(`删除失败: ${err.message}`);
                } finally {
                    finishMutation();
                }
            },
        });
    };

    const handleDownload = async (filePath: string) => {
        try {
            await openFileWithAuth(filePath);
        } catch (err: any) {
            if (isMountedRef.current) message.error(err.message || '下载失败');
        }
    };

    const handleUpload = async (values: any) => {
        if (fileList.length === 0) {
            message.error('请上传PDF文件');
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
        formData.append("file_name", values.name.trim());
        formData.append("description", values.notes ? values.notes.trim() : "");

        try {
            const newManualFromServer = await apiClient.postFormData<ExperimentManual>(
                "/manuals",
                formData,
            );
            if (!isMountedRef.current) return;
            manualListRequestGate.current.invalidate();
            setManuals((prev) => [newManualFromServer, ...prev]);
            setIsUploadModalOpen(false);
            form.resetFields();
            setFileList([]);
            message.success('上传成功');
        } catch (err: any) {
            if (isMountedRef.current) message.error(`上传失败: ${err.message}`);
        } finally {
            finishMutation();
        }
    };

    const handleEdit = async (values: any) => {
        if (!editingManual) return;

        if (!beginMutation()) return;
        try {
            const updatedManual = await apiClient.put<ExperimentManual>(
                `/manuals/${editingManual.manual_id}`,
                {
                    file_name: values.name.trim(),
                    description: values.notes ? values.notes.trim() : "",
                },
            );
            if (!isMountedRef.current) return;
            manualListRequestGate.current.invalidate();
            setManuals(prev =>
                prev.map((m) =>
                    m.manual_id === updatedManual.manual_id ? updatedManual : m,
                ),
            );
            setIsEditModalOpen(false);
            setEditingManual(null);
            message.success('保存成功');
        } catch (err: any) {
            if (isMountedRef.current) message.error(`保存失败: ${err.message}`);
        } finally {
            finishMutation();
        }
    };

    const openEditModal = (manual: ExperimentManual) => {
        setEditingManual(manual);
        editForm.setFieldsValue({
            name: manual.file_name,
            notes: manual.description
        });
        setIsEditModalOpen(true);
    }

    const columns = [
        {
            title: '手册名称',
            dataIndex: 'file_name',
            key: 'file_name',
        },
        {
            title: '备注',
            dataIndex: 'description',
            key: 'description',
            render: (text: string | null) => text || '-',
        },
        {
            title: '上传者',
            dataIndex: 'uploader_name',
            key: 'uploader_name',
        },
        {
            title: '上传时间',
            dataIndex: 'uploaded_at',
            key: 'uploaded_at',
            render: (text: string) => formatAdminDateTime(text),
        },
        {
            title: '状态',
            key: 'is_active',
            render: (_: any, record: ExperimentManual) => (
                <Switch
                    checked={record.is_active === 1}
                    onChange={(checked) => handleStatusToggle(record, checked)}
                    disabled={isSubmitting}
                    loading={pendingManualIds.has(record.manual_id)}
                    aria-label={`${record.file_name} 启用状态`}
                    checkedChildren="启用"
                    unCheckedChildren="禁用"
                />
            ),
        },
        {
            title: '操作',
            key: 'action',
            render: (_: any, record: ExperimentManual) => (
                <Space size="middle">
                    <Button
                        icon={<EditOutlined />}
                        onClick={() => openEditModal(record)}
                        type="link"
                        disabled={isLoading || isSubmitting}
                        aria-label={`编辑 ${record.file_name}`}
                        title={`编辑 ${record.file_name}`}
                    />
                    <Button
                        icon={<DownloadOutlined />}
                        onClick={() => handleDownload(record.file_path)}
                        type="link"
                        aria-label={`下载 ${record.file_name}`}
                        title={`下载 ${record.file_name}`}
                    />
                    <Button
                        icon={<DeleteOutlined />}
                        danger
                        onClick={() => handleDelete(record)}
                        type="link"
                        disabled={isLoading || isSubmitting}
                        aria-label={`删除 ${record.file_name}`}
                        title={`删除 ${record.file_name}`}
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
            const isPdf = file.type === 'application/pdf' || file.name.toLowerCase().endsWith('.pdf');
            if (!isPdf) {
                message.error('仅支持上传PDF格式文件');
                return Upload.LIST_IGNORE;
            }
            if (file.size > MAX_MANUAL_FILE_SIZE) {
                message.error('文件大小不能超过20MB');
                return Upload.LIST_IGNORE;
            }
            setFileList([file]);
            return false; // Prevent automatic upload
        },
        fileList,
    };

    return (
        <div>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 12, flexWrap: 'wrap', marginBottom: 16 }}>
                <div>
                    <Title level={2} style={{ marginBottom: 0 }}>实验手册管理</Title>
                    <Text type="secondary">管理学生端显示的实验手册，支持上传、更新和启用/禁用操作</Text>
                </div>
                <Button
                    type="primary"
                    icon={<PlusOutlined />}
                    onClick={() => setIsUploadModalOpen(true)}
                    disabled={isLoading || isSubmitting}
                >
                    新增
                </Button>
            </div>

            <Card>
                <div ref={tableContainerRef}>
                    <Table
                        dataSource={manuals}
                        columns={columns}
                        rowKey="manual_id"
                        loading={isLoading}
                        pagination={{ pageSize: 10 }}
                        scroll={{ x: 760 }}
                    />
                </div>
            </Card>

            <Modal
                title="新增实验手册"
                open={isUploadModalOpen}
                onCancel={() => { setIsUploadModalOpen(false); form.resetFields(); setFileList([]); }}
                onOk={() => form.submit()}
                confirmLoading={isSubmitting}
            >
                <Form name="experiment-manual-upload" form={form} layout="vertical" onFinish={handleUpload}>
                    <Form.Item
                        name="name"
                        label="手册名称"
                        rules={[
                            { required: true, message: '手册名称不能为空', whitespace: true },
                            { min: MANUAL_NAME_MIN_LENGTH, message: `手册名称至少需要${MANUAL_NAME_MIN_LENGTH}个字符` },
                            { max: MAX_MANUAL_NAME_LENGTH, message: `手册名称不能超过${MAX_MANUAL_NAME_LENGTH}个字符` }
                        ]}
                    >
                        <Input placeholder="例如：生产决策仿真实验手册" />
                    </Form.Item>
                    <Form.Item
                        name="notes"
                        label="备注"
                        rules={[{ max: MAX_MANUAL_NOTES_LENGTH, message: `备注不能超过${MAX_MANUAL_NOTES_LENGTH}个字符` }]}
                    >
                        <TextArea rows={3} placeholder="例如：适用于2025春季学期" />
                    </Form.Item>
                    <Form.Item label="上传PDF文件" required>
                        <Upload {...uploadProps} maxCount={1}>
                            <Button icon={<UploadOutlined />}>选择文件</Button>
                        </Upload>
                    </Form.Item>
                </Form>
            </Modal>

            <Modal
                title="修改实验手册"
                open={isEditModalOpen}
                onCancel={() => { setIsEditModalOpen(false); setEditingManual(null); editForm.resetFields(); }}
                onOk={() => editForm.submit()}
                confirmLoading={isSubmitting}
            >
                <Form name="experiment-manual-edit" form={editForm} layout="vertical" onFinish={handleEdit}>
                    <Form.Item
                        name="name"
                        label="手册名称"
                        rules={[
                            { required: true, message: '手册名称不能为空', whitespace: true },
                            { min: MANUAL_NAME_MIN_LENGTH, message: `手册名称至少需要${MANUAL_NAME_MIN_LENGTH}个字符` },
                            { max: MAX_MANUAL_NAME_LENGTH, message: `手册名称不能超过${MAX_MANUAL_NAME_LENGTH}个字符` }
                        ]}
                    >
                        <Input />
                    </Form.Item>
                    <Form.Item
                        name="notes"
                        label="备注"
                        rules={[{ max: MAX_MANUAL_NOTES_LENGTH, message: `备注不能超过${MAX_MANUAL_NOTES_LENGTH}个字符` }]}
                    >
                        <TextArea rows={3} />
                    </Form.Item>
                </Form>
            </Modal>
        </div>
    );
};

export default ExperimentManualView;
