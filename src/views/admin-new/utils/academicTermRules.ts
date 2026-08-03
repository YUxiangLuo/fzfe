import type { AcademicTerm } from "../types";

type DeletableAcademicTerm = Pick<AcademicTerm, "is_active" | "class_count">;

export const formatAcademicTermClassCount = (classCount: number | undefined): number | "-" => (
  typeof classCount === "number" && Number.isFinite(classCount) && classCount >= 0
    ? classCount
    : "-"
);

export const getAcademicTermDeleteDisabledReason = (
  term: DeletableAcademicTerm,
): string | undefined => {
  if (term.is_active) return "当前学期不能删除";

  const classCount = term.class_count;
  if (typeof classCount !== "number" || !Number.isFinite(classCount) || classCount < 0) {
    return "该学期的班级数未知，请刷新列表后重试";
  }
  return classCount > 0
    ? `该学期已有 ${classCount} 个班级，不能删除`
    : undefined;
};
