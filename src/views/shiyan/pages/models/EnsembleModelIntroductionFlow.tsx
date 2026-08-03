import React, { useState, useRef, useEffect } from 'react';
import { useNavigate, useLocation } from 'react-router';
import { useExperiment } from '../../contexts/ExperimentContext.zustand';
import { toastEventBus } from '../../utils/toastEventBus';
import { normalizeEnsembleModelSelection } from '../../utils/modelCatalog';
import {
  Scale,
  Sparkles,
  Layers,
  ChevronLeft,
  ChevronRight,
  CheckCircle2,
  Info,
  ThumbsUp,
  ThumbsDown,
  Target,
  Workflow,
  Settings,
  Gauge,
  CheckCheck,
  XCircle,
  BookOpen,
  Briefcase,
  Lightbulb,
} from 'lucide-react';

// Define a type for better type safety
interface EnsembleModel {
  id: string;
  name: string;
  shortName: string;
  icon: React.ElementType;
  category: string;
  summary: string;
  principle: {
    description: string;
    keyIdea: string;
  };
  implementationNotes?: string[];
  mathematics?: {
    description: string;
    formula: string;
    variables: { symbol: string; meaning: string }[];
    example: string;
  };
  workflow: {
    steps: { title: string; description: string; tip: string }[];
  };
  parameters: {
    name: string;
    description: string;
    impact: string;
    typical: string;
  }[];
  suitability: {
    suitable: string[];
    notSuitable: string[];
  };
  useCases: {
    industry: string;
    scenario: string;
    description: string;
  }[];
  pros: { title: string; description: string }[];
  cons: { title: string; description: string }[];
  bestPractices: string[];
  performance: {
    speed: { level: string; description: string };
    accuracy: { level: string; description: string };
    dataRequirement: { level: string; description: string };
    complexity: { level: string; description: string };
  };
}

