import { expect, test, type Page } from "@playwright/test";

async function fillRegisterForm(
  page: Page,
  values: { email: string; password: string; passwordConfirm?: string },
) {
  await page.locator("#email").fill(values.email);
  await page.locator("#password").fill(values.password);
  await page
    .locator("#passwordConfirm")
    .fill(values.passwordConfirm ?? values.password);
}

test.describe("registration", () => {
  test("shows client validation alerts on empty submit", async ({ page }) => {
    await page.goto("/register");
    await page.getByRole("button", { name: "Создать аккаунт" }).click();

    const summary = page.getByRole("alert", { name: "Исправь ошибки в форме" });
    await expect(summary).toBeVisible();
    await expect(
      summary.getByRole("link", { name: "Укажи корректный email" }),
    ).toBeVisible();
    await expect(
      summary.getByRole("link", { name: "Пароль не короче 8 символов" }),
    ).toBeVisible();
    await expect(
      summary.getByRole("link", { name: "Повтори пароль" }),
    ).toBeVisible();
  });

  test("creates account and shows success state", async ({ page }) => {
    const email = `e2e-${Date.now()}@example.com`;
    const password = "password1";

    await page.goto("/register");
    await fillRegisterForm(page, { email, password });
    await page.getByRole("button", { name: "Создать аккаунт" }).click();

    await expect(
      page.getByRole("heading", { level: 1, name: "Аккаунт создан" }),
    ).toBeVisible();
    await expect(page.getByText(email)).toBeVisible();
  });

  test("rejects already registered email", async ({ page }) => {
    const email = `e2e-taken-${Date.now()}@example.com`;
    const password = "password1";

    await page.goto("/register");
    await fillRegisterForm(page, { email, password });
    await page.getByRole("button", { name: "Создать аккаунт" }).click();
    await expect(
      page.getByRole("heading", { level: 1, name: "Аккаунт создан" }),
    ).toBeVisible();

    await page.goto("/register");
    await fillRegisterForm(page, { email, password });
    await page.getByRole("button", { name: "Создать аккаунт" }).click();

    await expect(
      page
        .getByRole("alert", { name: "Исправь ошибки в форме" })
        .getByRole("link", { name: "Этот email уже зарегистрирован" }),
    ).toBeVisible();
  });
});
