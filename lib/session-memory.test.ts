import { act, renderHook } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { recall, remember, useRemembered } from "./session-memory";

describe("session memory", () => {
  afterEach(() => {
    vi.restoreAllMocks();
    window.sessionStorage.clear();
  });

  it("keeps a value for the tab and forgets it on null", () => {
    remember("details:/:chart", "open");
    expect(recall("details:/:chart")).toBe("open");
    remember("details:/:chart", null);
    expect(recall("details:/:chart")).toBeNull();
  });

  it("tells the components that read the key", () => {
    const { result } = renderHook(() => useRemembered("composition-view:/c/1"));
    expect(result.current).toBeNull();
    act(() => remember("composition-view:/c/1", "list"));
    expect(result.current).toBe("list");
  });

  it("works on without storage (a private window, blocked site data)", () => {
    vi.spyOn(Storage.prototype, "getItem").mockImplementation(() => {
      throw new Error("SecurityError");
    });
    vi.spyOn(Storage.prototype, "setItem").mockImplementation(() => {
      throw new Error("QuotaExceededError");
    });
    expect(() => remember("details:/:chart", "open")).not.toThrow();
    expect(recall("details:/:chart")).toBeNull();
    const { result } = renderHook(() => useRemembered("details:/:chart"));
    expect(result.current).toBeNull();
  });
});
