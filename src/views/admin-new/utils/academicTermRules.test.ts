import { describe, expect, it } from "bun:test";
import {
  formatAcademicTermClassCount,
  getAcademicTermDeleteDisabledReason,
} from "./academicTermRules";

describe("getAcademicTermDeleteDisabledReason", () => {
  it("always protects the current term, even when it has no classes", () => {
    expect(getAcademicTermDeleteDisabledReason({ is_active: true, class_count: 0 }))
      .toBe("当前学期不能删除");
  });

  it("explains how many classes keep a historical term in use", () => {
    expect(getAcademicTermDeleteDisabledReason({ is_active: false, class_count: 3 }))
      .toBe("该学期已有 3 个班级，不能删除");
  });

  it("fails closed when the class count is absent or invalid", () => {
    expect(getAcademicTermDeleteDisabledReason({ is_active: false }))
      .toBe("该学期的班级数未知，请刷新列表后重试");
    expect(getAcademicTermDeleteDisabledReason({ is_active: false, class_count: Number.NaN }))
      .toBe("该学期的班级数未知，请刷新列表后重试");
    expect(getAcademicTermDeleteDisabledReason({ is_active: false, class_count: -1 }))
      .toBe("该学期的班级数未知，请刷新列表后重试");
  });

  it("allows a historical term only when the server explicitly reports zero classes", () => {
    expect(getAcademicTermDeleteDisabledReason({ is_active: false, class_count: 0 })).toBeUndefined();
  });
});

describe("formatAcademicTermClassCount", () => {
  it("shows only an explicit valid count and never renders unknown as zero", () => {
    expect(formatAcademicTermClassCount(0)).toBe(0);
    expect(formatAcademicTermClassCount(3)).toBe(3);
    expect(formatAcademicTermClassCount(undefined)).toBe("-");
    expect(formatAcademicTermClassCount(Number.NaN)).toBe("-");
    expect(formatAcademicTermClassCount(-1)).toBe("-");
  });
});
