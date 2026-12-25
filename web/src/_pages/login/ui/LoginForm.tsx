"use client";

import { useRouter } from "next/navigation";
import { useEffect, useId, useRef, useState, type FormEvent } from "react";
import { ApiError } from "@/shared/api";
import {
  PASSWORD_CHANGED_LOGIN_NOTICE,
  SESSION_EXPIRED_LOGIN_NOTICE,
  rememberUser,
  shouldShowPasswordChangedNotice,
  shouldShowSessionExpiredNotice,
} from "@/shared/auth";
import {
  ArrowUpRight,
  Button,
  Eyebrow,
  FieldMessage,
  FormAlert,
  Input,
  Label,
  PasswordInput,
  TextLink,
} from "@/shared/ui";
import { loginUser } from "../api/login";
import {
  validateLoginField,
  validateLoginForm,
  type LoginFieldErrors,
  type LoginFormValues,
} from "../model";

const initialValues: LoginFormValues = {
  email: "",
  password: "",
};

function mapApiError(error: ApiError): LoginFieldErrors {
  switch (error.code) {
    case "invalid_email":
      return { email: "Email некорректен или уже в недопустимом формате" };
    case "invalid_password":
      return {
        password: "Пароль не проходит требования: от 8 до 72 символов",
      };
    case "invalid_credentials":
      return { form: "Неверный email или пароль" };
    case "rate_limited":
      return {
        form: "Слишком много попыток. Подожди минуту и попробуй снова.",
      };
    case "invalid_body":
      return { form: "Некорректное тело запроса" };
    default:
      return { form: "Не удалось войти. Попробуй позже." };
  }
}

function hasFieldErrors(errors: LoginFieldErrors): boolean {
  return Boolean(errors.email || errors.password || errors.form);
}

type LoginFormProps = {
  reason?: string;
};

