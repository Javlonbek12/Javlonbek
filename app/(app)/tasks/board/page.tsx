import { X } from "lucide-react";
import { cookies } from "next/headers";
import Link from "next/link";

import { KanbanBoard } from "@/components/tasks/kanban-board";
import { ScopeSwitch } from "@/components/tasks/scope-filter";
import { t } from "@/lib/i18n";
import { requireUser } from "@/modules/core/auth/current-user";
import { getUserToday } from "@/modules/core/settings/service";
import { displayName } from "@/modules/core/users/display-name";
import { parseTaskFilters, type TaskFilters } from "@/modules/tasks/filters";
import { distinctNames } from "@/modules/tasks/names";
import { rememberedScope, SCOPE_COOKIE } from "@/modules/tasks/scope-cookie";
import {
  BOARD_DONE_DAYS,
  LIST_LIMIT,
  listBoardTasks,
  listTaskPeople,
} from "@/modules/tasks/service";
import { availableTransitions, needsReason, TEAM_FLOW } from "@/modules/tasks/status";
import { isLateWork } from "@/modules/tasks/today";
import { VIEW_FILTERS } from "@/modules/tasks/view-links";

// The board with these filters (those it understands, see view-links.ts), set ones only.
function boardHref(filters: TaskFilters, change: Partial<TaskFilters>) {
  const next = { ...filters, ...change };
  const query = new URLSearchParams();
  for (const key of VIEW_FILTERS["/tasks/board"]) {
    const value = next[key];
    if (value && value !== "any") query.set(key, value);
  }
  return query.size ? `/tasks/board?${query}` : "/tasks/board";
}

// The filters brought from the list (search, employee, importance, project, label): each shows as
// a chip with ✕, so a narrowed board never looks like the whole one.
function carriedFilters(filters: TaskFilters, names: Map<string, string>) {
  return [
    filters.person && {
      key: "person",
      text: names.get(filters.person) ?? "—",
      reset: { person: "" },
    },
    filters.q && { key: "q", text: `«${filters.q}»`, reset: { q: "" } },
    filters.priority !== "any" && {
      key: "priority",
      text:
        filters.priority === "important"
          ? t("tasks.filters.priorityImportant")
          : t(`tasks.priority.${filters.priority}`),
      reset: { priority: "any" },
    },
    filters.project && { key: "project", text: filters.project, reset: { project: "" } },
    filters.label && { key: "label", text: filters.label, reset: { label: "" } },
  ].filter((chip) => chip !== false && chip !== "") as {
    key: string;
    text: string;
    reset: Partial<TaskFilters>;
  }[];
}

// The board: every open task and those done in the last 30 days (cancelled ones are hidden).
export default async function BoardPage({ searchParams }: PageProps<"/tasks/board">) {
  const user = await requireUser();
  const params = await searchParams;
  const remembered = rememberedScope((await cookies()).get(SCOPE_COOKIE)?.value, user.id);
  const filters = parseTaskFilters({ ...params, scope: params.scope ?? remembered });
  const today = await getUserToday(user.id);
  const [{ tasks, cut }, people] = await Promise.all([
    listBoardTasks(user, filters, today),
    filters.person ? listTaskPeople(user) : [],
  ]);
  const chosen = carriedFilters(filters, distinctNames(people));

  return (
    <div className="flex flex-col gap-3">
      <ScopeSwitch
        value={filters.person ? null : filters.scope}
        userId={user.id}
        hrefs={{
          mine: boardHref(filters, { scope: "mine", person: "" }),
          created: boardHref(filters, { scope: "created", person: "" }),
          team: boardHref(filters, { scope: "team", person: "" }),
        }}
        className="self-start"
      />
      {chosen.length > 0 && (
        <ul className="flex flex-wrap gap-2">
          {chosen.map((chip) => (
            <li key={chip.key}>
              <Link
                href={boardHref(filters, chip.reset)}
                scroll={false}
                aria-label={t("tasks.filters.remove", { name: chip.text })}
                className="bg-secondary text-primary hover:bg-secondary/70 flex items-center gap-1 rounded-full px-3 py-1 text-xs font-medium"
              >
                {chip.text}
                <X className="size-3.5" aria-hidden />
              </Link>
            </li>
          ))}
        </ul>
      )}
      <p className="text-muted-foreground text-xs">
        {t("tasks.kanban.shown", { days: BOARD_DONE_DAYS })}
      </p>
      {cut && (
        <p className="rounded-md bg-amber-500/10 p-3 text-sm text-amber-800 dark:text-amber-300">
          {t("tasks.look.cut", { count: LIST_LIMIT })}
        </p>
      )}
      <KanbanBoard
        key={tasks.map((task) => `${task.id}:${task.status}`).join(",")}
        columns={TEAM_FLOW}
        initialCards={tasks.map((task) => {
          const transitions = availableTransitions(user, task);
          return {
            id: task.id,
            title: task.title,
            status: task.status,
            assigneeName: displayName(task.assignee),
            dueDate: task.dueDate,
            overdue: isLateWork(task, today),
            blocked: task.openBlockers > 0,
            transitions,
            // Moves that need words: a reason (declining, sending back), or accepting although a
            // blocking task was cancelled.
            reasonFor: transitions.filter((to) => needsReason(user, task, to)),
            despiteCancelled: !task.isPersonal && task.cancelledBlockers > 0,
          };
        })}
      />
    </div>
  );
}
