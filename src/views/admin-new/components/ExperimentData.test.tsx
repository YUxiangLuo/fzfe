/// <reference lib="dom" />
/// <reference types="bun-types" />

import { App as AntdApp, ConfigProvider } from "antd";
import zhCN from 'antd/locale/zh_CN';
import { act, fireEvent, render, waitFor, within } from "@testing-library/react";
import { beforeEach, describe, expect, it, mock } from "bun:test";
import { resolve } from "node:path";
import type { ExperimentData } from "../types";

const r = (relativePath: string) => resolve(import.meta.dir, relativePath);
const apiGet = mock(async (_path: string): Promise<ExperimentData[]> => []);
const apiPostFormData = mock(async (
    _path: string,
    _body: FormData,
    _options?: { timeoutMs?: number },
): Promise<ExperimentData> => dataset);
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
const {
    DATASET_UPLOAD_TIMEOUT_MS,
    default: ExperimentDataView,
    getDatasetUploadErrorMessage,
} = await import(`${componentPath}?dataset-contract-tests`);

const dataset: ExperimentData = {
    dataset_id: 7,
    data_name: "课堂销量数据",
    file_path: "/datasets/class-sales.csv",
    description: "测试数据",
    uploaded_at: "2026-08-03T08:00:00.000Z",
};

const renderView = () => render(
    <ConfigProvider locale={zhCN}>
    <AntdApp>
        <ExperimentDataView />
    </AntdApp>
    </ConfigProvider>,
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

    it("keeps a failed initial load distinct from an empty list and retries successfully", async () => {
        apiGet.mockRejectedValueOnce(new Error('网络不可用'));
        const view = renderView();
        expect(await view.findByText('数据集加载失败')).toBeTruthy();
        expect(view.getByText('数据集尚未加载，请重试')).toBeTruthy();
        expect(view.queryByText('暂无数据')).toBeNull();
        fireEvent.click(view.getByRole('button', { name: '重新加载' }));
        expect(await view.findByText(dataset.data_name)).toBeTruthy();
        expect(view.queryByText('数据集加载失败')).toBeNull();
    });

    it("retains previous rows on refresh failure and clears the error for a real empty response", async () => {
        const view = renderView();
        await view.findByText(dataset.data_name);
        apiGet.mockRejectedValueOnce(new Error('刷新连接失败'));
        fireEvent.click(view.getByRole('button', { name: '刷新列表' }));
        expect(await view.findByText('数据集加载失败')).toBeTruthy();
        expect(view.getByText(dataset.data_name)).toBeTruthy();
        expect(view.getByText(/下方保留上次加载的数据/)).toBeTruthy();
        apiGet.mockResolvedValueOnce([]);
        fireEvent.click(view.getByRole('button', { name: '重新加载' }));
        await waitFor(() => expect(view.queryByText('数据集加载失败')).toBeNull());
        expect(view.queryByText(dataset.data_name)).toBeNull();
        expect(view.getByText('暂无数据', { selector: 'div' })).toBeTruthy();
    }, 20_000);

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
        expect(within(uploadDialog).getByText(/整个CSV最多100,000条数据记录/))
            .toBeTruthy();
        expect(within(uploadDialog).getByText(/最多1,000个行业\/公司\/产品组合，每个组合最多10,000条/))
            .toBeTruthy();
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

    it("shows actionable dataset errors without an HTTP status prefix", () => {
        const detailedError = Object.assign(
            new Error("HTTP 400 Bad Request - 数据格式错误"),
            { payload: { error: "数据格式错误", message: "产品 A 第 12 行销售数量无效" } },
        );
        expect(getDatasetUploadErrorMessage(detailedError))
            .toBe("产品 A 第 12 行销售数量无效");

        const missingHeaderError = Object.assign(
            new Error("HTTP 400 Bad Request - 文件格式错误"),
            { payload: { error: "文件格式错误", missing_headers: ["月份", "销售数量"] } },
        );
        expect(getDatasetUploadErrorMessage(missingHeaderError))
            .toBe("缺少必需列：月份、销售数量");
        expect(getDatasetUploadErrorMessage(new Error(
            "HTTP 400 Bad Request - CSV 数据行数不能超过 100000",
        ))).toBe("CSV 数据行数不能超过 100000");
    });

    it("uses a bounded two-minute budget for large dataset uploads", () => {
        expect(DATASET_UPLOAD_TIMEOUT_MS).toBe(120_000);
    });

});
