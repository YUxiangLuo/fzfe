import React from 'react';
import { AlertCircle, RotateCcw, Wrench } from 'lucide-react';
import { useNavigate } from 'react-router';
import type { SelectedBestModel } from '../../../store/experiment/types';
import type {
  ProductionPredictionError,
  ProductionRequestErrorKind,
} from '../../../services/modelLifecycle';
import { getBestModelRetrainingPath } from '../../../utils/modelCatalog';
import { toStudentSafeDetail } from '../../../utils/studentSafeText';

interface ProductionPredictionErrorAlertProps {
  error: ProductionPredictionError;
  selectedBestModel: SelectedBestModel;
  isRetrying: boolean;
  onRetry: () => void | Promise<void>;
}

/**
 * Used only when the message built by `modelLifecycle` cannot be shown — either
 * it is missing or it failed the student-safety gate. Kept per kind so the
 * fallback still tells the student what to do next.
 */
const FALLBACK_MESSAGE_BY_KIND: Record<ProductionRequestErrorKind, string> = {
  timeout: '生成需求预测超时，请稍后重试。',
  busy: '模型服务当前繁忙，请稍后再次点击“重试”。',
  conflict: '当前模型已有训练或预测任务在执行，请稍后再次点击“重试”。',
  missing: '找不到可用于生产预测的模型，请返回结果评估页重新确认所选模型。',
  invalid: '当前实验状态或预测结果不完整，请刷新页面后重试。',
  'invalid-response': '当前实验状态或预测结果不完整，请刷新页面后重试。',
  unknown: '生成需求预测失败，请稍后重试。',
};

/**
 * `modelLifecycle` already maps backend codes to actionable Chinese copy —
 * `PRODUCTION_PREPARATION_STALE` and `PRODUCTION_PREPARATION_REQUIRED` in
 * particular tell the student to press 重试 again, which a generic "please wait"
 * message would contradict. Prefer that message, but never render it
 * unfiltered: the same field can carry raw Python detail on unmapped statuses.
 */
const getStudentErrorMessage = (error: ProductionPredictionError): string => {
  const safeMessage = toStudentSafeDetail(error.message);

  if (error.code === 'MODEL_ARTIFACT_INVALID' || error.recoveryAction === 'retrain') {
    // A dedicated retraining button is rendered below, so the copy only has to
    // explain why retraining is required.
    return safeMessage ?? '已训练模型当前无法用于预测。请返回对应模型页面重新训练后再试。';
  }

  return safeMessage
    ?? FALLBACK_MESSAGE_BY_KIND[error.kind]
    // `kind` is always one of the union members in practice; the guard only
    // keeps an unexpected value from rendering as "undefined".
    ?? '生成需求预测失败，请稍后重试。';
};

const ProductionPredictionErrorAlert: React.FC<ProductionPredictionErrorAlertProps> = ({
  error,
  selectedBestModel,
  isRetrying,
  onRetry,
}) => {
  const navigate = useNavigate();
  const title = error.stage === 'prepare' ? '生产模型准备失败' : '需求预测失败';
  const shouldRetrain = error.recoveryAction === 'retrain';

  return (
    <div className="rounded-lg border border-red-300 bg-red-50 p-4" role="alert">
      <div className="flex items-start gap-3">
        <AlertCircle className="mt-0.5 h-5 w-5 flex-shrink-0 text-red-600" />
        <div className="min-w-0 flex-1">
          <div className="font-semibold text-red-900">{title}</div>
          <p className="mt-1 text-sm leading-6 text-red-800">{getStudentErrorMessage(error)}</p>
          <div className="mt-3">
            {shouldRetrain ? (
              <button
                type="button"
                onClick={() => navigate(getBestModelRetrainingPath(
                  selectedBestModel,
                  error.retrainModelType,
                ))}
                className="inline-flex items-center gap-2 rounded-md bg-red-600 px-4 py-2 text-sm font-medium text-white transition-colors hover:bg-red-700"
              >
                <Wrench className="h-4 w-4" />
                返回对应模型重新训练
              </button>
            ) : (
              <button
                type="button"
                onClick={() => void onRetry()}
                disabled={isRetrying}
                className={`inline-flex items-center gap-2 rounded-md px-4 py-2 text-sm font-medium text-white transition-colors ${
                  isRetrying
                    ? 'cursor-not-allowed bg-gray-400'
                    : 'bg-red-600 hover:bg-red-700'
                }`}
              >
                <RotateCcw className={`h-4 w-4 ${isRetrying ? 'animate-spin' : ''}`} />
                {isRetrying ? '正在重试...' : '重试'}
              </button>
            )}
          </div>
        </div>
      </div>
    </div>
  );
};

export default ProductionPredictionErrorAlert;
