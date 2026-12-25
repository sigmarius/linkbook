"use client";

import { useEffect, useId, useRef, useState, type FormEvent } from "react";
import { ApiError } from "@/shared/api";
import {
  ArrowUpRight,
  Button,
  ButtonLink,
  Eyebrow,
  FieldMessage,
  FormAlert,
  Input,
  Label,
  PasswordInput,
  TextLink,
} from "@/shared/ui";
import { registerUser } from "../api/register";
import {
  validateRegisterField,
  validateRegisterForm,
  type RegisterFieldErrors,
  type RegisterFormValues,
  type RegisterResponse,
} from "../model";

const initialValues: RegisterFormValues = {
  email: "",
  password: "",
  passwordConfirm: "",
};

function mapApiError(error: ApiError): RegisterFieldErrors {
  switch (error.code) {
    case "invalid_email":
      return { email: "Email некорректен или уже в недопустимом формате" };
    case "invalid_password":
      return {
        password: "Пароль не проходит требования: от 8 до 72 символов",
      };
    case "email_taken":
      return { email: "Этот email уже зарегистрирован" };
    case "invalid_body":
      return { form: "Некорректное тело запроса" };
    default:
      return { form: "Не удалось создать аккаунт. Попробуй позже." };
  }
}

function hasFieldErrors(errors: RegisterFieldErrors): boolean {
  return Boolean(
    errors.email || errors.password || errors.passwordConfirm || errors.form,
  );
}

export function RegisterForm() {
  const idPrefix = useId();
  const emailErrorId = `${idPrefix}-email-error`;
  const passwordErrorId = `${idPrefix}-password-error`;
  const passwordHintId = `${idPrefix}-password-hint`;
  const passwordConfirmErrorId = `${idPrefix}-passwordConfirm-error`;
  const formErrorId = `${idPrefix}-form-error`;
  const errorTitleId = `${idPrefix}-error-title`;

  const [values, setValues] = useState<RegisterFormValues>(initialValues);
  const [errors, setErrors] = useState<RegisterFieldErrors>({});
  const [pending, setPending] = useState(false);
  const [showPassword, setShowPassword] = useState(false);
  const [created, setCreated] = useState<RegisterResponse | null>(null);
  // Summary with role=alert only after a submit attempt, not after blur-only validation.
  const [submitAttempted, setSubmitAttempted] = useState(false);
  const [focusErrorNonce, setFocusErrorNonce] = useState(0);
  const errorSummaryRef = useRef<HTMLDivElement>(null);
  const successHeadingRef = useRef<HTMLHeadingElement>(null);

  useEffect(() => {
    if (focusErrorNonce === 0) {
      return;
    }
    errorSummaryRef.current?.focus();
  }, [focusErrorNonce]);

  useEffect(() => {
    if (!created) {
      return;
    }
    successHeadingRef.current?.focus();
  }, [created]);

  function showErrors(next: RegisterFieldErrors) {
    setSubmitAttempted(true);
    setErrors(next);
    if (hasFieldErrors(next)) {
      setFocusErrorNonce((n) => n + 1);
    }
  }

  function updateField(field: keyof RegisterFormValues, value: string) {
    const nextValues = { ...values, [field]: value };
    setValues(nextValues);

    if (!hasFieldErrors(errors)) {
      return;
    }

    setErrors((prev) => {
      const next = { ...prev };
      const syncField = (name: keyof RegisterFormValues) => {
        if (prev[name] === undefined) {
          return;
        }
        const message = validateRegisterField(name, nextValues);
        if (message) {
          next[name] = message;
        } else {
          delete next[name];
        }
      };

      syncField(field);
      if (field === "password" && prev.passwordConfirm !== undefined) {
        syncField("passwordConfirm");
      }
      return next;
    });
  }

  function onBlurField(field: keyof RegisterFormValues) {
    const raw = values[field];
    if (raw.trim() === "") {
      return;
    }

    const message = validateRegisterField(field, values);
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

    const nextErrors = validateRegisterForm(values);
    if (Object.keys(nextErrors).length > 0) {
      showErrors(nextErrors);
      return;
    }

    setPending(true);
    setErrors({});
    setSubmitAttempted(false);

    try {
      const result = await registerUser({
        email: values.email.trim(),
        password: values.password,
      });
      setCreated(result);
    } catch (error) {
      if (error instanceof ApiError) {
        showErrors(mapApiError(error));
      } else {
        showErrors({ form: "Не удалось создать аккаунт. Попробуй позже." });
      }
    } finally {
      setPending(false);
    }
  }

  if (created) {
    return (
      <div className="flex flex-col gap-5">
        <div className="flex flex-col gap-2">
          <Eyebrow>Готово</Eyebrow>
          <h1
            ref={successHeadingRef}
            tabIndex={-1}
            className="text-3xl font-semibold tracking-tight text-text outline-none"
          >
            Аккаунт создан
          </h1>
          <FieldMessage className="leading-6">
            Зарегистрирован адрес{" "}
            <span className="font-medium text-text">{created.email}</span>.
            Теперь можно войти в аккаунт.
          </FieldMessage>
        </div>
        <ButtonLink href="/login" className="w-full justify-between">
          Войти
          <ArrowUpRight className="size-4" />
        </ButtonLink>
        <TextLink href="/">На главную</TextLink>
      </div>
    );
  }

  const showSummary = submitAttempted && hasFieldErrors(errors);

  return (
    <form onSubmit={onSubmit} className="flex flex-col gap-6" noValidate>
      <div className="flex flex-col gap-2">
        <Eyebrow>Начнем с аккаунта</Eyebrow>
        <h1 className="text-3xl font-semibold tracking-tight text-text sm:text-4xl">
          Регистрация
        </h1>
        <FieldMessage className="leading-6">
          Email, пароль - и ваш аккаунт готов.
        </FieldMessage>
      </div>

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
            {errors.passwordConfirm ? (
              <li>
                <a
                  className="underline-offset-2 hover:underline"
                  href="#passwordConfirm"
                >
                  {errors.passwordConfirm}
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
          autoComplete="new-password"
          placeholder="Придумайте пароль"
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
          <FieldMessage id={passwordHintId}>
            Минимум 8 символов. Можно использовать пробелы.
          </FieldMessage>
        )}
      </div>

      <div className="flex flex-col gap-2">
        <Label htmlFor="passwordConfirm">Повтор пароля</Label>
        <Input
          id="passwordConfirm"
          name="passwordConfirm"
          type={showPassword ? "text" : "password"}
          autoComplete="new-password"
          placeholder="Повторите пароль"
          value={values.passwordConfirm}
          invalid={Boolean(errors.passwordConfirm)}
          aria-describedby={
            errors.passwordConfirm ? passwordConfirmErrorId : undefined
          }
          onChange={(event) =>
            updateField("passwordConfirm", event.target.value)
          }
          onBlur={() => onBlurField("passwordConfirm")}
        />
        {errors.passwordConfirm ? (
          <FieldMessage id={passwordConfirmErrorId} tone="error">
            {errors.passwordConfirm}
          </FieldMessage>
        ) : null}
      </div>

      <Button
        type="submit"
        disabled={pending}
        className="w-full justify-between"
      >
        <span>{pending ? "Создаю..." : "Создать аккаунт"}</span>
        <ArrowUpRight className="size-4" />
      </Button>

      <p className="text-sm leading-6 text-text-muted">
        Уже есть аккаунт? <TextLink href="/login">Войти</TextLink>
      </p>
    </form>
  );
}
