import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";

import { TaskFilterForm } from "./task-filters";

// next/form needs the app router; a plain form does here (its own props left off).
vi.mock("next/form", () => ({
  default: (props: React.ComponentProps<"form"> & { replace?: boolean; scroll?: boolean }) => {
    const rest = { ...props };
    delete rest.replace;
    delete rest.scroll;
    return <form {...rest} />;
  },
}));

const more = () => screen.getByRole("button", { name: /Ещё фильтры/ });

describe("«Ещё фильтры»", () => {
  const form = (activeCount: number, query = "") => (
    <TaskFilterForm query={query} q="" activeCount={activeCount} hidden={{}} main={null}>
      <select name="status" aria-label="Статус" defaultValue="active">
        <option value="active">Активные</option>
      </select>
    </TaskFilterForm>
  );

  it("comes back open while one of its filters is set (after «Назад»)", () => {
    render(form(1, "status=all"));
    expect(more()).toHaveAttribute("aria-expanded", "true");
  });

  it("is closed with none set, and opens by itself when one is set from elsewhere", () => {
    const view = render(form(0));
    expect(more()).toHaveAttribute("aria-expanded", "false");
    fireEvent.click(more());
    expect(more()).toHaveAttribute("aria-expanded", "true");
    fireEvent.click(more());
    view.rerender(form(2, "priority=HIGH&status=all"));
    expect(more()).toHaveAttribute("aria-expanded", "true");
  });
});
