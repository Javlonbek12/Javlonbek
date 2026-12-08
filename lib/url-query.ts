// A page's query in one order: from `searchParams` on the server or from a form's fields in the
// browser, so the two can be compared.
export function sortedQuery(
  params: Record<string, string | string[] | undefined> | Iterable<[string, string]>,
): string {
  const query = new URLSearchParams();
  const entries =
    Symbol.iterator in params
      ? [...(params as Iterable<[string, string]>)]
      : Object.entries(params).flatMap(([key, value]) =>
          (Array.isArray(value) ? value : value === undefined ? [] : [value]).map(
            (one) => [key, one] as [string, string],
          ),
        );
  for (const [key, value] of entries) query.append(key, value);
  query.sort();
  return query.toString();
}
