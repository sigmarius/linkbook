import { expect, test, type Page } from "@playwright/test";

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

async function expectNoSessionSecretInJs(page: Page) {
  const stored = await page.evaluate(() => ({
    sessionKey: window.localStorage.getItem("linkbook.session"),
    keys: Object.keys(window.localStorage),
    cookie: document.cookie,
  }));
  expect(stored.sessionKey).toBeNull();
  expect(stored.keys).not.toContain("linkbook.session");
  expect(stored.cookie).not.toContain("linkbook_session");
}

test.describe("session", () => {
  test("reload keeps email on home, list and reading without localStorage secret", async ({
    page,
  }) => {
    const email = `e2e-session-${Date.now()}@example.com`;
    const password = "password1";
    const cardId = "550e8400-e29b-41d4-a716-446655440099";

    await registerAndLogin(page, { email, password });
    await expect(page.getByText(email)).toBeVisible();
    await expectNoSessionSecretInJs(page);

    await page.reload();
    await expect(
      page.getByRole("heading", { level: 1, name: "Мои ссылки" }),
    ).toBeVisible();
    await expect(page.getByText(email)).toBeVisible();
    await expectNoSessionSecretInJs(page);

    await page.goto("/");
    await expect(page.getByText(email)).toBeVisible();
    await page.reload();
    await expect(page).toHaveURL("/");
    await expect(page.getByText(email)).toBeVisible();
    await expect(page.getByRole("link", { name: "Мои ссылки" })).toBeVisible();

    await page.route("**/api/links", async (route) => {
      const url = new URL(route.request().url());
      if (route.request().method() === "GET" && url.pathname === "/api/links") {
        await route.fulfill({
          status: 200,
          contentType: "application/json",
          body: JSON.stringify({
            links: [
              {
                id: cardId,
                url: "https://example.com/session-article",
                status: "ready",
                title: "Session article",
                domain: "example.com",
              },
            ],
          }),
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
          url: "https://example.com/session-article",
          status: "ready",
          title: "Session article",
          domain: "example.com",
          content_html: "<p>Readable after reload.</p>",
        }),
      });
    });

    await page.goto("/links");
    await page.getByRole("link", { name: /Session article/ }).click();
    await expect(page).toHaveURL(`/links/${cardId}`);
    await expect(page.getByText(email)).toBeVisible();
    await page.reload();
    await expect(page).toHaveURL(`/links/${cardId}`);
    await expect(page.getByText(email)).toBeVisible();
    await expect(page.getByText("Readable after reload.")).toBeVisible();
    await expectNoSessionSecretInJs(page);
  });
});
