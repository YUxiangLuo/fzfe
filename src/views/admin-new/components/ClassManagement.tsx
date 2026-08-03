import React, { useState, useEffect, useRef } from "react";
import {
    App as AntdApp,
    Table,
    Button,
    Modal,
    Input,
    Card,
    Typography,
    Tabs,
    Descriptions,
    Tag,
    Select,
    Space
} from "antd";
import {
    EyeOutlined,
    TeamOutlined,
    UserOutlined
} from "@ant-design/icons";
import type { AcademicTerm, Class } from "../types";
import { apiClient } from "../../../utils/apiClient";
import { createLatestRequestGate } from "../utils/latestRequestGate";

const { Title } = Typography;
const { Search } = Input;

const successTagStyle = { color: '#237804', background: '#f6ffed', borderColor: '#b7eb8f' };
const assistantTagStyle = { color: '#006d75', background: '#e6fffb', borderColor: '#87e8de' };

export const formatNullableClassText = (value: string | null | undefined): string => {
    const text = value?.trim();
    return text && text.length > 0 ? text : '-';
};

const includesSearchTerm = (value: string | null | undefined, normalizedSearchTerm: string): boolean =>
    (value ?? '').toLowerCase().includes(normalizedSearchTerm);

export const matchesClassSearch = (classInfo: Pick<Class, 'class_name' | 'class_code'>, searchTerm: string): boolean => {
    const normalizedSearchTerm = searchTerm.trim().toLowerCase();
    if (!normalizedSearchTerm) return true;

    return includesSearchTerm(classInfo.class_name, normalizedSearchTerm) ||
        includesSearchTerm(classInfo.class_code, normalizedSearchTerm);
};

