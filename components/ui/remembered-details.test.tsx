import { act, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { recall } from "@/lib/session-memory";

import { detailsKey, RememberedDetails } from "./remembered-details";

const pathname = vi.hoisted(() => ({ value: "/" }));
vi.mock("next/navigation", () => ({ usePathname: () => pathname.value }));

const group = () => screen.getByText("График").closest("details")!;
// The browser opens or folds the block and then says so (the toggle event).
const toggle = (open: boolean) =>
  act(() => {
    group().open = open;
    fireEvent(group(), new Event("toggle"));
  });

describe("RememberedDetails", () => {
  afterEach(() => {
    window.sessionStorage.clear();
    pathname.value = "/";
  });

  const block = (open?: boolean) => (
    <RememberedDetails remember="chart" open={open}>
      <summary>График</summary>
      <p>Столбики</p>
    </RememberedDetails>
  );

  it("is found opened after «Назад» when the user opened it", () => {
    const first = render(block());
    expect(group().open).toBe(false);
    toggle(true);
    expect(recall(detailsKey("/", "chart"))).toBe("open");
    first.unmount();

    // The page is drawn again (back from another page): the block is open.
    render(block());
    expect(group().open).toBe(true);
  });

  it("keeps only a choice that differs from the page's own", () => {
    render(block(true));
    expect(group().open).toBe(true);
    toggle(true);
    expect(recall(detailsKey("/", "chart"))).toBeNull();
    toggle(false);
    expect(recall(detailsKey("/", "chart"))).toBe("closed");
    toggle(true);
    expect(recall(detailsKey("/", "chart"))).toBeNull();
  });

  it("is kept per page", () => {
    const first = render(block());
    toggle(true);
    first.unmount();
    pathname.value = "/sop";
    render(block());
    expect(group().open).toBe(false);
  });
});
