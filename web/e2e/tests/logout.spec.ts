import { expect, test, type Page } from "@playwright/test";
import { listLinksRoute, listPageBody } from "../list-page";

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

async function expectGuestHome(page: Page) {
  await expect(page).toHaveURL("/");
  await expect(page.getByRole("link", { name: "Вход" })).toBeVisible();
  await expect(page.getByRole("link", { name: "Регистрация" })).toBeVisible();
  await expect(page.getByText("Вы вышли")).toHaveCount(0);
  await expect(page.getByRole("button", { name: "Выйти" })).toHaveCount(0);
}

test.describe("logout", () => {
  test("logged-in user sees logout on home, list and reading", async ({
    page,
  }) => {
    const email = `e2e-logout-visible-${Date.now()}@example.com`;
    const password = "password1";
    const cardId = "550e8400-e29b-41d4-a716-446655440088";

    await registerAndLogin(page, { email, password });
    await expect(page.getByRole("button", { name: "Выйти" })).toBeVisible();

    await page.goto("/");
    await expect(page.getByRole("banner").getByText(email)).toBeVisible();
    await expect(page.getByRole("button", { name: "Выйти" })).toBeVisible();

    await page.route(listLinksRoute, async (route) => {
      const url = new URL(route.request().url());
      if (route.request().method() === "GET" && url.pathname === "/api/links") {
        await route.fulfill({
          status: 200,
          contentType: "application/json",
          body: listPageBody([
            {
              id: cardId,
              url: "https://example.com/logout-article",
              status: "ready",
              title: "Logout article",
              domain: "example.com",
            },
          ]),
        });
        return;
      }
      await route.continue();
    });
    await page.route(`**/api/links/${cardId}`, async (route) => {
      await route.fulfill({
        status: 200,
        contentType: "application/json",
        body: JSON.stringify({
          id: cardId,
          url: "https://example.com/logout-article",
          status: "ready",
          title: "Logout article",
          domain: "example.com",
          content_html: "<p>Readable before logout.</p>",
        }),
      });
    });

    await page.goto("/links");
    await page.getByRole("link", { name: /Logout article/ }).click();
    await expect(page).toHaveURL(`/links/${cardId}`);
    await expect(page.getByRole("button", { name: "Выйти" })).toBeVisible();
  });

  test("logout returns guest home without goodbye message", async ({
    page,
  }) => {
    const email = `e2e-logout-home-${Date.now()}@example.com`;
    const password = "password1";

    await registerAndLogin(page, { email, password });
    await page.goto("/");
    await page.getByRole("button", { name: "Выйти" }).click();
    await expectGuestHome(page);

    await page.goto("/links");
    await expect(page).toHaveURL("/login");
    await expect(page.getByText("Сессия истекла, войди снова")).toHaveCount(0);
  });

  test("logout in one browser profile keeps the other profile signed in", async ({
    page,
    browser,
  }) => {
    const email = `e2e-logout-profile-${Date.now()}@example.com`;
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

    await page.goto("/");
    await page.getByRole("button", { name: "Выйти" }).click();
    await expectGuestHome(page);

    await otherPage.goto("/links");
    await expect(
      otherPage.getByRole("heading", { level: 1, name: "Мои ссылки" }),
    ).toBeVisible();
    await expect(otherPage.getByText(email)).toBeVisible();
    await other.close();
  });

  test("tabs of the same browser become guests together", async ({ page }) => {
    const email = `e2e-logout-tabs-${Date.now()}@example.com`;
    const password = "password1";

    await registerAndLogin(page, { email, password });

    const otherTab = await page.context().newPage();
    await otherTab.goto("/");
    await expect(otherTab.getByRole("banner").getByText(email)).toBeVisible();
    await expect(otherTab.getByRole("button", { name: "Выйти" })).toBeVisible();

    await page.goto("/");
    await page.getByRole("button", { name: "Выйти" }).click();
    await expectGuestHome(page);

    await expect(otherTab.getByRole("link", { name: "Вход" })).toBeVisible();
    await expect(
      otherTab.getByRole("link", { name: "Регистрация" }),
    ).toBeVisible();
    await expect(otherTab.getByRole("button", { name: "Выйти" })).toHaveCount(
      0,
    );
  });
});
