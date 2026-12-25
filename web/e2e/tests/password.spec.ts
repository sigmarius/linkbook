import { expect, test, type Page } from "@playwright/test";
import { expireSessionsForEmail } from "../expire-session";

const EXPIRED_NOTICE = "Сессия истекла, войди снова";
const PASSWORD_CHANGED_NOTICE = "Пароль изменен, войди с новым паролем";

async function registerAndLogin(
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

  await page.goto("/login");
  await page.locator("#email").fill(values.email);
  await page.locator("#password").fill(values.password);
  await page.getByRole("button", { name: "Войти" }).click();
  await expect(page).toHaveURL("/links");
}

async function loginExisting(
  page: Page,
  values: { email: string; password: string },
) {
  await page.goto("/login");
  await page.locator("#email").fill(values.email);
  await page.locator("#password").fill(values.password);
  await page.getByRole("button", { name: "Войти" }).click();
  await expect(page).toHaveURL("/links");
}

async function fillPasswordForm(
  page: Page,
  values: {
    currentPassword: string;
    newPassword: string;
    newPasswordConfirm?: string;
  },
) {
  await page.locator("#currentPassword").fill(values.currentPassword);
  await page.locator("#newPassword").fill(values.newPassword);
  await page
    .locator("#newPasswordConfirm")
    .fill(values.newPasswordConfirm ?? values.newPassword);
}

