import { afterEach, expect, test } from 'bun:test';
import { emptyReportDraft, readReportDraft, reportDraftKey, writeReportDraft } from './reportDraft';

afterEach(() => localStorage.clear());

test('rejects missing identity and treats malformed or incomplete storage as an empty draft', () => {
  expect(reportDraftKey(null, 17)).toBeNull();
  expect(reportDraftKey(42, -1)).toBeNull();
  const key = reportDraftKey(42, 17)!;
  for (const value of ['{', 'null', '[]', '{"data":"partial"}', '{"data":12}']) {
    localStorage.setItem(key, value);
    expect(readReportDraft(key)).toEqual(emptyReportDraft());
  }
});

test('reports failed writes without throwing', () => {
  const descriptor = Object.getOwnPropertyDescriptor(globalThis, 'localStorage')!;
  Object.defineProperty(globalThis, 'localStorage', {
    configurable: true,
    get() { throw new Error('storage access denied'); },
  });
  try {
    expect(writeReportDraft(reportDraftKey(42, 17), { ...emptyReportDraft(), data: '我的分析' })).toBe(false);
  } finally {
    Object.defineProperty(globalThis, 'localStorage', descriptor);
  }
});
