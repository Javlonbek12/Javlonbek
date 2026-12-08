"use client";

import { useEffect } from "react";

// The longest the page may take to be drawn again after «Назад» (from memory or the server).
const SETTLE_MS = 5000;
// What the user does that ends the wait: from then on the page is theirs to move.
const USER_INPUT = ["wheel", "touchstart", "keydown", "pointerdown"] as const;

// After «Назад» the browser puts the page back where it was before the app draws that page's
// content again. When both pages share blocks (Connect's levels, a filtered list and its item),
// the browser's scroll anchoring then moves the page by whatever appears above them, so it opens
// lower than it was left. Anchoring is off after «Назад» / «Вперёд» until the user scrolls,
// touches or presses something (or a few seconds pass).
export function BackScroll() {
  useEffect(() => {
    const root = document.documentElement;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const restore = () => {
      clearTimeout(timer);
      root.style.removeProperty("overflow-anchor");
      for (const type of USER_INPUT) window.removeEventListener(type, restore);
    };
    const onPop = () => {
      restore();
      root.style.overflowAnchor = "none";
      for (const type of USER_INPUT)
        window.addEventListener(type, restore, { once: true, passive: true });
      timer = setTimeout(restore, SETTLE_MS);
    };
    window.addEventListener("popstate", onPop);
    return () => {
      window.removeEventListener("popstate", onPop);
      restore();
    };
  }, []);
  return null;
}
