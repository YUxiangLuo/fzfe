/// <reference lib="dom" />
/// <reference types="bun-types" />

import { resolve } from "node:path";
import React from "react";
import { act, fireEvent, render, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, mock } from "bun:test";
import type { User } from "../types";

const r = (relativePath: string) => resolve(import.meta.dir, relativePath);
const apiGet = mock(async (_path: string): Promise<unknown> => {
    throw new Error("apiGet mock was not configured");
});
const apiDelete = mock(async (_path: string, _payload?: unknown): Promise<unknown> => ({}));
const messageApi = {
    error: mock(() => undefined),
    success: mock(() => undefined),
    warning: mock(() => undefined),
};
const modalConfirm = mock((_options: unknown) => undefined);

const Wrapper: React.FC<React.PropsWithChildren> = ({ children }) => <div>{children}</div>;
const FakeButton: React.FC<any> = ({ children, disabled, onClick, "aria-label": ariaLabel, title }) => (
    <button type="button" disabled={disabled} onClick={onClick} aria-label={ariaLabel} title={title}>
        {children}
    </button>
);
const FakeSearch: React.FC<any> = ({ onSearch, placeholder }) => {
    return (
        <span>
            <input placeholder={placeholder} />
            <button
                type="button"
                aria-label="search"
                onClick={() => onSearch("不存在的用户")}
            >
                搜索
            </button>
        </span>
    );
};
const FakeTable: React.FC<any> = ({ dataSource, pagination, rowKey, rowSelection, onChange }) => (
    <div>
        {dataSource.map((record: User) => {
            const key = record[rowKey as keyof User] as number;
            const checkboxProps = rowSelection.getCheckboxProps(record);
            return (
                <div key={key}>
                    <input
                        type="checkbox"
                        checked={rowSelection.selectedRowKeys.includes(key)}
                        disabled={checkboxProps.disabled}
                        aria-label={checkboxProps["aria-label"]}
                        onChange={() => rowSelection.onChange([key], [record])}
                    />
                    <span>{record.full_name}</span>
                </div>
            );
        })}
        {pagination.total > pagination.pageSize ? (
            <button
                type="button"
                title="2"
                onClick={() => onChange({ ...pagination, current: 2 })}
            >
                2
            </button>
        ) : null}
    </div>
);
const FakeModal: React.FC<any> & { confirm?: (options: unknown) => void } = () => null;
FakeModal.confirm = () => undefined;
const FakeFormBase: React.FC<React.PropsWithChildren> = Wrapper;
const FakeForm = Object.assign(FakeFormBase, {
    Item: Wrapper,
    useForm: () => [{ resetFields: () => undefined, submit: () => undefined }],
});
const FakeInput = Object.assign(
    (props: React.InputHTMLAttributes<HTMLInputElement>) => <input {...props} />,
    { Password: (props: React.InputHTMLAttributes<HTMLInputElement>) => <input {...props} /> },
);
const FakeUpload = Object.assign(Wrapper, { LIST_IGNORE: Symbol("LIST_IGNORE") });

mock.module("antd", () => ({
    App: { useApp: () => ({ message: messageApi, modal: { confirm: modalConfirm } }) },
    Table: FakeTable,
    Button: FakeButton,
    Space: Wrapper,
    Modal: FakeModal,
    Form: FakeForm,
    Input: Object.assign(FakeInput, { Search: FakeSearch }),
    Upload: FakeUpload,
    Card: Wrapper,
    Typography: { Title: Wrapper, Text: Wrapper },
    Tag: Wrapper,
    Tooltip: Wrapper,
    Alert: () => null,
}));

mock.module("@ant-design/icons", () => ({
    EditOutlined: () => null,
    DeleteOutlined: () => null,
    UploadOutlined: () => null,
    KeyOutlined: () => null,
    DownloadOutlined: () => null,
}));

mock.module(r("../../../utils/apiClient.ts"), () => ({
    apiClient: {
        get: apiGet,
        post: mock(async () => ({})),
        postFormData: mock(async () => ({})),
        put: mock(async () => ({})),
        delete: apiDelete,
    },
}));

mock.module(r("../../../utils/session.ts"), () => ({
    getSessionUser: () => ({ sub: 999, role: "admin" }),
}));

