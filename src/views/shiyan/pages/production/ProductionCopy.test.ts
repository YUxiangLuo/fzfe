/// <reference types="bun-types" />

import { describe, expect, it } from 'bun:test';
import { readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';

/**
 * Every student-facing file under pages/production, not a hand-maintained list.
 *
 * The list this replaced covered seven of fifteen files, and the terminology
 * that survived the last migration — a step name still reading 服务水平, a
 * service level the system does not offer, a page contradicting itself — sat
 * precisely in the eight it did not read.
 */
const PRODUCTION_DIR = path.dirname(new URL(import.meta.url).pathname);

const collectStudentCopy = (directory: string): string[] => {
  const files: string[] = [];
  for (const entry of readdirSync(directory, { withFileTypes: true })) {
    const entryPath = path.join(directory, entry.name);
    if (entry.isDirectory()) {
      files.push(...collectStudentCopy(entryPath));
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

const productionCopyFiles = collectStudentCopy(PRODUCTION_DIR);
const productionCopy = productionCopyFiles
  .map((file) => readFileSync(file, 'utf8'))
  .join('\n');

describe('production planning student copy', () => {
  it('does not present forecast-based plan values as realized demand or service', () => {
    for (const misleadingCopy of [
      '实际需求',
      '实际服务水平',
      '完美满足',
      '满足了所有需求',
    ]) {
      expect(productionCopy).not.toContain(misleadingCopy);
    }

    expect(productionCopy).toContain('未来真实需求可能与该预测不同');
    expect(productionCopy).toContain('计划内模拟服务水平');
    expect(productionCopy).toContain('真实表现仍需用未来观测需求和履约数据评估');
  });

  it('keeps production step subtitles localized and hides raw model identifiers', () => {
    for (const rawCopy of [
      'MPS Overview',
      'Demand, Output, Inventory & Stockout',
      'Service Level',
      'Forecast Quantity',
      'Planned Production',
      'Complete Plan View',
      'Master Production Schedule',
      'Lead Time',
      'Boosting集成',
      'Stacking集成',
      '|| state.selectedBestModel',
    ]) {
      expect(productionCopy).not.toContain(rawCopy);
    }
  });

  // The glob above is only worth having if it keeps reading the whole module.
  it('reads every student-facing file in the production module', () => {
    const covered = productionCopyFiles.map((file) => path.basename(file));
    for (const required of [
      'ProductionRoleIntroduction.tsx',
      'ProductionPlanSteps.tsx',
      'ProductionScenarioIntroduction.tsx',
      'ProductionBiasDiagnostic.tsx',
      'ProductionForecastAssumptionNote.tsx',
      'ProductionPredictionErrorAlert.tsx',
      'ProductionPlanContextV2.tsx',
      'ProductionPlanPageV2.tsx',
      'MPSTableViewV2.tsx',
      'CompletePlanView.tsx',
    ]) {
      expect(covered).toContain(required);
    }
    expect(productionCopyFiles.length).toBeGreaterThanOrEqual(15);
  });

  it('only offers service levels the system actually implements', () => {
    // mpsConstants defines 90% / 95% / 99%. Copy naming any other level sends
    // students looking for an option that does not exist.
    const offered = new Set(['90%', '95%', '99%', '100%']);
    const mentioned = productionCopy.match(/服务水平[^。；\n]{0,12}?(\d{2,3}%)/g) ?? [];
    for (const phrase of mentioned) {
      const level = phrase.match(/(\d{2,3}%)$/)?.[1];
      expect(offered.has(level ?? '')).toBe(true);
    }
  });

  it('does not present a planned service level as a verdict on the plan', () => {
    for (const overclaim of [
      '判断计划是否满足目标',
      '确保按时交付率',
      '防止缺货',
    ]) {
      expect(productionCopy).not.toContain(overclaim);
    }
  });

  it('describes production refitting without misnaming the future forecast as a baseline', () => {
    expect(productionCopy).toContain('所选历史窗口内、截至外层选择评估期末的全部已观察数据');
    expect(productionCopy).toContain('历史评估表中的回放预测不会被直接当作未来预测');
    expect(productionCopy).not.toContain('基线预测');
  });

  it('keeps the learning and MPS panes in the fixed desktop split view', () => {
    const planStepsSource = readFileSync(
      path.join(PRODUCTION_DIR, 'ProductionPlanSteps.tsx'),
      'utf8',
    );

    expect(planStepsSource).toContain('className="flex min-h-0 flex-1 flex-row gap-4 overflow-hidden"');
    expect(planStepsSource).toContain('data-testid="production-learning-pane"');
    expect(planStepsSource).toContain('data-testid="production-mps-pane"');
    expect(planStepsSource).toContain('className="min-h-0 flex-1 overflow-auto"');
    expect(planStepsSource).not.toMatch(/(?:sm|md|lg|xl|2xl):/);
  });

  it('redirects unknown nested production routes instead of rendering an empty shell', () => {
    const pageSource = readFileSync(
      path.join(PRODUCTION_DIR, 'ProductionPlanPageV2.tsx'),
      'utf8',
    );

    expect(pageSource).toContain(
      '<Route path="*" element={<Navigate to="/production/scenario" replace />} />',
    );
  });

  it('uses native keyboard controls for the production scenario carousel', () => {
    const scenarioSource = readFileSync(
      path.join(PRODUCTION_DIR, 'ProductionScenarioIntroduction.tsx'),
      'utf8',
    );

    expect(scenarioSource).toContain("Navigation, Pagination, Autoplay, A11y");
    expect(scenarioSource).toContain('aria-label="上一张生产计划情景图片"');
    expect(scenarioSource).toContain('aria-label="下一张生产计划情景图片"');
    expect(scenarioSource).not.toContain('<div className="swiper-button-prev-custom');
    expect(scenarioSource).not.toContain('<div className="swiper-button-next-custom');
  });
});
