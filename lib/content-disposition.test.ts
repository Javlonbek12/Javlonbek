import { describe, expect, it } from "vitest";

import { attachmentDisposition } from "./content-disposition";

// What a browser reads from the header: `filename*` first.
const nameOf = (header: string) =>
  decodeURIComponent(/filename\*=UTF-8''([^;]+)/.exec(header)![1]!);

describe("attachmentDisposition", () => {
  it("keeps a name in any alphabet, with spaces, quotes and apostrophes", () => {
    for (const name of [
      "Тестовая выгрузка 23.11.2026 18_01_45.xlsx",
      "test's export (copy) *final*.xlsx",
      'Отчёт "тест" № 1.xlsx',
      "시험 내보내기.xlsx",
    ]) {
      const header = attachmentDisposition(name);
      expect(nameOf(header)).toBe(name);
      // The encoded name has only characters a header parameter may carry.
      expect(/filename\*=UTF-8''([^;]+)/.exec(header)![1]).toMatch(/^[A-Za-z0-9%._~!$&+^`|#-]+$/);
    }
  });

  it("gives a plain ASCII name as well, without quotes inside", () => {
    const header = attachmentDisposition('Отчёт "test" 100%.xlsx');
    expect(header).toMatch(/^attachment; filename="[\x20-\x7e]*"; filename\*=/);
    expect(/filename="([^"]*)"/.exec(header)![1]).toBe("_ _test_ 100_.xlsx");
  });

  it("never carries a line break or a path", () => {
    const header = attachmentDisposition("a\r\nSet-Cookie: x=1/..\\b.xlsx");
    expect(header).not.toMatch(/[\r\n]/);
    expect(nameOf(header)).toBe("a Set-Cookie: x=1_.._b.xlsx");
    expect(nameOf(attachmentDisposition("  "))).toBe("file");
  });
});
