"use client";

import Link from "next/link";
import { useState, type FormEvent } from "react";
import { ApiError } from "@/shared/api";
import { ArrowUpRight, Button, Input, Label } from "@/shared/ui";
import { registerUser } from "../api/register";
import {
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
      return { password: "Пароль не проходит требования сервера" };
    case "email_taken":
      return { email: "Этот email уже зарегистрирован" };
    case "invalid_body":
      return { form: "Некорректное тело запроса" };
    default:
      return { form: "Не удалось создать аккаунт. Попробуй позже." };
  }
}

export function RegisterForm() {
  const [values, setValues] = useState<RegisterFormValues>(initialValues);
  const [errors, setErrors] = useState<RegisterFieldErrors>({});
  const [pending, setPending] = useState(false);
  const [showPassword, setShowPassword] = useState(false);
  const [created, setCreated] = useState<RegisterResponse | null>(null);

  async function onSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();

    const nextErrors = validateRegisterForm(values);
    if (Object.keys(nextErrors).length > 0) {
      setErrors(nextErrors);
      return;
    }

    setPending(true);
    setErrors({});

    try {
      const result = await registerUser({
        email: values.email.trim(),
        password: values.password,
      });
      setCreated(result);
    } catch (error) {
      if (error instanceof ApiError) {
        setErrors(mapApiError(error));
      } else {
        setErrors({ form: "Не удалось создать аккаунт. Попробуй позже." });
      }
    } finally {
      setPending(false);
    }
  }

  if (created) {
    return (
      <div className="flex flex-col gap-5">
        <div className="flex flex-col gap-2">
          <p className="text-xs font-medium tracking-[0.18em] text-muted uppercase">
            Готово
          </p>
          <h2 className="text-3xl font-semibold tracking-tight text-foreground">
            Аккаунт создан
          </h2>
          <p className="text-sm leading-6 text-muted">
            Зарегистрирован адрес{" "}
            <span className="font-medium text-foreground">{created.email}</span>.
            Вход пока не подключен - можно вернуться на главную.
          </p>
        </div>
        <Link
          href="/"
          className="inline-flex h-12 w-full items-center justify-between rounded-[var(--radius)] bg-foreground px-5 text-sm font-medium text-background transition-colors hover:bg-foreground/90"
        >
          На главную
          <ArrowUpRight className="size-4" />
        </Link>
      </div>
    );
  }

  return (
    <form onSubmit={onSubmit} className="flex flex-col gap-6" noValidate>
      <div className="flex flex-col gap-2">
        <p className="text-xs font-medium tracking-[0.18em] text-muted uppercase">
          Начнем с аккаунта
        </p>
        <h1 className="text-3xl font-semibold tracking-tight text-foreground sm:text-4xl">
          Регистрация
        </h1>
        <p className="text-sm leading-6 text-muted">
          Email, пароль - и ваш аккаунт готов.
        </p>
      </div>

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
          onChange={(event) =>
            setValues((prev) => ({ ...prev, email: event.target.value }))
          }
        />
        {errors.email ? (
          <p className="text-sm text-danger" role="alert">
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
            autoComplete="new-password"
            placeholder="Придумайте пароль"
            value={values.password}
            invalid={Boolean(errors.password)}
            className="pr-24"
            onChange={(event) =>
              setValues((prev) => ({ ...prev, password: event.target.value }))
            }
          />
          <button
            type="button"
            className="absolute top-1/2 right-3 -translate-y-1/2 text-sm text-muted transition-colors hover:text-foreground"
            onClick={() => setShowPassword((prev) => !prev)}
            aria-pressed={showPassword}
          >
            {showPassword ? "Скрыть" : "Показать"}
          </button>
        </div>
        {errors.password ? (
          <p className="text-sm text-danger" role="alert">
            {errors.password}
          </p>
        ) : (
          <p className="text-sm text-muted">
            Минимум 8 символов. Можно использовать пробелы.
          </p>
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
          onChange={(event) =>
            setValues((prev) => ({
              ...prev,
              passwordConfirm: event.target.value,
            }))
          }
        />
        {errors.passwordConfirm ? (
          <p className="text-sm text-danger" role="alert">
            {errors.passwordConfirm}
          </p>
        ) : null}
      </div>

      {errors.form ? (
        <p className="text-sm text-danger" role="alert">
          {errors.form}
        </p>
      ) : null}

      <Button type="submit" disabled={pending} className="w-full justify-between">
        <span>{pending ? "Создаю..." : "Создать аккаунт"}</span>
        <ArrowUpRight className="size-4" />
      </Button>

      <p className="text-sm leading-6 text-muted">
        Ваш email нужен только для аккаунта. Пароль хранится в защищенном виде.
      </p>
    </form>
  );
}
