import React, { useEffect, useMemo, useRef, useState } from 'react';
import { useNavigate } from 'react-router';
import { useExperiment } from '../contexts/ExperimentContext.zustand';
import { FileText, Eye, Loader2, CheckCircle, X } from 'lucide-react';
import { apiClient } from '../../../utils/apiClient';
import { submitExperimentReport } from '../services/reportSubmission';
import { validateAnalyses } from '../utils/reportValidation';
import { readReportDraft, removeReportDraft, reportDraftKey, writeReportDraft } from '../utils/reportDraft';
import {
  buildExperimentReportMarkdown,
  buildReportViewModel,
  type ReportAnalysisValues,
  type ReportQuizResults,
  type ReportUserSummary,
} from '../utils/reportBuilder';
import { clearSession, clearSessionAndRedirect, redirectToLogin } from '../../../utils/session';

import { ExperimentOverview } from './report_components/ExperimentOverview';
import { ModelComparison } from './report_components/ModelComparison';
import { BestModelSelection } from './report_components/BestModelSelection';
import { PlanParameters } from './report_components/PlanParameters';
import { PlanDecisionResults } from './report_components/PlanDecisionResults';
import { CompletionModal, ReportPreviewModal, ValidationErrorModal } from './report_components/SubmissionModals';

const REPORT_OBSERVABILITY_TIMEOUT_MS = 5_000;
type ModelObservabilityMap = Record<string, Record<string, unknown>>;

const fetchModelObservability = async (experimentId: number): Promise<ModelObservabilityMap> => {
  const response = await apiClient.get<{ models?: ModelObservabilityMap }>(
    `/models/experiments/${experimentId}/observability`,
    { timeoutMs: REPORT_OBSERVABILITY_TIMEOUT_MS },
  );
  return response?.models ?? {};
};

