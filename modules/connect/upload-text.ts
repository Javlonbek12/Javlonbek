import { fromDateString } from "@/lib/dates";
import type { ConnectKind } from "@/lib/generated/prisma/enums";
import { dateFormat, t, type TranslationKey } from "@/lib/i18n";
import { pluralWord } from "@/modules/reports/format";

import {
  CHANGING_KINDS,
  CHANGING_LOOKBACK_DAYS,
  PERIOD_RULE,
  TABLE_MAX_AGE_DAYS,
  type Block,
} from "./coverage";
import type { Gap } from "./date-gaps";
import type { Advice } from "./upload-advice";

// The sentences of the upload page and of the notice on the analytics page, in the current
// language: which period to export (upload-advice.ts) and which dates do not match
// (date-gaps.ts). Written for someone who has never seen the system: whole sentences, the dates
// spelled out («24 ноября»), the year only when it is not this one.

// «24 ноября»; «24 ноября 2025 г.» in another year than today's.
export function dayText(day: string, today: string) {
  return dateFormat({
    day: "numeric",
    month: "long",
    timeZone: "UTC",
    ...(day.slice(0, 4) !== today.slice(0, 4) ? { year: "numeric" } : {}),
  }).format(fromDateString(day));
}

// «ноябрь»; «ноябрь 2025 г.» in another year.
export function monthText(month: string, today: string) {
  return dateFormat({
    month: "long",
    timeZone: "UTC",
    ...(month.slice(0, 4) !== today.slice(0, 4) ? { year: "numeric" } : {}),
  }).format(fromDateString(`${month}-01`));
}

// «9–23 ноября», «28 октября – 3 ноября», one day: «24 ноября».
export function daysText(from: string, to: string, today: string) {
  if (from === to) return dayText(from, today);
  const otherYear = from.slice(0, 4) !== today.slice(0, 4) || to.slice(0, 4) !== today.slice(0, 4);
  return dateFormat({
    day: "numeric",
    month: "long",
    timeZone: "UTC",
    ...(otherYear ? { year: "numeric" } : {}),
  }).formatRange(fromDateString(from), fromDateString(to));
}

// «сегодня», «3 дня назад».
export function agoText(days: number) {
  return days <= 0
    ? t("connectData.ago.today")
    : t("connectData.ago.days", {
        count: `${days} ${pluralWord("connectData.words.days", days)}`,
      });
}

// The static rule of a kind, for the samples file («Что загружать»): the page has the dates.
export function periodRuleText(kind: ConnectKind) {
  const rule = PERIOD_RULE[kind];
  return t(
    `connect.samples.period.${
      CHANGING_KINDS.includes(kind) ? "changing" : rule === "rare" ? "records" : rule
    }`,
    { days: CHANGING_LOOKBACK_DAYS },
  );
}

// «Какой период брать» of a kind: the sentence to follow, and what explains it. A report that
// is not needed now says so first, and its period after that — for whoever loads it all the same.
export function adviceText(advice: Advice, today: string): { main: string; notes: string[] } {
  const period = periodText(advice, today);
  if (isOptional(advice) && isOptionalKind(advice.kind))
    return {
      main: t(`connectData.advice.optional.${advice.kind}`),
      notes: [t("connectData.advice.optional.still", { period: period.main }), ...period.notes],
    };
  return advice.either
    ? { main: period.main, notes: [...period.notes, t("connectData.advice.either")] }
    : period;
}

// Said as «не обязательно»: not needed and not loaded up to date anyway (what is fresh is
// simply fresh).
export const isOptional = (advice: Advice) => advice.optional && advice.status !== "fresh";

const OPTIONAL_KINDS = ["SU_VISIT", "SU_PERSON", "SU_VISIT_TIME"] as const;
const isOptionalKind = (kind: ConnectKind): kind is (typeof OPTIONAL_KINDS)[number] =>
  (OPTIONAL_KINDS as readonly ConnectKind[]).includes(kind);

