import React from 'react';
import { Navigate, useLocation, useNavigate } from 'react-router';
import { useExperimentStore } from '../contexts/ExperimentContext.zustand';
import {
  getExperimentResumePath,
  getTrainingLockRedirectPath,
  shouldBlockBeforeUnload,
} from '../utils/routeGuards';
import {
  getStoredToken,
  redirectToLogin,
  SESSION_TOKEN_KEY,
  STUDENT_SESSION_TOKEN_KEY,
} from '../../../utils/session';

const SELF_MANAGED_STATUS_PATH = '/';
const PASSIVE_PROFILE_PATH = '/profile';

export const TrainingNavigationGuard: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const initialize = useExperimentStore(store => store.initialize);
  const experimentId = useExperimentStore(store => store.state.experiment_id);
  const isTrainingLocked = useExperimentStore(store => store.ui.isTrainingLocked);
  const loading = useExperimentStore(store => store.ui.loading);
  const trainingLockPath = useExperimentStore(store => store.ui.trainingLockPath);
  const ui = { isTrainingLocked, loading, trainingLockPath };
  const location = useLocation();
  const navigate = useNavigate();
  const trainingLockedRef = React.useRef(ui.isTrainingLocked);
  const hydrationLoadingRef = React.useRef(ui.loading);
  const experimentIdRef = React.useRef(experimentId);
  const pathnameRef = React.useRef(location.pathname);
  const authorityRefreshRef = React.useRef<Promise<void> | null>(null);

  trainingLockedRef.current = ui.isTrainingLocked;
  hydrationLoadingRef.current = ui.loading;
  experimentIdRef.current = experimentId;
  pathnameRef.current = location.pathname;

  React.useEffect(() => {
    if (!shouldBlockBeforeUnload(ui)) return;

    const handleBeforeUnload = (event: BeforeUnloadEvent) => {
      event.preventDefault();
      event.returnValue = '';
    };

    window.addEventListener('beforeunload', handleBeforeUnload);
    return () => window.removeEventListener('beforeunload', handleBeforeUnload);
  }, [ui.isTrainingLocked]);

  React.useEffect(() => {
    let active = true;
    const refreshAuthority = () => {
      if (
        trainingLockedRef.current
        || hydrationLoadingRef.current
        // ReportStatusCheck refreshes its richer report projection itself.
        || pathnameRef.current === SELF_MANAGED_STATUS_PATH
        || authorityRefreshRef.current
      ) {
        return;
      }

      const previousExperimentId = experimentIdRef.current;
      const refreshPromise = (async () => {
        try {
          const latestState = await initialize({
            throwOnError: true,
            background: true,
          });
          if (
            !active
            || trainingLockedRef.current
            || pathnameRef.current === SELF_MANAGED_STATUS_PATH
            // Profile still hydrates so another tab's retry becomes the local
            // authority, but remains visually passive while the user edits it.
            || pathnameRef.current === PASSIVE_PROFILE_PATH
          ) {
            return;
          }

          if (!latestState.experiment_id) {
            if (previousExperimentId) {
              navigate(SELF_MANAGED_STATUS_PATH, { replace: true });
            }
            return;
          }

          if (latestState.status === 'Completed') {
            navigate('/report', { replace: true });
            return;
          }

          if (latestState.experiment_id !== previousExperimentId) {
            navigate(getExperimentResumePath(latestState), { replace: true });
          }
        } catch (error) {
          // Strict hydration intentionally leaves the current route/state in
          // place. A later focus/visibility event can retry without turning a
          // transient network failure into stale-attempt navigation.
          console.warn('Failed to refresh authoritative experiment state:', error);
        } finally {
          authorityRefreshRef.current = null;
        }
      })();
      authorityRefreshRef.current = refreshPromise;
    };
    const handleVisibilityChange = () => {
      if (document.visibilityState === 'visible') refreshAuthority();
    };
    const handleStorage = (event: StorageEvent) => {
      if (event.key !== STUDENT_SESSION_TOKEN_KEY && event.key !== SESSION_TOKEN_KEY) {
        return;
      }

      // Read the effective student session after either relevant key changes.
      // This accounts for the legacy-token fallback and ignores unrelated
      // teacher/admin session events in a shared browser profile.
      if (getStoredToken('student') === null) {
        redirectToLogin();
      }
    };

    window.addEventListener('focus', refreshAuthority);
    window.addEventListener('storage', handleStorage);
    document.addEventListener('visibilitychange', handleVisibilityChange);
    return () => {
      active = false;
      window.removeEventListener('focus', refreshAuthority);
      window.removeEventListener('storage', handleStorage);
      document.removeEventListener('visibilitychange', handleVisibilityChange);
    };
  }, [initialize, navigate]);

  // Resolve missing active attempts through the report projection: it distinguishes
  // a new student from a submitted/graded report. Never mount writable steps with
  // no experiment ID, and never make this decision before hydration finishes.
  const entryPath = location.pathname.replace(/\/$/, '') || '/';
  if (
    !loading
    && !experimentId
    && !isTrainingLocked
    && ![SELF_MANAGED_STATUS_PATH, '/introduction', PASSIVE_PROFILE_PATH].includes(entryPath)
  ) {
    return <Navigate to={SELF_MANAGED_STATUS_PATH} replace />;
  }

  const redirectPath = getTrainingLockRedirectPath(ui, location.pathname);

  if (redirectPath) {
    return <Navigate to={redirectPath} replace />;
  }

  return <>{children}</>;
};
