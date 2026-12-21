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

test.describe("links", () => {
  test("redirects guests to login", async ({ page }) => {
    await page.goto("/links");
    await expect(page).toHaveURL("/login");
  });

  test("saves a valid url, rejects duplicate and invalid url", async ({
    page,
  }) => {
    const email = `e2e-links-${Date.now()}@example.com`;
    const password = "password1";
    const articleUrl = "https://example.com/linkbook-e2e-article";

    await registerAndLogin(page, { email, password });

    await expect(
      page.getByText(
        "Пока пусто. Сохрани первую ссылку - карточка появится здесь.",
      ),
    ).toBeVisible();
    await expect(page.locator("#save-link-url")).toBeVisible();

    await page.locator("#save-link-url").fill(articleUrl);
    await page.getByRole("button", { name: "Сохранить" }).click();

    const cards = page.getByRole("list").getByRole("article");
    await expect(page.getByText("Обрабатываем ссылку...")).toBeVisible();
    await expect(page.getByText(articleUrl)).toBeVisible();
    await expect(cards).toHaveCount(1);

    await expect(
      page
        .getByText("Не удалось обработать ссылку")
        .or(page.getByRole("heading", { level: 2 })),
    ).toBeVisible({ timeout: 20000 });
    await expect(page.getByText("Обрабатываем ссылку...")).toHaveCount(0);

    await page.locator("#save-link-url").fill(articleUrl);
    await page.getByRole("button", { name: "Сохранить" }).click();
    await expect(
      page.getByRole("alert").filter({ hasText: "Эта ссылка уже сохранена" }),
    ).toBeVisible();
    await expect(cards).toHaveCount(1);

    await page.locator("#save-link-url").fill("not a url");
    await page.getByRole("button", { name: "Сохранить" }).click();
    await expect(
      page.getByRole("alert").filter({ hasText: "Некорректный URL" }),
    ).toBeVisible();
    await expect(cards).toHaveCount(1);
  });

  test("opens a ready card, shows article html and returns to the list", async ({
    page,
  }) => {
    const email = `e2e-read-${Date.now()}@example.com`;
    const password = "password1";
    const cardId = "550e8400-e29b-41d4-a716-446655440000";
    const articleHtml = [
      "<h2>Section</h2>",
      "<p>Readable paragraph.</p>",
      "<ul><li>Item</li></ul>",
      "<blockquote>Quote</blockquote>",
      "<pre><code>fmt.Println</code></pre>",
      '<p><a href="https://example.com/src">Source</a></p>',
      '<figure><img src="https://example.com/img/library.jpg" alt="Desk"></figure>',
    ].join("");

    await registerAndLogin(page, { email, password });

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
                url: "https://example.com/article",
                status: "ready",
                title: "Saved article title",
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
          url: "https://example.com/article",
          status: "ready",
          title: "Saved article title",
          domain: "example.com",
          content_html: articleHtml,
        }),
      });
    });

    await page.goto("/links");
    await page.getByRole("link", { name: /Saved article title/ }).click();
    await expect(page).toHaveURL(`/links/${cardId}`);
    await expect(
      page.getByRole("heading", { level: 1, name: "Saved article title" }),
    ).toBeVisible();
    await expect(
      page.getByRole("heading", { level: 2, name: "Section" }),
    ).toBeVisible();
    await expect(page.getByText("Readable paragraph.")).toBeVisible();
    await expect(page.getByText("Item")).toBeVisible();
    await expect(page.getByText("Quote")).toBeVisible();
    await expect(page.getByText("fmt.Println")).toBeVisible();
    await expect(page.getByRole("link", { name: "Source" })).toBeVisible();
    await expect(page.getByRole("img", { name: "Desk" })).toBeVisible();

    await page.getByRole("link", { name: "К списку" }).click();
    await expect(page).toHaveURL("/links");
    await expect(
      page.getByRole("heading", { level: 1, name: "Мои ссылки" }),
    ).toBeVisible();
  });

  test("redirects guests from reading to login", async ({ page }) => {
    await page.goto("/links/550e8400-e29b-41d4-a716-446655440000");
    await expect(page).toHaveURL("/login");
  });
});