function periodText(advice: Advice, today: string): { main: string; notes: string[] } {
  const day = (value: string) => dayText(value, today);
  const notes: string[] = [];
  const byId = advice.rule === "records" || advice.rule === "rare";
  const { take } = advice;
  if (advice.rule === "whole") {
    if (advice.kind === "SU_PERSON") notes.push(t("connectData.advice.whole.person"));
    if (advice.status === "none" || !advice.through)
      return { main: t("connectData.advice.whole.take"), notes };
    const loaded = { day: day(advice.through), age: agoText(advice.age ?? 0) };
    return {
      main:
        advice.status === "due"
          ? t("connectData.advice.whole.old", { ...loaded, max: TABLE_MAX_AGE_DAYS })
          : t("connectData.advice.whole.fresh", loaded),
      notes,
    };
  }
  if (advice.rule === "month") {
    if (take?.type !== "months" || !take.months.length)
      return {
        main: t("connectData.advice.months.fresh", {
          month: monthText((advice.through ?? today).slice(0, 7), today),
          through: day(advice.through ?? today),
        }),
        notes,
      };
    const list = take.months.map((m) =>
      t(
        m.loadedTo && m.whole
          ? "connectData.advice.months.again"
          : m.whole
            ? "connectData.advice.months.whole"
            : "connectData.advice.months.soFar",
        {
          month: monthText(m.month, today),
          from: day(m.from),
          to: day(m.to),
          loaded: m.loadedTo ? day(m.loadedTo) : "",
        },
      ),
    );
    if (take.months.length > 1) notes.push(t("connectData.advice.months.each"));
    return { main: t("connectData.advice.months.take", { list: list.join("; ") }), notes };
  }
  // A range of days.
  if (!take || take.type !== "range") {
    const through = advice.through ? day(advice.through) : "";
    const from = advice.next ? day(advice.next) : "";
    if (advice.lookback)
      notes.push(t("connectData.advice.take.lookback", { days: CHANGING_LOOKBACK_DAYS }));
    return {
      main: t(
        advice.rule === "rare" ? "connectData.advice.fresh.rare" : "connectData.advice.fresh.range",
        { through, from },
      ),
      notes,
    };
  }
  const main =
    take.from === take.to
      ? t("connectData.advice.take.day", { day: day(take.to) })
      : t("connectData.advice.take.range", { from: day(take.from), to: day(take.to) });
  if (advice.status === "none")
    notes.push(
      advice.linedUp
        ? t("connectData.advice.take.linedUp", { from: day(take.from) })
        : t("connectData.advice.take.firstTime"),
    );
  else if (advice.lookback)
    notes.push(t("connectData.advice.take.lookback", { days: CHANGING_LOOKBACK_DAYS }));
  else if (advice.rule !== "rare" && take.from !== take.to)
    notes.push(t("connectData.advice.take.again", { day: day(take.from) }));
  if (byId) notes.push(t("connectData.advice.take.byId"));
  return { main, notes };
}

// The blocks of the analytics page under the titles they have there.
const BLOCK_TITLE: Record<Block, TranslationKey> = {
  visits: "connect.section.visits",
  mv: "connect.section.mv",
  oos: "connect.section.oos",
  orderSales: "connect.oos.salesTitle",
  recovery: "connect.recovery.title",
  followUp: "connect.recovery.followTitle",
  oosPath: "connect.oosPath.title",
  routes: "connect.routes.title",
  zoneSales: "connect.zoneSales.title",
  attention: "connect.attention.title",
  ism: "connect.section.ism",
};
export const blockTitle = (block: Block) => t(BLOCK_TITLE[block]);

const kindName = (kind: ConnectKind) => t(`connect.kinds.${kind}`);
const names = (kinds: ConnectKind[]) => kinds.map(kindName).join(", ");

