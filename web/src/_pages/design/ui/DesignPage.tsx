"use client";

import { useState } from "react";
import {
  ArrowUpRight,
  BrandMark,
  Button,
  ButtonLink,
  Card,
  Eyebrow,
  FieldMessage,
  FormAlert,
  Input,
  Label,
  PageHeader,
  PasswordInput,
  TextLink,
} from "@/shared/ui";

const semanticColors = [
  { name: "canvas", token: "--canvas", className: "bg-canvas" },
  { name: "surface", token: "--surface", className: "bg-surface" },
  {
    name: "surface-muted",
    token: "--surface-muted",
    className: "bg-surface-muted",
  },
  { name: "text", token: "--text", className: "bg-text" },
  {
    name: "text-secondary",
    token: "--text-secondary",
    className: "bg-text-secondary",
  },
  { name: "text-muted", token: "--text-muted", className: "bg-text-muted" },
  { name: "accent", token: "--accent", className: "bg-accent" },
  {
    name: "accent-hover",
    token: "--accent-hover",
    className: "bg-accent-hover",
  },
  { name: "accent-soft", token: "--accent-soft", className: "bg-accent-soft" },
  { name: "on-accent", token: "--on-accent", className: "bg-on-accent" },
  { name: "line", token: "--line", className: "bg-line" },
  { name: "danger", token: "--danger", className: "bg-danger" },
  { name: "focus", token: "--focus", className: "bg-focus" },
] as const;

const typeSizes = [
  { name: "xs", className: "text-xs" },
  { name: "sm", className: "text-sm" },
  { name: "md", className: "text-base" },
  { name: "lg", className: "text-lg" },
  { name: "xl", className: "text-xl" },
  { name: "2xl", className: "text-2xl" },
  { name: "3xl", className: "text-3xl" },
] as const;

