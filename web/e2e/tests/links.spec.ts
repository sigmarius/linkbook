import { expect, test, type Page } from "@playwright/test";
import {
  listLinksRoute,
  listPageBody,
  listPageFromRequest,
} from "../list-page";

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

function listQuery(query: string): URLSearchParams {
  return new URLSearchParams(query.startsWith("?") ? query.slice(1) : query);
}

function isProcessingPollQuery(query: string): boolean {
  const params = listQuery(query);
  return params.get("poll") === "1" && params.get("status") === "processing";
}

function isPendingSummaryPollQuery(query: string): boolean {
  const params = listQuery(query);
  return (
    params.get("poll") === "1" && params.get("summary_status") === "pending"
  );
}

function readingArticle(page: Page) {
  return page.getByRole("article").filter({
    has: page.getByRole("heading", { level: 1 }),
  });
}

test.describe("links", () => {
  test("redirects guests to login", async ({ page }) => {
    await page.goto("/links");
    await expect(page).toHaveURL("/login");
    await expect(page.getByText("Сессия истекла, войди снова")).toHaveCount(0);
  });

  test("saves a valid url, rejects duplicate and invalid url", async ({
    page,
  }) => {
    const email = `e2e-links-${Date.now()}@example.com`;
    const password = "password1";
    const articleUrl = "https://example.com/linkbook-e2e-article";

    await registerAndLogin(page, { email, password });
    await expect(page.getByText(email)).toBeVisible();

    await expect(
      page.getByText(
        "Пока пусто. Сохрани первую ссылку - карточка появится здесь.",
      ),
    ).toBeVisible();
    await expect(page.locator("#save-link-url")).toBeVisible();

    await page.locator("#save-link-url").fill(articleUrl);
    await page.getByRole("button", { name: "Сохранить" }).click();

    const cards = page.getByRole("list").getByRole("listitem");
    await expect(page.getByText("Обрабатываем ссылку...")).toBeVisible();
    await expect(page.getByText(articleUrl)).toBeVisible();
    await expect(
      page.locator("time").filter({ hasText: "сегодня" }),
    ).toBeVisible();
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
      page.getByRole("status").filter({ hasText: "Эта ссылка уже сохранена" }),
    ).toBeVisible();
    await expect(page.locator("#save-link-url")).toHaveValue("");
    await expect(page.locator("#save-link-url")).not.toHaveAttribute(
      "aria-invalid",
      "true",
    );
    await expect(cards).toHaveCount(1);
    await expect(page.locator("[data-highlighted='true']")).toHaveCount(1);
    await expect(
      page.locator("[data-highlighted='true']").getByText(articleUrl),
    ).toBeVisible();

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
      '<p><a href="next.html">Next chapter</a></p>',
      '<p><a href="/posts/abs">Root path</a></p>',
      '<figure><img src="https://example.com/img/library.jpg" alt="Desk"></figure>',
    ].join("");

    await registerAndLogin(page, { email, password });

    await page.route(listLinksRoute, async (route) => {
      const url = new URL(route.request().url());
      if (route.request().method() === "GET" && url.pathname === "/api/links") {
        await route.fulfill({
          status: 200,
          contentType: "application/json",
          body: listPageBody([
            {
              id: cardId,
              url: "https://example.com/article",
              status: "ready",
              title: "Saved article title",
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
    await expect(
      page.getByRole("button", { name: "Попробовать снова" }),
    ).toHaveCount(0);
    await expect(page.getByText("Item")).toBeVisible();
    await expect(page.getByText("Quote")).toBeVisible();
    await expect(page.getByText("fmt.Println")).toBeVisible();
    await expect(page.getByRole("link", { name: "Source" })).toBeVisible();
    await expect(
      page.getByRole("link", { name: "Next chapter" }),
    ).toHaveAttribute("href", "https://example.com/next.html");
    await expect(page.getByRole("link", { name: "Root path" })).toHaveAttribute(
      "href",
      "https://example.com/posts/abs",
    );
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
    await expect(page.getByText("Сессия истекла, войди снова")).toHaveCount(0);
  });

  test("opens a processing card without cleaned article text", async ({
    page,
  }) => {
    const email = `e2e-processing-${Date.now()}@example.com`;
    const password = "password1";
    const cardId = "550e8400-e29b-41d4-a716-446655440001";
    const articleUrl = "https://example.com/processing-article";
    const leakedHtml = "<p>Should not be readable while processing</p>";

    await registerAndLogin(page, { email, password });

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
              status: "processing",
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
          url: articleUrl,
          status: "processing",
          content_html: leakedHtml,
        }),
      });
    });

    await page.goto("/links");
    await page.getByRole("link", { name: articleUrl }).click();
    await expect(page).toHaveURL(`/links/${cardId}`);
    const processingMain = page.getByRole("main");
    await expect(
      processingMain.getByText("Обрабатываем ссылку..."),
    ).toBeVisible();
    await expect(processingMain.getByText(articleUrl)).toBeVisible();
    await expect(
      page.getByRole("button", { name: "Попробовать снова" }),
    ).toHaveCount(0);
    await expect(
      page.getByText("Should not be readable while processing"),
    ).toHaveCount(0);

    await page.getByRole("link", { name: "К списку" }).click();
    await expect(page).toHaveURL("/links");
    await expect(
      page.getByRole("heading", { level: 1, name: "Мои ссылки" }),
    ).toBeVisible();
  });

  test("refreshes an open processing card when it becomes ready", async ({
    page,
  }) => {
    const email = `e2e-processing-ready-${Date.now()}@example.com`;
    const password = "password1";
    const cardId = "550e8400-e29b-41d4-a716-446655440011";
    const articleUrl = "https://example.com/processing-then-ready";
    let ready = false;

    await registerAndLogin(page, { email, password });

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
              status: "processing",
            },
          ]),
        });
        return;
      }
      await route.continue();
    });

    await page.route(`**/api/links/${cardId}`, async (route) => {
      if (!ready) {
        await route.fulfill({
          status: 200,
          contentType: "application/json",
          body: JSON.stringify({
            id: cardId,
            url: articleUrl,
            status: "processing",
          }),
        });
        return;
      }
      await route.fulfill({
        status: 200,
        contentType: "application/json",
        body: JSON.stringify({
          id: cardId,
          url: articleUrl,
          status: "ready",
          title: "Ready after processing",
          domain: "example.com",
          content_html: "<p>Article became readable.</p>",
        }),
      });
    });

    await page.goto("/links");
    await page.getByRole("link", { name: articleUrl }).click();
    await expect(page).toHaveURL(`/links/${cardId}`);
    await expect(
      page.getByRole("main").getByText("Обрабатываем ссылку..."),
    ).toBeVisible();
    ready = true;
    await expect(
      page.getByRole("heading", { level: 1, name: "Ready after processing" }),
    ).toBeVisible({ timeout: 10000 });
    await expect(page.getByText("Article became readable.")).toBeVisible();
  });

  test("opens an error card without cleaned article text", async ({ page }) => {
    const email = `e2e-error-${Date.now()}@example.com`;
    const password = "password1";
    const cardId = "550e8400-e29b-41d4-a716-446655440002";
    const articleUrl = "https://example.com/error-article";
    const leakedHtml = "<p>Should not be readable after error</p>";

    await registerAndLogin(page, { email, password });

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
              status: "error",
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
          url: articleUrl,
          status: "error",
          content_html: leakedHtml,
        }),
      });
    });

    await page.goto("/links");
    await page.getByRole("link", { name: articleUrl }).click();
    await expect(page).toHaveURL(`/links/${cardId}`);
    const errorMain = page.getByRole("main");
    await expect(
      errorMain.getByText("Не удалось обработать ссылку"),
    ).toBeVisible();
    await expect(errorMain.getByText(articleUrl)).toBeVisible();
    await expect(
      errorMain.getByRole("button", { name: "Попробовать снова" }),
    ).toBeVisible();
    await expect(
      page.getByText("Should not be readable after error"),
    ).toHaveCount(0);

    await page.getByRole("link", { name: "К списку" }).click();
    await expect(page).toHaveURL("/links");
    await expect(
      page.getByRole("heading", { level: 1, name: "Мои ссылки" }),
    ).toBeVisible();
  });

  test("hides a foreign processing or error card", async ({ page }) => {
    const email = `e2e-foreign-${Date.now()}@example.com`;
    const password = "password1";
    const cardId = "550e8400-e29b-41d4-a716-446655440003";

    await registerAndLogin(page, { email, password });

    await page.route(`**/api/links/${cardId}`, async (route) => {
      await route.fulfill({
        status: 404,
        contentType: "application/json",
        body: JSON.stringify({
          error: { code: "not_found", message: "link not found" },
        }),
      });
    });

    await page.goto(`/links/${cardId}`);
    await expect(page.getByText("Карточка недоступна.")).toBeVisible();
    await expect(page.getByText("secret-processing")).toHaveCount(0);
    await expect(page.getByText("Should not be readable")).toHaveCount(0);
    await page.getByRole("link", { name: "К списку" }).click();
    await expect(page).toHaveURL("/links");
  });

  test("deletes cards from the list in every status without confirmation", async ({
    page,
  }) => {
    const email = `e2e-delete-list-${Date.now()}@example.com`;
    const password = "password1";
    const articleUrl = "https://example.com/linkbook-e2e-delete-list";
    const cards = [
      {
        id: "550e8400-e29b-41d4-a716-446655440021",
        url: "https://example.com/delete-processing",
        status: "processing",
      },
      {
        id: "550e8400-e29b-41d4-a716-446655440022",
        url: "https://example.com/delete-ready",
        status: "ready",
        title: "Ready to delete",
        domain: "example.com",
      },
      {
        id: "550e8400-e29b-41d4-a716-446655440023",
        url: "https://example.com/delete-error",
        status: "error",
      },
    ];
    let current = [...cards];
    const staleSnapshot = [...cards];
    let pendingStaleList: Promise<void> | null = null;
    let releaseStaleList = () => {};
    let staleListStarted = false;
    let nextDeleteStatus = 204;

    await registerAndLogin(page, { email, password });

    page.on("dialog", (dialog) => {
      throw new Error(
        `unexpected dialog: ${dialog.type()} ${dialog.message()}`,
      );
    });

    await page.locator("#save-link-url").fill(articleUrl);
    await page.getByRole("button", { name: "Сохранить" }).click();
    await expect(page.getByRole("listitem")).toHaveCount(1);

    await page.getByRole("button", { name: `Удалить ${articleUrl}` }).click();
    await expect(page.getByRole("listitem")).toHaveCount(0);
    await expect(
      page.getByText(
        "Пока пусто. Сохрани первую ссылку - карточка появится здесь.",
      ),
    ).toBeVisible();

    await page.route(listLinksRoute, async (route) => {
      const url = new URL(route.request().url());
      if (route.request().method() === "GET" && url.pathname === "/api/links") {
        if (pendingStaleList) {
          const wait = pendingStaleList;
          staleListStarted = true;
          await wait;
          await route.fulfill({
            status: 200,
            contentType: "application/json",
            body: listPageFromRequest(
              route.request().url(),
              staleSnapshot,
              staleSnapshot.length,
            ),
          });
          return;
        }
        await route.fulfill({
          status: 200,
          contentType: "application/json",
          body: listPageFromRequest(
            route.request().url(),
            current,
            current.length,
          ),
        });
        return;
      }
      await route.continue();
    });

    await page.route("**/api/links/*", async (route) => {
      const url = new URL(route.request().url());
      const id = url.pathname.split("/").pop() ?? "";
      if (route.request().method() === "DELETE") {
        current = current.filter((card) => card.id !== id);
        if (nextDeleteStatus === 404) {
          await route.fulfill({
            status: 404,
            contentType: "application/json",
            body: JSON.stringify({
              error: { code: "not_found", message: "link not found" },
            }),
          });
          return;
        }
        await route.fulfill({ status: 204, body: "" });
        return;
      }
      await route.continue();
    });

    await page.goto("/links");
    await expect(
      page.getByText("https://example.com/delete-processing"),
    ).toBeVisible();
    await expect(
      page.getByRole("heading", { level: 2, name: "Ready to delete" }),
    ).toBeVisible();
    await expect(
      page.getByText("https://example.com/delete-error"),
    ).toBeVisible();

    pendingStaleList = new Promise((resolve) => {
      releaseStaleList = resolve;
    });
    await expect.poll(() => staleListStarted, { timeout: 5000 }).toBe(true);

    await page.getByRole("button", { name: "Удалить Ready to delete" }).click();
    await expect(
      page.getByRole("heading", { level: 2, name: "Ready to delete" }),
    ).toHaveCount(0);

    pendingStaleList = null;
    releaseStaleList();
    await expect(
      page.getByRole("heading", { level: 2, name: "Ready to delete" }),
    ).toHaveCount(0);
    await expect(
      page.getByText("https://example.com/delete-processing"),
    ).toBeVisible();

    await page
      .getByRole("button", {
        name: "Удалить https://example.com/delete-processing",
      })
      .click();
    await expect(
      page.getByText("https://example.com/delete-processing"),
    ).toHaveCount(0);

    nextDeleteStatus = 404;
    await page
      .getByRole("button", { name: "Удалить https://example.com/delete-error" })
      .click();
    await expect(
      page.getByText("https://example.com/delete-error"),
    ).toHaveCount(0);
    await expect(
      page.getByText("Не удалось удалить карточку. Попробуй позже."),
    ).toHaveCount(0);
    await expect(
      page.getByText(
        "Пока пусто. Сохрани первую ссылку - карточка появится здесь.",
      ),
    ).toBeVisible();
  });

  test("deletes ready, processing and error cards from the reading screen", async ({
    page,
  }) => {
    const email = `e2e-delete-read-${Date.now()}@example.com`;
    const password = "password1";
    const cases = [
      {
        id: "550e8400-e29b-41d4-a716-446655440031",
        url: "https://example.com/read-delete-ready",
        status: "ready",
        title: "Ready reader card",
        domain: "example.com",
        content_html: "<p>Readable before delete.</p>",
        openName: /Ready reader card/,
        deleteName: "Удалить Ready reader card",
        deleteStatus: 204,
      },
      {
        id: "550e8400-e29b-41d4-a716-446655440032",
        url: "https://example.com/read-delete-processing",
        status: "processing",
        openName: "https://example.com/read-delete-processing",
        deleteName: "Удалить https://example.com/read-delete-processing",
        deleteStatus: 204,
      },
      {
        id: "550e8400-e29b-41d4-a716-446655440033",
        url: "https://example.com/read-delete-error",
        status: "error",
        openName: "https://example.com/read-delete-error",
        deleteName: "Удалить https://example.com/read-delete-error",
        deleteStatus: 404,
      },
    ] as const;

    await registerAndLogin(page, { email, password });

    page.on("dialog", (dialog) => {
      throw new Error(
        `unexpected dialog: ${dialog.type()} ${dialog.message()}`,
      );
    });

    for (const card of cases) {
      let current = [
        {
          id: card.id,
          url: card.url,
          status: card.status,
          title: "title" in card ? card.title : undefined,
          domain: "domain" in card ? card.domain : undefined,
        },
      ];

      await page.route(listLinksRoute, async (route) => {
        const url = new URL(route.request().url());
        if (
          route.request().method() === "GET" &&
          url.pathname === "/api/links"
        ) {
          await route.fulfill({
            status: 200,
            contentType: "application/json",
            body: listPageFromRequest(
              route.request().url(),
              current,
              current.length,
            ),
          });
          return;
        }
        await route.continue();
      });

      await page.route(`**/api/links/${card.id}`, async (route) => {
        if (route.request().method() === "DELETE") {
          current = [];
          if (card.status === "processing") {
            await new Promise((resolve) => {
              setTimeout(resolve, 400);
            });
          }
          if (card.deleteStatus === 404) {
            await route.fulfill({
              status: 404,
              contentType: "application/json",
              body: JSON.stringify({
                error: { code: "not_found", message: "link not found" },
              }),
            });
            return;
          }
          await route.fulfill({ status: 204, body: "" });
          return;
        }
        if (current.length === 0) {
          await route.fulfill({
            status: 404,
            contentType: "application/json",
            body: JSON.stringify({
              error: { code: "not_found", message: "link not found" },
            }),
          });
          return;
        }
        await route.fulfill({
          status: 200,
          contentType: "application/json",
          body: JSON.stringify({
            id: card.id,
            url: card.url,
            status: card.status,
            title: "title" in card ? card.title : undefined,
            domain: "domain" in card ? card.domain : undefined,
            content_html:
              "content_html" in card ? card.content_html : undefined,
          }),
        });
      });

      await page.goto("/links");
      await page.getByRole("link", { name: card.openName }).click();
      await expect(page).toHaveURL(`/links/${card.id}`);
      if (card.status === "processing") {
        await page.waitForTimeout(2400);
      }
      await page.getByRole("button", { name: card.deleteName }).click();
      await expect(page.getByText("Карточка недоступна.")).toHaveCount(0);
      await expect(page).toHaveURL("/links");
      await expect(
        page.getByRole("heading", { level: 1, name: "Мои ссылки" }),
      ).toBeVisible();
      await expect(page.getByRole("listitem")).toHaveCount(0);
      await expect(page.getByRole("link", { name: card.openName })).toHaveCount(
        0,
      );
      await expect(
        page.getByText(
          "Пока пусто. Сохрани первую ссылку - карточка появится здесь.",
        ),
      ).toBeVisible();

      await page.unroute(listLinksRoute);
      await page.unroute(`**/api/links/${card.id}`);
    }
  });

  test("pages the library, keeps page in the url and works on the current page", async ({
    page,
  }) => {
    const email = `e2e-pages-${Date.now()}@example.com`;
    const password = "password1";
    const cards = Array.from({ length: 11 }, (_, index) => {
      const n = 11 - index;
      return {
        id: `550e8400-e29b-41d4-a716-44665544${String(n).padStart(4, "0")}`,
        url: `https://example.com/page-${n}`,
        status: "ready",
        title: `Paged article ${n}`,
        domain: "example.com",
      };
    });
    let current: Array<{
      id: string;
      url: string;
      status: string;
      title?: string;
      domain?: string;
    }> = [...cards];

    await registerAndLogin(page, { email, password });

    await page.route(listLinksRoute, async (route) => {
      const url = new URL(route.request().url());
      if (
        route.request().method() === "POST" &&
        url.pathname === "/api/links"
      ) {
        const created = {
          id: "550e8400-e29b-41d4-a716-446655440099",
          url: "https://example.com/page-new",
          status: "processing",
        };
        current = [created, ...current];
        await route.fulfill({
          status: 201,
          contentType: "application/json",
          body: JSON.stringify(created),
        });
        return;
      }
      if (route.request().method() === "GET" && url.pathname === "/api/links") {
        const pageNumber = Number(url.searchParams.get("page") ?? "1");
        const start = (pageNumber - 1) * 10;
        await route.fulfill({
          status: 200,
          contentType: "application/json",
          body: listPageBody(
            current.slice(start, start + 10),
            pageNumber,
            current.length,
          ),
        });
        return;
      }
      await route.continue();
    });

    await page.route("**/api/links/*", async (route) => {
      const url = new URL(route.request().url());
      const id = url.pathname.split("/").pop() ?? "";
      const card = current.find((item) => item.id === id);
      if (route.request().method() === "DELETE") {
        current = current.filter((item) => item.id !== id);
        await route.fulfill({ status: 204, body: "" });
        return;
      }
      if (!card) {
        await route.fulfill({
          status: 404,
          contentType: "application/json",
          body: JSON.stringify({
            error: { code: "not_found", message: "link not found" },
          }),
        });
        return;
      }
      await route.fulfill({
        status: 200,
        contentType: "application/json",
        body: JSON.stringify({
          ...card,
          content_html: "<p>Paged article body.</p>",
        }),
      });
    });

    await page.goto("/links");
    await expect(page.getByRole("listitem")).toHaveCount(10);
    await expect(
      page.getByRole("heading", { level: 2, name: "Paged article 11" }),
    ).toBeVisible();
    await expect(
      page.getByRole("heading", {
        level: 2,
        name: "Paged article 1",
        exact: true,
      }),
    ).toHaveCount(0);

    await page.getByRole("button", { name: "Вперед" }).click();
    await expect(page).toHaveURL("/links?page=2");
    await expect(page.getByRole("listitem")).toHaveCount(1);
    await expect(
      page.getByRole("heading", {
        level: 2,
        name: "Paged article 1",
        exact: true,
      }),
    ).toBeVisible();

    await page.reload();
    await expect(page).toHaveURL("/links?page=2");
    await expect(
      page.getByRole("heading", {
        level: 2,
        name: "Paged article 1",
        exact: true,
      }),
    ).toBeVisible();

    await page
      .getByRole("heading", {
        level: 2,
        name: "Paged article 1",
        exact: true,
      })
      .click();
    await expect(page).toHaveURL("/links/550e8400-e29b-41d4-a716-446655440001");
    await expect(page.getByText("Paged article body.")).toBeVisible();
    await page.getByRole("link", { name: "К списку" }).click();
    await expect(page).toHaveURL("/links?page=2");
    await expect(
      page.getByRole("heading", {
        level: 2,
        name: "Paged article 1",
        exact: true,
      }),
    ).toBeVisible();

    await page.goto("/links?page=2");
    await expect(page.getByRole("listitem")).toHaveCount(1);
    await page.locator("#save-link-url").fill("https://example.com/page-new");
    await page.getByRole("button", { name: "Сохранить" }).click();
    await expect(page.locator("#save-link-url")).toHaveValue("");
    await expect(page).toHaveURL("/links?page=2");

    await page
      .getByRole("button", { name: "Удалить Paged article 1", exact: true })
      .click();
    await expect(
      page.getByRole("heading", {
        level: 2,
        name: "Paged article 1",
        exact: true,
      }),
    ).toHaveCount(0);

    await page.getByRole("button", { name: "Назад" }).click();
    await expect(page).toHaveURL("/links");
    await expect(page.getByRole("listitem")).toHaveCount(10);
    await expect(page.getByText("https://example.com/page-new")).toBeVisible();
  });

  test("highlights a duplicate on the current page and does not jump when it is off screen", async ({
    page,
  }) => {
    const email = `e2e-dup-${Date.now()}@example.com`;
    const password = "password1";
    const cards = Array.from({ length: 11 }, (_, index) => {
      const n = 11 - index;
      return {
        id: `550e8400-e29b-41d4-a716-44665546${String(n).padStart(4, "0")}`,
        url: `https://example.com/dup-${n}`,
        status: "ready",
        title: `Dup article ${n}`,
        domain: "example.com",
      };
    });
    const oldest = cards[10];
    const newest = cards[0];
    const seenListQueries: string[] = [];

    await registerAndLogin(page, { email, password });
    await page.route(listLinksRoute, async (route) => {
      const url = new URL(route.request().url());
      if (
        route.request().method() === "POST" &&
        url.pathname === "/api/links"
      ) {
        const payload = route.request().postDataJSON() as { url?: string };
        const existing = cards.find((card) => card.url === payload.url);
        if (existing) {
          await route.fulfill({
            status: 409,
            contentType: "application/json",
            body: JSON.stringify({
              error: {
                code: "link_already_saved",
                message: "link is already saved",
                id: existing.id,
              },
            }),
          });
          return;
        }
        await route.continue();
        return;
      }
      if (route.request().method() === "GET" && url.pathname === "/api/links") {
        seenListQueries.push(url.search);
        await route.fulfill({
          status: 200,
          contentType: "application/json",
          body: listPageFromRequest(route.request().url(), cards, cards.length),
        });
        return;
      }
      await route.continue();
    });

    await page.goto("/links");
    await expect(
      page.getByRole("heading", { level: 2, name: newest.title }),
    ).toBeVisible();
    await expect(page.getByRole("listitem")).toHaveCount(10);

    await page.locator("#save-link-url").fill(newest.url);
    await page.getByRole("button", { name: "Сохранить" }).click();
    await expect(
      page.getByRole("status").filter({ hasText: "Эта ссылка уже сохранена" }),
    ).toBeVisible();
    await expect(page.locator("#save-link-url")).toHaveValue("");
    await expect(page.locator("#save-link-url")).not.toHaveAttribute(
      "aria-invalid",
      "true",
    );
    await expect(page).toHaveURL("/links");
    await expect(page.getByRole("listitem")).toHaveCount(10);
    await expect(
      page.locator("[data-highlighted='true']").getByText(newest.url),
    ).toBeVisible();

    await page.getByRole("button", { name: "Вперед" }).click();
    await expect(page).toHaveURL("/links?page=2");
    await expect(
      page.getByRole("heading", {
        level: 2,
        name: oldest.title,
        exact: true,
      }),
    ).toBeVisible();
    await expect(page.locator("[data-highlighted='true']")).toHaveCount(0);

    const listQueriesBeforeOffscreen = seenListQueries.length;
    await page.locator("#save-link-url").fill(newest.url);
    await page.getByRole("button", { name: "Сохранить" }).click();
    await expect(
      page
        .getByRole("status")
        .filter({ hasText: "Эта ссылка уже в библиотеке" }),
    ).toBeVisible();
    await expect(page.locator("#save-link-url")).toHaveValue("");
    await expect(page).toHaveURL("/links?page=2");
    await expect(
      page.getByRole("heading", {
        level: 2,
        name: oldest.title,
        exact: true,
      }),
    ).toBeVisible();
    await expect(
      page.getByRole("heading", { level: 2, name: newest.title }),
    ).toHaveCount(0);
    await expect(page.locator("[data-highlighted='true']")).toHaveCount(0);
    expect(
      seenListQueries
        .slice(listQueriesBeforeOffscreen)
        .every((query) => query.includes("page=")),
    ).toBe(true);

    await page.goto("/links?status=error");
    await expect(page.getByText("По этому фильтру ссылок нет.")).toBeVisible();
    await page.locator("#save-link-url").fill(oldest.url);
    await page.getByRole("button", { name: "Сохранить" }).click();
    await expect(
      page
        .getByRole("status")
        .filter({ hasText: "Эта ссылка уже в библиотеке" }),
    ).toBeVisible();
    await expect(page.locator("#save-link-url")).toHaveValue("");
    await expect(page).toHaveURL("/links?status=error");
    await expect(page.getByText("По этому фильтру ссылок нет.")).toBeVisible();
    await expect(
      page.getByRole("heading", {
        level: 2,
        name: oldest.title,
        exact: true,
      }),
    ).toHaveCount(0);
  });

  test("hides the previous page while the next list page loads", async ({
    page,
  }) => {
    const email = `e2e-page-load-${Date.now()}@example.com`;
    const password = "password1";
    const cards = Array.from({ length: 11 }, (_, index) => {
      const n = 11 - index;
      return {
        id: `550e8400-e29b-41d4-a716-44665555${String(n).padStart(4, "0")}`,
        url: `https://example.com/load-${n}`,
        status: "ready",
        title: `Load article ${n}`,
        domain: "example.com",
      };
    });

    await registerAndLogin(page, { email, password });
    await page.route(listLinksRoute, async (route) => {
      const url = new URL(route.request().url());
      if (route.request().method() === "GET" && url.pathname === "/api/links") {
        const pageNumber = Number(url.searchParams.get("page") ?? "1");
        if (pageNumber === 2 && url.searchParams.get("poll") !== "1") {
          await new Promise((resolve) => {
            setTimeout(resolve, 800);
          });
        }
        await route.fulfill({
          status: 200,
          contentType: "application/json",
          body: listPageFromRequest(route.request().url(), cards, 11),
        });
        return;
      }
      await route.continue();
    });

    await page.goto("/links");
    await expect(
      page.getByRole("heading", { level: 2, name: "Load article 11" }),
    ).toBeVisible();
    await page.getByRole("button", { name: "Вперед" }).click();
    await expect(page.getByText("Загружаю список...")).toBeVisible();
    await expect(
      page.getByRole("button", { name: "Сохранить" }),
    ).toBeDisabled();
    await expect(
      page.getByRole("heading", { level: 2, name: "Load article 11" }),
    ).toHaveCount(0);
    await expect(
      page.getByRole("heading", {
        level: 2,
        name: "Load article 1",
        exact: true,
      }),
    ).toBeVisible();
  });

  test("filters the library by status, keeps it in the url and resets the page", async ({
    page,
  }) => {
    const email = `e2e-filter-${Date.now()}@example.com`;
    const password = "password1";
    const errorCards = Array.from({ length: 11 }, (_, index) => {
      const n = 11 - index;
      return {
        id: `550e8400-e29b-41d4-a716-446655440${String(n).padStart(3, "0")}`,
        url: `https://example.com/error-${n}`,
        status: "error",
      };
    });
    const readyCards = Array.from({ length: 2 }, (_, index) => {
      const n = index + 1;
      return {
        id: `550e8400-e29b-41d4-a716-446655441${String(n).padStart(3, "0")}`,
        url: `https://example.com/ready-${n}`,
        status: "ready",
        title: `Ready article ${n}`,
        domain: "example.com",
      };
    });
    const processingCard = {
      id: "550e8400-e29b-41d4-a716-446655442001",
      url: "https://example.com/processing-1",
      status: "processing",
    };
    const library = [...readyCards, processingCard, ...errorCards];
    const seenQueries: string[] = [];

    await registerAndLogin(page, { email, password });
    await expect(
      page.getByText(
        "Пока пусто. Сохрани первую ссылку - карточка появится здесь.",
      ),
    ).toBeVisible();

    await page.route(listLinksRoute, async (route) => {
      const url = new URL(route.request().url());
      if (route.request().method() === "GET" && url.pathname === "/api/links") {
        seenQueries.push(url.search);
        const status = url.searchParams.get("status");
        const pageNumber = Number(url.searchParams.get("page") ?? "1");
        const filtered = status
          ? library.filter((card) => card.status === status)
          : library;
        const start = (pageNumber - 1) * 10;
        await route.fulfill({
          status: 200,
          contentType: "application/json",
          body: listPageBody(
            filtered.slice(start, start + 10),
            pageNumber,
            filtered.length,
          ),
        });
        return;
      }
      await route.continue();
    });

    await page.goto("/links");
    await expect(
      page.getByRole("group", { name: "Фильтр по статусу" }),
    ).toBeVisible();
    await expect(page.getByRole("listitem")).toHaveCount(10);

    await page.getByRole("button", { name: "ошибка" }).click();
    await expect(page).toHaveURL("/links?status=error");
    await expect(page.getByRole("listitem")).toHaveCount(10);
    await expect(page.getByText("https://example.com/error-11")).toBeVisible();
    await expect(
      page.getByRole("heading", { level: 2, name: "Ready article 1" }),
    ).toHaveCount(0);

    await page.reload();
    await expect(page).toHaveURL("/links?status=error");
    await expect(page.getByText("https://example.com/error-11")).toBeVisible();
    await expect(page.getByRole("listitem")).toHaveCount(10);

    await page.getByRole("button", { name: "Вперед" }).click();
    await expect(page).toHaveURL("/links?status=error&page=2");
    await expect(page.getByRole("listitem")).toHaveCount(1);
    await expect(page.getByText("https://example.com/error-1")).toBeVisible();

    await page.getByRole("button", { name: "готово" }).click();
    await expect(page).toHaveURL("/links?status=ready");
    await expect(page.getByRole("listitem")).toHaveCount(2);
    await expect(
      page.getByRole("heading", { level: 2, name: "Ready article 2" }),
    ).toBeVisible();

    await page.getByRole("button", { name: "обрабатывается" }).click();
    await expect(page).toHaveURL("/links?status=processing");
    await expect(
      page.getByText("https://example.com/processing-1"),
    ).toBeVisible();
    const processingQueriesBeforePoll = seenQueries.filter((query) =>
      isProcessingPollQuery(query),
    ).length;
    await expect
      .poll(
        () =>
          seenQueries.filter((query) => isProcessingPollQuery(query)).length,
        { timeout: 5000 },
      )
      .toBeGreaterThan(processingQueriesBeforePoll);
    expect(
      seenQueries
        .filter((query) => isProcessingPollQuery(query))
        .every((query) => listQuery(query).has("page")),
    ).toBe(true);
    expect(
      seenQueries.some(
        (query) =>
          listQuery(query).get("status") === "processing" &&
          listQuery(query).get("poll") !== "1",
      ),
    ).toBe(true);
    expect(seenQueries.some((query) => isProcessingPollQuery(query))).toBe(
      true,
    );

    await page.unroute(listLinksRoute);
    await page.route(listLinksRoute, async (route) => {
      const url = new URL(route.request().url());
      if (route.request().method() === "GET" && url.pathname === "/api/links") {
        const status = url.searchParams.get("status");
        const filtered = status
          ? readyCards.filter((card) => card.status === status)
          : readyCards;
        await route.fulfill({
          status: 200,
          contentType: "application/json",
          body: listPageBody(filtered, 1, filtered.length),
        });
        return;
      }
      await route.continue();
    });

    await page.goto("/links?status=error");
    await expect(page.getByText("По этому фильтру ссылок нет.")).toBeVisible();
    await expect(
      page.getByText(
        "Пока пусто. Сохрани первую ссылку - карточка появится здесь.",
      ),
    ).toHaveCount(0);

    await page.goto("/links");
    await expect(
      page.getByRole("heading", { level: 2, name: "Ready article 1" }),
    ).toBeVisible();
  });

  test("keeps polling processing cards that are not on the current page", async ({
    page,
  }) => {
    const email = `e2e-poll-page-${Date.now()}@example.com`;
    const password = "password1";
    const processingCard = {
      id: "550e8400-e29b-41d4-a716-446655443001",
      url: "https://example.com/poll-processing",
      status: "processing",
    };
    const olderReady = Array.from({ length: 10 }, (_, index) => {
      const n = 10 - index;
      return {
        id: `550e8400-e29b-41d4-a716-4466554431${String(n).padStart(2, "0")}`,
        url: `https://example.com/poll-ready-${n}`,
        status: "ready",
        title: `Older article ${n}`,
        domain: "example.com",
      };
    });
    let current: Array<{
      id: string;
      url: string;
      status: string;
      title?: string;
      domain?: string;
    }> = [processingCard, ...olderReady];
    const seenQueries: string[] = [];

    await registerAndLogin(page, { email, password });
    await page.route(listLinksRoute, async (route) => {
      const url = new URL(route.request().url());
      if (route.request().method() === "GET" && url.pathname === "/api/links") {
        seenQueries.push(url.search);
        await route.fulfill({
          status: 200,
          contentType: "application/json",
          body: listPageFromRequest(
            route.request().url(),
            current,
            current.length,
          ),
        });
        return;
      }
      await route.continue();
    });

    await page.goto("/links");
    await expect(page.getByText("Обрабатываем ссылку...")).toBeVisible();
    await page.getByRole("button", { name: "Вперед" }).click();
    await expect(page).toHaveURL("/links?page=2");
    await expect(
      page.getByRole("heading", { level: 2, name: "Older article 1" }),
    ).toBeVisible();
    await expect(page.getByText("Обрабатываем ссылку...")).toHaveCount(0);

    const pollQueriesOnPageTwo = seenQueries.filter((query) =>
      isProcessingPollQuery(query),
    ).length;
    current = [
      {
        ...processingCard,
        status: "ready",
        title: "Ready after page two",
        domain: "example.com",
      },
      ...olderReady,
    ];
    await expect
      .poll(
        () =>
          seenQueries.filter((query) => isProcessingPollQuery(query)).length,
        { timeout: 5000 },
      )
      .toBeGreaterThan(pollQueriesOnPageTwo);

    await page.getByRole("button", { name: "Назад" }).click();
    await expect(page).toHaveURL("/links");
    await expect(
      page.getByRole("heading", { level: 2, name: "Ready after page two" }),
    ).toBeVisible({ timeout: 10000 });
    expect(seenQueries.every((query) => query.includes("page="))).toBe(true);
  });

  test("keeps polling while an error or ready filter hides processing cards", async ({
    page,
  }) => {
    const email = `e2e-poll-filter-${Date.now()}@example.com`;
    const password = "password1";
    const processingCard = {
      id: "550e8400-e29b-41d4-a716-446655443201",
      url: "https://example.com/filter-processing",
      status: "processing",
    };
    const errorCard = {
      id: "550e8400-e29b-41d4-a716-446655443202",
      url: "https://example.com/filter-error",
      status: "error",
    };
    const readyCard = {
      id: "550e8400-e29b-41d4-a716-446655443203",
      url: "https://example.com/filter-ready",
      status: "ready",
      title: "Ready filter card",
      domain: "example.com",
    };
    let current = [processingCard, errorCard, readyCard];
    const seenQueries: string[] = [];

    await registerAndLogin(page, { email, password });
    await page.route(listLinksRoute, async (route) => {
      const url = new URL(route.request().url());
      if (route.request().method() === "GET" && url.pathname === "/api/links") {
        seenQueries.push(url.search);
        await route.fulfill({
          status: 200,
          contentType: "application/json",
          body: listPageFromRequest(
            route.request().url(),
            current,
            current.length,
          ),
        });
        return;
      }
      await route.continue();
    });

    await page.goto("/links?status=error");
    await expect(
      page.getByText("https://example.com/filter-error"),
    ).toBeVisible();
    await expect(page.getByText("Обрабатываем ссылку...")).toHaveCount(0);

    const pollBeforeReady = seenQueries.filter((query) =>
      isProcessingPollQuery(query),
    ).length;
    await expect
      .poll(
        () =>
          seenQueries.filter((query) => isProcessingPollQuery(query)).length,
        { timeout: 5000 },
      )
      .toBeGreaterThan(pollBeforeReady);

    current = [
      {
        ...processingCard,
        status: "ready",
        title: "Ready after error filter",
        domain: "example.com",
      },
      errorCard,
      readyCard,
    ];
    await page.getByRole("button", { name: "все" }).click();
    await expect(
      page.getByRole("heading", {
        level: 2,
        name: "Ready after error filter",
      }),
    ).toBeVisible({ timeout: 10000 });

    current = [processingCard, errorCard, readyCard];
    await page.goto("/links?status=ready");
    await expect(
      page.getByRole("heading", { level: 2, name: "Ready filter card" }),
    ).toBeVisible();
    const pollOnReadyFilter = seenQueries.filter((query) =>
      isProcessingPollQuery(query),
    ).length;
    await expect
      .poll(
        () =>
          seenQueries.filter((query) => isProcessingPollQuery(query)).length,
        { timeout: 5000 },
      )
      .toBeGreaterThan(pollOnReadyFilter);
    expect(seenQueries.every((query) => query.includes("page="))).toBe(true);
    expect(seenQueries.some((query) => isProcessingPollQuery(query))).toBe(
      true,
    );
    expect(
      seenQueries
        .filter((query) => listQuery(query).get("poll") === "1")
        .every(
          (query) =>
            isProcessingPollQuery(query) || isPendingSummaryPollQuery(query),
        ),
    ).toBe(true);
  });

  test("returns from a filtered card to the same list address", async ({
    page,
  }) => {
    const email = `e2e-back-filter-${Date.now()}@example.com`;
    const password = "password1";
    const card = {
      id: "550e8400-e29b-41d4-a716-446655444001",
      url: "https://example.com/back-error",
      status: "error",
    };

    await registerAndLogin(page, { email, password });
    await page.route(listLinksRoute, async (route) => {
      const url = new URL(route.request().url());
      if (route.request().method() === "GET" && url.pathname === "/api/links") {
        await route.fulfill({
          status: 200,
          contentType: "application/json",
          body: listPageFromRequest(route.request().url(), [card], 1),
        });
        return;
      }
      await route.continue();
    });
    await page.route(`**/api/links/${card.id}`, async (route) => {
      await route.fulfill({
        status: 200,
        contentType: "application/json",
        body: JSON.stringify(card),
      });
    });

    await page.goto("/links?status=error");
    await expect(page.getByRole("link", { name: card.url })).toBeVisible();
    await page.getByRole("link", { name: card.url }).click();
    await expect(page).toHaveURL(`/links/${card.id}`);
    await page.getByRole("link", { name: "К списку" }).click();
    await expect(page).toHaveURL("/links?status=error");
    await expect(page.getByRole("link", { name: card.url })).toBeVisible();
  });

  test("replaces an invalid list address with the first page", async ({
    page,
  }) => {
    const email = `e2e-bad-page-${Date.now()}@example.com`;
    const password = "password1";

    await registerAndLogin(page, { email, password });
    await page.goto("/links?page=abc");
    await expect(page).toHaveURL("/links");
    await expect(
      page.getByText(
        "Пока пусто. Сохрани первую ссылку - карточка появится здесь.",
      ),
    ).toBeVisible();

    await page.goto("/links?status=foo");
    await expect(page).toHaveURL("/links");
  });

  test("shows the relative save date and the exact date on hover", async ({
    page,
  }) => {
    const email = `e2e-saved-at-${Date.now()}@example.com`;
    const password = "password1";
    const cardId = "550e8400-e29b-41d4-a716-446655440051";
    const now = new Date();
    const saved = new Date(
      now.getFullYear(),
      now.getMonth(),
      now.getDate() - 3,
      10,
      30,
      0,
    );
    const pad = (value: number) => String(value).padStart(2, "0");
    const exact = `${pad(saved.getDate())}.${pad(saved.getMonth() + 1)}.${saved.getFullYear()}, ${pad(saved.getHours())}:${pad(saved.getMinutes())}`;

    await registerAndLogin(page, { email, password });
    await page.route(listLinksRoute, async (route) => {
      const url = new URL(route.request().url());
      if (route.request().method() === "GET" && url.pathname === "/api/links") {
        await route.fulfill({
          status: 200,
          contentType: "application/json",
          body: listPageBody([
            {
              id: cardId,
              url: "https://example.com/saved-three-days-ago",
              status: "ready",
              title: "Saved three days ago",
              domain: "example.com",
              created_at: saved.toISOString(),
            },
          ]),
        });
        return;
      }
      await route.continue();
    });

    await page.goto("/links");
    const relative = page.getByText("3 дня назад");
    await expect(relative).toBeVisible();
    await relative.hover();
    await expect(relative).toHaveAttribute("title", exact);
  });

  test("shows card actions by status, opens reading and the original in a new tab", async ({
    page,
  }) => {
    const email = `e2e-card-actions-${Date.now()}@example.com`;
    const password = "password1";
    const readyCard = {
      id: "550e8400-e29b-41d4-a716-446655440061",
      url: "https://example.com/ready-actions",
      status: "ready",
      title: "Ready actions article",
      domain: "example.com",
    };
    const processingCard = {
      id: "550e8400-e29b-41d4-a716-446655440062",
      url: "https://example.com/processing-actions",
      status: "processing",
    };
    const errorCard = {
      id: "550e8400-e29b-41d4-a716-446655440063",
      url: "https://example.com/error-actions",
      status: "error",
    };
    let current = [readyCard, processingCard, errorCard];

    await registerAndLogin(page, { email, password });
    await page.route(listLinksRoute, async (route) => {
      const url = new URL(route.request().url());
      if (route.request().method() === "GET" && url.pathname === "/api/links") {
        await route.fulfill({
          status: 200,
          contentType: "application/json",
          body: listPageFromRequest(
            route.request().url(),
            current,
            current.length,
          ),
        });
        return;
      }
      await route.continue();
    });
    await page.route("**/api/links/*", async (route) => {
      const url = new URL(route.request().url());
      const id = url.pathname.split("/").pop() ?? "";
      const card = current.find((item) => item.id === id);
      if (route.request().method() === "DELETE") {
        current = current.filter((item) => item.id !== id);
        await route.fulfill({ status: 204, body: "" });
        return;
      }
      if (!card) {
        await route.fulfill({
          status: 404,
          contentType: "application/json",
          body: JSON.stringify({
            error: { code: "not_found", message: "link not found" },
          }),
        });
        return;
      }
      await route.fulfill({
        status: 200,
        contentType: "application/json",
        body: JSON.stringify({
          ...card,
          content_html:
            card.status === "ready" ? "<p>Ready actions body.</p>" : undefined,
        }),
      });
    });

    await page.goto("/links");
    const readyItem = page.getByRole("listitem").filter({
      hasText: readyCard.url,
    });
    const processingItem = page.getByRole("listitem").filter({
      hasText: processingCard.url,
    });
    const errorItem = page.getByRole("listitem").filter({
      hasText: errorCard.url,
    });

    await expect(readyItem.getByText(readyCard.url)).toBeVisible();
    await expect(
      readyItem.getByRole("link", { name: "Читать статью", exact: true }),
    ).toBeVisible();
    await expect(
      readyItem.getByRole("link", { name: "Открыть оригинал", exact: true }),
    ).toBeVisible();
    await expect(
      readyItem.getByRole("link", { name: "Открыть", exact: true }),
    ).toHaveCount(0);

    await expect(processingItem.getByText(processingCard.url)).toBeVisible();
    await expect(
      processingItem.getByRole("link", { name: "Открыть", exact: true }),
    ).toBeVisible();
    await expect(
      processingItem.getByRole("link", {
        name: "Открыть оригинал",
        exact: true,
      }),
    ).toBeVisible();
    await expect(
      processingItem.getByRole("link", { name: "Читать статью", exact: true }),
    ).toHaveCount(0);

    await expect(errorItem.getByText(errorCard.url)).toBeVisible();
    await expect(
      errorItem.getByRole("link", { name: "Открыть оригинал", exact: true }),
    ).toBeVisible();
    await expect(
      errorItem.getByRole("button", { name: "Попробовать снова" }),
    ).toBeVisible();
    await expect(
      errorItem.getByRole("link", { name: "Читать статью", exact: true }),
    ).toHaveCount(0);
    await expect(
      errorItem.getByRole("link", { name: "Открыть", exact: true }),
    ).toHaveCount(0);
    await expect(
      readyItem.getByRole("button", { name: "Попробовать снова" }),
    ).toHaveCount(0);
    await expect(
      processingItem.getByRole("button", { name: "Попробовать снова" }),
    ).toHaveCount(0);

    await readyItem
      .getByRole("heading", { level: 2, name: "Ready actions article" })
      .click();
    await expect(page).toHaveURL(`/links/${readyCard.id}`);
    await page.getByRole("link", { name: "К списку" }).click();
    await expect(page).toHaveURL("/links");

    await readyItem
      .getByRole("link", { name: "Читать статью", exact: true })
      .click();
    await expect(page).toHaveURL(`/links/${readyCard.id}`);
    await page.getByRole("link", { name: "К списку" }).click();
    await expect(page).toHaveURL("/links");

    await processingItem.getByText(processingCard.url).click();
    await expect(page).toHaveURL(`/links/${processingCard.id}`);
    await page.getByRole("link", { name: "К списку" }).click();
    await expect(page).toHaveURL("/links");

    await processingItem
      .getByRole("link", { name: "Открыть", exact: true })
      .click();
    await expect(page).toHaveURL(`/links/${processingCard.id}`);
    await page.getByRole("link", { name: "К списку" }).click();
    await expect(page).toHaveURL("/links");

    await errorItem.getByText(errorCard.url).click();
    await expect(page).toHaveURL(`/links/${errorCard.id}`);
    await page.getByRole("link", { name: "К списку" }).click();
    await expect(page).toHaveURL("/links");

    const original = readyItem.getByRole("link", {
      name: "Открыть оригинал",
      exact: true,
    });
    await expect(original).toHaveAttribute("href", readyCard.url);
    await expect(original).toHaveAttribute("target", "_blank");
    const popupPromise = page.context().waitForEvent("page");
    await original.click();
    const popup = await popupPromise;
    await expect(popup).toHaveURL(readyCard.url);
    await popup.close();
    await expect(page).toHaveURL("/links");
    await expect(readyItem.getByText(readyCard.url)).toBeVisible();

    await readyItem
      .getByRole("button", { name: "Удалить Ready actions article" })
      .click();
    await expect(readyItem).toHaveCount(0);
    await expect(processingItem.getByText(processingCard.url)).toBeVisible();
    await expect(errorItem.getByText(errorCard.url)).toBeVisible();
  });

  test("retries an error card from the list and polls processing again", async ({
    page,
  }) => {
    const email = `e2e-retry-list-${Date.now()}@example.com`;
    const password = "password1";
    const errorCard = {
      id: "550e8400-e29b-41d4-a716-446655440071",
      url: "https://example.com/retry-from-list",
      status: "error",
    };
    let current = [{ ...errorCard }];
    const seenQueries: string[] = [];
    let retryCalls = 0;

    await registerAndLogin(page, { email, password });
    await page.route(listLinksRoute, async (route) => {
      const url = new URL(route.request().url());
      if (route.request().method() === "GET" && url.pathname === "/api/links") {
        seenQueries.push(url.search);
        await route.fulfill({
          status: 200,
          contentType: "application/json",
          body: listPageFromRequest(
            route.request().url(),
            current,
            current.length,
          ),
        });
        return;
      }
      await route.continue();
    });
    await page.route(`**/api/links/${errorCard.id}/retry`, async (route) => {
      if (route.request().method() !== "POST") {
        await route.continue();
        return;
      }
      retryCalls += 1;
      current = [
        {
          ...errorCard,
          status: "processing",
        },
      ];
      await route.fulfill({
        status: 200,
        contentType: "application/json",
        body: JSON.stringify({
          ...current[0],
          created_at: "2026-12-22T12:00:00.000Z",
        }),
      });
    });

    await page.goto("/links");
    const errorItem = page.getByRole("listitem").filter({
      hasText: errorCard.url,
    });
    await expect(
      errorItem.getByText("Не удалось обработать ссылку"),
    ).toBeVisible();
    await expect(
      errorItem.getByRole("button", { name: "Попробовать снова" }),
    ).toBeVisible();

    const pollsBeforeRetry = seenQueries.filter((query) =>
      query.includes("poll=1"),
    ).length;

    await errorItem.getByRole("button", { name: "Попробовать снова" }).click();
    await expect(page.getByText("Обрабатываем ссылку...")).toBeVisible();
    await expect(
      page.getByRole("button", { name: "Попробовать снова" }),
    ).toHaveCount(0);
    await expect(page.getByText(errorCard.url)).toBeVisible();
    expect(retryCalls).toBe(1);

    await expect
      .poll(
        () => seenQueries.filter((query) => query.includes("poll=1")).length,
        { timeout: 5000 },
      )
      .toBeGreaterThan(pollsBeforeRetry);
  });

  test("retries an error card from reading and polls the card again", async ({
    page,
  }) => {
    const email = `e2e-retry-read-${Date.now()}@example.com`;
    const password = "password1";
    const errorCard = {
      id: "550e8400-e29b-41d4-a716-446655440072",
      url: "https://example.com/retry-from-reading",
      status: "error",
    };
    let currentStatus = "error";
    let retryCalls = 0;
    let getCalls = 0;
    let holdGets = false;
    const heldGets: Array<() => void> = [];
    let heldGetStarted = false;

    await registerAndLogin(page, { email, password });
    await page.route(listLinksRoute, async (route) => {
      const url = new URL(route.request().url());
      if (route.request().method() === "GET" && url.pathname === "/api/links") {
        await route.fulfill({
          status: 200,
          contentType: "application/json",
          body: listPageBody([
            {
              ...errorCard,
              status: currentStatus,
            },
          ]),
        });
        return;
      }
      await route.continue();
    });
    await page.route(`**/api/links/${errorCard.id}`, async (route) => {
      if (route.request().method() !== "GET") {
        await route.continue();
        return;
      }
      getCalls += 1;
      if (holdGets) {
        heldGetStarted = true;
        await new Promise<void>((resolve) => {
          heldGets.push(resolve);
        });
      }
      await route.fulfill({
        status: 200,
        contentType: "application/json",
        body: JSON.stringify({
          id: errorCard.id,
          url: errorCard.url,
          status: currentStatus,
          title:
            currentStatus === "ready" ? "Ready after reading retry" : undefined,
          domain: currentStatus === "ready" ? "example.com" : undefined,
          content_html:
            currentStatus === "ready"
              ? "<p>Article became readable after retry.</p>"
              : "<p>Should not stay readable after retry</p>",
        }),
      });
    });
    await page.route(`**/api/links/${errorCard.id}/retry`, async (route) => {
      if (route.request().method() !== "POST") {
        await route.continue();
        return;
      }
      retryCalls += 1;
      currentStatus = "processing";
      holdGets = true;
      await route.fulfill({
        status: 200,
        contentType: "application/json",
        body: JSON.stringify({
          id: errorCard.id,
          url: errorCard.url,
          status: "processing",
          created_at: "2026-12-22T12:00:00.000Z",
        }),
      });
    });

    await page.goto("/links");
    await page.getByRole("link", { name: errorCard.url }).click();
    await expect(page).toHaveURL(`/links/${errorCard.id}`);
    const readingMain = page.getByRole("main");
    await expect(
      readingMain.getByText("Не удалось обработать ссылку"),
    ).toBeVisible();
    await expect(
      readingMain.getByRole("button", { name: "Попробовать снова" }),
    ).toBeVisible();

    const getsBeforeRetry = getCalls;
    await readingMain
      .getByRole("button", { name: "Попробовать снова" })
      .click();
    await expect(readingMain.getByText("Обрабатываем ссылку...")).toBeVisible();
    await expect(
      readingMain.getByText("Не удалось обработать ссылку"),
    ).toHaveCount(0);
    await expect(
      page.getByRole("button", { name: "Попробовать снова" }),
    ).toHaveCount(0);
    await expect(
      page.getByText("Should not stay readable after retry"),
    ).toHaveCount(0);
    expect(retryCalls).toBe(1);

    await expect.poll(() => heldGetStarted, { timeout: 5000 }).toBe(true);
    expect(getCalls).toBeGreaterThan(getsBeforeRetry);
    holdGets = false;
    while (heldGets.length > 0) {
      heldGets.pop()?.();
    }

    await expect
      .poll(() => getCalls, { timeout: 8000 })
      .toBeGreaterThan(getsBeforeRetry + 1);
    await expect(
      page.getByRole("button", { name: "Попробовать снова" }),
    ).toHaveCount(0);

    currentStatus = "ready";
    await expect(
      page.getByRole("heading", {
        level: 1,
        name: "Ready after reading retry",
      }),
    ).toBeVisible({ timeout: 10000 });
    await expect(
      page.getByText("Article became readable after retry."),
    ).toBeVisible();
    await expect(
      page.getByRole("button", { name: "Попробовать снова" }),
    ).toHaveCount(0);
  });

  test("shows preparing summary again after a successful retry on reading", async ({
    page,
  }) => {
    const email = `e2e-retry-summary-${Date.now()}@example.com`;
    const password = "password1";
    const errorCard = {
      id: "550e8400-e29b-41d4-a716-446655440085",
      url: "https://example.com/retry-then-summary",
      status: "error",
    };
    let currentStatus = "error";
    let summaryStatus = "none";
    let getCalls = 0;

    await registerAndLogin(page, { email, password });
    await page.route(listLinksRoute, async (route) => {
      const url = new URL(route.request().url());
      if (route.request().method() === "GET" && url.pathname === "/api/links") {
        await route.fulfill({
          status: 200,
          contentType: "application/json",
          body: listPageBody([
            {
              ...errorCard,
              status: currentStatus,
              summary_status: summaryStatus,
            },
          ]),
        });
        return;
      }
      await route.continue();
    });
    await page.route(`**/api/links/${errorCard.id}`, async (route) => {
      if (route.request().method() !== "GET") {
        await route.continue();
        return;
      }
      getCalls += 1;
      await route.fulfill({
        status: 200,
        contentType: "application/json",
        body: JSON.stringify({
          id: errorCard.id,
          url: errorCard.url,
          status: currentStatus,
          title:
            currentStatus === "ready" ? "Ready after summary retry" : undefined,
          domain: currentStatus === "ready" ? "example.com" : undefined,
          content_html:
            currentStatus === "ready"
              ? "<p>Article became readable after summary retry.</p>"
              : undefined,
          summary_status: summaryStatus,
          summary_text:
            summaryStatus === "ready"
              ? "Новый абзац после повторной обработки."
              : undefined,
        }),
      });
    });
    await page.route(`**/api/links/${errorCard.id}/retry`, async (route) => {
      if (route.request().method() !== "POST") {
        await route.continue();
        return;
      }
      currentStatus = "processing";
      summaryStatus = "none";
      await route.fulfill({
        status: 200,
        contentType: "application/json",
        body: JSON.stringify({
          id: errorCard.id,
          url: errorCard.url,
          status: "processing",
          created_at: "2026-12-22T12:00:00.000Z",
          summary_status: "none",
        }),
      });
    });

    await page.goto("/links");
    await page.getByRole("link", { name: errorCard.url }).click();
    await expect(page).toHaveURL(`/links/${errorCard.id}`);
    const readingMain = page.getByRole("main");
    await expect(
      readingMain.getByText("Не удалось обработать ссылку"),
    ).toBeVisible();
    await expect(page.getByText("Старый абзац саммари.")).toHaveCount(0);

    await readingMain
      .getByRole("button", { name: "Попробовать снова" })
      .click();
    await expect(readingMain.getByText("Обрабатываем ссылку...")).toBeVisible();
    await expect(page.getByText("Старый абзац саммари.")).toHaveCount(0);
    await expect(page.getByText("Саммари готовится...")).toHaveCount(0);

    currentStatus = "ready";
    summaryStatus = "pending";
    await expect(
      page.getByRole("heading", {
        level: 1,
        name: "Ready after summary retry",
      }),
    ).toBeVisible({ timeout: 10000 });
    await expect(
      page.getByText("Article became readable after summary retry."),
    ).toBeVisible();
    await expect(page.getByText("Саммари готовится...")).toBeVisible();
    await expect(
      page.getByRole("button", { name: "Сгенерировать саммари" }),
    ).toHaveCount(0);
    await expect.poll(() => getCalls, { timeout: 8000 }).toBeGreaterThan(2);

    summaryStatus = "ready";
    await expect(
      page.getByText("Новый абзац после повторной обработки."),
    ).toBeVisible({ timeout: 8000 });
    await expect(page.getByText("Саммари готовится...")).toHaveCount(0);
  });

  test("keeps polling the reading card if the first get after retry fails", async ({
    page,
  }) => {
    const email = `e2e-retry-read-poll-${Date.now()}@example.com`;
    const password = "password1";
    const errorCard = {
      id: "550e8400-e29b-41d4-a716-446655440073",
      url: "https://example.com/retry-from-reading-poll-fail",
      status: "error",
    };
    let currentStatus = "error";
    let getCalls = 0;
    let failNextGet = false;

    await registerAndLogin(page, { email, password });
    await page.route(listLinksRoute, async (route) => {
      const url = new URL(route.request().url());
      if (route.request().method() === "GET" && url.pathname === "/api/links") {
        await route.fulfill({
          status: 200,
          contentType: "application/json",
          body: listPageBody([
            {
              ...errorCard,
              status: currentStatus,
            },
          ]),
        });
        return;
      }
      await route.continue();
    });
    await page.route(`**/api/links/${errorCard.id}`, async (route) => {
      if (route.request().method() !== "GET") {
        await route.continue();
        return;
      }
      getCalls += 1;
      if (failNextGet) {
        failNextGet = false;
        await route.fulfill({
          status: 500,
          contentType: "application/json",
          body: JSON.stringify({
            error: {
              code: "internal_error",
              message: "temporary read failure",
            },
          }),
        });
        return;
      }
      await route.fulfill({
        status: 200,
        contentType: "application/json",
        body: JSON.stringify({
          id: errorCard.id,
          url: errorCard.url,
          status: currentStatus,
          title:
            currentStatus === "ready"
              ? "Ready after failed retry poll"
              : undefined,
          domain: currentStatus === "ready" ? "example.com" : undefined,
          content_html:
            currentStatus === "ready"
              ? "<p>Article became readable after a failed poll.</p>"
              : undefined,
        }),
      });
    });
    await page.route(`**/api/links/${errorCard.id}/retry`, async (route) => {
      if (route.request().method() !== "POST") {
        await route.continue();
        return;
      }
      currentStatus = "processing";
      failNextGet = true;
      await route.fulfill({
        status: 200,
        contentType: "application/json",
        body: JSON.stringify({
          id: errorCard.id,
          url: errorCard.url,
          status: "processing",
          created_at: "2026-12-22T12:00:00.000Z",
        }),
      });
    });

    await page.goto("/links");
    await page.getByRole("link", { name: errorCard.url }).click();
    await expect(page).toHaveURL(`/links/${errorCard.id}`);
    const readingMain = page.getByRole("main");
    await expect(
      readingMain.getByText("Не удалось обработать ссылку"),
    ).toBeVisible();

    const getsBeforeRetry = getCalls;
    await readingMain
      .getByRole("button", { name: "Попробовать снова" })
      .click();
    await expect(readingMain.getByText("Обрабатываем ссылку...")).toBeVisible();
    await expect(
      page.getByText("Не удалось открыть статью. Попробуй позже."),
    ).toHaveCount(0);

    await expect
      .poll(() => getCalls, { timeout: 8000 })
      .toBeGreaterThan(getsBeforeRetry + 1);

    currentStatus = "ready";
    await expect(
      page.getByRole("heading", {
        level: 1,
        name: "Ready after failed retry poll",
      }),
    ).toBeVisible({ timeout: 10000 });
    await expect(
      page.getByText("Article became readable after a failed poll."),
    ).toBeVisible();
  });

  test("shows url, original and save date on the reading screen in every status", async ({
    page,
  }) => {
    const email = `e2e-read-meta-${Date.now()}@example.com`;
    const password = "password1";
    const now = new Date();
    const saved = new Date(
      now.getFullYear(),
      now.getMonth(),
      now.getDate() - 3,
      10,
      30,
      0,
    );
    const pad = (value: number) => String(value).padStart(2, "0");
    const exact = `${pad(saved.getDate())}.${pad(saved.getMonth() + 1)}.${saved.getFullYear()}, ${pad(saved.getHours())}:${pad(saved.getMinutes())}`;
    const createdAt = saved.toISOString();
    const cards = [
      {
        id: "550e8400-e29b-41d4-a716-446655440081",
        url: "https://example.com/read-meta-ready",
        status: "ready",
        title: "Ready reading meta",
        domain: "example.com",
        content_html: "<p>Ready reading body.</p>",
        created_at: createdAt,
      },
      {
        id: "550e8400-e29b-41d4-a716-446655440082",
        url: "https://example.com/read-meta-processing",
        status: "processing",
        created_at: createdAt,
      },
      {
        id: "550e8400-e29b-41d4-a716-446655440083",
        url: "https://example.com/read-meta-error",
        status: "error",
        created_at: createdAt,
      },
    ] as const;

    await registerAndLogin(page, { email, password });
    await page.route(listLinksRoute, async (route) => {
      const url = new URL(route.request().url());
      if (route.request().method() === "GET" && url.pathname === "/api/links") {
        await route.fulfill({
          status: 200,
          contentType: "application/json",
          body: listPageFromRequest(
            route.request().url(),
            [...cards],
            cards.length,
          ),
        });
        return;
      }
      await route.continue();
    });
    await page.route("**/api/links/*", async (route) => {
      const url = new URL(route.request().url());
      const id = url.pathname.split("/").pop() ?? "";
      const card = cards.find((item) => item.id === id);
      if (!card) {
        await route.fulfill({
          status: 404,
          contentType: "application/json",
          body: JSON.stringify({
            error: { code: "not_found", message: "link not found" },
          }),
        });
        return;
      }
      await route.fulfill({
        status: 200,
        contentType: "application/json",
        body: JSON.stringify(card),
      });
    });

    await page.goto("/links");
    for (const card of cards) {
      await page.goto(`/links/${card.id}`);
      const readingMain = page.getByRole("main");
      await expect(
        readingMain.getByText(card.url, { exact: true }),
      ).toBeVisible();
      const original = readingMain.getByRole("link", {
        name: "Открыть оригинал",
        exact: true,
      });
      await expect(original).toBeVisible();
      await expect(original).toHaveAttribute("href", card.url);
      await expect(original).toHaveAttribute("target", "_blank");
      const relative = readingMain.locator("time").filter({
        hasText: "3 дня назад",
      });
      await expect(relative).toBeVisible();
      await relative.hover();
      await expect(relative).toHaveAttribute("title", exact);

      const popupPromise = page.context().waitForEvent("page");
      await original.click();
      const popup = await popupPromise;
      await expect(popup).toHaveURL(card.url);
      await popup.close();
      await expect(page).toHaveURL(`/links/${card.id}`);
      await expect(
        readingMain.getByText(card.url, { exact: true }),
      ).toBeVisible();
    }
  });

  test("shows view counts on the list and reading screen", async ({ page }) => {
    const email = `e2e-views-${Date.now()}@example.com`;
    const password = "password1";
    const card = {
      id: "550e8400-e29b-41d4-a716-446655440091",
      url: "https://example.com/view-count-ready",
      status: "ready",
      title: "Viewed article",
      domain: "example.com",
      content_html: "<p>Viewed body.</p>",
      created_at: "2026-12-22T12:00:00.000Z",
      view_count: 2,
    };
    let viewCalls = 0;

    await registerAndLogin(page, { email, password });
    await page.route(listLinksRoute, async (route) => {
      const url = new URL(route.request().url());
      if (route.request().method() === "GET" && url.pathname === "/api/links") {
        await route.fulfill({
          status: 200,
          contentType: "application/json",
          body: listPageBody([{ ...card, view_count: card.view_count }]),
        });
        return;
      }
      await route.continue();
    });
    await page.route(`**/api/links/${card.id}`, async (route) => {
      const snapshot = { ...card, view_count: card.view_count };
      await route.fulfill({
        status: 200,
        contentType: "application/json",
        body: JSON.stringify(snapshot),
      });
    });
    await page.route(`**/api/links/${card.id}/view`, async (route) => {
      viewCalls += 1;
      card.view_count += 1;
      await route.fulfill({
        status: 200,
        contentType: "application/json",
        body: JSON.stringify({
          id: card.id,
          url: card.url,
          status: card.status,
          title: card.title,
          domain: card.domain,
          created_at: card.created_at,
          view_count: card.view_count,
        }),
      });
    });

    await page.goto("/links");
    await expect(page.getByText("Просмотрено: 2")).toBeVisible();
    await page.getByRole("link", { name: /Viewed article/ }).click();
    await expect(page).toHaveURL(`/links/${card.id}`);
    await expect(
      page.getByRole("main").getByText("Просмотрено: 3"),
    ).toBeVisible();
    await expect.poll(() => viewCalls).toBe(1);

    await page.getByRole("link", { name: "К списку" }).click();
    await expect(page).toHaveURL("/links");
    await expect(
      page
        .getByRole("link", { name: /Viewed article/ })
        .getByText("Просмотрено: 3"),
    ).toBeVisible();
  });

  test("keeps the incremented view count if POST finishes before GET", async ({
    page,
  }) => {
    const email = `e2e-view-race-${Date.now()}@example.com`;
    const password = "password1";
    const card = {
      id: "550e8400-e29b-41d4-a716-446655440094",
      url: "https://example.com/view-count-race",
      status: "ready",
      title: "Race article",
      domain: "example.com",
      content_html: "<p>Race body.</p>",
      created_at: "2026-12-22T12:00:00.000Z",
      view_count: 2,
    };
    let viewCalls = 0;
    let releaseGet: (() => void) | undefined;
    const getHold = new Promise<void>((resolve) => {
      releaseGet = resolve;
    });

    await registerAndLogin(page, { email, password });
    await page.route(`**/api/links/${card.id}`, async (route) => {
      const snapshot = { ...card, view_count: card.view_count };
      await getHold;
      await route.fulfill({
        status: 200,
        contentType: "application/json",
        body: JSON.stringify(snapshot),
      });
    });
    await page.route(`**/api/links/${card.id}/view`, async (route) => {
      viewCalls += 1;
      card.view_count += 1;
      await route.fulfill({
        status: 200,
        contentType: "application/json",
        body: JSON.stringify({
          id: card.id,
          url: card.url,
          status: card.status,
          title: card.title,
          domain: card.domain,
          created_at: card.created_at,
          view_count: card.view_count,
        }),
      });
      releaseGet?.();
    });

    await page.goto(`/links/${card.id}`);
    await expect(
      page.getByRole("main").getByText("Просмотрено: 3"),
    ).toBeVisible();
    await expect.poll(() => viewCalls).toBe(1);
  });

  test("does not count processing polls as extra views", async ({ page }) => {
    const email = `e2e-view-poll-${Date.now()}@example.com`;
    const password = "password1";
    const card = {
      id: "550e8400-e29b-41d4-a716-446655440092",
      url: "https://example.com/view-count-processing",
      status: "processing",
      created_at: "2026-12-22T12:00:00.000Z",
      view_count: 0,
    };
    let viewCalls = 0;
    let getCalls = 0;

    await registerAndLogin(page, { email, password });
    await page.route(`**/api/links/${card.id}`, async (route) => {
      getCalls += 1;
      const snapshot = { ...card, view_count: card.view_count };
      await route.fulfill({
        status: 200,
        contentType: "application/json",
        body: JSON.stringify(snapshot),
      });
    });
    await page.route(`**/api/links/${card.id}/view`, async (route) => {
      viewCalls += 1;
      card.view_count += 1;
      await route.fulfill({
        status: 200,
        contentType: "application/json",
        body: JSON.stringify({
          id: card.id,
          url: card.url,
          status: card.status,
          created_at: card.created_at,
          view_count: card.view_count,
        }),
      });
    });

    await page.goto(`/links/${card.id}`);
    await expect(page.getByText("Обрабатываем ссылку...")).toBeVisible();
    await expect(page.getByText("Просмотрено: 1")).toBeVisible();
    await expect.poll(() => getCalls, { timeout: 8000 }).toBeGreaterThan(1);
    await expect.poll(() => viewCalls).toBe(1);
    await expect(page.getByText("Просмотрено: 1")).toBeVisible();
  });

  test("does not post another view after retry on reading", async ({
    page,
  }) => {
    const email = `e2e-view-retry-${Date.now()}@example.com`;
    const password = "password1";
    const card = {
      id: "550e8400-e29b-41d4-a716-446655440093",
      url: "https://example.com/view-count-retry",
      status: "error",
      created_at: "2026-12-22T12:00:00.000Z",
      view_count: 1,
    };
    let currentStatus = "error";
    let viewCalls = 0;

    await registerAndLogin(page, { email, password });
    await page.route(`**/api/links/${card.id}`, async (route) => {
      await route.fulfill({
        status: 200,
        contentType: "application/json",
        body: JSON.stringify({
          ...card,
          status: currentStatus,
          view_count: card.view_count,
        }),
      });
    });
    await page.route(`**/api/links/${card.id}/retry`, async (route) => {
      currentStatus = "processing";
      await route.fulfill({
        status: 200,
        contentType: "application/json",
        body: JSON.stringify({
          id: card.id,
          url: card.url,
          status: "processing",
          created_at: card.created_at,
          view_count: card.view_count,
        }),
      });
    });
    await page.route(`**/api/links/${card.id}/view`, async (route) => {
      viewCalls += 1;
      card.view_count += 1;
      await route.fulfill({
        status: 200,
        contentType: "application/json",
        body: JSON.stringify({
          id: card.id,
          url: card.url,
          status: currentStatus,
          created_at: card.created_at,
          view_count: card.view_count,
        }),
      });
    });

    await page.goto(`/links/${card.id}`);
    const readingMain = page.getByRole("main");
    await expect(
      readingMain.getByText("Не удалось обработать ссылку"),
    ).toBeVisible();
    await expect(readingMain.getByText("Просмотрено: 2")).toBeVisible();
    await expect.poll(() => viewCalls).toBe(1);

    await readingMain
      .getByRole("button", { name: "Попробовать снова" })
      .click();
    await expect(readingMain.getByText("Обрабатываем ссылку...")).toBeVisible();
    await expect(readingMain.getByText("Просмотрено: 2")).toBeVisible();
    await expect.poll(() => viewCalls).toBe(1);
  });

  test("shows reading time on ready cards and hides it for processing and error", async ({
    page,
  }) => {
    const email = `e2e-reading-time-${Date.now()}@example.com`;
    const password = "password1";
    const readyCard = {
      id: "550e8400-e29b-41d4-a716-446655440091",
      url: "https://example.com/reading-time-ready",
      status: "ready",
      title: "Ready reading time",
      domain: "example.com",
      content_html: "<p>Ready reading time body.</p>",
      created_at: "2026-12-22T12:00:00.000Z",
      reading_minutes: 4,
    };
    const shortCard = {
      id: "550e8400-e29b-41d4-a716-446655440092",
      url: "https://example.com/reading-time-short",
      status: "ready",
      title: "Short reading time",
      domain: "example.com",
      content_html: "<p>Short article.</p>",
      created_at: "2026-12-22T12:00:00.000Z",
      reading_minutes: 1,
    };
    const processingCard = {
      id: "550e8400-e29b-41d4-a716-446655440093",
      url: "https://example.com/reading-time-processing",
      status: "processing",
      created_at: "2026-12-22T12:00:00.000Z",
    };
    const errorCard = {
      id: "550e8400-e29b-41d4-a716-446655440094",
      url: "https://example.com/reading-time-error",
      status: "error",
      created_at: "2026-12-22T12:00:00.000Z",
    };
    const cards = [readyCard, shortCard, processingCard, errorCard];

    await registerAndLogin(page, { email, password });
    await page.route(listLinksRoute, async (route) => {
      const url = new URL(route.request().url());
      if (route.request().method() === "GET" && url.pathname === "/api/links") {
        await route.fulfill({
          status: 200,
          contentType: "application/json",
          body: listPageFromRequest(route.request().url(), cards, cards.length),
        });
        return;
      }
      await route.continue();
    });
    await page.route("**/api/links/*", async (route) => {
      const url = new URL(route.request().url());
      const id = url.pathname.split("/").pop() ?? "";
      const card = cards.find((item) => item.id === id);
      if (!card) {
        await route.fulfill({
          status: 404,
          contentType: "application/json",
          body: JSON.stringify({
            error: { code: "not_found", message: "link not found" },
          }),
        });
        return;
      }
      await route.fulfill({
        status: 200,
        contentType: "application/json",
        body: JSON.stringify(card),
      });
    });

    await page.goto("/links");
    const readyItem = page.getByRole("listitem").filter({
      hasText: readyCard.title,
    });
    await expect(readyItem.getByText("4 мин")).toBeVisible();
    const shortItem = page.getByRole("listitem").filter({
      hasText: shortCard.title,
    });
    await expect(shortItem.getByText("1 мин")).toBeVisible();
    const processingItem = page.getByRole("listitem").filter({
      hasText: processingCard.url,
    });
    await expect(processingItem.getByText("мин")).toHaveCount(0);
    const errorItem = page.getByRole("listitem").filter({
      hasText: errorCard.url,
    });
    await expect(errorItem.getByText("мин")).toHaveCount(0);

    await page.goto(`/links/${readyCard.id}`);
    await expect(page.getByRole("main").getByText("4 мин")).toBeVisible();

    await page.goto(`/links/${shortCard.id}`);
    await expect(page.getByRole("main").getByText("1 мин")).toBeVisible();

    await page.goto(`/links/${processingCard.id}`);
    await expect(page.getByRole("main").getByText("мин")).toHaveCount(0);

    await page.goto(`/links/${errorCard.id}`);
    await expect(page.getByRole("main").getByText("мин")).toHaveCount(0);
  });

  test("shows recalculated minutes after a successful retry", async ({
    page,
  }) => {
    const email = `e2e-retry-minutes-${Date.now()}@example.com`;
    const password = "password1";
    const errorCard = {
      id: "550e8400-e29b-41d4-a716-446655440095",
      url: "https://example.com/retry-minutes",
      status: "error",
      created_at: "2026-12-22T12:00:00.000Z",
    };
    let currentStatus = "error";
    let readingMinutes: number | undefined;

    await registerAndLogin(page, { email, password });
    await page.route(listLinksRoute, async (route) => {
      const url = new URL(route.request().url());
      if (route.request().method() === "GET" && url.pathname === "/api/links") {
        await route.fulfill({
          status: 200,
          contentType: "application/json",
          body: listPageFromRequest(
            route.request().url(),
            [
              {
                ...errorCard,
                status: currentStatus,
                title:
                  currentStatus === "ready"
                    ? "Ready after retry minutes"
                    : undefined,
                domain: currentStatus === "ready" ? "example.com" : undefined,
                reading_minutes: readingMinutes,
              },
            ],
            1,
          ),
        });
        return;
      }
      await route.continue();
    });
    await page.route(`**/api/links/${errorCard.id}`, async (route) => {
      await route.fulfill({
        status: 200,
        contentType: "application/json",
        body: JSON.stringify({
          id: errorCard.id,
          url: errorCard.url,
          status: currentStatus,
          title:
            currentStatus === "ready" ? "Ready after retry minutes" : undefined,
          domain: currentStatus === "ready" ? "example.com" : undefined,
          content_html:
            currentStatus === "ready"
              ? "<p>Article became readable after retry.</p>"
              : undefined,
          created_at: errorCard.created_at,
          reading_minutes: readingMinutes,
        }),
      });
    });
    await page.route(`**/api/links/${errorCard.id}/retry`, async (route) => {
      if (route.request().method() !== "POST") {
        await route.continue();
        return;
      }
      currentStatus = "processing";
      readingMinutes = undefined;
      await route.fulfill({
        status: 200,
        contentType: "application/json",
        body: JSON.stringify({
          id: errorCard.id,
          url: errorCard.url,
          status: "processing",
          created_at: errorCard.created_at,
        }),
      });
    });

    await page.goto("/links");
    await page.getByRole("link", { name: errorCard.url }).click();
    await expect(page).toHaveURL(`/links/${errorCard.id}`);
    const readingMain = page.getByRole("main");
    await expect(readingMain.getByText("мин")).toHaveCount(0);

    await readingMain
      .getByRole("button", { name: "Попробовать снова" })
      .click();
    await expect(readingMain.getByText("Обрабатываем ссылку...")).toBeVisible();
    await expect(readingMain.getByText("мин")).toHaveCount(0);

    currentStatus = "ready";
    readingMinutes = 2;
    await expect(
      page.getByRole("heading", {
        level: 1,
        name: "Ready after retry minutes",
      }),
    ).toBeVisible({ timeout: 10000 });
    await expect(readingMain.getByText("2 мин")).toBeVisible();
  });

  test("marks a ready article read, shows the mark in the list and unmarks it", async ({
    page,
  }) => {
    const email = `e2e-read-mark-${Date.now()}@example.com`;
    const password = "password1";
    const card = {
      id: "550e8400-e29b-41d4-a716-446655440101",
      url: "https://example.com/read-mark-ready",
      status: "ready",
      title: "Read mark article",
      domain: "example.com",
      content_html: "<p>Read mark body.</p>",
      created_at: "2026-12-22T12:00:00.000Z",
      view_count: 1,
      read: false,
    };
    let readCalls = 0;

    await registerAndLogin(page, { email, password });
    await page.route(listLinksRoute, async (route) => {
      const url = new URL(route.request().url());
      if (route.request().method() === "GET" && url.pathname === "/api/links") {
        await route.fulfill({
          status: 200,
          contentType: "application/json",
          body: listPageBody([{ ...card }]),
        });
        return;
      }
      await route.continue();
    });
    await page.route(`**/api/links/${card.id}`, async (route) => {
      await route.fulfill({
        status: 200,
        contentType: "application/json",
        body: JSON.stringify({ ...card }),
      });
    });
    await page.route(`**/api/links/${card.id}/view`, async (route) => {
      await route.fulfill({
        status: 200,
        contentType: "application/json",
        body: JSON.stringify({ ...card }),
      });
    });
    await page.route(`**/api/links/${card.id}/read`, async (route) => {
      if (route.request().method() !== "POST") {
        await route.continue();
        return;
      }
      readCalls += 1;
      const payload = route.request().postDataJSON() as { read?: boolean };
      card.read = payload.read === true;
      await route.fulfill({
        status: 200,
        contentType: "application/json",
        body: JSON.stringify({
          id: card.id,
          url: card.url,
          status: card.status,
          title: card.title,
          domain: card.domain,
          created_at: card.created_at,
          view_count: card.view_count,
          read: card.read,
        }),
      });
    });

    await page.goto("/links");
    await expect(
      page.getByRole("link", { name: /Read mark article/ }),
    ).toBeVisible();
    await expect(
      page
        .getByRole("link", { name: /Read mark article/ })
        .getByText("Прочитано"),
    ).toHaveCount(0);

    await page.getByRole("link", { name: /Read mark article/ }).click();
    await expect(page).toHaveURL(`/links/${card.id}`);
    const mark = page.getByRole("checkbox", { name: "Прочитано" });
    await expect(mark).toBeVisible();
    await expect(mark).not.toBeChecked();
    await mark.click();
    await expect(mark).toBeChecked();
    await expect.poll(() => readCalls).toBe(1);

    await page.getByRole("link", { name: "К списку" }).click();
    await expect(page).toHaveURL("/links");
    await expect(
      page
        .getByRole("link", { name: /Read mark article/ })
        .getByText("Прочитано"),
    ).toBeVisible();
    await expect(page.getByRole("list").getByRole("listitem")).toHaveCount(1);

    await page.getByRole("link", { name: /Read mark article/ }).click();
    await expect(
      page.getByRole("checkbox", { name: "Прочитано" }),
    ).toBeChecked();
    await page.getByRole("checkbox", { name: "Прочитано" }).click();
    await expect(
      page.getByRole("checkbox", { name: "Прочитано" }),
    ).not.toBeChecked();
    await expect.poll(() => readCalls).toBe(2);

    await page.getByRole("link", { name: "К списку" }).click();
    await expect(
      page
        .getByRole("link", { name: /Read mark article/ })
        .getByText("Прочитано"),
    ).toHaveCount(0);
    await expect(page.getByRole("list").getByRole("listitem")).toHaveCount(1);
  });

  test("opening, scrolling and waiting do not mark the article read", async ({
    page,
  }) => {
    const email = `e2e-read-auto-${Date.now()}@example.com`;
    const password = "password1";
    const card = {
      id: "550e8400-e29b-41d4-a716-446655440102",
      url: "https://example.com/read-auto-ready",
      status: "ready",
      title: "Auto read article",
      domain: "example.com",
      content_html: `<p>${"Long paragraph. ".repeat(80)}</p>`,
      created_at: "2026-12-22T12:00:00.000Z",
      view_count: 0,
      read: false,
    };
    let readCalls = 0;

    await registerAndLogin(page, { email, password });
    await page.route(listLinksRoute, async (route) => {
      const url = new URL(route.request().url());
      if (route.request().method() === "GET" && url.pathname === "/api/links") {
        await route.fulfill({
          status: 200,
          contentType: "application/json",
          body: listPageBody([{ ...card }]),
        });
        return;
      }
      await route.continue();
    });
    await page.route(`**/api/links/${card.id}`, async (route) => {
      await route.fulfill({
        status: 200,
        contentType: "application/json",
        body: JSON.stringify({ ...card }),
      });
    });
    await page.route(`**/api/links/${card.id}/view`, async (route) => {
      card.view_count += 1;
      await route.fulfill({
        status: 200,
        contentType: "application/json",
        body: JSON.stringify({ ...card }),
      });
    });
    await page.route(`**/api/links/${card.id}/read`, async (route) => {
      readCalls += 1;
      await route.fulfill({
        status: 200,
        contentType: "application/json",
        body: JSON.stringify({ ...card, read: true }),
      });
    });

    await page.goto(`/links/${card.id}`);
    await expect(
      page.getByRole("heading", { level: 1, name: "Auto read article" }),
    ).toBeVisible();
    await expect(
      page.getByRole("checkbox", { name: "Прочитано" }),
    ).not.toBeChecked();
    await page.mouse.wheel(0, 2000);
    await page.waitForTimeout(1500);
    await expect(
      page.getByRole("checkbox", { name: "Прочитано" }),
    ).not.toBeChecked();
    expect(readCalls).toBe(0);

    await page.getByRole("link", { name: "К списку" }).click();
    await expect(
      page
        .getByRole("link", { name: /Auto read article/ })
        .getByText("Прочитано"),
    ).toHaveCount(0);
  });

  test("saves reading font and column width for the next visit in this browser", async ({
    page,
    browser,
  }) => {
    const email = `e2e-reading-prefs-${Date.now()}@example.com`;
    const password = "password1";
    const card = {
      id: "550e8400-e29b-41d4-a716-446655440103",
      url: "https://example.com/reading-prefs-ready",
      status: "ready",
      title: "Reading prefs article",
      domain: "example.com",
      content_html: "<p>Reading prefs body.</p>",
      created_at: "2026-12-22T12:00:00.000Z",
      view_count: 1,
      read: false,
    };
    const apiCalls: string[] = [];

    await registerAndLogin(page, { email, password });
    await page.route(listLinksRoute, async (route) => {
      const url = new URL(route.request().url());
      if (route.request().method() === "GET" && url.pathname === "/api/links") {
        await route.fulfill({
          status: 200,
          contentType: "application/json",
          body: listPageBody([{ ...card }]),
        });
        return;
      }
      await route.continue();
    });
    await page.route(`**/api/links/${card.id}`, async (route) => {
      await route.fulfill({
        status: 200,
        contentType: "application/json",
        body: JSON.stringify({ ...card }),
      });
    });
    await page.route(`**/api/links/${card.id}/view`, async (route) => {
      await route.fulfill({
        status: 200,
        contentType: "application/json",
        body: JSON.stringify({ ...card }),
      });
    });

    page.on("request", (request) => {
      const url = new URL(request.url());
      if (url.pathname.startsWith("/api/")) {
        apiCalls.push(`${request.method()} ${url.pathname}${url.search}`);
      }
    });

    await page.goto(`/links/${card.id}`);
    await expect(
      page.getByRole("heading", { level: 1, name: "Reading prefs article" }),
    ).toBeVisible();
    await expect(
      page.getByRole("button", { name: "Увеличить шрифт" }),
    ).toBeVisible();
    await expect(
      page.getByRole("group", { name: "Ширина колонки" }),
    ).toBeVisible();
    await expect(
      page.getByRole("button", { name: /тема|сепия|межстроч/i }),
    ).toHaveCount(0);

    const readingColumn = page.locator("main").filter({
      has: page.getByRole("heading", {
        level: 1,
        name: "Reading prefs article",
      }),
    });
    const defaultFont = await page
      .locator(".article-body")
      .evaluate((el) => getComputedStyle(el).fontSize);
    const defaultWidth = await readingColumn.evaluate(
      (el) => getComputedStyle(el).maxWidth,
    );

    apiCalls.length = 0;
    await page.getByRole("button", { name: "Увеличить шрифт" }).click();
    await page.getByRole("button", { name: "Широкая" }).click();
    await expect
      .poll(async () =>
        page
          .locator(".article-body")
          .evaluate((el) => getComputedStyle(el).fontSize),
      )
      .not.toBe(defaultFont);
    await expect
      .poll(async () =>
        readingColumn.evaluate((el) => getComputedStyle(el).maxWidth),
      )
      .not.toBe(defaultWidth);

    const largerFont = await page
      .locator(".article-body")
      .evaluate((el) => getComputedStyle(el).fontSize);
    const widerColumn = await readingColumn.evaluate(
      (el) => getComputedStyle(el).maxWidth,
    );
    expect(Number.parseFloat(largerFont)).toBeGreaterThan(
      Number.parseFloat(defaultFont),
    );
    expect(Number.parseFloat(widerColumn)).toBeGreaterThan(
      Number.parseFloat(defaultWidth),
    );

    await page.getByRole("button", { name: "Уменьшить шрифт" }).click();
    await expect
      .poll(async () =>
        page
          .locator(".article-body")
          .evaluate((el) => getComputedStyle(el).fontSize),
      )
      .toBe(defaultFont);
    await page.getByRole("button", { name: "Увеличить шрифт" }).click();
    await expect
      .poll(async () =>
        page
          .locator(".article-body")
          .evaluate((el) => getComputedStyle(el).fontSize),
      )
      .toBe(largerFont);

    const stored = await page.evaluate(() => ({
      font: window.localStorage.getItem("linkbook.reading.font"),
      width: window.localStorage.getItem("linkbook.reading.width"),
      keys: Object.keys(window.localStorage),
    }));
    expect(stored.font).toBeTruthy();
    expect(stored.width).toBe("wide");
    expect(
      stored.keys.some((key) => key.toLowerCase().includes("session")),
    ).toBe(false);
    expect(
      apiCalls.filter(
        (call) =>
          call.includes("font") ||
          call.includes("width") ||
          call.includes("reading") ||
          call.startsWith("PUT ") ||
          call.startsWith("PATCH "),
      ),
    ).toEqual([]);

    await page.getByRole("link", { name: "К списку" }).click();
    await expect(page).toHaveURL("/links");
    await page.getByRole("link", { name: /Reading prefs article/ }).click();
    await expect(page).toHaveURL(`/links/${card.id}`);
    await expect
      .poll(async () =>
        page
          .locator(".article-body")
          .evaluate((el) => getComputedStyle(el).fontSize),
      )
      .toBe(largerFont);
    await expect
      .poll(async () =>
        readingColumn.evaluate((el) => getComputedStyle(el).maxWidth),
      )
      .toBe(widerColumn);

    await page.reload();
    await expect(
      page.getByRole("heading", { level: 1, name: "Reading prefs article" }),
    ).toBeVisible();
    await expect
      .poll(async () =>
        page
          .locator(".article-body")
          .evaluate((el) => getComputedStyle(el).fontSize),
      )
      .toBe(largerFont);
    await expect
      .poll(async () =>
        readingColumn.evaluate((el) => getComputedStyle(el).maxWidth),
      )
      .toBe(widerColumn);

    const other = await browser.newContext();
    const otherPage = await other.newPage();
    await registerAndLogin(otherPage, {
      email: `e2e-reading-prefs-other-${Date.now()}@example.com`,
      password,
    });
    await otherPage.route(listLinksRoute, async (route) => {
      const url = new URL(route.request().url());
      if (route.request().method() === "GET" && url.pathname === "/api/links") {
        await route.fulfill({
          status: 200,
          contentType: "application/json",
          body: listPageBody([{ ...card }]),
        });
        return;
      }
      await route.continue();
    });
    await otherPage.route(`**/api/links/${card.id}`, async (route) => {
      await route.fulfill({
        status: 200,
        contentType: "application/json",
        body: JSON.stringify({ ...card }),
      });
    });
    await otherPage.route(`**/api/links/${card.id}/view`, async (route) => {
      await route.fulfill({
        status: 200,
        contentType: "application/json",
        body: JSON.stringify({ ...card }),
      });
    });
    await otherPage.goto(`/links/${card.id}`);
    await expect(
      otherPage.getByRole("heading", {
        level: 1,
        name: "Reading prefs article",
      }),
    ).toBeVisible();
    await expect
      .poll(async () =>
        otherPage
          .locator(".article-body")
          .evaluate((el) => getComputedStyle(el).fontSize),
      )
      .toBe(defaultFont);
    await other.close();
  });

  test("keeps a ready article readable with default prefs when storage is blocked", async ({
    page,
  }) => {
    const email = `e2e-reading-prefs-blocked-${Date.now()}@example.com`;
    const password = "password1";
    const card = {
      id: "550e8400-e29b-41d4-a716-446655440104",
      url: "https://example.com/reading-prefs-blocked",
      status: "ready",
      title: "Blocked storage article",
      domain: "example.com",
      content_html: "<p>Blocked storage body.</p>",
      created_at: "2026-12-22T12:00:00.000Z",
      view_count: 1,
      read: false,
    };

    await registerAndLogin(page, { email, password });
    await page.addInitScript(() => {
      const originalGet = Storage.prototype.getItem;
      const originalSet = Storage.prototype.setItem;
      Storage.prototype.getItem = function getItem(key: string) {
        if (String(key).startsWith("linkbook.reading")) {
          throw new DOMException("blocked", "SecurityError");
        }
        return originalGet.call(this, key);
      };
      Storage.prototype.setItem = function setItem(key: string, value: string) {
        if (String(key).startsWith("linkbook.reading")) {
          throw new DOMException("blocked", "SecurityError");
        }
        return originalSet.call(this, key, value);
      };
    });
    await page.route(`**/api/links/${card.id}`, async (route) => {
      await route.fulfill({
        status: 200,
        contentType: "application/json",
        body: JSON.stringify({ ...card }),
      });
    });
    await page.route(`**/api/links/${card.id}/view`, async (route) => {
      await route.fulfill({
        status: 200,
        contentType: "application/json",
        body: JSON.stringify({ ...card }),
      });
    });

    await page.goto(`/links/${card.id}`);
    await expect(
      page.getByRole("heading", { level: 1, name: "Blocked storage article" }),
    ).toBeVisible();
    await expect(page.getByText("Blocked storage body.")).toBeVisible();
    await expect(
      page.getByRole("button", { name: "Увеличить шрифт" }),
    ).toBeVisible();
    await expect
      .poll(async () =>
        page
          .locator(".article-body")
          .evaluate((el) => getComputedStyle(el).fontSize),
      )
      .toBe("17px");
  });

  test("does not show reading font and width controls on a processing card", async ({
    page,
  }) => {
    const email = `e2e-reading-prefs-processing-${Date.now()}@example.com`;
    const password = "password1";
    const card = {
      id: "550e8400-e29b-41d4-a716-446655440105",
      url: "https://example.com/reading-prefs-processing",
      status: "processing",
      created_at: "2026-12-22T12:00:00.000Z",
      view_count: 0,
    };

    await registerAndLogin(page, { email, password });
    await page.route(`**/api/links/${card.id}`, async (route) => {
      await route.fulfill({
        status: 200,
        contentType: "application/json",
        body: JSON.stringify({ ...card }),
      });
    });
    await page.route(`**/api/links/${card.id}/view`, async (route) => {
      await route.fulfill({
        status: 200,
        contentType: "application/json",
        body: JSON.stringify({ ...card }),
      });
    });

    await page.goto(`/links/${card.id}`);
    await expect(page.getByText("Обрабатываем ссылку...")).toBeVisible();
    await expect(
      page.getByRole("button", { name: "Увеличить шрифт" }),
    ).toHaveCount(0);
    await expect(
      page.getByRole("group", { name: "Ширина колонки" }),
    ).toHaveCount(0);
  });

  test("filters unread cards across the library and keeps the filter in the url", async ({
    page,
  }) => {
    const email = `e2e-unread-${Date.now()}@example.com`;
    const password = "password1";
    const unreadReady = Array.from({ length: 11 }, (_, index) => {
      const n = 11 - index;
      return {
        id: `550e8400-e29b-41d4-a716-446655450${String(n).padStart(3, "0")}`,
        url: `https://example.com/unread-ready-${n}`,
        status: "ready",
        title: `Unread ready ${n}`,
        domain: "example.com",
        read: false,
      };
    });
    const readReady = {
      id: "550e8400-e29b-41d4-a716-446655451001",
      url: "https://example.com/read-ready",
      status: "ready",
      title: "Read ready card",
      domain: "example.com",
      read: true,
    };
    const unreadError = {
      id: "550e8400-e29b-41d4-a716-446655451002",
      url: "https://example.com/unread-error",
      status: "error",
      read: false,
    };
    const processingCard = {
      id: "550e8400-e29b-41d4-a716-446655451003",
      url: "https://example.com/unread-processing",
      status: "processing",
      read: false,
    };
    const library = [readReady, ...unreadReady, unreadError, processingCard];
    const seenQueries: string[] = [];

    await registerAndLogin(page, { email, password });
    await page.route(listLinksRoute, async (route) => {
      const url = new URL(route.request().url());
      if (route.request().method() === "GET" && url.pathname === "/api/links") {
        seenQueries.push(url.search);
        if (
          url.searchParams.get("unread") === "1" &&
          (url.searchParams.get("status") === "error" ||
            url.searchParams.get("status") === "processing")
        ) {
          await route.fulfill({
            status: 400,
            contentType: "application/json",
            body: JSON.stringify({
              error: {
                code: "invalid_unread",
                message: "unread is invalid",
              },
            }),
          });
          return;
        }
        await route.fulfill({
          status: 200,
          contentType: "application/json",
          body: listPageFromRequest(
            route.request().url(),
            library,
            library.length,
          ),
        });
        return;
      }
      await route.continue();
    });

    await page.goto("/links");
    await expect(
      page.getByRole("heading", { level: 2, name: "Read ready card" }),
    ).toBeVisible();
    await expect(
      page.getByRole("group", { name: "Фильтр по прочтению" }),
    ).toBeVisible();

    await page.getByRole("button", { name: "непрочитанные" }).click();
    await expect(page).toHaveURL("/links?unread=1");
    await expect(
      page.getByRole("heading", { level: 2, name: "Read ready card" }),
    ).toHaveCount(0);
    await expect(
      page.getByRole("heading", { level: 2, name: "Unread ready 11" }),
    ).toBeVisible();
    await expect(page.getByRole("listitem")).toHaveCount(10);

    await page.reload();
    await expect(page).toHaveURL("/links?unread=1");
    await expect(
      page.getByRole("heading", { level: 2, name: "Unread ready 11" }),
    ).toBeVisible();
    await expect(
      page.getByRole("heading", { level: 2, name: "Read ready card" }),
    ).toHaveCount(0);

    await page.getByRole("button", { name: "Вперед" }).click();
    await expect(page).toHaveURL("/links?unread=1&page=2");
    await expect(page.getByRole("listitem")).toHaveCount(3);
    await expect(
      page.getByText("https://example.com/unread-error"),
    ).toBeVisible();

    await page.getByRole("button", { name: "готово" }).click();
    await expect(page).toHaveURL("/links?status=ready&unread=1");
    await page.reload();
    await expect(page).toHaveURL("/links?status=ready&unread=1");
    await expect(page.getByRole("listitem")).toHaveCount(10);
    await expect(
      page.getByRole("heading", { level: 2, name: "Unread ready 11" }),
    ).toBeVisible();
    await expect(
      page.getByRole("heading", { level: 2, name: "Read ready card" }),
    ).toHaveCount(0);

    await page.getByRole("button", { name: "ошибка" }).click();
    await expect(page).toHaveURL("/links?status=error");
    await expect(
      page.getByText("https://example.com/unread-error"),
    ).toBeVisible();
    await expect(
      page.getByRole("button", { name: "непрочитанные" }),
    ).toBeDisabled();

    await page.getByRole("button", { name: "все" }).click();
    await page.getByRole("button", { name: "непрочитанные" }).click();
    await expect(page).toHaveURL("/links?unread=1");
    const pollQueries = seenQueries.filter((query) => query.includes("poll=1"));
    expect(pollQueries.length).toBeGreaterThan(0);
    expect(pollQueries.every((query) => !query.includes("unread="))).toBe(true);
    expect(
      seenQueries.some(
        (query) => query.includes("unread=1") && !query.includes("poll=1"),
      ),
    ).toBe(true);
  });

  test("shows a filter empty state when unread finds nothing", async ({
    page,
  }) => {
    const email = `e2e-unread-empty-${Date.now()}@example.com`;
    const password = "password1";
    const readReady = {
      id: "550e8400-e29b-41d4-a716-446655452001",
      url: "https://example.com/all-read",
      status: "ready",
      title: "All read card",
      domain: "example.com",
      read: true,
    };

    await registerAndLogin(page, { email, password });
    await page.route(listLinksRoute, async (route) => {
      const url = new URL(route.request().url());
      if (route.request().method() === "GET" && url.pathname === "/api/links") {
        await route.fulfill({
          status: 200,
          contentType: "application/json",
          body: listPageFromRequest(route.request().url(), [readReady], 1),
        });
        return;
      }
      await route.continue();
    });

    await page.goto("/links");
    await expect(
      page.getByRole("heading", { level: 2, name: "All read card" }),
    ).toBeVisible();
    await page.getByRole("button", { name: "непрочитанные" }).click();
    await expect(page).toHaveURL("/links?unread=1");
    await expect(page.getByText("По этому фильтру ссылок нет.")).toBeVisible();
    await expect(
      page.getByText(
        "Пока пусто. Сохрани первую ссылку - карточка появится здесь.",
      ),
    ).toHaveCount(0);
  });

  test("shows preparing summary on a readable article and keeps polling", async ({
    page,
  }) => {
    const email = `e2e-summary-pending-${Date.now()}@example.com`;
    const password = "password1";
    const cardId = "550e8400-e29b-41d4-a716-446655440081";
    let summaryReady = false;
    let getCalls = 0;

    await registerAndLogin(page, { email, password });
    await page.route(listLinksRoute, async (route) => {
      const url = new URL(route.request().url());
      if (route.request().method() === "GET" && url.pathname === "/api/links") {
        await route.fulfill({
          status: 200,
          contentType: "application/json",
          body: listPageBody([
            {
              id: cardId,
              url: "https://example.com/summary-pending",
              status: "ready",
              title: "Readable while summary waits",
              domain: "example.com",
              summary_status: summaryReady ? "ready" : "pending",
              summary_text: summaryReady
                ? "Короткий абзац на языке статьи."
                : undefined,
            },
          ]),
        });
        return;
      }
      await route.continue();
    });
    await page.route(`**/api/links/${cardId}`, async (route) => {
      getCalls += 1;
      await route.fulfill({
        status: 200,
        contentType: "application/json",
        body: JSON.stringify({
          id: cardId,
          url: "https://example.com/summary-pending",
          status: "ready",
          title: "Readable while summary waits",
          domain: "example.com",
          content_html: "<p>Article text stays readable.</p>",
          summary_status: summaryReady ? "ready" : "pending",
          summary_text: summaryReady
            ? "Короткий абзац на языке статьи."
            : undefined,
        }),
      });
    });

    await page.goto(`/links/${cardId}`);
    await expect(
      page.getByRole("heading", {
        level: 1,
        name: "Readable while summary waits",
      }),
    ).toBeVisible();
    await expect(page.getByText("Article text stays readable.")).toBeVisible();
    await expect(page.getByText("Саммари готовится...")).toBeVisible();
    await expect(
      page.getByRole("button", { name: "Сгенерировать саммари" }),
    ).toHaveCount(0);
    await expect.poll(() => getCalls, { timeout: 8000 }).toBeGreaterThan(1);

    summaryReady = true;
    await expect(page.getByText("Короткий абзац на языке статьи.")).toBeVisible(
      { timeout: 8000 },
    );
    await expect(page.getByText("Саммари готовится...")).toHaveCount(0);
    await expect(
      page.getByRole("button", { name: "Сгенерировать саммари" }),
    ).toHaveCount(0);
  });

  test("keeps a ready article readable after a summary generation error", async ({
    page,
  }) => {
    const email = `e2e-summary-error-${Date.now()}@example.com`;
    const password = "password1";
    const cardId = "550e8400-e29b-41d4-a716-446655440082";

    await registerAndLogin(page, { email, password });
    await page.route(`**/api/links/${cardId}`, async (route) => {
      await route.fulfill({
        status: 200,
        contentType: "application/json",
        body: JSON.stringify({
          id: cardId,
          url: "https://example.com/summary-error",
          status: "ready",
          title: "Readable after summary error",
          domain: "example.com",
          content_html: "<p>Error does not hide the article.</p>",
          summary_status: "error",
          summary_error_code: "summary_not_configured",
        }),
      });
    });

    await page.goto(`/links/${cardId}`);
    await expect(
      page.getByRole("heading", {
        level: 1,
        name: "Readable after summary error",
      }),
    ).toBeVisible();
    await expect(
      page.getByText("Error does not hide the article."),
    ).toBeVisible();
    await expect(
      page.getByText("Генерация саммари не настроена."),
    ).toBeVisible();
    await expect(
      page.getByRole("button", { name: "Сгенерировать саммари" }),
    ).toBeVisible();
  });

  test("stops summary polling after a generation timeout error", async ({
    page,
  }) => {
    const email = `e2e-summary-timeout-${Date.now()}@example.com`;
    const password = "password1";
    const cardId = "550e8400-e29b-41d4-a716-446655440084";
    let summaryFailed = false;
    let getCalls = 0;

    await registerAndLogin(page, { email, password });
    await page.route(`**/api/links/${cardId}`, async (route) => {
      getCalls += 1;
      await route.fulfill({
        status: 200,
        contentType: "application/json",
        body: JSON.stringify({
          id: cardId,
          url: "https://example.com/summary-timeout",
          status: "ready",
          title: "Readable after summary timeout",
          domain: "example.com",
          content_html: "<p>Timeout does not hide the article.</p>",
          summary_status: summaryFailed ? "error" : "pending",
          summary_error_code: summaryFailed ? "summary_failed" : undefined,
        }),
      });
    });

    await page.goto(`/links/${cardId}`);
    await expect(
      page.getByRole("heading", {
        level: 1,
        name: "Readable after summary timeout",
      }),
    ).toBeVisible();
    await expect(
      page.getByText("Timeout does not hide the article."),
    ).toBeVisible();
    await expect(page.getByText("Саммари готовится...")).toBeVisible();
    await expect.poll(() => getCalls, { timeout: 8000 }).toBeGreaterThan(1);

    summaryFailed = true;
    await expect(
      page.getByText("Не удалось сгенерировать саммари. Попробуй позже."),
    ).toBeVisible({ timeout: 8000 });
    await expect(page.getByText("Саммари готовится...")).toHaveCount(0);
    await expect(
      page.getByText("Timeout does not hide the article."),
    ).toBeVisible();

    const callsAfterError = getCalls;
    await page.waitForTimeout(6000);
    expect(getCalls).toBe(callsAfterError);
    await expect(
      page.getByRole("button", { name: "Сгенерировать саммари" }),
    ).toBeVisible();
  });

  test("hides the summary block on an old ready card without summary", async ({
    page,
  }) => {
    const email = `e2e-summary-none-${Date.now()}@example.com`;
    const password = "password1";
    const cardId = "550e8400-e29b-41d4-a716-446655440083";

    await registerAndLogin(page, { email, password });
    await page.route(`**/api/links/${cardId}`, async (route) => {
      await route.fulfill({
        status: 200,
        contentType: "application/json",
        body: JSON.stringify({
          id: cardId,
          url: "https://example.com/summary-none",
          status: "ready",
          title: "Old ready without summary",
          domain: "example.com",
          content_html: "<p>Old article stays readable.</p>",
          summary_status: "none",
        }),
      });
    });

    await page.goto(`/links/${cardId}`);
    await expect(
      page.getByRole("heading", {
        level: 1,
        name: "Old ready without summary",
      }),
    ).toBeVisible();
    await expect(page.getByText("Old article stays readable.")).toBeVisible();
    await expect(page.getByText("Саммари готовится...")).toHaveCount(0);
    await expect(page.getByText("Генерация саммари не настроена.")).toHaveCount(
      0,
    );
    const generate = page.getByRole("button", {
      name: "Сгенерировать саммари",
    });
    await expect(generate).toBeVisible();
    expect(await generate.evaluate((el) => el.closest("a") !== null)).toBe(
      false,
    );
  });

  test("starts summary generation from an old ready article on reading", async ({
    page,
  }) => {
    const email = `e2e-summary-generate-${Date.now()}@example.com`;
    const password = "password1";
    const cardId = "550e8400-e29b-41d4-a716-446655440086";
    let summaryStatus = "none";
    let postCalls = 0;
    let getCalls = 0;
    let releasePost: (() => void) | undefined;
    const postHeld = new Promise<void>((resolve) => {
      releasePost = resolve;
    });

    await registerAndLogin(page, { email, password });
    await page.route(`**/api/links/${cardId}`, async (route) => {
      if (route.request().method() !== "GET") {
        await route.continue();
        return;
      }
      getCalls += 1;
      await route.fulfill({
        status: 200,
        contentType: "application/json",
        body: JSON.stringify({
          id: cardId,
          url: "https://example.com/summary-generate",
          status: "ready",
          title: "Old ready generate summary",
          domain: "example.com",
          content_html: "<p>Old article stays readable during generate.</p>",
          summary_status: summaryStatus,
          summary_text:
            summaryStatus === "ready"
              ? "Короткий абзац после ручного запуска."
              : undefined,
        }),
      });
    });
    await page.route(`**/api/links/${cardId}/summary`, async (route) => {
      if (route.request().method() !== "POST") {
        await route.continue();
        return;
      }
      postCalls += 1;
      await postHeld;
      summaryStatus = "pending";
      await route.fulfill({
        status: 200,
        contentType: "application/json",
        body: JSON.stringify({
          id: cardId,
          url: "https://example.com/summary-generate",
          status: "ready",
          title: "Old ready generate summary",
          domain: "example.com",
          created_at: "2026-12-28T12:00:00.000Z",
          summary_status: "pending",
        }),
      });
    });

    await page.goto(`/links/${cardId}`);
    const generate = page.getByRole("button", {
      name: "Сгенерировать саммари",
    });
    await expect(generate).toBeVisible();
    await generate.click();
    await expect(generate).toBeDisabled();
    releasePost?.();
    await expect(page.getByText("Саммари готовится...")).toBeVisible();
    await expect(generate).toHaveCount(0);
    await expect(
      page.getByText("Old article stays readable during generate."),
    ).toBeVisible();
    expect(postCalls).toBe(1);
    await expect.poll(() => getCalls, { timeout: 8000 }).toBeGreaterThan(1);

    summaryStatus = "ready";
    await expect(
      page.getByText("Короткий абзац после ручного запуска."),
    ).toBeVisible({ timeout: 8000 });
    await expect(page.getByText("Саммари готовится...")).toHaveCount(0);
    await expect(generate).toHaveCount(0);
  });

  test("retries summary generation after an error and keeps the article readable", async ({
    page,
  }) => {
    const email = `e2e-summary-generate-retry-${Date.now()}@example.com`;
    const password = "password1";
    const cardId = "550e8400-e29b-41d4-a716-446655440087";
    let summaryStatus = "error";
    let summaryError = "summary_failed";
    let postCalls = 0;

    await registerAndLogin(page, { email, password });
    await page.route(`**/api/links/${cardId}`, async (route) => {
      if (route.request().method() !== "GET") {
        await route.continue();
        return;
      }
      await route.fulfill({
        status: 200,
        contentType: "application/json",
        body: JSON.stringify({
          id: cardId,
          url: "https://example.com/summary-generate-retry",
          status: "ready",
          title: "Retry summary after error",
          domain: "example.com",
          content_html: "<p>Retry keeps the article readable.</p>",
          summary_status: summaryStatus,
          summary_error_code:
            summaryStatus === "error" ? summaryError : undefined,
          summary_text:
            summaryStatus === "ready"
              ? "Абзац после повторного запуска."
              : undefined,
        }),
      });
    });
    await page.route(`**/api/links/${cardId}/summary`, async (route) => {
      if (route.request().method() !== "POST") {
        await route.continue();
        return;
      }
      postCalls += 1;
      summaryStatus = "pending";
      summaryError = "";
      await route.fulfill({
        status: 200,
        contentType: "application/json",
        body: JSON.stringify({
          id: cardId,
          url: "https://example.com/summary-generate-retry",
          status: "ready",
          created_at: "2026-12-28T12:00:00.000Z",
          summary_status: "pending",
        }),
      });
    });

    await page.goto(`/links/${cardId}`);
    await expect(
      page.getByText("Не удалось сгенерировать саммари. Попробуй позже."),
    ).toBeVisible();
    await page.getByRole("button", { name: "Сгенерировать саммари" }).click();
    await expect(page.getByText("Саммари готовится...")).toBeVisible();
    await expect(
      page.getByRole("button", { name: "Сгенерировать саммари" }),
    ).toHaveCount(0);
    expect(postCalls).toBe(1);

    summaryStatus = "error";
    summaryError = "summary_failed";
    await expect(
      page.getByText("Не удалось сгенерировать саммари. Попробуй позже."),
    ).toBeVisible({ timeout: 8000 });
    await expect(
      page.getByText("Retry keeps the article readable."),
    ).toBeVisible();
    await expect(
      page.getByRole("button", { name: "Сгенерировать саммари" }),
    ).toBeVisible();
  });

  test("shows not configured after manual summary start without settings", async ({
    page,
  }) => {
    const email = `e2e-summary-generate-unset-${Date.now()}@example.com`;
    const password = "password1";
    const cardId = "550e8400-e29b-41d4-a716-446655440088";
    let summaryStatus = "none";
    let summaryError = "";

    await registerAndLogin(page, { email, password });
    await page.route(`**/api/links/${cardId}`, async (route) => {
      if (route.request().method() !== "GET") {
        await route.continue();
        return;
      }
      await route.fulfill({
        status: 200,
        contentType: "application/json",
        body: JSON.stringify({
          id: cardId,
          url: "https://example.com/summary-generate-unset",
          status: "ready",
          title: "Generate without summary settings",
          domain: "example.com",
          content_html:
            "<p>Article stays readable without summary settings.</p>",
          summary_status: summaryStatus,
          summary_error_code:
            summaryStatus === "error" ? summaryError : undefined,
        }),
      });
    });
    await page.route(`**/api/links/${cardId}/summary`, async (route) => {
      if (route.request().method() !== "POST") {
        await route.continue();
        return;
      }
      summaryStatus = "pending";
      await route.fulfill({
        status: 200,
        contentType: "application/json",
        body: JSON.stringify({
          id: cardId,
          url: "https://example.com/summary-generate-unset",
          status: "ready",
          created_at: "2026-12-28T12:00:00.000Z",
          summary_status: "pending",
        }),
      });
    });

    await page.goto(`/links/${cardId}`);
    await page.getByRole("button", { name: "Сгенерировать саммари" }).click();
    await expect(page.getByText("Саммари готовится...")).toBeVisible();
    await expect(
      page.getByRole("button", { name: "Сгенерировать саммари" }),
    ).toHaveCount(0);

    summaryStatus = "error";
    summaryError = "summary_not_configured";
    await expect(page.getByText("Генерация саммари не настроена.")).toBeVisible(
      { timeout: 8000 },
    );
    await expect(
      page.getByText("Article stays readable without summary settings."),
    ).toBeVisible();
    await expect(
      page.getByRole("button", { name: "Сгенерировать саммари" }),
    ).toBeVisible();
  });

  test("reveals a ready summary on hover and keyboard focus on a wide list", async ({
    page,
  }) => {
    const email = `e2e-list-summary-hover-${Date.now()}@example.com`;
    const password = "password1";
    const cardId = "550e8400-e29b-41d4-a716-446655440091";
    const summary =
      "Статья объясняет, зачем нужен короткий абзац в списке. Главный вывод: читать можно не открывая текст.";

    await registerAndLogin(page, { email, password });
    await page.route(listLinksRoute, async (route) => {
      const url = new URL(route.request().url());
      if (route.request().method() === "GET" && url.pathname === "/api/links") {
        await route.fulfill({
          status: 200,
          contentType: "application/json",
          body: listPageFromRequest(route.request().url(), [
            {
              id: cardId,
              url: "https://example.com/list-summary-hover",
              status: "ready",
              title: "Hover summary article",
              domain: "example.com",
              summary_status: "ready",
              summary_text: summary,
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
          url: "https://example.com/list-summary-hover",
          status: "ready",
          title: "Hover summary article",
          domain: "example.com",
          content_html: "<p>Full article after list click.</p>",
          summary_status: "ready",
          summary_text: summary,
        }),
      });
    });

    for (const width of [1440, 768]) {
      await page.setViewportSize({ width, height: 900 });
      await page.goto("/links");
      const card = page.getByRole("article").filter({
        hasText: "Hover summary article",
      });
      await expect(card).toBeVisible();
      await expect(page.getByText(summary)).toBeHidden();

      await card.hover();
      await expect(page.getByText(summary)).toBeVisible();

      await page.mouse.move(0, 0);
      await expect(page.getByText(summary)).toBeHidden();

      await card.getByRole("link", { name: /Hover summary article/ }).focus();
      await expect(page.getByText(summary)).toBeVisible();
      await expect(
        card.getByRole("button", { name: "Сгенерировать саммари" }),
      ).toHaveCount(0);
    }

    await page.setViewportSize({ width: 1440, height: 900 });
    await page.goto("/links");
    await page
      .getByRole("heading", { level: 2, name: "Hover summary article" })
      .click();
    await expect(page).toHaveURL(`/links/${cardId}`);
    await expect(
      page.getByText("Full article after list click."),
    ).toBeVisible();
  });

  test("hides list summary on a narrow screen and keeps it on reading", async ({
    page,
  }) => {
    const email = `e2e-list-summary-narrow-${Date.now()}@example.com`;
    const password = "password1";
    const readyId = "550e8400-e29b-41d4-a716-446655440092";
    const pendingId = "550e8400-e29b-41d4-a716-446655440192";
    const errorId = "550e8400-e29b-41d4-a716-446655440292";
    const summary = "Узкий список не показывает этот абзац.";
    const cards = [
      {
        id: readyId,
        url: "https://example.com/list-summary-narrow",
        status: "ready",
        title: "Narrow summary article",
        domain: "example.com",
        summary_status: "ready",
        summary_text: summary,
        content_html: "<p>Reading still shows the summary.</p>",
      },
      {
        id: pendingId,
        url: "https://example.com/list-summary-narrow-pending",
        status: "ready",
        title: "Narrow pending summary",
        domain: "example.com",
        summary_status: "pending",
        content_html: "<p>Reading still shows preparing summary.</p>",
      },
      {
        id: errorId,
        url: "https://example.com/list-summary-narrow-error",
        status: "ready",
        title: "Narrow error summary",
        domain: "example.com",
        summary_status: "error",
        summary_error_code: "summary_not_configured",
        content_html: "<p>Reading still shows the summary error.</p>",
      },
    ];

    await registerAndLogin(page, { email, password });
    await page.route(listLinksRoute, async (route) => {
      const url = new URL(route.request().url());
      if (route.request().method() === "GET" && url.pathname === "/api/links") {
        await route.fulfill({
          status: 200,
          contentType: "application/json",
          body: listPageFromRequest(
            route.request().url(),
            cards.map((card) => ({
              id: card.id,
              url: card.url,
              status: card.status,
              title: card.title,
              domain: card.domain,
              summary_status: card.summary_status,
              summary_text: card.summary_text,
              summary_error_code: card.summary_error_code,
            })),
          ),
        });
        return;
      }
      await route.continue();
    });
    for (const card of cards) {
      await page.route(`**/api/links/${card.id}`, async (route) => {
        await route.fulfill({
          status: 200,
          contentType: "application/json",
          body: JSON.stringify(card),
        });
      });
    }

    await page.setViewportSize({ width: 375, height: 812 });
    await page.goto("/links");

    const readyCard = page.getByRole("article").filter({
      hasText: "Narrow summary article",
    });
    await expect(readyCard).toBeVisible();
    await readyCard.hover();
    await expect(page.getByText(summary)).toBeHidden();

    const pendingCard = page.getByRole("article").filter({
      hasText: "Narrow pending summary",
    });
    await expect(pendingCard).toBeVisible();
    await pendingCard.hover();
    await expect(page.getByText("Саммари готовится...")).toBeHidden();

    const errorCard = page.getByRole("article").filter({
      hasText: "Narrow error summary",
    });
    await expect(errorCard).toBeVisible();
    await errorCard.hover();
    await expect(
      page.getByText("Генерация саммари не настроена."),
    ).toBeHidden();

    await page
      .getByRole("heading", { level: 2, name: "Narrow summary article" })
      .click();
    await expect(page).toHaveURL(`/links/${readyId}`);
    await expect(readingArticle(page).getByText(summary)).toBeVisible();
    await expect(
      page.getByText("Reading still shows the summary."),
    ).toBeVisible();

    await page.goto("/links");
    await page
      .getByRole("heading", { level: 2, name: "Narrow pending summary" })
      .click();
    await expect(page).toHaveURL(`/links/${pendingId}`);
    await expect(
      readingArticle(page).getByText("Саммари готовится..."),
    ).toBeVisible();
    await expect(
      page.getByText("Reading still shows preparing summary."),
    ).toBeVisible();

    await page.goto("/links");
    await page
      .getByRole("heading", { level: 2, name: "Narrow error summary" })
      .click();
    await expect(page).toHaveURL(`/links/${errorId}`);
    await expect(
      readingArticle(page).getByText("Генерация саммари не настроена."),
    ).toBeVisible();
    await expect(
      page.getByText("Reading still shows the summary error."),
    ).toBeVisible();
  });

  test("shows preparing summary on list hover, then the ready paragraph", async ({
    page,
  }) => {
    const email = `e2e-list-summary-pending-${Date.now()}@example.com`;
    const password = "password1";
    const cardId = "550e8400-e29b-41d4-a716-446655440093";
    const summary = "Готовый абзац после подготовки в списке.";
    let summaryReady = false;
    const seenQueries: string[] = [];

    await registerAndLogin(page, { email, password });
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.route(listLinksRoute, async (route) => {
      const url = new URL(route.request().url());
      if (route.request().method() === "GET" && url.pathname === "/api/links") {
        seenQueries.push(url.search);
        await route.fulfill({
          status: 200,
          contentType: "application/json",
          body: listPageFromRequest(route.request().url(), [
            {
              id: cardId,
              url: "https://example.com/list-summary-pending",
              status: "ready",
              title: "Pending list summary",
              domain: "example.com",
              summary_status: summaryReady ? "ready" : "pending",
              summary_text: summaryReady ? summary : undefined,
            },
          ]),
        });
        return;
      }
      await route.continue();
    });

    await page.goto("/links");
    const card = page.getByRole("article").filter({
      hasText: "Pending list summary",
    });
    await card.hover();
    await expect(page.getByText("Саммари готовится...")).toBeVisible();
    await expect(
      card.getByRole("button", { name: "Сгенерировать саммари" }),
    ).toHaveCount(0);

    await page.mouse.move(0, 0);
    await expect(page.getByText("Саммари готовится...")).toBeHidden();
    await card.getByRole("link", { name: /Pending list summary/ }).focus();
    await expect(page.getByText("Саммари готовится...")).toBeVisible();

    await expect
      .poll(
        () =>
          seenQueries.filter((query) =>
            query.includes("summary_status=pending"),
          ).length,
        { timeout: 8000 },
      )
      .toBeGreaterThan(1);

    summaryReady = true;
    await card.hover();
    await expect(page.getByText(summary)).toBeVisible({ timeout: 8000 });
    await expect(page.getByText("Саммари готовится...")).toHaveCount(0);
  });

  test("shows a generation error on list hover and keeps reading available", async ({
    page,
  }) => {
    const email = `e2e-list-summary-error-${Date.now()}@example.com`;
    const password = "password1";
    const cardId = "550e8400-e29b-41d4-a716-446655440094";

    await registerAndLogin(page, { email, password });
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.route(listLinksRoute, async (route) => {
      const url = new URL(route.request().url());
      if (route.request().method() === "GET" && url.pathname === "/api/links") {
        await route.fulfill({
          status: 200,
          contentType: "application/json",
          body: listPageFromRequest(route.request().url(), [
            {
              id: cardId,
              url: "https://example.com/list-summary-error",
              status: "ready",
              title: "Failed list summary",
              domain: "example.com",
              summary_status: "error",
              summary_error_code: "summary_not_configured",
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
          url: "https://example.com/list-summary-error",
          status: "ready",
          title: "Failed list summary",
          domain: "example.com",
          content_html: "<p>List error does not hide the article.</p>",
          summary_status: "error",
          summary_error_code: "summary_not_configured",
        }),
      });
    });

    await page.goto("/links");
    const card = page.getByRole("article").filter({
      hasText: "Failed list summary",
    });
    await expect(card).toBeVisible();
    await card.hover();
    await expect(
      page.getByText("Генерация саммари не настроена."),
    ).toBeVisible();
    await expect(
      card.getByRole("button", { name: "Сгенерировать саммари" }),
    ).toBeVisible();

    await page.mouse.move(0, 0);
    await expect(
      page.getByText("Генерация саммари не настроена."),
    ).toBeHidden();
    await card.getByRole("link", { name: /Failed list summary/ }).focus();
    await expect(
      page.getByText("Генерация саммари не настроена."),
    ).toBeVisible();

    await page
      .getByRole("heading", { level: 2, name: "Failed list summary" })
      .click();
    await expect(page).toHaveURL(`/links/${cardId}`);
    await expect(
      page.getByText("List error does not hide the article."),
    ).toBeVisible();
    await expect(
      readingArticle(page).getByText("Генерация саммари не настроена."),
    ).toBeVisible();
  });

  test("does not reveal a ready paragraph on an old card without summary", async ({
    page,
  }) => {
    const email = `e2e-list-summary-none-${Date.now()}@example.com`;
    const password = "password1";
    const cardId = "550e8400-e29b-41d4-a716-446655440095";
    const leftover = "Старый абзац не должен появиться в списке.";

    await registerAndLogin(page, { email, password });
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.route(listLinksRoute, async (route) => {
      const url = new URL(route.request().url());
      if (route.request().method() === "GET" && url.pathname === "/api/links") {
        await route.fulfill({
          status: 200,
          contentType: "application/json",
          body: listPageFromRequest(route.request().url(), [
            {
              id: cardId,
              url: "https://example.com/list-summary-none",
              status: "ready",
              title: "Old list card without summary",
              domain: "example.com",
              summary_status: "none",
              summary_text: leftover,
            },
          ]),
        });
        return;
      }
      await route.continue();
    });

    await page.goto("/links");
    const card = page.getByRole("article").filter({
      hasText: "Old list card without summary",
    });
    await card.hover();
    await expect(page.getByText(leftover)).toHaveCount(0);
    await expect(page.getByText("Саммари готовится...")).toHaveCount(0);
    const generate = card.getByRole("button", {
      name: "Сгенерировать саммари",
    });
    await expect(generate).toBeVisible();
    expect(await generate.evaluate((el) => el.closest("a") !== null)).toBe(
      false,
    );
  });

  test("keeps polling pending summaries hidden by page or filter", async ({
    page,
  }) => {
    const email = `e2e-list-summary-poll-${Date.now()}@example.com`;
    const password = "password1";
    const pendingCard = {
      id: "550e8400-e29b-41d4-a716-446655440096",
      url: "https://example.com/list-summary-offpage",
      status: "ready",
      title: "Pending off page",
      domain: "example.com",
      summary_status: "pending",
    };
    const olderReady = Array.from({ length: 10 }, (_, index) => ({
      id: `550e8400-e29b-41d4-a716-44665544${String(1100 + index).padStart(4, "0")}`,
      url: `https://example.com/list-summary-old-${index + 1}`,
      status: "ready",
      title: `Older ready ${index + 1}`,
      domain: "example.com",
      summary_status: "none",
    }));
    const errorCard = {
      id: "550e8400-e29b-41d4-a716-446655440097",
      url: "https://example.com/list-summary-filter-error",
      status: "error",
      summary_status: "none",
    };
    let current: Array<Record<string, unknown>> = [pendingCard, ...olderReady];
    const seenQueries: string[] = [];

    await registerAndLogin(page, { email, password });
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.route(listLinksRoute, async (route) => {
      const url = new URL(route.request().url());
      if (route.request().method() === "GET" && url.pathname === "/api/links") {
        seenQueries.push(url.search);
        await route.fulfill({
          status: 200,
          contentType: "application/json",
          body: listPageFromRequest(
            route.request().url(),
            current,
            current.length,
          ),
        });
        return;
      }
      await route.continue();
    });

    await page.goto("/links?page=2");
    await expect(
      page.getByRole("heading", { level: 2, name: "Older ready 10" }),
    ).toBeVisible();
    await expect(page.getByText("Pending off page")).toHaveCount(0);
    const pendingPollsOnPageTwo = seenQueries.filter((query) =>
      query.includes("summary_status=pending"),
    ).length;
    await expect
      .poll(
        () =>
          seenQueries.filter((query) =>
            query.includes("summary_status=pending"),
          ).length,
        { timeout: 8000 },
      )
      .toBeGreaterThan(pendingPollsOnPageTwo);

    current = [
      {
        ...pendingCard,
        summary_status: "ready",
        summary_text: "Абзац после опроса со второй страницы.",
      },
      ...olderReady,
    ];
    await page.goto("/links");
    const readyCard = page.getByRole("article").filter({
      hasText: "Pending off page",
    });
    await readyCard.hover();
    await expect(
      page.getByText("Абзац после опроса со второй страницы."),
    ).toBeVisible({ timeout: 8000 });

    current = [
      { ...pendingCard, summary_status: "pending" },
      errorCard,
      ...olderReady,
    ];
    await page.goto("/links?status=error");
    await expect(
      page.getByText("https://example.com/list-summary-filter-error"),
    ).toBeVisible();
    await expect(page.getByText("Pending off page")).toHaveCount(0);
    const pendingPollsOnErrorFilter = seenQueries.filter((query) =>
      query.includes("summary_status=pending"),
    ).length;
    await expect
      .poll(
        () =>
          seenQueries.filter((query) =>
            query.includes("summary_status=pending"),
          ).length,
        { timeout: 8000 },
      )
      .toBeGreaterThan(pendingPollsOnErrorFilter);
    expect(
      seenQueries
        .filter((query) => isPendingSummaryPollQuery(query))
        .every((query) => {
          const params = listQuery(query);
          return !params.has("status") && !params.has("unread");
        }),
    ).toBe(true);
  });

  test("starts summary generation from an old ready card in the list", async ({
    page,
  }) => {
    const email = `e2e-list-summary-generate-${Date.now()}@example.com`;
    const password = "password1";
    const cardId = "550e8400-e29b-41d4-a716-446655440098";
    const summary = "Короткий абзац после запуска из списка.";
    let summaryStatus = "none";
    let postCalls = 0;
    let releasePost: (() => void) | undefined;
    const postHeld = new Promise<void>((resolve) => {
      releasePost = resolve;
    });
    const seenQueries: string[] = [];

    await registerAndLogin(page, { email, password });
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.route(listLinksRoute, async (route) => {
      const url = new URL(route.request().url());
      if (route.request().method() === "GET" && url.pathname === "/api/links") {
        seenQueries.push(url.search);
        await route.fulfill({
          status: 200,
          contentType: "application/json",
          body: listPageFromRequest(route.request().url(), [
            {
              id: cardId,
              url: "https://example.com/list-summary-generate",
              status: "ready",
              title: "Old list generate summary",
              domain: "example.com",
              summary_status: summaryStatus,
              summary_text: summaryStatus === "ready" ? summary : undefined,
            },
          ]),
        });
        return;
      }
      await route.continue();
    });
    await page.route(`**/api/links/${cardId}/summary`, async (route) => {
      if (route.request().method() !== "POST") {
        await route.continue();
        return;
      }
      postCalls += 1;
      await postHeld;
      summaryStatus = "pending";
      await route.fulfill({
        status: 200,
        contentType: "application/json",
        body: JSON.stringify({
          id: cardId,
          url: "https://example.com/list-summary-generate",
          status: "ready",
          title: "Old list generate summary",
          domain: "example.com",
          created_at: "2026-12-28T12:00:00.000Z",
          summary_status: "pending",
        }),
      });
    });
    await page.route(`**/api/links/${cardId}`, async (route) => {
      if (route.request().method() !== "GET") {
        await route.continue();
        return;
      }
      await route.fulfill({
        status: 200,
        contentType: "application/json",
        body: JSON.stringify({
          id: cardId,
          url: "https://example.com/list-summary-generate",
          status: "ready",
          title: "Old list generate summary",
          domain: "example.com",
          content_html: "<p>List generate keeps the article readable.</p>",
          summary_status: summaryStatus,
          summary_text: summaryStatus === "ready" ? summary : undefined,
        }),
      });
    });

    await page.goto("/links");
    const card = page.getByRole("article").filter({
      hasText: "Old list generate summary",
    });
    const generate = card.getByRole("button", {
      name: "Сгенерировать саммари",
    });
    await expect(generate).toBeVisible();
    expect(await generate.evaluate((el) => el.closest("a") !== null)).toBe(
      false,
    );

    await generate.click();
    await expect(generate).toBeDisabled();
    releasePost?.();
    await expect(generate).toHaveCount(0);
    expect(postCalls).toBe(1);

    await card.hover();
    await expect(page.getByText("Саммари готовится...")).toBeVisible();
    await expect
      .poll(
        () =>
          seenQueries.filter((query) =>
            query.includes("summary_status=pending"),
          ).length,
        { timeout: 8000 },
      )
      .toBeGreaterThan(1);

    summaryStatus = "ready";
    await card.hover();
    await expect(page.getByText(summary)).toBeVisible({ timeout: 8000 });
    await expect(page.getByText("Саммари готовится...")).toHaveCount(0);
    await expect(generate).toHaveCount(0);

    await page
      .getByRole("heading", { level: 2, name: "Old list generate summary" })
      .click();
    await expect(page).toHaveURL(`/links/${cardId}`);
    await expect(
      page.getByText("List generate keeps the article readable."),
    ).toBeVisible();
    await expect(readingArticle(page).getByText(summary)).toBeVisible();
  });

  test("retries list summary generation after an error", async ({ page }) => {
    const email = `e2e-list-summary-generate-retry-${Date.now()}@example.com`;
    const password = "password1";
    const cardId = "550e8400-e29b-41d4-a716-446655440099";
    let summaryStatus = "error";
    let summaryError = "summary_failed";
    let postCalls = 0;

    await registerAndLogin(page, { email, password });
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.route(listLinksRoute, async (route) => {
      const url = new URL(route.request().url());
      if (route.request().method() === "GET" && url.pathname === "/api/links") {
        await route.fulfill({
          status: 200,
          contentType: "application/json",
          body: listPageFromRequest(route.request().url(), [
            {
              id: cardId,
              url: "https://example.com/list-summary-generate-retry",
              status: "ready",
              title: "Retry list summary after error",
              domain: "example.com",
              summary_status: summaryStatus,
              summary_error_code:
                summaryStatus === "error" ? summaryError : undefined,
            },
          ]),
        });
        return;
      }
      await route.continue();
    });
    await page.route(`**/api/links/${cardId}/summary`, async (route) => {
      if (route.request().method() !== "POST") {
        await route.continue();
        return;
      }
      postCalls += 1;
      summaryStatus = "pending";
      summaryError = "";
      await route.fulfill({
        status: 200,
        contentType: "application/json",
        body: JSON.stringify({
          id: cardId,
          url: "https://example.com/list-summary-generate-retry",
          status: "ready",
          created_at: "2026-12-28T12:00:00.000Z",
          summary_status: "pending",
        }),
      });
    });

    await page.goto("/links");
    const card = page.getByRole("article").filter({
      hasText: "Retry list summary after error",
    });
    await card.hover();
    await expect(
      page.getByText("Не удалось сгенерировать саммари. Попробуй позже."),
    ).toBeVisible();
    await card.getByRole("button", { name: "Сгенерировать саммари" }).click();
    await expect(
      card.getByRole("button", { name: "Сгенерировать саммари" }),
    ).toHaveCount(0);
    expect(postCalls).toBe(1);

    await card.hover();
    await expect(page.getByText("Саммари готовится...")).toBeVisible();

    summaryStatus = "error";
    summaryError = "summary_failed";
    await card.hover();
    await expect(
      page.getByText("Не удалось сгенерировать саммари. Попробуй позже."),
    ).toBeVisible({ timeout: 8000 });
    await expect(
      card.getByRole("button", { name: "Сгенерировать саммари" }),
    ).toBeVisible();
  });

  test("shows not configured after list summary start without settings", async ({
    page,
  }) => {
    const email = `e2e-list-summary-generate-unset-${Date.now()}@example.com`;
    const password = "password1";
    const cardId = "550e8400-e29b-41d4-a716-446655440100";
    let summaryStatus = "none";
    let summaryError = "";

    await registerAndLogin(page, { email, password });
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.route(listLinksRoute, async (route) => {
      const url = new URL(route.request().url());
      if (route.request().method() === "GET" && url.pathname === "/api/links") {
        await route.fulfill({
          status: 200,
          contentType: "application/json",
          body: listPageFromRequest(route.request().url(), [
            {
              id: cardId,
              url: "https://example.com/list-summary-generate-unset",
              status: "ready",
              title: "List generate without summary settings",
              domain: "example.com",
              summary_status: summaryStatus,
              summary_error_code:
                summaryStatus === "error" ? summaryError : undefined,
            },
          ]),
        });
        return;
      }
      await route.continue();
    });
    await page.route(`**/api/links/${cardId}/summary`, async (route) => {
      if (route.request().method() !== "POST") {
        await route.continue();
        return;
      }
      summaryStatus = "pending";
      await route.fulfill({
        status: 200,
        contentType: "application/json",
        body: JSON.stringify({
          id: cardId,
          url: "https://example.com/list-summary-generate-unset",
          status: "ready",
          created_at: "2026-12-28T12:00:00.000Z",
          summary_status: "pending",
        }),
      });
    });

    await page.goto("/links");
    const card = page.getByRole("article").filter({
      hasText: "List generate without summary settings",
    });
    await expect(
      card.getByRole("button", { name: "Сгенерировать саммари" }),
    ).toBeVisible();
    await card.getByRole("button", { name: "Сгенерировать саммари" }).click();
    await expect(
      card.getByRole("button", { name: "Сгенерировать саммари" }),
    ).toHaveCount(0);

    await card.hover();
    await expect(page.getByText("Саммари готовится...")).toBeVisible();

    summaryStatus = "error";
    summaryError = "summary_not_configured";
    await card.hover();
    await expect(page.getByText("Генерация саммари не настроена.")).toBeVisible(
      { timeout: 8000 },
    );
    await expect(
      card.getByRole("button", { name: "Сгенерировать саммари" }),
    ).toBeVisible();
  });

  test("keeps the list generate button on a narrow screen and shows the result on reading", async ({
    page,
  }) => {
    const email = `e2e-list-summary-generate-narrow-${Date.now()}@example.com`;
    const password = "password1";
    const cardId = "550e8400-e29b-41d4-a716-446655440101";
    const summary = "Узкий список прячет этот абзац после запуска.";
    let summaryStatus = "none";

    await registerAndLogin(page, { email, password });
    await page.setViewportSize({ width: 375, height: 812 });
    await page.route(listLinksRoute, async (route) => {
      const url = new URL(route.request().url());
      if (route.request().method() === "GET" && url.pathname === "/api/links") {
        await route.fulfill({
          status: 200,
          contentType: "application/json",
          body: listPageFromRequest(route.request().url(), [
            {
              id: cardId,
              url: "https://example.com/list-summary-generate-narrow",
              status: "ready",
              title: "Narrow list generate summary",
              domain: "example.com",
              summary_status: summaryStatus,
              summary_text: summaryStatus === "ready" ? summary : undefined,
            },
          ]),
        });
        return;
      }
      await route.continue();
    });
    await page.route(`**/api/links/${cardId}/summary`, async (route) => {
      if (route.request().method() !== "POST") {
        await route.continue();
        return;
      }
      summaryStatus = "pending";
      await route.fulfill({
        status: 200,
        contentType: "application/json",
        body: JSON.stringify({
          id: cardId,
          url: "https://example.com/list-summary-generate-narrow",
          status: "ready",
          created_at: "2026-12-28T12:00:00.000Z",
          summary_status: "pending",
        }),
      });
    });
    await page.route(`**/api/links/${cardId}`, async (route) => {
      if (route.request().method() !== "GET") {
        await route.continue();
        return;
      }
      await route.fulfill({
        status: 200,
        contentType: "application/json",
        body: JSON.stringify({
          id: cardId,
          url: "https://example.com/list-summary-generate-narrow",
          status: "ready",
          title: "Narrow list generate summary",
          domain: "example.com",
          content_html: "<p>Narrow reading still shows the summary.</p>",
          summary_status: "ready",
          summary_text: summary,
        }),
      });
    });

    await page.goto("/links");
    const card = page.getByRole("article").filter({
      hasText: "Narrow list generate summary",
    });
    const generate = card.getByRole("button", {
      name: "Сгенерировать саммари",
    });
    await expect(generate).toBeVisible();
    await card.hover();
    await expect(page.getByText("Саммари готовится...")).toBeHidden();
    await expect(page.getByText(summary)).toBeHidden();
    await expect(
      page.getByText("Генерация саммари не настроена."),
    ).toBeHidden();

    await generate.click();
    await expect(generate).toHaveCount(0);
    await card.hover();
    await expect(page.getByText("Саммари готовится...")).toBeHidden();
    await expect(page.getByText(summary)).toBeHidden();

    summaryStatus = "ready";
    await expect(generate).toHaveCount(0);
    await card.hover();
    await expect(page.getByText(summary)).toBeHidden();

    await page
      .getByRole("heading", { level: 2, name: "Narrow list generate summary" })
      .click();
    await expect(page).toHaveURL(`/links/${cardId}`);
    await expect(
      page.getByText("Narrow reading still shows the summary."),
    ).toBeVisible();
    await expect(readingArticle(page).getByText(summary)).toBeVisible();
  });

  test("shows list summary status after a manual start on 1440 and 768", async ({
    page,
  }) => {
    const email = `e2e-list-summary-generate-wide-${Date.now()}@example.com`;
    const password = "password1";
    const cardId = "550e8400-e29b-41d4-a716-446655440102";
    const summary = "Абзац после ручного запуска на широком списке.";
    let summaryStatus = "none";

    await registerAndLogin(page, { email, password });
    await page.route(listLinksRoute, async (route) => {
      const url = new URL(route.request().url());
      if (route.request().method() === "GET" && url.pathname === "/api/links") {
        await route.fulfill({
          status: 200,
          contentType: "application/json",
          body: listPageFromRequest(route.request().url(), [
            {
              id: cardId,
              url: "https://example.com/list-summary-generate-wide",
              status: "ready",
              title: "Wide list generate summary",
              domain: "example.com",
              summary_status: summaryStatus,
              summary_text: summaryStatus === "ready" ? summary : undefined,
            },
          ]),
        });
        return;
      }
      await route.continue();
    });
    await page.route(`**/api/links/${cardId}/summary`, async (route) => {
      if (route.request().method() !== "POST") {
        await route.continue();
        return;
      }
      summaryStatus = "pending";
      await route.fulfill({
        status: 200,
        contentType: "application/json",
        body: JSON.stringify({
          id: cardId,
          url: "https://example.com/list-summary-generate-wide",
          status: "ready",
          created_at: "2026-12-28T12:00:00.000Z",
          summary_status: "pending",
        }),
      });
    });

    for (const width of [1440, 768]) {
      summaryStatus = "none";
      await page.setViewportSize({ width, height: 900 });
      await page.goto("/links");
      const card = page.getByRole("article").filter({
        hasText: "Wide list generate summary",
      });
      await expect(
        card.getByRole("button", { name: "Сгенерировать саммари" }),
      ).toBeVisible();
      await card.getByRole("button", { name: "Сгенерировать саммари" }).click();
      await expect(
        card.getByRole("button", { name: "Сгенерировать саммари" }),
      ).toHaveCount(0);

      await card.hover();
      await expect(page.getByText("Саммари готовится...")).toBeVisible();

      summaryStatus = "ready";
      await card.hover();
      await expect(page.getByText(summary)).toBeVisible({ timeout: 8000 });
      await expect(page.getByText("Саммари готовится...")).toHaveCount(0);
    }
  });
});