const componentPath = resolve(import.meta.dir, "./UserManagement");
const { default: UserManagement } = await import(`${componentPath}?load-failure-tests`);

const listedUser: User = {
    user_id: 41,
    username: "teacher_41",
    full_name: "旧列表教师",
    email: "teacher41@example.edu",
    role: "Teacher",
    created_at: "2026-08-01T00:00:00Z",
};

const successfulList = (totalItems: number) => ({
    data: [listedUser],
    pagination: { totalItems },
});

const renderUserManagement = () => render(<UserManagement />);

const selectListedUser = async (view: ReturnType<typeof render>) => {
    await view.findByText(listedUser.full_name);
    fireEvent.click(view.getByRole("checkbox", { name: `选择用户 ${listedUser.username}` }));
    await waitFor(() => expect(view.getByText(/已选择 1 个用户/)).toBeDefined());
};

const expectStaleSelectionCleared = async (view: ReturnType<typeof render>) => {
    await waitFor(() => expect(view.queryByText(listedUser.full_name)).toBeNull());
    expect(view.getByText(/已选择 0 个用户/)).toBeDefined();

    const bulkDeleteButton = view.getByRole("button", { name: /批量删除用户/ }) as HTMLButtonElement;
    expect(bulkDeleteButton.disabled).toBeTrue();
    fireEvent.click(bulkDeleteButton);
    expect(apiDelete).not.toHaveBeenCalled();
};

describe("admin UserManagement failed list safety", () => {
    beforeEach(() => {
        apiGet.mockReset();
        apiDelete.mockReset();
        apiDelete.mockResolvedValue({});
        messageApi.error.mockClear();
        messageApi.success.mockClear();
        messageApi.warning.mockClear();
        modalConfirm.mockClear();
    });

    it("clears old rows and selection when a search request fails", async () => {
        apiGet
            .mockResolvedValueOnce(successfulList(1))
            .mockRejectedValueOnce(new Error("搜索失败"));
        const view = renderUserManagement();

        await selectListedUser(view);
        expect(view.getByPlaceholderText("输入关键字搜索")).toBeDefined();
        fireEvent.click(view.getByRole("button", { name: "search" }));

        await waitFor(() => {
            expect(apiGet).toHaveBeenCalledWith(
                "/users/search?q=%E4%B8%8D%E5%AD%98%E5%9C%A8%E7%9A%84%E7%94%A8%E6%88%B7&page=1&limit=10",
            );
        });
        await expectStaleSelectionCleared(view);
        expect(messageApi.error).toHaveBeenCalledWith("搜索失败");
    });

    it("clears old rows and selection when a paginated list request fails", async () => {
        apiGet
            .mockResolvedValueOnce(successfulList(11))
            .mockRejectedValueOnce(new Error("列表失败"));
        const view = renderUserManagement();

        await selectListedUser(view);
        await act(async () => {
            fireEvent.click(view.getByTitle("2"));
        });

        await waitFor(() => {
            expect(apiGet).toHaveBeenCalledWith("/users?page=2&limit=10");
        });
        await expectStaleSelectionCleared(view);
        expect(view.queryByTitle("2")).toBeNull();
        expect(messageApi.error).toHaveBeenCalledWith("列表失败");
    });

    it("invalidates an already-open bulk-delete confirmation when the list scope changes", async () => {
        apiGet
            .mockResolvedValueOnce(successfulList(1))
            .mockRejectedValueOnce(new Error("搜索失败"));
        const view = renderUserManagement();

        await selectListedUser(view);
        fireEvent.click(view.getByRole("button", { name: /批量删除用户/ }));
        expect(modalConfirm).toHaveBeenCalledTimes(1);
        const confirmation = modalConfirm.mock.calls[0]?.[0] as { onOk?: () => Promise<void> };

        fireEvent.click(view.getByRole("button", { name: "search" }));
        await waitFor(() => expect(apiGet).toHaveBeenCalledTimes(2));
        await act(async () => {
            await confirmation.onOk?.();
        });

        expect(apiDelete).not.toHaveBeenCalled();
        expect(messageApi.warning).toHaveBeenCalledWith("用户列表已更新，请重新选择要删除的用户");
    });
});
