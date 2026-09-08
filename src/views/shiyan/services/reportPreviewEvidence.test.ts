import { describe, expect, mock, test } from 'bun:test';
import { loadReportPreviewEvidence } from './reportPreviewEvidence';
import type { ReportQuizAnswerDetail } from '../utils/reportBuilder';

const answer = (student: number): ReportQuizAnswerDetail => ({
  question_id: student, quiz_type: 'quiz_about_model', knowledge_point: '模型',
  question_type: 'Single Choice', question_text: '测试题', options: { A: '答案' },
  submitted_answer: ['A'], correct_answers: ['A'], is_correct: true,
});

describe('report preview evidence concurrency', () => {
  test('50 simultaneous previews keep at most one read per student in flight', async () => {
    let active = 0;
    let peak = 0;
    const perStudent = new Map<number, number>();
    const results = await Promise.all(Array.from({ length: 50 }, (_, student) =>
      loadReportPreviewEvidence(student + 1, async <T>(path: string): Promise<T> => {
        active++;
        peak = Math.max(peak, active);
        const ownActive = (perStudent.get(student) ?? 0) + 1;
        perStudent.set(student, ownActive);
        expect(ownActive).toBe(1);
        await Bun.sleep(1);
        active--;
        perStudent.set(student, ownActive - 1);
        return (path.includes('/observability') ? { models: { ma: { student } } } : [answer(student)]) as T;
      }),
    ));
    expect(peak).toBe(50);
    expect(active).toBe(0);
    for (const [student, result] of results.entries()) {
      expect(result.quizResults).toEqual({ model: [answer(student)], plan: [answer(student)] });
      expect(result.modelObservability).toEqual({ ma: { student } });
    }
  });

  test('a quiz failure prevents publishing incomplete evidence', async () => {
    const failure = new Error('quiz unavailable');
    const get = mock(async () => { throw failure; });
    await expect(loadReportPreviewEvidence(1, get)).rejects.toBe(failure);
    expect(get).toHaveBeenCalledTimes(1);
  });

  test('observability alone can fall back after both quiz results are loaded', async () => {
    const failure = new Error('observability unavailable');
    const fallback = { ma: { method_name: '移动平均' } };
    const onError = mock(() => {});
    const result = await loadReportPreviewEvidence(1, async <T>(path: string): Promise<T> => {
      if (path.includes('/observability')) throw failure;
      return [] as T;
    }, fallback, onError);
    expect(result).toEqual({ quizResults: { model: [], plan: [] }, modelObservability: fallback });
    expect(onError).toHaveBeenCalledWith(failure);
  });
});
