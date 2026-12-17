export type LoginRequest = {
  email: string;
  password: string;
};

export type LoginUser = {
  id: string;
  email: string;
};

export type LoginResponse = {
  access_token: string;
  token_type: string;
  user: LoginUser;
};

export type LoginFormValues = {
  email: string;
  password: string;
};

export type LoginFieldErrors = Partial<
  Record<"email" | "password" | "form", string>
>;
