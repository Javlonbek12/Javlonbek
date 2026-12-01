import { render, screen, within } from "@testing-library/react";
import { describe, expect, it } from "vitest";

import { EMPTY_COVERAGE, UPLOAD_KINDS } from "@/modules/connect/coverage";
import { findGaps, matchedThrough, periodGaps } from "@/modules/connect/date-gaps";
import { uploadAdvice } from "@/modules/connect/upload-advice";
import { coverageOf, dayRows, loadedOn } from "@/tests/helpers/connect-coverage";

import { DateNotice } from "./date-notice";
import { DatesCard, UploadGuide, type KindFile } from "./upload-guide";

// Synthetic data only. 1 December 2026 is a Tuesday.
const TODAY = "2026-12-01";
const when = (date: Date) => date.toISOString().slice(0, 10);
// Everything of November, with the sales loaded only up to the 21st.
const loaded = () => {
  const field = dayRows("2026-11-02", "2026-11-30", 1000);
  const coverage = coverageOf(
    {
      SU_VISIT: field,
      VISIT: field,
      OOS: field,
      ORDER: dayRows("2026-11-02", "2026-11-30", 150),
      SALE: dayRows("2026-09-01", "2026-11-21", 1500, [7]),
    },
    {
      routeMonths: { "2026-11": "2026-11-30" },
      kinds: { CLIENT: loadedOn("2026-10-20"), SU_POSITION: loadedOn("2026-11-30") },
    },
  );
  return coverage;
};
const guide = (coverage = loaded(), extra: Partial<Parameters<typeof UploadGuide>[0]> = {}) => (
  <UploadGuide
    advice={uploadAdvice(coverage, TODAY)}
    gaps={findGaps(coverage, TODAY)}
    loaded={new Map([["SALE", { count: 4200, at: new Date("2026-11-22T05:00:00Z") }]])}
    coverage={coverage}
    files={new Map()}
    uploaders={new Map([["SALE", "Тестовый сотрудник 1"]])}
    steps={{}}
    today={TODAY}
    when={when}
    stepsMax={600}
    {...extra}
  />
);
const block = (name: string) => screen.getByRole("heading", { name, level: 4 }).closest("li")!;

describe("the dates card of the upload page", () => {
  it("lists what does not match, with the blocks and what to upload", () => {
    const coverage = loaded();
    render(
      <DatesCard
        gaps={findGaps(coverage, TODAY)}
        matched={matchedThrough(coverage, TODAY)}
        today={TODAY}
        empty={false}
      />,
    );
    expect(screen.getByRole("heading", { name: "Даты не сходятся" })).toBeInTheDocument();
    const item = screen
      .getByText("Продажи (отчёт по продажам): нет за 23–30 ноября")
      .closest("li")!;
    expect(item).toHaveTextContent("Загружено по 21 ноября. А по 30 ноября уже есть:");
    expect(item).toHaveTextContent("Неполные блоки аналитики: Продажи после заказа (3 дня)");
    expect(item).toHaveTextContent("Что загрузить: Продажи (отчёт по продажам) — за 23–30 ноября.");
    // An old table is told, not counted as a date that does not match.
    const note = screen.getByText("К сведению").parentElement!;
    expect(
      within(note).getByText(/Клиенты Smart Up \(база точек\): загружено 42 дня назад/),
    ).toBeInTheDocument();
  });

  it("says so when everything matches, and when the data does not reach yesterday", () => {
    const coverage = coverageOf({
      SU_VISIT: dayRows("2026-11-02", "2026-11-23", 1000),
      VISIT: dayRows("2026-11-02", "2026-11-23", 1000),
      OOS: dayRows("2026-11-02", "2026-11-23", 1000),
      ORDER: dayRows("2026-11-02", "2026-11-23", 150),
    });
    const { unmount } = render(
      <DatesCard
        gaps={findGaps(coverage, TODAY)}
        matched={matchedThrough(coverage, TODAY)}
        today={TODAY}
        empty={false}
      />,
    );
    expect(screen.getByText("Все данные сходятся по датам — по 23 ноября.")).toBeInTheDocument();
    expect(
      screen.getByText(/До вчерашнего дня \(30 ноября\) данные не доходят/),
    ).toBeInTheDocument();
    unmount();
    render(<DatesCard gaps={[]} matched={null} today={TODAY} empty />);
    expect(screen.getByText(/Данных пока нет/)).toBeInTheDocument();
  });
});

