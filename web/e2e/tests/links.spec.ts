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
});
