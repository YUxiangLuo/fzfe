export const requireExactPredictionHorizon = <T>(
  predictions: T[],
  expectedPeriods: number,
): T[] => {
  if (predictions.length !== expectedPeriods) {
    throw new Error(
      `预测数据期数不匹配：期望 ${expectedPeriods} 期，实际 ${predictions.length} 期`,
    );
  }
  return predictions;
};
