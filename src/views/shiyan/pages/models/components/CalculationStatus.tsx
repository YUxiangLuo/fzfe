import React, { useEffect, useMemo, useState } from 'react';
import Button from '../../../shared/components/common/Button';
import {
  AlertCircle,
  CheckCircle2,
  Circle,
  Clock,
  Loader2,
  Sparkles,
} from 'lucide-react';
import {
  getTrainingProgressProfile,
  type ModelProgressProfileKey,
  type TrainingProgressProfile,
} from './modelTrainingProgress';
import { formatTrainingErrorMessage } from './modelTrainingCopy';
import type { ModelJobProgressEvent } from '../hooks/useModelJob';

interface CalculationStatusProps {
  isLoading: boolean;
  error: string | null;
  onRetry: () => void;
  isRetryable?: boolean;
  isEnsembleModel?: boolean;
  modelType?: ModelProgressProfileKey;
  progressProfile?: TrainingProgressProfile;
  currentProgress?: ModelJobProgressEvent | null;
  progressEvents?: ModelJobProgressEvent[];
}

const ACCENT_CLASSES: Record<TrainingProgressProfile['accent'], {
  container: string;
  icon: string;
  bar: string;
  activeDot: string;
  activeRing: string;
  completedDot: string;
  badge: string;
}> = {
  blue: {
    container: 'from-blue-50 via-white to-cyan-50 border-blue-200',
    icon: 'bg-blue-600 text-white shadow-blue-200',
    bar: 'from-blue-500 to-cyan-500',
    activeDot: 'bg-blue-600 text-white',
    activeRing: 'ring-blue-200',
    completedDot: 'bg-blue-100 text-blue-700',
    badge: 'bg-blue-100 text-blue-700 border-blue-200',
  },
  indigo: {
    container: 'from-indigo-50 via-white to-blue-50 border-indigo-200',
    icon: 'bg-indigo-600 text-white shadow-indigo-200',
    bar: 'from-indigo-500 to-blue-500',
    activeDot: 'bg-indigo-600 text-white',
    activeRing: 'ring-indigo-200',
    completedDot: 'bg-indigo-100 text-indigo-700',
    badge: 'bg-indigo-100 text-indigo-700 border-indigo-200',
  },
  purple: {
    container: 'from-purple-50 via-white to-fuchsia-50 border-purple-200',
    icon: 'bg-purple-600 text-white shadow-purple-200',
    bar: 'from-purple-500 to-fuchsia-500',
    activeDot: 'bg-purple-600 text-white',
    activeRing: 'ring-purple-200',
    completedDot: 'bg-purple-100 text-purple-700',
    badge: 'bg-purple-100 text-purple-700 border-purple-200',
  },
  emerald: {
    container: 'from-emerald-50 via-white to-teal-50 border-emerald-200',
    icon: 'bg-emerald-600 text-white shadow-emerald-200',
    bar: 'from-emerald-500 to-teal-500',
    activeDot: 'bg-emerald-600 text-white',
    activeRing: 'ring-emerald-200',
    completedDot: 'bg-emerald-100 text-emerald-700',
    badge: 'bg-emerald-100 text-emerald-700 border-emerald-200',
  },
  amber: {
    container: 'from-amber-50 via-white to-orange-50 border-amber-200',
    icon: 'bg-amber-600 text-white shadow-amber-200',
    bar: 'from-amber-500 to-orange-500',
    activeDot: 'bg-amber-600 text-white',
    activeRing: 'ring-amber-200',
    completedDot: 'bg-amber-100 text-amber-700',
    badge: 'bg-amber-100 text-amber-700 border-amber-200',
  },
};

const DEFAULT_STEP_DURATION_MS = 2600;
const TICK_INTERVAL_MS = 650;

const progressModelLabels: Record<string, string> = {
  ma: '移动平均',
  es: '指数平滑',
  arima: 'ARIMA',
  lstm: 'LSTM',
  weighted_avg: '加权平均融合',
  boosting: 'Boosting 融合',
  stacking: 'Stacking 融合',
};

