import { expect, test, type Page } from "@playwright/test";
import { expireSessionsForEmail } from "../expire-session";

const EXPIRED_NOTICE = "Сессия истекла, войди снова";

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

test.describe("profile mcp tokens", () => {
  test("creates, copies, hides and revokes a token", async ({
    page,
    context,
  }) => {
    const email = `e2e-profile-token-${Date.now()}@example.com`;
    await context.grantPermissions(["clipboard-read", "clipboard-write"]);
    await registerAndLogin(page, { email, password: "password1" });

    await page.getByRole("link", { name: "Профиль" }).click();
    await expect(page).toHaveURL("/profile");
    await expect(
      page.getByRole("heading", { level: 1, name: "Профиль" }),
    ).toBeVisible();
    await expect(page.getByText(email).first()).toBeVisible();
    await expect(page.getByText("Активных токенов пока нет.")).toBeVisible();

    await page.getByRole("button", { name: "Создать MCP-токен" }).click();
    const secret = page.getByLabel("Новый MCP-токен");
    await expect(secret).toBeVisible();
    const value = await secret.inputValue();
    expect(value.startsWith("lb_")).toBeTruthy();
    await expect(
      page.getByRole("button", { name: "Создать MCP-токен" }),
    ).toBeDisabled();
    await expect(
      page.getByText("Токен создан. Сохраните его сейчас."),
    ).toBeVisible();

    await page.getByRole("button", { name: "Скопировать" }).click();
    await expect(
      page.getByRole("button", { name: "Скопировано" }),
    ).toBeVisible();
    const clipboard = await page.evaluate(() => navigator.clipboard.readText());
    expect(clipboard).toBe(value);

    await page.getByRole("button", { name: "Я сохранил токен" }).click();
    await expect(secret).toHaveCount(0);
    await expect(page.getByText(/Токен [0-9a-f]{8}/)).toBeVisible();
    await expect(
      page.getByRole("button", { name: "Создать MCP-токен" }),
    ).toBeEnabled();

    await page.reload();
    await expect(page.getByLabel("Новый MCP-токен")).toHaveCount(0);
    await expect(page.getByText(/Токен [0-9a-f]{8}/)).toBeVisible();

    await page.getByRole("button", { name: "Отозвать" }).click();
    await expect(page.getByText("Активных токенов пока нет.")).toBeVisible();
  });

  test("old password url opens the profile", async ({ page }) => {
    const email = `e2e-profile-password-redirect-${Date.now()}@example.com`;
    await registerAndLogin(page, { email, password: "password1" });
    await page.goto("/password");
    await expect(page).toHaveURL("/profile");
    await expect(
      page.getByRole("heading", { level: 2, name: "Смена пароля" }),
    ).toBeVisible();
  });

  test("guest on the profile page reaches login without expired notice", async ({
    page,
  }) => {
    await page.goto("/profile");
    await expect(page).toHaveURL("/login");
    await expect(
      page.getByRole("heading", { level: 1, name: "Вход" }),
    ).toBeVisible();
    await expect(page.getByText(EXPIRED_NOTICE)).toHaveCount(0);
  });

  test("expired session on the profile page shows the expired notice", async ({
    page,
  }) => {
    const email = `e2e-profile-expired-${Date.now()}@example.com`;
    await registerAndLogin(page, { email, password: "password1" });
    await expireSessionsForEmail(email);
    await page.goto("/profile");
    await expect(page).toHaveURL(/\/login\?reason=session_expired/);
    await expect(page.getByText(EXPIRED_NOTICE)).toBeVisible();
  });
});
