import React, { useEffect, useRef, useState } from "react";
import {
    App as AntdApp,
    Button,
    Card,
    Form,
    Input,
    Modal,
    Select,
    Space,
    Switch,
    Table,
    Tag,
    Tooltip,
    Typography,
} from "antd";
import type { ButtonProps } from "antd";
import {
    CheckCircleOutlined,
    DeleteOutlined,
    EditOutlined,
    PlusOutlined,
} from "@ant-design/icons";
import { apiClient } from "../../../utils/apiClient";
import type { AcademicTerm } from "../types";
import {
    formatAcademicTermClassCount,
    getAcademicTermDeleteDisabledReason,
} from "../utils/academicTermRules";
import {
    createExclusiveActionGate,
    createLatestRequestGate,
} from "../utils/latestRequestGate";

const { Title } = Typography;
const successTagStyle = { color: "#237804", background: "#f6ffed", borderColor: "#b7eb8f" };

interface AcademicTermFormValues {
    academic_year: string;
    semester: 1 | 2;
    is_active?: boolean;
}

const semesterOptions = [
    { value: 1, label: "第一学期" },
    { value: 2, label: "第二学期" },
];

type TermRefreshResult = "applied" | "failed" | "stale";

const getErrorMessage = (error: unknown, fallback: string) => {
    return error instanceof Error ? error.message : fallback;
};

interface AccessibleActionButtonProps extends ButtonProps {
    actionLabel: string;
    disabledReason?: string;
}

export const AccessibleActionButton: React.FC<AccessibleActionButtonProps> = ({
    actionLabel,
    disabledReason,
    children,
    onClick,
    style,
    ...buttonProps
}) => {
    if (!disabledReason) {
        return (
            <Button {...buttonProps} style={style} onClick={onClick} aria-label={actionLabel}>
                {children}
            </Button>
        );
    }

    return (
        <Tooltip title={disabledReason} trigger={["hover", "focus"]}>
            <Button
                {...buttonProps}
                aria-disabled="true"
                aria-label={`${actionLabel}不可用：${disabledReason}`}
                onClick={(event) => event.preventDefault()}
                style={{
                    ...style,
                    color: "rgba(0, 0, 0, 0.25)",
                    borderColor: "#d9d9d9",
                    background: "rgba(0, 0, 0, 0.04)",
                    cursor: "not-allowed",
                }}
            >
                {children}
            </Button>
        </Tooltip>
    );
};

