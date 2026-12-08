"use client";

import Form from "next/form";
import { Fragment, type ComponentProps, type Ref } from "react";

import { useFieldsFromUrl } from "./url-state";

// A filter form that lives in the address (a GET form through next/form): the page changes
// without a reload and keeps its scroll, and the address is replaced, so «Назад» goes to the
// previous page with the latest filters. `query`: the page's query the fields were drawn from
// (sortedQuery of searchParams, lib/url-query.ts); when the page comes with another one from
// elsewhere (a link, «Сбросить», «Назад» inside the page) the fields are drawn anew.
export function UrlForm({
  ref,
  action,
  query,
  className,
  onChange,
  children,
}: {
  ref?: Ref<HTMLFormElement>;
  action: string;
  query: string;
  className?: string;
  onChange?: ComponentProps<"form">["onChange"];
  children: React.ReactNode;
}) {
  const { key, onSubmit } = useFieldsFromUrl(query);
  return (
    <Form
      ref={ref}
      action={action}
      replace
      scroll={false}
      onChange={onChange}
      onSubmit={onSubmit}
      className={className}
    >
      <Fragment key={key}>{children}</Fragment>
    </Form>
  );
}
