import { describe, expect, it } from 'bun:test';
import {
  isNewPasswordPolicyCompliant,
  validateNewPasswordFormRule,
  validateNewPasswordPolicy,
} from './passwordPolicy';

describe('new password policy', () => {
  it('rejects short, numeric-only, and letter-only passwords', () => {
    for (const password of ['Abc123', '12345678', 'abcdefgh']) {
      expect(isNewPasswordPolicyCompliant(password)).toBe(false);
      expect(validateNewPasswordPolicy(password)).toContain('至少8位');
    }
    expect(isNewPasswordPolicyCompliant('Student123')).toBe(true);
    expect(validateNewPasswordPolicy('Student123')).toBeNull();
  });

  it('provides an Ant Design-compatible validator', async () => {
    await expect(validateNewPasswordFormRule({}, undefined)).resolves.toBeUndefined();
    await expect(validateNewPasswordFormRule({}, '12345678')).rejects.toThrow('同时包含字母和数字');
    await expect(validateNewPasswordFormRule({}, 'Student123')).resolves.toBeUndefined();
  });
});