describe("«Что загружать»", () => {
  it("every kind has a block: the status, the period to take and both sample files", () => {
    render(guide());
    expect(screen.getAllByRole("heading", { level: 4 })).toHaveLength(UPLOAD_KINDS.length);
    expect(screen.getByRole("heading", { name: "Из Smart Up" })).toBeInTheDocument();
    expect(screen.getByRole("heading", { name: "Из Connect-бота" })).toBeInTheDocument();
    const sales = block("Продажи (отчёт по продажам)");
    expect(within(sales).getByText("не сходится по датам")).toBeInTheDocument();
    expect(within(sales).getByText("Возьмите с 21 ноября по 30 ноября.")).toBeInTheDocument();
    expect(sales).toHaveTextContent(
      "Не сходится по датам: Продажи (отчёт по продажам): нет за 23–30 ноября",
    );
    expect(sales).toHaveTextContent("Сейчас загружено: строк: 4 200");
    expect(sales).toHaveTextContent("загрузил(а) Тестовый сотрудник 1");
    expect(sales).toHaveTextContent("При загрузке: заменяет данные за дни файла");
    // No file is kept yet: said in words; the sample with made-up rows is always there.
    expect(sales).toHaveTextContent(
      "Последний загруженный файл появится здесь после первой загрузки.",
    );
    expect(
      within(sales).getByRole("link", { name: /Скачать образец с колонками: Продажи/ }),
    ).toHaveAttribute("href", "/api/connect/samples?kind=SALE");
    // The other statuses.
    expect(
      within(block("Market Visit (анкеты визитов)")).getByText("актуально"),
    ).toBeInTheDocument();
    expect(
      within(block("Клиенты Smart Up (база точек)")).getByText("пора обновить"),
    ).toBeInTheDocument();
    expect(within(block("Заявки на оплату ISM")).getByText("не загружено")).toBeInTheDocument();
    // What is in no block of the analytics says so.
    expect(block("Аудит BDM (совместные визиты)")).toHaveTextContent(
      "В цифры аналитики эти данные пока не входят",
    );
  });

  it("the last uploaded file: its name, size, who and when, and the link to it", () => {
    const file: KindFile = {
      fileName: "Тестовая выгрузка 23.11.2026.xlsx",
      sizeBytes: 2_621_440,
      createdAt: new Date("2026-11-23T13:00:00Z"),
      user: "Тестовый сотрудник 1",
    };
    render(guide(loaded(), { files: new Map([["SALE", file]]) }));
    const sales = block("Продажи (отчёт по продажам)");
    expect(
      within(sales).getByRole("link", { name: /Скачать последний загруженный файл: Продажи/ }),
    ).toHaveAttribute("href", "/api/connect/source?kind=SALE");
    expect(sales).toHaveTextContent("Тестовая выгрузка 23.11.2026.xlsx");
    expect(sales).toHaveTextContent("2,5 МБ · 2026-11-23 · загрузил(а) Тестовый сотрудник 1");
  });

  it("the owner's steps are shown to everyone; only the owner has the editor", () => {
    const steps = { SALE: "Отчёты → Продажи\nКнопка «Excel»" };
    const { unmount } = render(guide(loaded(), { steps }));
    const sales = block("Продажи (отчёт по продажам)");
    expect(sales).toHaveTextContent("Как выгрузить: Отчёты → Продажи");
    expect(screen.queryByText("Изменить шаги")).not.toBeInTheDocument();
    // A kind without steps says nothing about them to those who cannot write them.
    expect(block("Заказы")).not.toHaveTextContent("Как выгрузить");
    unmount();
    render(guide(loaded(), { steps, saveSteps: async () => {} }));
    const mine = block("Продажи (отчёт по продажам)");
    expect(within(mine).getByText("Изменить шаги")).toBeInTheDocument();
    const field = within(mine).getByRole("textbox", { name: /Как выгрузить этот файл/ });
    expect(field).toHaveValue("Отчёты → Продажи\nКнопка «Excel»");
    expect(field).toHaveAttribute("maxlength", "600");
    expect(within(block("Заказы")).getByText("Добавить свои шаги")).toBeInTheDocument();
  });

  it("with nothing loaded every kind says what to take first", () => {
    render(guide(EMPTY_COVERAGE, { loaded: new Map(), uploaders: new Map() }));
    expect(screen.getAllByText("не загружено")).toHaveLength(UPLOAD_KINDS.length);
    const visits = block("Визиты Smart Up (детализация)");
    expect(within(visits).getByText("Возьмите с 1 ноября по 30 ноября.")).toBeInTheDocument();
    expect(visits).toHaveTextContent("Сейчас загружено: ничего");
  });

  it("with the route analysis and the visit times the detail is «не обязательно»", () => {
    const field = dayRows("2026-11-02", "2026-11-30", 1000);
    const coverage = coverageOf(
      {
        SU_VISIT_TIME: dayRows("2026-11-02", "2026-11-30", 3000, [7]),
        VISIT: field,
        OOS: field,
        ORDER: dayRows("2026-11-02", "2026-11-30", 150),
      },
      {
        routeMonths: { "2026-11": "2026-11-30" },
        kinds: { CLIENT: loadedOn("2026-11-30"), SU_POSITION: loadedOn("2026-11-30") },
      },
    );
    // Nothing about the visit detail in the card: everything matches.
    const card = render(
      <DatesCard
        gaps={findGaps(coverage, TODAY)}
        matched={matchedThrough(coverage, TODAY)}
        today={TODAY}
        empty={false}
      />,
    );
    expect(screen.getByText("Все данные сходятся по датам — по 30 ноября.")).toBeInTheDocument();
    card.unmount();
    render(guide(coverage, { loaded: new Map(), uploaders: new Map() }));
    // The team's own two reports about the visits come first on the list.
    expect(
      screen
        .getAllByRole("heading", { level: 4 })
        .slice(0, 3)
        .map((h) => h.textContent),
    ).toEqual([
      "Анализ маршрута Smart Up (визиты TSM и DR по дням)",
      "Визиты Smart Up (время визитов)",
      "Визиты Smart Up (детализация)",
    ]);
    const times = block("Визиты Smart Up (время визитов)");
    expect(within(times).getByText("актуально")).toBeInTheDocument();
    expect(times).toHaveTextContent("Откуда: Smart Up — «Конструктор отчётов»");
    expect(times).toHaveTextContent("При загрузке: заменяет данные за дни файла");
    expect(
      within(times).getByRole("link", { name: /Скачать образец с колонками: Визиты Smart Up/ }),
    ).toHaveAttribute("href", "/api/connect/samples?kind=SU_VISIT_TIME");
    // The detail and its sheet of totals: not needed, said without an alarm, the period kept.
    const detail = block("Визиты Smart Up (детализация)");
    expect(within(detail).getByText("не обязательно")).toBeInTheDocument();
    expect(within(detail).queryByText("не загружено")).not.toBeInTheDocument();
    expect(detail).toHaveTextContent("Загружать не обязательно: план и факт визитов берутся");
    expect(detail).toHaveTextContent("Если всё же загружаете, период такой. Возьмите с 2 ноября");
    expect(
      within(block("Сотрудники Smart Up (итоги по ТСМ)")).getByText("не обязательно"),
    ).toBeInTheDocument();
  });

  it("the times missing for some days are named at the report, not at the detail", () => {
    const field = dayRows("2026-11-02", "2026-11-30", 1000);
    const coverage = coverageOf(
      {
        SU_VISIT_TIME: dayRows("2026-11-02", "2026-11-21", 3000, [7]),
        VISIT: field,
        OOS: field,
        ORDER: dayRows("2026-11-02", "2026-11-30", 150),
      },
      { routeMonths: { "2026-11": "2026-11-30" } },
    );
    render(guide(coverage, { loaded: new Map(), uploaders: new Map() }));
    const times = block("Визиты Smart Up (время визитов)");
    expect(within(times).getByText("не сходится по датам")).toBeInTheDocument();
    expect(times).toHaveTextContent(
      "Не сходится по датам: Визиты Smart Up (время визитов): нет за 23–30 ноября",
    );
    expect(within(times).getByText("Возьмите с 21 ноября по 30 ноября.")).toBeInTheDocument();
    expect(
      within(block("Визиты Smart Up (детализация)")).getByText("не обязательно"),
    ).toBeInTheDocument();
  });
});

