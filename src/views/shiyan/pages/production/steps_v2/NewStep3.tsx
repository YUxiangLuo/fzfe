import React, { useState } from 'react';
import { Target, ArrowRight, Info, BarChart3 } from 'lucide-react';
import { useProductionPlan } from '../ProductionPlanContextV2';
import { useToast } from '../../../shared/hooks/useToast';
import { Toast } from '../../../shared/components/common/Toast';

/**
 * Step 3: 服务水平
 *
 * 按照客户文档重构，教学结构：
 * 1. 服务水平的定义与重要性
 * 2. 服务水平的计算公式与解释
 */
const NewStep3: React.FC = () => {
  const { state, updatePeriod2Data, completeCurrentStep } = useProductionPlan();
  const { toast, showToast, hideToast } = useToast();

  const [hasCalculated, setHasCalculated] = useState(false);

  const period2Demand = state.period2Data.demandForecast ?? 0;
  const period2Stockout = state.period2Data.stockout ?? 0;
  const targetServiceLevel = state.targetServiceLevel ?? 0.95;
  const nearTargetThreshold = Math.max(0, targetServiceLevel - 0.05);

  // 计算服务水平
  const calculateServiceLevel = (): number => {
    if (period2Demand === 0) return 1.0; // 需求为0时，服务水平定义为100%
    return Math.max(0, (period2Demand - period2Stockout) / period2Demand);
  };

  const serviceLevel = hasCalculated ? calculateServiceLevel() : null;

  const handleCalculate = () => {
    setHasCalculated(true);

    // 立即更新MPS表的第2期数据
    const calculatedServiceLevel = calculateServiceLevel();
    updatePeriod2Data({
      ...state.period2Data,
      serviceLevel: calculatedServiceLevel,
    });
  };

  const handleNext = () => {
    if (!hasCalculated) {
      showToast('请先计算计划内模拟服务水平', 'error');
      return;
    }

    const calculatedServiceLevel = calculateServiceLevel();

    // 保存第2期服务水平数据
    updatePeriod2Data({
      ...state.period2Data,
      serviceLevel: calculatedServiceLevel,
    });

    completeCurrentStep();
  };

  return (
    <div className="space-y-6">
      {/* 标题 */}
      <div className="flex items-center space-x-3">
        <div className="w-12 h-12 bg-gradient-to-br from-purple-500 to-pink-600 rounded-full flex items-center justify-center">
          <Target className="w-6 h-6 text-white" />
        </div>
        <div>
          <h3 className="text-xl font-bold text-gray-900">第3步：计划内模拟服务水平</h3>
          <p className="text-sm text-purple-600">供需匹配情景评估</p>
        </div>
      </div>

      {/* 目的和重要性 */}
      <div className="bg-gradient-to-r from-purple-50 to-pink-50 border-l-4 border-purple-500 rounded-lg p-5">
        <h4 className="font-semibold text-purple-900 mb-3 flex items-center space-x-2">
          <Info className="w-5 h-5" />
          <span>目的与重要性</span>
        </h4>
        <div className="space-y-3 text-sm text-purple-800">
          <p>
            <strong>目的：</strong>计算并理解计划内模拟服务水平，评估当前方案在预测需求情景下的供需匹配程度。
          </p>
          <p>
            <strong>重要性：</strong>该指标可帮助发现计划缺口并比较方案，但它基于预测需求，不是未来真实客户服务表现，也不能单独证明计划成功。
          </p>
        </div>
      </div>

      {/* 承上启下 */}
      <div className="bg-blue-50 border border-blue-200 rounded-lg p-4">
        <p className="text-sm text-blue-900">
          前一步计算了<strong>预测需求、产出、库存和模拟缺货</strong>。现在用这些计划值计算<strong>计划内模拟服务水平</strong>，作为比较和调整方案的参考。
        </p>
      </div>

      {/* (1) 服务水平的定义与重要性 */}
      <div className="bg-white border-2 border-purple-200 rounded-lg p-5">
        <div className="flex items-start space-x-3 mb-4">
          <div className="w-8 h-8 bg-purple-500 text-white rounded-full flex items-center justify-center text-sm font-bold flex-shrink-0">1</div>
          <div className="flex-1">
            <h4 className="font-semibold text-gray-800 mb-2">计划内模拟服务水平的定义</h4>
          </div>
        </div>

        <div className="space-y-4">
          {/* 定义 */}
          <div>
            <p className="text-sm text-gray-700 mb-3">
              本页的<strong>计划内模拟服务水平</strong>表示在当前预测需求、库存和产出假设下，计划需求中未形成模拟缺货的比例。
            </p>
            <div className="bg-purple-50 border border-purple-200 rounded-lg p-4">
              <p className="text-sm text-purple-900">
                前一步计算的<strong>模拟缺货量</strong>和<strong>库存量</strong>是该指标的基础。只有未来真实需求和履约结果发生后，才能计算真实服务水平。
              </p>
            </div>
          </div>

          {/* 服务水平的重要性 */}
          <div className="bg-gradient-to-r from-purple-50 to-blue-50 border border-purple-300 rounded-lg p-4">
            <h5 className="font-semibold text-purple-900 mb-3">该模拟指标的用途：</h5>
            <div className="space-y-3">
              <div className="flex items-start space-x-3">
                <div className="w-6 h-6 bg-blue-500 text-white rounded-full flex items-center justify-center text-xs font-bold flex-shrink-0">1</div>
                <div className="flex-1">
                  <div className="font-semibold text-gray-800 text-sm">识别供需缺口</div>
                  <p className="text-sm text-gray-700 mt-1">
                    在相同预测情景下，数值越高表示计划内未覆盖的需求越少。
                  </p>
                </div>
              </div>

              <div className="flex items-start space-x-3">
                <div className="w-6 h-6 bg-green-500 text-white rounded-full flex items-center justify-center text-xs font-bold flex-shrink-0">2</div>
                <div className="flex-1">
                  <div className="font-semibold text-gray-800 text-sm">比较计划方案</div>
                  <p className="text-sm text-gray-700 mt-1">
                    可比较不同产能和投入策略下的模拟结果，但不能直接推断市场份额。
                  </p>
                </div>
              </div>

              <div className="flex items-start space-x-3">
                <div className="w-6 h-6 bg-amber-500 text-white rounded-full flex items-center justify-center text-xs font-bold flex-shrink-0">3</div>
                <div className="flex-1">
                  <div className="font-semibold text-gray-800 text-sm">库存与缺货管理</div>
                  <p className="text-sm text-gray-700 mt-1">
                    与模拟库存和缺货量一起观察，可辅助权衡库存缓冲与供需缺口。
                  </p>
                </div>
              </div>
            </div>
          </div>
        </div>
      </div>

      {/* (2) 服务水平的计算公式与解释 */}
      <div className="bg-white border-2 border-blue-200 rounded-lg p-5">
        <div className="flex items-start space-x-3 mb-4">
          <div className="w-8 h-8 bg-blue-500 text-white rounded-full flex items-center justify-center text-sm font-bold flex-shrink-0">2</div>
          <div className="flex-1">
            <h4 className="font-semibold text-gray-800 mb-2">计划内模拟服务水平公式</h4>
          </div>
        </div>

        <div className="space-y-4">
          {/* 计算公式 */}
          <div className="bg-blue-50 border border-blue-300 rounded-lg p-4">
            <p className="font-semibold text-blue-900 mb-3">本实验使用以下简化公式：</p>
            <div className="bg-white p-4 rounded-lg border-2 border-blue-400 shadow-md">
              <div className="font-mono text-lg font-bold text-blue-900 text-center">
                计划内模拟服务水平 = 1 - (模拟缺货量 / 预测需求量)
              </div>
            </div>
            <p className="text-sm text-blue-800 mt-3">
              在当前预测情景内，该值<strong>越接近 1</strong>，表示计划需求中的模拟缺口越小。它不包含预测偏差和实际执行偏差。
            </p>
          </div>

          {/* 公式解释 */}
          <div>
            <h5 className="font-semibold text-gray-800 mb-2 text-sm">公式解释：</h5>
            <div className="grid md:grid-cols-2 gap-3">
              <div className="bg-red-50 border border-red-200 rounded-lg p-3">
                <div className="font-semibold text-red-900 text-sm mb-1">模拟缺货量</div>
                <p className="text-xs text-red-800">
                  表示当前计划中，期初库存和产出未覆盖预测需求的部分。
                </p>
              </div>
              <div className="bg-green-50 border border-green-200 rounded-lg p-3">
                <div className="font-semibold text-green-900 text-sm mb-1">预测需求量</div>
                <p className="text-xs text-green-800">
                  这是模型对该时期需求的点预测，不是已经观测到的真实需求。
                </p>
              </div>
            </div>
          </div>

          {/* 实例讲解 */}
          <div className="bg-amber-50 border-l-4 border-amber-400 rounded-lg p-4">
            <h5 className="font-semibold text-amber-900 mb-3">📚 实例讲解：</h5>
            <p className="text-sm text-amber-800 mb-3">
              例如，若某月预测需求为 <strong>1000</strong> 单位，计划可供量对应的模拟缺口为 <strong>100</strong> 单位，则计算如下：
            </p>
            <div className="bg-white rounded-lg p-4 border border-amber-300">
              <div className="font-mono text-sm text-gray-800 space-y-1">
                <div>计划内模拟服务水平 = 1 - (模拟缺货量 / 预测需求量)</div>
                <div className="ml-4">= 1 - (100 / 1000)</div>
                <div className="ml-4">= 1 - 0.1</div>
                <div className="ml-4 font-bold text-amber-900">= 0.9 = 90%</div>
              </div>
            </div>
            <p className="text-sm text-amber-800 mt-3">
              这表示该计划在这一预测情景下的模拟服务水平为 <strong>90%</strong>；不能据此断言未来真实需求会有 90% 得到满足。
            </p>
          </div>
        </div>
      </div>

      {/* 与第二步的紧密联系 */}
      <div className="bg-gradient-to-r from-blue-50 to-purple-50 border border-blue-300 rounded-lg p-5">
        <h4 className="font-semibold text-blue-900 mb-3">🔗 与第二步的紧密联系</h4>
        <p className="text-sm text-blue-800 mb-3">
          计划内模拟服务水平直接基于第二步的<strong>预测需求、产出和模拟缺货</strong>。具体来说：
        </p>
        <div className="space-y-2 text-sm text-blue-800">
          <div className="flex items-start space-x-2">
            <span className="text-blue-600">•</span>
            <div>
              <strong>预测需求量：</strong>作为当前计划情景的计算基准。
            </div>
          </div>
          <div className="flex items-start space-x-2">
            <span className="text-blue-600">•</span>
            <div>
              <strong>产出量：</strong>计划产出与预测需求之间的差额会影响模拟缺货量。
            </div>
          </div>
          <div className="flex items-start space-x-2">
            <span className="text-blue-600">•</span>
            <div>
              <strong>模拟缺货量：</strong>模拟缺口越大，计划内模拟服务水平越低。
            </div>
          </div>
        </div>
        <div className="mt-3 p-3 bg-white rounded-lg border border-blue-200">
          <p className="text-sm text-gray-700">
            该指标用于检查当前计划情景是否存在明显供需缺口，并辅助判断是否需要调整产能或投入策略。
          </p>
        </div>
      </div>

      {/* 第2期服务水平计算 */}
      <div className="bg-gradient-to-br from-purple-50 to-blue-50 border-2 border-purple-300 rounded-lg p-5">
        <h4 className="font-semibold text-purple-900 mb-4 flex items-center space-x-2">
          <BarChart3 className="w-5 h-5" />
          <span>第2期计划内模拟服务水平计算</span>
        </h4>

        <div className="space-y-4">
          {/* 数据回顾 */}
          <div>
            <h5 className="text-sm font-semibold text-gray-700 mb-2">数据回顾（来自步骤2）：</h5>
            <div className="grid grid-cols-2 gap-3">
              <div className="bg-white p-3 rounded border border-gray-300">
                <div className="text-xs text-gray-600">第2期预测需求量</div>
                <div className="text-lg font-bold text-gray-900">{period2Demand}</div>
                <div className="text-xs text-gray-500 mt-1">模型预测结果</div>
              </div>
              <div className="bg-red-50 p-3 rounded border border-red-200">
                <div className="text-xs text-red-700">第2期模拟缺货量</div>
                <div className="text-lg font-bold text-red-900">{period2Stockout}</div>
                {period2Stockout === 0 ? (
                  <div className="text-xs text-green-600 mt-1">计划内无模拟缺口</div>
                ) : (
                  <div className="text-xs text-red-600 mt-1">计划内存在模拟缺口</div>
                )}
              </div>
            </div>
          </div>

          {/* 计算按钮 */}
          <button
            type="button"
            onClick={handleCalculate}
            className="w-full px-4 py-3 bg-purple-600 text-white rounded-lg font-medium hover:bg-purple-700 transition-colors flex items-center justify-center space-x-2"
          >
            <Target className="w-5 h-5" />
            <span>计算计划内模拟服务水平</span>
          </button>

          {/* 计算结果 */}
          {hasCalculated && serviceLevel !== null && (
            <div className="space-y-3 animate-fadeIn">
              <div className="border-t-2 border-purple-200 pt-4">
                <h5 className="text-sm font-semibold text-gray-700 mb-3">计算过程：</h5>

                <div className="bg-white border-2 border-purple-300 rounded-lg p-4 space-y-3">
                  <div className="font-mono text-sm text-gray-800 space-y-1">
                    <div>计划内模拟服务水平 = 1 - (模拟缺货量 / 预测需求量)</div>
                    <div className="ml-4">= 1 - ({period2Stockout} / {period2Demand})</div>
                    {period2Demand > 0 && (
                      <>
                        <div className="ml-4">= 1 - {(period2Stockout / period2Demand).toFixed(4)}</div>
                        <div className="ml-4 font-bold text-purple-900 text-lg">
                          = {serviceLevel.toFixed(4)} = {(serviceLevel * 100).toFixed(1)}%
                        </div>
                      </>
                    )}
                  </div>
                </div>

                {/* 结果可视化 */}
                <div className="mt-4">
                  <div className="flex items-center justify-between text-sm text-gray-700 mb-2">
                    <span className="font-semibold">第2期计划内模拟服务水平</span>
                    <span className="font-bold text-lg">{(serviceLevel * 100).toFixed(1)}%</span>
                  </div>
                  <div className="w-full bg-gray-200 rounded-full h-8 overflow-hidden shadow-inner">
                    <div
                      className={`h-full flex items-center justify-center text-sm font-bold text-white transition-all duration-500 ${
                        serviceLevel >= targetServiceLevel
                          ? 'bg-gradient-to-r from-green-500 to-emerald-600'
                          : serviceLevel >= nearTargetThreshold
                          ? 'bg-gradient-to-r from-yellow-500 to-amber-600'
                          : 'bg-gradient-to-r from-red-500 to-rose-600'
                      }`}
                      style={{ width: `${serviceLevel * 100}%` }}
                    >
                      {serviceLevel > 0.15 && `${(serviceLevel * 100).toFixed(1)}%`}
                    </div>
                  </div>
                </div>

                {/* 评估 */}
                <div className="mt-4 p-4 rounded-lg border-2" style={{
                  backgroundColor: serviceLevel >= targetServiceLevel ? '#f0fdf4' : serviceLevel >= nearTargetThreshold ? '#fffbeb' : '#fef2f2',
                  borderColor: serviceLevel >= targetServiceLevel ? '#86efac' : serviceLevel >= nearTargetThreshold ? '#fde047' : '#fca5a5',
                }}>
                  <div className="flex items-center space-x-3">
                    <div className="text-3xl">
                      {serviceLevel >= targetServiceLevel ? '✅' : serviceLevel >= nearTargetThreshold ? '⚠️' : '❌'}
                    </div>
                    <div className="flex-1">
                      <div className="font-semibold text-lg" style={{
                        color: serviceLevel >= targetServiceLevel ? '#166534' : serviceLevel >= nearTargetThreshold ? '#92400e' : '#991b1b',
                      }}>
                        {serviceLevel >= targetServiceLevel ? '达到目标' : serviceLevel >= nearTargetThreshold ? '接近目标' : '需要改进'}
                      </div>
                      <div className="text-sm mt-1" style={{
                        color: serviceLevel >= targetServiceLevel ? '#15803d' : serviceLevel >= nearTargetThreshold ? '#a16207' : '#b91c1c',
                      }}>
                        {serviceLevel >= 1
                          ? '当前预测情景下未出现模拟缺口。'
                          : serviceLevel >= targetServiceLevel
                          ? `本期计划内模拟服务水平达到所选目标（≥${(targetServiceLevel * 100).toFixed(0)}%）。`
                          : serviceLevel >= nearTargetThreshold
                          ? `本期计划内模拟服务水平接近目标 ${(targetServiceLevel * 100).toFixed(0)}%，但仍有差距。`
                          : `本期计划内模拟服务水平低于目标 ${(targetServiceLevel * 100).toFixed(0)}%，可复核产能与投入策略。`}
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
          计划内模拟服务水平把<strong>预测需求、产出、库存和模拟缺货</strong>汇总为一个情景指标。它适合比较计划方案，但真实表现仍需用未来观测需求和履约数据评估。
        </p>
      </div>

      {/* 下一步提示 */}
      {hasCalculated && (
        <div className="bg-green-50 border border-green-200 rounded-lg p-4">
          <p className="text-sm text-green-800">
            已完成第2期计划内模拟服务水平计算，右侧表格已同步更新。请点击“下一步”，学习下一个关键概念：“预测量”。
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
              ? 'bg-gradient-to-r from-purple-600 to-pink-600 text-white hover:from-purple-700 hover:to-pink-700 shadow-lg hover:shadow-xl'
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

export default NewStep3;
