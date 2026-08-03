import React from 'react';

const Intro: React.FC = () => {
  return (
    <div className="space-y-6">
      <div>
        <h3 className="text-2xl font-bold text-gray-800 mb-4">Boosting 融合 - 方法步骤</h3>
      </div>

      <div className="p-6 bg-gradient-to-br from-orange-50 to-amber-50 rounded-lg border border-orange-200 shadow-sm">
        <h4 className="text-lg font-semibold text-gray-800 mb-3">Boosting 与残差提升</h4>
        <p className="text-gray-800 leading-relaxed text-base mb-4">
          Boosting 的核心思想是把多个学习器串行叠加，让后续阶段重点修正前面阶段没有解释好的部分。经典 Boosting 常强调弱学习器；本系统使用的异构候选不一定是传统意义上的弱学习器。
        </p>
        <p className="text-gray-800 leading-relaxed text-base mb-4">
          AdaBoost 是经典代表，它通过调整样本权重关注难预测样本。本系统面向时间序列销量预测，基础模型通常不支持样本权重，因此采用残差提升：每一轮训练候选模型去拟合当前残差，并选择内部选择段残差下降最多的模型加入加法组合。
        </p>
        <p className="text-gray-800 leading-relaxed text-base">
          在平方误差损失下，拟合残差可以理解为梯度提升的一个直观版本；本系统保留“逐步修正误差”的教学核心，同时兼容 MA、ES、ARIMA、LSTM 等异构时间序列模型。
        </p>
      </div>

      <div className="p-6 bg-gradient-to-br from-blue-50 to-cyan-50 rounded-lg border border-blue-200 shadow-sm">
        <h4 className="text-lg font-semibold text-gray-800 mb-3">算法流程</h4>
        <div className="space-y-3 text-gray-800 leading-relaxed text-base">
          <div className="flex gap-3">
            <span className="flex-shrink-0 w-6 h-6 bg-blue-500 text-white rounded-full flex items-center justify-center text-sm font-bold">1</span>
            <p className="pt-0.5">按时间顺序拆分训练前缀、选择段和更晚的选择后校准段；在前缀拟合训练均值、上一期延续基线和可用时的同季延续基线，并按选择段 RMSE 确定第 0 阶段。</p>
          </div>
          <div className="flex gap-3">
            <span className="flex-shrink-0 w-6 h-6 bg-blue-500 text-white rounded-full flex items-center justify-center text-sm font-bold">2</span>
            <p className="pt-0.5">计算当前组合模型的有符号残差（实际值 − 当前预测值）。</p>
          </div>
          <div className="flex gap-3">
            <span className="flex-shrink-0 w-6 h-6 bg-blue-500 text-white rounded-full flex items-center justify-center text-sm font-bold">3</span>
            <p className="pt-0.5">遍历候选基础模型，分别训练它们拟合当前残差。</p>
          </div>
          <div className="flex gap-3">
            <span className="flex-shrink-0 w-6 h-6 bg-blue-500 text-white rounded-full flex items-center justify-center text-sm font-bold">4</span>
            <p className="pt-0.5">选择内部选择段残差 RMSE 最低且达到相对改善阈值的模型；同一种模型类型可以重复入选。</p>
          </div>
          <div className="flex gap-3">
            <span className="flex-shrink-0 w-6 h-6 bg-blue-500 text-white rounded-full flex items-center justify-center text-sm font-bold">5</span>
            <p className="pt-0.5">重复残差计算和候选选择，最多 min(2K，选择样本数 − 1) 轮，或在改善不足时提前停止；K 为候选基础模型类型数。</p>
          </div>
          <div className="flex gap-3">
            <span className="flex-shrink-0 w-6 h-6 bg-blue-500 text-white rounded-full flex items-center justify-center text-sm font-bold">6</span>
            <p className="pt-0.5">在完整训练区间重训：第 0 阶段基线与最终销量截断为非负，残差阶段保留有符号输出；某级重估系数为 0 时裁剪后续链。</p>
          </div>
          <div className="flex gap-3">
            <span className="flex-shrink-0 w-6 h-6 bg-blue-500 text-white rounded-full flex items-center justify-center text-sm font-bold">7</span>
            <p className="pt-0.5">内部选择链在读取时间留出段实际值前冻结；系统先用该段之前的历史重拟合候选链并生成留出残差。随后完整训练重拟合会把该留出段重新纳入训练并重估 γ；只有两次最终保留的链结构一致时才采用该段残差。</p>
          </div>
        </div>
      </div>

      <div className="p-5 bg-green-50 rounded-lg border border-green-200">
        <h4 className="text-base font-semibold text-gray-800 mb-3">方法特点</h4>
        <div className="space-y-2 text-gray-700 leading-relaxed text-base">
          <p>
            <strong>残差修正：</strong>后续模型重点学习前面模型尚未解释的误差。
          </p>
          <p>
            <strong>异构互补：</strong>可以用不同类型模型逐步修正线性、平滑或非线性误差。
          </p>
          <p>
            <strong>误差改善潜力：</strong>如果残差含有其他候选模型可学习的结构，组合可能降低留出误差；若选择段太短或主要是噪声，也可能退化。
          </p>
        </div>
      </div>

      <div className="p-5 bg-sky-50 rounded-lg border border-sky-200">
        <h4 className="text-base font-semibold text-gray-800 mb-3">本系统实现说明</h4>
        <p className="text-gray-700 leading-relaxed text-base mb-3">
          页面中的 Boosting 指残差提升融合，不是 AdaBoost。第 0 阶段从训练均值、上一期延续基线和可用时的同季延续基线中选择；若首轮没有残差候选达到改善阈值，系统会合法保留基线并返回空链。短选择段要求至少 5% 相对改善，其余要求 1%；同一选择段反复用于贪心选择仍可能产生选择过拟合。
        </p>
        <p className="text-gray-700 leading-relaxed text-base mb-3">
          候选只继承用户选择的 MA 窗口、ES 的 α、ARIMA 的 d，以及 LSTM 的特征与数值缩放方式；ARIMA 阶数与 LSTM 隐藏配置针对每轮当前目标和数据段重算。所有候选阶段都拟合基线尚未解释的有符号残差并保留负修正。
        </p>
        <p className="text-gray-700 leading-relaxed text-base">
          更新训练段残差时，序列开头尚无样本内拟合值的位置按“零修正”处理，即保留原残差。例如 MA 必须先凑满完整窗口，LSTM 必须先凑满回看窗口；系统不会为这些位置临时改用较短窗口或读取未来值。
        </p>
        <p className="mt-3 text-gray-700 leading-relaxed text-base">
          内部选择链在读取更晚时间留出段的实际值前已经冻结。系统先用留出段之前的历史重拟合同一候选结构并生成组合残差，再把该留出段纳入完整训练重拟合、重新估计非负系数 γ，并可能按完整训练结果裁链。系统完整应用线搜索得到的 γ，之后不再乘额外收缩因子（shrinkage 因子为 1.0）；这与现代树模型 Boosting 常用的小学习率收缩是不同的实现选择。只有留出重拟合与完整重拟合最终保留的链结构一致时，才采用该段残差；否则明确回退。由于最终系数已经吸收留出段实际值，这只是经验误差范围，不是与最终拟合严格独立的校准，也不声明名义覆盖保证；统一评估区间的实际值不参与校准或重拟合。
        </p>
      </div>
    </div>
  );
};

export default Intro;
