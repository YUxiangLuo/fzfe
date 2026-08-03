import React from 'react';
import {
  LineChart,
  Line,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip,
  Legend,
  ResponsiveContainer,
} from 'recharts';

interface Prediction {
  date: string;
  actual: number;
  predicted: number | null;
  intervalLower?: number | null;
  intervalUpper?: number | null;
}

interface PredictionChartProps {
  data: Prediction[];
  intervalLabel?: string;
}

const PredictionChart: React.FC<PredictionChartProps> = ({
  data,
  intervalLabel = '经验残差或正态近似回退范围',
}) => {
  const hasPredictionInterval = data.some((point) => (
    typeof point.intervalLower === 'number'
    && Number.isFinite(point.intervalLower)
    && typeof point.intervalUpper === 'number'
    && Number.isFinite(point.intervalUpper)
  ));

  return (
    <div style={{ width: '100%', height: 400 }}>
      <ResponsiveContainer width="100%" height={400} minWidth={0}>
        <LineChart
          data={data}
          margin={{
            top: 5,
            right: 30,
            left: 20,
            bottom: 5,
          }}
        >
          <CartesianGrid strokeDasharray="3 3" />
          <XAxis dataKey="date" />
          <YAxis />
          <Tooltip />
          <Legend />
          <Line strokeWidth={4} type="monotone" dataKey="actual" name="实际值" stroke="#8884d8" activeDot={{ r: 8 }} />
          <Line strokeWidth={4} type="monotone" dataKey="predicted" name="预测值" stroke="#82ca9d" />
          {hasPredictionInterval && (
            <Line strokeWidth={2} strokeDasharray="6 4" dot={false} type="monotone" dataKey="intervalUpper" name={`${intervalLabel} · 上界`} stroke="#0ea5e9" />
          )}
          {hasPredictionInterval && (
            <Line strokeWidth={2} strokeDasharray="6 4" dot={false} type="monotone" dataKey="intervalLower" name={`${intervalLabel} · 下界`} stroke="#0ea5e9" />
          )}
        </LineChart>
      </ResponsiveContainer>
    </div>
  );
};

export default PredictionChart;
