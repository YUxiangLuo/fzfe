import React from 'react';
import { useNavigate } from 'react-router';
import { useExperiment } from '../../contexts/ExperimentContext.zustand';
import { toastEventBus } from '../../utils/toastEventBus';
import { hasCompletedAllSelectedEnsembleModels } from '../../utils/ensembleProgress';
import Button from "../../shared/components/common/Button";
import {
  Scale,
  Sparkles,
  Layers,
  ChevronLeft,
  ChevronRight,
  CheckCircle2,
  PartyPopper,
} from 'lucide-react';

// Full ensemble model list to get details from
const allEnsembleModels = [
  { id: 'weighted_ensemble', name: '加权平均融合', description: '按时间留出残差 MSE 的倒数学习并收缩权重。', icon: Scale, path: '/model/weighted-ensemble/intro' },
  { id: 'boosting_ensemble', name: 'Boosting 融合', description: '异构候选的贪心残差加法链。', icon: Sparkles, path: '/model/boosting-ensemble/intro' },
  { id: 'stacking_ensemble', name: 'Stacking 融合', description: '基于时间顺序折外预测的两层非负线性组合。', icon: Layers, path: '/model/stacking-ensemble/intro' },
];

const ModelCard: React.FC<{ model: any; isCompleted: boolean; onClick: () => void }> = ({ model, isCompleted, onClick }) => {
  return (
    <button
      type="button"
      onClick={onClick}
      aria-label={`进入${model.name}${isCompleted ? '（已完成）' : ''}`}
      className={`relative w-full p-6 rounded-xl border-2 text-left transition-all duration-300 bg-white hover:border-purple-500 hover:shadow-lg cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-purple-500 focus-visible:ring-offset-2 ${
        isCompleted ? 'border-green-500' : 'border-gray-200'
      }`}
    >
      {isCompleted && (
        <div className="absolute top-2 right-2 text-green-500">
          <CheckCircle2 className="w-6 h-6" />
        </div>
      )}
      <div className="flex items-center gap-4">
        <div className="w-12 h-12 rounded-lg flex items-center justify-center bg-purple-50">
          <model.icon className="w-7 h-7 text-purple-600" />
        </div>
        <div>
          <span className="block font-bold text-gray-900">{model.name}</span>
          <p className="text-sm text-gray-500">{model.description}</p>
        </div>
      </div>
    </button>
  );
};

const EnsembleModelSelection: React.FC = () => {
  const navigate = useNavigate();
  const { state, ui, handleEnterEvaluation } = useExperiment();

  // Filter the models to be displayed based on user's selection
  const selectedModelDetails = allEnsembleModels.filter(model => state.selected_ensemble_models.includes(model.id));

  // Check completion status of selected models
  const completionMap: Record<string, boolean> = {
    weighted_ensemble: state.ensemble_weighted_completed,
    boosting_ensemble: state.ensemble_boosting_completed,
    stacking_ensemble: state.ensemble_stacking_completed,
  };

  const allSelectedCompleted = hasCompletedAllSelectedEnsembleModels(state);

  const handlePrevious = () => {
    // Navigate back to the intro flow with a state to indicate the return context
    navigate('/model/ensemble-intro', { state: { returnTo: 'last' } });
  };

  const handleEnterEvaluationClick = async () => {
    try {
      await handleEnterEvaluation();
    } catch (error) {
      console.error('更新评估步骤失败:', error);
      toastEventBus.error('更新评估步骤失败，请稍后重试');
      return;
    }
    navigate('/evaluation');
  };

  const renderModelExecutionView = () => (
    <>
      <div className="bg-white rounded-xl shadow-sm border border-gray-200 p-4 flex-shrink-0">
        <h2 className="text-lg font-semibold text-gray-800">请完成您选择的融合模型</h2>
        <p className="text-sm text-gray-500 mt-1">点击下方的卡片进入每个模型的详细步骤。</p>
      </div>

      <div className="flex-1 min-h-0 overflow-y-auto pr-2">
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4 py-4">
          {selectedModelDetails.map(model => (
            <ModelCard
              key={model.id}
              model={model}
              isCompleted={!!completionMap[model.id]}
              onClick={() => navigate(model.path)}
            />
          ))}
        </div>
      </div>

      <div className="bg-white rounded-xl shadow-sm border border-gray-200 p-4 flex-shrink-0">
        <div className="flex justify-between items-center">
          <button
            onClick={handlePrevious}
            className="flex items-center gap-2 px-6 py-3 bg-gray-100 hover:bg-gray-200 text-gray-700 rounded-lg transition-colors font-medium"
          >
            <ChevronLeft className="w-5 h-5" />
            返回
          </button>
          <div className="flex-1 px-6 text-center">
            <p className="text-sm text-gray-600">
              请完成所有已选模型的学习与训练
            </p>
          </div>
        </div>
      </div>
    </>
  );

  const renderCompletionView = () => (
    <>
      <div className="flex-1 flex flex-col items-center justify-center text-center bg-white rounded-xl shadow-sm border border-gray-200 p-6">
        <PartyPopper className="w-16 h-16 text-green-500 mb-4" />
        <h2 className="text-2xl font-bold text-gray-800 mb-2">恭喜！模型构建阶段已全部完成！</h2>
        <p className="text-gray-600 max-w-md">
          您已完成所有已选基础模型和融合模型的训练。现在可以进入结果评估，在同一评估区间比较误差指标、范围表现和诊断信息。该区间参与模型比较，结论不能替代独立最终测试。
        </p>
      </div>
      <div className="bg-white rounded-xl shadow-sm border border-gray-200 p-4 flex-shrink-0 mt-6">
        <div className="flex justify-between items-center">
          <button
            onClick={handlePrevious}
            className="flex items-center gap-2 px-6 py-3 bg-gray-100 hover:bg-gray-200 text-gray-700 rounded-lg transition-colors font-medium"
          >
            <ChevronLeft className="w-5 h-5" />
            返回
          </button>
          <Button
              onClick={handleEnterEvaluationClick}
              disabled={ui.isSubmitting}
              isLoading={ui.isSubmitting}
              size="lg"
          >
              <span>进入结果评估</span>
              <ChevronRight className="w-5 h-5" />
          </Button>
        </div>
      </div>
    </>
  );

  return (
    <div className="h-full flex flex-col gap-6 py-4">
      {allSelectedCompleted ? renderCompletionView() : renderModelExecutionView()}
    </div>
  );
};

export default EnsembleModelSelection;
