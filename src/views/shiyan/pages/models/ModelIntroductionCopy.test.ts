/// <reference types="bun-types" />

import { describe, expect, it } from 'bun:test';
import { readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';

const baseCopy = readFileSync(new URL('./ModelIntroductionFlow.tsx', import.meta.url), 'utf8');
const ensembleCopy = readFileSync(new URL('./EnsembleModelIntroductionFlow.tsx', import.meta.url), 'utf8');
const weightedIntroCopy = readFileSync(new URL('./WeightedEnsemble/Intro.tsx', import.meta.url), 'utf8');
const boostingIntroCopy = readFileSync(new URL('./BoostingEnsemble/Intro.tsx', import.meta.url), 'utf8');
const stackingIntroCopy = readFileSync(new URL('./StackingEnsemble/Intro.tsx', import.meta.url), 'utf8');
const progressCopy = readFileSync(new URL('./components/modelTrainingProgress.ts', import.meta.url), 'utf8');
const predictionChartCopy = readFileSync(new URL('./components/PredictionChart.tsx', import.meta.url), 'utf8');
const arimaAutoParamsCopy = readFileSync(new URL('./ARIMA/AutoParams.tsx', import.meta.url), 'utf8');
const esIntroCopy = readFileSync(new URL('./ExponentialSmoothing/Intro.tsx', import.meta.url), 'utf8');
const arimaStationarityCopy = readFileSync(new URL('./ARIMA/StationarityTable.tsx', import.meta.url), 'utf8');
const lstmResultsCopy = readFileSync(new URL('./LSTM/Results.tsx', import.meta.url), 'utf8');
const lstmNormalizationCopy = readFileSync(new URL('./LSTM/NormalizationInfo.tsx', import.meta.url), 'utf8');
const arimaIndexCopy = readFileSync(new URL('./ARIMA/index.tsx', import.meta.url), 'utf8');
const movingAverageIntroCopy = readFileSync(new URL('./MovingAverage/Intro.tsx', import.meta.url), 'utf8');
const arimaIntroCopy = readFileSync(new URL('./ARIMA/Intro.tsx', import.meta.url), 'utf8');
const informationCriteriaCopy = readFileSync(new URL('./ARIMA/InformationCriteriaInfo.tsx', import.meta.url), 'utf8');
const lstmIntroCopy = readFileSync(new URL('./LSTM/Intro.tsx', import.meta.url), 'utf8');

describe('model introduction teaching copy', () => {
  it('keeps independently scrollable introduction regions keyboard reachable', () => {
    expect(baseCopy).toContain('aria-label={`${activeModel.name}介绍内容`}');
    expect(baseCopy).toContain('aria-label="基础模型介绍进度"');
    expect(ensembleCopy).toContain('aria-label={`${activeModel.name}介绍内容`}');
    expect(ensembleCopy).toContain('aria-label="融合模型介绍进度"');
    expect(baseCopy.match(/tabIndex=\{0\}/g)?.length).toBeGreaterThanOrEqual(2);
    expect(ensembleCopy.match(/tabIndex=\{0\}/g)?.length).toBeGreaterThanOrEqual(2);
  });

  it('describes MA and SES without off-by-one or level/forecast ambiguity', () => {
    expect(baseCopy).toContain('积累满 n 个实际观测后');
    expect(baseCopy).toContain('在同一时间顺序回测或留出区间比较多个 n 值');
    expect(baseCopy).toContain('固定窗口移动平均对窗口内最近 n 期等权');
    expect(baseCopy).toContain('看到 X(t) 后估计的 t 时刻水平，用于预测下一期及以后');
    expect(baseCopy).toContain('经验残差分位范围');
    expect(baseCopy).toContain('不声明 95% 覆盖保证');
    expect(baseCopy).toContain('适用模式（数据依赖）');
    expect(baseCopy).not.toContain('表达潜力（非精度保证）');
    expect(baseCopy).toContain("title: '结构表达有限'");
    expect(baseCopy).not.toContain("scenario: '促销销量预测'");
    expect(baseCopy).not.toContain("scenario: '股票价格技术分析'");
    expect(esIntroCopy.indexOf('由用户给定平滑系数 α')).toBeLessThan(
      esIntroCopy.indexOf('估计一次指数平滑的初始水平'),
    );
  });

  it('distinguishes observation-window MA from ARIMA innovation terms in both teaching entries', () => {
    expect(movingAverageIntroCopy).toContain('先用最近 n 期观测值的算术平均预测下一期，多步预测时再把预测值滚入窗口');
    expect(movingAverageIntroCopy).toContain('ARIMA 名称中的 MA(q) 建模历史创新项（即模型的一步预测误差）');
    expect(movingAverageIntroCopy).toContain('不对最近 q 期观测值求算术平均。两者不是同一种算法');
    expect(movingAverageIntroCopy).toContain('40.00 → 43.33 → 44.44');
    expect(movingAverageIntroCopy).toContain('40.00 → 40.00 → 40.00');

    expect(arimaIntroCopy).toContain('ARIMA 的 MA(q) 建模历史创新项（即模型的一步预测误差）');
    expect(arimaIntroCopy).toContain('本系统另设的移动平均法才会先用最近 n 期观测值的算术平均预测下一期');
    expect(arimaIntroCopy).toContain('两者不是同一种算法');

    expect(baseCopy).toContain('本页 MA 指简单/递推移动平均');
    expect(baseCopy).toContain('ARIMA 名称中的 MA(q) 则建模历史创新项（一步预测误差）');
    expect(baseCopy).toContain('本系统单独教学的简单/递推移动平均才对最近 n 期观测值取算术平均');
    expect(baseCopy).toContain('40.00 → 43.33 → 44.44');
    expect(baseCopy).toContain('7 期窗口只能在完整一周上求平均并平滑局部水平');
    expect(baseCopy).toContain('不能识别或预测星期效应');
  });

  it('states the ARIMA and LSTM feasibility limits precisely', () => {
    expect(baseCopy).toContain('白噪声虽可表示为 ARIMA(0,0,0)，但没有可利用的预测结构');
    expect(baseCopy).toContain('自回归阶数（系统逐步搜索）');
    expect(baseCopy).toContain("title: '远期不确定性', description: 'd = 0 的平稳模型区间通常趋于有限宽度；d ≥ 1 时预测区间会继续随步长增长'");
    expect(baseCopy).not.toContain('均值回归特性');
    expect(baseCopy).toContain("name: '附加输入特征（用户选择）'");
    expect(baseCopy).toContain("name: '数值缩放方式（用户选择）'");
    expect(baseCopy).toContain('系统不预选默认值');
    expect(baseCopy).toContain('4 个监督窗口');
    expect(baseCopy).toContain('则直接拒绝训练');
    expect(baseCopy).toContain('本训练流程使用直接多步预测模型');
    expect(baseCopy).toContain('循环计算发生在输入的历史回看窗口内');
    expect(baseCopy).toContain('不会逐期把预测值滚回输入');
    expect(lstmIntroCopy).toContain('循环计算发生在输入的历史回看窗口内');
    expect(baseCopy).not.toContain('默认训练为直接多步预测模型');
    expect(arimaStationarityCopy).toContain('有较强证据');
    expect(arimaStationarityCopy).toContain('证据不足');
    expect(arimaStationarityCopy).not.toContain('> 通过<');
    expect(arimaStationarityCopy).not.toContain('>未通过<');
    expect(lstmResultsCopy).toContain('LSTM 训练模式与内部配置');
    expect(lstmResultsCopy).toContain('多随机种子的内部时间验证稳定性');
    expect(lstmResultsCopy).not.toContain('LSTM 训练制度');
    expect(lstmResultsCopy).not.toContain('3-seed');
  });

  it('matches weighted, boosting, and stacking copy to the implemented protocols', () => {
    expect(ensembleCopy).toContain('向等权组合收缩');
    expect(ensembleCopy).not.toContain('>0.8');
    expect(ensembleCopy).toContain('第 0 阶段在训练前缀上拟合');
    expect(ensembleCopy).not.toContain('第一阶段遍历全部候选');
    expect(ensembleCopy).toContain('首轮没有候选达到改善阈值时返回合法空链');
    expect(ensembleCopy).not.toContain('随时加入');
    expect(ensembleCopy).toContain("title: '贪心路径依赖'");
    expect(ensembleCopy).toContain('差分后序列的线性自相关');
    expect(ensembleCopy).toContain('只继承 MA 窗口、ES 的 α、ARIMA 的 d，以及 LSTM 的特征与数值缩放方式');
    expect(ensembleCopy).toContain('最多 3 个扩展窗口滚动起点折');
    expect(ensembleCopy).toContain('适用模式（数据依赖）');
    expect(ensembleCopy).not.toContain('表达潜力（非精度保证）');
    expect(ensembleCopy).toContain('不会复用元模型拟合残差');
    expect(ensembleCopy).toContain('Z_OOF = [M₁(X_OOF), …, M_K(X_OOF)]');
    expect(ensembleCopy).toContain('新样本推断：ŷ* = z*ᵀβ');
    expect(ensembleCopy).not.toContain('预测：ŷ = Zβ');
    expect(ensembleCopy).toContain('数据量少时优先使用加权平均');
    expect(ensembleCopy).not.toContain('房价预测');
    expect(weightedIntroCopy).toContain('后续不重叠校准段');
    expect(weightedIntroCopy).not.toContain('该内部验证段的组合残差校准');
    expect(boostingIntroCopy).toContain('合法保留基线并返回空链');
    expect(boostingIntroCopy).toContain('不再乘额外收缩因子（shrinkage 因子为 1.0）');
    expect(ensembleCopy).toContain('不再乘额外收缩因子（shrinkage 因子为 1.0）');
    expect(boostingIntroCopy).not.toContain('第一轮目标是销量');
    expect(stackingIntroCopy).toContain('最多 3 个扩展窗口滚动起点折');
    expect(stackingIntroCopy).not.toContain('Level-1 的组合残差校准');
    expect(progressCopy).toContain('选择第 0 阶段基线');
    expect(progressCopy).toContain('生成扩展窗口折外预测');
    expect(progressCopy).not.toContain('不确定性沿用Level-1组合残差校准');
    expect(predictionChartCopy).toContain("intervalLabel = '经验残差或正态近似回退范围'");
    expect(predictionChartCopy).not.toContain('name="95%范围上界"');
    expect(arimaAutoParamsCopy).toContain('intervalLabel="模型给出的名义 95% 预测区间"');
    expect(arimaAutoParamsCopy).toContain('ARIMA p、q 逐步搜索');
    expect(arimaAutoParamsCopy).toContain('本次选定阶数');
    expect(arimaAutoParamsCopy).toContain('确定性拟合边界');
    expect(arimaAutoParamsCopy).not.toContain('自动定阶');
    expect(arimaIndexCopy).toContain('p、q 搜索、分阶段训练与结果');
    expect(arimaIndexCopy).not.toContain('自动定阶');
    expect(arimaIntroCopy).toContain('除页面明确标注的零创新确定性边界案例外，胜出模型必须收敛');
    expect(informationCriteriaCopy).toContain('当 n &gt; e²（约 7.39）时');
    expect(informationCriteriaCopy).toContain('从 n ≥ 8 起');
    expect(informationCriteriaCopy).toContain('极短样本下不能作此无条件断言');
    expect(ensembleCopy).toContain('不是因果贡献或普遍优劣排名');
    expect(ensembleCopy).toContain("title: '数据驱动系数'");
    expect(ensembleCopy).not.toContain("title: '数据驱动权重'");
    expect(ensembleCopy).not.toContain('让模型教模型');
    expect(ensembleCopy).not.toContain('追求稳健性和鲁棒性');
    expect(stackingIntroCopy).toContain('是否改善仍需用统一评估区间确认');
    expect(stackingIntroCopy).not.toContain('更好地捕捉');
    expect(lstmNormalizationCopy).toContain('梯度整体范数的裁剪阈值设为 1.0');
    expect(lstmNormalizationCopy).not.toContain('clipnorm');
    expect(lstmNormalizationCopy).not.toContain('Standardization');
    expect(lstmNormalizationCopy).not.toContain('standard deviation');
    expect(lstmNormalizationCopy).not.toContain('（mean）');
  });

  it('does not expose unexplained internal English in the main teaching copy', () => {
    const teachingCopy = [
      baseCopy,
      ensembleCopy,
      weightedIntroCopy,
      boostingIntroCopy,
      stackingIntroCopy,
      progressCopy,
      arimaAutoParamsCopy,
      lstmResultsCopy,
    ].join('\n');

    for (const rawTerm of [
      'nominal',
      'selection RMSE',
      'teaching-demo',
      'actual-prediction',
      'final-test',
      'rolling-origin',
      'stepwise',
      '训练制度',
    ]) {
      expect(teachingCopy).not.toContain(rawTerm);
    }
  });

  // The student-facing term is 融合 throughout. 集成 survived a whole migration
  // here because this file had no assertion about it at all, while the
  // production copy test already blacklisted "Boosting集成"/"Stacking集成".
  it('uses 融合 rather than 集成 for every ensemble reference', () => {
    const modelDirectory = path.dirname(new URL(import.meta.url).pathname);
    const collect = (directory: string): string[] => {
      const files: string[] = [];
      for (const entry of readdirSync(directory, { withFileTypes: true })) {
        const entryPath = path.join(directory, entry.name);
        if (entry.isDirectory()) {
          files.push(...collect(entryPath));
        } else if (
          entry.isFile()
          && entry.name.endsWith('.tsx')
          && !entry.name.includes('.test.')
        ) {
          files.push(entryPath);
        }
      }
      return files;
    };

    const offenders = collect(modelDirectory)
      .map((file) => ({ file, text: readFileSync(file, 'utf8') }))
      // `集成` is only ever wrong inside Chinese copy; identifiers use English.
      .filter(({ text }) => /[一-鿿]*集成/.test(text))
      .map(({ file }) => path.basename(file));

    expect(offenders).toEqual([]);
  });
});
