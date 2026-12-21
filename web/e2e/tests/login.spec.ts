import { expect, test, type Page } from "@playwright/test";

async function fillLoginForm(
  page: Page,
  values: { email: string; password: string },
) {
  await page.locator("#email").fill(values.email);
  await page.locator("#password").fill(values.password);
}

async function registerAccount(
  page: Page,
  values: { email: string; password: string },
) {
  await page.goto("/register");
  await page.locator("#email").fill(values.email);
  await page.locator("#password").fill(values.password);
  await page.locator("#passwordConfirm").fill(values.password);
  await page.getByRole("button", { name: "Создать аккаунт" }).click();
  await expect(
    page.getByRole("heading", { level: 1, name: "Аккаунт создан" }),
  ).toBeVisible();
}

test.describe("login", () => {
  test("shows client validation alerts on empty submit", async ({ page }) => {
    await page.goto("/login");
    await page.getByRole("button", { name: "Войти" }).click();

    const summary = page.getByRole("alert", { name: "Исправь ошибки в форме" });
    await expect(summary).toBeVisible();
    await expect(
      summary.getByRole("link", { name: "Укажи корректный email" }),
    ).toBeVisible();
    await expect(
      summary.getByRole("link", { name: "Пароль не короче 8 символов" }),
    ).toBeVisible();
  });

  test("logs in, keeps cookie session and redirects to links", async ({
    page,
  }) => {
    const email = `e2e-login-${Date.now()}@example.com`;
    const password = "password1";

    await registerAccount(page, { email, password });

    await page.goto("/login");
    await fillLoginForm(page, { email, password });
    await page.getByRole("button", { name: "Войти" }).click();

    await expect(page).toHaveURL("/links");
    await expect(
      page.getByRole("heading", { level: 1, name: "Мои ссылки" }),
    ).toBeVisible();
    await expect(page.getByText(email)).toBeVisible();

    const stored = await page.evaluate(() => ({
      sessionKey: window.localStorage.getItem("linkbook.session"),
      keys: Object.keys(window.localStorage),
      cookie: document.cookie,
    }));
    expect(stored.sessionKey).toBeNull();
    expect(stored.keys).not.toContain("linkbook.session");
    expect(stored.cookie).not.toContain("linkbook_session");
  });

  test("rejects wrong password", async ({ page }) => {
    const email = `e2e-login-bad-${Date.now()}@example.com`;
    const password = "password1";

    await registerAccount(page, { email, password });

    await page.goto("/login");
    await fillLoginForm(page, { email, password: "password2" });
    await page.getByRole("button", { name: "Войти" }).click();

    await expect(
      page
        .getByRole("alert", { name: "Исправь ошибки в форме" })
        .getByText("Неверный email или пароль"),
    ).toBeVisible();
  });
});
