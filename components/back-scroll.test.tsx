import { act, render } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { BackScroll } from "./back-scroll";

const anchoring = () => document.documentElement.style.overflowAnchor;

describe("BackScroll", () => {
  afterEach(() => vi.useRealTimers());

  it("turns scroll anchoring off after «Назад» until the user moves the page", () => {
    render(<BackScroll />);
    expect(anchoring()).toBe("");
    act(() => {
      window.dispatchEvent(new PopStateEvent("popstate"));
    });
    expect(anchoring()).toBe("none");
    act(() => {
      window.dispatchEvent(new Event("wheel"));
    });
    expect(anchoring()).toBe("");
  });

  it("gives it back after a few seconds without input, and on leaving", () => {
    vi.useFakeTimers();
    const view = render(<BackScroll />);
    act(() => {
      window.dispatchEvent(new PopStateEvent("popstate"));
    });
    act(() => vi.advanceTimersByTime(6000));
    expect(anchoring()).toBe("");
    act(() => {
      window.dispatchEvent(new PopStateEvent("popstate"));
    });
    view.unmount();
    expect(anchoring()).toBe("");
  });
});
