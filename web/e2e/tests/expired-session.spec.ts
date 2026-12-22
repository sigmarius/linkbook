import { expect, test, type Page } from "@playwright/test";
import { expireSessionsForEmail } from "../expire-session";
import { listLinksRoute, listPageBody } from "../list-page";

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

async function expectGuestLogin(page: Page) {
  await expect(page).toHaveURL("/login");
  await expect(
    page.getByRole("heading", { level: 1, name: "Вход" }),
  ).toBeVisible();
  await expect(page.getByText(EXPIRED_NOTICE)).toHaveCount(0);
}

async function expectExpiredLogin(page: Page) {
  await expect(page).toHaveURL(/\/login\?reason=session_expired/);
  await expect(page.getByText(EXPIRED_NOTICE)).toBeVisible();
}

test.describe("expired session", () => {
  test("guest on closed screens reaches login without expired notice", async ({
    page,
  }) => {
    await page.goto("/links");
    await expectGuestLogin(page);

    await page.goto("/links/550e8400-e29b-41d4-a716-446655440000");
    await expectGuestLogin(page);
  });

  test("expired session opens login with notice, then guest again", async ({
    page,
  }) => {
    const email = `e2e-expired-${Date.now()}@example.com`;
    const password = "password1";
    const cardId = "550e8400-e29b-41d4-a716-446655440077";

    await registerAndLogin(page, { email, password });
    await expireSessionsForEmail(email);

    await page.goto("/links");
    await expectExpiredLogin(page);

    await page.goto("/links");
    await expectGuestLogin(page);

    await page.goto(`/links/${cardId}`);
    await expectGuestLogin(page);

    await page.goto("/");
    await expect(page).toHaveURL("/");
    await expect(page.getByRole("link", { name: "Вход" })).toBeVisible();
    await expect(page.getByRole("link", { name: "Регистрация" })).toBeVisible();
    await expect(page.getByText(email)).toHaveCount(0);
    await expect(page.getByText(EXPIRED_NOTICE)).toHaveCount(0);
  });

  test("expired session on home shows guest view without login redirect", async ({
    page,
  }) => {
    const email = `e2e-expired-home-${Date.now()}@example.com`;
    const password = "password1";

    await registerAndLogin(page, { email, password });
    await expireSessionsForEmail(email);

    await page.goto("/");
    await expect(page).toHaveURL("/");
    await expect(page.getByRole("link", { name: "Вход" })).toBeVisible();
    await expect(page.getByRole("link", { name: "Регистрация" })).toBeVisible();
    await expect(page.getByText(email)).toHaveCount(0);
    await expect(page.getByText(EXPIRED_NOTICE)).toHaveCount(0);

    await page.goto("/links");
    await expectGuestLogin(page);
  });

  test("save, delete and polling follow unauthorized and session_expired codes", async ({
    page,
  }) => {
    const email = `e2e-expired-actions-${Date.now()}@example.com`;
    const password = "password1";
    const cardId = "550e8400-e29b-41d4-a716-446655440078";
    const articleUrl = "https://example.com/expired-action";

    await registerAndLogin(page, { email, password });

    await page.route(listLinksRoute, async (route) => {
      const url = new URL(route.request().url());
      if (
        route.request().method() === "POST" &&
        url.pathname === "/api/links"
      ) {
        await route.fulfill({
          status: 401,
          contentType: "application/json",
          body: JSON.stringify({
            error: { code: "session_expired", message: "session expired" },
          }),
        });
        return;
      }
      await route.continue();
    });
    await page.locator("#save-link-url").fill(articleUrl);
    await page.getByRole("button", { name: "Сохранить" }).click();
    await expectExpiredLogin(page);

    // Account already exists after the first register; sign in again.
    await loginExisting(page, { email, password });
    await page.route(listLinksRoute, async (route) => {
      const url = new URL(route.request().url());
      if (route.request().method() === "GET" && url.pathname === "/api/links") {
        await route.fulfill({
          status: 200,
          contentType: "application/json",
          body: listPageBody([
            {
              id: cardId,
              url: articleUrl,
              status: "ready",
              title: "Expired delete",
              domain: "example.com",
            },
          ]),
        });
        return;
      }
      await route.continue();
    });
    await page.route(`**/api/links/${cardId}`, async (route) => {
      if (route.request().method() === "DELETE") {
        await route.fulfill({
          status: 401,
          contentType: "application/json",
          body: JSON.stringify({
            error: { code: "unauthorized", message: "authentication required" },
          }),
        });
        return;
      }
      await route.continue();
    });
    await page.goto("/links");
    await page.getByRole("button", { name: "Удалить Expired delete" }).click();
    await expectGuestLogin(page);

    await loginExisting(page, { email, password });
    let listCalls = 0;
    await page.route(listLinksRoute, async (route) => {
      const url = new URL(route.request().url());
      if (route.request().method() === "GET" && url.pathname === "/api/links") {
        listCalls += 1;
        // Initial page load also asks for the light processing poll.
        if (listCalls <= 2) {
          await route.fulfill({
            status: 200,
            contentType: "application/json",
            body: listPageBody([
              {
                id: cardId,
                url: articleUrl,
                status: "processing",
              },
            ]),
          });
          return;
        }
        await route.fulfill({
          status: 401,
          contentType: "application/json",
          body: JSON.stringify({
            error: { code: "session_expired", message: "session expired" },
          }),
        });
        return;
      }
      await route.continue();
    });
    await page.goto("/links");
    await expect(page.getByText("Обрабатываем ссылку...")).toBeVisible();
    await expect(page.getByText(EXPIRED_NOTICE)).toBeVisible({
      timeout: 10000,
    });
    await expect(page).toHaveURL(/\/login\?reason=session_expired/);
  });
});
