"use client";

import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { useState, type FormEvent } from "react";

import { sortedQuery } from "@/lib/url-query";

// Filters that live in the page's address, so «Назад» and a shared link bring them back.

// The last few queries the form sent itself: a quick typist sends several before the page answers.
const KEEP_SENT = 5;

// A filter form's fields take their values from the page once (`defaultValue`). This says when to
// draw them anew: when the page comes with another query (`query`, sorted: lib/url-query.ts) that
// the form didn't send itself — «Назад» inside the page, a chip, «Сбросить» — but not after its
// own sending (the user may still be typing). The query comes from the page, not from the
// address: after «Назад» the address changes before the page's new fields arrive. `key` goes on
// the fields, `onSubmit` on the form.
export function useFieldsFromUrl(query: string) {
  const [state, setState] = useState({ query, sent: [] as string[], version: 0 });
  if (query !== state.query) {
    const own = state.sent.includes(query);
    setState({
      query,
      sent: own ? state.sent : [],
      version: own ? state.version : state.version + 1,
    });
  }
  const onSubmit = (event: FormEvent<HTMLFormElement>) => {
    const sent: [string, string][] = [];
    for (const [name, value] of new FormData(event.currentTarget))
      if (typeof value === "string") sent.push([name, value]);
    const next = sortedQuery(sent);
    setState((s) => ({ ...s, sent: [...s.sent, next].slice(-KEEP_SENT) }));
  };
  return { key: state.version, onSubmit };
}

// A value of the page's own (a search filtered on the page, a view switch), kept in the address as
// `?<name>=` so «Назад» and a link bring it back. The address is replaced, not added to: «Назад»
// goes to the previous page, not through each letter typed. `server`: the page reads the value
// too, so the address goes through the router and the page is drawn anew; otherwise only the
// address changes.
export function useUrlText(
  name: string,
  { server = false }: { server?: boolean } = {},
): [string, (value: string) => void] {
  const router = useRouter();
  const pathname = usePathname();
  const inUrl = useSearchParams().get(name) ?? "";
  const [state, setState] = useState({ value: inUrl, seen: inUrl, written: [] as string[] });
  if (inUrl !== state.seen) {
    // The address caught up with what was typed: typing goes on. Changed from elsewhere (a link,
    // «Назад» inside the page): the address wins.
    const own = state.written.includes(inUrl);
    setState({ value: own ? state.value : inUrl, seen: inUrl, written: own ? state.written : [] });
  }
  const set = (value: string) => {
    const query = new URLSearchParams(window.location.search);
    if (value.trim()) query.set(name, value);
    else query.delete(name);
    const written = query.get(name) ?? "";
    setState((s) => ({ ...s, value, written: [...s.written, written].slice(-KEEP_SENT) }));
    const text = query.toString();
    const url = `${pathname}${text ? `?${text}` : ""}`;
    if (server) router.replace(url, { scroll: false });
    else window.history.replaceState(null, "", `${url}${window.location.hash}`);
  };
  return [state.value, set];
}
