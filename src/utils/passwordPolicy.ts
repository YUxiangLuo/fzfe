export const MIN_NEW_PASSWORD_LENGTH = 8;
export const NEW_PASSWORD_POLICY_MESSAGE =
  `密码至少${MIN_NEW_PASSWORD_LENGTH}位，且必须同时包含字母和数字`;

export const isNewPasswordPolicyCompliant = (password: string): boolean =>
  password.length >= MIN_NEW_PASSWORD_LENGTH
  && /[A-Za-z]/.test(password)
  && /\d/.test(password);

export const validateNewPasswordPolicy = (password: string): string | null => {
  if (!password) return '密码不能为空';
  return isNewPasswordPolicyCompliant(password)
    ? null
    : NEW_PASSWORD_POLICY_MESSAGE;
};

/** Ant Design-compatible validator; `required` remains a separate form rule. */
export const validateNewPasswordFormRule = (_rule: unknown, value?: string): Promise<void> => {
  if (!value) return Promise.resolve();
  const error = validateNewPasswordPolicy(value);
  return error ? Promise.reject(new Error(error)) : Promise.resolve();
};
