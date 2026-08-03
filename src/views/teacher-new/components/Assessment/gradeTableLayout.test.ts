/// <reference types="bun-types" />

import { describe, expect, it } from 'bun:test';
import {
    GRADE_TABLE_COLUMN_LAYOUT,
    GRADE_TABLE_SCROLL_X,
    getGradeTableColumnKeysAtBreakpoint,
    SINGLE_CLASS_CHART_COLUMN_LAYOUT,
} from './gradeTableLayout';

describe('grade table responsive layout', () => {
    it('keeps the compact identity, final score, report status, and action visible on xs screens', () => {
        const visibleKeys = getGradeTableColumnKeysAtBreakpoint('xs');

        expect(visibleKeys).toEqual([
            'student',
            'final_score',
            'report_status',
            'action',
        ]);
        expect(visibleKeys).not.toContain('exp_flow_score');
        expect(visibleKeys).not.toContain('report_quality');

        const visibleWidth = visibleKeys.reduce(
            (total, key) => total + GRADE_TABLE_COLUMN_LAYOUT[key].width,
            0,
        );
        expect(visibleWidth).toBeLessThanOrEqual(328);
    });

    it('pins the decision fields while sizing the active column set instead of forcing a 1000px table', () => {
        expect(GRADE_TABLE_COLUMN_LAYOUT.final_score.fixed).toBe('right');
        expect(GRADE_TABLE_COLUMN_LAYOUT.report_status.fixed).toBe('right');
        expect(GRADE_TABLE_COLUMN_LAYOUT.action.fixed).toBe('right');
        expect(GRADE_TABLE_SCROLL_X).toBe('max-content');
    });

    it('restores identity and scoring dimensions at their wider breakpoints', () => {
        expect(getGradeTableColumnKeysAtBreakpoint('sm')).toEqual([
            'username',
            'full_name',
            'final_score',
            'report_status',
            'action',
        ]);
        expect(getGradeTableColumnKeysAtBreakpoint('lg')).toContain('report_quality');
        expect(getGradeTableColumnKeysAtBreakpoint('lg')).toContain('username');
        expect(getGradeTableColumnKeysAtBreakpoint('lg')).not.toContain('student');
    });

    it('stacks dense single-class charts on mobile and restores two columns on desktop', () => {
        expect(SINGLE_CLASS_CHART_COLUMN_LAYOUT).toEqual({ xs: 24, lg: 12 });
    });
});
