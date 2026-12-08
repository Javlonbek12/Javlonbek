import { describe, expect, it } from "vitest";

import { sortedQuery } from "./url-query";

describe("sortedQuery", () => {
  it("gives the page's searchParams and a form's fields the same text", () => {
    const fromPage = sortedQuery({ scope: "team", q: "отчёт", person: "", due: undefined });
    const fromForm = sortedQuery([
      ["q", "отчёт"],
      ["person", ""],
      ["scope", "team"],
    ]);
    expect(fromPage).toBe(fromForm);
    expect(fromPage).toBe(
      `person=&q=${encodeURIComponent("отчёт").replace(/%20/g, "+")}&scope=team`,
    );
  });

  it("keeps repeated keys, in their order", () => {
    expect(sortedQuery({ t: ["b", "a"], el: "x" })).toBe("el=x&t=b&t=a");
    expect(sortedQuery(new URLSearchParams("t=b&el=x&t=a"))).toBe("el=x&t=b&t=a");
  });

  it("is empty for no filters", () => {
    expect(sortedQuery({})).toBe("");
  });
});