test.describe("password change", () => {
  test("logged-in user opens the password page with three fields", async ({
    page,
  }) => {
    const email = `e2e-password-form-${Date.now()}@example.com`;
    const password = "password1";

    await registerAndLogin(page, { email, password });
    await page.goto("/profile");

    await expect(
      page.getByRole("heading", { level: 2, name: "Смена пароля" }),
    ).toBeVisible();
    await expect(
      page.getByLabel("Текущий пароль", { exact: true }),
    ).toBeVisible();
    await expect(
      page.getByLabel("Новый пароль", { exact: true }),
    ).toBeVisible();
    await expect(
      page.getByLabel("Повтор нового пароля", { exact: true }),
    ).toBeVisible();
    await expect(page.getByRole("banner").getByText(email)).toBeVisible();
    await expect(page.getByRole("main").getByText(email)).toBeVisible();
    await expect(page.getByRole("link", { name: "Профиль" })).toBeVisible();
    await expect(page.getByRole("button", { name: "Выйти" })).toBeVisible();
  });

  test("wrong current password stays on the form and keeps the session", async ({
    page,
  }) => {
    const email = `e2e-password-wrong-${Date.now()}@example.com`;
    const password = "password1";

    await registerAndLogin(page, { email, password });
    await page.goto("/profile");
    await fillPasswordForm(page, {
      currentPassword: "password9",
      newPassword: "password2",
    });
    await page.getByRole("button", { name: "Сменить пароль" }).click();

    await expect(page).toHaveURL("/profile");
    await expect(page.locator("#currentPassword")).toHaveAttribute(
      "aria-invalid",
      "true",
    );
    await expect(
      page
        .locator("#currentPassword")
        .locator("xpath=..")
        .getByText("Неверный текущий пароль"),
    ).toBeVisible();

    await page.goto("/links");
    await expect(
      page.getByRole("heading", { level: 1, name: "Мои ссылки" }),
    ).toBeVisible();

    await page.goto("/login");
    await page.locator("#email").fill(email);
    await page.locator("#password").fill(password);
    await page.getByRole("button", { name: "Войти" }).click();
    await expect(page).toHaveURL("/links");
  });

  test("mismatched or invalid new password stays on the form", async ({
    page,
  }) => {
    const email = `e2e-password-mismatch-${Date.now()}@example.com`;
    const password = "password1";

    await registerAndLogin(page, { email, password });
    await page.goto("/profile");
    await fillPasswordForm(page, {
      currentPassword: password,
      newPassword: "password2",
      newPasswordConfirm: "password3",
    });
    await page.getByRole("button", { name: "Сменить пароль" }).click();

    await expect(page).toHaveURL("/profile");
    await expect(
      page
        .getByRole("alert", { name: "Исправь ошибки в форме" })
        .getByText("Пароли не совпадают"),
    ).toBeVisible();

    await fillPasswordForm(page, {
      currentPassword: password,
      newPassword: "short",
    });
    await page.getByRole("button", { name: "Сменить пароль" }).click();
    await expect(page).toHaveURL("/profile");
    await expect(
      page
        .getByRole("alert", { name: "Исправь ошибки в форме" })
        .getByText("Пароль не короче 8 символов"),
    ).toBeVisible();

    await page.goto("/links");
    await expect(
      page.getByRole("heading", { level: 1, name: "Мои ссылки" }),
    ).toBeVisible();
  });

  test("successful change asks to log in with the new password", async ({
    page,
  }) => {
    const email = `e2e-password-ok-${Date.now()}@example.com`;
    const password = "password1";
    const nextPassword = "password2";

    await registerAndLogin(page, { email, password });
    await page.goto("/profile");
    await fillPasswordForm(page, {
      currentPassword: password,
      newPassword: nextPassword,
    });
    await page.getByRole("button", { name: "Сменить пароль" }).click();

    await expect(page).toHaveURL(/\/login\?reason=password_changed/);
    await expect(page.getByText(PASSWORD_CHANGED_NOTICE)).toBeVisible();
    await expect(page.getByText(EXPIRED_NOTICE)).toHaveCount(0);
    await expect(
      page.getByRole("heading", { level: 1, name: "Мои ссылки" }),
    ).toHaveCount(0);

    // Reload proves the query survived the closed-page redirect race, not only the first paint.
    await page.reload();
    await expect(page).toHaveURL(/\/login\?reason=password_changed/);
    await expect(page.getByText(PASSWORD_CHANGED_NOTICE)).toBeVisible();
    await expect(page.getByText(EXPIRED_NOTICE)).toHaveCount(0);

    await page.locator("#email").fill(email);
    await page.locator("#password").fill(password);
    await page.getByRole("button", { name: "Войти" }).click();
    await expect(
      page
        .getByRole("alert", { name: "Исправь ошибки в форме" })
        .getByText("Неверный email или пароль"),
    ).toBeVisible();

    await page.locator("#password").fill(nextPassword);
    await page.getByRole("button", { name: "Войти" }).click();
    await expect(page).toHaveURL("/links");
    await expect(
      page.getByRole("heading", { level: 1, name: "Мои ссылки" }),
    ).toBeVisible();
  });

  test("password change in one profile signs the other profile out", async ({
    page,
    browser,
  }) => {
    const email = `e2e-password-profile-${Date.now()}@example.com`;
    const password = "password1";

    await registerAndLogin(page, { email, password });

    const other = await browser.newContext({
      baseURL: process.env.PLAYWRIGHT_BASE_URL ?? "http://localhost:3000",
    });
    const otherPage = await other.newPage();
    await loginExisting(otherPage, { email, password });
    await expect(
      otherPage.getByRole("heading", { level: 1, name: "Мои ссылки" }),
    ).toBeVisible();

    await page.goto("/profile");
    await fillPasswordForm(page, {
      currentPassword: password,
      newPassword: "password2",
    });
    await page.getByRole("button", { name: "Сменить пароль" }).click();
    await expect(page.getByText(PASSWORD_CHANGED_NOTICE)).toBeVisible();

    await otherPage.goto("/links");
    await expect(otherPage).toHaveURL(/\/login\?reason=session_expired/);
    await expect(otherPage.getByText(EXPIRED_NOTICE)).toBeVisible();
    await other.close();
  });

  test("guest on the password page reaches login without expired notice", async ({
    page,
  }) => {
    await page.goto("/profile");
    await expect(page).toHaveURL("/login");
    await expect(
      page.getByRole("heading", { level: 1, name: "Вход" }),
    ).toBeVisible();
    await expect(page.getByText(EXPIRED_NOTICE)).toHaveCount(0);
  });

  test("expired session on the password page shows the expired notice", async ({
    page,
  }) => {
    const email = `e2e-password-expired-${Date.now()}@example.com`;
    const password = "password1";

    await registerAndLogin(page, { email, password });
    await expireSessionsForEmail(email);

    await page.goto("/profile");
    await expect(page).toHaveURL(/\/login\?reason=session_expired/);
    await expect(page.getByText(EXPIRED_NOTICE)).toBeVisible();
  });

  test("login and register hide logout and password change", async ({
    page,
  }) => {
    await page.goto("/login");
    await expect(page.getByRole("button", { name: "Выйти" })).toHaveCount(0);
    await expect(page.getByRole("link", { name: "Профиль" })).toHaveCount(0);

    await page.goto("/register");
    await expect(page.getByRole("button", { name: "Выйти" })).toHaveCount(0);
    await expect(page.getByRole("link", { name: "Профиль" })).toHaveCount(0);
  });
});
