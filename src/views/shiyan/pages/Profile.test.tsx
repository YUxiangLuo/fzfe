/// <reference lib="dom" />
/// <reference types="bun-types" />

import { resolve } from 'path';
import { afterEach, describe, expect, it, mock } from 'bun:test';
import { act, cleanup, render, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router';

mock.restore();

const r = (path: string) => resolve(import.meta.dir, path);
const apiGet = mock(async () => ({
  user_id: 7,
  username: '20990007',
  full_name: '超长姓名与 Unicode 🧪 Dogfood 学生',
  email: '20990007@student-dogfood.local',
  phone_number: null,
  role: 'Student',
  created_at: '2026-07-30T00:00:00Z',
  class: null,
}));
const apiPut = mock(async () => undefined);

mock.module(r('../../../utils/apiClient.ts'), () => ({
  apiClient: {
    get: apiGet,
    put: apiPut,
  },
}));

mock.module(r('../contexts/ExperimentContext.zustand.tsx'), () => ({
  useExperiment: () => ({
    state: {
      status: 'Not Started',
      current_step: 1,
      highest_completed_step: 0,
    },
  }),
}));

describe('Profile accessibility', () => {
  afterEach(() => cleanup());

  it('provides a main landmark, named exit action, and labeled password fields', async () => {
    const { default: Profile } = await import('./Profile');
    let view!: ReturnType<typeof render>;

    await act(async () => {
      view = render(
        <MemoryRouter initialEntries={['/profile']}>
          <Profile />
        </MemoryRouter>,
      );
    });
    await waitFor(() => expect(view.getByText(/超长姓名与 Unicode/)).toBeDefined());

    expect(view.getByRole('main')).toBeDefined();
    expect(view.getAllByRole('button', { name: '进入实验' })).toHaveLength(2);
    const headerExitAction = view.getByTitle('进入实验');
    expect(headerExitAction.parentElement?.className).toContain('relative');
    expect(view.getByLabelText('当前密码')).toBeDefined();
    expect(view.getByLabelText('新密码')).toBeDefined();
    expect(view.getByLabelText('确认新密码')).toBeDefined();
  });

  it('associates the visible password policy with the new-password field', async () => {
    const { default: Profile } = await import('./Profile');
    let view!: ReturnType<typeof render>;

    await act(async () => {
      view = render(
        <MemoryRouter initialEntries={['/profile']}>
          <Profile />
        </MemoryRouter>,
      );
    });
    await waitFor(() => expect(view.getByText(/超长姓名与 Unicode/)).toBeDefined());

    const input = view.getByLabelText('新密码');
    expect(input.getAttribute('aria-describedby')).toBe('profile-password-policy');
    expect(view.getByText('至少8位，且必须同时包含字母和数字')).toBeDefined();
    expect(apiPut).not.toHaveBeenCalled();
  });
});
