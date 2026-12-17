import type { RegisterFieldErrors, RegisterFormValues } from "./types";

const MIN_PASSWORD_LENGTH = 8;
const MAX_PASSWORD_LENGTH = 72;

function isNonEmptyEmail(value: string): boolean {
  const trimmed = value.trim();
  if (!trimmed) {
    return false;
  }
  // Lightweight client check; server applies the real ASCII/email rules.
  return trimmed.includes("@") && !trimmed.includes(" ");
}

/** Client-side checks aligned with API limits (8..72 password runes). */
export function validateRegisterForm(
  values: RegisterFormValues,
): RegisterFieldErrors {
  const errors: RegisterFieldErrors = {};

  if (!isNonEmptyEmail(values.email)) {
    errors.email = "Укажи корректный email";
  }

  const passwordLength = [...values.password].length;
  if (passwordLength < MIN_PASSWORD_LENGTH) {
    errors.password = `Пароль не короче ${MIN_PASSWORD_LENGTH} символов`;
  } else if (passwordLength > MAX_PASSWORD_LENGTH) {
    errors.password = `Пароль не длиннее ${MAX_PASSWORD_LENGTH} символов`;
  }

  if (!values.passwordConfirm) {
    errors.passwordConfirm = "Повтори пароль";
  } else if (values.password !== values.passwordConfirm) {
    errors.passwordConfirm = "Пароли не совпадают";
  }

  return errors;
}

/** Single-field check for blur / clear-on-fix; uses the same rules as full validate. */
export function validateRegisterField(
  field: keyof RegisterFormValues,
  values: RegisterFormValues,
): string | undefined {
  return validateRegisterForm(values)[field];
}