const formatProgressModelName = (value: string) =>
  progressModelLabels[value.toLowerCase()] ?? '当前';

const formatBaseModelLabel = (value: string) =>
  progressModelLabels[value.trim().toLowerCase()] ?? '未识别的基础模型';

const formatProgressModelPhrase = (value: string) => {
  const label = formatProgressModelName(value);
  const leadingSpace = /^[A-Za-z]/.test(label) ? ' ' : '';
  const trailingSpace = /[A-Za-z]$/.test(label) ? ' ' : '';
  return `${leadingSpace}${label}${trailingSpace}`;
};

/**
 * Python writes operational logs in English and with internal field names. Those
 * logs are useful for progress, but the student-facing panel should describe the
 * activity instead of exposing implementation copy verbatim.
 */
export const formatTrainingProgressMessage = (rawMessage: string): string => {
  const message = rawMessage.trim();
  if (!message) return '模型训练正在进行。';

  const processStarted = message.match(/^已启动 ([a-z_]+) Python 训练进程$/i);
  if (processStarted?.[1]) {
    return `已启动${formatProgressModelPhrase(processStarted[1])}模型训练。`;
  }
  const processFinished = message.match(/^([a-z_]+) Python 训练进程已结束，正在解析结果$/i);
  if (processFinished?.[1]) {
    return `${formatProgressModelPhrase(processFinished[1]).trimStart()}模型训练已结束，正在整理结果。`;
  }

  const trainingStarted = message.match(/^Starting (MA|ES|ARIMA|LSTM) train_and_evaluate:/);
  if (trainingStarted?.[1]) {
    return `开始训练并评估${formatProgressModelPhrase(trainingStarted[1])}模型。`;
  }
  const predictionStarted = message.match(/^Starting prediction with (\d+) forecast steps/);
  if (predictionStarted?.[1]) {
    return `开始生成未来 ${predictionStarted[1]} 期预测。`;
  }
  const generatedPredictions = message.match(/^Generated (\d+) predictions(?: after inverse transform| with prediction intervals)?$/);
  if (generatedPredictions?.[1]) {
    return `已生成 ${generatedPredictions[1]} 期预测。`;
  }
  const dataLoaded = message.match(/^Data loaded successfully\. Number of observations: (\d+)$/);
  if (dataLoaded?.[1]) {
    return `数据加载完成，共 ${dataLoaded[1]} 条观测。`;
  }
  const autoSelectedWindow = message.match(/^Auto-selected window=(\d+) based on train_size=(\d+)$/);
  if (autoSelectedWindow?.[1] && autoSelectedWindow[2]) {
    return `已根据 ${autoSelectedWindow[2]} 条训练观测自动选择 ${autoSelectedWindow[1]} 期移动平均窗口。`;
  }
  const calculatedResiduals = message.match(/^Calculated residuals: mean=([^,]+), std_dev=(.+)$/);
  if (calculatedResiduals?.[1] && calculatedResiduals[2]) {
    return `残差计算完成：均值 = ${calculatedResiduals[1]}，标准差 = ${calculatedResiduals[2]}。`;
  }
  const evaluationMetrics = message.match(/^Evaluation metrics computed: (.+)$/);
  if (evaluationMetrics?.[1]) {
    return `评估指标计算完成：${evaluationMetrics[1].replaceAll('=', ' = ')}。`;
  }
  const forecastGap = message.match(/^Forecasting (\d+) steps through evaluation gap/);
  if (forecastGap?.[1]) {
    return `正在跨越训练结束点，生成截至评估区间的 ${forecastGap[1]} 期预测。`;
  }
  const validationPassed = message.match(/^Validation passed:/);
  if (validationPassed) return '训练窗口与模型参数校验通过。';

  const selectedOrder = message.match(/^Final selected order: \(p=(\d+), d=(\d+), q=(\d+)\)(?: - Random walk model)?$/);
  if (selectedOrder?.[1] && selectedOrder[2] && selectedOrder[3]) {
    const suffix = message.endsWith('Random walk model') ? '（随机游走规格）' : '';
    return `已选择 ARIMA 阶数（p = ${selectedOrder[1]}，d = ${selectedOrder[2]}，q = ${selectedOrder[3]}）${suffix}。`;
  }
  const differencingSize = message.match(/^After d=(\d+) differencing, effective training size: (\d+) → (\d+)$/);
  if (differencingSize?.[1] && differencingSize[2] && differencingSize[3]) {
    return `完成 d = ${differencingSize[1]} 阶差分：有效训练样本由 ${differencingSize[2]} 条变为 ${differencingSize[3]} 条。`;
  }
  if (message.startsWith('Running auto_arima with AICc criterion:')) {
    return '正在按 AICc 准则逐步搜索非季节 ARIMA 阶数。';
  }
  const modelComplexity = message.match(/^Model complexity: (\d+) parameters \/ (\d+) effective samples = ([\d.]+)%$/);
  if (modelComplexity?.[1] && modelComplexity[2] && modelComplexity[3]) {
    return `模型复杂度：${modelComplexity[1]} 个参数，${modelComplexity[2]} 条有效样本，参数样本比为 ${modelComplexity[3]}%。`;
  }
  if (/^(?:Very small|Small) effective sample size /.test(message)) {
    return '差分后的有效样本较少，当前阶数估计可能不稳定。';
  }
  if (message.startsWith('High parameter-to-sample ratio ')) {
    return '参数相对有效样本偏多，模型存在过拟合风险。';
  }

  if (message === 'Using StandardScaler (z-score normalization)') {
    return '数值特征采用 Z-score 标准化。';
  }
  if (message === 'Using MinMaxScaler (0-1 normalization)') {
    return '数值特征采用 0–1 缩放。';
  }
  if (message === 'Fitting preprocessor on TRAINING data only...') {
    return '仅使用训练区间拟合缩放器和类别编码器。';
  }
  if (message === 'Using provided feature_types override.') {
    return '正在使用已确认的字段类型。';
  }
  if (message === 'No feature_types provided, inferring from DataFrame.') {
    return '未提供字段类型，正在根据数据推断。';
  }
  if (message.startsWith('Resolved feature_types:')) {
    return '字段类型识别完成。';
  }
  const datasetCreated = message.match(/^Training dataset created: X shape=(.+), Y shape=(.+)$/);
  if (datasetCreated?.[1] && datasetCreated[2]) {
    return `训练序列构造完成：输入形状 ${datasetCreated[1]}，目标形状 ${datasetCreated[2]}。`;
  }
  if (/^Creating (?:direct|autoregressive) LSTM dataset /.test(message)) {
    return '正在按历史窗口构造 LSTM 训练序列。';
  }
  if (/^Training (?:direct|autoregressive) LSTM model /.test(message)) {
    return '正在训练 LSTM 网络。';
  }

  const roundCandidate = message.match(/^Round (\d+) candidate ([^:]+): residual RMSE=(.+)$/);
  if (roundCandidate?.[1] && roundCandidate[2] && roundCandidate[3]) {
    return `第 ${roundCandidate[1]} 轮候选模型 ${formatBaseModelLabel(roundCandidate[2])}：残差 RMSE = ${roundCandidate[3]}。`;
  }
  const selectedCandidate = message.match(/^✓\s+Selected ([^(]+) \(residual RMSE: ([^)]+)\)$/);
  if (selectedCandidate?.[1] && selectedCandidate[2]) {
    return `✓ 已选择 ${formatBaseModelLabel(selectedCandidate[1])}（残差 RMSE = ${selectedCandidate[2]}）。`;
  }
  const finalRmse = message.match(/^✓\s+Final RMSE: ([^,]+), R²: (.+)$/);
  if (finalRmse?.[1] && finalRmse[2]) {
    return `✓ 评估完成：RMSE = ${finalRmse[1]}，R² = ${finalRmse[2]}。`;
  }
  const modelChain = message.match(/^✓\s+Model chain: (.+)$/);
  if (modelChain?.[1]) {
    const localizedChain = modelChain[1].includes('无提升')
      ? modelChain[1]
      : modelChain[1].split('→').map(formatBaseModelLabel).join(' → ');
    return `✓ 最终模型链：${localizedChain}。`;
  }

  const directMessages: Record<string, string> = {
    'Entering training mode.': '已进入模型训练模式。',
    'Starting model training and evaluation...': '开始训练模型并生成评估预测。',
    'Model training completed': '模型训练完成。',
    'Training finished.': '模型训练完成。',
    'Prediction finished successfully': '预测生成完成。',
    'Run finished successfully.': '模型任务执行完成。',
    'Empty evaluation range, returning empty metrics': '评估区间为空，无法计算评估指标。',
  };
  if (directMessages[message]) return directMessages[message]!;

  if (
    /Traceback|(?:Value|Type|Runtime|Key|Index|FileNotFound|OS)Error|(?:\/[\w.@-]+){2,}|[A-Za-z]:\\|\.py:\d+|candidate_state|artifact_dir|model_file/i.test(message)
  ) {
    return '模型训练正在推进。';
  }

  if (/[\u3400-\u9fff]/.test(message)) {
    return message
      .replace(/\[(?:Weighted Average) Phase (\d+)\]/g, '【加权平均 · 阶段 $1】')
      .replace(/\[Stacking Phase (\d+)\]/g, '【Stacking · 阶段 $1】')
      .replace(/\[Boosting\]/g, '【Boosting】')
      .replace(/\[Stacking\]/g, '【Stacking】')
      .replace(/\[Weighted Average\]/g, '【加权平均】')
      .replace(/扩展窗口 rolling-origin OOF/g, '扩展窗口折外')
      .replace(/rolling-origin OOF/g, '扩展窗口折外')
      .replace(/Level-0/g, '第 0 层')
      .replace(/Level-1/g, '第 1 层')
      .replace(/horizon/g, '预测跨度')
      .replace(/eval_range/g, '评估区间')
      .replace(/train_range/g, '训练区间')
      .replace(/weight_selection/g, '权重选择段')
      .replace(/residualMSE/g, '残差 MSE')
      .replace(/normalized_weight/g, '归一化权重')
      .replace(/inverse_error/g, '误差倒数')
      .replace(/coefficient/g, '系数')
      .replace(/points?/g, '个样本')
      .replace(/[:：]\s*/g, '：')
      .replace(/】\s+/g, '】')
      .replace(/折外\s+特征/g, '折外特征');
  }

  return '模型训练正在推进。';
};

