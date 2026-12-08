import { fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { UrlForm } from "./url-form";
import { useUrlText } from "./url-state";

// next/form needs the app router; a plain form does here (its own props left off).
vi.mock("next/form", () => ({
  default: (props: React.ComponentProps<"form"> & { replace?: boolean; scroll?: boolean }) => {
    const rest = { ...props };
    delete rest.replace;
    delete rest.scroll;
    return <form {...rest} />;
  },
}));

const address = vi.hoisted(() => ({ query: "" }));
const replace = vi.hoisted(() => vi.fn());
vi.mock("next/navigation", () => ({
  usePathname: () => "/planograms/prices",
  useSearchParams: () => new URLSearchParams(address.query),
  useRouter: () => ({ replace }),
}));

describe("UrlForm", () => {
  // The page as the server draws it for `status`.
  const page = (status: string) => (
    <UrlForm action="/tasks" query={`status=${status}`}>
      <select name="status" aria-label="Статус" defaultValue={status}>
        <option value="active">Активные</option>
        <option value="all">Все</option>
        <option value="DONE">Выполнена</option>
      </select>
    </UrlForm>
  );
  const select = () => screen.getByRole<HTMLSelectElement>("combobox", { name: "Статус" });

  it("keeps the fields after its own sending and draws them anew after «Назад»", () => {
    const view = render(page("all"));
    const field = select();
    fireEvent.change(field, { target: { value: "DONE" } });
    fireEvent.submit(field.form!);
    // The page answers with what the form sent: the same field, untouched.
    view.rerender(page("DONE"));
    expect(select()).toBe(field);
    expect(select().value).toBe("DONE");

    // «Назад» inside the page: the page comes with the earlier query, the field shows it.
    view.rerender(page("all"));
    expect(select()).not.toBe(field);
    expect(select().value).toBe("all");
  });

  it("draws the fields anew after a link changes the query", () => {
    const view = render(page("all"));
    view.rerender(page("active"));
    expect(select().value).toBe("active");
  });
});

describe("useUrlText", () => {
  afterEach(() => {
    address.query = "";
    replace.mockClear();
    vi.restoreAllMocks();
    window.history.replaceState(null, "", "/");
  });

  function Search({ server }: { server?: boolean }) {
    const [value, setValue] = useUrlText("q", { server });
    return (
      <input aria-label="Поиск" value={value} onChange={(event) => setValue(event.target.value)} />
    );
  }
  const input = () => screen.getByRole<HTMLInputElement>("textbox", { name: "Поиск" });

  it("starts from the address and replaces it while typing", () => {
    const history = vi.spyOn(window.history, "replaceState");
    address.query = "q=BOH";
    const view = render(<Search />);
    expect(input().value).toBe("BOH");

    fireEvent.change(input(), { target: { value: "BOHE" } });
    expect(history).toHaveBeenLastCalledWith(null, "", "/planograms/prices?q=BOHE");
    fireEvent.change(input(), { target: { value: "BOHEM" } });
    // The address catches up with an earlier letter: typing goes on.
    address.query = "q=BOHE";
    view.rerender(<Search />);
    expect(input().value).toBe("BOHEM");

    // Emptied: the key leaves the address.
    fireEvent.change(input(), { target: { value: "" } });
    expect(history).toHaveBeenLastCalledWith(null, "", "/planograms/prices");
  });

  it("follows the address when it changes from elsewhere", () => {
    address.query = "q=BOH";
    const view = render(<Search />);
    address.query = "";
    view.rerender(<Search />);
    expect(input().value).toBe("");
  });

  it("goes through the router when the page reads the value", () => {
    render(<Search server />);
    fireEvent.change(input(), { target: { value: "1" } });
    expect(replace).toHaveBeenCalledWith("/planograms/prices?q=1", { scroll: false });
  });
});
