import type { Page } from "@playwright/test";

import { rowsOfMonth, SAMPLE_ROWS, sampleWorkbook } from "@/modules/launches/samples";

import { expect, test } from "./fixtures";

// «Запуски SKU» on the synthetic months the seed loads (modules/launches/samples.ts).

const noSidewaysScroll = async (page: Page) =>
  expect(
    await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth),
  ).toBeLessThanOrEqual(1);

test("the grid of launches opens a launch's card with the filters kept", async ({ page }) => {
  await page.goto("/launches?w=14");
  await expect(page.getByRole("heading", { level: 1, name: "Запуски SKU" })).toBeVisible();
  const grid = page.getByRole("region", { name: "Сетка запусков" });
  await expect(grid.getByRole("link", { name: "Pine Test A" }).first()).toBeVisible();
  // The SKU cut on the left is hidden by default.
  await expect(grid.getByText("ESSE Test Mature")).toHaveCount(0);
  await noSidewaysScroll(page);

  await grid.getByRole("link", { name: "ESSE Test New" }).first().click();
  await expect(page).toHaveURL(/\/launches\/card\?.*w=14/);
  await expect(page.getByRole("heading", { name: /ESSE Test New/ })).toBeVisible();
  await expect(page.getByText("Воронка точек на D+14")).toBeVisible();
  await noSidewaysScroll(page);
});

test("«Главное» answers plain questions about a launch, with the choice in the address", async ({
  page,
}) => {
  await page.goto("/launches");
  await page.getByRole("link", { name: "Главное" }).click();
  await expect(page).toHaveURL(/\/launches\/insights/);
  // The only wave, its 30 days complete, is the default.
  await expect(page.getByText(/Смотрим: Волна 10\.02\.26/)).toBeVisible();
  await expect(
    page.getByRole("heading", { name: "Сколько магазинов взяли новинку?" }),
  ).toBeVisible();
  await expect(page.getByRole("heading", { name: "Что сделать дальше" })).toBeVisible();
  // One wave: nothing to race against.
  await expect(page.getByText(/Нужны хотя бы две волны/)).toBeVisible();
  await noSidewaysScroll(page);

  await page.getByRole("link", { name: /D\+14/ }).click();
  await expect(page).toHaveURL(/w=14/);
  await page.getByRole("link", { name: "Pine Test A", exact: true }).click();
  await expect(page).toHaveURL(/l=s%3APine\+Test\+A/);
  await expect(page.getByText(/Смотрим: Pine Test A — первые 14 дней/)).toBeVisible();
  await page.getByText("Показать цифрами").first().click();
  await noSidewaysScroll(page);
  // «Подробнее →» opens the detailed tab with the same choice; «Назад» returns to the same view.
  await page.getByRole("link", { name: "Подробнее" }).first().click();
  await expect(page).toHaveURL(/\/launches\/card\?.*w=14/);
  await page.goBack();
  await expect(page.getByText(/Смотрим: Pine Test A — первые 14 дней/)).toBeVisible();
});

test("two launches compared against a baseline, cut to the shorter one", async ({ page }) => {
  const l = (id: string) => `l=${encodeURIComponent(id)}`;
  await page.goto(
    `/launches/compare?${l("s:ESSE Test New")}&${l("s:Pine Test A")}&base=${encodeURIComponent("s:Pine Test A")}`,
  );
  await expect(page.getByText("Окно сравнения: D+37")).toBeVisible();
  await expect(page.getByText(/Сравнение усечено до D\+37/)).toBeVisible();
  await expect(page.getByText("Дельты к базе (Pine Test A) на D+37")).toBeVisible();
  await expect(page.getByRole("img", { name: "Listing, % активной базы" })).toBeVisible();
  await noSidewaysScroll(page);
});

test("a month uploaded again replaces it", async ({ page, isMobile }) => {
  // One project uploads: the two run side by side on one database.
  test.skip(isMobile, "uploaded from the desktop project");
  await page.goto("/launches/upload");
  await page.getByLabel("Файлы Excel (.xlsx)").setInputFiles({
    name: "March 2026.xlsx",
    mimeType: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
    buffer: await sampleWorkbook(rowsOfMonth(SAMPLE_ROWS, "2026-03")),
  });
  await page.getByRole("button", { name: "Загрузить", exact: true }).click();
  await expect(page.getByRole("status").getByText(/март 2026.*месяц заменён/)).toBeVisible();
});
