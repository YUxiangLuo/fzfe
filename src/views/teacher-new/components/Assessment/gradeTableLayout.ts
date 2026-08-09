export type GradeTableColumnKey =
    | 'username'
    | 'full_name'
    | 'exp_flow_score'
    | 'model_quality'
    | 'knowledge_test'
    | 'report_quality'
    | 'final_score'
    | 'report_status'
    | 'action';

interface GradeTableColumnLayout {
    width: number;
    fixed?: 'right';
}

/** Fixed desktop column layout; every grade dimension is always rendered. */
export const GRADE_TABLE_COLUMN_LAYOUT = {
    username: { width: 120 },
    full_name: { width: 100 },
    exp_flow_score: { width: 100 },
    model_quality: { width: 100 },
    knowledge_test: { width: 100 },
    report_quality: { width: 100 },
    final_score: { width: 88, fixed: 'right' },
    report_status: { width: 88, fixed: 'right' },
    action: { width: 64, fixed: 'right' },
} satisfies Record<GradeTableColumnKey, GradeTableColumnLayout>;

export const GRADE_TABLE_SCROLL_X = 'max-content' as const;
export const SINGLE_CLASS_CHART_COLUMN_SPAN = 12;

export const GRADE_TABLE_COLUMN_KEYS = Object.keys(
    GRADE_TABLE_COLUMN_LAYOUT,
) as GradeTableColumnKey[];