const ClassManagement: React.FC = () => {
    const { message } = AntdApp.useApp();
    const [terms, setTerms] = useState<AcademicTerm[]>([]);
    const [selectedTermId, setSelectedTermId] = useState<number | "all">("all");
    const [classes, setClasses] = useState<Class[]>([]);
    const [filteredClasses, setFilteredClasses] = useState<Class[]>([]);
    const [isLoading, setIsLoading] = useState(true);
    const [searchTerm, setSearchTerm] = useState("");
    const termListRequestGate = useRef(createLatestRequestGate());
    const classListRequestGate = useRef(createLatestRequestGate());
    const classDetailsRequestGate = useRef(createLatestRequestGate());
    const isMountedRef = useRef(true);

    const [detailsModalOpen, setDetailsModalOpen] = useState(false);
    const [selectedClass, setSelectedClass] = useState<Class | null>(null);

    useEffect(() => {
        isMountedRef.current = true;
        const requestId = termListRequestGate.current.begin();
        const fetchTerms = async () => {
            try {
                const data = await apiClient.get<AcademicTerm[]>("/academic-terms");
                if (!isMountedRef.current || !termListRequestGate.current.isCurrent(requestId)) return;
                setTerms(data || []);
            } catch (err: any) {
                if (!isMountedRef.current || !termListRequestGate.current.isCurrent(requestId)) return;
                setTerms([]);
                message.error(err.message || "获取学期数据失败");
            }
        };

        void fetchTerms();
        return () => {
            isMountedRef.current = false;
            termListRequestGate.current.invalidate();
            classListRequestGate.current.invalidate();
            classDetailsRequestGate.current.invalidate();
        };
    }, []);

    useEffect(() => {
        const requestId = classListRequestGate.current.begin();
        const fetchClasses = async () => {
            setIsLoading(true);
            try {
                const endpoint = selectedTermId === "all" ? "/classes" : `/classes?term_id=${selectedTermId}`;
                const data = await apiClient.get<Class[]>(endpoint);
                if (!isMountedRef.current || !classListRequestGate.current.isCurrent(requestId)) return;
                setClasses(data || []);
            } catch (err: any) {
                if (!isMountedRef.current || !classListRequestGate.current.isCurrent(requestId)) return;
                // Never leave rows from a previous term visible under a failed
                // filter request: they would be mislabeled as the new scope.
                setClasses([]);
                message.error(err.message || "获取班级数据失败");
            } finally {
                if (isMountedRef.current && classListRequestGate.current.isCurrent(requestId)) {
                    setIsLoading(false);
                }
            }
        };

        void fetchClasses();
        return () => classListRequestGate.current.invalidate();
    }, [selectedTermId]);

    useEffect(() => {
        setFilteredClasses(classes.filter((classInfo) => matchesClassSearch(classInfo, searchTerm)));
    }, [searchTerm, classes]);

    const handleViewDetails = async (classInfo: Class) => {
        const requestId = classDetailsRequestGate.current.begin();
        try {
            const details = await apiClient.get<Class>(`/classes/${classInfo.class_id}`);
            if (!isMountedRef.current || !classDetailsRequestGate.current.isCurrent(requestId)) return;
            setSelectedClass(details);
            setDetailsModalOpen(true);
        } catch (err: any) {
            if (!isMountedRef.current || !classDetailsRequestGate.current.isCurrent(requestId)) return;
            message.error(err.message || "获取班级详情失败");
        }
    };

    const closeDetailsModal = () => {
        classDetailsRequestGate.current.invalidate();
        setDetailsModalOpen(false);
    };

    const columns = [
        {
            title: '班级编号',
            dataIndex: 'class_code',
            key: 'class_code',
            render: (text: string | null) => formatNullableClassText(text),
        },
        {
            title: '班级名称',
            dataIndex: 'class_name',
            key: 'class_name',
        },
        {
            title: '所属教师',
            dataIndex: 'teacher_name',
            key: 'teacher_name',
        },
        {
            title: '学年/学期',
            dataIndex: 'term_label',
            key: 'term_label',
            render: (value: string, record: Class) => (
                <Tag style={record.is_current_term ? successTagStyle : undefined}>{value}</Tag>
            ),
        },
        {
            title: '操作',
            key: 'action',
            render: (_: any, record: Class) => (
                <Button
                    icon={<EyeOutlined />}
                    size="small"
                    onClick={() => handleViewDetails(record)}
                    aria-label={`查看班级详情：${record.class_name}（${formatNullableClassText(record.class_code)}）`}
                >
                    查看班级详情
                </Button>
            ),
        },
    ];

    const studentColumns = [
        { title: '学号', dataIndex: 'username', key: 'username' },
        { title: '姓名', dataIndex: 'full_name', key: 'full_name' },
        { title: '邮箱', dataIndex: 'email', key: 'email' },
    ];

    const assistantColumns = [
        { title: '用户名', dataIndex: 'username', key: 'username' },
        { title: '姓名', dataIndex: 'full_name', key: 'full_name' },
        { title: '角色', key: 'role', render: () => <Tag style={assistantTagStyle}>助教</Tag> },
    ];

    return (
        <div>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 16 }}>
                <div>
                    <Title level={2} style={{ marginBottom: 0 }}>班级管理</Title>
                </div>
            </div>

            <Card>
                <div style={{ marginBottom: 16 }}>
                    <Space wrap>
                        <Select
                            aria-label="按学期筛选班级"
                            value={selectedTermId}
                            onChange={setSelectedTermId}
                            style={{ width: 220 }}
                            options={[
                                { value: "all", label: "全部学期" },
                                ...terms.map(term => ({
                                    value: term.term_id,
                                    label: term.is_active ? `${term.term_label}（当前）` : term.term_label,
                                })),
                            ]}
                        />
                        <Search
                            placeholder="请输入班级名称或编号"
                            value={searchTerm}
                            onChange={(e) => setSearchTerm(e.target.value)}
                            style={{ width: 300 }}
                            allowClear
                        />
                    </Space>
                </div>
                <Table
                    dataSource={filteredClasses}
                    columns={columns}
                    rowKey="class_id"
                    loading={isLoading}
                    pagination={{ pageSize: 10 }}
                    scroll={{ x: 760 }}
                />
            </Card>

            <Modal
                title={`班级详情 - ${selectedClass?.class_name || ''}`}
                open={detailsModalOpen}
                onCancel={closeDetailsModal}
                footer={[
                    <Button key="close" onClick={closeDetailsModal}>
                        关闭
                    </Button>
                ]}
                width={800}
            >
                {selectedClass && (
                    <div>
                        <Descriptions bordered column={2} style={{ marginBottom: 24 }}>
                            <Descriptions.Item label="班级名称">{selectedClass.class_name}</Descriptions.Item>
                            <Descriptions.Item label="班级编号">{formatNullableClassText(selectedClass.class_code)}</Descriptions.Item>
                            <Descriptions.Item label="所属教师">{selectedClass.teacher_name}</Descriptions.Item>
                            <Descriptions.Item label="学年/学期">{selectedClass.term_label}</Descriptions.Item>
                            <Descriptions.Item label="学生人数">{selectedClass.students?.length || 0}</Descriptions.Item>
                        </Descriptions>

                        <Tabs defaultActiveKey="students" items={[
                            {
                                key: 'students',
                                label: (<span><UserOutlined />学生列表</span>),
                                children: (
                                    <div
                                        role="region"
                                        aria-label="学生列表表格，可左右滚动"
                                        tabIndex={0}
                                        style={{ overflowX: 'auto' }}
                                    >
                                        <Table
                                            dataSource={selectedClass.students || []}
                                            columns={studentColumns}
                                            rowKey="user_id"
                                            pagination={{ pageSize: 5 }}
                                            size="small"
                                            style={{ minWidth: 560 }}
                                        />
                                    </div>
                                )
                            },
                            {
                                key: 'assistants',
                                label: (<span><TeamOutlined />助教列表</span>),
                                children: (
                                    <div
                                        role="region"
                                        aria-label="助教列表表格，可左右滚动"
                                        tabIndex={0}
                                        style={{ overflowX: 'auto' }}
                                    >
                                        <Table
                                            dataSource={selectedClass.assistants || []}
                                            columns={assistantColumns}
                                            rowKey="user_id"
                                            pagination={{ pageSize: 5 }}
                                            size="small"
                                            locale={{ emptyText: '暂无助教' }}
                                            style={{ minWidth: 480 }}
                                        />
                                    </div>
                                )
                            }
                        ]} />
                    </div>
                )}
            </Modal>
        </div>
    );
};

export default ClassManagement;
