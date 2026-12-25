import { expect, test } from "@playwright/test";

test.describe("design", () => {
  test("shows tokens and base components in development", async ({ page }) => {
    await page.goto("/design");

    await expect(
      page.getByRole("heading", { level: 1, name: "Дизайн-система" }),
    ).toBeVisible();
    await expect(
      page.getByRole("heading", { level: 2, name: "Цвета" }),
    ).toBeVisible();
    await expect(
      page.getByRole("heading", { level: 2, name: "Шрифты" }),
    ).toBeVisible();
    await expect(
      page.getByRole("heading", { level: 2, name: "Размеры текста" }),
    ).toBeVisible();
    await expect(
      page.getByRole("heading", { level: 2, name: "Базовые компоненты" }),
    ).toBeVisible();

    await expect(
      page.getByText("Страница открывается только в next dev."),
    ).toBeVisible();
    await expect(page.getByText("Manrope")).toBeVisible();
    await expect(page.getByRole("button", { name: "Основная" })).toBeVisible();
    await expect(page.getByRole("button", { name: "Опасная" })).toBeVisible();
    await expect(page.getByLabel("Пароль")).toBeVisible();
    await expect(page.getByRole("button", { name: "Показать" })).toBeVisible();
  });
});
