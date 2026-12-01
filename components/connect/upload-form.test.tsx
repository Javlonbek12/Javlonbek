import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

import type { ConnectUploadResult } from "@/app/(app)/connect/actions";

import { ConnectUploadForm } from "./upload-form";

const push = vi.fn();
vi.mock("next/navigation", () => ({ useRouter: () => ({ push }) }));

// What the server answers for each file, by its name.
const ANSWERS: Record<string, ConnectUploadResult> = {
  "good.xlsx": { error: null, lines: ["good.xlsx|OOS|5|0|0|0||2026-11-02|2026-11-06|0||0"] },
  "times.xlsx": {
    error: null,
    lines: ["times.xlsx|SU_VISIT_TIME|40|0|0|0||2026-11-02|2026-11-06|0|0|0"],
  },
  "unknown.xlsx": { error: "unknown", lines: [] },
  "samples.xlsx": { error: "sample", lines: [] },
  "denied.xlsx": { error: "forbidden", lines: [] },
};
const action = vi.fn(async (form: FormData) => ANSWERS[(form.get("files") as File).name]!);

async function upload(...names: string[]) {
  render(<ConnectUploadForm action={action} />);
  const input = screen.getByLabelText("Файлы Excel");
  fireEvent.change(input, {
    target: { files: names.map((name) => new File(["x"], name)) },
  });
  // (Submitted as the form: jsdom does not see the files given this way as the field filled.)
  fireEvent.submit(input.closest("form")!);
  await waitFor(() => expect(screen.getByRole("button", { name: "Загрузить" })).toBeEnabled());
}
const doneLines = () =>
  new URLSearchParams(String(push.mock.calls[0]![0]).split("?")[1]).get("done")!.split("\n");

describe("the upload form of Connect", () => {
  beforeEach(() => {
    push.mockClear();
    action.mockClear();
  });

  it("a file the server does not know does not stop the files chosen with it", async () => {
    await upload("good.xlsx", "unknown.xlsx", "samples.xlsx", "times.xlsx");
    // Every file was sent, one per request.
    expect(action).toHaveBeenCalledTimes(4);
    expect(push).toHaveBeenCalledTimes(1);
    expect(doneLines()).toEqual([
      "good.xlsx|OOS|5|0|0|0||2026-11-02|2026-11-06|0||0",
      "unknown.xlsx|!unknown",
      "samples.xlsx|!sample",
      "times.xlsx|SU_VISIT_TIME|40|0|0|0||2026-11-02|2026-11-06|0|0|0",
    ]);
    // What was not loaded is said on the page the form goes to, not as the form's own error.
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
  });

  it("when nothing at all was loaded it is the error, with each file named", async () => {
    await upload("unknown.xlsx", "samples.xlsx");
    expect(push).not.toHaveBeenCalled();
    const alert = screen.getByRole("alert");
    expect(alert).toHaveTextContent("unknown.xlsx: Файл не похож на выгрузку Connect-бота");
    expect(alert).toHaveTextContent("samples.xlsx: Это файл образцов");
  });

  it("an error of the upload itself still stops it, after what was loaded", async () => {
    await upload("good.xlsx", "denied.xlsx", "times.xlsx");
    expect(action).toHaveBeenCalledTimes(2);
    expect(doneLines()).toEqual(["good.xlsx|OOS|5|0|0|0||2026-11-02|2026-11-06|0||0"]);
    expect(screen.getByRole("alert")).toHaveTextContent(
      "denied.xlsx: Загружать данные могут владелец и руководители.",
    );
  });
});