const AcademicTermManagement: React.FC = () => {
    const { message, modal } = AntdApp.useApp();
    const [terms, setTerms] = useState<AcademicTerm[]>([]);
    const [isLoading, setIsLoading] = useState(true);
    const [isSaving, setIsSaving] = useState(false);
    const [modalOpen, setModalOpen] = useState(false);
    const [editingTerm, setEditingTerm] = useState<AcademicTerm | null>(null);
    const [form] = Form.useForm<AcademicTermFormValues>();
    const termListRequestGate = useRef(createLatestRequestGate());
    const mutationGate = useRef(createExclusiveActionGate());
    const isMountedRef = useRef(true);

    const fetchTerms = async (showError = true): Promise<TermRefreshResult> => {
        if (!isMountedRef.current) return "stale";
        const requestId = termListRequestGate.current.begin();
        setIsLoading(true);
        try {
            const data = await apiClient.get<AcademicTerm[]>("/academic-terms");
            if (!isMountedRef.current || !termListRequestGate.current.isCurrent(requestId)) {
                return "stale";
            }
            setTerms(data || []);
            return "applied";
        } catch (error: unknown) {
            if (!isMountedRef.current || !termListRequestGate.current.isCurrent(requestId)) {
                return "stale";
            }
            setTerms([]);
            if (showError) {
                message.error(getErrorMessage(error, "获取学年学期失败"));
            }
            return "failed";
        } finally {
            if (isMountedRef.current && termListRequestGate.current.isCurrent(requestId)) {
                setIsLoading(false);
            }
        }
    };

    useEffect(() => {
        isMountedRef.current = true;
        void fetchTerms();
        return () => {
            isMountedRef.current = false;
            termListRequestGate.current.invalidate();
        };
    }, []);

    const beginMutation = () => {
        if (!isMountedRef.current || !mutationGate.current.tryAcquire()) return false;
        setIsSaving(true);
        return true;
    };

    const finishMutation = () => {
        mutationGate.current.release();
        if (isMountedRef.current) setIsSaving(false);
    };

    const announceMutationResult = (
        refreshResult: TermRefreshResult,
        successMessage: string,
    ) => {
        if (!isMountedRef.current || refreshResult === "stale") return;
        if (refreshResult === "applied") {
            message.success(successMessage);
        } else {
            message.warning(`${successMessage}，但列表刷新失败，请手动刷新页面`);
        }
    };

    const openCreateModal = () => {
        setEditingTerm(null);
        form.setFieldsValue({ academic_year: "", semester: 1, is_active: false });
        setModalOpen(true);
    };

    const openEditModal = (term: AcademicTerm) => {
        setEditingTerm(term);
        form.setFieldsValue({
            academic_year: term.academic_year,
            semester: term.semester,
            is_active: term.is_active,
        });
        setModalOpen(true);
    };

    const handleSubmit = async (values: AcademicTermFormValues) => {
        if (!beginMutation()) return;
        const termBeingEdited = editingTerm;
        const successMessage = termBeingEdited ? "学期已更新" : "学期已创建";
        try {
            if (termBeingEdited) {
                await apiClient.put(`/academic-terms/${termBeingEdited.term_id}`, values);
            } else {
                await apiClient.post("/academic-terms", values);
            }
            if (!isMountedRef.current) return;
            setModalOpen(false);
            setEditingTerm(null);
            form.resetFields();
            const refreshResult = await fetchTerms(false);
            announceMutationResult(refreshResult, successMessage);
        } catch (error: unknown) {
            if (isMountedRef.current) {
                message.error(getErrorMessage(error, termBeingEdited ? "更新失败" : "创建失败"));
            }
        } finally {
            finishMutation();
        }
    };

    const handleSetCurrent = async (term: AcademicTerm) => {
        if (term.is_active || !beginMutation()) return;
        try {
            await apiClient.put(`/academic-terms/${term.term_id}`, { is_active: true });
            if (!isMountedRef.current) return;
            const refreshResult = await fetchTerms(false);
            announceMutationResult(refreshResult, "当前学期已更新");
        } catch (error: unknown) {
            if (isMountedRef.current) {
                message.error(getErrorMessage(error, "设置当前学期失败"));
            }
        } finally {
            finishMutation();
        }
    };

    const handleDelete = (term: AcademicTerm) => {
        modal.confirm({
            title: `确定删除 ${term.term_label} 吗？`,
            content: "删除后无法恢复，请确认该学期不再需要使用。",
            okText: "删除",
            okType: "danger",
            cancelText: "取消",
            onOk: async () => {
                if (!beginMutation()) {
                    if (isMountedRef.current) {
                        message.warning("正在处理其他学期操作，请稍候");
                    }
                    return;
                }
                try {
                    await apiClient.delete(`/academic-terms/${term.term_id}`);
                    if (!isMountedRef.current) return;
                    const refreshResult = await fetchTerms(false);
                    announceMutationResult(refreshResult, "学期已删除");
                } catch (error: unknown) {
                    if (isMountedRef.current) {
                        message.error(getErrorMessage(error, "删除失败"));
                    }
                } finally {
                    finishMutation();
                }
            },
        });
    };

    const columns = [
        {
            title: "学年/学期",
            dataIndex: "term_label",
            key: "term_label",
        },
        {
            title: "状态",
            dataIndex: "is_active",
            key: "is_active",
            render: (isActive: boolean) => isActive ? <Tag style={successTagStyle}>当前学期</Tag> : <Tag>历史学期</Tag>,
        },
        {
            title: "班级数",
            dataIndex: "class_count",
            key: "class_count",
            render: (value: number | undefined) => formatAcademicTermClassCount(value),
        },
        {
            title: "操作",
            key: "action",
            render: (_: unknown, record: AcademicTerm) => {
                const deleteDisabledReason = getAcademicTermDeleteDisabledReason(record);
                const mutationDisabledReason = isSaving ? "正在处理其他学期操作，请稍候" : undefined;
                const setCurrentDisabledReason = mutationDisabledReason
                    ?? (record.is_active ? "该学期已是当前学期" : undefined);
                const effectiveDeleteDisabledReason = mutationDisabledReason ?? deleteDisabledReason;

                return (
                    <Space>
                        <AccessibleActionButton
                            actionLabel={`编辑 ${record.term_label}`}
                            disabledReason={mutationDisabledReason}
                            icon={<EditOutlined />}
                            size="small"
                            onClick={() => openEditModal(record)}
                        >
                            编辑
                        </AccessibleActionButton>
                        <AccessibleActionButton
                            actionLabel={`设为当前学期：${record.term_label}`}
                            disabledReason={setCurrentDisabledReason}
                            icon={<CheckCircleOutlined />}
                            size="small"
                            type={record.is_active ? "primary" : "default"}
                            onClick={() => handleSetCurrent(record)}
                        >
                            设为当前
                        </AccessibleActionButton>
                        <AccessibleActionButton
                            actionLabel={`删除 ${record.term_label}`}
                            disabledReason={effectiveDeleteDisabledReason}
                            danger
                            icon={<DeleteOutlined />}
                            size="small"
                            onClick={() => handleDelete(record)}
                        >
                            删除
                        </AccessibleActionButton>
                    </Space>
                );
            },
        },
    ];

    return (
        <div>
            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 12, flexWrap: "wrap", marginBottom: 16 }}>
                <Title level={2} style={{ marginBottom: 0 }}>学年学期管理</Title>
                <Button type="primary" icon={<PlusOutlined />} onClick={openCreateModal} disabled={isSaving}>
                    新增学期
                </Button>
            </div>

            <Card>
                <Table
                    dataSource={terms}
                    columns={columns}
                    rowKey="term_id"
                    loading={isLoading}
                    pagination={false}
                    scroll={{ x: 620 }}
                />
            </Card>

            <Modal
                title={editingTerm ? "编辑学期" : "新增学期"}
                open={modalOpen}
                onCancel={() => {
                    setModalOpen(false);
                    setEditingTerm(null);
                    form.resetFields();
                }}
                onOk={() => form.submit()}
                confirmLoading={isSaving}
                okText={editingTerm ? "保存" : "创建"}
                cancelText="取消"
            >
                <Form name="admin_academic_term" form={form} layout="vertical" onFinish={handleSubmit}>
                    <Form.Item
                        label="学年"
                        name="academic_year"
                        rules={[
                            { required: true, message: "请输入学年", whitespace: true },
                            { max: 20, message: "学年不能超过20个字符" },
                        ]}
                    >
                        <Input placeholder="例如：2025-2026" />
                    </Form.Item>
                    <Form.Item
                        label="学期"
                        name="semester"
                        rules={[{ required: true, message: "请选择学期" }]}
                    >
                        <Select options={semesterOptions} />
                    </Form.Item>
                    <Form.Item
                        label="设为当前学期"
                        name="is_active"
                        valuePropName="checked"
                        extra={editingTerm?.is_active
                            ? "当前学期不能直接取消；如需切换，请将其他学期设为当前。"
                            : undefined}
                    >
                        <Switch disabled={Boolean(editingTerm?.is_active)} />
                    </Form.Item>
                </Form>
            </Modal>
        </div>
    );
};

export default AcademicTermManagement;
