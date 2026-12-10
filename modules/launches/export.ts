import ExcelJS from "exceljs";

import { t } from "@/lib/i18n";

import type { LaunchFilters } from "./filters";
import { GRID_COLUMNS, gridText, gridTitle, gridValue } from "./grid";
import { volumeIn } from "./texts";
import type { LaunchRow, storeList } from "./views";

// The downloads: what the page shows with the filters it was shown with, and a header that
// says which filters and when.

// CSV for Excel: «;» between cells (the Russian Excel default), quoted where needed, with a BOM
// so the letters open right.
export function csv(lines: (string | number | null)[][]): string {
  const cell = (value: string | number | null) => {
    const text = value === null ? "" : String(value);
    return /[";\n\r]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text;
  };
  return `﻿${lines.map((line) => line.map(cell).join(";")).join("\r\n")}\r\n`;
}

export function gridCsv(rows: LaunchRow[], f: LaunchFilters, header: string[]): string {
  return csv([
    ...header.map((h) => [h]),
    [],
    GRID_COLUMNS.map((c) => gridTitle(c, f)),
    ...rows.map((row) => GRID_COLUMNS.map((c) => gridText(row, c, f))),
  ]);
}

const PERCENT = new Set(["l30", "l60", "l90", "repeat", "rapid", "pass"]);
const VOLUME = new Set(["sellIn", "volume", "perStore"]);

export async function gridXlsx(rows: LaunchRow[], f: LaunchFilters, header: string[]) {
  const book = new ExcelJS.Workbook();
  const sheet = book.addWorksheet(t("launches.export.title").slice(0, 31));
  for (const h of header) sheet.addRow([h]);
  sheet.getRow(1).font = { bold: true, size: 13 };
  sheet.addRow([]);
  const head = sheet.addRow(GRID_COLUMNS.map((c) => gridTitle(c, f)));
  head.font = { bold: true };
  head.eachCell((cell) => {
    cell.border = { bottom: { style: "thin" } };
  });
  for (const row of rows) {
    const values = GRID_COLUMNS.map((c) => {
      const v = gridValue(row, c);
      if (c === "status" || c === "launch") return gridText(row, c, f);
      if (c === "d0") return typeof v === "string" ? new Date(`${v}T00:00:00Z`) : null;
      if (typeof v !== "number") return gridText(row, c, f);
      return VOLUME.has(c) ? volumeIn(v, f.unit) : v;
    });
    const line = sheet.addRow(values);
    GRID_COLUMNS.forEach((c, i) => {
      const cell = line.getCell(i + 1);
      if (PERCENT.has(c) && typeof cell.value === "number") cell.numFmt = "0.0%";
      else if (VOLUME.has(c) && typeof cell.value === "number")
        cell.numFmt = f.unit === "box" ? "#,##0.0" : "#,##0";
      else if (c === "d0") cell.numFmt = "dd.mm.yyyy";
    });
  }
  sheet.getColumn(1).width = 34;
  for (let i = 2; i <= GRID_COLUMNS.length; i++) sheet.getColumn(i).width = 15;
  sheet.views = [{ state: "frozen", xSplit: 1, ySplit: header.length + 2 }];
  return Buffer.from(await book.xlsx.writeBuffer());
}

export function storesCsv(
  stores: ReturnType<typeof storeList>,
  f: LaunchFilters,
  header: string[],
  labels: { channel: (group: string) => string },
): string {
  const columns = [
    "store",
    "name",
    "region",
    "channel",
    "grade",
    "tsm",
    "dr",
    "firstDay",
    "orders",
    "volume",
    "promo",
  ] as const;
  return csv([
    ...header.map((h) => [h]),
    [],
    columns.map((c) => t(`launches.export.columns.${c}`)),
    ...stores.map((s) =>
      columns.map((c) =>
        c === "channel"
          ? labels.channel(s.channel)
          : c === "volume"
            ? volumeIn(s.volume, f.unit)
            : s[c],
      ),
    ),
  ]);
}
