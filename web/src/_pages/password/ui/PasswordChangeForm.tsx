"use client";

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
  dropBrowserSessionAfterAuthFailure,
  finishPasswordChange,
  loginPathAfterPasswordChange,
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
} from "@/shared/ui";
import { changePassword } from "../api/password";
import {
  validatePasswordChangeField,
  validatePasswordChangeForm,
  type PasswordChangeFieldErrors,
  type PasswordChangeFormValues,
} from "../model";

const initialValues: PasswordChangeFormValues = {
  currentPassword: "",
  newPassword: "",
  newPasswordConfirm: "",
};

function mapApiError(error: ApiError): PasswordChangeFieldErrors {
  switch (error.code) {
    case "invalid_current_password":
      return { currentPassword: "Неверный текущий пароль" };
    case "invalid_password":
      return {
        newPassword: "Пароль не проходит требования: от 8 до 72 символов",
      };
    case "invalid_body":
      return { form: "Некорректное тело запроса" };
    default:
      return { form: "Не удалось сменить пароль. Попробуй позже." };
  }
}

function hasFieldErrors(errors: PasswordChangeFieldErrors): boolean {
  return Boolean(
    errors.currentPassword ||
    errors.newPassword ||
    errors.newPasswordConfirm ||
    errors.form,
  );
}