const ExperimentReportContent: React.FC<{ draftKey: string | null }> = ({ draftKey }) => {
  const { state, updateState, productSalesData } = useExperiment();
  const navigate = useNavigate();

  const [userInfo, setUserInfo] = useState<ReportUserSummary | null>(null);
  const [isPreparingPreview, setIsPreparingPreview] = useState(false);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [submitSuccess, setSubmitSuccess] = useState(false);
  const [submitError, setSubmitError] = useState<string | null>(null);
  const [showCompletionModal, setShowCompletionModal] = useState(false);
  const [showValidationErrorModal, setShowValidationErrorModal] = useState(false);
  const [showPreviewModal, setShowPreviewModal] = useState(false);
  const [previewMarkdown, setPreviewMarkdown] = useState<string | null>(null);
  const [modelObservability, setModelObservability] = useState<ModelObservabilityMap>({});
  const [countdown, setCountdown] = useState(8);

  const [analysisValues, setAnalysisValues] = useState(() => readReportDraft(draftKey));
  const analysisRef = useRef(analysisValues);
  const [draftSaveFailed, setDraftSaveFailed] = useState(false);

  useEffect(() => {
    if (showCompletionModal) {
      clearSession();
      setCountdown(8);
      const timer = setInterval(() => {
        setCountdown((prev) => {
          if (prev <= 1) {
            clearInterval(timer);
            redirectToLogin();
            return 0;
          }
          return prev - 1;
        });
      }, 1000);
      return () => clearInterval(timer);
    }
  }, [showCompletionModal]);

  useEffect(() => {
    window.scrollTo(0, 0);
    const fetchUserInfo = async () => {
      try {
        const profile = await apiClient.get<ReportUserSummary>('/users/me');
        setUserInfo(profile);
      } catch (error) {
        console.error('Failed to fetch user info:', error);
      }
    };
    void fetchUserInfo();
  }, []);

  useEffect(() => {
    setModelObservability({});
    if (!state.experiment_id) return undefined;
    let cancelled = false;
    void fetchModelObservability(state.experiment_id)
      .then((models) => {
        if (!cancelled) setModelObservability(models);
      })
      .catch((error) => {
        if (!cancelled) {
          console.warn('读取模型可观测元数据失败，报告页面将使用降级说明:', error);
        }
      });
    return () => {
      cancelled = true;
    };
  }, [state.experiment_id]);

  const getAnalysisSetter = (key: string): React.Dispatch<React.SetStateAction<string>> => (value) => {
    if (!Object.hasOwn(analysisRef.current, key)) return;
    const field = key as keyof ReportAnalysisValues;
    const next = {
      ...analysisRef.current,
      [field]: typeof value === 'function' ? value(analysisRef.current[field]) : value,
    };
    analysisRef.current = next;
    // Persist in the input event, so immediate refresh/navigation cannot outrun a debounce.
    setDraftSaveFailed(!writeReportDraft(draftKey, next));
    setAnalysisValues(next);
  };
  const getAnalysisValue = (key: string) => analysisValues[key as keyof ReportAnalysisValues] || '';

  const reportViewModel = useMemo(
    () => buildReportViewModel(state, productSalesData, modelObservability),
    [modelObservability, productSalesData, state],
  );

  const buildCurrentReportMarkdown = (
    quizResults: ReportQuizResults,
    modelObservability: Record<string, Record<string, unknown>>,
  ) => buildExperimentReportMarkdown({
    state,
    userInfo,
    analyses: analysisValues,
    viewModel: buildReportViewModel(state, productSalesData, modelObservability),
    quizResults,
  });

  const fetchPreviewEvidence = async (): Promise<{
    quizResults: ReportQuizResults;
    modelObservability: Record<string, Record<string, unknown>>;
  }> => {
    if (!state.experiment_id) {
      throw new Error('实验ID不存在，无法生成报告预览');
    }

    const query = `experiment_id=${encodeURIComponent(String(state.experiment_id))}`;
    const [model, plan, observabilityResponse] = await Promise.all([
      apiClient.get<ReportQuizResults['model']>(`/quizzes/model/results?${query}`),
      apiClient.get<ReportQuizResults['plan']>(`/quizzes/plan/results?${query}`),
      fetchModelObservability(state.experiment_id)
        .catch((error) => {
          console.warn('读取模型可观测元数据失败，报告将使用降级说明:', error);
          return modelObservability;
        }),
    ]);

    return {
      quizResults: { model, plan },
      modelObservability: observabilityResponse,
    };
  };

  const handlePreview = async () => {
    if (!state.experiment_id) {
      setSubmitError('实验ID不存在，无法提交报告');
      return;
    }
    if (!validateAnalyses(analysisValues)) {
      setShowPreviewModal(false);
      setShowValidationErrorModal(true);
      return;
    }

    setShowValidationErrorModal(false);
    setIsPreparingPreview(true);
    setSubmitError(null);
    try {
      const { quizResults, modelObservability: refreshedObservability } = await fetchPreviewEvidence();
      setModelObservability(refreshedObservability);
      setPreviewMarkdown(buildCurrentReportMarkdown(quizResults, refreshedObservability));
      setShowPreviewModal(true);
    } catch (error) {
      setSubmitError(error instanceof Error ? error.message : '生成报告预览失败，请重试');
    } finally {
      setIsPreparingPreview(false);
    }
  };

  const handleConfirmSubmit = async () => {
    if (!state.experiment_id) {
      setSubmitError('实验ID不存在，无法提交报告');
      setShowPreviewModal(false);
      setShowValidationErrorModal(false);
      return;
    }
    if (!previewMarkdown) {
      setSubmitError('报告预览内容不存在，请重新生成预览');
      setShowPreviewModal(false);
      setShowValidationErrorModal(false);
      return;
    }

    setIsSubmitting(true);
    setSubmitError(null);
    setSubmitSuccess(false);
    setShowValidationErrorModal(false);

    try {
      await submitExperimentReport(state.experiment_id, previewMarkdown);
      removeReportDraft(draftKey);

      setSubmitSuccess(true);
      setShowPreviewModal(false);
      setShowValidationErrorModal(false);
      const now = new Date().toISOString();
      await updateState({ status: 'Completed', completion_time: now }, { skipSync: true });
      setShowCompletionModal(true);
    } catch (error) {
      const errorMessage = error instanceof Error ? error.message : String(error);
      setSubmitError(errorMessage || '提交报告失败，请重试');
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleLogout = () => {
    clearSessionAndRedirect();
  };

  const renderValue = (
    value: string | number | null | undefined,
    emptyLabel = '未设置',
  ) => {
    return value ?? <span className="text-gray-400">{emptyLabel}</span>;
  };

  return (
    <div className="min-h-screen bg-gray-50">
      <div className="max-w-7xl mx-auto p-8">
        <header className="mb-8">
          <div className="flex justify-between items-start">
            <div>
              <h1 className="text-4xl font-bold text-gray-900 flex items-center">
                <FileText className="w-9 h-9 mr-4 text-blue-600" />
                实验报告
              </h1>
              <p className="text-gray-600 mt-2">
                请根据实验结果，完成以下五个部分的分析，然后提交报告。
              </p>
              <p className={draftSaveFailed ? 'text-red-700 mt-2 text-sm' : 'text-gray-600 mt-2 text-sm'} role="status">
                {draftSaveFailed
                  ? '草稿暂存失败，请先复制分析内容，避免刷新后丢失。'
                  : '分析草稿会自动保存在此浏览器，提交成功后清除。'}
              </p>
            </div>
            <button
              onClick={() => navigate('/production')}
              disabled={showCompletionModal}
              className="p-2 text-gray-500 hover:bg-gray-200 rounded-full transition-colors disabled:opacity-50 disabled:cursor-not-allowed"
              title="返回"
            >
              <X className="w-6 h-6" />
            </button>
          </div>
        </header>

        <main className="space-y-8">
          <ExperimentOverview
            state={state}
            trainingData={reportViewModel.trainingData}
            evaluationData={reportViewModel.evaluationData}
            getAnalysisValue={getAnalysisValue}
            getAnalysisSetter={getAnalysisSetter}
            isSubmitting={isSubmitting}
            renderValue={renderValue}
          />
          <ModelComparison
            allModels={reportViewModel.allModels}
            baselineEvaluation={reportViewModel.baselineEvaluation}
            getAnalysisValue={getAnalysisValue}
            getAnalysisSetter={getAnalysisSetter}
            isSubmitting={isSubmitting}
            renderValue={renderValue}
          />
          <BestModelSelection
            state={state}
            bestModelMetrics={reportViewModel.bestModelMetrics}
            baselineEvaluation={reportViewModel.baselineEvaluation}
            getAnalysisValue={getAnalysisValue}
            getAnalysisSetter={getAnalysisSetter}
            isSubmitting={isSubmitting}
            renderValue={renderValue}
          />
          <PlanParameters
            state={state}
            getAnalysisValue={getAnalysisValue}
            getAnalysisSetter={getAnalysisSetter}
            isSubmitting={isSubmitting}
          />
          <PlanDecisionResults
            state={state}
            planSummary={reportViewModel.planSummary}
            getAnalysisValue={getAnalysisValue}
            getAnalysisSetter={getAnalysisSetter}
            isSubmitting={isSubmitting}
          />

          <div className="pt-8 flex justify-end">
            <button
              onClick={handlePreview}
              disabled={isSubmitting || isPreparingPreview || submitSuccess}
              className="inline-flex items-center justify-center px-8 py-4 bg-blue-600 text-white rounded-lg font-semibold hover:bg-blue-700 transition-all shadow-lg hover:shadow-xl disabled:bg-gray-400 disabled:cursor-not-allowed"
            >
              {isSubmitting || isPreparingPreview ? (
                <>
                  <Loader2 className="w-5 h-5 mr-2 animate-spin" />
                  {isSubmitting ? '提交中...' : '生成预览中...'}
                </>
              ) : submitSuccess ? (
                <>
                  <CheckCircle className="w-5 h-5 mr-2" />
                  已提交
                </>
              ) : (
                <>
                  <Eye className="w-5 h-5 mr-2" />
                  预览报告
                </>
              )}
            </button>
          </div>
          {submitError && <p className="text-right text-red-600 mt-4">{submitError}</p>}
        </main>
      </div>

      {showCompletionModal && <CompletionModal countdown={countdown} onLogout={handleLogout} />}
      {showPreviewModal && previewMarkdown && (
        <ReportPreviewModal
          markdown={previewMarkdown}
          isSubmitting={isSubmitting}
          submitError={submitError}
          onClose={() => setShowPreviewModal(false)}
          onConfirm={handleConfirmSubmit}
        />
      )}
      {showValidationErrorModal && (
        <ValidationErrorModal onClose={() => setShowValidationErrorModal(false)} />
      )}
    </div>
  );
};

const ExperimentReport: React.FC = () => {
  const { state } = useExperiment();
  const key = reportDraftKey(state.student_id, state.experiment_id);
  // Reset both draft and in-flight UI state when the account or experiment changes.
  return <ExperimentReportContent key={key ?? 'unassigned'} draftKey={key} />;
};

export default ExperimentReport;
