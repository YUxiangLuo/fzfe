import { useEffect, useMemo, useSyncExternalStore } from 'react';
import { isReportDraftStorageKey } from '../utils/reportDraft';
import { createReportDraftController } from '../utils/reportDraftController';

export function useReportDraft(key: string | null) {
  const controller = useMemo(() => createReportDraftController(key), [key]);
  const snapshot = useSyncExternalStore(controller.subscribe, controller.getSnapshot);
  useEffect(() => {
    const onStorage = (event: StorageEvent) => {
      if (key && event.storageArea === localStorage && isReportDraftStorageKey(key, event.key)) controller.sync();
    };
    window.addEventListener('storage', onStorage);
    // Catch a change between the initial read and attaching the listener.
    controller.sync();
    return () => window.removeEventListener('storage', onStorage);
  }, [controller, key]);
  return { ...snapshot, controller };
}
