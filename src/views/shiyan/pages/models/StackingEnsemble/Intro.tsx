import React from 'react';

const Intro: React.FC = () => {
  return (
    <div className="space-y-6">
      <div>
        <h3 className="text-2xl font-bold text-gray-800 mb-3">Stacking 融合 - 方法步骤</h3>
      </div>

      <div className="p-6 bg-gradient-to-br from-teal-50 to-emerald-50 rounded-lg border border-teal-200 shadow-sm">
        <h4 className="text-lg font-semibold text-gray-800 mb-3">两层架构</h4>
        <p className="text-gray-800 leading-relaxed text-base">
          Stacking 通常分为两层：第一层是<span className="font-semibold text-teal-700">基础学习器</span>，第二层是<span className="font-semibold text-emerald-700">元学习器</span>。元学习器以基础学习器的折外预测作为输入，学习如何组合这些预测。
        </p>
      </div>

      <div className="p-6 bg-gradient-to-br from-blue-50 to-cyan-50 rounded-lg border border-blue-200 shadow-sm">
        <h4 className="text-lg font-semibold text-gray-800 mb-3">方法原理</h4>
        <p className="text-gray-800 leading-relaxed text-base">
          常见 Stacking 会使用折外预测（out-of-fold，简称 OOF）训练元模型。普通随机 K 折不满足销量预测的时间因果顺序；本系统把元模型训练段切成最多 3 个扩展窗口滚动起点折，每个折外预测点只由该点以前的数据训练成员。
        </p>
        <div className="mt-4 space-y-2 rounded-lg border border-blue-200 bg-white p-4 text-sm leading-6 text-gray-700">
          <p className="font-semibold text-gray-900">训练与推断使用不同的预测矩阵</p>
          <p className="font-mono text-center text-gray-900">
            β = argmin<sub>β≥0</sub> ||Z<sub>OOF</sub>β − y<sub>OOF</sub>||<sub>2</sub>
          </p>
          <p className="font-mono text-center text-gray-900">
            新样本预测：ŷ<sub>*</sub> = z<sub>*</sub><sup>T</sup>β
          </p>
          <p>
            Z<sub>OOF</sub> 是元模型训练段上的时间顺序折外预测矩阵；z<sub>*</sub> 是各成员对同一个新时点给出的预测向量。
            因此，训练时不会把成员的样本内拟合值直接交给元模型，推断时也不会把训练矩阵 Z<sub>OOF</sub> 当作新样本输入。
          </p>
        </div>
      </div>

      <div className="p-6 bg-gradient-to-br from-green-50 to-lime-50 rounded-lg border border-green-200 shadow-sm">
        <h4 className="text-lg font-semibold text-gray-800 mb-3">方法特点</h4>
        <ul className="space-y-2 text-gray-800 leading-relaxed text-base list-disc list-inside">
          <li>可组合多个不同类型的基础模型，利用它们可能存在的互补预测信号；是否改善仍需用统一评估区间确认</li>
          <li>使用严格按时间顺序生成的折外预测，避免把成员样本内拟合值直接交给元模型</li>
          <li>成员互补且元模型训练样本足够时具有改进潜力，但不保证优于单模型或简单平均</li>
        </ul>
      </div>

      <div className="p-5 bg-sky-50 rounded-lg border border-sky-200">
        <h4 className="text-base font-semibold text-gray-800 mb-3">本系统实现说明</h4>
        <p className="text-gray-700 leading-relaxed text-base mb-3">
          本系统按时间顺序拆分成员训练前缀、元模型训练段和更晚的选择后校准段。元模型训练段至少保留“成员数 + 2”个折外预测点；少于 20 与 5K 中较大者时明确标为教学演示模式，其中 K 是成员数。元模型求解无截距非负最小二乘（NNLS），成员预测高度共线或矩阵近奇异时加入轻度岭式稳定项，系数不强制总和为 1。
        </p>
        <p className="text-gray-700 leading-relaxed text-base">
          每个折外预测折只继承用户选择的 MA 窗口、ES 的 α、ARIMA 的 d 与 LSTM 特征和数值缩放方式；ARIMA 阶数和 LSTM 隐藏配置按该折前缀重算。元模型冻结后，成员以包含元模型训练段的更长前缀重拟合，并只在后续不重叠校准段产生经验残差；不会复用元模型拟合残差。统一评估区间的实际值不参与元模型训练或校准。
        </p>
      </div>
    </div>
  );
};

export default Intro;
