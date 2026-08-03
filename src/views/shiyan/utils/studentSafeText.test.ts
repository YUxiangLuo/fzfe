import { describe, expect, it } from 'bun:test';
import { toStudentSafeDetail } from './studentSafeText';

describe('toStudentSafeDetail', () => {
  it('keeps actionable Chinese copy and strips transport prefixes', () => {
    expect(toStudentSafeDetail('训练区间长度不能小于移动平均窗口。'))
      .toBe('训练区间长度不能小于移动平均窗口。');
    expect(toStudentSafeDetail('HTTP 409 - 生产模型版本已更新，请再次点击重试。'))
      .toBe('生产模型版本已更新，请再次点击重试。');
    expect(toStudentSafeDetail('HTTP 400 评估区间必须位于训练区间之后。'))
      .toBe('评估区间必须位于训练区间之后。');
    expect(toStudentSafeDetail('[PYTHON_VALIDATION] 评估区间无效，请重新选择。'))
      .toBe('评估区间无效，请重新选择。');
    expect(toStudentSafeDetail('[VALIDATION] 训练数据未通过校验。'))
      .toBe('训练数据未通过校验。');
  });

  it('rejects text that carries implementation detail', () => {
    const unsafe = [
      // Chinese copy is not enough on its own — these all mix in internals.
      '生产预测失败。具体原因：无法读取 artifact_path=/srv/private/model.pkl',
      '训练失败：model_file 缺失',
      '训练失败 request_id=abc123',
      '校验失败 sha-256 不匹配',
      '读取失败 /home/alice/pros/fz/fzbe/py/src/models/ma.py:120',
      '训练失败 Traceback (most recent call last):',
      '训练失败 ValueError: bad input',
      '请访问 https://internal.example.com/logs 查看',
      '产物损坏 candidate_state 无效',
    ];
    for (const detail of unsafe) {
      expect(toStudentSafeDetail(detail)).toBeNull();
    }
  });

  it('rejects empty, non-Chinese, over-long, and control-character text', () => {
    expect(toStudentSafeDetail('')).toBeNull();
    expect(toStudentSafeDetail('   ')).toBeNull();
    expect(toStudentSafeDetail('HTTP 500 Internal Server Error')).toBeNull();
    expect(toStudentSafeDetail('模型失败\u0007响铃')).toBeNull();
    expect(toStudentSafeDetail(`预测失败${'。'.repeat(400)}`)).toBeNull();
    expect(toStudentSafeDetail('预测失败，请重试。', 5)).toBeNull();
  });

  // U+000B and U+000C are JS WhiteSpace, so a trailing one is removed by trim()
  // before the control-character check runs. That is intentional: the property
  // that matters is that a returned string never contains a control character,
  // not that such an input is rejected outright. Embedded ones are still
  // rejected. This mirrors the pre-existing formatGuidedTrainingCopy gate.
  it('never returns a string containing a control character', () => {
    const controlCodes = [0x00, 0x07, 0x08, 0x0b, 0x0c, 0x0e, 0x1f, 0x7f];
    const isControl = (code: number) =>
      (code >= 0x00 && code <= 0x08) || code === 0x0b || code === 0x0c
      || (code >= 0x0e && code <= 0x1f) || code === 0x7f;

    for (const code of controlCodes) {
      const character = String.fromCharCode(code);
      expect(toStudentSafeDetail(`预测失败${character}请重试`)).toBeNull();
      for (const candidate of [
        toStudentSafeDetail(`预测失败${character}`),
        toStudentSafeDetail(`${character}预测失败`),
      ]) {
        if (candidate !== null) {
          expect([...candidate].some((c) => isControl(c.charCodeAt(0)))).toBe(false);
        }
      }
    }
  });

  it('keeps ordinary whitespace usable', () => {
    expect(toStudentSafeDetail('预测失败\t请重试')).toBe('预测失败\t请重试');
    expect(toStudentSafeDetail('预测失败\n请重试')).toBe('预测失败\n请重试');
  });
});
