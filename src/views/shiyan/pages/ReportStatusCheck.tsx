import React, { useCallback, useEffect, useRef, useState } from 'react';
import { useNavigate } from 'react-router';
import { AlertCircle, CheckCircle, FileText, Home, Hourglass, RefreshCw, Loader2, Hash } from 'lucide-react';
import { apiClient } from '../../../utils/apiClient';
import { useAuthObjectUrl } from '../../../hooks/useAuthObjectUrl';
import { useExperiment } from '../contexts/ExperimentContext.zustand';
import Button from '../shared/components/common/Button';
import type { ReportStatusResponse } from '../services/reportStatus';
import { getRetryConflictCurrentExperimentState } from '../services/experiment';
import { getExperimentResumePath } from '../utils/routeGuards';

const formatDate = (dateString: string | null | undefined) => {
  if (!dateString) return '未记录';
  return new Date(dateString).toLocaleString('zh-CN', {
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit'
  });
};

const FALLBACK_REPORT_STATUS_ERROR = '无法获取报告状态，请稍后重试。';
const FALLBACK_REPORT_REFRESH_ERROR = '刷新报告状态失败，请稍后重试。';
const FALLBACK_RETRY_ERROR = '创建重做实验失败，请稍后重试。';
const REPORT_STATUS_POLL_INTERVAL_MS = 30_000;

const getSafeReportStatusError = (_error: unknown): string => {
  return FALLBACK_REPORT_STATUS_ERROR;
};

const formatScore = (score: number | null | undefined) => {
  if (score === null || score === undefined) return '未记录';
  return Number.isInteger(score) ? String(score) : score.toFixed(1);
};

