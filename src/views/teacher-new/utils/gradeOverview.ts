import type { StudentGradeOverview } from "../types";
import { getScoreLevel } from "./gradeStatus";

export type ScoreDistribution = {
  excellent: number;
  good: number;
  average: number;
  pass: number;
  fail: number;
};

const MIN_CLASS_NAME_AXIS_WIDTH = 80;
const MAX_CLASS_NAME_AXIS_WIDTH = 232;
const CLASS_NAME_AXIS_HORIZONTAL_PADDING = 16;

const getClassNameCharacterWidth = (character: string): number => {
  const codePoint = character.codePointAt(0) ?? 0;
  return codePoint > 0xff ? 12 : 7;
};

const estimateClassNameLabelWidth = (label: string): number => Array.from(label)
  .reduce((width, character) => width + getClassNameCharacterWidth(character), 0);

export const formatClassNameAxisLabel = (
  label: string,
  availableTextWidth = MAX_CLASS_NAME_AXIS_WIDTH - CLASS_NAME_AXIS_HORIZONTAL_PADDING,
): string => {
  const characters = Array.from(label);
  const boundedTextWidth = Math.max(
    getClassNameCharacterWidth("…"),
    Math.floor(availableTextWidth),
  );
  if (estimateClassNameLabelWidth(label) <= boundedTextWidth) {
    return label;
  }

  const ellipsisWidth = getClassNameCharacterWidth("…");
  const visibleCharacters: string[] = [];
  let visibleWidth = 0;
  for (const character of characters) {
    const characterWidth = getClassNameCharacterWidth(character);
    if (visibleWidth + characterWidth + ellipsisWidth > boundedTextWidth) break;
    visibleCharacters.push(character);
    visibleWidth += characterWidth;
  }

  return `${visibleCharacters.join("")}…`;
};

export const getClassNameAxisWidth = (labels: readonly string[]): number => {
  const widestLabel = labels
    .map((label) => formatClassNameAxisLabel(label))
    .reduce((widest, label) => {
      const estimatedWidth = estimateClassNameLabelWidth(label);
      return Math.max(widest, estimatedWidth);
    }, 0);

  return Math.min(
    MAX_CLASS_NAME_AXIS_WIDTH,
    Math.max(
      MIN_CLASS_NAME_AXIS_WIDTH,
      Math.ceil(widestLabel + CLASS_NAME_AXIS_HORIZONTAL_PADDING),
    ),
  );
};

export const getOfficialGradeScore = (
  score: number | null,
  record: Pick<StudentGradeOverview, "report_status">,
): number | null => record.report_status === "graded" ? score : null;

export const formatGradeScore = (score: number | null): string =>
  score === null ? "—" : score.toFixed(2);

export const formatOfficialGradeScore = (
  score: number | null,
  record: Pick<StudentGradeOverview, "report_status">,
): string => formatGradeScore(getOfficialGradeScore(score, record));

export const isGradeOverviewRowExpandable = (
  record: Pick<StudentGradeOverview, "final_score" | "report_status">,
): boolean => record.final_score !== null || record.report_status !== null;

export const getGradedGradeRows = (
  grades: StudentGradeOverview[],
): StudentGradeOverview[] => grades.filter(
  (grade) => grade.report_status === "graded" && grade.final_score !== null,
);

export const calculateSingleClassGradeStats = (grades: StudentGradeOverview[]) => {
  const scores = getGradedGradeRows(grades)
    .map((grade) => grade.final_score as number);

  return {
    total: grades.length,
    graded: scores.length,
    avgScore: scores.length > 0
      ? scores.reduce((sum, score) => sum + score, 0) / scores.length
      : null,
    maxScore: scores.length > 0 ? Math.max(...scores) : null,
    minScore: scores.length > 0 ? Math.min(...scores) : null,
  };
};

export const buildGradeScoreDistribution = (
  grades: StudentGradeOverview[],
): ScoreDistribution => {
  const distribution: ScoreDistribution = {
    excellent: 0,
    good: 0,
    average: 0,
    pass: 0,
    fail: 0,
  };

  for (const grade of getGradedGradeRows(grades)) {
    const level = getScoreLevel(grade.final_score);
    if (level !== "none") distribution[level] += 1;
  }

  return distribution;
};
