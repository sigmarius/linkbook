import { expect, test, type Page, type Request } from "@playwright/test";
import { listLinksRoute, listPageBody } from "../list-page";

async function expectHttpOnlySessionCookie(page: Page) {
  const cookies = await page.context().cookies();
  const session = cookies.find((cookie) => cookie.name === "linkbook_session");
  expect(session?.httpOnly).toBe(true);
  expect(session?.value).toBeTruthy();
  const visibleCookie = await page.evaluate(() => document.cookie);
  expect(visibleCookie).not.toContain("linkbook_session");
}

/** headers() hides cookie; allHeaders() and headerValue("cookie") include it. */
async function expectSessionCookieOnRequest(request: Request) {
  const cookie = (await request.headerValue("cookie")) ?? "";
  expect(cookie).toContain("linkbook_session=");
}

test.describe("session", () => {
  test("reload keeps email on home, list and reading with cookie session", async ({
    page,
  }) => {
    const email = `e2e-session-${Date.now()}@example.com`;
    const password = "password1";
    const cardId = "550e8400-e29b-41d4-a716-446655440099";

    await page.goto("/register");
    await page.locator("#email").fill(email);
    await page.locator("#password").fill(password);
    await page.locator("#passwordConfirm").fill(password);
    await page.getByRole("button", { name: "Создать аккаунт" }).click();
    await expect(
      page.getByRole("heading", { level: 1, name: "Аккаунт создан" }),
    ).toBeVisible();

    await page.goto("/login");
    await page.locator("#email").fill(email);
    await page.locator("#password").fill(password);

    const listAfterLogin = page.waitForRequest(
      (request) =>
        request.method() === "GET" &&
        new URL(request.url()).pathname === "/api/links",
    );
    await page.getByRole("button", { name: "Войти" }).click();
    await expect(page).toHaveURL("/links");
    const loginListRequest = await listAfterLogin;
    await expectSessionCookieOnRequest(loginListRequest);

    await expect(page.getByRole("banner").getByText(email)).toBeVisible();
    await expectHttpOnlySessionCookie(page);

    const listAfterReload = page.waitForRequest(
      (request) =>
        request.method() === "GET" &&
        new URL(request.url()).pathname === "/api/links",
    );
    await page.reload();
    const reloadListRequest = await listAfterReload;
    await expectSessionCookieOnRequest(reloadListRequest);
    await expect(
      page.getByRole("heading", { level: 1, name: "Мои ссылки" }),
    ).toBeVisible();
    await expect(page.getByRole("banner").getByText(email)).toBeVisible();
    await expectHttpOnlySessionCookie(page);

    await page.goto("/");
    await expect(page.getByRole("banner").getByText(email)).toBeVisible();
    await page.reload();
    await expect(page).toHaveURL("/");
    await expect(page.getByRole("banner").getByText(email)).toBeVisible();
    await expect(page.getByRole("link", { name: "Мои ссылки" })).toBeVisible();

    await page.route(listLinksRoute, async (route) => {
      const url = new URL(route.request().url());
      if (route.request().method() === "GET" && url.pathname === "/api/links") {
        await route.fulfill({
          status: 200,
          contentType: "application/json",
          body: listPageBody([
            {
              id: cardId,
              url: "https://example.com/session-article",
              status: "ready",
              title: "Session article",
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
    // Client navigation can leave the previous /links header in a hidden tree.
    await expect(page.getByRole("banner").getByText(email)).toBeVisible();
    await page.reload();
    await expect(page).toHaveURL(`/links/${cardId}`);
    await expect(page.getByRole("banner").getByText(email)).toBeVisible();
    await expect(page.getByText("Readable after reload.")).toBeVisible();
    await expectHttpOnlySessionCookie(page);
  });
});
