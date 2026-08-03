/// <reference lib="dom" />
/// <reference types="bun-types" />

import { App as AntdApp } from "antd";
import { act, fireEvent, render, waitFor, within } from "@testing-library/react";
import { beforeEach, describe, expect, it, mock } from "bun:test";
import { resolve } from "node:path";
import type { ExperimentManual } from "../types";

const r = (relativePath: string) => resolve(import.meta.dir, relativePath);
const apiGet = mock(async (_path: string): Promise<ExperimentManual[]> => []);
const apiPut = mock(async (_path: string, _body: unknown): Promise<unknown> => ({}));
const apiDelete = mock(async (_path: string): Promise<unknown> => ({}));
const apiPostFormData = mock(async (_path: string, _body: FormData): Promise<unknown> => ({}));
const openFileWithAuth = mock(async (_path: string): Promise<void> => {});

mock.module(r("../../../utils/apiClient.ts"), () => ({
    apiClient: {
        get: apiGet,
        put: apiPut,
        delete: apiDelete,
        postFormData: apiPostFormData,
    },
}));

mock.module(r("../../../utils/authFile.ts"), () => ({ openFileWithAuth }));

const componentPath = resolve(import.meta.dir, "./ExperimentManual.tsx");
const { default: ExperimentManualView } = await import(`${componentPath}?manual-safety-tests`);

const manual = (manualId: number, fileName: string, isActive: 0 | 1): ExperimentManual => ({
    manual_id: manualId,
    file_name: fileName,
    file_path: `/manuals/${manualId}.pdf`,
    description: `手册 ${manualId}`,
    is_active: isActive,
    uploader_id: 1,
    uploaded_at: "2026-08-03T08:00:00.000Z",
    uploader_name: "管理员",
});

const deferred = <T,>() => {
    let resolvePromise!: (value: T) => void;
    let rejectPromise!: (reason?: unknown) => void;
    const promise = new Promise<T>((resolvePromiseCallback, rejectPromiseCallback) => {
        resolvePromise = resolvePromiseCallback;
        rejectPromise = rejectPromiseCallback;
    });
    return { promise, resolve: resolvePromise, reject: rejectPromise };
};

const renderView = () => render(
    <AntdApp>
        <ExperimentManualView />
    </AntdApp>,
);

