/**
 * Single source of truth for deciding whether backend-authored text may be
 * rendered to a student.
 *
 * Model services return Python validation details, and the API client prefixes
 * transport failures with `HTTP <status> - `. Some of that text is genuinely
 * useful ("训练区间长度不能小于移动平均窗口"), but the same channel can carry
 * tracebacks, absolute paths, artifact filenames, and internal identifiers.
 * Every place that wants to surface backend text must gate it here rather than
 * keeping its own copy of the pattern.
 */

export const PYTHON_ERROR_PREFIX = /^\[(?:PYTHON_)?(?:VALIDATION|DATA|MODEL|TIMEOUT)\]\s*/i;

export const INTERNAL_TRAINING_DETAIL_PATTERN =
  /Traceback|(?:Value|Type|Runtime|Key|Index|FileNotFound|OS)Error|https?:\/\/|(?:\/[\w.@-]+){2,}|[A-Za-z]:\\|\.py:\d+|(?:request|run|experiment|student)[_-]?id|sha-?256|candidate_state|artifact_dir|artifact_path|model_file/i;

const CONTROL_CHARACTER_PATTERN = /[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/;
const CHINESE_CHARACTER_PATTERN = /[\u3400-\u9fff]/;

/**
 * Strip transport/protocol prefixes and return the detail only when it is safe
 * to show a student. Returns `null` instead of a fallback so each caller keeps
 * copy that fits its own context (training vs. production prediction).
 */
export const toStudentSafeDetail = (
  rawDetail: string,
  maxLength = 300,
): string | null => {
  const detail = rawDetail
    .replace(/^(?:HTTP\s+\d+\s*(?:-\s*)?)+/i, '')
    .replace(PYTHON_ERROR_PREFIX, '')
    .trim();

  if (
    detail.length === 0
    || detail.length > maxLength
    || !CHINESE_CHARACTER_PATTERN.test(detail)
    || CONTROL_CHARACTER_PATTERN.test(detail)
    || INTERNAL_TRAINING_DETAIL_PATTERN.test(detail)
  ) {
    return null;
  }

  return detail;
};
