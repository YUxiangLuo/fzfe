import React, { useEffect, useState } from 'react';
import { AlertTriangle, FileText } from 'lucide-react';
import { Link } from 'react-router';
import { apiClient } from '../../../utils/apiClient';
import type { ReportStatusResponse, StudentReportInfo } from '../services/reportStatus';

interface RejectedRetryNoticeProps {
  retryOfExperimentId: number | null | undefined;
}

const isAbortError = (error: unknown) => (
  error instanceof Error && error.name === 'AbortError'
);

const RejectedRetryNotice: React.FC<RejectedRetryNoticeProps> = ({
  retryOfExperimentId,
}) => {
  const [rejectedReport, setRejectedReport] = useState<StudentReportInfo | null>(null);

  useEffect(() => {
    if (!retryOfExperimentId) {
      setRejectedReport(null);
      return;
    }

    const controller = new AbortController();

    apiClient.get<ReportStatusResponse>('/my-latest-report-status', {
      signal: controller.signal,
    }).then((response) => {
      if (controller.signal.aborted) return;
      setRejectedReport(
        response.redo_in_progress && response.rejected_report
          ? response.rejected_report
          : null,
      );
    }).catch((error: unknown) => {
      if (controller.signal.aborted || isAbortError(error)) return;
      // The notice is supplemental. A temporary status failure must not block
      // the student's in-progress experiment.
      setRejectedReport(null);
    });

    return () => controller.abort();
  }, [retryOfExperimentId]);

  if (!rejectedReport) return null;

  return (
    <aside
      aria-label="驳回重做提示"
      aria-live="polite"
      aria-atomic="true"
      className="border-b border-amber-300 bg-amber-50 px-4 py-3 text-amber-950"
    >
      <div className="mx-auto flex max-w-7xl flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
        <div className="flex min-w-0 items-start gap-3">
          <AlertTriangle className="mt-0.5 h-5 w-5 flex-shrink-0 text-amber-800" aria-hidden="true" />
          <p className="min-w-0 text-sm leading-6">
            <span className="font-bold">当前是驳回后的完整重做。</span>{' '}
            <span>驳回原因：{rejectedReport.feedback || '教师未填写具体原因，请按要求完整重做。'}</span>
          </p>
        </div>
        <Link
          to="/"
          className="inline-flex flex-shrink-0 items-center gap-2 self-start rounded-md border border-amber-800 px-3 py-1.5 text-sm font-semibold text-amber-950 hover:bg-amber-100 sm:self-auto"
        >
          <FileText className="h-4 w-4" aria-hidden="true" />
          查看驳回说明与原报告
        </Link>
      </div>
    </aside>
  );
};

export default RejectedRetryNotice;
