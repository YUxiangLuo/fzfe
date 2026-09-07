import { afterEach, expect, test } from 'bun:test';
import { createReportDraftController } from './reportDraftController';
import { readReportDraft, reportDraftKey, writeReportDraftField } from './reportDraft';

afterEach(() => localStorage.clear());
const key = reportDraftKey(42, 17)!;

test('two stale editors changing different paragraphs never overwrite each other', () => {
  const a = createReportDraftController(key);
  const b = createReportDraftController(key);
  a.update('data', 'A的新分析');
  b.update('comparison', 'B的新比较');
  expect(readReportDraft(key)).toMatchObject({ data: 'A的新分析', comparison: 'B的新比较' });
  a.sync();
  expect(a.getSnapshot().values.comparison).toBe('B的新比较');
  expect(a.getSnapshot().conflicts).toEqual([]);
});

test('same paragraph conflicts retain local text until the user selects a version', () => {
  const a = createReportDraftController(key);
  const b = createReportDraftController(key);
  a.update('data', 'A');
  b.update('data', 'B');
  a.sync();
  expect(a.getSnapshot().values.data).toBe('A');
  expect(a.getSnapshot().conflicts).toEqual(['data']);
  a.resolveConflicts('remote');
  expect(a.getSnapshot().values.data).toBe('B');
  expect(a.getSnapshot().conflicts).toEqual([]);
  a.update('data', 'A2');
  b.update('data', 'B2');
  a.resolveConflicts('local');
  expect(readReportDraft(key).data).toBe('A2');
  expect(a.getSnapshot().conflicts).toEqual([]);
});

test('a failed local save survives other paragraphs being updated and can be retried', () => {
  const a = createReportDraftController(key);
  const descriptor = Object.getOwnPropertyDescriptor(globalThis, 'localStorage')!;
  Object.defineProperty(globalThis, 'localStorage', {
    configurable: true,
    get() { throw new Error('storage unavailable'); },
  });
  try {
    a.update('data', '尚未保存');
    expect(a.getSnapshot().saveFailed).toBe(true);
  } finally { Object.defineProperty(globalThis, 'localStorage', descriptor); }
  writeReportDraftField(key, 'comparison', '其他页');
  a.sync();
  expect(a.getSnapshot().values).toMatchObject({ data: '尚未保存', comparison: '其他页' });
  expect(a.getSnapshot().conflicts).toEqual([]);
  a.update('data', value => value);
  expect(a.getSnapshot().saveFailed).toBe(false);
  expect(readReportDraft(key).data).toBe('尚未保存');
});

test('resolving a conflict reads the latest remote value, not an obsolete notification', () => {
  const a = createReportDraftController(key);
  a.update('selection', '本地');
  writeReportDraftField(key, 'selection', '远端1');
  a.sync();
  writeReportDraftField(key, 'selection', '远端2');
  a.resolveConflicts('remote');
  expect(a.getSnapshot().values.selection).toBe('远端2');
});
