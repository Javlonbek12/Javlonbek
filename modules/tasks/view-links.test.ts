import { describe, expect, it } from "vitest";

import { viewHref } from "./view-links";

// The list's address after the filter form: every field, set or not.
const LIST =
  "due=week&scope=team&q=отчёт&person=&status=all&priority=HIGH&project=Склад&label=&sort=due";

describe("switching the task view", () => {
  it("keeps on the board what the board filters by", () => {
    const href = viewHref("/tasks/board", LIST);
    const query = new URLSearchParams(href.split("?")[1]);
    expect(href.startsWith("/tasks/board?")).toBe(true);
    expect(Object.fromEntries(query)).toEqual({
      scope: "team",
      q: "отчёт",
      priority: "HIGH",
      project: "Склад",
    });
  });

  it("keeps only «Чьи» in the calendar and the timeline", () => {
    expect(viewHref("/tasks/calendar", LIST)).toBe("/tasks/calendar?scope=team");
    expect(viewHref("/tasks/timeline", LIST)).toBe("/tasks/timeline?scope=team");
  });

  it("brings every filter back to the list, without the usual values", () => {
    const back = viewHref("/tasks", viewHref("/tasks/board", LIST).split("?")[1]!);
    expect(Object.fromEntries(new URLSearchParams(back.split("?")[1]))).toEqual({
      scope: "team",
      q: "отчёт",
      priority: "HIGH",
      project: "Склад",
    });
    const list = viewHref("/tasks", LIST);
    expect(Object.fromEntries(new URLSearchParams(list.split("?")[1]))).toEqual({
      due: "week",
      scope: "team",
      q: "отчёт",
      status: "all",
      priority: "HIGH",
      project: "Склад",
      sort: "due",
    });
    expect(viewHref("/tasks", "status=active&priority=any&due=any&sort=smart")).toBe("/tasks");
  });

  it("drops what is not a filter (an open task, a calendar's month)", () => {
    expect(viewHref("/tasks", "task=abc&mode=month&date=2026-12-01&scope=mine")).toBe(
      "/tasks?scope=mine",
    );
    expect(viewHref("/tasks/board", "")).toBe("/tasks/board");
  });
});
