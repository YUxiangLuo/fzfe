import React, { useState, useEffect, useRef } from 'react';
import { App as AntdApp, Layout, Menu, Button, Typography, Avatar, Dropdown, Modal, Spin, Form, Grid, Input } from 'antd';
import type { MenuProps } from 'antd';
import {
    BookOutlined,
    DatabaseOutlined,
    UserOutlined,
    TeamOutlined,
    CalendarOutlined,
    LogoutOutlined,
    LockOutlined,
    QuestionCircleOutlined,
    MenuUnfoldOutlined,
    MenuFoldOutlined,
} from '@ant-design/icons';
import { Outlet, useLocation, useNavigate } from 'react-router';
import type { DecodedToken } from '../../../utils/auth';
import { getRoleByBackendValue } from '../../../config/roles';
import {
    clearSessionAndRedirect,
    getSessionUser,
    hasSessionRole,
    isSessionExpired,
} from '../../../utils/session';
import { apiClient } from '../../../utils/apiClient';
import { validateNewPasswordFormRule } from '../../../utils/passwordPolicy';
import { ADMIN_DEFAULT_ROUTE, ADMIN_ROUTES } from '../routes';

const { Header, Sider, Content } = Layout;
const { Title, Text } = Typography;
const ADMIN_OPERATION_MANUAL_HREF = '/operation-manuals/admin.html';

