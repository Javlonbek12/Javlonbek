// The ways to look at the same tasks (Список / Доска / Календарь / Таймлайн). Switching keeps the
// filters the next view understands: the list all of them; the board all but status, the quick
// due-date chips and sorting (its columns are the statuses, its cards go by due date); the
// calendar and the timeline only «Чьи».
export const VIEW_FILTERS = {
  "/tasks": ["scope", "person", "q", "status", "priority", "project", "label", "sort", "due"],
  "/tasks/board": ["scope", "person", "q", "priority", "project", "label"],
  "/tasks/calendar": ["scope"],
  "/tasks/timeline": ["scope"],
} as const;

export type TaskViewPath = keyof typeof VIEW_FILTERS;

// What a filter is when the address doesn't say (modules/tasks/filters.ts): left out of links.
const USUAL: Record<string, string> = {
  status: "active",
  due: "any",
  priority: "any",
  sort: "smart",
};

// The view's address with the filters of `current` (the query of the view the user is on) it
// understands; empty and usual values are left out.
export function viewHref(view: TaskViewPath, current: URLSearchParams | string): string {
  const from = new URLSearchParams(current);
  const query = new URLSearchParams();
  for (const key of VIEW_FILTERS[view]) {
    const value = from.get(key);
    if (value && value !== USUAL[key]) query.set(key, value);
  }
  const text = query.toString();
  return text ? `${view}?${text}` : view;
}
