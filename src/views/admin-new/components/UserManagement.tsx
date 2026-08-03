import React, { useState, useEffect, useCallback, useRef } from "react";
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
    Tag,
    Tooltip,
    Alert,
} from "antd";
import {
    EditOutlined,
    DeleteOutlined,
    UploadOutlined,
    KeyOutlined,
    DownloadOutlined,
} from "@ant-design/icons";
import type { TableProps } from "antd";
import type { UploadFile } from 'antd/es/upload/interface';
import type { User } from "../types";
import { apiClient } from "../../../utils/apiClient";
import { getSessionUser } from "../../../utils/session";
import { validatePassword } from "../utils/validation";
import { formatAdminDateTime } from "../utils/dateTime";
import { buildUserDeletionWarning } from "../utils/deletionWarnings";

const { Title, Text } = Typography;
const { Search } = Input;

const roleTagStyles: Record<string, React.CSSProperties> = {
    admin: { color: "#a8071a", background: "#fff1f0", borderColor: "#ffa39e" },
    teacher: { color: "#0958d9", background: "#e6f4ff", borderColor: "#91caff" },
    assistant: { color: "#006d75", background: "#e6fffb", borderColor: "#87e8de" },
    student: { color: "#237804", background: "#f6ffed", borderColor: "#b7eb8f" },
};

const roleLabels: Record<string, string> = {
    student: "学生",
    teacher: "教师",
    assistant: "助教",
    admin: "管理员",
};

const validatePasswordRule = (_: unknown, value: string) => {
    if (!value) return Promise.resolve();
    const result = validatePassword(value, { minLength: 6 });
    return result.valid
        ? Promise.resolve()
        : Promise.reject(new Error(result.error || '密码格式不正确'));
};

const renderUserFormFields = () => (
    <>
        <Form.Item name="username" label="用户名" rules={[{ required: true, message: '请输入用户名' }]}>
            <Input />
        </Form.Item>
        <Form.Item name="full_name" label="姓名" rules={[{ required: true, message: '请输入姓名' }]}>
            <Input />
        </Form.Item>
        <Form.Item name="email" label="邮箱" rules={[{ required: true, message: '请输入邮箱' }, { type: 'email', message: '邮箱格式不正确' }]}>
            <Input />
        </Form.Item>
        <Form.Item name="phone" label="手机号" rules={[{ required: true, message: '请输入手机号' }, { pattern: /^1[3-9]\d{9}$/, message: '手机号格式不正确' }]}>
            <Input />
        </Form.Item>
        <Form.Item
            name="password"
            label="密码"
            rules={[
                { required: true, message: '请输入密码' },
                { validator: validatePasswordRule },
            ]}
        >
            <Input.Password />
        </Form.Item>
    </>
);

const buildBatchTemplate = (type: 'teacher' | 'assistant') => {
    const headers = ['姓名', '手机号'];
    const examples = type === 'teacher'
        ? [
            ['张老师', '13800000001'],
            ['李老师', '13800000002'],
        ]
        : [
            ['王助教', '13900000001'],
            ['赵助教', '13900000002'],
        ];

    return {
        csv: [headers.join(','), ...examples.map((row) => row.join(','))].join('\n'),
        fileName: type === 'teacher' ? '教师批量导入模板.csv' : '助教批量导入模板.csv',
    };
};

