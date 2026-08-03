/// <reference lib="dom" />
/// <reference types="bun-types" />

import { afterEach, describe, expect, it } from 'bun:test';
import { render } from '@testing-library/react';
import GradeExportSuccessAlert, { GRADE_EXPORT_FILENAME } from './GradeExportSuccessAlert';

describe('GradeExportSuccessAlert', () => {
    afterEach(() => {
        document.body.innerHTML = '';
    });

    it('downloads the authenticated Blob from both success-alert links without opening a blank tab', () => {
        const view = render(
            <GradeExportSuccessAlert url="blob:http://localhost/grade-export" onClose={() => {}} />,
        );
        const inlineDownload = view.getByRole('link', { name: '此处' });
        const actionDownload = view.getByRole('link', { name: '下载导出的成绩文件' });

        for (const link of [inlineDownload, actionDownload]) {
            expect(link.getAttribute('href')).toBe('blob:http://localhost/grade-export');
            expect(link.getAttribute('download')).toBe(GRADE_EXPORT_FILENAME);
            expect(link.hasAttribute('target')).toBe(false);
        }
        expect((inlineDownload as HTMLElement).style.color).toBe('#0958d9');
        expect((inlineDownload as HTMLElement).style.textDecoration).toBe('underline');
    });
});