export function PasswordChangeForm() {
  const router = useRouter();
  const idPrefix = useId();
  const currentPasswordErrorId = `${idPrefix}-currentPassword-error`;
  const newPasswordErrorId = `${idPrefix}-newPassword-error`;
  const newPasswordHintId = `${idPrefix}-newPassword-hint`;
  const newPasswordConfirmErrorId = `${idPrefix}-newPasswordConfirm-error`;
  const formErrorId = `${idPrefix}-form-error`;
  const errorTitleId = `${idPrefix}-error-title`;

  const [values, setValues] = useState<PasswordChangeFormValues>(initialValues);
  const [errors, setErrors] = useState<PasswordChangeFieldErrors>({});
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

  function showErrors(next: PasswordChangeFieldErrors) {
    setSubmitAttempted(true);
    setErrors(next);
    if (hasFieldErrors(next)) {
      setFocusErrorNonce((n) => n + 1);
    }
  }

  function updateField(field: keyof PasswordChangeFormValues, value: string) {
    const nextValues = { ...values, [field]: value };
    setValues(nextValues);

    if (!hasFieldErrors(errors)) {
      return;
    }

    setErrors((prev) => {
      const next = { ...prev };
      const syncField = (name: keyof PasswordChangeFormValues) => {
        if (prev[name] === undefined) {
          return;
        }
        const message = validatePasswordChangeField(name, nextValues);
        if (message) {
          next[name] = message;
        } else {
          delete next[name];
        }
      };

      syncField(field);
      if (field === "newPassword" && prev.newPasswordConfirm !== undefined) {
        syncField("newPasswordConfirm");
      }
      return next;
    });
  }

  function onBlurField(field: keyof PasswordChangeFormValues) {
    const raw = values[field];
    if (raw.trim() === "") {
      return;
    }

    const message = validatePasswordChangeField(field, values);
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

  // Keep focus in the field so blur does not insert an error and move the submit
  // button between mousedown and click. The first submit must reach the form.
  function onSubmitMouseDown(event: MouseEvent<HTMLButtonElement>) {
    event.preventDefault();
  }

  async function onSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();

    const nextErrors = validatePasswordChangeForm(values);
    if (Object.keys(nextErrors).length > 0) {
      showErrors(nextErrors);
      return;
    }

    setPending(true);
    setErrors({});
    setSubmitAttempted(false);

    try {
      await changePassword({
        current_password: values.currentPassword,
        new_password: values.newPassword,
      });
      finishPasswordChange();
      router.replace(loginPathAfterPasswordChange());
    } catch (error) {
      if (error instanceof ApiError && error.status === 401) {
        router.replace(dropBrowserSessionAfterAuthFailure(error.code));
        return;
      }
      if (error instanceof ApiError) {
        showErrors(mapApiError(error));
      } else {
        showErrors({ form: "Не удалось сменить пароль. Попробуй позже." });
      }
    } finally {
      setPending(false);
    }
  }

  const showSummary = submitAttempted && hasFieldErrors(errors);

  return (
    <form onSubmit={onSubmit} className="flex flex-col gap-6" noValidate>
      <div className="flex flex-col gap-2">
        <Eyebrow>Аккаунт</Eyebrow>
        <h2 className="text-2xl font-semibold tracking-tight text-text">
          Смена пароля
        </h2>
        <FieldMessage className="leading-6">
          Текущий пароль, новый и повтор нового. После успеха нужно войти снова.
        </FieldMessage>
      </div>

      {showSummary ? (
        <FormAlert ref={errorSummaryRef} aria-labelledby={errorTitleId}>
          <p id={errorTitleId} className="text-sm font-medium text-danger">
            Исправь ошибки в форме
          </p>
          <ul className="mt-2 list-disc space-y-1 pl-5 text-sm text-danger">
            {errors.currentPassword ? (
              <li>
                <a
                  className="underline-offset-2 hover:underline"
                  href="#currentPassword"
                >
                  {errors.currentPassword}
                </a>
              </li>
            ) : null}
            {errors.newPassword ? (
              <li>
                <a
                  className="underline-offset-2 hover:underline"
                  href="#newPassword"
                >
                  {errors.newPassword}
                </a>
              </li>
            ) : null}
            {errors.newPasswordConfirm ? (
              <li>
                <a
                  className="underline-offset-2 hover:underline"
                  href="#newPasswordConfirm"
                >
                  {errors.newPasswordConfirm}
                </a>
              </li>
            ) : null}
            {errors.form ? <li id={formErrorId}>{errors.form}</li> : null}
          </ul>
        </FormAlert>
      ) : null}

      <div className="flex flex-col gap-2">
        <Label htmlFor="currentPassword">Текущий пароль</Label>
        <Input
          id="currentPassword"
          name="currentPassword"
          type={showPassword ? "text" : "password"}
          autoComplete="current-password"
          placeholder="Текущий пароль"
          value={values.currentPassword}
          invalid={Boolean(errors.currentPassword)}
          aria-describedby={
            errors.currentPassword ? currentPasswordErrorId : undefined
          }
          onChange={(event) =>
            updateField("currentPassword", event.target.value)
          }
          onBlur={() => onBlurField("currentPassword")}
        />
        <FieldMessage
          id={currentPasswordErrorId}
          tone="error"
          className="min-h-5"
        >
          {errors.currentPassword ?? ""}
        </FieldMessage>
      </div>

      <div className="flex flex-col gap-2">
        <Label htmlFor="newPassword">Новый пароль</Label>
        <PasswordInput
          id="newPassword"
          name="newPassword"
          autoComplete="new-password"
          placeholder="Новый пароль"
          value={values.newPassword}
          invalid={Boolean(errors.newPassword)}
          visible={showPassword}
          onVisibleChange={setShowPassword}
          aria-describedby={
            errors.newPassword ? newPasswordErrorId : newPasswordHintId
          }
          onChange={(event) => updateField("newPassword", event.target.value)}
          onBlur={() => onBlurField("newPassword")}
        />
        {errors.newPassword ? (
          <FieldMessage id={newPasswordErrorId} tone="error">
            {errors.newPassword}
          </FieldMessage>
        ) : (
          <FieldMessage id={newPasswordHintId}>
            Минимум 8 символов.
          </FieldMessage>
        )}
      </div>

      <div className="flex flex-col gap-2">
        <Label htmlFor="newPasswordConfirm">Повтор нового пароля</Label>
        <Input
          id="newPasswordConfirm"
          name="newPasswordConfirm"
          type={showPassword ? "text" : "password"}
          autoComplete="new-password"
          placeholder="Повторите новый пароль"
          value={values.newPasswordConfirm}
          invalid={Boolean(errors.newPasswordConfirm)}
          aria-describedby={
            errors.newPasswordConfirm ? newPasswordConfirmErrorId : undefined
          }
          onChange={(event) =>
            updateField("newPasswordConfirm", event.target.value)
          }
          onBlur={() => onBlurField("newPasswordConfirm")}
        />
        <FieldMessage
          id={newPasswordConfirmErrorId}
          tone="error"
          className="min-h-5"
        >
          {errors.newPasswordConfirm ?? ""}
        </FieldMessage>
      </div>

      <Button
        type="submit"
        disabled={pending}
        className="w-full justify-between"
        onMouseDown={onSubmitMouseDown}
      >
        <span>{pending ? "Сохраняю..." : "Сменить пароль"}</span>
        <ArrowUpRight className="size-4" />
      </Button>
    </form>
  );
}