export function DesignPage() {
  const [passwordVisible, setPasswordVisible] = useState(false);
  const [password, setPassword] = useState("secret-password");

  return (
    <div className="flex min-h-full flex-1 flex-col">
      <PageHeader />

      <main className="mx-auto flex w-full max-w-5xl flex-1 flex-col gap-12 px-6 py-10 sm:py-14">
        <div className="flex flex-col gap-3">
          <Eyebrow>Разработка</Eyebrow>
          <h1 className="text-3xl font-semibold tracking-tight text-text sm:text-4xl">
            Дизайн-система
          </h1>
          <p className="max-w-2xl text-base leading-7 text-text-muted">
            Цвета, шрифты, размеры текста и базовые компоненты Linkbook.
            Страница открывается только в `next dev`.
          </p>
        </div>

        <section
          aria-labelledby="design-colors"
          className="flex flex-col gap-4"
        >
          <h2
            id="design-colors"
            className="text-xl font-semibold tracking-tight text-text"
          >
            Цвета
          </h2>
          <ul className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
            {semanticColors.map((color) => (
              <li key={color.name}>
                <Card className="flex items-center gap-3">
                  <span
                    className={`size-12 shrink-0 rounded-[var(--radius-md)] border border-line ${color.className}`}
                    aria-hidden
                  />
                  <span className="flex min-w-0 flex-col gap-1">
                    <span className="text-sm font-medium text-text">
                      {color.name}
                    </span>
                    <span className="font-mono text-xs text-text-muted">
                      {color.token}
                    </span>
                  </span>
                </Card>
              </li>
            ))}
          </ul>
        </section>

        <section aria-labelledby="design-fonts" className="flex flex-col gap-4">
          <h2
            id="design-fonts"
            className="text-xl font-semibold tracking-tight text-text"
          >
            Шрифты
          </h2>
          <Card className="flex flex-col gap-4">
            <div className="flex flex-col gap-1">
              <p className="text-sm font-medium text-text">Manrope</p>
              <p className="font-sans text-lg text-text">
                Съешь еще этих мягких французских булок. Linkbook 123
              </p>
            </div>
            <div className="flex flex-col gap-1">
              <p className="text-sm font-medium text-text">Geist Mono</p>
              <p className="font-mono text-sm text-text">
                https://example.com/article?id=42
              </p>
            </div>
          </Card>
        </section>

        <section aria-labelledby="design-type" className="flex flex-col gap-4">
          <h2
            id="design-type"
            className="text-xl font-semibold tracking-tight text-text"
          >
            Размеры текста
          </h2>
          <Card className="flex flex-col gap-3">
            {typeSizes.map((size) => (
              <p key={size.name} className={`${size.className} text-text`}>
                {size.name}: Хорошие ссылки в одном месте
              </p>
            ))}
          </Card>
        </section>

        <section
          aria-labelledby="design-components"
          className="flex flex-col gap-8"
        >
          <h2
            id="design-components"
            className="text-xl font-semibold tracking-tight text-text"
          >
            Базовые компоненты
          </h2>

          <div className="flex flex-col gap-3">
            <h3 className="text-base font-semibold text-text">BrandMark</h3>
            <div className="flex flex-wrap items-center gap-6">
              <BrandMark />
              <BrandMark asLink={false} />
            </div>
          </div>

          <div className="flex flex-col gap-3">
            <h3 className="text-base font-semibold text-text">Button</h3>
            <div className="flex flex-wrap items-center gap-3">
              <Button type="button">Основная</Button>
              <Button type="button" variant="secondary">
                Вторая
              </Button>
              <Button type="button" variant="ghost">
                Тихая
              </Button>
              <Button type="button" variant="danger">
                Опасная
              </Button>
              <Button type="button" disabled>
                Недоступна
              </Button>
            </div>
          </div>

          <div className="flex flex-col gap-3">
            <h3 className="text-base font-semibold text-text">ButtonLink</h3>
            <ButtonLink href="/" className="w-fit justify-between gap-4">
              На главную
              <ArrowUpRight className="size-4" />
            </ButtonLink>
          </div>

          <div className="flex flex-col gap-3">
            <h3 className="text-base font-semibold text-text">TextLink</h3>
            <div className="flex flex-wrap items-center gap-4">
              <TextLink href="/login">Войти</TextLink>
              <TextLink href="/" tone="muted">
                На главную
              </TextLink>
              <TextLink href="https://example.com" external>
                Внешняя ссылка
              </TextLink>
            </div>
          </div>

          <div className="flex flex-col gap-3">
            <h3 className="text-base font-semibold text-text">Card</h3>
            <div className="grid gap-3 sm:grid-cols-2">
              <Card>
                <p className="text-sm text-text">Обычная карточка</p>
              </Card>
              <Card highlighted>
                <p className="text-sm text-text">Выделенная карточка</p>
              </Card>
            </div>
          </div>

          <div className="flex max-w-md flex-col gap-4">
            <h3 className="text-base font-semibold text-text">Поля</h3>
            <div className="flex flex-col gap-2">
              <Label htmlFor="design-email">Email</Label>
              <Input
                id="design-email"
                name="email"
                type="email"
                placeholder="you@example.com"
                defaultValue=""
              />
              <FieldMessage>Подпись под полем.</FieldMessage>
            </div>
            <div className="flex flex-col gap-2">
              <Label htmlFor="design-email-invalid">Email с ошибкой</Label>
              <Input
                id="design-email-invalid"
                invalid
                defaultValue="bad"
                aria-describedby="design-email-error"
              />
              <FieldMessage id="design-email-error" tone="error">
                Укажи корректный email
              </FieldMessage>
            </div>
            <div className="flex flex-col gap-2">
              <Label htmlFor="design-password">Пароль</Label>
              <PasswordInput
                id="design-password"
                value={password}
                visible={passwordVisible}
                onVisibleChange={setPasswordVisible}
                onChange={(event) => setPassword(event.target.value)}
              />
            </div>
          </div>

          <div className="flex max-w-md flex-col gap-3">
            <h3 className="text-base font-semibold text-text">FormAlert</h3>
            <FormAlert>
              <p className="text-sm font-medium text-danger">
                Исправь ошибки в форме
              </p>
              <p className="mt-2 text-sm text-danger">Пример сводки ошибок.</p>
            </FormAlert>
          </div>

          <div className="flex flex-col gap-3">
            <h3 className="text-base font-semibold text-text">Eyebrow</h3>
            <Eyebrow>Библиотека</Eyebrow>
          </div>

          <div className="flex flex-col gap-3">
            <h3 className="text-base font-semibold text-text">PageHeader</h3>
            <Card className="overflow-hidden p-0">
              <PageHeader />
            </Card>
          </div>
        </section>
      </main>
    </div>
  );
}
