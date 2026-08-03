export interface ExperimentReportStatusInfo {
  experiment_id: number;
  status: string;
  current_step: number;
  start_time?: string | null;
  last_activity_at?: string | null;
  completion_time?: string | null;
  retry_of_experiment_id?: number | null;
}

export interface StudentReportInfo {
  report_id: number;
  experiment_id: number;
  student_id: number;
  report_content: string;
  pdf_file_path: string | null;
  pdf_file_available?: boolean;
  status: 'rejected' | 'submitted' | 'graded';
  submitted_at: string;
  grade: number | null;
  feedback: string | null;
  graded_by: number | null;
}

export interface ReportStatusResponse {
  is_rejected: boolean;
  has_report?: boolean;
  redo_in_progress?: boolean;
  experiment?: ExperimentReportStatusInfo;
  report?: StudentReportInfo;
  rejected_report?: StudentReportInfo;
}
