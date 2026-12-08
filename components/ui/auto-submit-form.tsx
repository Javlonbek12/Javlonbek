"use client";

import { useEffect, useRef } from "react";

import { UrlForm } from "./url-form";

const TYPING_PAUSE_MS = 400;

// A filter form without «Показать»: typing applies after a short pause, a choice from a list at
// once. The page reloads with the new address (replace: the back button is not flooded); the
// fields follow the address when it changes from elsewhere (see UrlForm).
export function AutoSubmitForm({
  action,
  query,
  className,
  children,
}: {
  action: string;
  // The page's query, sorted (lib/url-query.ts): see UrlForm.
  query: string;
  className?: string;
  children: React.ReactNode;
}) {
  const form = useRef<HTMLFormElement>(null);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  useEffect(
    () => () => {
      if (timer.current) clearTimeout(timer.current);
    },
    [],
  );

  return (
    <UrlForm
      ref={form}
      action={action}
      query={query}
      onChange={(event) => {
        if (timer.current) clearTimeout(timer.current);
        const wait = event.target instanceof HTMLSelectElement ? 0 : TYPING_PAUSE_MS;
        timer.current = setTimeout(() => form.current?.requestSubmit(), wait);
      }}
      className={className}
    >
      {children}
    </UrlForm>
  );
}
