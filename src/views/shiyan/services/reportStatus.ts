import type { components } from '@/generated/api-schema';

export type ExperimentReportStatusInfo =
  components['schemas']['LatestReportExperimentSummary'];
export type StudentReportInfo = components['schemas']['LatestReportRecord'];
export type ReportStatusResponse = components['schemas']['LatestReportStatus'];
