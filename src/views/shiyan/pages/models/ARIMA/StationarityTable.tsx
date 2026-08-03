import React from 'react';
import { AlertTriangle, CheckCircle, Lightbulb } from 'lucide-react';
import type { AdfStationarityRow } from '../../../contexts/ExperimentContext.zustand';
import CalculationStatus from '../components/CalculationStatus';
import { getRecommendedDifferencingOrder } from './adfGuidance';

export interface StationarityTableProps {
  adfResults: AdfStationarityRow[];
  isLoading: boolean;
  error: string | null;
  onRetry: () => void;
}

const formatNumber = (value: number | null | undefined, fractionDigits = 3) =>
  typeof value === "number" ? value.toFixed(fractionDigits) : "—";

const formatPValue = (value: number | null | undefined) => {
  if (typeof value !== "number") return "—";
  if (value < 0.001) return "< 0.001";
  return value.toFixed(3);
};

const StationarityTable: React.FC<StationarityTableProps> = ({ adfResults, isLoading, error, onRetry }) => {
  const status = <CalculationStatus isLoading={isLoading} error={error} onRetry={onRetry} modelType="adf" />;
  if (isLoading || error) {
    return status;
  }

  const recommendedD = getRecommendedDifferencingOrder(adfResults);

  return (
    <div className="space-y-6">
      {status}
      <div>
        <h3 className="text-2xl font-bold text-gray-800 mb-3">ADF 单位根检验表</h3>
        <p className="text-gray-600 text-base leading-relaxed">
          以下是 d = 0、1、2 的 ADF 检验结果。p 值越小，反对“存在单位根”零假设的证据越强；这不是直接“接受平稳假设”。本系统检验含常数项，以 AIC 自动选择滞后长度，并在表中显示实际滞后数和有效样本数。
        </p>
      </div>

      <div className="overflow-x-auto">
        <table className="min-w-full divide-y divide-gray-200 border border-gray-200 rounded-lg">
          <thead className="bg-gradient-to-r from-blue-50 to-indigo-50">
            <tr>
              <th className="px-6 py-4 text-left text-sm font-semibold text-gray-700 uppercase tracking-wider border-b-2 border-gray-300">
                差分阶数 d
              </th>
              <th className="px-6 py-4 text-center text-sm font-semibold text-gray-700 uppercase tracking-wider border-b-2 border-gray-300">
                ADF 统计量
              </th>
              <th className="px-6 py-4 text-center text-sm font-semibold text-gray-700 uppercase tracking-wider border-b-2 border-gray-300">
                p 值
              </th>
              <th className="px-6 py-4 text-center text-sm font-semibold text-gray-700 uppercase tracking-wider border-b-2 border-gray-300">
                滞后数 / 有效样本数
              </th>
              <th className="px-6 py-4 text-center text-sm font-semibold text-gray-700 uppercase tracking-wider border-b-2 border-gray-300">
                ADF 证据（建议）
              </th>
              <th className="px-6 py-4 text-center text-sm font-semibold text-gray-700 uppercase tracking-wider border-b-2 border-gray-300">
                临界值（1%、5%、10%）
              </th>
            </tr>
          </thead>
          <tbody className="bg-white divide-y divide-gray-200">
            {adfResults.length > 0 ? (
              adfResults.map((row) => (
                <tr
                  key={row.diff_order}
                  className={`hover:bg-gray-50 transition-colors ${row.stationary ? "bg-green-50/50" : ""}`}
                >
                  <td className="px-6 py-4 whitespace-nowrap text-sm font-semibold text-gray-800">
                    <span>d = {row.diff_order}</span>
                    {row.diff_order === recommendedD && (
                      <span className="ml-2 inline-flex rounded-full bg-blue-100 px-2 py-0.5 text-xs font-semibold text-blue-700">
                        建议起点
                      </span>
                    )}
                  </td>
                  <td className="px-6 py-4 whitespace-nowrap text-sm text-center text-gray-700">
                    {formatNumber(row.statistic)}
                  </td>
                  <td className="px-6 py-4 whitespace-nowrap text-sm text-center text-gray-700">
                    {formatPValue(row.p_value)}
                  </td>
                  <td className="px-6 py-4 whitespace-nowrap text-sm text-center">
                    {`${formatNumber(row.used_lags, 0)} / ${formatNumber(row.n_obs, 0)}`}
                  </td>
                  <td className="px-6 py-4 whitespace-nowrap text-sm text-center">
                    {row.stationary ? (
                      <span className="inline-flex items-center gap-1 text-green-700 font-semibold">
                        <CheckCircle className="w-4 h-4" /> 有较强证据
                      </span>
                    ) : (
                      <span className="text-gray-600">证据不足</span>
                    )}
                  </td>
                  <td className="px-6 py-4 whitespace-nowrap text-xs text-center text-gray-600">
                    {`${formatNumber(row.critical_values["1%"])} / ${formatNumber(row.critical_values["5%"])} / ${formatNumber(row.critical_values["10%"])}`}
                  </td>
                </tr>
              ))
            ) : (
              <tr>
                <td colSpan={6} className="text-center py-8 text-gray-500">
                  暂无检验结果
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </div>

      {recommendedD === null ? (
        <div className="flex items-start gap-3 rounded-lg border border-amber-300 bg-amber-50 p-5 text-amber-900">
          <AlertTriangle className="mt-0.5 h-5 w-5 flex-shrink-0" />
          <div>
            <h4 className="font-semibold">当前没有差分阶数在 5% 水平提供足够的反单位根证据</h4>
            <p className="mt-1 text-sm leading-relaxed">
              这表示当前数据未能拒绝单位根零假设，不等于已经证明序列不平稳。您仍可继续选择 d = 0、1 或 2，并在训练后结合残差诊断复核。
            </p>
          </div>
        </div>
      ) : (
        <div className="flex items-start gap-3 rounded-lg border border-blue-200 bg-blue-50 p-5 text-blue-900">
          <Lightbulb className="mt-0.5 h-5 w-5 flex-shrink-0" />
          <div>
            <h4 className="font-semibold">系统建议从满足 5% 证据阈值的最小阶数 d = {recommendedD} 开始</h4>
            <p className="mt-1 text-sm leading-relaxed">
              这是基于当前 ADF 设定的非阻断建议。您可以选择其他合法阶数，并应结合时间图、业务结构和训练后的残差诊断作最终判断。
            </p>
          </div>
        </div>
      )}

      <div className="p-5 bg-blue-50 rounded-lg border border-blue-200">
        <h4 className="text-base font-semibold text-gray-800 mb-3">证据解释：</h4>
        <div className="space-y-2 text-gray-700 text-sm">
          <p>• <strong>p 值 &lt; 0.05</strong>：可拒绝单位根零假设，是支持该差分阶数的证据</p>
          <p>• <strong>p 值 ≥ 0.05</strong>：不能拒绝单位根零假设，但不能据此证明序列不平稳</p>
          <p>• <strong>ADF 统计量小于相应显著性水平的临界值</strong>：在该水平拒绝单位根零假设</p>
          <p>• ADF 是辅助证据，不是是否允许 ARIMA 建模的许可门槛</p>
        </div>
      </div>
    </div>
  );
};

export default StationarityTable;
