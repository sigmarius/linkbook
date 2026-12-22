"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  useEffect,
  useId,
  useRef,
  useState,
  type FormEvent,
  type MouseEvent,
} from "react";
import { ApiError } from "@/shared/api";
import {
  PASSWORD_CHANGED_LOGIN_NOTICE,
  SESSION_EXPIRED_LOGIN_NOTICE,
  rememberUser,
  shouldShowPasswordChangedNotice,
  shouldShowSessionExpiredNotice,
} from "@/shared/auth";
import { ArrowUpRight, Button, Input, Label } from "@/shared/ui";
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

  function onPasswordToggleMouseDown(event: MouseEvent<HTMLButtonElement>) {
    event.preventDefault();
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
        <p className="text-xs font-medium tracking-[0.18em] text-muted uppercase">
          Снова здесь
        </p>
        <h1 className="text-3xl font-semibold tracking-tight text-foreground sm:text-4xl">
          Вход
        </h1>
        <p className="text-sm leading-6 text-muted">
          Email и пароль - и вы в своей библиотеке.
        </p>
      </div>

      {sessionExpired ? (
        <p role="status" className="text-sm leading-6 text-foreground">
          {SESSION_EXPIRED_LOGIN_NOTICE}
        </p>
      ) : null}

      {passwordChanged ? (
        <p role="status" className="text-sm leading-6 text-foreground">
          {PASSWORD_CHANGED_LOGIN_NOTICE}
        </p>
      ) : null}

      {showSummary ? (
        <div
          ref={errorSummaryRef}
          tabIndex={-1}
          role="alert"
          aria-labelledby={errorTitleId}
          className="rounded-[var(--radius)] border border-danger/40 bg-danger/5 px-4 py-3 outline-none"
        >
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
        </div>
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
          <p id={emailErrorId} className="text-sm text-danger">
            {errors.email}
          </p>
        ) : null}
      </div>

      <div className="flex flex-col gap-2">
        <Label htmlFor="password">Пароль</Label>
        <div className="relative">
          <Input
            id="password"
            name="password"
            type={showPassword ? "text" : "password"}
            autoComplete="current-password"
            placeholder="Ваш пароль"
            value={values.password}
            invalid={Boolean(errors.password)}
            className="pr-28"
            aria-describedby={
              errors.password ? passwordErrorId : passwordHintId
            }
            onChange={(event) => updateField("password", event.target.value)}
            onBlur={() => onBlurField("password")}
          />
          <button
            type="button"
            className="absolute top-1/2 right-2 inline-flex min-h-11 -translate-y-1/2 items-center rounded-[var(--radius)] px-2.5 text-sm text-muted transition-colors hover:text-foreground focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-foreground"
            onMouseDown={onPasswordToggleMouseDown}
            onClick={() => setShowPassword((prev) => !prev)}
            aria-pressed={showPassword}
            aria-controls="password"
          >
            {showPassword ? "Скрыть" : "Показать"}
          </button>
        </div>
        {errors.password ? (
          <p id={passwordErrorId} className="text-sm text-danger">
            {errors.password}
          </p>
        ) : (
          <p id={passwordHintId} className="text-sm text-muted">
            Минимум 8 символов.
          </p>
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

      <p className="text-sm leading-6 text-muted">
        Нет аккаунта?{" "}
        <Link
          href="/register"
          className="font-medium text-foreground underline-offset-4 hover:underline"
        >
          Регистрация
        </Link>
      </p>
    </form>
  );
}
