import { afterEach, expect, mock, test } from 'bun:test';
import { installPortalSessionLifecycle } from './portalSessionLifecycle';
import { clearSession, getStoredToken, persistSession } from './session';

let dispose: (() => void) | undefined;
afterEach(() => { dispose?.(); dispose = undefined; localStorage.clear(); document.documentElement.style.removeProperty('display'); });
const token = (role: string, sub = 1, exp = Math.floor(Date.now() / 1000) + 3600) =>
  `header.${Buffer.from(JSON.stringify({ sub, role, exp })).toString('base64url')}.signature`;
const transition = (name: string, persisted = true) => {
  const event = new Event(name);
  Object.defineProperty(event, 'persisted', { value: persisted });
  window.dispatchEvent(event);
};

for (const [portal, role] of [['admin', 'Admin'], ['teacher', 'Teacher'], ['teacher', 'Assistant'], ['student', 'Student']] as const) {
  test(`${role}: cached content stays concealed and redirects after logout`, () => {
    persistSession(token(role), null, portal);
    const navigation = { login: mock(() => {}), reload: mock(() => {}) };
    dispose = installPortalSessionLifecycle(portal, navigation);
    transition('pagehide');
    expect(document.documentElement.style.display).toBe('none');
    clearSession(portal);
    transition('pageshow');
    expect(navigation.login).toHaveBeenCalledTimes(1);
    expect(document.documentElement.style.display).toBe('none');
    expect(navigation.reload).not.toHaveBeenCalled();
  });
}

test('valid BFCache restore reveals the original document style and keeps the session', () => {
  persistSession(token('Teacher'), null, 'teacher');
  document.documentElement.style.setProperty('display', 'block');
  const navigation = { login: mock(() => {}), reload: mock(() => {}) };
  dispose = installPortalSessionLifecycle('teacher', navigation);
  transition('pagehide'); transition('pageshow');
  expect(document.documentElement.style.display).toBe('block');
  expect(navigation.login).not.toHaveBeenCalled();
  expect(navigation.reload).not.toHaveBeenCalled();
});

test('a new account reloads cached React state without deleting the new session', () => {
  persistSession(token('Teacher', 1), null, 'teacher');
  const navigation = { login: mock(() => {}), reload: mock(() => {}) };
  dispose = installPortalSessionLifecycle('teacher', navigation);
  transition('pagehide');
  const next = token('Assistant', 2);
  persistSession(next, null, 'teacher');
  transition('pageshow');
  expect(navigation.reload).toHaveBeenCalledTimes(1);
  expect(navigation.login).not.toHaveBeenCalled();
  expect(getStoredToken('teacher')).toBe(next);
  expect(document.documentElement.style.display).toBe('none');
});

test('expired or wrong-role restored tokens redirect, while other portals stay signed in', () => {
  persistSession(token('Teacher'), null, 'teacher');
  const student = token('Student');
  persistSession(student, null, 'student');
  const navigation = { login: mock(() => {}), reload: mock(() => {}) };
  dispose = installPortalSessionLifecycle('teacher', navigation);
  localStorage.setItem('teacherToken', token('Teacher', 1, 1));
  transition('pageshow');
  expect(navigation.login).toHaveBeenCalledTimes(1);
  expect(getStoredToken('student')).toBe(student);
  localStorage.setItem('teacherToken', student);
  transition('pageshow');
  expect(navigation.login).toHaveBeenCalledTimes(2);
});

test('another-tab logout is handled but unrelated portal storage and disposed listeners are ignored', () => {
  persistSession(token('Admin'), null, 'admin');
  const navigation = { login: mock(() => {}), reload: mock(() => {}) };
  dispose = installPortalSessionLifecycle('admin', navigation);
  window.dispatchEvent(new StorageEvent('storage', { key: 'studentToken' }));
  expect(navigation.login).not.toHaveBeenCalled();
  clearSession('admin');
  window.dispatchEvent(new StorageEvent('storage', { key: 'adminToken' }));
  expect(navigation.login).toHaveBeenCalledTimes(1);
  dispose(); dispose = undefined;
  transition('pagehide'); transition('pageshow');
  expect(navigation.login).toHaveBeenCalledTimes(1);
});
