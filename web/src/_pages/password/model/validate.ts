import type {
  PasswordChangeFieldErrors,
  PasswordChangeFormValues,
} from "./types";

const MIN_PASSWORD_LENGTH = 8;
const MAX_PASSWORD_LENGTH = 72;

/** Client-side checks aligned with registration password limits (8..72 runes). */
export function validatePasswordChangeForm(
  values: PasswordChangeFormValues,
): PasswordChangeFieldErrors {
  const errors: PasswordChangeFieldErrors = {};

  if (!values.currentPassword) {
    errors.currentPassword = "Укажи текущий пароль";
  }

  const passwordLength = [...values.newPassword].length;
  if (passwordLength < MIN_PASSWORD_LENGTH) {
    errors.newPassword = `Пароль не короче ${MIN_PASSWORD_LENGTH} символов`;
  } else if (passwordLength > MAX_PASSWORD_LENGTH) {
    errors.newPassword = `Пароль не длиннее ${MAX_PASSWORD_LENGTH} символов`;
  }

  if (!values.newPasswordConfirm) {
    errors.newPasswordConfirm = "Повтори новый пароль";
  } else if (values.newPassword !== values.newPasswordConfirm) {
    errors.newPasswordConfirm = "Пароли не совпадают";
  }

  return errors;
}

/** Single-field check for blur / clear-on-fix; uses the same rules as full validate. */
export function validatePasswordChangeField(
  field: keyof PasswordChangeFormValues,
  values: PasswordChangeFormValues,
): string | undefined {
  return validatePasswordChangeForm(values)[field];
}
