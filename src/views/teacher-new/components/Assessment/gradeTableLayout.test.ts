/// <reference types="bun-types" />

import { describe, expect, it } from 'bun:test';
import {
    GRADE_TABLE_COLUMN_KEYS,
    GRADE_TABLE_COLUMN_LAYOUT,
    GRADE_TABLE_SCROLL_X,
    SINGLE_CLASS_CHART_COLUMN_SPAN,
} from './gradeTableLayout';

describe('grade table desktop layout', () => {
    it('always exposes every desktop identity and scoring column', () => {
        expect(GRADE_TABLE_COLUMN_KEYS).toEqual([
            'username',
            'full_name',
            'exp_flow_score',
            'model_quality',
            'knowledge_test',
            'report_quality',
            'final_score',
            'report_status',
            'action',
        ]);
    });

    it('pins decision fields while preserving the complete desktop table', () => {
        expect(GRADE_TABLE_COLUMN_LAYOUT.final_score.fixed).toBe('right');
        expect(GRADE_TABLE_COLUMN_LAYOUT.report_status.fixed).toBe('right');
        expect(GRADE_TABLE_COLUMN_LAYOUT.action.fixed).toBe('right');
        expect(GRADE_TABLE_SCROLL_X).toBe('max-content');
    });

    it('renders the two dense single-class charts side by side', () => {
        expect(SINGLE_CLASS_CHART_COLUMN_SPAN).toBe(12);
    });
});
