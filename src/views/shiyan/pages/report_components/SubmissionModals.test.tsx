/// <reference types="bun-types" />
/// <reference lib="dom" />

import { describe, expect, it, mock } from "bun:test";
import { fireEvent, render, within } from "@testing-library/react";
import {
  CompletionModal,
  ReportPreviewModal,
  ValidationErrorModal,
} from "./SubmissionModals";

describe("ReportPreviewModal", () => {
  it("renders generated markdown as a readable report preview", () => {
    const view = render(
      <ReportPreviewModal
        markdown={`# 张三的实验报告\n\n## 报告信息\n\n- **学生姓名**: 张三\n\n| 指标 | 值 |\n|---|---|\n| RMSE | 1.2345 |`}
        isSubmitting={false}
        submitError={null}
        onClose={mock(() => {})}
        onConfirm={mock(() => {})}
      />,
    );

    expect(view.getByRole("heading", { name: "报告预览" })).not.toBeNull();
    expect(view.getByRole("region", { name: "报告预览内容" }).tabIndex).toBe(0);
    expect(view.getByRole("heading", { name: "张三的实验报告" })).not.toBeNull();
    expect(view.getByRole("columnheader", { name: "指标" })).not.toBeNull();
    expect(view.getByRole("cell", { name: "1.2345" })).not.toBeNull();
  });

  it("hides the appendix page-break marker while rendering appendix content", () => {
    const view = render(
      <ReportPreviewModal
        markdown={`## 六、知识测验答题记录

暂无答题记录

<div class="report-appendix-break"></div>

## 附录：原始销量明细

### A.1 训练集完整明细
| 月份 | 销量 |
|---|---|
| 2024-01 | 100 |`}
        isSubmitting={false}
        submitError={null}
        onClose={mock(() => {})}
        onConfirm={mock(() => {})}
      />,
    );

    expect(view.queryByText(/report-appendix-break/)).toBeNull();
    expect(view.getByRole("heading", { name: "附录：原始销量明细" })).not.toBeNull();
    expect(view.getByRole("heading", { name: "A.1 训练集完整明细" })).not.toBeNull();
    expect(view.getByRole("cell", { name: "2024-01" })).not.toBeNull();
    expect(view.getByRole("cell", { name: "100" })).not.toBeNull();
  });

  it("keeps escaped table pipes inside quiz detail cells and wraps long columns", () => {
    const view = render(
      <ReportPreviewModal
        markdown={`## 六、知识测验答题记录

| 序号 | 题目 | 题型 | 学生答案 | 正确答案 | 结果 |
|------|------|------|----------|----------|------|
| 1 | RMSE \\| MAE<br>哪个越小越好？ | 单选题 | A. 越大越好 | B. 越小\\|越好 | 错误 |`}
        isSubmitting={false}
        submitError={null}
        onClose={mock(() => {})}
        onConfirm={mock(() => {})}
      />,
    );

    const questionCell = view.getByRole("cell", { name: /RMSE \| MAE/ });
    expect(questionCell).not.toBeNull();
    expect(questionCell.textContent).toContain("哪个越小越好？");
    expect(view.getByRole("cell", { name: "B. 越小|越好" })).not.toBeNull();

    const quizRow = questionCell.closest("tr");
    expect(quizRow).not.toBeNull();
    expect(within(quizRow!).getAllByRole("cell")).toHaveLength(6);
    expect(questionCell.className).toContain("whitespace-normal");
  });

  it("renders fenced observability JSON as a code block without literal fences", () => {
    const view = render(
      <ReportPreviewModal
        markdown={`#### LSTM\n\n\`\`\`json\n{\n  "training_regime": "standard"\n}\n\`\`\``}
        isSubmitting={false}
        submitError={null}
        onClose={mock(() => {})}
        onConfirm={mock(() => {})}
      />,
    );

    const code = view.container.querySelector("pre code");
    expect(code).not.toBeNull();
    expect(code?.parentElement?.getAttribute("role")).toBe("region");
    expect(code?.parentElement?.getAttribute("aria-label")).toBe("JSON代码块 1");
    expect(code?.parentElement?.tabIndex).toBe(0);
    expect(code?.getAttribute("data-language")).toBe("json");
    expect(code?.textContent).toContain('"training_regime": "standard"');
    expect(view.container.textContent).not.toContain("```json");
    expect(view.container.textContent).not.toContain("```");
  });

  it("requires explicit confirmation before submitting", () => {
    const onClose = mock(() => {});
    const onConfirm = mock(() => {});

    const view = render(
      <ReportPreviewModal
        markdown="# 实验报告"
        isSubmitting={false}
        submitError={null}
        onClose={onClose}
        onConfirm={onConfirm}
      />,
    );

    fireEvent.click(view.getByRole("button", { name: "返回修改" }));
    expect(onClose).toHaveBeenCalledTimes(1);
    expect(onConfirm).toHaveBeenCalledTimes(0);

    fireEvent.click(view.getByRole("button", { name: "确认无误，提交报告" }));
    expect(onConfirm).toHaveBeenCalledTimes(1);
  });

  it("announces submission failures and closes with Escape when idle", () => {
    const onClose = mock(() => {});
    const view = render(
      <ReportPreviewModal
        markdown="# 实验报告"
        isSubmitting={false}
        submitError="报告提交失败，请重试"
        onClose={onClose}
        onConfirm={mock(() => {})}
      />,
    );

    expect(view.getByRole("alert").textContent).toContain("报告提交失败");
    expect(document.activeElement).toBe(view.getByRole("button", { name: "关闭预览" }));
    fireEvent.keyDown(document, { key: "Escape" });
    expect(onClose).toHaveBeenCalledTimes(1);
  });
});

describe("report status modals", () => {
  it("announces validation failures as a named modal alert dialog", () => {
    const view = render(<ValidationErrorModal onClose={mock(() => {})} />);

    const dialog = view.getByRole("alertdialog", { name: "内容不完整" });
    expect(dialog.getAttribute("aria-modal")).toBe("true");
    expect(dialog.getAttribute("aria-describedby")).toBe("validation-error-description");
    expect(document.activeElement).toBe(view.getByRole("button", { name: "返回修改" }));
  });

  it("announces successful completion as a named modal dialog", () => {
    const view = render(
      <CompletionModal countdown={10} onLogout={mock(() => {})} />,
    );

    const dialog = view.getByRole("dialog", { name: "恭喜！实验完成" });
    expect(dialog.getAttribute("aria-modal")).toBe("true");
    expect(dialog.getAttribute("aria-describedby")).toBe("completion-modal-description");
  });
});
