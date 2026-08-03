/// <reference lib="dom" />
/// <reference types="bun-types" />

import { afterEach, describe, expect, it, mock } from 'bun:test';
import { fireEvent, render } from '@testing-library/react';
import { REPORT_STATUS_COLORS } from '../../utils/gradeStatus';
import GradeDetailToggle from './GradeDetailToggle';

describe('GradeDetailToggle accessibility', () => {
    afterEach(() => {
        document.body.innerHTML = '';
        mock.clearAllMocks();
    });

    it('keeps both states on the accessible dark-blue action color', () => {
        const onToggle = mock(() => {});
        const view = render(<GradeDetailToggle expanded={false} onToggle={onToggle} />);
        const detailButton = view.getByRole('button', { name: /详情/ });

        expect(detailButton.style.color).toBe(REPORT_STATUS_COLORS.submitted);
        expect(detailButton.getAttribute('aria-expanded')).toBe('false');
        fireEvent.click(detailButton);
        expect(onToggle).toHaveBeenCalledTimes(1);

        view.rerender(<GradeDetailToggle expanded onToggle={onToggle} />);
        const collapseButton = view.getByRole('button', { name: /收起/ });
        expect(collapseButton.style.color).toBe(REPORT_STATUS_COLORS.submitted);
        expect(collapseButton.getAttribute('aria-expanded')).toBe('true');
    });
});
