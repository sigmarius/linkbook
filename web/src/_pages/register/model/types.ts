export type RegisterRequest = {
  email: string;
  password: string;
};

export type RegisterResponse = {
  id: string;
  email: string;
};

export type RegisterFormValues = {
  email: string;
  password: string;
  passwordConfirm: string;
};

export type RegisterFieldErrors = Partial<
  Record<"email" | "password" | "passwordConfirm" | "form", string>
>;
