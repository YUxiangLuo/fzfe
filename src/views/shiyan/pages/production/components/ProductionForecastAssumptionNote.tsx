import React from 'react';
import { Info, TriangleAlert } from 'lucide-react';
import {
  summarizeFallbackUncertainty,
  type UncertaintyAuditPoint,
} from '../utils/predictionValidator';

interface ProductionForecastAssumptionNoteProps {
  className?: string;
  modelType?: string | null;
  predictions?: readonly UncertaintyAuditPoint[];
  usesLstm?: boolean;
  mayUseLstm?: boolean;
}

const getRefitExplanation = (modelType?: string | null): string => {
  switch (modelType) {
    case 'ensemble_weighted':
      return '加权平均融合会重新拟合各基础模型，但保留模型选择阶段确定的组合权重。';
    case 'ensemble_stacking':
      return 'Stacking 会重新拟合各基础模型，但保留模型选择阶段由折外预测估计的非负 NNLS 系数 β。';
    case 'ensemble_boosting':
      return 'Boosting 会按保存的阶段链重新拟合各阶段，并在生产训练数据上重新估计阶段系数 γ；若某一阶段无法继续改善残差，该阶段及其后续链会被裁剪，因此生产模型链可能与历史评估摘要不同。';
    case 'lstm':
      return 'LSTM 会保留目标字段、附加特征、数值缩放方式和直接多步策略；回看窗口、隐藏单元、批量大小与训练轮数预算会根据生产训练段和预测跨度重新推导。旧的一步递归产物必须先重新训练，不能直接用于生产预测。';
    case 'ma':
    case 'exp':
    case 'arima':
      return '所选基础模型会按已保存的结构与配置重新拟合。';
    default:
      return '系统会按已保存的模型结构与配置重新准备生产预测模型。';
  }
};

const ProductionForecastAssumptionNote: React.FC<ProductionForecastAssumptionNoteProps> = ({
  className = '',
  modelType,
  predictions = [],
  usesLstm = false,
  mayUseLstm = false,
}) => {
  const fallbackSummary = summarizeFallbackUncertainty(predictions);
  const usesOuterEvaluationFloor = predictions.some(
    point => point.uncertainty_reason === 'outer_evaluation_undercoverage_rmse_floor',
  );

  return (
    <div className={`space-y-3 ${className}`}>
      <div className="bg-blue-50 border border-blue-200 rounded-lg p-4">
        <div className="flex items-start space-x-3">
          <Info className="w-5 h-5 text-blue-600 flex-shrink-0 mt-0.5" />
          <div className="text-sm text-blue-800 space-y-2 leading-relaxed">
            <p className="font-semibold text-blue-900">生产预测重拟合与特征说明</p>
            <p>
              生成未来预测前，系统会用<strong>所选历史窗口内、截至外层选择评估期末的全部已观察数据</strong>重新拟合生产预测模型；历史评估表中的回放预测不会被直接当作未来预测。{getRefitExplanation(modelType)}
            </p>
            <p>
              系统会沿用所选模型适用的<strong>结构与配置</strong>，因此在生产计划模块不需要重新选择模型参数，避免评估与未来预测口径不一致。
            </p>
            {(usesLstm || mayUseLstm) && (
              <>
                <p>
                  {usesLstm
                    ? '当前模型包含 LSTM。'
                    : 'Boosting 候选集合包含 LSTM，但阶段选择与生产重拟合都可能将其裁剪；仅凭候选集合不能断言最终保留链包含 LSTM。若最终链包含 LSTM，'}
                  系统会沿用需求预测阶段确定的目标字段、附加特征、数值缩放方式和直接多步策略；网络容量与训练预算会按生产训练段和预测跨度重新推导。旧的一步递归 LSTM 产物必须先重新训练。本教学版本不接收逐期的未来促销、广告、搜索指数、天气等外部变量路径；LSTM 仅使用截至预测起点已经观察到的历史窗口，生成<strong>无未来外生变量情景输入的历史模式外推</strong>。这不是“基线模型”的预测。
                </p>
                <p className="text-xs text-blue-700">
                  真实业务中，应进一步补充未来促销方案、广告预算、节假日与天气等情景假设，再进行条件预测和生产计划优化。
                </p>
              </>
            )}
          </div>
        </div>
      </div>
      {fallbackSummary.fallbackCount > 0 && (
        <div className="flex items-start gap-3 rounded-lg border border-amber-300 bg-amber-50 p-4 text-sm text-amber-900" role="alert">
          <TriangleAlert className="mt-0.5 h-5 w-5 flex-shrink-0 text-amber-600" />
          <div className="space-y-1">
            <p className="font-semibold">{fallbackSummary.fallbackCount} 期误差区间与安全库存标准差使用了回退估计</p>
            <p>
              {usesOuterEvaluationFloor
                ? '外层回放显示原误差范围明显偏窄；系统已把这些期用于安全库存的波动尺度提高到至少外层 RMSE，并重新生成保守范围。该下限仍不构成覆盖率保证，计划还需结合业务压力情景复核。'
                : '可用残差信息不足，这些期的区间和安全库存应结合业务经验复核；历史偏差诊断也不可用。'}
            </p>
            {fallbackSummary.reasons.length > 0 && (
              <p className="text-xs text-amber-700">回退原因：{fallbackSummary.reasons.join('；')}</p>
            )}
          </div>
        </div>
      )}
    </div>
  );
};

export default ProductionForecastAssumptionNote;
