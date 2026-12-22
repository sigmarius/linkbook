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

async function mockReadyArticle(page: Page, cardId: string, title: string) {
  await page.route(listLinksRoute, async (route) => {
    const url = new URL(route.request().url());
    if (route.request().method() === "GET" && url.pathname === "/api/links") {
      await route.fulfill({
        status: 200,
        contentType: "application/json",
        body: listPageBody([
          {
            id: cardId,
            url: "https://example.com/header-article",
            status: "ready",
            title,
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
        url: "https://example.com/header-article",
        status: "ready",
        title,
        domain: "example.com",
        content_html: "<p>Readable from the signed-in header.</p>",
      }),
    });
  });
}

async function expectSignedInHeader(page: Page, email: string) {
  // Home also repeats the email in the main "Вы вошли как ..." line.
  await expect(page.getByRole("banner").getByText(email)).toBeVisible();
  await expect(page.getByRole("link", { name: "Смена пароля" })).toBeVisible();
  await expect(page.getByRole("button", { name: "Выйти" })).toBeVisible();
}

async function expectGuestHome(page: Page) {
  await expect(page).toHaveURL("/");
  await expect(page.getByRole("link", { name: "Вход" })).toBeVisible();
  await expect(page.getByRole("link", { name: "Регистрация" })).toBeVisible();
  await expect(page.getByRole("link", { name: "Смена пароля" })).toHaveCount(0);
  await expect(page.getByRole("button", { name: "Выйти" })).toHaveCount(0);
  await expect(page.getByText("Вы вышли")).toHaveCount(0);
}

async function openReading(page: Page, cardId: string, title: string) {
  await page.goto("/links");
  await page.getByRole("link", { name: new RegExp(title) }).click();
  await expect(page).toHaveURL(`/links/${cardId}`);
}

test.describe("signed-in header", () => {
  test("shows email, password change and logout on home, list, reading and password", async ({
    page,
  }) => {
    const email = `e2e-header-visible-${Date.now()}@example.com`;
    const password = "password1";
    const cardId = "550e8400-e29b-41d4-a716-446655440034";
    const title = "Header article";

    await registerAndLogin(page, { email, password });
    await mockReadyArticle(page, cardId, title);

    await page.goto("/");
    await expectSignedInHeader(page, email);

    await page.goto("/links");
    await expect(
      page.getByRole("heading", { level: 1, name: "Мои ссылки" }),
    ).toBeVisible();
    await expectSignedInHeader(page, email);

    await openReading(page, cardId, title);
    await expectSignedInHeader(page, email);

    await page.goto("/password");
    await expect(
      page.getByRole("heading", { level: 1, name: "Смена пароля" }),
    ).toBeVisible();
    await expectSignedInHeader(page, email);
  });

  test("password change link in the header opens the password page", async ({
    page,
  }) => {
    const email = `e2e-header-password-${Date.now()}@example.com`;
    const password = "password1";
    const cardId = "550e8400-e29b-41d4-a716-446655440035";
    const title = "Header password article";

    await registerAndLogin(page, { email, password });
    await mockReadyArticle(page, cardId, title);

    await page.goto("/");
    await page.getByRole("link", { name: "Смена пароля" }).click();
    await expect(page).toHaveURL("/password");
    await expect(
      page.getByRole("heading", { level: 1, name: "Смена пароля" }),
    ).toBeVisible();
    await expect(
      page.getByLabel("Текущий пароль", { exact: true }),
    ).toBeVisible();

    await page.goto("/links");
    await page.getByRole("link", { name: "Смена пароля" }).click();
    await expect(page).toHaveURL("/password");
    await expect(
      page.getByRole("heading", { level: 1, name: "Смена пароля" }),
    ).toBeVisible();

    await openReading(page, cardId, title);
    await page.getByRole("link", { name: "Смена пароля" }).click();
    await expect(page).toHaveURL("/password");
    await expect(
      page.getByRole("heading", { level: 1, name: "Смена пароля" }),
    ).toBeVisible();
  });

  test("login and register hide logout and password change", async ({
    page,
  }) => {
    await page.goto("/login");
    await expect(page.getByRole("button", { name: "Выйти" })).toHaveCount(0);
    await expect(page.getByRole("link", { name: "Смена пароля" })).toHaveCount(
      0,
    );

    await page.goto("/register");
    await expect(page.getByRole("button", { name: "Выйти" })).toHaveCount(0);
    await expect(page.getByRole("link", { name: "Смена пароля" })).toHaveCount(
      0,
    );
  });

  test("logout from home, list, reading and password returns guest home", async ({
    page,
    browser,
  }) => {
    const email = `e2e-header-logout-${Date.now()}@example.com`;
    const password = "password1";
    const cardId = "550e8400-e29b-41d4-a716-446655440036";
    const title = "Header logout article";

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

    await loginExisting(page, { email, password });
    await page.goto("/links");
    await page.getByRole("button", { name: "Выйти" }).click();
    await expectGuestHome(page);

    await loginExisting(page, { email, password });
    await mockReadyArticle(page, cardId, title);
    await openReading(page, cardId, title);
    await page.getByRole("button", { name: "Выйти" }).click();
    await expectGuestHome(page);

    await loginExisting(page, { email, password });
    await page.goto("/password");
    await expect(
      page.getByRole("heading", { level: 1, name: "Смена пароля" }),
    ).toBeVisible();
    await page.getByRole("button", { name: "Выйти" }).click();
    await expectGuestHome(page);

    await otherPage.goto("/links");
    await expect(
      otherPage.getByRole("heading", { level: 1, name: "Мои ссылки" }),
    ).toBeVisible();
    await expect(otherPage.getByText(email)).toBeVisible();
    await other.close();
  });
});
