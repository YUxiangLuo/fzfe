import { describe, expect, it } from 'bun:test';
import { validatePassword } from './registerValidation';

describe('registration password validation', () => {
  it('requires at least eight characters with both letters and numbers', () => {
    for (const password of ['123456', '12345678', 'abcdefgh', 'Abc123']) {
      const result = validatePassword(password);
      expect(result.isValid).toBe(false);
      expect(result.error).toContain('至少8位');
    }

    expect(validatePassword('Student123')).toEqual({ isValid: true, error: '' });
    expect(validatePassword('Student!234')).toEqual({ isValid: true, error: '' });
  });
});
