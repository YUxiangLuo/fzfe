import { describe, expect, test } from "bun:test";
import {
    buildManualDeletionWarning,
    buildUserDeletionWarning,
    DATASET_DELETION_WARNING,
} from "./deletionWarnings";

describe("admin destructive-action warnings", () => {
    test("describes every affected record type in a mixed user deletion", () => {
        const warning = buildUserDeletionWarning(["Teacher", "Student", "Assistant"]);
        expect(warning).toContain("教师名下的班级");
        expect(warning).toContain("学生的实验、报告和成绩");
        expect(warning).toContain("助教的全部班级分配");
    });

    test("warns when deleting the active student manual", () => {
        expect(buildManualDeletionWarning(true)).toContain("学生端将暂时没有可用手册");
        expect(buildManualDeletionWarning(false)).not.toContain("学生端将暂时没有可用手册");
    });

    test("warns that dataset deletion affects student workflows", () => {
        expect(DATASET_DELETION_WARNING).toContain("正在进行的实验可能无法继续");
    });
});
