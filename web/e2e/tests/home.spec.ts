import { expect, test } from "@playwright/test";

test.describe("home", () => {
  test("shows system check links to API health and docs", async ({ page }) => {
    await page.goto("/");

    const checks = page.getByRole("region", { name: "Системные проверки" });
    await expect(checks).toBeVisible();

    const health = checks.getByRole("link", { name: /Проверка API/ });
    await expect(health).toHaveAttribute("href", /\/health$/);
    await expect(health).toHaveAttribute("target", "_blank");

    const docs = checks.getByRole("link", { name: /Документация/ });
    await expect(docs).toHaveAttribute("href", /\/docs\/$/);
    await expect(docs).toHaveAttribute("target", "_blank");

    const design = checks.getByRole("link", { name: /Дизайн-система/ });
    await expect(design).toHaveAttribute("href", "/design");
    await expect(design).not.toHaveAttribute("target", "_blank");
    await expect(checks.getByRole("listitem")).toHaveCount(3);
  });

  test("opens the design system from the home checks", async ({ page }) => {
    await page.goto("/");
    await page
      .getByRole("region", { name: "Системные проверки" })
      .getByRole("link", { name: /Дизайн-система/ })
      .click();

    await expect(page).toHaveURL("/design");
    await expect(
      page.getByRole("heading", { level: 1, name: "Дизайн-система" }),
    ).toBeVisible();
  });

  test("guest sees login and register without redirect", async ({ page }) => {
    await page.goto("/");
    await expect(page).toHaveURL("/");
    await expect(page.getByRole("link", { name: "Вход" })).toBeVisible();
    await expect(page.getByRole("link", { name: "Регистрация" })).toBeVisible();
    await expect(page.getByText("Сессия истекла, войди снова")).toHaveCount(0);
  });
});