export function LoginForm({ reason }: LoginFormProps) {
  const router = useRouter();
  const sessionExpired = shouldShowSessionExpiredNotice(reason);
  const passwordChanged = shouldShowPasswordChangedNotice(reason);
  const idPrefix = useId();
  const emailErrorId = `${idPrefix}-email-error`;
  const passwordErrorId = `${idPrefix}-password-error`;
  const passwordHintId = `${idPrefix}-password-hint`;
  const formErrorId = `${idPrefix}-form-error`;
  const errorTitleId = `${idPrefix}-error-title`;

  const [values, setValues] = useState<LoginFormValues>(initialValues);
  const [errors, setErrors] = useState<LoginFieldErrors>({});
  const [pending, setPending] = useState(false);
  const [showPassword, setShowPassword] = useState(false);
  const [submitAttempted, setSubmitAttempted] = useState(false);
  const [focusErrorNonce, setFocusErrorNonce] = useState(0);
  const errorSummaryRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (focusErrorNonce === 0) {
      return;
    }
    errorSummaryRef.current?.focus();
  }, [focusErrorNonce]);

  function showErrors(next: LoginFieldErrors) {
    setSubmitAttempted(true);
    setErrors(next);
    if (hasFieldErrors(next)) {
      setFocusErrorNonce((n) => n + 1);
    }
  }

  function updateField(field: keyof LoginFormValues, value: string) {
    const nextValues = { ...values, [field]: value };
    setValues(nextValues);

    if (!hasFieldErrors(errors)) {
      return;
    }

    setErrors((prev) => {
      const next = { ...prev };
      if (prev[field] === undefined) {
        return next;
      }
      const message = validateLoginField(field, nextValues);
      if (message) {
        next[field] = message;
      } else {
        delete next[field];
      }
      return next;
    });
  }

  function onBlurField(field: keyof LoginFormValues) {
    const raw = values[field];
    if (raw.trim() === "") {
      return;
    }

    const message = validateLoginField(field, values);
    setErrors((prev) => {
      const next = { ...prev };
      if (message) {
        next[field] = message;
      } else {
        delete next[field];
      }
      return next;
    });
  }

  async function onSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();

    const nextErrors = validateLoginForm(values);
    if (Object.keys(nextErrors).length > 0) {
      showErrors(nextErrors);
      return;
    }

    setPending(true);
    setErrors({});
    setSubmitAttempted(false);

    try {
      const result = await loginUser({
        email: values.email.trim(),
        password: values.password,
      });
      rememberUser(result.user);
      router.push("/links");
    } catch (error) {
      if (error instanceof ApiError) {
        showErrors(mapApiError(error));
      } else {
        showErrors({ form: "Не удалось войти. Попробуй позже." });
      }
    } finally {
      setPending(false);
    }
  }

  const showSummary = submitAttempted && hasFieldErrors(errors);

  return (
    <form onSubmit={onSubmit} className="flex flex-col gap-6" noValidate>
      <div className="flex flex-col gap-2">
        <Eyebrow>Снова здесь</Eyebrow>
        <h1 className="text-3xl font-semibold tracking-tight text-text sm:text-4xl">
          Вход
        </h1>
        <FieldMessage className="leading-6">
          Email и пароль - и вы в своей библиотеке.
        </FieldMessage>
      </div>

      {sessionExpired ? (
        <FieldMessage tone="status" role="status" className="leading-6">
          {SESSION_EXPIRED_LOGIN_NOTICE}
        </FieldMessage>
      ) : null}

      {passwordChanged ? (
        <FieldMessage tone="status" role="status" className="leading-6">
          {PASSWORD_CHANGED_LOGIN_NOTICE}
        </FieldMessage>
      ) : null}

      {showSummary ? (
        <FormAlert ref={errorSummaryRef} aria-labelledby={errorTitleId}>
          <p id={errorTitleId} className="text-sm font-medium text-danger">
            Исправь ошибки в форме
          </p>
          <ul className="mt-2 list-disc space-y-1 pl-5 text-sm text-danger">
            {errors.email ? (
              <li>
                <a className="underline-offset-2 hover:underline" href="#email">
                  {errors.email}
                </a>
              </li>
            ) : null}
            {errors.password ? (
              <li>
                <a
                  className="underline-offset-2 hover:underline"
                  href="#password"
                >
                  {errors.password}
                </a>
              </li>
            ) : null}
            {errors.form ? <li id={formErrorId}>{errors.form}</li> : null}
          </ul>
        </FormAlert>
      ) : null}

      <div className="flex flex-col gap-2">
        <Label htmlFor="email">Email</Label>
        <Input
          id="email"
          name="email"
          type="email"
          autoComplete="email"
          placeholder="you@example.com"
          value={values.email}
          invalid={Boolean(errors.email)}
          aria-describedby={errors.email ? emailErrorId : undefined}
          onChange={(event) => updateField("email", event.target.value)}
          onBlur={() => onBlurField("email")}
        />
        {errors.email ? (
          <FieldMessage id={emailErrorId} tone="error">
            {errors.email}
          </FieldMessage>
        ) : null}
      </div>

      <div className="flex flex-col gap-2">
        <Label htmlFor="password">Пароль</Label>
        <PasswordInput
          id="password"
          name="password"
          autoComplete="current-password"
          placeholder="Ваш пароль"
          value={values.password}
          invalid={Boolean(errors.password)}
          visible={showPassword}
          onVisibleChange={setShowPassword}
          aria-describedby={errors.password ? passwordErrorId : passwordHintId}
          onChange={(event) => updateField("password", event.target.value)}
          onBlur={() => onBlurField("password")}
        />
        {errors.password ? (
          <FieldMessage id={passwordErrorId} tone="error">
            {errors.password}
          </FieldMessage>
        ) : (
          <FieldMessage id={passwordHintId}>Минимум 8 символов.</FieldMessage>
        )}
      </div>

      <Button
        type="submit"
        disabled={pending}
        className="w-full justify-between"
      >
        <span>{pending ? "Вхожу..." : "Войти"}</span>
        <ArrowUpRight className="size-4" />
      </Button>

      <p className="text-sm leading-6 text-text-muted">
        Нет аккаунта? <TextLink href="/register">Регистрация</TextLink>
      </p>
    </form>
  );
}
