import React from 'react';
import ModelMetricsExplanation from '../components/ModelMetricsExplanation';
import ModelMetricsTable from '../components/ModelMetricsTable';
import { useAllModelMetrics } from '../hooks/useAllModelMetrics';

const ModelComparison: React.FC = () => {
  const modelData = useAllModelMetrics();

  return (
    <ModelMetricsTable
      title="模型指标对比"
      models={modelData}
      highlightRow="ARIMA 模型"
      footerNote={<ModelMetricsExplanation />}
    />
  );
};

export default ModelComparison;
