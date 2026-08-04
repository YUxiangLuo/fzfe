import {
  INTERNAL_TRAINING_DETAIL_PATTERN,
  PYTHON_ERROR_PREFIX,
} from '../../../utils/studentSafeText';

export const formatGuidedTrainingCopy = (
  rawCopy: string,
  fallback: string,
  maxLength = 500,
): string => {
  const copy = rawCopy.trim();
  if (
    copy.length === 0
    || copy.length > maxLength
    || !/[\u3400-\u9fff]/.test(copy)
    || /[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/.test(copy)
    || INTERNAL_TRAINING_DETAIL_PATTERN.test(copy)
  ) {
    return fallback;
  }
  return copy;
};

export const isTransientTrainingError = (error: string | null): boolean => {
  if (!error) return false;
  return error.includes('已有训练或预测任务在执行')
    || error.includes('当前训练步骤仍在执行')
    || error.includes('模型服务当前繁忙')
    || error.includes('模型服务连接短暂中断');
};

/**
 * Model services may return Python validation details. Keep useful Chinese
 * messages, but never show students raw implementation errors or field names.
 */
export const formatTrainingErrorMessage = (rawMessage: string): string => {
  const message = rawMessage
    .replace(/^(?:HTTP\s+\d+\s*)+/i, '')
    .replace(PYTHON_ERROR_PREFIX, '')
    .trim();

  if (!message) return '模型训练失败，请检查数据窗口和参数后重试。';

  if (/Failed to fetch|NetworkError|network request/i.test(message)) {
    return '模型服务连接失败，请稍后重试。';
  }
  if (/timed?\s*out|timeout/i.test(message)) {
    return '模型训练超时，请重试当前步骤。';
  }
  if (/Training range must be at least as large as the moving average window/i.test(message)) {
    return '训练区间长度不能小于移动平均窗口。';
  }
  if (/forecast did not cover the configured evaluation range/i.test(message)) {
    return '模型未能覆盖完整评估区间，请检查数据窗口后重试。';
  }
  if (/d must be >= 0/i.test(message)) {
    return 'ARIMA 差分阶数 d 不能小于 0。';
  }
  if (/max_p and max_q must be >= 0/i.test(message)) {
    return 'ARIMA 的 p、q 搜索上限不能小于 0。';
  }
  if (/Invalid train range|Training range is empty/i.test(message)) {
    return '训练区间无效，请重新选择。';
  }
  if (/Invalid eval range|Evaluation range is empty/i.test(message)) {
    return '评估区间无效，请重新选择。';
  }
  if (/Evaluation start .* must be after training end/i.test(message)) {
    return '评估区间必须位于训练区间之后。';
  }
  if (/Training range is too short for .*LSTM|shorter than look_back/i.test(message)) {
    return '训练样本不足以构造当前 LSTM 历史窗口和预测跨度。';
  }
  if (/Direct LSTM requires at least 4 training windows after look_back and horizon are applied/i.test(message)) {
    return '当前训练区间和预测跨度无法构造至少 4 个 LSTM 监督窗口，请扩大训练区间或缩短预测跨度。';
  }
  if (/Selected LSTM features are too complex for the available windows/i.test(message)) {
    return '所选 LSTM 附加特征相对可用训练窗口过多，请减少附加特征或扩大训练区间。';
  }
  if (/LSTM numeric columns contain missing, non-numeric, or non-finite values/i.test(message)) {
    return 'LSTM 数值字段含空值、非数值或非有限值，请先修正数据。';
  }
  if (/LSTM target feature must be numeric/i.test(message)) {
    return 'LSTM 目标字段必须是数值字段。';
  }
  if (/feature_types values must be 'numeric' or 'categorical'/i.test(message)) {
    return 'LSTM 字段类型只能是数值或类别。';
  }
  if (/Requested forecast_steps .* exceeds the saved LSTM horizon/i.test(message)) {
    return '请求的预测期数超过已保存 LSTM 模型的预测跨度，请重新训练模型。';
  }

  if (/artifact|saved .*model|model file|checkpoint|模型产物|模型文件|\.pkl\b|\.h5\b/i.test(message)) {
    return '模型产物无法读取或与当前版本不兼容，请重新训练。';
  }
  if (
    INTERNAL_TRAINING_DETAIL_PATTERN.test(message)
  ) {
    return '模型训练失败，请检查数据窗口和参数后重试。';
  }

  if (/[\u3400-\u9fff]/.test(message)) {
    return message
      .replace(/\bminmax\b/gi, '0–1 缩放')
      .replace(/\bzscore\b/gi, 'Z-score 标准化')
      .replace(/\beval_range\b/g, '评估区间')
      .replace(/\btrain_range\b/g, '训练区间')
      .replace(/\blook_back\b/g, '回看窗口')
      .replace(/\bforecast_horizon\b/g, '预测跨度');
  }

  if (/data|column|value|observation|finite|numeric/i.test(message)) {
    return '训练数据未通过校验，请检查空值、字段类型和数据范围。';
  }

  return '模型训练失败，请检查数据窗口和参数后重试。';
};
