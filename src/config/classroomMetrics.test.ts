import { describe, expect, test } from 'bun:test';
import { descendantStats, latencySummary, parseProcessStat } from '../../tests/e2e/api-concurrency/classroom-metrics';

describe('classroom load measurement', () => {
  test('uses nearest-rank quantiles and leaves empty cohorts unknown', () => {
    expect(latencySummary([])).toEqual({ count: 0, min: null, median: null, p95: null, max: null });
    expect(latencySummary([5, 1, 4, 3, 2, NaN])).toEqual({ count: 5, min: 1, median: 3, p95: 5, max: 5 });
    expect(latencySummary(Array.from({ length: 100 }, (_, i) => i + 1)).p95).toBe(95);
  });
  test('parses /proc stat command names containing spaces and parentheses', () => {
    const fields = Array(22).fill('0');
    fields[0] = 'S'; fields[1] = '10'; fields[11] = '15'; fields[12] = '5'; fields[19] = '100'; fields[21] = '200';
    expect(parseProcessStat(`12 (worker (one)) ${fields.join(' ')}`)).toEqual({ pid: 12, parentPid: 10, cpuTicks: 20, startTicks: 100, rssPages: 200 });
    expect(parseProcessStat('broken')).toBeNull();
  });
  test('follows descendants regardless of scan order without including other applications', () => {
    const row = (pid: number, parentPid: number) => ({ pid, parentPid, cpuTicks: 0, startTicks: 1, rssPages: 1 });
    expect(descendantStats([row(3, 2), row(9, 1), row(2, 10), row(10, 1)], 10).map(stat => stat.pid)).toEqual([3, 2, 10]);
  });
});
