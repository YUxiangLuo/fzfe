import React from 'react';
import { CheckSquare, GitCompare, Target, ClipboardCheck, TrendingUp } from 'lucide-react';

const Intro: React.FC = () => {
  return (
    <div className="space-y-6">
      <div>
        <h3 className="text-2xl font-bold text-gray-800 mb-3">ARIMA 模型 - 方法步骤</h3>
        <p className="text-gray-600 text-base leading-relaxed">
          ARIMA 模型的一般步骤为：
        </p>
      </div>

      <div className="space-y-4 mt-8">
        <div className="flex gap-4 p-5 bg-gradient-to-r from-blue-50 to-blue-100/50 rounded-lg border border-blue-200 shadow-sm hover:shadow-md transition-shadow">
          <div className="flex-shrink-0 w-10 h-10 bg-blue-500 text-white rounded-full flex items-center justify-center font-bold text-lg">
            1
          </div>
          <div className="flex-1 pt-1">
            <div className="flex items-center gap-2 mb-1">
              <CheckSquare className="w-5 h-5 text-blue-600" />
              <p className="text-gray-800 font-medium"><strong>平稳性检验：</strong>使用 ADF 单位根检验评估原始数据反对单位根零假设的证据。</p>
            </div>
          </div>
        </div>

        <div className="flex gap-4 p-5 bg-gradient-to-r from-indigo-50 to-indigo-100/50 rounded-lg border border-indigo-200 shadow-sm hover:shadow-md transition-shadow">
          <div className="flex-shrink-0 w-10 h-10 bg-indigo-500 text-white rounded-full flex items-center justify-center font-bold text-lg">
            2
          </div>
          <div className="flex-1 pt-1">
            <div className="flex items-center gap-2 mb-1">
              <GitCompare className="w-5 h-5 text-indigo-600" />
              <p className="text-gray-800 font-medium"><strong>差分处理：</strong>若反对单位根的证据不足，可尝试非季节差分，使序列更接近平稳，再重新检验。</p>
            </div>
          </div>
        </div>

        <div className="flex gap-4 p-5 bg-gradient-to-r from-purple-50 to-purple-100/50 rounded-lg border border-purple-200 shadow-sm hover:shadow-md transition-shadow">
          <div className="flex-shrink-0 w-10 h-10 bg-purple-500 text-white rounded-full flex items-center justify-center font-bold text-lg">
            3
          </div>
          <div className="flex-1 pt-1">
            <div className="flex items-center gap-2 mb-1">
              <Target className="w-5 h-5 text-purple-600" />
              <p className="text-gray-800 font-medium"><strong>选择 p、q：</strong>教科书通常借助 ACF/PACF 与信息准则识别阶数；本系统在固定 d 下执行一次以 AICc 为目标的逐步搜索来选择 p、q。</p>
            </div>
          </div>
        </div>

        <div className="flex gap-4 p-5 bg-gradient-to-r from-pink-50 to-pink-100/50 rounded-lg border border-pink-200 shadow-sm hover:shadow-md transition-shadow">
          <div className="flex-shrink-0 w-10 h-10 bg-pink-500 text-white rounded-full flex items-center justify-center font-bold text-lg">
            4
          </div>
          <div className="flex-1 pt-1">
            <div className="flex items-center gap-2 mb-1">
              <ClipboardCheck className="w-5 h-5 text-pink-600" />
              <p className="text-gray-800 font-medium"><strong>参数估计与检查：</strong>检查胜出模型收敛状态；必要时提高迭代上限重试，并用自由度修正的 Ljung–Box 检验记录残差白噪声诊断。</p>
            </div>
          </div>
        </div>

        <div className="flex gap-4 p-5 bg-gradient-to-r from-green-50 to-green-100/50 rounded-lg border border-green-200 shadow-sm hover:shadow-md transition-shadow">
          <div className="flex-shrink-0 w-10 h-10 bg-green-500 text-white rounded-full flex items-center justify-center font-bold text-lg">
            5
          </div>
          <div className="flex-1 pt-1">
            <div className="flex items-center gap-2 mb-1">
              <TrendingUp className="w-5 h-5 text-green-600" />
              <p className="text-gray-800 font-medium"><strong>模型预测：</strong>生成多步 ARIMA 预测，并将最终销量点预测按 max(0, ŷ) 截断。</p>
            </div>
          </div>
        </div>
      </div>

      <div className="p-5 bg-amber-50 rounded-lg border border-amber-200">
        <h4 className="text-base font-semibold text-gray-800 mb-3">“移动平均”术语辨析</h4>
        <p className="text-gray-700 leading-relaxed text-base">
          本页 ARIMA 的 MA(q) 建模历史创新项（即模型的一步预测误差），不对最近 q 期观测值求算术平均。本系统另设的移动平均法才会先用最近 n 期观测值的算术平均预测下一期。两者不是同一种算法。
        </p>
      </div>

      <div className="p-5 bg-sky-50 rounded-lg border border-sky-200">
        <h4 className="text-base font-semibold text-gray-800 mb-3">本系统实现说明</h4>
        <p className="text-gray-700 leading-relaxed text-base">
          ARIMA 的教科书流程通常结合平稳性检验、ACF/PACF、信息准则和残差诊断。本系统实现非季节 ARIMA：用户固定 d，系统按差分后有效样本量限制 p、q，并执行一次以 AICc 为目标的逐步搜索；逐步搜索不会穷举全部组合。除页面明确标注的零创新确定性边界案例外，胜出模型必须收敛；该边界案例只接受有限的确定性预测，不代表一般随机 ARIMA 已正常收敛。原始销量点预测按 max(0, ŷ) 截断；名义 95% 区间仍来自未截断的 ARIMA 分布。若点预测被截断为 0 且原区间完全低于 0，展示区间只把上界扩至 0 以包含该业务截断点，负下尾保持不变，因此它不是截断正态区间。
        </p>
      </div>
    </div>
  );
};

export default Intro;
