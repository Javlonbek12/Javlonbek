import { useSyncExternalStore } from "react";

// How the user left a page (a block opened, a view chosen), for this browser tab: kept in
// sessionStorage, so «Назад» finds the page as it was. Storage can be missing or refuse (a private
// window, blocked site data, a full quota): then nothing is kept and nothing breaks.

const listeners = new Set<() => void>();

export function recall(key: string): string | null {
  try {
    return window.sessionStorage.getItem(key);
  } catch {
    return null;
  }
}

// `null` forgets the key.
export function remember(key: string, value: string | null) {
  try {
    if (value === null) window.sessionStorage.removeItem(key);
    else window.sessionStorage.setItem(key, value);
  } catch {
    // Not kept: the page still works, it just opens as usual next time.
  }
  for (const listener of listeners) listener();
}

function subscribe(listener: () => void) {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

// The value kept under `key`; null on the server and while nothing is kept.
export function useRemembered(key: string): string | null {
  return useSyncExternalStore(
    subscribe,
    () => recall(key),
    () => null,
  );
}