// A finding in words: what is missing, why it is seen, which blocks are incomplete and what to
// upload to fix it.
export function gapText(
  gap: Gap,
  today: string,
): { title: string; detail: string; blocks: string[]; fix: string } {
  const kind = kindName(gap.kind);
  const range = gap.from && gap.to ? daysText(gap.from, gap.to, today) : "";
  const loaded = gap.loaded ? dayText(gap.loaded, today) : "";
  const month = gap.from ? monthText(gap.from.slice(0, 7), today) : "";
  const against = names(gap.against);
  const rule = PERIOD_RULE[gap.kind];
  const blocks = gap.blocks.map(blockTitle);
  const via = gap.viaRoute ? ` ${t("connectData.gaps.viaRoute")}` : "";
  // The visit-time report next to data the route analysis does not cover.
  const needsRoute =
    gap.kind === "ROUTE" && gap.against.includes("SU_VISIT_TIME")
      ? ` ${t("connectData.gaps.timesNeedRoute")}`
      : "";
  // The times of the visits come from either report: the one this team exports is named
  // first, the other is offered where it is not the report already in use.
  const eitherReport =
    gap.viaRoute && (gap.kind === "SU_VISIT" || gap.type === "none")
      ? t("connectData.gaps.fix.visitTimes", {
          times: kindName("SU_VISIT_TIME"),
          detail: kindName("SU_VISIT"),
          range,
        })
      : null;
  const fixRange =
    eitherReport ??
    t(rule === "days" ? "connectData.gaps.fix.days" : "connectData.gaps.fix.records", {
      kind,
      range,
    });
  switch (gap.type) {
    case "none":
      return {
        title: t("connectData.gaps.none.title", { kind }),
        detail: t("connectData.gaps.none.detail", { against, range }) + via,
        blocks,
        // No visits of Smart Up at all: the route analysis with the visit times, or the detail.
        fix:
          gap.kind === "SU_VISIT" && !gap.viaRoute
            ? t("connectData.gaps.fix.visits", {
                times: kindName("SU_VISIT_TIME"),
                detail: kindName("SU_VISIT"),
                range,
              })
            : fixRange,
      };
    case "tail":
      return {
        title: t("connectData.gaps.missing", { kind, range }),
        detail:
          t("connectData.gaps.tail", { loaded, against, to: dayText(gap.to!, today) }) +
          via +
          needsRoute,
        blocks,
        fix:
          gap.kind === "ROUTE"
            ? t("connectData.gaps.fix.monthSoFar", { month, to: dayText(gap.to!, today) })
            : fixRange,
      };
    case "head":
      return {
        title: t("connectData.gaps.missing", { kind, range }),
        detail:
          t("connectData.gaps.head", { loaded, against, from: dayText(gap.from!, today) }) + via,
        blocks,
        fix: fixRange,
      };
    case "hole":
      return {
        title: t("connectData.gaps.hole.title", { kind, range }),
        detail: t("connectData.gaps.hole.detail", { against }) + via,
        blocks,
        fix: fixRange,
      };
    case "month":
      return {
        title: t("connectData.gaps.month.title", { month }),
        detail: t("connectData.gaps.month.detail", { against }) + needsRoute,
        blocks,
        fix: t("connectData.gaps.fix.month", { month }),
      };
    case "monthPartial":
      return {
        title: t("connectData.gaps.monthPartial.title", { month, loaded }),
        detail: t("connectData.gaps.monthPartial.detail", { loaded }),
        blocks,
        fix: t("connectData.gaps.fix.month", { month }),
      };
    case "export":
      return {
        title: t("connectData.gaps.export.title", { kind, loaded }),
        detail: t("connectData.gaps.export.detail", { loaded, to: dayText(gap.to!, today) }),
        blocks,
        fix: t("connectData.gaps.fix.export", { kind }),
      };
    case "table":
      return {
        title: t("connectData.gaps.none.title", { kind }),
        detail: t(`connectData.gaps.table.${gap.kind === "CLIENT" ? "CLIENT" : "SU_POSITION"}`),
        blocks,
        fix: t("connectData.gaps.fix.whole", { kind }),
      };
    case "tableOld":
      return {
        title: t("connectData.gaps.tableOld.title", { kind, age: agoText(gap.age ?? 0) }),
        detail: t("connectData.gaps.tableOld.detail", { max: TABLE_MAX_AGE_DAYS }),
        blocks,
        fix: t("connectData.gaps.fix.whole", { kind }),
      };
    case "legacy":
      return {
        title: t("connectData.gaps.legacy.title", { range }),
        detail: t("connectData.gaps.legacy.detail"),
        blocks,
        fix: t("connectData.gaps.fix.days", { kind, range }),
      };
  }
}
