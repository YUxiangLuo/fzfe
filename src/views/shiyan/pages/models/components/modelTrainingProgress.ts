export type ModelProgressProfileKey =
  | 'adf'
  | 'ma'
  | 'es'
  | 'arima'
  | 'lstm'
  | 'weighted_avg'
  | 'boosting'
  | 'stacking'
  | 'ensemble'
  | 'generic';

export interface TrainingProgressStep {
  label: string;
  description: string;
  weight?: number;
}

export interface TrainingProgressProfile {
  title: string;
  subtitle: string;
  estimate: string;
  accent: 'blue' | 'indigo' | 'purple' | 'emerald' | 'amber';
  steps: TrainingProgressStep[];
  tip?: string;
}

const BASE_FINAL_STEPS: TrainingProgressStep[] = [
  { label: '生成评估预测', description: '生成评估区间预测，并将最终销量点预测截断到不小于 0。', weight: 1.1 },
  { label: '计算评估指标', description: '用非负截断后的同一预测计算残差、RMSE、MAE、R² 等指标。', weight: 0.9 },
  { label: '保存模型产物', description: '写入实验模型文件，并等待系统整理训练结果。', weight: 0.9 },
];

export const TRAINING_PROGRESS_PROFILES: Record<ModelProgressProfileKey, TrainingProgressProfile> = {
  generic: {
    title: '模型任务执行中',
    subtitle: '系统正在处理当前模型任务，请保持页面打开。',
    estimate: '通常需要数秒到数分钟',
    accent: 'blue',
    steps: [
      { label: '提交训练请求', description: '校验实验状态、模型参数和训练窗口。', weight: 0.8 },
      { label: '加载实验数据', description: '读取当前行业、企业、产品对应的数据片段。', weight: 0.9 },
      { label: '执行模型计算', description: '调用模型训练程序并等待结果。', weight: 2.5 },
      ...BASE_FINAL_STEPS,
    ],
  },
  adf: {
    title: 'ADF 平稳性检验中',
    subtitle: '系统正在对训练序列进行不同差分阶数的平稳性检验。',
    estimate: '通常需要十几秒',
    accent: 'indigo',
    steps: [
      { label: '准备训练序列', description: '截取训练区间的销量时间序列。', weight: 0.8 },
      { label: '执行差分检验', description: '对 d = 0、1、2 分别执行含常数项的 ADF 检验，并以 AIC 自动选择检验滞后。', weight: 2.2 },
      { label: '解释 ADF 证据', description: 'p < 0.05 时可拒绝单位根零假设；否则只表示当前证据不足，不等于证明序列不平稳，也不会禁止合法差分阶数。', weight: 0.9 },
      { label: '保存检验结果', description: '将可用的平稳性检验结果写入实验记录。', weight: 0.8 },
    ],
  },
  ma: {
    title: '移动平均模型计算中',
    subtitle: '系统正在按时间窗口计算移动平均预测并评估效果。',
    estimate: '通常需要数秒',
    accent: 'blue',
    steps: [
      { label: '校验时间窗口', description: '确认窗口是 2 到训练样本数之间的整数。', weight: 0.7 },
      { label: '加载训练数据', description: '读取训练区间和评估区间的销量序列。', weight: 0.8 },
      { label: '计算移动平均', description: '取最近 n 期均值递推多步，最终销量点预测按 max(0, ŷ) 截断。', weight: 1.4 },
      ...BASE_FINAL_STEPS,
    ],
  },
  es: {
    title: '指数平滑模型训练中',
    subtitle: '系统正在拟合指数平滑模型并生成评估预测。',
    estimate: '通常需要数秒',
    accent: 'emerald',
    steps: [
      { label: '校验平滑系数', description: '确认 α 参数和实验数据窗口有效。', weight: 0.7 },
      { label: '加载训练数据', description: '读取训练区间和评估区间的销量序列。', weight: 0.8 },
      { label: '拟合指数平滑', description: '固定用户给定的 α 并估计初始水平；多步保持末尾水平，同时按 ETS 公式展宽不确定性。', weight: 1.5 },
      ...BASE_FINAL_STEPS,
    ],
  },
  arima: {
    title: 'ARIMA p、q 阶数搜索中',
    subtitle: '系统正在进行 AICc 参数搜索、收敛检查、残差诊断和评估预测。',
    estimate: '通常需要几十秒',
    accent: 'indigo',
    steps: [
      { label: '校验差分阶数', description: '确认 d 值、训练样本和评估窗口有效。', weight: 0.8 },
      { label: 'AICc 参数搜索', description: '在随有效样本量调整的边界内运行一次非季节逐步搜索。', weight: 3.2 },
      { label: '收敛检查', description: '必要时提高迭代上限重拟合完全相同的模型规格。', weight: 1.0 },
      { label: '残差诊断', description: '记录自由度修正的 Ljung–Box 白噪声检验。', weight: 0.8 },
      ...BASE_FINAL_STEPS,
    ],
    tip: '点预测截断为非负；名义 95% 区间来自未截断的 ARIMA 分布，必要时只扩至截断后的零点。模型不包含季节项。',
  },
  lstm: {
    title: 'LSTM 模型训练中',
    subtitle: '系统正在完成特征处理、神经网络训练和评估。',
    estimate: '通常需要几十秒到数分钟',
    accent: 'purple',
    steps: [
      { label: '分析字段类型', description: '识别数值、类别和目标字段，准备训练输入。', weight: 0.9 },
      { label: '缩放、编码与构造序列', description: '仅用训练区间拟合缩放器和编码器，构造历史窗口与直接多步标签。', weight: 1.4 },
      { label: '构建神经网络', description: '按参数预算创建单层 LSTM 和长度等于预测跨度的输出层，并配置 Adam 优化器。', weight: 1.0 },
      { label: '动态轮数训练', description: '标准模式以时间验证损失执行早停并选择轮数，再在全部窗口重拟合；小样本会标记为教学演示。', weight: 4.2 },
      ...BASE_FINAL_STEPS,
    ],
    tip: '逆缩放后的销量点预测截断为非负；只读取历史窗口，不读取未来特征路径。',
  },
  ensemble: {
    title: '融合模型训练中',
    subtitle: '系统正在整合多个基础模型的预测结果，计算过程相对复杂。',
    estimate: '可能需要几分钟',
    accent: 'purple',
    steps: [
      { label: '检查基础模型', description: '确认所选基础模型均已完成且版本匹配，并读取产物中记录的配置。', weight: 1.0 },
      { label: '生成基础预测', description: '训练或复用基础模型，生成内部选择或验证段及统一评估区间预测。', weight: 3.8 },
      { label: '计算融合结果', description: '组合多个基础模型输出，得到最终融合预测。', weight: 2.0 },
      ...BASE_FINAL_STEPS,
    ],
    tip: '融合模型需要多次调用基础模型。任务执行时无需重复提交；刷新后系统会尝试恢复已经提交的任务。',
  },
  weighted_avg: {
    title: '加权平均融合训练中',
    subtitle: '系统正在基于内部选择段残差计算基础模型权重并生成加权预测。',
    estimate: '可能需要几分钟',
    accent: 'purple',
    steps: [
      { label: '检查基础模型', description: '只读取用户选择的成员配置；隐藏参数将在当前数据段重算。', weight: 1.0 },
      { label: '生成选择段预测', description: '动态留出时间选择段并在前缀重拟合，ARIMA 阶数与 LSTM 配置重新推导。', weight: 3.0 },
      { label: '计算模型权重', description: '按选择段 MSE 倒数计算候选权重，再依据样本可靠度系数向等权收缩。', weight: 1.3 },
      { label: '选择后校准与完整组合', description: '冻结权重后用更晚的不重叠校准段估计经验范围；再以完整训练段成员生成统一评估区间组合。', weight: 2.5 },
      ...BASE_FINAL_STEPS,
    ],
    tip: '加权平均会多次调用基础模型。任务执行时无需重复提交；刷新后系统会尝试恢复已经提交的任务。',
  },
  stacking: {
    title: 'Stacking 融合训练中',
    subtitle: '系统正在训练基础模型、构建元模型并生成最终预测。',
    estimate: '可能需要几分钟',
    accent: 'purple',
    steps: [
      { label: '检查基础模型', description: '确认产物版本并读取用户选择的成员配置。', weight: 1.0 },
      { label: '生成扩展窗口折外预测', description: '在最多 3 个扩展窗口折上重拟合成员，每个元模型训练点只使用更早历史。', weight: 3.3 },
      { label: '训练元模型', description: '求解非负无截距最小二乘（NNLS）；高度共线时加入轻度岭式稳定项。', weight: 1.4 },
      { label: '时间留出校准并生成评估预测', description: '冻结元模型后使用更晚时间留出段；完整训练段成员再生成统一评估区间组合。', weight: 2.6 },
      ...BASE_FINAL_STEPS,
    ],
    tip: 'Stacking 需要基础模型与元模型两层训练，耗时通常比单模型更长。',
  },
  boosting: {
    title: 'Boosting 融合训练中',
    subtitle: '系统正在按残差学习方式逐轮选择基础模型并组合预测。',
    estimate: '可能需要几分钟',
    accent: 'amber',
    steps: [
      { label: '检查基础模型', description: '读取用户选择的成员配置，并按数据推导选择段、校准段和最大轮数。', weight: 1.0 },
      { label: '选择第 0 阶段基线', description: '在内部选择段比较训练均值、上一期延续基线，以及可用时的同季延续基线。', weight: 1.0 },
      { label: '逐轮残差学习', description: '沿用核心配置拟合基线剩余的有符号残差；无足够改善时合法保留基线。', weight: 4.2 },
      { label: '留出诊断与完整重拟合', description: '选择链先冻结并生成时间留出残差；随后把该段纳入完整重拟合并重估系数，链结构不一致时回退。', weight: 2.0 },
      ...BASE_FINAL_STEPS,
    ],
    tip: 'Boosting 会逐轮训练和评估候选模型，训练时间会随轮数和基础模型数量增加。',
  },
};

export const getTrainingProgressProfile = (
  modelType?: ModelProgressProfileKey,
  isEnsembleModel = false,
): TrainingProgressProfile => {
  if (modelType && TRAINING_PROGRESS_PROFILES[modelType]) {
    return TRAINING_PROGRESS_PROFILES[modelType];
  }

  if (isEnsembleModel) {
    return TRAINING_PROGRESS_PROFILES.ensemble;
  }

  return TRAINING_PROGRESS_PROFILES.generic;
};