describe("admin ExperimentManual request and mutation safety", () => {
    beforeEach(() => {
        apiGet.mockReset();
        apiPut.mockReset();
        apiDelete.mockReset();
        apiPostFormData.mockReset();
        openFileWithAuth.mockReset();
    });

    it("serializes status changes across rows so completion order cannot reverse the choice", async () => {
        const firstPut = deferred<unknown>();
        apiGet
            .mockResolvedValueOnce([manual(2, "手册乙", 0), manual(1, "手册甲", 0)])
            .mockResolvedValueOnce([manual(2, "手册乙", 0), manual(1, "手册甲", 1)]);
        apiPut.mockImplementation(async () => await firstPut.promise);

        const view = renderView();
        const firstSwitch = await view.findByRole("switch", { name: "手册甲 启用状态" });
        const secondSwitch = view.getByRole("switch", { name: "手册乙 启用状态" });

        fireEvent.click(firstSwitch);
        fireEvent.click(secondSwitch);
        expect(apiPut).toHaveBeenCalledTimes(1);
        expect((firstSwitch as HTMLButtonElement).disabled).toBeTrue();
        expect((secondSwitch as HTMLButtonElement).disabled).toBeTrue();

        await act(async () => {
            firstPut.resolve({});
            await firstPut.promise;
        });
        await waitFor(() => expect(apiGet).toHaveBeenCalledTimes(2));
        await waitFor(() => {
            expect((view.getByRole("switch", { name: "手册乙 启用状态" }) as HTMLButtonElement).disabled).toBeFalse();
        });
    });

    it("keeps upload unavailable until the initial authoritative list settles", async () => {
        const initialList = deferred<ExperimentManual[]>();
        apiGet.mockImplementation(async () => await initialList.promise);
        const view = renderView();

        const addButton = view.getByRole("button", { name: /新增/ }) as HTMLButtonElement;
        expect(addButton.disabled).toBeTrue();

        await act(async () => {
            initialList.resolve([]);
            await initialList.promise;
        });
        await waitFor(() => expect(addButton.disabled).toBeFalse());
    });

    it("blocks same-row duplicate PUTs while the first status update is pending", async () => {
        const pendingPut = deferred<unknown>();
        apiGet.mockResolvedValue([manual(1, "手册甲", 0)]);
        apiPut.mockImplementation(async () => await pendingPut.promise);
        const view = renderView();
        const statusSwitch = await view.findByRole("switch", { name: "手册甲 启用状态" });

        fireEvent.click(statusSwitch);
        fireEvent.click(statusSwitch);

        expect(apiPut).toHaveBeenCalledTimes(1);
        expect((statusSwitch as HTMLButtonElement).disabled).toBeTrue();

        await act(async () => {
            pendingPut.resolve({});
            await pendingPut.promise;
        });
        await waitFor(() => expect(apiGet).toHaveBeenCalledTimes(2));
    });

    it("removes stale actionable rows when the post-update refresh fails", async () => {
        apiGet
            .mockResolvedValueOnce([manual(1, "手册甲", 0)])
            .mockRejectedValueOnce(new Error("网络中断"));
        apiPut.mockResolvedValue({});
        const view = renderView();
        const statusSwitch = await view.findByRole("switch", { name: "手册甲 启用状态" });

        fireEvent.click(statusSwitch);

        await waitFor(() => expect(apiGet).toHaveBeenCalledTimes(2));
        await waitFor(() => {
            expect(view.queryByRole("switch", { name: "手册甲 启用状态" })).toBeNull();
        });
    });

    it("gives each switch a manual-specific name and prefixes upload field ids", async () => {
        apiGet.mockResolvedValue([manual(1, "手册甲", 0)]);
        const view = renderView();

        expect(await view.findByRole("switch", { name: "手册甲 启用状态" })).toBeDefined();

        fireEvent.click(view.getByRole("button", { name: /新增/ }));
        const uploadDialog = await view.findByRole("dialog", { name: "新增实验手册" });
        const uploadName = within(uploadDialog).getByLabelText("手册名称") as HTMLInputElement;
        const uploadNotes = within(uploadDialog).getByLabelText("备注") as HTMLTextAreaElement;

        expect(uploadName.id).toBe("experiment-manual-upload_name");
        expect(uploadNotes.id).toBe("experiment-manual-upload_notes");
    });

    it("uses a different form namespace for edit field ids", async () => {
        apiGet.mockResolvedValue([manual(1, "手册甲", 0)]);
        const view = renderView();

        await view.findByRole("switch", { name: "手册甲 启用状态" });
        fireEvent.click(view.getByRole("button", { name: "编辑 手册甲" }));
        const editDialog = await view.findByRole("dialog", { name: "修改实验手册" });
        const editName = within(editDialog).getByLabelText("手册名称") as HTMLInputElement;
        const editNotes = within(editDialog).getByLabelText("备注") as HTMLTextAreaElement;

        expect(editName.id).toBe("experiment-manual-edit_name");
        expect(editNotes.id).toBe("experiment-manual-edit_notes");
        expect(editName.id).not.toBe("experiment-manual-upload_name");
        expect(editNotes.id).not.toBe("experiment-manual-upload_notes");
    });

    it("makes an empty overflowing manual table keyboard reachable only while it overflows", async () => {
        apiGet.mockResolvedValue([]);
        const view = renderView();

        await waitFor(() => expect(apiGet).toHaveBeenCalledTimes(1));
        expect(view.container.querySelectorAll("tbody tr[data-row-key]")).toHaveLength(0);

        const scrollContainer = view.container.querySelector<HTMLElement>(".ant-table-content");
        expect(scrollContainer).not.toBeNull();
        Object.defineProperties(scrollContainer!, {
            clientWidth: { configurable: true, value: 285 },
            scrollWidth: { configurable: true, value: 760 },
        });

        act(() => window.dispatchEvent(new Event("resize")));

        const region = view.getByRole("region", {
            name: "实验手册列表表格，可左右滚动",
        }) as HTMLElement;
        expect(region).toBe(scrollContainer!);
        expect(region.tabIndex).toBe(0);
        region.focus();
        expect(document.activeElement).toBe(region);

        Object.defineProperty(scrollContainer!, "scrollWidth", {
            configurable: true,
            value: 285,
        });
        act(() => window.dispatchEvent(new Event("resize")));

        expect(view.queryByRole("region", {
            name: "实验手册列表表格，可左右滚动",
        })).toBeNull();
        expect(scrollContainer!.hasAttribute("tabindex")).toBeFalse();
    });
});