const AdminLayout: React.FC = () => {
    const { message, modal } = AntdApp.useApp();
    const [collapsed, setCollapsed] = useState(false);
    const [currentUser, setCurrentUser] = useState<DecodedToken | null>(null);
    const [isAuthorizing, setIsAuthorizing] = useState(true);
    const [isPasswordModalOpen, setIsPasswordModalOpen] = useState(false);
    const [isChangingPassword, setIsChangingPassword] = useState(false);
    const [passwordForm] = Form.useForm();
    const menuToggleRef = useRef<HTMLButtonElement>(null);
    const mobileNavPanelRef = useRef<HTMLDivElement>(null);
    const mobileCloseButtonRef = useRef<HTMLButtonElement>(null);
    const screens = Grid.useBreakpoint();
    const isMobile = screens.lg === false;
    const previousIsMobileRef = useRef(isMobile);
    const isMobileNavigationOpen = isMobile && !collapsed;
    const location = useLocation();
    const navigate = useNavigate();

    useEffect(() => {
        const user = getSessionUser();
        if (!user || isSessionExpired(user) || !hasSessionRole(user, ['admin'])) {
            clearSessionAndRedirect();
            return;
        }

        setCurrentUser(user);
        setIsAuthorizing(false);
    }, []);

    useEffect(() => {
        const wasMobile = previousIsMobileRef.current;
        previousIsMobileRef.current = isMobile;

        if (isMobile) {
            const focusedInsideNavigation = !wasMobile
                && mobileNavPanelRef.current?.contains(document.activeElement);
            setCollapsed(true);
            if (focusedInsideNavigation) {
                window.requestAnimationFrame(() => {
                    window.requestAnimationFrame(() => menuToggleRef.current?.focus());
                });
            }
        } else if (wasMobile && !collapsed) {
            window.requestAnimationFrame(() => menuToggleRef.current?.focus());
        }
    }, [isMobile]);

    useEffect(() => {
        if (!isMobileNavigationOpen) return;

        window.requestAnimationFrame(() => mobileCloseButtonRef.current?.focus());

        const handleKeyDown = (event: KeyboardEvent) => {
            if (event.key === 'Escape') {
                event.preventDefault();
                setCollapsed(true);
                window.requestAnimationFrame(() => menuToggleRef.current?.focus());
                return;
            }

            if (event.key !== 'Tab') return;

            const panel = mobileNavPanelRef.current;
            if (!panel) return;

            const focusableElements = Array.from(panel.querySelectorAll<HTMLElement>(
                'button:not([disabled]), a[href], [tabindex]:not([tabindex="-1"])',
            )).filter((element) => element.getAttribute('aria-hidden') !== 'true');
            const firstElement = focusableElements[0];
            const lastElement = focusableElements.at(-1);
            if (!firstElement || !lastElement) return;

            if (event.shiftKey && document.activeElement === firstElement) {
                event.preventDefault();
                lastElement.focus();
            } else if (!event.shiftKey && document.activeElement === lastElement) {
                event.preventDefault();
                firstElement.focus();
            } else if (!panel.contains(document.activeElement)) {
                event.preventDefault();
                firstElement.focus();
            }
        };

        document.addEventListener('keydown', handleKeyDown);
        return () => document.removeEventListener('keydown', handleKeyDown);
    }, [isMobileNavigationOpen]);

    if (isAuthorizing) {
        return (
            <div style={{ minHeight: '100vh', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
                <Spin size="large" />
            </div>
        );
    }

    const handleLogout = () => {
        modal.confirm({
            title: '确认退出',
            content: '确定要退出登录吗？退出后需要重新登录才能继续操作。',
            okText: '退出',
            okType: 'danger',
            cancelText: '取消',
            onOk: () => {
                clearSessionAndRedirect();
            },
        });
    };

    const closeMobileNavigation = () => {
        setCollapsed(true);
        window.requestAnimationFrame(() => menuToggleRef.current?.focus());
    };

    const handleClosePasswordModal = () => {
        if (isChangingPassword) return;
        setIsPasswordModalOpen(false);
        passwordForm.resetFields();
    };

    const handlePasswordSubmit = async (values: { currentPassword: string; newPassword: string }) => {
        setIsChangingPassword(true);
        try {
            await apiClient.put('/users/me/password', {
                currentPassword: values.currentPassword,
                newPassword: values.newPassword,
            });
            message.success('密码修改成功');
            setIsPasswordModalOpen(false);
            passwordForm.resetFields();
        } catch (err: unknown) {
            const errorMessage = err instanceof Error ? err.message : '密码修改失败，请稍后重试';
            if (errorMessage.includes('当前密码错误') || errorMessage.includes('Invalid current password')) {
                message.error('当前密码错误');
            } else {
                message.error(`密码修改失败: ${errorMessage}`);
            }
        } finally {
            setIsChangingPassword(false);
        }
    };

    const roleDisplay = currentUser
        ? getRoleByBackendValue(currentUser.role)?.displayName ?? currentUser.role
        : null;

    const menuItems: Required<MenuProps>['items'] = [
        {
            key: ADMIN_ROUTES.EXPERIMENT_MANUAL,
            icon: <BookOutlined />,
            label: '实验手册管理',
        },
        {
            key: ADMIN_ROUTES.EXPERIMENT_DATA,
            icon: <DatabaseOutlined />,
            label: '实验数据管理',
        },
        {
            key: ADMIN_ROUTES.USER_MANAGEMENT,
            icon: <UserOutlined />,
            label: '用户管理',
        },
        {
            key: ADMIN_ROUTES.CLASS_MANAGEMENT,
            icon: <TeamOutlined />,
            label: '班级管理',
        },
        {
            key: ADMIN_ROUTES.ACADEMIC_TERMS,
            icon: <CalendarOutlined />,
            label: '学年学期管理',
        },
    ];

    const selectedMenuKey = location.pathname === ADMIN_ROUTES.ROOT
        ? ADMIN_DEFAULT_ROUTE
        : location.pathname;

    const userMenu = {
        items: [
            {
                key: 'change-password',
                label: '修改密码',
                icon: <LockOutlined />,
                onClick: () => setIsPasswordModalOpen(true),
            },
            {
                key: 'logout',
                label: '退出登录',
                icon: <LogoutOutlined />,
                danger: true,
                onClick: handleLogout,
            },
        ],
    };

    return (
        <Layout style={{ minHeight: '100vh' }}>
            {isMobileNavigationOpen && (
                <div
                    aria-hidden="true"
                    onClick={closeMobileNavigation}
                    style={{
                        position: 'fixed',
                        inset: 0,
                        border: 0,
                        padding: 0,
                        background: 'rgba(0, 0, 0, 0.35)',
                        zIndex: 9,
                    }}
                />
            )}
            <Sider trigger={null} collapsible collapsed={collapsed} collapsedWidth={isMobile ? 0 : 80} theme="light" width={250} style={{
                boxShadow: '0 2px 8px rgba(0,0,0,0.15)',
                zIndex: 10,
                ...(isMobile ? { position: 'fixed', insetInlineStart: 0, top: 0, bottom: 0, height: '100vh' } : {}),
            }}>
                {(!isMobile || !collapsed) && (
                    <div ref={mobileNavPanelRef} style={{ height: '100%' }}>
                        <div style={{ height: 64, display: 'flex', alignItems: 'center', justifyContent: 'center', borderBottom: '1px solid #f0f0f0' }}>
                            {!collapsed && <Title level={4} style={{ margin: 0, color: '#0958d9' }}>管理员端</Title>}
                            {collapsed && <Title level={4} style={{ margin: 0, color: '#0958d9' }}>管</Title>}
                            {isMobile && (
                                <Button
                                    ref={mobileCloseButtonRef}
                                    type="text"
                                    icon={<MenuFoldOutlined />}
                                    aria-label="关闭导航菜单"
                                    title="关闭导航菜单"
                                    onClick={closeMobileNavigation}
                                    style={{ position: 'absolute', insetInlineEnd: 8, width: 48, height: 48 }}
                                />
                            )}
                        </div>
                        <Menu
                            theme="light"
                            mode="inline"
                            selectedKeys={[selectedMenuKey]}
                            onClick={({ key }) => {
                                navigate(String(key));
                                if (isMobile) closeMobileNavigation();
                            }}
                            items={menuItems}
                            style={{ borderRight: 0 }}
                        />
                    </div>
                )}
            </Sider>
            <Layout
                aria-hidden={isMobile && !collapsed ? true : undefined}
                inert={isMobile && !collapsed ? true : undefined}
            >
                <Header style={{ padding: isMobile ? '0 8px' : '0 24px', background: '#fff', display: 'flex', justifyContent: 'space-between', alignItems: 'center', boxShadow: '0 2px 8px rgba(0,0,0,0.05)', zIndex: 1 }}>
                    <Button
                        ref={menuToggleRef}
                        type="text"
                        icon={collapsed ? <MenuUnfoldOutlined /> : <MenuFoldOutlined />}
                        onClick={() => setCollapsed(!collapsed)}
                        aria-label={collapsed ? '展开导航菜单' : '收起导航菜单'}
                        title={collapsed ? '展开导航菜单' : '收起导航菜单'}
                        style={{
                            fontSize: '16px',
                            width: isMobile ? 48 : 64,
                            height: 64,
                        }}
                    />

                    <div style={{ flex: 1, textAlign: 'center', display: isMobile ? 'none' : 'block' }}>
                        <Title level={5} style={{ margin: 0 }}>面向企业的需求预测与生产计划决策虚拟仿真系统</Title>
                    </div>

                    <div style={{ display: 'flex', alignItems: 'center', gap: isMobile ? 8 : 16 }}>
                        <Button
                            href={ADMIN_OPERATION_MANUAL_HREF}
                            target="_blank"
                            rel="noopener noreferrer"
                            icon={<QuestionCircleOutlined />}
                            aria-label="在新窗口打开管理员操作手册"
                            title="操作手册"
                        >
                            {!isMobile && '操作手册'}
                        </Button>
                        <div style={{ textAlign: 'right', lineHeight: '1.2', display: isMobile ? 'none' : 'block' }}>
                            <Text strong style={{ display: 'block' }}>{currentUser?.username || "未知用户"}</Text>
                            <Text type="secondary" style={{ fontSize: '12px' }}>{roleDisplay}</Text>
                        </div>
                        <Dropdown menu={userMenu}>
                            <Button type="text" shape="circle" aria-label="打开用户菜单" title="用户菜单">
                                <Avatar style={{ backgroundColor: '#0958d9' }} icon={<UserOutlined />} />
                            </Button>
                        </Dropdown>
                    </div>
                </Header>
                <Content
                    style={{
                        margin: isMobile ? '12px 8px' : '24px 16px',
                        padding: isMobile ? 12 : 24,
                        minHeight: 280,
                        background: '#fff',
                        borderRadius: 8,
                        overflow: 'auto',
                    }}
                >
                    <h1 style={{
                        position: 'absolute',
                        width: 1,
                        height: 1,
                        padding: 0,
                        margin: -1,
                        overflow: 'hidden',
                        clip: 'rect(0, 0, 0, 0)',
                        whiteSpace: 'nowrap',
                        border: 0,
                    }}>
                        管理员端
                    </h1>
                    <Outlet />
                </Content>
            </Layout>
            <Modal
                title="修改密码"
                open={isPasswordModalOpen}
                onCancel={handleClosePasswordModal}
                onOk={() => passwordForm.submit()}
                confirmLoading={isChangingPassword}
                okText="保存新密码"
                cancelText="取消"
                destroyOnHidden
            >
                <Form
                    name="admin_self_password_change"
                    form={passwordForm}
                    layout="vertical"
                    onFinish={handlePasswordSubmit}
                >
                    <Form.Item
                        label="当前密码"
                        name="currentPassword"
                        rules={[{ required: true, message: '请输入当前密码' }]}
                    >
                        <Input.Password placeholder="请输入当前密码" autoComplete="current-password" />
                    </Form.Item>
                    <Form.Item
                        label="新密码"
                        name="newPassword"
                        rules={[
                            { required: true, message: '请输入新密码' },
                            { validator: validateNewPasswordFormRule },
                        ]}
                    >
                        <Input.Password placeholder="至少8位，含字母和数字" autoComplete="new-password" />
                    </Form.Item>
                    <Form.Item
                        label="确认新密码"
                        name="confirmPassword"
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
                        <Input.Password placeholder="再次输入新密码" autoComplete="new-password" />
                    </Form.Item>
                </Form>
            </Modal>
        </Layout>
    );
};

export default AdminLayout;
