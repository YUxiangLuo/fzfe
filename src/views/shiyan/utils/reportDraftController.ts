import type { ReportAnalysisValues } from './reportBuilder';
import { readReportDraft, REPORT_DRAFT_FIELDS, writeReportDraftField, type ReportDraftField } from './reportDraft';

export interface ReportDraftSnapshot {
  values: ReportAnalysisValues;
  conflicts: readonly ReportDraftField[];
  saveFailed: boolean;
  changedElsewhere: boolean;
  revision: number;
}

export function createReportDraftController(key: string | null) {
  let snapshot: ReportDraftSnapshot = {
    values: readReportDraft(key), conflicts: [], saveFailed: false, changedElsewhere: false, revision: 0,
  };
  const ownEdits = new Map<ReportDraftField, string>();
  const failedWrites = new Set<ReportDraftField>();
  const listeners = new Set<() => void>();

  const sync = (external = true): boolean => {
    const values = readReportDraft(key);
    const conflicts: ReportDraftField[] = [];
    for (const [field, localValue] of ownEdits) {
      if (values[field] !== localValue) {
        if (!failedWrites.has(field)) conflicts.push(field);
        // Never discard this tab's work on a conflicting storage event.
        values[field] = localValue;
      }
    }
    const changed = REPORT_DRAFT_FIELDS.some(field => values[field] !== snapshot.values[field])
      || conflicts.join() !== snapshot.conflicts.join()
      || snapshot.saveFailed !== (failedWrites.size > 0);
    if (changed) {
      snapshot = {
        values, conflicts, saveFailed: failedWrites.size > 0,
        changedElsewhere: external || snapshot.changedElsewhere,
        revision: snapshot.revision + 1,
      };
      listeners.forEach(listener => listener());
    }
    return changed;
  };

  const persist = (field: ReportDraftField, value: string) => {
    ownEdits.set(field, value);
    if (writeReportDraftField(key, field, value)) failedWrites.delete(field);
    else failedWrites.add(field);
  };

  return {
    getSnapshot: () => snapshot,
    subscribe: (listener: () => void) => {
      listeners.add(listener);
      return () => { listeners.delete(listener); };
    },
    sync,
    update: (field: ReportDraftField, value: string | ((previous: string) => string)) => {
      sync();
      persist(field, typeof value === 'function' ? value(snapshot.values[field]) : value);
      sync(false);
    },
    resolveConflicts: (choice: 'local' | 'remote') => {
      // Refresh before resolving so a second remote edit is not mistaken for
      // the version displayed when the conflict notification first appeared.
      sync();
      for (const field of snapshot.conflicts) {
        if (choice === 'local') persist(field, snapshot.values[field]);
        else {
          ownEdits.delete(field);
          failedWrites.delete(field);
        }
      }
      sync(false);
    },
  };
}