const UserManagement: React.FC = () => {
    const { message, modal } = AntdApp.useApp();
    const [users, setUsers] = useState<User[]>([]);
    const [isLoading, setIsLoading] = useState(true);
    const [pagination, setPagination] = useState({ current: 1, pageSize: 10, total: 0 });
    const [currentAdminId, setCurrentAdminId] = useState<number | null>(null);
    const [searchTerm, setSearchTerm] = useState("");
    const fetchRequestIdRef = useRef(0);
    const isMountedRef = useRef(true);

    const [passwordModalOpen, setPasswordModalOpen] = useState(false);
    const [selectedUser, setSelectedUser] = useState<User | null>(null);
    const [passwordForm] = Form.useForm();

    const [addTeacherModalOpen, setAddTeacherModalOpen] = useState(false);
    const [teacherForm] = Form.useForm();

    const [addAssistantModalOpen, setAddAssistantModalOpen] = useState(false);
    const [assistantForm] = Form.useForm();

    const [batchModalOpen, setBatchModalOpen] = useState(false);
    const [batchType, setBatchType] = useState<'teacher' | 'assistant'>('teacher');
    const [fileList, setFileList] = useState<UploadFile[]>([]);
    const [batchLoading, setBatchLoading] = useState(false);
    const [selectedUserIds, setSelectedUserIds] = useState<number[]>([]);
    const [selectedUsers, setSelectedUsers] = useState<User[]>([]);
    const [bulkDeleteLoading, setBulkDeleteLoading] = useState(false);

    const fetchUsers = useCallback(async (page: number, pageSize: number, query: string) => {
        if (!isMountedRef.current) return;
        const requestId = ++fetchRequestIdRef.current;
        setIsLoading(true);
        setSelectedUserIds([]);
        setSelectedUsers([]);
        try {
            const endpoint = query
                ? `/users/search?q=${encodeURIComponent(query)}&page=${page}&limit=${pageSize}`
                : `/users?page=${page}&limit=${pageSize}`;
            const response = await apiClient.get(endpoint);
            if (!isMountedRef.current || requestId !== fetchRequestIdRef.current) return;

            const fetchedUsers = Array.isArray(response)
                ? response
                : (Array.isArray(response?.data) ? response.data : []);
            const serverPagination = Array.isArray(response) ? undefined : response?.pagination;

            setUsers(fetchedUsers);
            setSelectedUserIds([]);
            setSelectedUsers([]);
            setPagination((prev) => ({
                ...prev,
                total: serverPagination?.totalItems ?? fetchedUsers.length,
            }));
        } catch (err: any) {
            if (!isMountedRef.current || requestId !== fetchRequestIdRef.current) return;
            setUsers([]);
            setSelectedUserIds([]);
            setSelectedUsers([]);
            setPagination((prev) => ({ ...prev, total: 0 }));
            message.error(err.message || "获取用户数据失败");
        } finally {
            if (isMountedRef.current && requestId === fetchRequestIdRef.current) {
                setIsLoading(false);
            }
        }
    }, []);

    useEffect(() => {
        isMountedRef.current = true;
        const currentUser = getSessionUser();
        if (currentUser) {
            setCurrentAdminId(currentUser.sub);
        }
        return () => {
            isMountedRef.current = false;
            fetchRequestIdRef.current += 1;
        };
    }, []);

    useEffect(() => {
        fetchUsers(pagination.current, pagination.pageSize, searchTerm);
    }, [fetchUsers, pagination.current, pagination.pageSize, searchTerm]);

    const handleTableChange = (newPagination: any) => {
        setPagination(newPagination);
    };

    const handleSearch = (value: string) => {
        setSearchTerm(value);
        setPagination({ ...pagination, current: 1 });
    };

    const refreshUsersAfterDelete = async (deletedCount: number) => {
        if (!isMountedRef.current) return;
        const remainingTotal = Math.max(pagination.total - deletedCount, 0);
        const shouldBackPage =
            pagination.current > 1 &&
            remainingTotal <= (pagination.current - 1) * pagination.pageSize;
        const targetPage = shouldBackPage ? pagination.current - 1 : pagination.current;

        if (targetPage !== pagination.current) {
            setPagination((prev) => ({
                ...prev,
                current: targetPage,
                total: remainingTotal,
            }));
            return;
        }

        await fetchUsers(targetPage, pagination.pageSize, searchTerm);
    };

    const handleDelete = (user: User) => {
        const consequenceWarning = buildUserDeletionWarning([user.role]);
        modal.confirm({
            title: '确认删除',
            content: `确定要删除用户 "${user.full_name}" 吗？${consequenceWarning}此操作不可恢复。`,
            okText: '删除',
            okType: 'danger',
            cancelText: '取消',
            onOk: async () => {
                if (!isMountedRef.current) return;
                try {
                    await apiClient.delete(`/users/${user.user_id}`);
                    if (!isMountedRef.current) return;
                    message.success('用户删除成功');
                    await refreshUsersAfterDelete(1);
                } catch (err: any) {
                    if (isMountedRef.current) message.error(`删除失败: ${err.message}`);
                }
            },
        });
    };

    const handleBulkDelete = () => {
        if (isLoading || selectedUserIds.length === 0) {
            message.warning(isLoading ? '用户列表正在刷新，请稍后重新选择' : '请先选择要删除的用户');
            return;
        }

        const selectionRequestId = fetchRequestIdRef.current;
        const userNames = selectedUsers.slice(0, 5).map((user) => user.full_name).join('、');
        const extraCount = selectedUsers.length > 5 ? ` 等 ${selectedUsers.length} 个用户` : '';
        const consequenceWarning = buildUserDeletionWarning(selectedUsers.map((user) => user.role));

        modal.confirm({
            title: '确认批量删除',
            content: `确定要删除已选中的 ${selectedUserIds.length} 个用户吗？${userNames ? `包括：${userNames}${extraCount}。` : ''}${consequenceWarning}此操作不可恢复。`,
            okText: '批量删除',
            okType: 'danger',
            cancelText: '取消',
            onOk: async () => {
                if (!isMountedRef.current) return;
                if (selectionRequestId !== fetchRequestIdRef.current) {
                    message.warning('用户列表已更新，请重新选择要删除的用户');
                    return;
                }
                setBulkDeleteLoading(true);
                try {
                    const deletedUserIds = [...selectedUserIds];
                    await apiClient.delete('/users', {
                        body: JSON.stringify({ userIds: deletedUserIds }),
                    });
                    if (!isMountedRef.current) return;
                    message.success(`已成功删除 ${deletedUserIds.length} 个用户`);
                    setSelectedUserIds([]);
                    setSelectedUsers([]);
                    await refreshUsersAfterDelete(deletedUserIds.length);
                } catch (err: any) {
                    if (isMountedRef.current) message.error(`批量删除失败: ${err.message}`);
                } finally {
                    if (isMountedRef.current) setBulkDeleteLoading(false);
                }
            },
        });
    };

    const handlePasswordReset = async (values: any) => {
        if (!selectedUser) return;
        try {
            await apiClient.put(`/users/${selectedUser.user_id}/password`, {
                newPassword: values.newPassword.trim(),
            });
            if (!isMountedRef.current) return;
            message.success(`已成功为用户 ${selectedUser.full_name} 重置密码`);
            setPasswordModalOpen(false);
            passwordForm.resetFields();
            setSelectedUser(null);
        } catch (err: any) {
            if (isMountedRef.current) message.error(`密码重置失败: ${err.message}`);
        }
    };

    const handleCreateTeacher = async (values: any) => {
        try {
            await apiClient.post("/users/teachers", values);
            if (!isMountedRef.current) return;
            message.success('教师添加成功');
            setAddTeacherModalOpen(false);
            teacherForm.resetFields();
            void fetchUsers(pagination.current, pagination.pageSize, searchTerm);
        } catch (err: any) {
            if (isMountedRef.current) message.error(`添加教师失败: ${err.message}`);
        }
    };

    const handleCreateAssistant = async (values: any) => {
        try {
            await apiClient.post("/users/assistants", values);
            if (!isMountedRef.current) return;
            message.success('助教添加成功');
            setAddAssistantModalOpen(false);
            assistantForm.resetFields();
            void fetchUsers(pagination.current, pagination.pageSize, searchTerm);
        } catch (err: any) {
            if (isMountedRef.current) message.error(`添加助教失败: ${err.message}`);
        }
    };

    const handleBatchUpload = async () => {
        if (fileList.length === 0) {
            message.error('请上传CSV文件');
            return;
        }
        const file = (fileList[0]?.originFileObj || fileList[0]) as File | undefined;
        if (!file) {
            message.error('无法获取文件对象');
            return;
        }

        setBatchLoading(true);
        const formData = new FormData();
        formData.append("file", file);

        const endpoint = batchType === 'teacher' ? "/users/teachers/batch" : "/users/assistants/batch";

        try {
            await apiClient.postFormData(endpoint, formData);
            if (!isMountedRef.current) return;
            message.success(`批量添加${batchType === 'teacher' ? '教师' : '助教'}成功`);
            setBatchModalOpen(false);
            setFileList([]);
            void fetchUsers(pagination.current, pagination.pageSize, searchTerm);
        } catch (err: any) {
            if (isMountedRef.current) message.error(`批量添加失败: ${err.message}`);
        } finally {
            if (isMountedRef.current) setBatchLoading(false);
        }
    };

    const handleDownloadBatchTemplate = () => {
        const { csv, fileName } = buildBatchTemplate(batchType);
        const blob = new Blob(['\ufeff' + csv], { type: 'text/csv;charset=utf-8;' });
        const url = URL.createObjectURL(blob);
        const link = document.createElement('a');
        link.href = url;
        link.download = fileName;
        document.body.appendChild(link);
        link.click();
        document.body.removeChild(link);
        URL.revokeObjectURL(url);
    };

    const columns = [
        {
            title: '账号',
            dataIndex: 'username',
            key: 'username',
        },
        {
            title: '姓名',
            dataIndex: 'full_name',
            key: 'full_name',
        },
        {
            title: '角色',
            dataIndex: 'role',
            key: 'role',
            render: (role: string) => {
                const roleKey = role.toLowerCase();
                return (
                    <Tag style={roleTagStyles[roleKey]}>{roleLabels[roleKey] ?? role}</Tag>
                );
            }
        },
        {
            title: '邮箱',
            dataIndex: 'email',
            key: 'email',
        },
        {
            title: '注册时间',
            dataIndex: 'created_at',
            key: 'created_at',
            render: (text: string) => formatAdminDateTime(text),
        },
        {
            title: '操作',
            key: 'action',
            render: (_: any, record: User) => {
                const isCurrentUser = record.user_id === currentAdminId;
                return (
                    <Space size="small">
                        <Tooltip title={isCurrentUser ? "不能在此处修改自己的密码" : "修改密码"}>
                            <Button
                                icon={<KeyOutlined />}
                                size="small"
                                disabled={isCurrentUser}
                                aria-label={`重置密码 ${record.username}`}
                                title={`重置密码 ${record.username}`}
                                onClick={() => { setSelectedUser(record); setPasswordModalOpen(true); }}
                            />
                        </Tooltip>
                        <Tooltip title={isCurrentUser ? "不能删除自己的账户" : "删除用户"}>
                            <Button
                                icon={<DeleteOutlined />}
                                danger
                                size="small"
                                disabled={isCurrentUser}
                                aria-label={`删除用户 ${record.username}`}
                                title={`删除用户 ${record.username}`}
                                onClick={() => handleDelete(record)}
                            />
                        </Tooltip>
                    </Space>
                )
            }
        }
    ];

    const rowSelection: TableProps<User>['rowSelection'] = {
        selectedRowKeys: selectedUserIds,
        onChange: (newSelectedRowKeys, newSelectedRows) => {
            setSelectedUserIds(newSelectedRowKeys.map((key) => Number(key)));
            setSelectedUsers(newSelectedRows);
        },
        getCheckboxProps: (record) => ({
            disabled: record.user_id === currentAdminId,
            name: record.username,
            "aria-label": record.user_id === currentAdminId
                ? `当前管理员 ${record.username} 不可选择`
                : `选择用户 ${record.username}`,
        }),
    };

    const uploadProps = {
        onRemove: () => setFileList([]),
        beforeUpload: (file: any) => {
            if (!file.name.toLowerCase().endsWith('.csv')) {
                message.error('仅支持上传CSV格式文件');
                return Upload.LIST_IGNORE;
            }
            setFileList([file]);
            return false;
        },
        fileList
    };

    return (
        <div>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 12, flexWrap: 'wrap', marginBottom: 16 }}>
                <div>
                    <Title level={2} style={{ marginBottom: 0 }}>用户列表</Title>
                    <Text type="secondary">查看系统用户，并支持新增、重置密码与删除操作</Text>
                </div>
                <Space wrap>
                    <Button onClick={() => setAddTeacherModalOpen(true)} icon={<EditOutlined />}>添加教师</Button>
                    <Button onClick={() => { setBatchType('teacher'); setBatchModalOpen(true); }} icon={<UploadOutlined />}>批量添加教师</Button>
                    <Button onClick={() => setAddAssistantModalOpen(true)} icon={<EditOutlined />}>添加助教</Button>
                    <Button onClick={() => { setBatchType('assistant'); setBatchModalOpen(true); }} icon={<UploadOutlined />}>批量添加助教</Button>
                    <Button danger icon={<DeleteOutlined />} disabled={isLoading || selectedUserIds.length === 0} loading={bulkDeleteLoading} onClick={handleBulkDelete}>
                        批量删除用户
                    </Button>
                </Space>
            </div>

            <Card>
                <div style={{ marginBottom: 16, display: 'flex', justifyContent: 'space-between', gap: 12, flexWrap: 'wrap' }}>
                    <Text type="secondary">
                        已选择 {selectedUserIds.length} 个用户{currentAdminId ? '，当前管理员账户不可选' : ''}
                    </Text>
                    <Search
                        placeholder="输入关键字搜索"
                        onSearch={handleSearch}
                        style={{ width: 300 }}
                        allowClear
                    />
                </div>
                <Table
                    dataSource={users}
                    columns={columns}
                    rowKey="user_id"
                    rowSelection={rowSelection}
                    loading={isLoading}
                    pagination={pagination}
                    onChange={handleTableChange}
                    scroll={{ x: 900 }}
                />
            </Card>

            {/* Change Password Modal */}
            <Modal
                title={`修改用户 "${selectedUser?.full_name}" 的密码`}
                open={passwordModalOpen}
                onCancel={() => { setPasswordModalOpen(false); setSelectedUser(null); passwordForm.resetFields(); }}
                onOk={() => passwordForm.submit()}
                destroyOnHidden
            >
                <Form
                    name="admin_user_password_reset"
                    form={passwordForm}
                    layout="vertical"
                    onFinish={handlePasswordReset}
                >
                    <Form.Item
                        name="newPassword"
                        label="新密码"
                        rules={[
                            { required: true, message: '请输入新密码' },
                            { validator: validatePasswordRule }
                        ]}
                    >
                        <Input.Password />
                    </Form.Item>
                    <Form.Item
                        name="confirmPassword"
                        label="确认密码"
                        dependencies={['newPassword']}
                        rules={[
                            { required: true, message: '请确认新密码' },
                            ({ getFieldValue }) => ({
                                validator(_, value) {
                                    if (!value || getFieldValue('newPassword') === value) {
                                        return Promise.resolve();
                                    }
                                    return Promise.reject(new Error('两次输入的密码不一致'));
                                },
                            }),
                        ]}
                    >
                        <Input.Password />
                    </Form.Item>
                </Form>
            </Modal>

            {/* Add Teacher Modal */}
            <Modal
                title="添加教师"
                open={addTeacherModalOpen}
                onCancel={() => { setAddTeacherModalOpen(false); teacherForm.resetFields(); }}
                onOk={() => teacherForm.submit()}
            >
                <Form name="addTeacher" form={teacherForm} layout="vertical" onFinish={handleCreateTeacher}>
                    {renderUserFormFields()}
                </Form>
            </Modal>

            {/* Add Assistant Modal */}
            <Modal
                title="添加助教"
                open={addAssistantModalOpen}
                onCancel={() => { setAddAssistantModalOpen(false); assistantForm.resetFields(); }}
                onOk={() => assistantForm.submit()}
            >
                <Form name="addAssistant" form={assistantForm} layout="vertical" onFinish={handleCreateAssistant}>
                    {renderUserFormFields()}
                </Form>
            </Modal>

            {/* Batch Upload Modal */}
            <Modal
                title={`批量添加${batchType === 'teacher' ? '教师' : '助教'}`}
                open={batchModalOpen}
                onCancel={() => { setBatchModalOpen(false); setFileList([]); }}
                onOk={handleBatchUpload}
                confirmLoading={batchLoading}
            >
                <Alert
                    title="CSV 字段说明"
                    description={
                        <Space direction="vertical" size={8} style={{ width: '100%', lineHeight: 1.6 }}>
                            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 12, flexWrap: 'wrap' }}>
                                <Text>
                                    必填列：<Text code>姓名</Text>、<Text code>手机号</Text>
                                </Text>
                                <Button size="small" icon={<DownloadOutlined />} onClick={handleDownloadBatchTemplate}>
                                    下载模板
                                </Button>
                            </div>
                            <div>
                                <Text strong>字段要求</Text>
                                <div><Text type="secondary">姓名：至少 2 个字符。</Text></div>
                                <div><Text type="secondary">手机号：6-15 位数字，且 CSV 内不能重复。</Text></div>
                                <div><Text type="secondary">单次最多导入 1000 行。</Text></div>
                            </div>
                            <div>
                                <Text strong>系统自动处理</Text>
                                <div>
                                    <Text type="secondary">
                                        账号自动生成：
                                        {batchType === 'teacher'
                                            ? ' 用户名 = prof_手机号，邮箱 = prof_手机号@teacher.edu'
                                            : ' 用户名 = ta_手机号，邮箱 = ta_手机号@assistant.edu'}
                                        。
                                    </Text>
                                </div>
                                <div><Text type="secondary">初始密码默认使用手机号（当前页面未设置统一密码）。</Text></div>
                            </div>
                        </Space>
                    }
                    type="info"
                    showIcon
                    style={{ marginBottom: 16 }}
                />
                <Upload {...uploadProps} maxCount={1} accept=".csv">
                    <Button icon={<UploadOutlined />}>选择CSV文件</Button>
                </Upload>
                <Text type="secondary" style={{ display: 'block', marginTop: 8 }}>
                    仅支持 CSV 格式文件
                </Text>
            </Modal>
        </div>
    );
};

export default UserManagement;
