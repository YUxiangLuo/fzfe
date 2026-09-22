import { describe, expect, it } from "bun:test";
import type { StudentGradeOverview } from "../types";
import {
  buildGradeScoreDistribution,
  calculateSingleClassGradeStats,
  formatOfficialGradeScore,
  formatClassNameAxisLabel,
  getClassNameAxisWidth,
  getOfficialGradeScore,
  isGradeOverviewRowExpandable,
} from "./gradeOverview";
import {
  getEvaluationBadge,
  GRADED_SCORE_LEVELS,
  REPORT_STATUS_COLORS,
  SCORE_COLORS,
} from "./gradeStatus";

const grade = (
  finalScore: number | null,
  reportStatus: StudentGradeOverview["report_status"],
): StudentGradeOverview => ({
  student_id: 1,
  username: "student",
  full_name: "测试学生",
  experiment_id: 1,
  experiment_status: "Completed",
  report_status: reportStatus,
  final_score: finalScore,
  exp_flow_score: finalScore,
  knowledge_test: finalScore,
  model_quality: finalScore,
  report_quality: finalScore,
} as StudentGradeOverview);

const contrastAgainstWhite = (hexColor: string): number => {
  const channels = hexColor
    .slice(1)
    .match(/.{2}/g)
    ?.map((channel) => parseInt(channel, 16) / 255)
    .map((channel) => (
      channel <= 0.04045
        ? channel / 12.92
        : ((channel + 0.055) / 1.055) ** 2.4
    ));
  if (!channels || channels.length !== 3) throw new Error(`Invalid color: ${hexColor}`);
  const [red = 0, green = 0, blue = 0] = channels;
  const luminance = (0.2126 * red) + (0.7152 * green) + (0.0722 * blue);
  return 1.05 / (luminance + 0.05);
};

describe("teacher grade overview rules", () => {
  it("exposes official scores only for graded reports", () => {
    const rejected = grade(88.5, "rejected");
    expect(getOfficialGradeScore(rejected.final_score, rejected)).toBeNull();
    expect(formatOfficialGradeScore(rejected.final_score, rejected)).toBe("—");
    expect(getOfficialGradeScore(88.5, grade(88.5, "submitted"))).toBeNull();
    expect(getOfficialGradeScore(88.5, grade(88.5, "redo_in_progress"))).toBeNull();
    expect(getOfficialGradeScore(0, grade(0, "graded"))).toBe(0);
    expect(formatOfficialGradeScore(0, grade(0, "graded"))).toBe("0.00");
  });

  it("preserves hundredths on both sides of every grade boundary", () => {
    for (const [score, text] of [
      [59.99, "59.99"], [60, "60.00"], [69.99, "69.99"], [70, "70.00"],
      [79.99, "79.99"], [80, "80.00"], [89.99, "89.99"], [90, "90.00"], [100, "100.00"],
    ] as const) {
      expect(formatOfficialGradeScore(score, grade(score, "graded"))).toBe(text);
    }
  });

  it("expands rows with either grading data or an explicit report state", () => {
    expect(isGradeOverviewRowExpandable(grade(null, null))).toBeFalse();
    expect(isGradeOverviewRowExpandable(grade(null, "submitted"))).toBeTrue();
    expect(isGradeOverviewRowExpandable(grade(0, null))).toBeTrue();
  });

  it("calculates statistics from graded reports only while retaining zero scores", () => {
    const rows = [
      grade(0, "graded"),
      grade(80, "graded"),
      grade(99, "rejected"),
      grade(null, "submitted"),
    ];

    expect(calculateSingleClassGradeStats(rows)).toEqual({
      total: 4,
      graded: 2,
      avgScore: 40,
      maxScore: 80,
      minScore: 0,
    });
  });

  it("keeps empty score statistics distinct from a real zero grade", () => {
    expect(calculateSingleClassGradeStats([
      grade(99, "rejected"),
      grade(null, "submitted"),
    ])).toEqual({
      total: 2,
      graded: 0,
      avgScore: null,
      maxScore: null,
      minScore: null,
    });
  });

  it("places exact boundary scores in the official five buckets", () => {
    const rows = [
      grade(100, "graded"),
      grade(90, "graded"),
      grade(89.99, "graded"),
      grade(80, "graded"),
      grade(79.99, "graded"),
      grade(70, "graded"),
      grade(69.99, "graded"),
      grade(60, "graded"),
      grade(59.99, "graded"),
      grade(95, "rejected"),
    ];

    expect(buildGradeScoreDistribution(rows)).toEqual({
      excellent: 2,
      good: 2,
      average: 2,
      pass: 2,
      fail: 1,
    });
  });

  it("reserves enough chart axis space for mixed Chinese class names", () => {
    const className = "E2E教师多班级-高分班";

    expect(formatClassNameAxisLabel(className)).toBe(className);
    expect(getClassNameAxisWidth([className])).toBeGreaterThan(80);
    expect(getClassNameAxisWidth(["A班"])).toBe(80);
  });

  it("bounds very long chart labels and keeps an explicit ellipsis", () => {
    const longName = "超长班级名称用于验证全部班级平均分对比图不会挤占整个绘图区";
    const formatted = formatClassNameAxisLabel(longName);

    expect(Array.from(formatted)).toHaveLength(18);
    expect(formatted.endsWith("…")).toBeTrue();
    expect(getClassNameAxisWidth([longName])).toBeLessThanOrEqual(232);
  });

  it("ellipsizes labels to an explicit desktop chart axis width", () => {
    const longName = "超长班级名称用于验证全部班级平均分对比图不会挤占整个绘图区";
    const formatted = formatClassNameAxisLabel(longName, 96);

    expect(formatted.startsWith("超长班级")).toBeTrue();
    expect(formatted.endsWith("…")).toBeTrue();
    expect(Array.from(formatted).length).toBeLessThan(18);
  });

  it("keeps report statuses and score bands on the canonical color palette", () => {
    expect(getEvaluationBadge(grade(null, "submitted")).color)
      .toBe(REPORT_STATUS_COLORS.submitted);
    expect(getEvaluationBadge(grade(null, "graded")).color)
      .toBe(REPORT_STATUS_COLORS.graded);
    expect(getEvaluationBadge(grade(null, "rejected")).color)
      .toBe(REPORT_STATUS_COLORS.rejected);
    expect(getEvaluationBadge(grade(null, "redo_in_progress"))).toEqual({
      text: "重做中",
      color: REPORT_STATUS_COLORS.redoInProgress,
    });
    expect(REPORT_STATUS_COLORS.redoInProgress).toBe("#874d00");
    expect(REPORT_STATUS_COLORS.notSubmitted).toBe("#595959");
    // Recharts applies the series color to both the SVG mark and legend text,
    // so the neutral status must satisfy the stricter text threshold as well.
    expect(contrastAgainstWhite(REPORT_STATUS_COLORS.notSubmitted)).toBeGreaterThanOrEqual(4.5);
    expect(Object.entries(REPORT_STATUS_COLORS)
      .filter(([status]) => status !== "notSubmitted")
      .map(([, color]) => color))
      .not.toContain(REPORT_STATUS_COLORS.notSubmitted);

    expect(Object.fromEntries(
      GRADED_SCORE_LEVELS.map((level) => [level, SCORE_COLORS[level].color]),
    )).toEqual({
      excellent: "#237804",
      good: "#0958d9",
      average: "#006d75",
      pass: "#874d00",
      fail: "#a8071a",
    });
  });
});