const getTotalWeight = (profile: TrainingProgressProfile) =>
  profile.steps.reduce((sum, step) => sum + (step.weight ?? 1), 0);

const getProgressSnapshot = (profile: TrainingProgressProfile, elapsedMs: number) => {
  const totalWeight = getTotalWeight(profile);
  const totalDurationMs = Math.max(profile.steps.length * DEFAULT_STEP_DURATION_MS, totalWeight * 1900);
  const elapsedWeight = Math.min(totalWeight * 0.95, (elapsedMs / totalDurationMs) * totalWeight);

  let cumulativeWeight = 0;
  let activeStepIndex = profile.steps.length - 1;
  for (let index = 0; index < profile.steps.length; index += 1) {
    cumulativeWeight += profile.steps[index]?.weight ?? 1;
    if (elapsedWeight <= cumulativeWeight) {
      activeStepIndex = index;
      break;
    }
  }

  const percent = Math.max(4, Math.min(95, Math.round((elapsedWeight / totalWeight) * 100)));
  return { activeStepIndex, percent };
};

const getStepIndexForPercent = (profile: TrainingProgressProfile, percent: number) => {
  const clampedPercent = Math.max(0, Math.min(100, percent));
  if (clampedPercent >= 100) {
    return profile.steps.length;
  }

  const totalWeight = getTotalWeight(profile);
  const progressWeight = (clampedPercent / 100) * totalWeight;
  let cumulativeWeight = 0;

  for (let index = 0; index < profile.steps.length; index += 1) {
    cumulativeWeight += profile.steps[index]?.weight ?? 1;
    if (progressWeight <= cumulativeWeight) {
      return index;
    }
  }

  return Math.max(0, profile.steps.length - 1);
};

