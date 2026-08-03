import React from 'react';

const LSTMMethodInfo: React.FC = () => {
  return (
    <div className="space-y-6">
      <div>
        <h3 className="text-2xl font-bold text-gray-800 mb-4">LSTM 构建方法说明</h3>
      </div>

      <div className="p-6 bg-gradient-to-br from-blue-50 to-cyan-50 rounded-lg border border-blue-200 shadow-sm">
        <p className="text-gray-800 leading-relaxed text-base mb-4">
          构建 LSTM 模型的流程包括以下几个步骤：
        </p>
        <p className="text-gray-800 leading-relaxed text-base">
          首先进行<strong>数据准备</strong>：系统识别数值与类别字段，自动把目标销量作为历史数值输入；统一评估区间不会参与预处理器拟合。标准模式选择训练轮数时，临时预处理器和临时网络容量都只依据内部验证起点前可见的数据；选定轮数后再用完整训练区间重新推导最终容量，并拟合预处理器和网络。随后按回看窗口切出历史序列，以未来连续 h 期销量作为标签。
        </p>
      </div>

      <div className="p-6 bg-gradient-to-br from-purple-50 to-pink-50 rounded-lg border border-purple-200 shadow-sm">
        <p className="text-gray-800 leading-relaxed text-base mb-3">
          定义<strong>模型架构</strong>时，需要确定输入特征数量、历史窗口、隐藏单元数以及输出步数。本系统使用单层 LSTM 加线性输出层，并用可用监督窗口数约束参数总量。
        </p>
        <p className="text-gray-800 leading-relaxed text-base">
          设训练点数为 N、预测跨度为 h、编码后特征数为 f：系统先把 ⌊N / 4⌋ 限制在 2–12，得到候选回看窗口，再为至少 4 个监督窗口让出空间；单层网络参数量按 P = 4u(u + f + 1) + (u + 1)h 计算，并从 u ∈ {'{2, 4, 8, 16}'} 中选择不超过数据预算的最大隐藏单元数。教学演示模式最多使用 4 个隐藏单元。
        </p>
      </div>

      <div className="p-6 bg-gradient-to-br from-green-50 to-emerald-50 rounded-lg border border-green-200 shadow-sm">
        <p className="text-gray-800 leading-relaxed text-base mb-4">
          使用<strong>均方误差（MSE）</strong>作为损失函数，<strong>Adam 优化器</strong>进行参数优化。网络优化时的 MSE 在缩放后的目标空间计算；页面展示的 RMSE、MAE 会先把预测还原到销量单位再计算。
        </p>
        <p className="text-gray-800 leading-relaxed text-base">
          <strong>系统内部训练参数</strong>包括动态回看窗口、隐藏单元、批量大小、最大轮数和早停耐心值；它们由样本窗数、预测跨度与特征维度确定，训练页只让用户选择数值缩放方式和输入特征。
        </p>
      </div>

      <div className="p-6 bg-gradient-to-br from-sky-50 to-blue-50 rounded-lg border border-sky-200 shadow-sm">
        <p className="text-gray-800 leading-relaxed text-base">
          <strong>本系统实现说明：</strong>训练评估与生产预测都采用直接多步预测，一次性输出整个预测区间。预测输入只包含截止点前由当前数据规模推导出的最近历史窗口，不读取未来特征路径。窗口不足时明确报错，不改用另一种预测策略。
        </p>
      </div>

      <div className="p-6 bg-gradient-to-br from-amber-50 to-orange-50 rounded-lg border border-amber-200 shadow-sm">
        <p className="text-gray-800 leading-relaxed text-base mb-3">
          <strong>训练过程</strong>：标准模式把末段监督窗口作为单独留出的内部时间验证段，并隔离 h − 1 个相邻窗口以降低标签重叠泄漏；同一验证段既用于根据验证损失选择训练轮数，也用于后续残差诊断。选定轮数后，以该轮数在全部窗口重拟合最终模型。仅当监督窗口至少有 20 个，并且留出内部验证段与 h − 1 个隔离窗口后仍有至少 4 个选择训练窗口时，才启用标准模式；否则进入不宣称验证性能的教学演示模式。
        </p>
        <p className="text-gray-800 leading-relaxed text-base">
          残差标准差 σ、2.5%–97.5% 经验残差分位范围和 99% 上侧压力偏移，来自上述同一内部时间验证段中，临时模型在各预测步上未截断的“实际值 − 预测值”残差；经验分位数会保留稳定偏差，但该范围不声明 95% 覆盖保证，而且最终模型还会重拟合。教学演示模式没有单独留出的内部时间验证残差，会明确标记为训练历史回退估计。
        </p>
      </div>

      <div className="p-5 bg-indigo-50 rounded-lg border border-indigo-200">
        <h4 className="text-base font-semibold text-gray-800 mb-3">LSTM 模型优势</h4>
        <div className="space-y-2 text-gray-700 leading-relaxed text-base">
          <p>
            <strong>长期依赖捕捉能力：</strong>LSTM 的门控记忆结构能够缓解传统 RNN 在长序列上的梯度消失，使模型更有机会学习较长时间跨度的依赖，但不能保证完全消除该问题。本系统当前实际输入的回看窗口限制为 2–12 期，因此这里不表示模型会读取任意长的历史。
          </p>
          <p>
            <strong>灵活的特征处理：</strong>可以使用一个或多个历史特征，并学习它们与销量之间的非线性关系；额外特征是否有帮助仍需用评估结果判断。
          </p>
          <p>
            <strong>配置随数据调整：</strong>本系统会按样本窗数、预测跨度和特征维度约束网络容量与训练轮数，但这种规则不能保证得到全局最优配置。
          </p>
        </div>
      </div>
    </div>
  );
};

export default LSTMMethodInfo;