// Corrected and verified ensemble models data
const ensembleModels: EnsembleModel[] = [
  {
    id: 'weighted_ensemble',
    name: '加权平均融合',
    shortName: '加权平均',
    icon: Scale,
    category: '模型融合方法',
    summary: '加权平均融合用基础模型在内部时间选择段的残差 MSE 倒数形成候选权重，再按选择样本可靠度系数向等权组合收缩；权重冻结后，用更晚且不重叠的校准段估计经验范围。',
    principle: {
      description: '加权平均的核心思想是根据内部时间选择段上的误差分配组合权重。选择残差 MSE 较小的成员通常获得更高的候选权重，最终权重还会向等权组合收缩；组合是否优于单模型必须由统一评估区间确认。',
      keyIdea: '用选择段残差均方误差的倒数学习固定权重，并把权重选择与后续不确定性校准分开。'
    },
    implementationNotes: [
      '教科书组合预测常用逆方差或误差方差-协方差思想分配权重，核心思想是误差越稳定、越小的模型权重越高。',
      '本系统按时间顺序拆分成员训练前缀、权重选择段和更晚的选择后时间留出校准段；若数据不足以形成该留出段，会明确回退而不复用选择残差。',
      '先按带数据尺度稳定项 ε 的选择残差 MSE 倒数归一化，再按选择样本数计算可靠度系数并向等权组合收缩，降低短选择段产生极端权重的风险。',
      '内部选择只继承 MA 窗口、ES 的 α、ARIMA 的 d，以及 LSTM 的特征与数值缩放方式；ARIMA 阶数与 LSTM 隐藏参数按当前前缀重新推导。',
      '权重非负且总和为 1，但本实现不估计成员误差协方差，因此不是完整的最小方差组合。',
      '权重冻结后，各成员以包含选择段的更长前缀重拟合，只在后续不重叠校准段产生组合残差；统一评估区间的实际值不参与校准。'
    ],
    mathematics: {
      description: '选择残差 MSE 倒数加权的计算公式：',
      formula: 'MSE_i = (1/n)Σ(y_t - ŷ_{i,t})²\nv_i = [1/(MSE_i + ε)] / Σ[1/(MSE_j + ε)]\nw_i = ρv_i + (1-ρ)/K, ρ=n/(n+K+1)\nŷ = Σ(w_i · ŷ_i)',
      variables: [
        { symbol: 'w_i', meaning: '模型 i 的最终权重' },
        { symbol: 'v_i', meaning: '按选择段残差 MSE 倒数得到的候选权重' },
        { symbol: 'MSE_i', meaning: '模型 i 在内部选择段上的残差均方误差' },
        { symbol: 'ε', meaning: '防止除以 0 的数据尺度稳定项' },
        { symbol: 'ρ', meaning: '依据选择样本数计算的可靠度系数，用于控制向等权组合收缩的程度' },
        { symbol: 'n', meaning: '内部选择段的样本数' },
        { symbol: 'K', meaning: '参与融合的基础模型数' },
        { symbol: 'ŷ_i', meaning: '模型 i 的预测值' },
        { symbol: 'ŷ', meaning: '最终融合预测值' }
      ],
      example: '假设 3 个模型的选择残差 MSE 分别为 100、200、400，倒数归一化的候选权重约为 0.57、0.29、0.14；最终还会按选择样本数向等权重 0.33、0.33、0.33 收缩。'
    },
    workflow: {
      steps: [
        { title: '训练基础模型', description: '分别训练多个不同的基础模型（如 MA、ES、ARIMA、LSTM）。', tip: '结构差异可能带来互补误差，但增加模型不保证改善留出误差' },
        { title: '选择段评估', description: '每个模型仅在动态前缀训练，再预测紧随其后的选择段并计算 MSE。', tip: '拆分必须同时满足所有成员的最小训练条件' },
        { title: '计算并冻结权重', description: '先计算误差倒数候选权重，再按选择样本可靠度系数向等权收缩。', tip: '最终权重非负且总和为 1' },
        { title: '时间留出校准与融合', description: '固定权重后在更晚时间留出段估计经验范围，再用完整训练段成员预测生成统一评估区间的融合结果。', tip: '校准不可用时回退，不复用选择残差' }
      ]
    },
    parameters: [{ name: '选择段与校准段划分（系统动态）', description: '用于选择权重和估计经验范围的两个时间顺序留出段', impact: '系统综合模型数、样本量和所有成员的可训练性决定；当前训练页不开放手动设置', typical: '优先保留不重叠校准段；不可行时明确回退' }],
    suitability: {
      suitable: ['有多个基础模型可用', '基础模型性能有差异', '希望降低对单一模型的依赖', '需要可解释的融合方法', '计算资源有限'],
      notSuitable: ['只有一个基础模型', '所有模型高度相关（预测几乎相同）', '需要捕捉模型间复杂交互', '选择段数据不足', '基础模型都表现很差']
    },
    useCases: [
      { industry: '零售', scenario: '销量预测融合', description: '超市综合 MA、ES、ARIMA 三个模型预测周销量。选择误差较小的成员获得较高权重；是否降低统一评估区间的 RMSE 仍需以结果为准。该区间会参与模型比较，因此胜出模型的分数不等同于独立最终测试成绩。' },
      { industry: '气象', scenario: '多模式天气预报', description: '气象台可根据多个数值预报模型的历史误差倒数做本地化组合；组合是否优于最佳单一模型仍需独立检验。' }
    ],
    pros: [
      { title: '融合计算轻量', description: '权重确定后预测计算快速；训练阶段仍会进行时间顺序选择和校准，并可能复用或重训基础模型' },
      { title: '组合系数可读', description: '权重表示当前线性组合中的系数，不是因果贡献或普遍优劣排名' },
      { title: '分散模型风险', description: '成员误差不完全同步时可能比依赖单一模型更稳定' },
      { title: '误差驱动', description: '权重直接来自内部选择段预测误差，便于解释和复核' }
    ],
    cons: [
      { title: '线性限制', description: '只是简单加权，无法学习模型间非线性关系' },
      { title: '静态权重', description: '权重固定，无法适应数据分布变化' },
      { title: '依赖选择段', description: '选择段不代表未来时权重可能失效' },
      { title: '提升有限', description: '当基础模型已很好或很差时，改进空间小' }
    ],
    bestPractices: ['选择差异化的基础模型，避免高度相关', '选择段应尽量代表未来数据分布', '定期用新数据重新计算权重', '权重明显集中于单一成员时，检查选择样本是否充分及成员误差是否稳定', '对比简单平均，确认加权是否确实降低误差', '当前系统已向等权收缩，仍需结合统一评估区间并说明模型选择偏差'],
    performance: {
      speed: { level: 'high', description: '融合预测极快；训练阶段需要内部选择与选择后校准' },
      accuracy: { level: 'medium', description: '有互补成员和代表性选择段时可能改进，不保证优于最佳单模型' },
      dataRequirement: { level: 'medium', description: '需要选择段评估误差；选择后时间留出校准还需要更晚的数据' },
      complexity: { level: 'low', description: '实现和理解都很简单' }
    }
  },
  {
    id: 'boosting_ensemble',
    name: 'Boosting 融合',
    shortName: 'Boosting',
    icon: Sparkles,
    category: '模型融合方法',
    summary: 'Boosting 通过串行叠加学习器修正已有预测。本系统先从训练均值、上一期延续基线和同季延续基线中选择第 0 阶段，再让异构候选逐轮拟合有符号残差；没有足够改善时合法保留基线。',
    principle: {
      description: 'Boosting 的核心是“从错误中学习”。传统 AdaBoost 通过调整样本权重来关注错误，但 ARIMA 等时序模型通常不支持样本权重。因此，本系统先在选择段确定一个可保存的因果简单基线，再让 MA、ES、ARIMA、LSTM 候选拟合该基线尚未解释的有符号残差。',
      keyIdea: '因果第 0 阶段 + 贪心残差链。复杂候选只有在同一内部选择段达到改善阈值时才会加入。'
    },
    implementationNotes: [
      '教科书 Boosting 的核心是串行叠加弱学习器，使后续学习器修正前序误差。',
      '梯度提升在平方误差损失下等价于逐步拟合残差；本系统借鉴这一思想，但候选学习器是 MA、ES、ARIMA、LSTM 等时间序列模型。',
      'AdaBoost 使用样本权重实现错误关注；本系统的基础模型不支持样本权重，因此采用残差学习的加法模型。',
      '第 0 阶段在训练前缀上拟合训练均值、上一期延续基线和可用时的同季延续基线，并在紧随其后的选择段选出基线；这三者不是新增的可选模型。',
      '每一轮会在全部候选模型中选择最能降低同一时间留出段残差 RMSE 的模型；同一种候选类型可在不同轮次重复入选。',
      '候选只沿用用户选择的单模型配置；ARIMA 阶数和 LSTM 隐藏参数针对当前训练目标与数据段重新推导。',
      '更新训练段残差时，MA 尚未凑满完整窗口、LSTM 尚未凑满回看窗口等没有样本内拟合值的开头位置按零修正处理，即保持原残差；不会临时改用短窗口或未来值。',
      '每个候选通过非负平方损失线搜索求阶段系数；短选择段要求至少 5% 的相对改善，其余要求 1%。',
      '本系统完整应用线搜索得到的阶段系数 γ，之后不再乘额外收缩因子（shrinkage 因子为 1.0）；这与现代树模型 Boosting 常用的小学习率收缩是不同的实现选择。',
      '最大轮数为 min(2K，选择样本数 − 1)，其中 K 是候选基础模型类型数。选定链在完整训练段逐级重训并重新估计系数；某级重估系数为 0 时会裁剪该级及后续候选链。',
      '首轮没有候选达到改善阈值时返回合法空链并保留第 0 阶段，而不是把“无需复杂链”当作训练失败。',
      '内部选择链在读取更晚时间留出段的实际值前冻结；系统先用该段之前的历史重拟合候选结构并生成残差，随后把该留出段纳入完整训练重拟合并重估系数。只有两次最终保留的链结构一致时才采用残差；因最终系数已吸收留出段实际值，该经验范围不构成严格独立校准，也不声明名义覆盖保证。统一评估区间的实际值不参与校准或重拟合。'
    ],
    mathematics: {
      description: '基于残差学习的加法模型公式：',
      formula: 'F_m(x) = F_{m-1}(x) + γ_m h_m(x)\nγ_m = max(0, ⟨r_m,h_m⟩/⟨h_m,h_m⟩)\nh_m = argmin_h RMSE(r_m - γ_m h)',
      variables: [
        { symbol: 'F_m(x)', meaning: '第 m 轮后的最终预测值' },
        { symbol: 'h_m(x)', meaning: '本轮贪心选出的最佳模型' },
        { symbol: 'γ_m', meaning: '第 m 阶段由数据线搜索得到的非负系数' },
        { symbol: 'argmin', meaning: '从候选模型库中选择误差最小的' }
      ],
      example: '若当前残差 r 与候选输出 h 的内积为 40、h 的平方和为 100，则 γ = max(0, 40 / 100) = 0.4。'
    },
    workflow: {
      steps: [
        { title: '选择第 0 阶段', description: '在训练前缀拟合训练均值、上一期延续基线和可用时的同季延续基线，并按选择段 RMSE 确定因果基线。', tip: '基线本身就是合法预测结果' },
        { title: '计算有符号残差', description: '计算当前组合模型的预测误差（实际值 − 预测值）。', tip: '负残差允许后续阶段向下修正' },
        { title: '贪心选择', description: '遍历所有候选模型（MA、ES、ARIMA、LSTM），分别训练它们拟合当前残差，并记录效果。', tip: '每轮都比较全部候选，再选择当前最优者' },
        { title: '择优加入', description: '选出本轮选择残差 RMSE 最低且达到相对改善阈值的模型。', tip: '同一种模型类型可重复入选；局部改善不保证统一评估区间也改善' },
        { title: '循环迭代', description: '重复上述步骤，直到达到最大轮数或选择段残差 RMSE 不再达到改善门槛。', tip: '无改善时可以保留基线并返回空链' },
        { title: '留出诊断与完整重拟合', description: '选择链先冻结，再用时间留出段生成残差；完整重拟合随后会把该段纳入训练并重估系数。', tip: '链结构不一致时弃用残差；结构一致也只解释为无名义覆盖保证的经验范围' }
      ]
    },
    parameters: [
      { name: '最大迭代轮数（系统动态）', description: '最多串联多少个阶段', impact: '由候选模型类型数与内部选择样本数共同限制，并支持提前停止。', typical: 'min(2 × 候选类型数，选择样本数 − 1)' },
      { name: '阶段系数 γ（系统动态）', description: '每个新模型修正误差的非负幅度', impact: '对每个候选按当前选择残差执行一维平方损失线搜索。', typical: 'max(0,⟨r,h⟩/⟨h,h⟩)' },
      { name: '候选模型库', description: '参与 Boosting 的基础模型类型', impact: '不同结构只有在能提供额外残差信号时才形成互补；用户在训练页选择已完成的基础模型作为候选库。', typical: '从 ARIMA、LSTM、MA、ES 中至少选择两个' }
    ],
    suitability: {
      suitable: ['数据模式复杂，单一模型难以完全捕捉', '希望检验残差链能否降低留出误差', '不同模型之间存在互补性（如线性+非线性）', '可以接受较长的训练时间'],
      notSuitable: ['数据信噪比极低（全是噪声）', '时间序列极短，无法支持多次残差拟合', '需要极快的实时响应', '模型库单一，无法发挥异构优势']
    },
    useCases: [
      { industry: '金融', scenario: '波动序列实验', description: '可先用 ARIMA 刻画线性自相关，再尝试 LSTM 拟合遗留的非线性残差；金融序列噪声很强，组合不保证显著提升。' },
      { industry: '零售', scenario: '复杂销量预测', description: '可先用 ES 或 ARIMA 刻画基础结构，再检验 LSTM 能否从截止点前的历史特征中拟合剩余误差；当前实现不读取未来促销计划。' },
      { industry: '能源', scenario: '电力负荷预测', description: '若历史数据包含天气字段，可检验 LSTM 是否学到历史天气关联；当前实现不能注入未来天气轨迹，因此不支持天气情景预测。' }
    ],
    pros: [
      { title: '异构互补', description: '能结合线性、非线性等不同模型的长处' },
      { title: '误差修正', description: '按当前残差逐阶段增加不同结构，提供超越单一模型的可能性' },
      { title: '逐轮选择', description: '每轮按内部选择段误差贪心选择当前候选，不保证得到全局或未来最优模型链' },
      { title: '概念上可扩展', description: '可设计新的候选类型，但必须先适配训练协议、产物格式和残差目标' }
    ],
    cons: [
      { title: '易过拟合', description: '如果对噪声也强行拟合，会导致泛化能力下降' },
      { title: '训练耗时', description: '串行训练，且每轮都要评估多个候选模型' },
      { title: '贪心路径依赖', description: '每轮只按当前候选和同一选择段选择局部优胜者，早期选择会影响后续模型链' },
      { title: '选择段敏感', description: '模型链、动态系数和轮数依赖同一时间选择段，短数据时仍可能过拟合' }
    ],
    bestPractices: ['基础模型应包含多种类型（如 ARIMA 与 LSTM）以提供互补可能', '查看每轮动态系数与相对改善，警惕系数极端或改善仅略过阈值', '关注选择段误差，系统会在没有候选模型充分改善时提前停止', '对于噪声很大的数据，优先选择少量互补模型，避免候选库过杂'],
    performance: {
      speed: { level: 'low', description: '串行且每轮需训练多个候选模型，速度较慢' },
      accuracy: { level: 'medium-high', description: '异构残差信号有效时可能提升；短选择段与噪声也可能导致退化' },
      dataRequirement: { level: 'medium', description: '需要足够数据支持内部选择和更晚的时间留出校准' },
      complexity: { level: 'high', description: '系统内部逻辑复杂，训练页会自动执行既定的逐轮选择流程' }
    }
  },
  {
    id: 'stacking_ensemble',
    name: 'Stacking 融合',
    shortName: 'Stacking',
    icon: Layers,
    category: '模型融合方法',
    summary: 'Stacking（堆叠法）构建两层学习架构：第一层以扩展窗口滚动起点方式生成严格按时间顺序的折外预测（out-of-fold，简称 OOF），第二层用这些预测拟合无截距非负最小二乘（NNLS）元模型。',
    principle: {
      description: 'Stacking 的核心思路是用一个元模型组合其他模型的预测。不同模型可能表示不同结构——ARIMA 刻画差分后序列的线性自相关，LSTM 则可表示非线性时序关系。本系统把元模型训练段切成最多 3 个扩展窗口折，每个折外预测点只由该点以前的数据训练成员。',
      keyIdea: '用严格按时间顺序生成的折外预测学习元模型，并把元模型拟合与更晚的不确定性校准分开。'
    },
    implementationNotes: [
      '常见 Stacking 实现会用交叉验证预测训练元模型；时间序列数据不能随意打乱做普通 K 折。',
      '本系统按时间顺序拆分成员训练前缀、元模型训练段和更晚的选择后校准段；元模型训练段再切成最多 3 个扩展窗口滚动起点折。',
      '每一折只继承 MA 窗口、ES 的 α、ARIMA 的 d，以及 LSTM 的特征与数值缩放方式；ARIMA 阶数与 LSTM 隐藏配置按该折训练前缀重算。',
      '元模型直接求解非负、无截距最小二乘；系数不强制归一化，因此不是凸组合约束。',
      '元模型训练段至少需要“基础模型数 + 2”个折外预测点；低于 max(20, 5K) 时明确标为教学演示模式，其中 K 是基础模型数。成员预测高度共线或矩阵近奇异时，使用带轻度岭式稳定项的 NNLS。',
      '元模型冻结后，成员以包含元模型训练段的更长前缀重拟合，只在后续不重叠校准段产生经验残差；不会复用元模型拟合残差。'
    ],
    mathematics: {
      description: '两层堆叠结构（元模型采用非负线性系数）：',
      formula: '第一层折外特征：Z_OOF = [M₁(X_OOF), …, M_K(X_OOF)]\n第二层：β = argmin_{β≥0} ||Z_OOFβ-y_OOF||₂\n新样本推断：ŷ* = z*ᵀβ',
      variables: [
        { symbol: 'M_{i}', meaning: '第 i 个基础模型（如 MA、ES、ARIMA、LSTM）' },
        { symbol: 'z_{i}', meaning: '基础模型的预测输出（作为第二层的特征）' },
        { symbol: 'β_i', meaning: 'NNLS 元模型学到的非负系数，不要求总和为 1' },
        { symbol: 'Z_OOF', meaning: '元模型训练段上的基础模型折外预测矩阵' },
        { symbol: 'y_OOF', meaning: '与折外预测点对应的实际销量' },
        { symbol: 'z*', meaning: '新评估点或未来点上 K 个基础模型预测组成的向量' },
        { symbol: 'K', meaning: '参与融合的基础模型数' }
      ],
      example: '若 NNLS 学到 ARIMA 系数 0.2、LSTM 系数 0.8，则对 100 和 110 的预测组合为 108；其他数据上系数总和也可能不等于 1。'
    },
    workflow: {
      steps: [
        { title: '三段时间划分', description: '动态划分成员训练前缀、元模型训练段和选择后校准段；元模型训练段至少有 K + 2 个点。', tip: '校准不可行时明确回退，不复用选择残差' },
        { title: '扩展窗口折外预测', description: '把元模型训练段切成最多 3 折，每折用扩展历史前缀训练成员并预测紧随其后的折。', tip: '每个折外预测点只能看到更早数据' },
        { title: '训练元模型', description: '以拼接的折外预测和对应实际值求解非负无截距最小二乘。', tip: '高度共线时加入轻度岭式稳定项' },
        { title: '时间留出校准', description: '冻结元模型后，用更长历史重拟合成员并只在后续时间留出段生成组合残差。', tip: '元模型拟合残差不作为最终校准源' },
        { title: '完整训练区间预测', description: '重训或复用完整训练段成员，截断成员销量后由固定元模型组合。', tip: '统一评估区间实际值只用于比较和选择模型' }
      ]
    },
    parameters: [
      { name: '基础模型组合', description: '选择参与第一层的异构模型', impact: '统计与深度学习模型可能提供互补信号，但无新增信息的模型也可能使小样本系数估计更不稳定', typical: '至少选择两个，并以留出结果检验是否互补' },
      { name: '元模型类型', description: '第二层融合模型的算法', impact: '本系统固定使用非负无截距最小二乘，系数无需和为 1', typical: '非负最小二乘（NNLS）' },
      { name: '动态划分', description: '成员训练前缀、元模型训练段和选择后校准段的时间分割', impact: '元模型训练段至少为“成员数 + 2”个点，同时必须保证每个扩展窗口折都可训练全部成员', typical: '优先保留不重叠校准段；样本不足时明确标记教学演示模式或回退' }
    ],
    suitability: {
      suitable: ['希望学习二层融合并检验能否降低留出误差', '有多个表现不错但风格不同的基础模型', '数据量充足（支持时间留出）', '有充足计算资源'],
      notSuitable: ['数据量不足以同时支持成员训练前缀、至少 K + 2 个折外预测点和后续校准', '只有一个基础模型', '基础模型预测结果高度相关', '需要快速训练']
    },
    useCases: [
      { industry: '零售', scenario: '多模型销量融合', description: '让统计模型和 LSTM 在多个扩展历史前缀训练，用严格按时间顺序生成的折外预测学习固定非负系数；是否改善仍以统一评估区间为准，并说明该区间参与了胜出模型选择。' },
      { industry: '工业', scenario: '传感器融合', description: '融合不同传感器所训练模型的预测；当前 NNLS 学习一组固定系数，若工况改变，需要用新数据重新训练才能更新系数。' },
      { industry: '量化交易', scenario: '多因子策略', description: '可用按时间顺序生成的元模型训练数据，学习动量与价值模型的固定组合系数；当前实现不会在预测时识别市场风格并自动切换组合系数。' }
    ],
    pros: [
      { title: '误差改善潜力', description: '在基础模型互补且折外预测样本充足时可能降低误差，但仍需统一评估区间确认' },
      { title: '成员筛减能力', description: '非负最小二乘可把某些成员的系数压到 0，但这只反映当前元模型训练段' },
      { title: '时间顺序折外预测', description: '每个元模型训练点只由更早历史训练的成员预测，避免直接复用成员样本内拟合值' },
      { title: '数据驱动系数', description: '组合系数由元模型训练段的折外预测误差学习，但是否优于人工或简单平均仍需统一评估区间确认' }
    ],
    cons: [
      { title: '数据饥渴', description: '需要同时支持扩展窗口折外预测与后续校准，小数据不友好' },
      { title: '计算昂贵', description: '需要部分区间训练与完整区间预测；匹配产物可复用，否则会再次训练成员' },
      { title: '黑箱属性', description: '虽然使用了线性回归，但双层结构仍增加了解释难度' },
      { title: '工程复杂', description: '涉及复杂的数据流转和多次模型输入输出' }
    ],
    bestPractices: ['优先选择原理差异较大的模型（如 MA 与 LSTM），并用统一评估区间确认是否互补', '数据量少时优先使用加权平均；仅在每个扩展窗口折均可训练，且元模型训练段至少保留 K + 2 个点时比较 Stacking', '若某成员系数为 0，只能说明它在当前折外预测的非负线性组合中未获得正系数', '系统只继承 MA 窗口、ES 的 α、ARIMA 的 d 与 LSTM 特征或数值缩放方式；ARIMA 阶数和 LSTM 隐藏配置会在各折训练前缀重算。基础配置变化后应重新训练融合模型'],
    performance: {
      speed: { level: 'low', description: '需要两层流程和多次成员调用，通常明显慢于单模型' },
      accuracy: { level: 'medium-high', description: '互补成员与充足元模型训练样本下有潜力，不保证优于其他融合方法' },
      dataRequirement: { level: 'high', description: '需要足够数据进行切分' },
      complexity: { level: 'high', description: '涉及两层时间拆分、多次成员训练和元模型拟合，工程复杂度较高' }
    }
  }
];

