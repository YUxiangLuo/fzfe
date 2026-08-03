import React from 'react';
import OuterSelectionAssessmentNote from './OuterSelectionAssessmentNote';

const ModelMetricsExplanation: React.FC = () => (
  <>
    <OuterSelectionAssessmentNote className="mb-4" />
    <h4 className="text-base font-semibold text-gray-800 mb-3">指标说明</h4>
    <div className="space-y-2 text-gray-700 text-sm">
      <div className="flex items-start gap-3">
        <span className="font-semibold text-blue-600 min-w-[4rem]">RMSE</span>
        <span>均方根误差，与销量单位相同，并会更重地惩罚大误差；只宜在同一目标、同一评估区间下比较，越小表示误差越小</span>
      </div>
      <div className="flex items-start gap-3">
        <span className="font-semibold text-green-700 min-w-[4rem]">MAE</span>
        <span>平均绝对误差，与销量单位相同，表示平均偏离量；只宜在同一目标、同一评估区间下比较，越小表示误差越小</span>
      </div>
      <div className="flex items-start gap-3">
        <span className="font-semibold text-indigo-600 min-w-[4rem]">R²</span>
        <span>
          决定系数，最高为 1；在同一评估区间内越高通常越好。它可为负，表示不如“始终预测该评估区间均值”的事后参照；该参照是 R² 定义的一部分，不是可部署的预测模型。不同评估区间之间不宜直接比较。实际值恒定时，本系统约定完全预测正确为 1，否则为 0
        </span>
      </div>
    </div>
  </>
);

export default ModelMetricsExplanation;
