/// <reference lib="dom" />
/// <reference types="bun-types" />

import { App as AntdApp } from "antd";
import { act, fireEvent, render, waitFor, within } from "@testing-library/react";
import { beforeEach, describe, expect, it, mock } from "bun:test";
import { resolve } from "node:path";
import type { ExperimentData } from "../types";

const r = (relativePath: string) => resolve(import.meta.dir, relativePath);
const apiGet = mock(async (_path: string): Promise<ExperimentData[]> => []);
const apiPostFormData = mock(async (_path: string, _body: FormData): Promise<ExperimentData> => dataset);
const downloadFileWithAuth = mock(async (_path: string, _filename?: string): Promise<void> => {});

mock.module(r("../../../utils/apiClient.ts"), () => ({
    apiClient: {
        get: apiGet,
        postFormData: apiPostFormData,
        put: mock(async () => ({})),
        delete: mock(async () => ({})),
    },
}));

mock.module(r("../../../utils/authFile.ts"), () => ({ downloadFileWithAuth }));

const componentPath = resolve(import.meta.dir, "./ExperimentData.tsx");
const { default: ExperimentDataView } = await import(`${componentPath}?dataset-contract-tests`);

const dataset: ExperimentData = {
    dataset_id: 7,
    data_name: "课堂销量数据",
    file_path: "/datasets/class-sales.csv",
    description: "测试数据",
    uploaded_at: "2026-08-03T08:00:00.000Z",
};

const renderView = () => render(
    <AntdApp>
        <ExperimentDataView />
    </AntdApp>,
);

describe("admin ExperimentData download and form contracts", () => {
    beforeEach(() => {
        apiGet.mockReset();
        apiGet.mockResolvedValue([dataset]);
        apiPostFormData.mockReset();
        apiPostFormData.mockResolvedValue(dataset);
        downloadFileWithAuth.mockReset();
        downloadFileWithAuth.mockResolvedValue(undefined);
    });

    it("downloads the authenticated dataset instead of opening it in a new tab", async () => {
        const view = renderView();

        fireEvent.click(await view.findByRole("button", { name: "Download 课堂销量数据" }));

        await waitFor(() => {
            expect(downloadFileWithAuth).toHaveBeenCalledWith(
                "/datasets/class-sales.csv",
                "课堂销量数据.csv",
            );
        });
    });

    it("prefixes upload field ids with the upload form namespace", async () => {
        const view = renderView();

        await waitFor(() => {
            const addButton = view.getByRole("button", { name: /新增数据/ }) as HTMLButtonElement;
            expect(addButton.disabled).toBeFalse();
        });
        fireEvent.click(view.getByRole("button", { name: /新增数据/ }));
        const uploadDialog = await view.findByRole("dialog", { name: "新增实验数据" });
        expect((within(uploadDialog).getByLabelText("数据集名称") as HTMLInputElement).id)
            .toBe("admin_dataset_upload_name");
        expect((within(uploadDialog).getByLabelText("备注") as HTMLTextAreaElement).id)
            .toBe("admin_dataset_upload_notes");
    });

    it("uses a separate namespace for edit field ids", async () => {
        const view = renderView();
        fireEvent.click(await view.findByRole("button", { name: "Edit 课堂销量数据" }));
        const editDialog = await view.findByRole("dialog", { name: "修改实验数据" });
        expect((within(editDialog).getByLabelText("数据集名称") as HTMLInputElement).id)
            .toBe("admin_dataset_edit_name");
        expect((within(editDialog).getByLabelText("备注") as HTMLTextAreaElement).id)
            .toBe("admin_dataset_edit_notes");
    });

    it("does not allow an upload to race the initial authoritative list request", async () => {
        let resolveInitialList!: (value: ExperimentData[]) => void;
        const initialList = new Promise<ExperimentData[]>((resolvePromise) => {
            resolveInitialList = resolvePromise;
        });
        apiGet.mockReturnValueOnce(initialList);
        const view = renderView();

        const addButton = view.getByRole("button", { name: /新增数据/ }) as HTMLButtonElement;
        expect(addButton.disabled).toBeTrue();
        fireEvent.click(addButton);
        expect(view.queryByRole("dialog", { name: "新增实验数据" })).toBeNull();

        await act(async () => {
            resolveInitialList([dataset]);
            await initialList;
        });
        await waitFor(() => expect(addButton.disabled).toBeFalse());
    });
});
