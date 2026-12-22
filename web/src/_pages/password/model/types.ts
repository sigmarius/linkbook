export type PasswordChangeRequest = {
  current_password: string;
  new_password: string;
};

export type PasswordChangeFormValues = {
  currentPassword: string;
  newPassword: string;
  newPasswordConfirm: string;
};

export type PasswordChangeFieldErrors = Partial<
  Record<
    "currentPassword" | "newPassword" | "newPasswordConfirm" | "form",
    string
  >
>;
