import React from 'react';

interface OuterSelectionAssessmentNoteProps {
  className?: string;
}

/**
 * Keeps the evaluation contract visible where students first inspect scores and
 * historical predictions, instead of relying on a later model-selection page.
 */
const OuterSelectionAssessmentNote: React.FC<OuterSelectionAssessmentNoteProps> = ({
  className = '',
}) => (
  <div
    className={`rounded-lg border border-blue-200 bg-blue-50 px-4 py-3 text-sm leading-6 text-blue-950 ${className}`}
    role="note"
  >
    <span className="font-semibold">历史外层选择评估回放：</span>
    这里的实际值、预测值和误差指标来自同一段靠后的历史数据。该区间会用于比较并选择后续模型，
    因此不是模型选定后仍未使用的独立最终测试集，也不是未来 6 期生产预测。
  </div>
);

export default OuterSelectionAssessmentNote;
