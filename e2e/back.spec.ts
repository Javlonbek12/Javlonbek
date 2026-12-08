import { createTask, expect, test, uniqueTitle } from "./fixtures";
import type { Page } from "@playwright/test";

// «Назад» finds a page as the user left it: the filters (in the address), the view, the opened
// panels and the place on the page.

// Another section through the menu (the sidebar, the phone's bottom bar): a client-side move,
// as a person makes it.
async function leave(page: Page) {
  await page.getByRole("link", { name: "Встречи", exact: true }).filter({ visible: true }).click();
  await expect(page).toHaveURL("/meetings");
  await expect(page.getByRole("heading", { level: 1, name: "Встречи" })).toBeVisible();
}

const scrollY = (page: Page) => page.evaluate(() => window.scrollY);

// Scrolls the page by `by` (as far as it goes) and gives the place.
async function scrollBy(page: Page, by: number) {
  await page.evaluate((y) => window.scrollBy(0, y), by);
  await page.waitForTimeout(200);
  return scrollY(page);
}

test("tasks: filters, «Ещё фильтры» and the view survive «Назад»", async ({ page, isMobile }) => {
  const title = uniqueTitle("Тестовая задача для назад");
  await createTask(page, title);
  await page.goto("/tasks");

  const search = page.getByRole("searchbox", { name: "Поиск по названию" });
  await search.fill(title);
  await expect(page).toHaveURL(/[?&]q=/);
  const more = page.getByRole("button", { name: /Ещё фильтры/ });
  await more.click();
  await page.getByLabel("Статус", { exact: true }).selectOption("all");
  await expect(page).toHaveURL(/status=all/);
  // The quick chip (its name ends with the count), not the menu's «Сегодня».
  const today = page.getByRole("main").getByRole("link", { name: /^Сегодня\s*\d+$/ });
  await today.click();
  await expect(page).toHaveURL(/due=today/);
  const row = page.getByRole("listitem").filter({ hasText: title });
  await expect(row).toBeVisible();

  // Another way to look: the board keeps the search (and shows it), the calendar only «Чьи».
  const view = async (name: string) => {
    if (isMobile) await page.getByRole("button", { name: /^Вид:/ }).click();
    await page.getByRole("link", { name, exact: true }).filter({ visible: true }).click();
  };
  await view("Доска");
  await expect(page).toHaveURL(/\/tasks\/board\?/);
  expect(new URL(page.url()).searchParams.get("q")).toBe(title);
  await expect(page.getByRole("link", { name: `Убрать фильтр ««${title}»»` })).toBeVisible();
  await view("Список");
  await expect(page).toHaveURL(/\/tasks\?/);
  expect(new URL(page.url()).searchParams.get("q")).toBe(title);
  await page.goBack();
  await expect(page).toHaveURL(/\/tasks\/board\?/);
  await page.goBack();
  await expect(page).toHaveURL(/due=today/);

  const listUrl = page.url();
  const place = await scrollBy(page, 200);
  await leave(page);
  await page.goBack();

  await expect(page).toHaveURL(listUrl);
  await expect(search).toHaveValue(title);
  await expect(more).toHaveAttribute("aria-expanded", "true");
  await expect(page.getByLabel("Статус", { exact: true })).toHaveValue("all");
  await expect(today).toHaveAttribute("aria-current", "true");
  await expect(row).toBeVisible();
  await expect.poll(() => scrollY(page)).toBeGreaterThanOrEqual(place - 40);
  await expect.poll(() => scrollY(page)).toBeLessThanOrEqual(place + 40);
});

// The Connect samples (2–8.11.2026) are loaded by e2e/seed.ts.
test("Connect: the level, the period and «Чьи маршруты» survive «Назад»", async ({ page }) => {
  await page.goto("/connect");
  await page.getByRole("link", { name: "Менеджеры", exact: true }).click();
  await expect(page).toHaveURL(/view=manager/);

  // Own dates: the period form changes the page without a reload.
  await page.evaluate(() => ((window as unknown as { stay: boolean }).stay = true));
  // «Свои даты…» is already open when the page's own period is not one of the chips.
  const from = page.locator('input[name="from"]');
  if (!(await from.isVisible())) await page.getByText("Свои даты…").click();
  await from.fill("2026-11-03");
  await page.locator('input[name="to"]').fill("2026-11-08");
  await page.getByRole("button", { name: "Применить" }).click();
  await expect(page).toHaveURL(/from=2026-11-03&to=2026-11-08/);
  expect(await page.evaluate(() => (window as unknown as { stay?: boolean }).stay)).toBe(true);

  // «Чьи маршруты»: the page stays at the block instead of jumping to the top.
  const whose = page.getByRole("navigation", { name: "Чьи маршруты" });
  await whose.getByRole("link", { name: "TSM", exact: true }).click();
  await expect(page).toHaveURL(/staff=TSM#routes$/);
  const routes = page.locator("#routes");
  await expect(routes).toBeInViewport();
  await expect(whose.getByRole("link", { name: "TSM", exact: true })).toHaveAttribute(
    "aria-current",
    "true",
  );

  const url = page.url();
  const place = await scrollY(page);
  expect(place).toBeGreaterThan(0);
  await leave(page);
  await page.goBack();

  await expect(page).toHaveURL(url);
  await expect(page.getByRole("link", { name: "Менеджеры", exact: true })).toHaveAttribute(
    "aria-current",
    "true",
  );
  await expect(from).toHaveValue("2026-11-03");
  await expect(whose.getByRole("link", { name: "TSM", exact: true })).toHaveAttribute(
    "aria-current",
    "true",
  );
  await expect.poll(() => scrollY(page)).toBeGreaterThanOrEqual(place - 40);
  await expect.poll(() => scrollY(page)).toBeLessThanOrEqual(place + 40);
});

// The SKUs and their price table come from `prisma db seed`.
test("prices: the search is in the address and survives «Назад»", async ({ page }) => {
  await page.goto("/planograms/prices");
  const rows = page.locator("tbody tr:not([hidden])");
  const all = await rows.count();
  expect(all).toBeGreaterThan(1);
  const word = (await rows.first().locator("td").nth(1).innerText()).trim();

  const search = page.getByRole("searchbox", { name: "Найти по коду, бренду или названию" });
  await search.fill(word);
  await expect(page).toHaveURL(new RegExp(`[?&]q=${encodeURIComponent(word)}`));
  const shown = await rows.count();
  expect(shown).toBeGreaterThan(0);
  expect(shown).toBeLessThan(all);

  await leave(page);
  await page.goBack();
  await expect(search).toHaveValue(word);
  await expect(rows).toHaveCount(shown);
});
