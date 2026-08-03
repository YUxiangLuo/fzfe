/// <reference lib="dom" />
/// <reference types="bun-types" />

import { afterEach, describe, expect, it, mock } from 'bun:test';
import { cleanup, fireEvent, render } from '@testing-library/react';
import { ConfirmDialog } from './ConfirmDialog';

describe('ConfirmDialog', () => {
  afterEach(cleanup);

  it('uses an accessible warning action color and exposes modal semantics', () => {
    const view = render(
      <ConfirmDialog
        isOpen
        title="检测到最近一次实验已完成"
        message="确定要开始新的实验吗？"
        confirmText="确认开始新实验"
        onConfirm={mock(() => {})}
        onCancel={mock(() => {})}
        variant="warning"
      />,
    );

    expect(
      view.getByRole('dialog', { name: '检测到最近一次实验已完成' })
        .getAttribute('aria-modal'),
    ).toBe('true');
    expect(
      view.getByRole('button', { name: '确认开始新实验' }).className,
    ).toContain('bg-yellow-800');
  });

  it('traps focus, closes on Escape, and restores the triggering element', () => {
    const trigger = document.createElement('button');
    trigger.textContent = '打开确认框';
    document.body.appendChild(trigger);
    trigger.focus();
    const onCancel = mock(() => {});

    const view = render(
      <ConfirmDialog
        isOpen
        title="确认退出"
        message="确定退出吗？"
        onConfirm={mock(() => {})}
        onCancel={onCancel}
      />,
    );

    const cancelButton = view.getByRole('button', { name: '取消' });
    const confirmButton = view.getByRole('button', { name: '确定' });
    expect(document.activeElement).toBe(cancelButton);

    fireEvent.keyDown(document, { key: 'Tab', shiftKey: true });
    expect(document.activeElement).toBe(confirmButton);
    fireEvent.keyDown(document, { key: 'Tab' });
    expect(document.activeElement).toBe(cancelButton);

    fireEvent.keyDown(document, { key: 'Escape' });
    expect(onCancel).toHaveBeenCalledTimes(1);

    view.rerender(
      <ConfirmDialog
        isOpen={false}
        title="确认退出"
        message="确定退出吗？"
        onConfirm={mock(() => {})}
        onCancel={onCancel}
      />,
    );
    expect(document.activeElement).toBe(trigger);
    trigger.remove();
  });
});