const TrainingProgressPanel: React.FC<{
  profile: TrainingProgressProfile;
  currentProgress?: ModelJobProgressEvent | null;
  progressEvents?: ModelJobProgressEvent[];
}> = ({ profile, currentProgress, progressEvents = [] }) => {
  const [elapsedMs, setElapsedMs] = useState(0);

  useEffect(() => {
    setElapsedMs(0);
    const startedAt = Date.now();
    const timer = window.setInterval(() => {
      setElapsedMs(Date.now() - startedAt);
    }, TICK_INTERVAL_MS);

    return () => window.clearInterval(timer);
  }, [profile]);

  const { activeStepIndex, percent } = useMemo(
    () => getProgressSnapshot(profile, elapsedMs),
    [elapsedMs, profile],
  );
  const accent = ACCENT_CLASSES[profile.accent];
  const displayPercent = typeof currentProgress?.percent === 'number'
    ? Math.max(2, Math.min(100, Math.round(currentProgress.percent)))
    : percent;
  const displayStepIndex = typeof currentProgress?.percent === 'number'
    ? getStepIndexForPercent(profile, displayPercent)
    : activeStepIndex;
  const activeStep = profile.steps[Math.min(displayStepIndex, profile.steps.length - 1)] ?? profile.steps[0];
  const progressLabel = currentProgress
    ? currentProgress.source === 'python'
      ? '训练日志'
      : '任务状态'
    : '预计阶段';
  const currentProgressMessage = currentProgress
    ? formatTrainingProgressMessage(currentProgress.message)
    : null;
  const progressMessage = currentProgressMessage ?? activeStep?.description;

  return (
    <div
      className={`rounded-2xl border-2 bg-gradient-to-br p-6 shadow-sm ${accent.container}`}
      role="status"
      aria-live="polite"
      data-testid="training-progress-panel"
    >
      <div className="flex flex-col gap-6 lg:flex-row lg:items-start">
        <div className="flex flex-1 gap-4">
          <div className={`flex h-12 w-12 flex-shrink-0 items-center justify-center rounded-2xl shadow-lg ${accent.icon}`}>
            <Loader2 className="h-7 w-7 animate-spin" />
          </div>
          <div className="min-w-0 flex-1">
            <div className="flex flex-wrap items-center gap-3">
              <h4 className="text-xl font-bold text-gray-900">{profile.title}</h4>
              <span className={`inline-flex items-center gap-1 rounded-full border px-3 py-1 text-xs font-semibold ${accent.badge}`}>
                <Clock className="h-3.5 w-3.5" />
                {profile.estimate}
              </span>
            </div>
            <p className="mt-2 text-base leading-7 text-gray-700">{profile.subtitle}</p>
            <div className="mt-4 rounded-xl border border-white/70 bg-white/80 p-4 shadow-sm">
              <div className="mb-2 flex items-center justify-between text-sm">
                <span className="font-semibold text-gray-700">{progressLabel}：{currentProgressMessage ?? activeStep?.label}</span>
                <span className="font-bold text-gray-700">{currentProgress ? '实时' : '预计'} {displayPercent}%</span>
              </div>
              <div className="h-2.5 overflow-hidden rounded-full bg-gray-200">
                <div
                  className={`h-full rounded-full bg-gradient-to-r transition-all duration-700 ease-out ${accent.bar}`}
                  style={{ width: `${displayPercent}%` }}
                />
              </div>
              <p className="mt-3 text-sm leading-6 text-gray-600">{progressMessage}</p>
              {progressEvents.length > 0 && (
                <div className="mt-4 rounded-lg border border-gray-200 bg-gray-50/80 p-3">
                  <div className="mb-2 text-xs font-bold tracking-wide text-gray-500">实时训练记录</div>
                  <div className="max-h-32 space-y-1 overflow-y-auto pr-1">
                    {progressEvents.slice(-5).map((event, index) => (
                      <p key={`${event.timestamp ?? 'event'}-${index}`} className="text-xs leading-5 text-gray-600">
                        <span className="font-semibold text-gray-700">{event.source === 'python' ? '模型进程' : '任务服务'}：</span>
                        {formatTrainingProgressMessage(event.message)}
                      </p>
                    ))}
                  </div>
                </div>
              )}
            </div>
          </div>
        </div>

        <div className="w-full rounded-xl border border-white/70 bg-white/80 p-4 shadow-sm lg:w-96">
          <div className="mb-3 flex items-center gap-2 text-sm font-bold text-gray-800">
            <Sparkles className="h-4 w-4 text-amber-500" />
            训练流程
          </div>
          <ol className="space-y-3">
            {profile.steps.map((step, index) => {
              const isCompleted = displayStepIndex >= profile.steps.length || index < displayStepIndex;
              const isActive = displayStepIndex < profile.steps.length && index === displayStepIndex;
              const stepState = isCompleted ? 'completed' : isActive ? 'active' : 'pending';
              return (
                <li key={`${step.label}-${index}`} className="flex gap-3">
                  <div
                    data-testid="training-step-status"
                    data-state={stepState}
                    className={`mt-0.5 flex h-6 w-6 flex-shrink-0 items-center justify-center rounded-full text-xs font-bold transition-all ${
                      isCompleted
                        ? accent.completedDot
                        : isActive
                          ? `${accent.activeDot} ring-4 ${accent.activeRing}`
                          : 'bg-gray-100 text-gray-400'
                    }`}
                  >
                    {isCompleted ? (
                      <CheckCircle2 className="h-4 w-4" />
                    ) : isActive ? (
                      <span className="h-2 w-2 animate-pulse rounded-full bg-white" />
                    ) : (
                      <Circle className="h-3.5 w-3.5" />
                    )}
                  </div>
                  <div className="min-w-0">
                    <p className={`text-sm font-semibold ${isActive ? 'text-gray-900' : 'text-gray-700'}`}>
                      {step.label}
                    </p>
                    <p className="text-xs leading-5 text-gray-500">{step.description}</p>
                  </div>
                </li>
              );
            })}
          </ol>
        </div>
      </div>

      <div className="mt-5 flex items-start gap-2 rounded-xl border border-amber-200 bg-amber-50/80 p-3 text-sm text-gray-700">
        <AlertCircle className="mt-0.5 h-5 w-5 flex-shrink-0 text-amber-600" />
        <p>
          <span className="font-semibold text-amber-700">训练提示：</span>
          {profile.tip ?? '页面会按训练流程同步状态，完成后自动展示真实结果。任务执行时无需重复提交；刷新后系统会尝试恢复已经提交的任务。'}
        </p>
      </div>
    </div>
  );
};

/**
 * A shared component to display the status of a calculation.
 * It handles showing an animated training process, an error message with a retry button,
 * or nothing if the calculation is not running and has no errors.
 */
const CalculationStatus: React.FC<CalculationStatusProps> = ({
  isLoading,
  error,
  onRetry,
  isRetryable = true,
  isEnsembleModel = false,
  modelType,
  progressProfile,
  currentProgress,
  progressEvents,
}) => {
  if (isLoading) {
    const profile = progressProfile ?? getTrainingProgressProfile(modelType, isEnsembleModel);
    return (
      <TrainingProgressPanel
        profile={profile}
        currentProgress={currentProgress}
        progressEvents={progressEvents}
      />
    );
  }

  if (error) {
    return (
      <div className="rounded-md border border-red-300 bg-red-50 p-4 text-red-700">
        <p className="font-semibold">{isRetryable ? '计算失败' : '提示'}</p>
        <p className="mb-2">{formatTrainingErrorMessage(error)}</p>
        {isRetryable && (
          <Button onClick={onRetry} variant="outline" size="sm">
            重试
          </Button>
        )}
      </div>
    );
  }

  return null;
};

export default CalculationStatus;
