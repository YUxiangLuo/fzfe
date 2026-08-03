import type { AdfStationarityRow } from '../../../contexts/ExperimentContext.zustand';
import { ARIMA_CONSTANTS } from '../constants';

export type DifferencingEvidence = 'invalid' | 'supported' | 'advisory';

export interface DifferencingGuidance {
  canContinue: boolean;
  evidence: DifferencingEvidence;
  message: string;
  detail?: string;
}

const isDifferencingOrderInRange = (value: number): boolean => (
  Number.isInteger(value)
  && value >= ARIMA_CONSTANTS.MIN_DIFFERENCING_ORDER
  && value <= ARIMA_CONSTANTS.MAX_DIFFERENCING_ORDER
);

export const getRecommendedDifferencingOrder = (
  adfResults: AdfStationarityRow[],
): number | null => {
  const recommendedRow = adfResults
    .filter((row) => row.stationary && isDifferencingOrderInRange(row.diff_order))
    .sort((left, right) => left.diff_order - right.diff_order)[0];

  return recommendedRow?.diff_order ?? null;
};

export const getDifferencingGuidance = (
  selectedD: number | '',
  adfResults: AdfStationarityRow[],
): DifferencingGuidance => {
  if (selectedD === '') {
    return {
      canContinue: false,
      evidence: 'invalid',
      message: '请先选择差分阶数',
    };
  }

  if (!isDifferencingOrderInRange(selectedD)) {
    return {
      canContinue: false,
      evidence: 'invalid',
      message: `差分阶数必须是 ${ARIMA_CONSTANTS.MIN_DIFFERENCING_ORDER}–${ARIMA_CONSTANTS.MAX_DIFFERENCING_ORDER} 之间的整数`,
    };
  }

  const adfRow = adfResults.find((row) => row.diff_order === selectedD);
  if (!adfRow) {
    return {
      canContinue: false,
      evidence: 'invalid',
      message: `未找到差分阶数 d = ${selectedD} 的检验结果`,
    };
  }

  if (adfRow.stationary) {
    const recommendedD = getRecommendedDifferencingOrder(adfResults);
    if (recommendedD !== null && selectedD > recommendedD) {
      return {
        canContinue: true,
        evidence: 'advisory',
        message: `d = ${selectedD} 后的序列可拒绝单位根，但存在过度差分风险`,
        detail: `p 值 = ${adfRow.p_value.toFixed(4)} < 0.05；更小的 d = ${recommendedD} 已达到同一证据阈值。ADF 只能说明变换后的序列可拒绝单位根零假设，不能证明较大的差分阶数更合适。建议优先采用最小充分差分，并结合序列图形和残差诊断确认。`,
      };
    }

    return {
      canContinue: true,
      evidence: 'supported',
      message: `d = ${selectedD} 后的序列可拒绝单位根，且这是最小满足阈值的阶数`,
      detail: `p 值 = ${adfRow.p_value.toFixed(4)} < 0.05，可拒绝单位根零假设；这是一项支持采用最小充分差分的统计证据，而不是证明模型正确的唯一判据。`,
    };
  }

  return {
    canContinue: true,
    evidence: 'advisory',
    message: `ADF 对差分阶数 d = ${selectedD} 的证据不足`,
    detail: `p 值 = ${adfRow.p_value.toFixed(4)} ≥ 0.05，只能说明不能拒绝单位根零假设，不能证明序列不平稳。短样本下检验功效可能不足；您仍可确认继续，并在训练后检查残差诊断。`,
  };
};
