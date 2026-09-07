import { clearSession, getSessionUser, getStoredToken, hasSessionRole, isSessionExpired, LOGIN_PAGE_PATH, type SessionPortal } from './session';

/** Install once at the document entry, outside React's mount-only auth checks. */
export function installPortalSessionLifecycle(
  portal: SessionPortal,
  navigation = {
    login: () => window.location.replace(LOGIN_PAGE_PATH),
    reload: () => window.location.reload(),
  },
): () => void {
  const loadedToken = getStoredToken(portal);
  const allowedRoles = portal === 'teacher' ? ['teacher', 'assistant'] : [portal];
  const tokenKey = `${portal}Token`;
  let concealed = false;
  let previousDisplay = '';
  let previousPriority = '';
  let leaving = false;

  const conceal = () => {
    if (concealed) return;
    const style = document.documentElement.style;
    previousDisplay = style.getPropertyValue('display');
    previousPriority = style.getPropertyPriority('display');
    // Include body-level modal portals in the cached snapshot too.
    style.setProperty('display', 'none', 'important');
    concealed = true;
  };
  const reveal = () => {
    if (!concealed) return;
    const style = document.documentElement.style;
    if (previousDisplay) style.setProperty('display', previousDisplay, previousPriority);
    else style.removeProperty('display');
    concealed = false;
  };
  const validate = () => {
    if (leaving) return;
    const token = getStoredToken(portal);
    const user = getSessionUser(portal);
    if (!token || !user || !Number.isFinite(user.exp) || isSessionExpired(user) || !hasSessionRole(user, allowedRoles)) {
      conceal();
      leaving = true;
      clearSession(portal);
      navigation.login();
    } else if (token !== loadedToken) {
      // Another tab may have logged in as someone else. Rebuild all React state.
      conceal();
      leaving = true;
      navigation.reload();
    } else {
      reveal();
    }
  };
  const onPageHide = (event: PageTransitionEvent) => {
    if (event.persisted) conceal();
  };
  const onPageShow = () => {
    leaving = false;
    validate();
  };
  const onVisibility = () => {
    if (document.visibilityState === 'visible') validate();
  };
  const onStorage = (event: StorageEvent) => {
    const keys = [tokenKey, 'token', 'userRole', ...(portal === 'teacher' ? ['teacherUserRole'] : [])];
    if (event.key === null || keys.includes(event.key)) validate();
  };
  window.addEventListener('pageshow', onPageShow);
  window.addEventListener('pagehide', onPageHide);
  window.addEventListener('storage', onStorage);
  document.addEventListener('visibilitychange', onVisibility);
  validate();
  return () => {
    window.removeEventListener('pageshow', onPageShow);
    window.removeEventListener('pagehide', onPageHide);
    window.removeEventListener('storage', onStorage);
    document.removeEventListener('visibilitychange', onVisibility);
    reveal();
  };
}