type View = 'introduction' | 'selection';

const EnsembleModelIntroductionFlow: React.FC = () => {
  const navigate = useNavigate();
  const location = useLocation();
  const { state, updateState } = useExperiment();
  const [currentModelIndex, setCurrentModelIndex] = useState(0);
  const [view, setView] = useState<View>('introduction');
  const [selectedModels, setSelectedModels] = useState<string[]>(() =>
    normalizeEnsembleModelSelection(state.selected_ensemble_models),
  );
  const scrollContainerRef = useRef<HTMLDivElement>(null);

  // On mount, check if we should jump to the last step
  useEffect(() => {
    if (location.state?.returnTo === 'last') {
      setView('selection');
      setCurrentModelIndex(ensembleModels.length - 1);
    }
  }, [location.state]);

  useEffect(() => {
    if (scrollContainerRef.current) {
      scrollContainerRef.current.scrollTop = 0;
    }
  }, [currentModelIndex]);

  useEffect(() => {
    setSelectedModels(normalizeEnsembleModelSelection(state.selected_ensemble_models));
  }, [state.selected_ensemble_models]);

  const activeModel = ensembleModels[currentModelIndex];
  if (!activeModel) return null;

  const Icon = activeModel.icon;
  const isLastModel = currentModelIndex === ensembleModels.length - 1;

  const handleNext = async () => {
    if (view === 'introduction') {
      if (isLastModel) {
        setView('selection');
      } else {
        setCurrentModelIndex(prev => prev + 1);
      }
    } else if (view === 'selection') {
      if (selectedModels.length >= 1) {
        try {
          await updateState({ selected_ensemble_models: normalizeEnsembleModelSelection(selectedModels) }, { forceSync: true, throwOnSyncError: true });
          navigate('/model/ensemble-select');
        } catch (error) {
          console.error('保存融合模型选择失败:', error);
          toastEventBus.error('保存融合模型选择失败，请稍后重试');
        }
      }
    }
  };

  const handlePrevious = () => {
    if (view === 'introduction') {
      if (currentModelIndex === 0) {
        navigate('/model/model-select');
      } else {
        setCurrentModelIndex(prev => prev - 1);
      }
    } else if (view === 'selection') {
      setView('introduction');
      // The currentModelIndex is already at the last model, so no change needed here.
      // This ensures that going back from the selection view lands on the last model's intro.
    }
  };

  const handleModelToggle = (modelId: string) => {
    setSelectedModels(prev =>
      normalizeEnsembleModelSelection(
        prev.includes(modelId)
          ? prev.filter(id => id !== modelId)
          : [...prev, modelId],
      )
    );
  };

  const renderIntroductionView = () => (
    <div
      ref={scrollContainerRef}
      className="space-y-4 flex-1 overflow-y-auto overflow-x-hidden pr-2 min-h-0"
      role="region"
      aria-label={`${activeModel.name}介绍内容`}
      tabIndex={0}
    >
      {/* Model Overview */}
      <div className="bg-white border border-gray-200 rounded-lg p-4 shadow-sm">
        <div className="flex items-start gap-3 sm:gap-4">
          <div className="flex h-12 w-12 flex-shrink-0 items-center justify-center rounded-lg bg-gradient-to-br from-purple-100 to-fuchsia-100 sm:h-14 sm:w-14">
            <Icon className="h-7 w-7 text-purple-600 sm:h-8 sm:w-8" />
          </div>
          <div className="min-w-0 flex-1">
            <div className="mb-1 flex flex-wrap items-center gap-x-3 gap-y-2">
              <h3 className="whitespace-nowrap text-xl font-bold text-gray-900 sm:text-2xl">{activeModel.name}</h3>
              <span className="shrink-0 rounded bg-purple-100 px-2 py-1 text-sm font-semibold text-purple-700">
                {activeModel.shortName}
              </span>
            </div>
            <p className="text-sm text-gray-500">{activeModel.category}</p>
            <p className="text-gray-700 mt-2 leading-relaxed">{activeModel.summary}</p>
          </div>
        </div>
      </div>

        {/* Core Principle */}
        <div className="bg-purple-50 border border-purple-200 rounded-lg p-5 shadow-sm">
          <div className="flex items-center gap-3 mb-3">
            <Target className="w-5 h-5 text-purple-600" />
            <h4 className="text-lg font-semibold text-purple-800">核心原理</h4>
          </div>
          <p className="text-purple-900 text-base leading-relaxed mb-2">
            {activeModel.principle.description}
          </p>
          <div className="mt-3 pl-4 border-l-4 border-purple-400">
            <p className="text-purple-800 font-medium italic">{activeModel.principle.keyIdea}</p>
          </div>
        </div>

        {activeModel.implementationNotes && (
          <div className="bg-sky-50 border border-sky-200 rounded-lg p-5 shadow-sm">
            <div className="flex items-center gap-3 mb-3">
              <Info className="w-5 h-5 text-sky-600" />
              <h4 className="text-lg font-semibold text-sky-800">本系统实现说明</h4>
            </div>
            <ul className="space-y-2">
              {activeModel.implementationNotes.map((note, i) => (
                <li key={i} className="flex items-start gap-2 text-sm text-sky-900">
                  <span className="mt-1 h-1.5 w-1.5 rounded-full bg-sky-500 flex-shrink-0" />
                  <span>{note}</span>
                </li>
              ))}
            </ul>
          </div>
        )}

        {/* Mathematics */}
        {activeModel.mathematics && (
          <div className="bg-indigo-50 border border-indigo-200 rounded-lg p-5 shadow-sm">
            <div className="flex items-center gap-3 mb-3">
              <BookOpen className="w-5 h-5 text-indigo-600" />
              <h4 className="text-lg font-semibold text-indigo-800">数学原理</h4>
            </div>
            <p className="text-indigo-900 mb-3">{activeModel.mathematics.description}</p>
            <div className="bg-white rounded p-3 mb-3 font-mono text-sm text-indigo-900 border border-indigo-300 whitespace-pre-wrap">
              {activeModel.mathematics.formula}
            </div>
            <div className="space-y-1 mb-3">
              {activeModel.mathematics.variables?.map((v, i) => (
                <div key={i} className="flex gap-2 text-sm">
                  <span className="font-mono font-semibold text-indigo-700">{v.symbol}:</span>
                  <span className="text-indigo-800">{v.meaning}</span>
                </div>
              ))}
            </div>
            <div className="bg-indigo-100 rounded p-3 text-sm text-indigo-900">
              <span className="font-semibold">示例：</span> {activeModel.mathematics.example}
            </div>
          </div>
        )}

        {/* Workflow */}
        <div className="bg-cyan-50 border border-cyan-200 rounded-lg p-5 shadow-sm">
          <div className="flex items-center gap-3 mb-3">
            <Workflow className="w-5 h-5 text-cyan-600" />
            <h4 className="text-lg font-semibold text-cyan-800">工作流程</h4>
          </div>
          <div className="space-y-3">
            {activeModel.workflow.steps?.map((step, i) => (
              <div key={i} className="flex gap-3">
                <div className="flex-shrink-0 w-7 h-7 rounded-full bg-cyan-600 text-white flex items-center justify-center font-bold text-sm">
                  {i + 1}
                </div>
                <div className="flex-1">
                  <h5 className="font-semibold text-cyan-900 mb-1">{step.title}</h5>
                  <p className="text-cyan-800 text-sm mb-1">{step.description}</p>
                  <p className="text-xs text-cyan-600 italic">💡 {step.tip}</p>
                </div>
              </div>
            ))}
          </div>
        </div>

        {/* Parameters */}
        <div className="bg-amber-50 border border-amber-200 rounded-lg p-5 shadow-sm">
          <div className="flex items-center gap-3 mb-3">
            <Settings className="w-5 h-5 text-amber-600" />
            <h4 className="text-lg font-semibold text-amber-800">关键参数</h4>
          </div>
          <div className="space-y-3">
            {activeModel.parameters.map((param, i) => (
              <div key={i} className="bg-white rounded p-3 border border-amber-200">
                <h5 className="font-semibold text-amber-900 mb-1">{param.name}</h5>
                <p className="text-sm text-amber-800 mb-2">{param.description}</p>
                <p className="text-xs text-amber-700"><strong>影响：</strong>{param.impact}</p>
                <p className="text-xs text-amber-700"><strong>典型值：</strong>{param.typical}</p>
              </div>
            ))}
          </div>
        </div>

        {/* Suitability */}
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          <div className="bg-green-50 border border-green-200 rounded-lg p-5 shadow-sm">
            <div className="flex items-center gap-3 mb-3">
              <CheckCheck className="w-5 h-5 text-green-600" />
              <h4 className="text-lg font-semibold text-green-800">适用场景</h4>
            </div>
            <ul className="space-y-2">
              {activeModel.suitability.suitable?.map((item, i) => (
                <li key={i} className="flex items-start gap-2 text-sm">
                  <CheckCircle2 className="w-4 h-4 text-green-600 flex-shrink-0 mt-0.5" />
                  <span className="text-green-900">{item}</span>
                </li>
              ))}
            </ul>
          </div>
          <div className="bg-red-50 border border-red-200 rounded-lg p-5 shadow-sm">
            <div className="flex items-center gap-3 mb-3">
              <XCircle className="w-5 h-5 text-red-600" />
              <h4 className="text-lg font-semibold text-red-800">不适用场景</h4>
            </div>
            <ul className="space-y-2">
              {activeModel.suitability.notSuitable?.map((item, i) => (
                <li key={i} className="flex items-start gap-2 text-sm">
                  <XCircle className="w-4 h-4 text-red-600 flex-shrink-0 mt-0.5" />
                  <span className="text-red-900">{item}</span>
                </li>
              ))}
            </ul>
          </div>
        </div>

        {/* Use Cases */}
        <div className="bg-blue-50 border border-blue-200 rounded-lg p-5 shadow-sm">
          <div className="flex items-center gap-3 mb-3">
            <Briefcase className="w-5 h-5 text-blue-600" />
            <h4 className="text-lg font-semibold text-blue-800">实际应用案例</h4>
          </div>
          <div className="space-y-3">
            {activeModel.useCases.map((useCase, i) => (
              <div key={i} className="bg-white rounded p-3 border border-blue-200">
                <div className="flex items-center gap-2 mb-1">
                  <span className="px-2 py-0.5 bg-blue-100 text-blue-700 text-xs font-semibold rounded">
                    {useCase.industry}
                  </span>
                  <span className="text-sm font-semibold text-blue-900">{useCase.scenario}</span>
                </div>
                <p className="text-sm text-blue-800">{useCase.description}</p>
              </div>
            ))}
          </div>
        </div>

        {/* Pros and Cons */}
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          <div className="bg-gray-50 border border-gray-200 rounded-lg p-5 shadow-sm">
            <div className="flex items-center gap-3 mb-3">
              <ThumbsUp className="w-5 h-5 text-gray-600" />
              <h4 className="text-lg font-semibold text-gray-800">优点</h4>
            </div>
            <ul className="space-y-2">
              {activeModel.pros.map((pro, index) => (
                <li key={index} className="bg-white rounded p-2 border border-gray-200">
                  <div className="font-semibold text-gray-900 text-sm mb-1">{pro.title}</div>
                  <div className="text-xs text-gray-700">{pro.description}</div>
                </li>
              ))}
            </ul>
          </div>
          <div className="bg-gray-50 border border-gray-200 rounded-lg p-5 shadow-sm">
            <div className="flex items-center gap-3 mb-3">
              <ThumbsDown className="w-5 h-5 text-gray-600" />
              <h4 className="text-lg font-semibold text-gray-800">缺点</h4>
            </div>
            <ul className="space-y-2">
              {activeModel.cons.map((con, index) => (
                <li key={index} className="bg-white rounded p-2 border border-gray-200">
                  <div className="font-semibold text-gray-900 text-sm mb-1">{con.title}</div>
                  <div className="text-xs text-gray-700">{con.description}</div>
                </li>
              ))}
            </ul>
          </div>
        </div>

        {/* Best Practices */}
        <div className="bg-teal-50 border border-teal-200 rounded-lg p-5 shadow-sm">
          <div className="flex items-center gap-3 mb-3">
            <Lightbulb className="w-5 h-5 text-teal-600" />
            <h4 className="text-lg font-semibold text-teal-800">使用建议</h4>
          </div>
          <ul className="space-y-2">
            {activeModel.bestPractices.map((practice, i) => (
              <li key={i} className="flex items-start gap-2 text-sm">
                <span aria-hidden="true" className="text-teal-600 font-bold flex-shrink-0">•</span>
                <span className="text-teal-900">{practice}</span>
              </li>
            ))}
          </ul>
        </div>

        {/* Performance */}
        <div className="bg-slate-50 border border-slate-200 rounded-lg p-5 shadow-sm">
          <div className="flex items-center gap-3 mb-3">
            <Gauge className="w-5 h-5 text-slate-600" />
            <h4 className="text-lg font-semibold text-slate-800">性能特点</h4>
          </div>
          <p className="mb-3 text-xs leading-5 text-slate-600">
            以下是算法结构的定性比较，不是当前数据集上的实测排名；融合效果需在同一个统一评估区间上比较。该区间会参与模型比较，因此胜出模型的分数不等同于独立最终测试成绩。
          </p>
          <div className="grid grid-cols-2 gap-3">
            {Object.entries(activeModel.performance).map(([key, value]) => {
              const labels: Record<string, string> = {
                speed: '计算速度',
                accuracy: '适用模式（数据依赖）',
                dataRequirement: '数据需求',
                complexity: '复杂程度'
              };
              const levelColors: Record<string, string> = {
                high: 'bg-green-100 text-green-700',
                'medium-high': 'bg-emerald-100 text-emerald-700',
                'low-medium': 'bg-yellow-100 text-yellow-700',
                low: 'bg-blue-100 text-blue-700',
                medium: 'bg-orange-100 text-orange-700'
              };
              const showOrdinalLevel = key !== 'accuracy';
              return (
                <div key={key} className="bg-white rounded p-3 border border-slate-200">
                  <div className="text-xs text-slate-600 mb-1">{labels[key]}</div>
                  {showOrdinalLevel && (
                    <div className={`text-xs font-semibold px-2 py-1 rounded inline-block mb-1 ${levelColors[value.level] || 'bg-gray-100 text-gray-700'}`}>
                      {{ high: '高', 'medium-high': '中高', medium: '中', 'low-medium': '中低', low: '低' }[value.level] ?? value.level}
                    </div>
                  )}
                  <div className="text-xs text-slate-700">{value.description}</div>
                </div>
              );
            })}
          </div>
        </div>
      </div>
  );

  const renderSelectionView = () => (
    <>
      <div className="flex-1">
        <h3 className="text-3xl font-bold text-gray-900 mb-4">选择融合模型</h3>
        <p className="text-gray-600 mb-6">请选择至少一个融合模型进行训练。</p>
        <div className="flex flex-col items-start gap-4">
          {ensembleModels.map(model => {
            const isSelected = selectedModels.includes(model.id);
            const ModelIcon = model.icon;
            return (
              <label
                key={model.id}
                className={`py-4 pl-4 pr-6 rounded-lg border-2 cursor-pointer transition-all flex items-center justify-between ${isSelected ? 'bg-purple-50 border-purple-500 shadow-md' : 'bg-white border-gray-200 hover:border-purple-400'}`}
              >
                <div className="flex items-center gap-4">
                  <input
                    type="checkbox"
                    checked={isSelected}
                    onChange={() => handleModelToggle(model.id)}
                    className="form-checkbox h-5 w-5 rounded-md border-gray-300 text-purple-600 focus:ring-purple-500"
                  />
                  <ModelIcon className={`w-6 h-6 ${isSelected ? 'text-purple-600' : 'text-gray-500'}`} />
                  <span className={`font-semibold ${isSelected ? 'text-purple-800' : 'text-gray-800'}`}>{model.name}</span>
                </div>
              </label>
            );
          })}
        </div>
        {selectedModels.length < 1 && (
          <div className="mt-4 flex items-center gap-2 text-sm text-amber-700 bg-amber-50 p-3 rounded-lg border border-amber-200">
            <Info className="w-5 h-5 flex-shrink-0" />
            <span>请至少选择一个模型。</span>
          </div>
        )}
      </div>
      <div className="mt-8 pt-6 border-t border-gray-200 flex justify-between items-center">
        <button
          onClick={handlePrevious}
          className="flex items-center gap-2 px-6 py-3 bg-gray-100 hover:bg-gray-200 text-gray-700 rounded-lg transition-all font-medium"
        >
          <ChevronLeft className="w-5 h-5" />
          返回介绍
        </button>
        <button
          onClick={handleNext}
          disabled={selectedModels.length < 1}
          className="flex items-center gap-2 px-6 py-3 rounded-lg transition-all font-medium bg-gradient-to-r from-purple-600 to-fuchsia-600 text-white disabled:from-gray-400 disabled:to-gray-400 disabled:cursor-not-allowed"
        >
          下一步
          <ChevronRight className="w-5 h-5" />
        </button>
      </div>
    </>
  );

  return (
    <div className="flex flex-col h-full bg-gray-50 pt-2">
      {/* Compact Header */}
      <div className="mb-3 flex-shrink-0 rounded-xl border border-gray-200 bg-white px-4 py-3 shadow-sm">
        <div className="flex flex-col gap-3 sm:flex-row sm:flex-wrap sm:items-center sm:justify-between">
          <div className="flex w-full min-w-0 flex-col gap-3 sm:w-auto sm:flex-1 sm:flex-row sm:items-center sm:gap-4">
            <h2 className="shrink-0 text-xl font-bold text-gray-800">
              {view === 'introduction' ? '融合模型介绍' : '融合模型选择'}
            </h2>
            {view === 'introduction' && (
              <div
                className="flex min-w-0 flex-1 items-center gap-x-3 gap-y-2 overflow-x-auto"
                role="region"
                aria-label="融合模型介绍进度"
                tabIndex={0}
              >
                {ensembleModels.map((model, index) => {
                  const isCompleted = index < currentModelIndex;
                  const isActive = index === currentModelIndex;
                  return (
                    <React.Fragment key={model.id}>
                      <div className="flex shrink-0 items-center gap-2">
                        <div
                          className={`w-5 h-5 rounded-full flex-shrink-0 flex items-center justify-center ${isActive ? 'bg-purple-500' : isCompleted ? 'bg-green-500' : 'bg-gray-300'}`}
                        >
                          <span className="text-xs font-bold text-white">
                            {index + 1}
                          </span>
                        </div>
                        <span
                          className={`font-medium text-sm ${isActive ? 'text-purple-600' : isCompleted ? 'text-gray-800' : 'text-gray-500'}`}
                        >
                          {model.name}
                        </span>
                      </div>
                      {index < ensembleModels.length - 1 && (
                        <ChevronRight className="w-4 h-4 shrink-0 text-gray-300" />
                      )}
                    </React.Fragment>
                  );
                })}
              </div>
            )}
          </div>
          {view === 'introduction' && (
            <div className="grid w-full shrink-0 grid-cols-2 gap-2 sm:flex sm:w-auto sm:items-center">
              <button
                onClick={handlePrevious}
                className="flex items-center justify-center gap-1.5 rounded-lg bg-gray-100 px-3 py-2 text-sm font-medium text-gray-700 transition-all hover:bg-gray-200 sm:px-4"
              >
                <ChevronLeft className="w-4 h-4" />
                上一步
              </button>
              <button
                onClick={handleNext}
                className="flex items-center justify-center gap-1.5 rounded-lg bg-gradient-to-r from-purple-600 to-fuchsia-600 px-3 py-2 text-sm font-medium text-white transition-all hover:from-purple-700 hover:to-fuchsia-700 sm:px-4"
              >
                {isLastModel ? '选择融合模型' : '下一个模型'}
                <ChevronRight className="w-4 h-4" />
              </button>
            </div>
          )}
        </div>
      </div>

      {/* Main Content */}
      <div className="flex-1 bg-white rounded-xl shadow-sm border border-gray-200 p-4 flex flex-col min-h-0">
        {view === 'introduction' ? renderIntroductionView() : renderSelectionView()}
      </div>
    </div>
  );
};

export default EnsembleModelIntroductionFlow;