const ReportStatusCheck: React.FC = () => {
  const navigate = useNavigate();
  const {
    ui: experimentUi,
    initialize,
    createNewExperiment,
    setIsSubmitting,
    updateState,
  } = useExperiment();
  
  const [loading, setLoading] = useState(true);
  const [statusData, setStatusData] = useState<ReportStatusResponse | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [refreshError, setRefreshError] = useState<string | null>(null);
  const [isRefreshing, setIsRefreshing] = useState(false);
  const [retryError, setRetryError] = useState<string | null>(null);
  const [isRestarting, setIsRestarting] = useState(false);
  const [isContinuingRedo, setIsContinuingRedo] = useState(false);
  const [pdfLoadError, setPdfLoadError] = useState<unknown>(null);
  const [pdfLoadAttempt, setPdfLoadAttempt] = useState(0);
  const [previousPdfLoadError, setPreviousPdfLoadError] = useState<unknown>(null);
  const statusRequestGenerationRef = useRef(0);
  const statusRequestControllerRef = useRef<AbortController | null>(null);
  const displayedReport = statusData?.report ?? statusData?.rejected_report;
  const hasLoadedStatus = statusData !== null;
  const shouldPollStatus = displayedReport?.status === 'submitted';
  const previousRejectedReport = statusData?.report && statusData.rejected_report
    ? statusData.rejected_report
    : null;
  const pdfFilePath = displayedReport?.pdf_file_available === false
    ? null
    : displayedReport?.pdf_file_path;
  const pdfPreviewUrl = useAuthObjectUrl(pdfFilePath, {
    onError: setPdfLoadError,
    logErrors: false,
    retryKey: pdfLoadAttempt,
  });
  const previousPdfFilePath = previousRejectedReport?.pdf_file_available === false
    ? null
    : previousRejectedReport?.pdf_file_path;
  const previousPdfUrl = useAuthObjectUrl(previousPdfFilePath, {
    onError: setPreviousPdfLoadError,
    logErrors: false,
  });

  useEffect(() => {
    setPdfLoadError(null);
  }, [pdfFilePath]);

  useEffect(() => {
    setPreviousPdfLoadError(null);
  }, [previousPdfFilePath]);

  const loadStatus = useCallback(async (
    mode: 'initial' | 'manual' | 'background' = 'background',
  ) => {
    statusRequestControllerRef.current?.abort();
    const controller = new AbortController();
    statusRequestControllerRef.current = controller;
    const generation = ++statusRequestGenerationRef.current;

    if (mode === 'initial') setLoading(true);
    if (mode === 'manual') setIsRefreshing(true);
    else setIsRefreshing(false);
    if (mode !== 'background') setRefreshError(null);

    try {
      const response = await apiClient.get<ReportStatusResponse>(
        '/my-latest-report-status',
        { signal: controller.signal },
      );
      if (controller.signal.aborted || generation !== statusRequestGenerationRef.current) return;

      if (
        response.redo_in_progress
        && response.rejected_report
        && response.experiment
      ) {
        setStatusData(response);
        setError(null);
        return;
      }

      const hasReport = response.has_report ?? Boolean(response.report);
      if (!hasReport || !response.report || !response.experiment) {
        if (response.experiment?.status === 'Completed') {
          navigate('/report', { replace: true });
          return;
        }
        navigate('/introduction', { replace: true });
        return;
      }

      setStatusData(response);
      setError(null);
    } catch (err) {
      if (controller.signal.aborted || generation !== statusRequestGenerationRef.current) return;
      console.error("Failed to check report status:", err);
      if (mode === 'initial') {
        setError(getSafeReportStatusError(err));
      } else if (mode === 'manual') {
        setRefreshError(FALLBACK_REPORT_REFRESH_ERROR);
      }
    } finally {
      if (!controller.signal.aborted && generation === statusRequestGenerationRef.current) {
        if (mode === 'initial') setLoading(false);
        if (mode === 'manual') setIsRefreshing(false);
      }
    }
  }, [navigate]);

  useEffect(() => {
    void loadStatus('initial');
    return () => {
      statusRequestGenerationRef.current += 1;
      statusRequestControllerRef.current?.abort();
    };
  }, [loadStatus]);

  useEffect(() => {
    if (!hasLoadedStatus) return;

    const refreshInBackground = () => void loadStatus('background');
    const intervalId = shouldPollStatus
      ? window.setInterval(refreshInBackground, REPORT_STATUS_POLL_INTERVAL_MS)
      : null;
    const handleVisibilityChange = () => {
      if (document.visibilityState === 'visible') refreshInBackground();
    };
    document.addEventListener('visibilitychange', handleVisibilityChange);
    window.addEventListener('focus', refreshInBackground);

    return () => {
      if (intervalId !== null) window.clearInterval(intervalId);
      document.removeEventListener('visibilitychange', handleVisibilityChange);
      window.removeEventListener('focus', refreshInBackground);
    };
  }, [hasLoadedStatus, loadStatus, shouldPollStatus]);

  const handleRestartExperiment = async () => {
    if (!statusData?.report || statusData.report.status !== 'rejected' || statusData.redo_in_progress) return;

    let retryRequestSucceeded = false;
    try {
      setIsRestarting(true);
      setIsSubmitting(true);
      setRetryError(null);
      setRefreshError(null);

      const retryExperiment = await createNewExperiment({
        rejectedReportId: statusData.report.report_id,
      });
      retryRequestSucceeded = true;

      // The idempotent retry response can become stale immediately after its
      // transaction commits (for example, another tab submits that attempt).
      // Resolve /active once more before leaving the status page. A missing
      // active experiment means the completed attempt now has a report, so the
      // report-status projection below must decide the destination instead.
      const latestExperiment = await initialize({ throwOnError: true });
      if (
        !latestExperiment.experiment_id
        || latestExperiment.experiment_id !== retryExperiment.experiment_id
      ) {
        await loadStatus('manual');
        return;
      }

      navigate(getExperimentResumePath(latestExperiment));
    } catch (err) {
      const currentExperiment = getRetryConflictCurrentExperimentState(err);
      if (currentExperiment) {
        // Another tab may already have created (or advanced) the retry. Refresh
        // both sources of truth before presenting the latest retry state. The
        // report-status projection is intentionally lightweight and cannot by
        // itself drive workflow routing or report submission.
        await updateState(currentExperiment, { skipSync: true });
        await loadStatus('manual');
        return;
      }
      console.error("Failed to restart experiment:", err);
      if (retryRequestSucceeded) {
        setRefreshError(FALLBACK_REPORT_REFRESH_ERROR);
      } else {
        setRetryError(FALLBACK_RETRY_ERROR);
      }
    } finally {
      setIsSubmitting(false);
      setIsRestarting(false);
    }
  };

  const handleContinueRedo = async () => {
    if (!statusData?.experiment || isContinuingRedo) return;

    try {
      setIsContinuingRedo(true);
      const latestExperiment = await initialize({ throwOnError: true });
      if (
        !latestExperiment.experiment_id
        || latestExperiment.experiment_id !== statusData.experiment.experiment_id
      ) {
        // The report projection changed again while this page was open. Keep
        // the user here, refresh the archived reason, and require a second
        // explicit continue action against the newly displayed attempt.
        await loadStatus('manual');
        return;
      }
      navigate(getExperimentResumePath(latestExperiment));
    } catch (err) {
      console.error("Failed to refresh the retry experiment:", err);
      setRefreshError(FALLBACK_REPORT_REFRESH_ERROR);
    } finally {
      setIsContinuingRedo(false);
    }
  };

  if (loading) {
    return (
      <main className="min-h-screen bg-gray-50 flex flex-col items-center justify-center">
        <h1 className="sr-only">实验报告状态</h1>
        <Loader2 className="w-10 h-10 text-blue-600 animate-spin mb-4" />
        <p className="text-gray-600">正在检查实验状态...</p>
      </main>
    );
  }

  if (error) {
    return (
      <main className="min-h-screen bg-gray-50 flex items-center justify-center p-4">
        <div className="bg-white p-8 rounded-xl shadow-sm border border-red-100 max-w-md w-full text-center">
          <AlertCircle className="w-12 h-12 text-red-500 mx-auto mb-4" />
          <h1 className="text-lg font-bold text-gray-900 mb-2">出错了</h1>
          <p className="text-gray-600 mb-6">{error}</p>
          <div className="flex flex-col gap-3">
            <Button onClick={() => void loadStatus('initial')} isLoading={loading}>
              重新检查状态
            </Button>
            <Button onClick={() => navigate('/introduction')} variant="outline">
              直接进入实验首页
            </Button>
          </div>
        </div>
      </main>
    );
  }

  if (!statusData || !displayedReport || !statusData.experiment) {
    return null; // Should not happen given logic above
  }

  const report = displayedReport;
  const isRedoInProgress = Boolean(statusData.redo_in_progress && statusData.rejected_report);
  const isRejected = report.status === 'rejected' && !isRedoInProgress;
  const isSubmitted = report.status === 'submitted';
  const isGraded = report.status === 'graded';

  const statusMeta = isRedoInProgress
    ? {
        Icon: RefreshCw,
        title: '您正在按驳回要求完整重做',
        description: '当前新实验会从第 1 步重新完成；下方持续保留上一份报告、驳回原因和提交时间，方便您随时核对要求。',
        note: '* 新报告提交前，旧报告仅供参考，不计入正式成绩。',
        panelClass: 'bg-amber-50 border-amber-300',
        iconClass: 'bg-amber-100 text-amber-900',
        titleClass: 'text-amber-950',
        textClass: 'text-amber-950',
        tagClass: 'bg-amber-100 text-amber-950',
        statusText: '重做中',
      }
    : isRejected
    ? {
        Icon: AlertCircle,
        title: '您的上一份实验报告已被驳回',
        description: '请仔细阅读下方的驳回原因和原始报告，然后点击底部按钮重新进行实验。',
        note: '* 重新开始实验将创建一个新的实验记录，您之前的进度已归档。',
        panelClass: 'bg-red-50 border-red-200',
        iconClass: 'bg-red-100 text-red-600',
        titleClass: 'text-red-900',
        textClass: 'text-red-800',
        tagClass: 'bg-red-100 text-red-700',
        statusText: '已驳回',
      }
    : isSubmitted
    ? {
        Icon: Hourglass,
        title: '您的实验报告已提交',
        description: '报告已进入教师或助教的评阅队列。评分完成后，您可以在这里查看报告得分和评语。',
        note: null,
        panelClass: 'bg-blue-50 border-blue-200',
        iconClass: 'bg-blue-100 text-blue-600',
        titleClass: 'text-blue-900',
        textClass: 'text-blue-800',
        tagClass: 'bg-blue-100 text-blue-700',
        statusText: '待评分',
      }
    : {
        Icon: CheckCircle,
        title: '您的实验报告已评分',
        description: '教师或助教已完成报告评分。请查看下方的报告得分和评语。',
        note: null,
        panelClass: 'bg-emerald-50 border-emerald-200',
        iconClass: 'bg-emerald-100 text-emerald-600',
        titleClass: 'text-emerald-900',
        textClass: 'text-emerald-800',
        tagClass: 'bg-emerald-100 text-emerald-700',
        statusText: '已评分',
      };

  const StatusIcon = statusMeta.Icon;

  return (
    <main className="min-h-screen bg-gray-50 p-8">
      <h1 className="sr-only">实验报告状态</h1>
      <div className="mx-auto grid h-[calc(100vh-4rem)] max-w-[1600px] grid-cols-12 gap-6">
        {/* 左侧：PDF 预览 */}
        <div className="col-span-7 h-full min-h-[420px]">
          <div className="bg-white rounded-xl shadow-sm border border-gray-200 p-1 h-full flex flex-col">
            <div className="p-4 border-b border-gray-100 flex justify-between items-center flex-shrink-0">
              <h2 className="font-bold text-gray-800">报告预览</h2>
              {report.pdf_file_path && report.pdf_file_available !== false && pdfPreviewUrl && (
                <a
                  href={pdfPreviewUrl}
                  download="实验报告.pdf"
                  className="text-blue-600 hover:text-blue-700 text-sm font-medium hover:underline"
                >
                  下载 PDF
                </a>
              )}
            </div>
            <div className="flex-1 bg-gray-100 rounded-b-lg overflow-hidden relative">
              {report.pdf_file_path && report.pdf_file_available === false ? (
                <div
                  className="absolute inset-0 flex flex-col items-center justify-center px-6 text-center text-gray-700 gap-3"
                  role="alert"
                >
                  <AlertCircle className="w-8 h-8 text-amber-700" aria-hidden="true" />
                  <span className="font-semibold">原报告 PDF 文件已不可用</span>
                  <span className="text-sm">驳回原因和报告状态仍会保留；如需原文件，请联系教师或助教。</span>
                </div>
              ) : report.pdf_file_path && pdfPreviewUrl ? (
                <iframe
                  src={pdfPreviewUrl}
                  className="w-full h-full border-none"
                  title="实验报告 PDF 预览"
                />
              ) : report.pdf_file_path && pdfLoadError ? (
                <div
                  className="absolute inset-0 flex flex-col items-center justify-center px-6 text-center text-gray-700 gap-3"
                  role="alert"
                >
                  <AlertCircle className="w-8 h-8 text-red-600" aria-hidden="true" />
                  <span className="font-semibold">PDF 加载失败</span>
                  <span className="text-sm">请检查网络连接后重试；报告状态和评分信息仍可正常查看。</span>
                  <Button
                    variant="outline"
                    onClick={() => {
                      setPdfLoadError(null);
                      setPdfLoadAttempt((attempt) => attempt + 1);
                    }}
                  >
                    重新加载 PDF
                  </Button>
                </div>
              ) : report.pdf_file_path ? (
                <div
                  className="absolute inset-0 flex flex-col items-center justify-center text-gray-600 gap-3"
                  role="status"
                  aria-live="polite"
                >
                  <Loader2 className="w-6 h-6 animate-spin text-blue-600" aria-hidden="true" />
                  <span>正在加载 PDF 预览...</span>
                </div>
              ) : (
                <div
                  className="absolute inset-0 flex items-center justify-center text-gray-600"
                  role="status"
                >
                  无法预览 PDF 文件
                </div>
              )}
            </div>
          </div>
        </div>

        {/* 右侧：信息与操作 (可滚动) */}
        <div className="col-span-5 h-full space-y-6 overflow-y-auto pr-2">
          {/* 状态栏 */}
          <div className={`${statusMeta.panelClass} border rounded-xl p-6 shadow-sm`}>
            <div className="flex items-start gap-4">
              <div className={`${statusMeta.iconClass} p-3 rounded-full flex-shrink-0`}>
                <StatusIcon className="w-8 h-8" />
              </div>
              <div className="flex-1">
                <h2 className={`${statusMeta.titleClass} text-2xl font-bold mb-2`}>
                  {statusMeta.title}
                </h2>
                <p className={`${statusMeta.textClass} mb-4`}>
                  {statusMeta.description}
                  {statusMeta.note && (
                    <>
                      <br />
                      <span className="text-sm opacity-80">{statusMeta.note}</span>
                    </>
                  )}
                </p>

                {isGraded && (
                  <div className="bg-white/80 border border-emerald-200 rounded-lg p-4 mb-4">
                    <h3 className="text-sm font-bold text-emerald-900 mb-1">报告得分</h3>
                    <p className="text-3xl font-bold text-gray-900">
                      {formatScore(report.grade)}
                      {report.grade != null && <span className="text-base font-medium text-gray-500 ml-1">/ 100</span>}
                    </p>
                  </div>
                )}

                {!isSubmitted && (
                  <div className="bg-white/80 border border-gray-200 rounded-lg p-4">
                    <h3 className={`${statusMeta.titleClass} text-sm font-bold mb-1 flex items-center gap-2`}>
                      <FileText className="w-4 h-4" />
                      {isRejected || isRedoInProgress ? '教师评语 / 驳回原因：' : '教师评语：'}
                    </h3>
                    <p className="text-gray-800 text-base leading-relaxed">
                      {report.feedback || '暂无评语'}
                    </p>
                  </div>
                )}

                {isSubmitted && (
                  <div className="bg-white/80 border border-blue-200 rounded-lg p-4">
                    <h3 className="text-sm font-bold text-blue-900 mb-1 flex items-center gap-2">
                      <FileText className="w-4 h-4" />
                      评阅状态：
                    </h3>
                    <p className="text-gray-800 text-base leading-relaxed">
                      暂未评分，请等待教师或助教完成评阅。
                    </p>
                  </div>
                )}
              </div>
            </div>
          </div>

          {/* 实验信息 */}
          <div className="bg-white rounded-xl shadow-sm border border-gray-200 p-6">
            <h2 className="text-lg font-bold text-gray-900 mb-4 flex items-center gap-2">
              <Hash className="w-5 h-5 text-gray-500" />
              报告信息
            </h2>
            <div className="space-y-4">
              <div className="flex justify-between border-b border-gray-100 pb-3">
                <span className="text-gray-500">提交时间</span>
                <span className="font-medium text-gray-900">{formatDate(report.submitted_at)}</span>
              </div>
              <div className="flex justify-between border-b border-gray-100 pb-3">
                <span className="text-gray-500">状态</span>
                <span className={`${statusMeta.tagClass} px-2 py-1 text-xs font-bold rounded`}>{statusMeta.statusText}</span>
              </div>
            </div>
          </div>

          {previousRejectedReport && (
            <section
              className="bg-amber-50 rounded-xl shadow-sm border border-amber-300 p-6"
              aria-labelledby="previous-rejection-title"
            >
              <h2
                id="previous-rejection-title"
                className="text-lg font-bold text-amber-950 mb-3 flex items-center gap-2"
              >
                <AlertCircle className="w-5 h-5" aria-hidden="true" />
                原驳回要求（只读）
              </h2>
              <p className="text-amber-950 whitespace-pre-wrap leading-relaxed mb-3">
                {previousRejectedReport.feedback || '教师未填写驳回原因'}
              </p>
              <p className="text-sm text-amber-900 mb-4">
                重做前原报告提交时间：{formatDate(previousRejectedReport.submitted_at)}
              </p>
              {!previousRejectedReport.pdf_file_path
                || previousRejectedReport.pdf_file_available === false ? (
                <p className="text-sm text-amber-900">原报告 PDF 文件不可用</p>
              ) : previousPdfUrl ? (
                <a
                  href={previousPdfUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center gap-2 font-medium text-blue-700 hover:text-blue-800 hover:underline"
                >
                  <FileText className="w-4 h-4" aria-hidden="true" />
                  查看重做前原报告 PDF
                </a>
              ) : previousPdfLoadError ? (
                <p className="text-sm text-red-700" role="alert">原报告 PDF 加载失败，请稍后刷新重试。</p>
              ) : (
                <p className="text-sm text-amber-900" role="status">正在准备原报告入口...</p>
              )}
            </section>
          )}

          {/* 操作区 */}
          <div className="bg-white rounded-xl shadow-sm border border-gray-200 p-6">
            <h2 className="text-lg font-bold text-gray-900 mb-4">下一步操作</h2>
            {refreshError && (
              <div role="alert" className="mb-4 rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-800">
                {refreshError}
              </div>
            )}
            {isRedoInProgress ? (
              <>
                <p className="text-sm text-gray-600 mb-6">
                  请继续当前的新实验。您可以随时返回本页核对驳回原因和下载仍可用的原报告。
                </p>
                <div className="flex flex-col gap-3">
                  <Button
                    onClick={() => void handleContinueRedo()}
                    isLoading={isContinuingRedo || experimentUi.loading}
                    disabled={isContinuingRedo || experimentUi.loading}
                    className="w-full h-12 text-lg shadow-lg hover:shadow-xl transition-all"
                  >
                    <RefreshCw className="w-5 h-5 mr-2" />
                    继续重做实验
                  </Button>
                  <Button
                    onClick={() => void loadStatus('manual')}
                    isLoading={isRefreshing}
                    variant="outline"
                    className="w-full"
                  >
                    刷新状态
                  </Button>
                </div>
              </>
            ) : isRejected ? (
              <>
                <p className="text-sm text-gray-600 mb-6">
                  您需要重新完成实验流程并提交新的报告。建议您在开始前保存或下载左侧的旧报告作为参考。
                </p>
                {retryError && (
                  <div role="alert" className="mb-4 rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-800">
                    {retryError}
                  </div>
                )}
                <Button
                  onClick={handleRestartExperiment}
                  isLoading={isRestarting}
                  disabled={isRestarting}
                  className="w-full h-12 text-lg shadow-lg hover:shadow-xl transition-all"
                >
                  <RefreshCw className="w-5 h-5 mr-2" />
                  重新进行实验
                </Button>
              </>
            ) : (
              <>
                <p className="text-sm text-gray-600 mb-6">
                  您可以进入实验首页查看实验说明，或根据页面提示继续后续操作。
                </p>
                <div className="flex flex-col gap-3">
                  {isSubmitted && (
                    <Button
                      onClick={() => void loadStatus('manual')}
                      isLoading={isRefreshing}
                      variant="outline"
                      className="w-full"
                    >
                      <RefreshCw className="w-5 h-5 mr-2" />
                      刷新评阅状态
                    </Button>
                  )}
                  <Button
                    onClick={() => navigate('/introduction')}
                    className="w-full h-12 text-lg shadow-lg hover:shadow-xl transition-all"
                  >
                    <Home className="w-5 h-5 mr-2" />
                    进入实验首页
                  </Button>
                </div>
              </>
            )}
          </div>
        </div>
      </div>
    </main>
  );
};

export default ReportStatusCheck;
