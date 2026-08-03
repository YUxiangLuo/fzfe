/// <reference lib="dom" />
/// <reference types="bun-types" />

import { afterEach, describe, expect, it } from 'bun:test';
import { render } from '@testing-library/react';
import type { StudentGradeOverview } from '../../types';
import FinalBreakdown from './FinalBreakdown';

const grade: StudentGradeOverview = {
    student_id: 8,
    username: '20260008',
    full_name: '标题层级学生',
    experiment_id: 123,
    exp_flow_score: 80,
    model_quality: 82,
    knowledge_test: 84,
    report_quality: 86,
    final_score: 83,
    report_status: 'graded',
    final_score_breakdown: {
        exp_flow: { score: 80, weight: 40, weighted_score: 32 },
        knowledge_test: { score: 84, weight: 20, weighted_score: 16.8 },
        model_quality: { score: 82, weight: 20, weighted_score: 16.4 },
        report_quality: { score: 86, weight: 20, weighted_score: 17.2 },
    },
    exp_flow_breakdown: [{
        field: 'exp_flow_demand_data_preparation',
        score: 80,
        weight: 10,
        weighted_score: 8,
    }],
};

describe('FinalBreakdown heading hierarchy', () => {
    afterEach(() => {
        document.body.innerHTML = '';
    });

    it('uses visually unchanged level-three headings beneath the GradesOverview h2', () => {
        const view = render(<FinalBreakdown grade={grade} />);
        const finalHeading = view.getByRole('heading', { level: 3, name: '最终得分构成' });
        const flowHeading = view.getByRole('heading', { level: 3, name: '实验流程细分' });

        expect(finalHeading.style.fontSize).toBe('16px');
        expect(flowHeading.style.fontSize).toBe('16px');
        expect(view.queryAllByRole('heading', { level: 4 })).toHaveLength(0);
    });
});
