import React from 'react';

const Intro: React.FC = () => {
  return (
    <div className="space-y-6">
      <div>
        <h3 className="text-2xl font-bold text-gray-800 mb-4">加权平均融合 - 方法步骤</h3>
      </div>

      <div className="p-6 bg-gradient-to-br from-purple-50 to-pink-50 rounded-lg border border-purple-200 shadow-sm">
        <h4 className="text-lg font-semibold text-gray-800 mb-3">基于选择段残差 MSE 的倒数加权</h4>
        <p className="text-gray-800 leading-relaxed text-base mb-4">
          这种方法是一种可解释的组合预测权重确定方法。它借鉴逆方差加权思想，通过内部时间选择段残差均方误差的大小确定权重，即对 MSE 较小的模型赋予较高的候选权重。
        </p>
        <p className="text-gray-800 leading-relaxed text-base">
          MSE 反映误差平方的平均大小。与只看去均值后的残差方差相比，MSE 还会保留系统性高估或低估造成的误差；只有残差近似无偏时，它才与误差方差接近。
        </p>
      </div>

      <div className="p-6 bg-gradient-to-br from-blue-50 to-cyan-50 rounded-lg border border-blue-200 shadow-sm">
        <h4 className="text-lg font-semibold text-gray-800 mb-3">公式说明</h4>
        <div className="space-y-4 text-gray-800 leading-relaxed text-base">
          <div>
            <p className="mb-2">其中，MSE<sub>i</sub> 即模型 i 在内部选择段上的残差均方误差：</p>
            <div className="bg-white p-4 rounded border border-blue-200 font-mono text-center">
              MSE<sub>i</sub> = (1 / n) Σ(y<sub>实际</sub> − y<sub>预测,i</sub>)<sup>2</sup>
            </div>
          </div>

          <div>
            <p className="mb-2">模型 i 的权重 w<sub>i</sub> 计算公式为：</p>
            <div className="bg-white p-4 rounded border border-blue-200 font-mono text-center">
              v<sub>i</sub> = [1 / (MSE<sub>i</sub> + ε)] / Σ[1 / (MSE<sub>j</sub> + ε)]
              <br />w<sub>i</sub> = ρv<sub>i</sub> + (1 - ρ) / K，ρ = n / (n + K + 1)
            </div>
            <p className="mt-2 text-sm text-gray-700">
              其中 n 是选择样本数，K 是基础模型数，ρ 是控制候选权重向等权组合收缩程度的可靠度系数。
            </p>
          </div>

          <div>
            <p className="mb-2">最终预测值为各模型预测值的加权平均：</p>
            <div className="bg-white p-4 rounded border border-blue-200 font-mono text-center">
              y<sub>最终</sub> = Σ(w<sub>i</sub> × y<sub>i</sub>)
            </div>
          </div>
        </div>
      </div>

      <div className="p-5 bg-green-50 rounded-lg border border-green-200">
        <h4 className="text-base font-semibold text-gray-800 mb-3">方法特点</h4>
        <div className="space-y-2 text-gray-700 leading-relaxed text-base">
          <p>
            <strong>训练期数据驱动权重：</strong>系统根据内部时间选择段的残差 MSE 计算一次权重；产物用于预测时权重保持固定，只有重新训练才会更新。
          </p>
          <p>
            <strong>分散模型风险：</strong>当成员误差不完全同步时，组合可能比单一成员更稳定；这不是必然保证。
          </p>
          <p>
            <strong>组合规则直观：</strong>权重计算和加权推断易于理解；完整训练仍需多次拟合所选成员，包含 LSTM 时计算开销并不低。
          </p>
        </div>
      </div>

      <div className="p-5 bg-sky-50 rounded-lg border border-sky-200">
        <h4 className="text-base font-semibold text-gray-800 mb-3">本系统实现说明</h4>
        <p className="text-gray-700 leading-relaxed text-base mb-3">
          系统按时间顺序拆分成员训练前缀、权重选择段和更晚的选择后校准段。先用带数据尺度稳定项 ε 的 1 / MSE 得到候选权重，再按选择样本数计算可靠度系数并向等权组合收缩，避免短选择段把权重几乎全押在单一成员。本实现仍不估计成员误差协方差。
        </p>
        <p className="text-gray-700 leading-relaxed text-base">
          内部选择只继承用户选择的 MA 窗口、ES 的 α、ARIMA 的 d，以及 LSTM 的特征与数值缩放方式。ARIMA 阶数和 LSTM 的回看窗口、容量、批大小、轮数都按当前前缀重新推导。权重冻结后，成员用包含选择段的更长前缀重拟合，并只在后续不重叠校准段产生组合残差；统一评估区间的实际值不参与权重或校准。样本不足时明确回退，不复用选择残差。
        </p>
      </div>
    </div>
  );
};

export default Intro;
