/// <reference lib="dom" />
/// <reference types="bun-types" />

import { App as AntdApp } from "antd";
import { act, fireEvent, render, waitFor, within } from "@testing-library/react";
import { beforeEach, describe, expect, it, mock } from "bun:test";
import { resolve } from "node:path";
import type { AcademicTerm, Class } from "../types";

const r = (relativePath: string) => resolve(import.meta.dir, relativePath);
const apiGet = mock(async (_path: string): Promise<unknown> => []);

mock.module(r("../../../utils/apiClient.ts"), () => ({
    apiClient: { get: apiGet },
}));

const componentPath = resolve(import.meta.dir, "./ClassManagement.tsx");
const { default: ClassManagement } = await import(`${componentPath}?class-accessibility-tests`);

const term: AcademicTerm = {
    term_id: 1,
    academic_year: "2025-2026",
    semester: 2,
    term_label: "2025-2026 第2学期",
    is_active: true,
    created_at: "2026-01-01T00:00:00.000Z",
};

const classInfo: Class = {
    class_id: 1,
    class_name: "移动端验证班",
    class_code: "MOBILE-1",
    term_id: 1,
    academic_year: "2025-2026",
    semester: 2,
    term_label: "2025-2026 第2学期",
    is_current_term: true,
    teacher_id: 2,
    teacher_name: "测试教师",
};

const secondClass: Class = {
    ...classInfo,
    class_id: 2,
    class_name: "逆序响应二班",
    class_code: "RACE-2",
};

describe("admin ClassManagement accessibility contracts", () => {
    beforeEach(() => {
        apiGet.mockReset();
        apiGet.mockImplementation(async (path: string) => {
            if (path === "/academic-terms") return [term];
            if (path === "/classes") return [classInfo];
            if (path === "/classes/1") {
                return {
                    ...classInfo,
                    students: [{ user_id: 3, username: "S001", full_name: "学生一", email: "s1@example.com" }],
                    assistants: [],
                };
            }
            return [];
        });
    });

    it("identifies each details action and makes the horizontal student table keyboard reachable", async () => {
        const view = render(
            <AntdApp>
                <ClassManagement />
            </AntdApp>,
        );

        const detailsButton = await view.findByRole("button", {
            name: "查看班级详情：移动端验证班（MOBILE-1）",
        });
        fireEvent.click(detailsButton);
        await waitFor(() => expect(apiGet).toHaveBeenCalledWith("/classes/1"));

        const dialog = await view.findByRole("dialog");
        expect(within(dialog).getByText("班级详情 - 移动端验证班")).toBeDefined();
        const scrollRegion = within(dialog).getByRole("region", {
            name: "学生列表表格，可左右滚动",
        });
        expect(scrollRegion.getAttribute("tabindex")).toBe("0");
        expect(scrollRegion.style.overflowX).toBe("auto");
    });

    it("keeps the last requested class details when responses arrive out of order", async () => {
        let resolveFirst!: (value: Class) => void;
        let resolveSecond!: (value: Class) => void;
        const firstDetails = new Promise<Class>((resolve) => { resolveFirst = resolve; });
        const secondDetails = new Promise<Class>((resolve) => { resolveSecond = resolve; });
        apiGet.mockImplementation(async (path: string) => {
            if (path === "/academic-terms") return [term];
            if (path === "/classes") return [classInfo, secondClass];
            if (path === "/classes/1") return firstDetails;
            if (path === "/classes/2") return secondDetails;
            return [];
        });

        const view = render(
            <AntdApp>
                <ClassManagement />
            </AntdApp>,
        );

        fireEvent.click(await view.findByRole("button", {
            name: "查看班级详情：移动端验证班（MOBILE-1）",
        }));
        fireEvent.click(await view.findByRole("button", {
            name: "查看班级详情：逆序响应二班（RACE-2）",
        }));

        await act(async () => {
            resolveSecond({ ...secondClass, students: [], assistants: [] });
            await secondDetails;
        });
        expect(await view.findByText("班级详情 - 逆序响应二班")).toBeDefined();

        await act(async () => {
            resolveFirst({ ...classInfo, students: [], assistants: [] });
            await firstDetails;
        });
        expect(view.getByText("班级详情 - 逆序响应二班")).toBeDefined();
        expect(view.queryByText("班级详情 - 移动端验证班")).toBeNull();
    });
});
