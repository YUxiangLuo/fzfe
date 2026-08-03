import React from 'react';
import ModelMetricsExplanation from '../components/ModelMetricsExplanation';
import ModelMetricsTable from '../components/ModelMetricsTable';
import { useAllModelMetrics } from '../hooks/useAllModelMetrics';

const MODEL_NAME = 'Stacking 融合模型';

const ModelMetricsComparison: React.FC = () => {
  const modelData = useAllModelMetrics();

  return (
    <ModelMetricsTable
      title="模型指标对比"
      models={modelData}
      highlightRow={MODEL_NAME}
      footerNote={<ModelMetricsExplanation />}
    />
  );
};

export default ModelMetricsComparison;