describe("the notice of the analytics page", () => {
  it("names the data, its days and the blocks; nothing when the dates match", () => {
    const coverage = loaded();
    const gaps = periodGaps(
      findGaps(coverage, TODAY),
      { from: "2026-11-23", to: "2026-11-29" },
      TODAY,
      "exec",
    );
    const { unmount, container } = render(<DateNotice gaps={gaps} today={TODAY} canUpload />);
    const notice = screen.getByRole("note");
    expect(notice).toHaveTextContent("За этот период не все данные сходятся по датам");
    expect(notice).toHaveTextContent(
      "Продажи (отчёт по продажам): нет за 23–28 ноября. Неполные блоки: Продажи после заказа (3 дня) · Путь OOS: от проверки до продажи · Продажи по зонам · Требует внимания.",
    );
    // The link is for the screen, not for the printed sheet.
    const link = within(notice).getByRole("link");
    expect(link).toHaveAttribute("href", "/connect/import#dates");
    expect(link).toHaveClass("print:hidden");
    expect(container.querySelector("[role=note]")).not.toHaveClass("print:hidden");
    unmount();
    // Who cannot upload is told whom to ask; a period without gaps has no notice.
    const again = render(<DateNotice gaps={gaps} today={TODAY} canUpload={false} />);
    expect(screen.queryByRole("link")).not.toBeInTheDocument();
    expect(screen.getByText(/Догрузить данные может тот/)).toBeInTheDocument();
    again.unmount();
    const none = render(<DateNotice gaps={[]} today={TODAY} canUpload />);
    expect(none.container).toBeEmptyDOMElement();
  });
});
