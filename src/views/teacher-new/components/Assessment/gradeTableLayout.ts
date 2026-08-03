export type GradeTableColumnKey =
    | 'student'
    | 'username'
    | 'full_name'
    | 'exp_flow_score'
    | 'model_quality'
    | 'knowledge_test'
    | 'report_quality'
    | 'final_score'
    | 'report_status'
    | 'action';

type GradeTableBreakpoint = 'xs' | 'sm' | 'lg';

interface GradeTableColumnLayout {
    width: number;
    responsive?: GradeTableBreakpoint[];
    fixed?: 'right';
}

// At the xs breakpoint the table is intentionally reduced to one compact
// identity column plus the fields required to spot and act on a rejected row.
export const GRADE_TABLE_COLUMN_LAYOUT = {
    student: { width: 88, responsive: ['xs'] },
    username: { width: 120, responsive: ['sm'] },
    full_name: { width: 100, responsive: ['sm'] },
    exp_flow_score: { width: 100, responsive: ['lg'] },
    model_quality: { width: 100, responsive: ['lg'] },
    knowledge_test: { width: 100, responsive: ['lg'] },
    report_quality: { width: 100, responsive: ['lg'] },
    final_score: { width: 88, fixed: 'right' },
    report_status: { width: 88, fixed: 'right' },
    action: { width: 64, fixed: 'right' },
} satisfies Record<GradeTableColumnKey, GradeTableColumnLayout>;

export const GRADE_TABLE_SCROLL_X = 'max-content' as const;

/** Stack dense single-class charts on narrow screens instead of squeezing them side by side. */
export const SINGLE_CLASS_CHART_COLUMN_LAYOUT = {
    xs: 24,
    lg: 12,
} as const;

export const getGradeTableColumnKeysAtBreakpoint = (
    breakpoint: GradeTableBreakpoint,
): GradeTableColumnKey[] => {
    const matchingQueries: GradeTableBreakpoint[] = breakpoint === 'lg'
        ? ['sm', 'lg']
        : [breakpoint];

    return (Object.entries(GRADE_TABLE_COLUMN_LAYOUT) as Array<[
        GradeTableColumnKey,
        GradeTableColumnLayout,
    ]>)
        .filter(([, layout]) => (
            !layout.responsive
            || layout.responsive.some((query) => matchingQueries.includes(query))
        ))
        .map(([key]) => key);
};
