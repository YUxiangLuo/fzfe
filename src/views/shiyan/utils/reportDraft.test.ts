import { afterEach, expect, test } from 'bun:test';
import { emptyReportDraft, readReportDraft, reportDraftKey, writeReportDraftField, removeReportDraft } from './reportDraft';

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
    expect(writeReportDraftField(reportDraftKey(42, 17), 'data', '我的分析')).toBe(false);
  } finally {
    Object.defineProperty(globalThis, 'localStorage', descriptor);
  }
});

test('preserves legacy paragraphs while storing independent field changes, including an empty value', () => {
  const key = reportDraftKey(42, 17)!;
  const other = reportDraftKey(43, 17)!;
  localStorage.setItem(key, JSON.stringify({ ...emptyReportDraft(), data: '旧草稿', decision: '旧决策' }));
  writeReportDraftField(key, 'data', '');
  writeReportDraftField(key, 'comparison', '另一段');
  writeReportDraftField(other, 'data', '其他账号');
  expect(readReportDraft(key)).toEqual({ ...emptyReportDraft(), comparison: '另一段', decision: '旧决策' });
  removeReportDraft(key);
  expect(readReportDraft(key)).toEqual(emptyReportDraft());
  expect(readReportDraft(other).data).toBe('其他账号');
});
