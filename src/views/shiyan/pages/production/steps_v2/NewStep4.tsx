import React, { useState } from 'react';
import { ArrowRight, Calculator, Info, BarChart2, Shield } from 'lucide-react';
import { useProductionPlan } from '../ProductionPlanContextV2';
import { useToast } from '../../../shared/hooks/useToast';
import { Toast } from '../../../shared/components/common/Toast';
import { calculateSafetyStock as calculateSafetyStockFromStdDev } from '../utils/productionCapacityHelper';
import ProductionBiasDiagnostic from '../components/ProductionBiasDiagnostic';

/**
 * Step 4: 预测量
 *
 * 按照客户文档重构，教学结构：
 * 1. 预测量的定义与重要性
 * 2. 预测量的计算公式与解释
 * 3. 预测量在生产计划中的应用
 */
const NewStep4: React.FC = () => {
  const { state, updatePeriod2Data, completeCurrentStep, fillPeriod1Data } = useProductionPlan();
  const { toast, showToast, hideToast } = useToast();

  const [hasCalculated, setHasCalculated] = useState(false);

  const period2Demand = state.period2Data.demandForecast ?? 0;
  const targetServiceLevel = state.targetServiceLevel;
  const safetyStockZScore = state.safetyStockZScore;

  const calculateSafetyStock = (): number => {
    const secondPrediction = state.predictions?.[1];
    if (!secondPrediction || safetyStockZScore == null) {
      throw new Error('缺少第2期预测或目标服务水平，无法计算安全库存');
    }
    return calculateSafetyStockFromStdDev(secondPrediction.std_dev, safetyStockZScore);
  };

  const period2StdDev = state.predictions?.[1]?.std_dev ?? 0;

  const safetyStock = hasCalculated ? calculateSafetyStock() : null;
  const forecastQuantity = hasCalculated && safetyStock !== null
    ? period2Demand + safetyStock
    : null;

  const handleCalculate = () => {
    setHasCalculated(true);

    // 立即更新MPS表的第2期数据
    const calculatedSafetyStock = calculateSafetyStock();
    updatePeriod2Data({
      ...state.period2Data,
      safetyStock: calculatedSafetyStock,
    });

    // 第1期是标准化参考期，安全库存固定为0，避免与“第一期预测量=需求量”的教学口径冲突。
    if (state.period1Data.safetyStock !== 0) {
      fillPeriod1Data({
        ...state.period1Data,
        safetyStock: 0,
      });
    }
  };

  const handleNext = () => {
    if (!hasCalculated) {
      showToast('请先计算安全库存和预测量', 'error');
      return;
    }

    const calculatedSafetyStock = calculateSafetyStock();

    // 保存第2期数据
    updatePeriod2Data({
      ...state.period2Data,
      safetyStock: calculatedSafetyStock,
    });

    completeCurrentStep();
  };

  return (
    <div className="space-y-6">
      {/* 标题 */}
      <div className="flex items-center space-x-3">
        <div className="w-12 h-12 bg-gradient-to-br from-amber-500 to-orange-600 rounded-full flex items-center justify-center">
          <BarChart2 className="w-6 h-6 text-white" />
        </div>
        <div>
          <h3 className="text-xl font-bold text-gray-900">第4步：预测量</h3>
          <p className="text-sm text-amber-600">需求预测与库存缓冲</p>
        </div>
      </div>

      {/* 目的和重要性 */}
      <div className="bg-gradient-to-r from-amber-50 to-orange-50 border-l-4 border-amber-500 rounded-lg p-5">
        <h4 className="font-semibold text-amber-900 mb-3 flex items-center space-x-2">
          <Info className="w-5 h-5" />
          <span>目的与重要性</span>
        </h4>
        <div className="space-y-3 text-sm text-amber-800">
          <p>
            <strong>目的：</strong>按本实验公式计算预测量，为下一步投入量规划提供一致的计算依据。
          </p>
          <p>
            <strong>重要性：</strong>预测量结合需求点预测和安全库存，是生产计划的重要输入。它可用于比较资源与库存方案，但不能消除预测误差或保证不会过量、短缺。
          </p>
        </div>
      </div>

      {/* 承上启下 */}
      <div className="bg-blue-50 border border-blue-200 rounded-lg p-4">
        <p className="text-sm text-blue-900">
          前几步讨论了<strong>预测需求、产出、库存、模拟缺货和计划内模拟服务水平</strong>。现在进一步计算<strong>预测量</strong>，即需求点预测与库存缓冲之和。
        </p>
      </div>

      {/* (1) 预测量的定义与重要性 */}
      <div className="bg-white border-2 border-amber-200 rounded-lg p-5">
        <div className="flex items-start space-x-3 mb-4">
          <div className="w-8 h-8 bg-amber-500 text-white rounded-full flex items-center justify-center text-sm font-bold flex-shrink-0">1</div>
          <div className="flex-1">
            <h4 className="font-semibold text-gray-800 mb-2">预测量的定义与重要性</h4>
          </div>
        </div>

        <div className="space-y-4">
          {/* 定义 */}
          <div>
            <p className="text-sm text-gray-700 mb-3">
              本实验中的<strong>预测量</strong>等于需求点预测加安全库存，是后续投入量计算的计划参考值。最终生产安排还需考虑期初库存、历史缺口、产能和执行约束。
            </p>
          </div>

          {/* 预测量的重要性 */}
          <div className="bg-gradient-to-r from-amber-50 to-orange-50 border border-amber-300 rounded-lg p-4">
            <h5 className="font-semibold text-amber-900 mb-3">预测量的重要性：</h5>
            <div className="space-y-3">
              <div className="flex items-start space-x-3">
                <div className="w-6 h-6 bg-blue-500 text-white rounded-full flex items-center justify-center text-xs font-bold flex-shrink-0">1</div>
                <div className="flex-1">
                  <div className="font-semibold text-gray-800 text-sm">形成生产参考</div>
                  <p className="text-sm text-gray-700 mt-1">
                    预测量为生产计划提供统一的需求与缓冲口径。
                  </p>
                </div>
              </div>

              <div className="flex items-start space-x-3">
                <div className="w-6 h-6 bg-green-500 text-white rounded-full flex items-center justify-center text-xs font-bold flex-shrink-0">2</div>
                <div className="flex-1">
                  <div className="font-semibold text-gray-800 text-sm">库存管理</div>
                  <p className="text-sm text-gray-700 mt-1">
                    结合库存与成本约束，可用预测量比较不同库存缓冲方案。
                  </p>
                </div>
              </div>

              <div className="flex items-start space-x-3">
                <div className="w-6 h-6 bg-purple-500 text-white rounded-full flex items-center justify-center text-xs font-bold flex-shrink-0">3</div>
                <div className="flex-1">
                  <div className="font-semibold text-gray-800 text-sm">风险控制</div>
                  <p className="text-sm text-gray-700 mt-1">
                    安全库存提供计划缓冲，但风险是否降低仍取决于误差分布和真实执行情况。
                  </p>
                </div>
              </div>
            </div>
          </div>
        </div>
      </div>

      {/* (2) 预测量的计算公式与解释 */}
      <div className="bg-white border-2 border-blue-200 rounded-lg p-5">
        <div className="flex items-start space-x-3 mb-4">
          <div className="w-8 h-8 bg-blue-500 text-white rounded-full flex items-center justify-center text-sm font-bold flex-shrink-0">2</div>
          <div className="flex-1">
            <h4 className="font-semibold text-gray-800 mb-2">预测量的计算公式与解释</h4>
          </div>
        </div>

        <div className="space-y-4">
          {/* 引言 */}
          <p className="text-sm text-gray-700">
            在实际生产中，预测量通常由两个关键部分组成：<strong>需求预测结果</strong>和<strong>安全库存</strong>。在前面的步骤中，已经提到，需求预测结果是基于历史数据和市场趋势的分析结果，而安全库存是为了应对需求波动和供应链不确定性而设立的额外库存。
          </p>

          {/* 计算公式 */}
          <div className="bg-blue-50 border border-blue-300 rounded-lg p-4">
            <p className="font-semibold text-blue-900 mb-3">预测量的计算公式：</p>
            <div className="bg-white p-4 rounded-lg border-2 border-blue-400 shadow-md">
              <div className="font-mono text-lg font-bold text-blue-900 text-center">
                预测量 = 需求预测结果 + 安全库存
              </div>
            </div>
          </div>

          {/* 安全库存计算方法 */}
          <div className="bg-purple-50 border border-purple-300 rounded-lg p-4">
            <h5 className="font-semibold text-purple-900 mb-3 flex items-center space-x-2">
              <Shield className="w-5 h-5" />
              <span>安全库存的计算方法：</span>
            </h5>
            <div className="bg-white p-3 rounded border border-purple-300 mb-3">
              <div className="font-mono text-sm text-gray-800 text-center">
                安全库存 = max(0, round(Z × 规划波动尺度))
              </div>
            </div>
            <div className="text-xs text-purple-800 space-y-1">
              <div>• <strong>目标服务水平</strong>：您在第1步选择了 {targetServiceLevel == null ? '未设置' : `${(targetServiceLevel * 100).toFixed(0)}%`}，对应 Z = {safetyStockZScore ?? '未设置'}。</div>
              <div>• <strong>规划波动尺度</strong>：通常使用历史校准误差标准差；外层范围观察明显偏窄时，系统至少采用外层 RMSE 作为保守下限。</div>
              <div>• <strong>提前期</strong>：本实验固定为 1 个月（√L = 1），不作为可变计算输入。</div>
              <div className="mt-2 text-xs bg-purple-100 border-l-4 border-purple-400 pl-3 py-2 rounded">
                这是客户需求文档指定的简化公式。目标服务水平是规划参数，不等同于对未来真实服务水平作保证。
              </div>
            </div>
          </div>

          {/* 细节解释 */}
          <div>
            <h5 className="font-semibold text-gray-800 mb-2 text-sm">细节解释：</h5>
            <div className="space-y-2">
              <div className="bg-green-50 border border-green-200 rounded-lg p-3">
                <div className="font-semibold text-green-900 text-sm mb-1">需求预测结果</div>
                <p className="text-xs text-green-800">
                  这是基于市场分析、历史数据以及其他预测模型得出的未来需求量。它反映了企业对未来市场需求的预期。
                </p>
              </div>
              <div className="bg-amber-50 border border-amber-200 rounded-lg p-3">
                <div className="font-semibold text-amber-900 text-sm mb-1">安全库存</div>
                <p className="text-xs text-amber-800">
                  安全库存是在需求点预测之外增加的计划缓冲，用于降低预测偏高或偏低带来的供需风险，但不能保证不发生真实缺货。
                </p>
              </div>
            </div>
          </div>

          {/* 实例讲解 */}
          <div className="bg-green-50 border-l-4 border-green-400 rounded-lg p-4">
            <h5 className="font-semibold text-green-900 mb-3">📚 实例讲解：</h5>
            <p className="text-sm text-green-800 mb-3">
              例如，假设在某一月份的需求预测结果为 <strong>1000</strong> 单位，安全库存为 <strong>200</strong> 单位，那么该月份的预测量计算如下：
            </p>
            <div className="bg-white rounded-lg p-4 border border-green-300">
              <div className="font-mono text-sm text-gray-800 space-y-1">
                <div>预测量 = 需求预测结果 + 安全库存</div>
                <div className="ml-4">= 1000 + 200</div>
                <div className="ml-4 font-bold text-green-900">= 1200 单位</div>
              </div>
            </div>
            <p className="text-sm text-green-800 mt-3">
              这表示该月份的计划参考量为 <strong>1200</strong> 单位；实际投入与产出还要结合库存、产能和执行约束确定。
            </p>
          </div>

          {/* 与前几步的关联 */}
          <div className="bg-blue-50 border border-blue-200 rounded-lg p-4">
            <p className="text-sm text-blue-900">
              预测量的计算直接依赖于<strong>需求点预测</strong>、所选目标对应的 <strong>Z 值</strong>和系统给出的<strong>规划波动尺度</strong>。
            </p>
          </div>
        </div>
      </div>

      {/* (3) 预测量在生产计划中的应用 */}
      <div className="bg-white border-2 border-green-200 rounded-lg p-5">
        <div className="flex items-start space-x-3 mb-4">
          <div className="w-8 h-8 bg-green-500 text-white rounded-full flex items-center justify-center text-sm font-bold flex-shrink-0">3</div>
          <div className="flex-1">
            <h4 className="font-semibold text-gray-800 mb-2">预测量在生产计划中的应用</h4>
          </div>
        </div>

        <div className="space-y-4">
          <p className="text-sm text-gray-700">
            预测量是制定生产计划的一项输入，会影响投入量计算和资源配置，但不是对未来需求或最终产出的确定性结论。
          </p>

          <div className="space-y-3">
            <div className="flex items-start space-x-3">
              <div className="w-6 h-6 bg-blue-500 text-white rounded-full flex items-center justify-center text-xs font-bold flex-shrink-0">1</div>
              <div className="flex-1">
                <div className="font-semibold text-gray-800 text-sm">指导生产投入</div>
                <p className="text-sm text-gray-700 mt-1">
                  预测量提供计划参考，企业可结合库存、产能和成本约束安排任务与资源。
                </p>
              </div>
            </div>

            <div className="flex items-start space-x-3">
              <div className="w-6 h-6 bg-green-500 text-white rounded-full flex items-center justify-center text-xs font-bold flex-shrink-0">2</div>
              <div className="flex-1">
                <div className="font-semibold text-gray-800 text-sm">控制库存与成本</div>
                <p className="text-sm text-gray-700 mt-1">
                  通过情景比较评估库存与缺口，有助于在库存成本和供需风险之间做权衡。
                </p>
              </div>
            </div>
          </div>
        </div>
      </div>

      {/* 第2期预测量计算 */}
      <div className="bg-gradient-to-br from-amber-50 to-orange-50 border-2 border-amber-300 rounded-lg p-5">
        <h4 className="font-semibold text-amber-900 mb-4 flex items-center space-x-2">
          <Calculator className="w-5 h-5" />
          <span>第2期预测量计算</span>
        </h4>

        <div className="space-y-4">
          {/* 参数回顾 */}
          <div>
            <h5 className="text-sm font-semibold text-gray-700 mb-2">已知数据：</h5>
            <div className="grid grid-cols-2 gap-3">
              <div className="bg-white p-3 rounded border border-gray-300">
                <div className="text-xs text-gray-600">目标服务水平</div>
                <div className="text-lg font-bold text-gray-900">{targetServiceLevel == null ? '未设置' : `${(targetServiceLevel * 100).toFixed(0)}%`}</div>
                <div className="text-xs text-gray-500">Z = {safetyStockZScore ?? '未设置'}</div>
              </div>
              <div className="bg-blue-50 p-3 rounded border border-blue-200">
                <div className="text-xs text-blue-700">第2期需求预测</div>
                <div className="text-lg font-bold text-blue-900">{period2Demand}</div>
              </div>
            </div>
          </div>

          <ProductionBiasDiagnostic
            predictions={state.predictions ?? []}
            zScore={safetyStockZScore}
            focusIndex={1}
          />

          {/* 计算按钮 */}
          <button
            type="button"
            onClick={handleCalculate}
            className="w-full px-4 py-3 bg-amber-600 text-white rounded-lg font-medium hover:bg-amber-700 transition-colors flex items-center justify-center space-x-2"
          >
            <Calculator className="w-5 h-5" />
            <span>计算安全库存和预测量</span>
          </button>

          {/* 计算结果 */}
          {hasCalculated && safetyStock !== null && forecastQuantity !== null && (
            <div className="space-y-3 animate-fadeIn">
              <div className="border-t-2 border-amber-200 pt-4">
                <h5 className="text-sm font-semibold text-gray-700 mb-3">计算过程：</h5>

                {/* 步骤1：获取规划波动尺度 */}
                <div className="bg-white border border-gray-300 rounded-lg p-4 mb-3">
                  <div className="text-sm font-semibold text-gray-800 mb-2">步骤1：获取参数</div>
                  <div className="font-mono text-sm text-gray-700 space-y-1">
                    <div>目标服务水平对应 Z = {safetyStockZScore}</div>
                    <div>规划波动尺度 σ = {period2StdDev.toFixed(1)}</div>
                    <div>固定提前期 L = 1 个月</div>
                  </div>
                </div>

                {/* 步骤2：计算安全库存 */}
                <div className="bg-purple-50 border border-purple-300 rounded-lg p-4 mb-3">
                  <div className="text-sm font-semibold text-purple-900 mb-2">步骤2：计算安全库存</div>
                  <div className="font-mono text-sm text-purple-800 space-y-1">
                    <div>安全库存 = max(0, round(Z × σ))</div>
                    <div className="ml-4">= max(0, round({safetyStockZScore} × {period2StdDev.toFixed(1)}))</div>
                    <div className="ml-4 font-bold text-purple-900">≈ {safetyStock}（取整）</div>
                  </div>
                </div>

                {/* 步骤3：计算预测量 */}
                <div className="bg-green-50 border-2 border-green-400 rounded-lg p-4">
                  <div className="text-sm font-semibold text-green-900 mb-2">步骤3：计算预测量</div>
                  <div className="font-mono text-sm text-green-800 space-y-1">
                    <div>预测量 = 需求预测结果 + 安全库存</div>
                    <div className="ml-4">= {period2Demand} + {safetyStock}</div>
                    <div className="ml-4 font-bold text-green-900 text-lg">= {forecastQuantity}</div>
                  </div>
                </div>

                {/* 结果可视化 */}
                <div className="mt-4 p-4 bg-gradient-to-r from-blue-50 to-green-50 border-2 border-green-300 rounded-lg">
                  <h5 className="text-sm font-semibold text-gray-800 mb-3">📊 预测量构成可视化：</h5>

                  <div className="space-y-2">
                    {/* 需求预测部分 */}
                    <div>
                      <div className="flex justify-between text-xs text-gray-600 mb-1">
                        <span>需求预测结果</span>
                        <span>{period2Demand} ({forecastQuantity > 0 ? ((period2Demand / forecastQuantity) * 100).toFixed(1) : '0.0'}%)</span>
                      </div>
                      <div className="w-full bg-gray-200 rounded-full h-6 overflow-hidden">
                        <div
                          className="h-full bg-gradient-to-r from-blue-500 to-blue-600 flex items-center justify-center text-xs font-bold text-white"
                          style={{ width: `${forecastQuantity > 0 ? (period2Demand / forecastQuantity) * 100 : 0}%` }}
                        >
                          需求预测 {period2Demand}
                        </div>
                      </div>
                    </div>

                    {/* 安全库存部分 */}
                    <div>
                      <div className="flex justify-between text-xs text-gray-600 mb-1">
                        <span>安全库存（应对不确定性）</span>
                        <span>{safetyStock} ({forecastQuantity > 0 ? ((safetyStock / forecastQuantity) * 100).toFixed(1) : '0.0'}%)</span>
                      </div>
                      <div className="w-full bg-gray-200 rounded-full h-6 overflow-hidden">
                        <div
                          className="h-full bg-gradient-to-r from-amber-500 to-orange-600 flex items-center justify-center text-xs font-bold text-white"
                          style={{ width: `${forecastQuantity > 0 ? (safetyStock / forecastQuantity) * 100 : 0}%` }}
                        >
                          安全库存 {safetyStock}
                        </div>
                      </div>
                    </div>

                    {/* 总预测量 */}
                    <div className="pt-2 border-t-2 border-gray-300">
                      <div className="flex justify-between items-center">
                        <span className="text-sm font-semibold text-gray-800">总预测量</span>
                        <span className="text-2xl font-bold text-green-700">{forecastQuantity}</span>
                      </div>
                    </div>
                  </div>
                </div>
              </div>
            </div>
          )}
        </div>
      </div>

      {/* 总结 */}
      <div className="bg-blue-50 border-l-4 border-blue-500 rounded-lg p-4">
        <h4 className="font-semibold text-blue-900 mb-2">💡 关键理解</h4>
        <p className="text-sm text-blue-800 mb-2">
          预测量由<strong>需求点预测</strong>与按所选目标服务水平计算的<strong>安全库存</strong>共同构成，并直接影响生产安排和库存管理。历史偏差只作为诊断提示，不会自动修正点预测或客户指定公式；实际业务仍需结合缺货成本、库存成本与预测漂移持续校准。
        </p>
      </div>

      {/* 下一步提示 */}
      {hasCalculated && (
        <div className="bg-green-50 border border-green-200 rounded-lg p-4">
          <p className="text-sm text-green-800">
            ✓ 已完成第2期的预测量计算，右侧表格已同步更新。请点击“下一步”，我们来学习最后一个核心变量：“投入量”。
          </p>
        </div>
      )}

      {/* 下一步按钮 */}
      <div className="flex justify-end pt-4">
        <button
          type="button"
          onClick={handleNext}
          disabled={!hasCalculated}
          className={`flex items-center space-x-2 px-6 py-3 rounded-lg font-medium transition-all ${
            hasCalculated
              ? 'bg-gradient-to-r from-amber-600 to-orange-600 text-white hover:from-amber-700 hover:to-orange-700 shadow-lg hover:shadow-xl'
              : 'bg-gray-300 text-gray-500 cursor-not-allowed'
          }`}
        >
          <span>下一步</span>
          <ArrowRight className="w-5 h-5" />
        </button>
      </div>

      {toast && (
        <Toast
          message={toast.message}
          type={toast.type}
          onClose={hideToast}
        />
      )}
    </div>
  );
};

export default NewStep4;
