import { ArrowRight, Factory, Flag, Lightbulb, Store } from "lucide-react";
import Link from "next/link";
import { Fragment, type ReactNode } from "react";

import { Card } from "@/components/ui/card";
import { t, type TranslationKey } from "@/lib/i18n";
import { cn } from "@/lib/utils";
import { launchesHref, type LaunchFilters } from "@/modules/launches/filters";
import type { Launch } from "@/modules/launches/compute";
import {
  INSIGHT_WINDOWS,
  MIN_REGION_BASE,
  per100,
  placeRegions,
  type Insights,
  type Suggestion,
  type Verdict,
} from "@/modules/launches/insights";
import {
  dec,
  int,
  launchName,
  launchShort,
  shortDate,
  unitLabel,
  vol,
} from "@/modules/launches/texts";

import {
  Glyph,
  Glyphs,
  HIGHLIGHT,
  NumbersTable,
  Question,
  QUIET,
  seqFill,
  Tip,
} from "./insight-parts";
import { Info } from "./parts";

// «Главное»: the launch in eight plain questions, each a big picture, one sentence and a verdict.
// The numbers come from modules/launches/insights.ts; here they are only worded and drawn.

const p100 = (share: number | null) => String(per100(share) ?? "—");
const days = (value: number | null) => (value === null ? "—" : int(Math.round(value)));
const key = (k: string) => `launches.insights.${k}` as TranslationKey;

export function InsightsView({ f, data }: { f: LaunchFilters; data: Insights }) {
  const { launch, window } = data;
  const others = t(key(`others.${launch.kind}`));
  const href = (path: string, extra: Record<string, string | string[] | null> = {}) =>
    launchesHref(path, f, { l: launch.id, ...extra });
  const skip = data.complete
    ? t(key("noData"))
    : t(key("waitingBlock"), { days: data.available, window });
  return (
    <div className="grid gap-4 lg:grid-cols-2 [&>*]:min-w-0">
      <Glyphs />
      <RaceBlock data={data} f={f} className="lg:col-span-2" />
      <ListingBlock data={data} f={f} others={others} more={href("/launches/card")} skip={skip} />
      <RepeatBlock data={data} f={f} others={others} more={href("/launches/card")} skip={skip} />
      <SpeedBlock
        data={data}
        f={f}
        others={others}
        more={launchesHref("/launches", f, {
          view: launch.kind === "cohort" ? "cohort" : null,
          sort: "tt50",
          dir: "asc",
        })}
        skip={skip}
        className="lg:col-span-2"
      />
      <RegionsBlock
        data={data}
        f={f}
        more={href("/launches/execution")}
        skip={skip}
        className="lg:col-span-2"
      />
      <BackwallBlock data={data} f={f} more={href("/launches/card", { cut: "bw" })} skip={skip} />
      <PipeBlock data={data} f={f} others={others} more={href("/launches/channels")} skip={skip} />
      <NextBlock data={data} className="lg:col-span-2" />
    </div>
  );
}

type BlockProps = {
  data: Insights;
  f: LaunchFilters;
  others?: string;
  more?: string;
  skip?: string;
  className?: string;
};

// A sentence by the verdict, or the plain one when there is nothing to compare with.
const worded = (block: string, verdict: Verdict | null, values: Record<string, string | number>) =>
  t(key(`${block}.${verdict ?? "plain"}`), values);

// ---- 1. The race ----

function RaceBlock({ data, f, className }: BlockProps) {
  const race = data.race;
  const title = t(key("race.question"));
  if (!race) return <Question title={title} skip={t(key("race.noData"))} className={className} />;
  const mine = race.lanes.find((l) => l.newest)!;
  const date = shortDate(race.newest.id.slice(2));
  const pos = (share: number) =>
    `clamp(0.75rem, ${(share * 100).toFixed(2)}%, calc(100% - 0.75rem))`;
  return (
    <Question
      title={title}
      verdict={race.verdict}
      sentence={t(key(`race.${race.verdict ?? "usual"}`), {
        day: race.day,
        date,
        value: p100(mine.pct),
        avg: p100(race.average),
      })}
      term={t(key("race.term"), { day: race.day })}
      info={<Info metric="listingAt" f={f} />}
      more={launchesHref("/launches/compare", f, {
        l: race.lanes.map((l) => l.launch.id),
        base: race.newest.id,
      })}
      className={className}
      table={
        <NumbersTable
          head={[
            t(key("race.colWave")),
            t(key("race.colValue")),
            t(key("race.colShops")),
            t(key("race.colBase")),
          ]}
          rows={race.lanes.map((l) => [
            launchName(l.launch),
            p100(l.pct),
            int(l.listed),
            int(l.base),
          ])}
        />
      }
    >
      <figure className="flex flex-col gap-2">
        <div className="grid grid-cols-[auto_minmax(0,1fr)] gap-x-3 sm:gap-x-5">
          {race.lanes.map((l, row) => (
            <Fragment key={l.launch.id}>
              <div
                className="flex h-14 flex-col justify-center text-sm leading-tight"
                style={{ gridRow: row + 1, gridColumn: 1 }}
              >
                <span className={cn(l.newest && "font-semibold")}>{launchShort(l.launch)}</span>
                {l.newest && (
                  <span className="text-muted-foreground text-xs">
                    {t(key("race.now"), { days: l.available })}
                  </span>
                )}
              </div>
              <div className="relative h-14" style={{ gridRow: row + 1, gridColumn: 2 }}>
                <span className="bg-muted absolute inset-x-0 top-[60%] h-2 -translate-y-1/2 rounded-full" />
                {[0.25, 0.5, 0.75].map((x) => (
                  <span
                    key={x}
                    className="bg-border absolute top-[60%] h-3.5 w-px -translate-y-1/2"
                    style={{ left: `${x * 100}%` }}
                  />
                ))}
                <span
                  className={cn(
                    "absolute top-[60%] -translate-x-1/2 -translate-y-[calc(100%+0.6rem)] tabular-nums",
                    l.newest ? "text-base font-semibold" : "text-muted-foreground text-xs",
                  )}
                  style={{ left: pos(l.pct) }}
                >
                  {p100(l.pct)}
                </span>
                <Tip
                  focus
                  text={t(key("race.tip"), {
                    name: launchShort(l.launch),
                    day: race.day,
                    listed: int(l.listed),
                    base: int(l.base),
                    value: p100(l.pct),
                  })}
                  align={l.pct > 0.6 ? "end" : l.pct < 0.4 ? "start" : "center"}
                  className="absolute top-[60%] flex size-8 -translate-x-1/2 -translate-y-1/2 items-center justify-center rounded-full"
                  style={{ left: pos(l.pct) }}
                >
                  <span
                    className={cn(
                      "ring-card block rounded-full ring-2",
                      l.newest ? "size-5" : "size-3.5",
                    )}
                    style={{ background: l.newest ? HIGHLIGHT : QUIET }}
                  />
                </Tip>
              </div>
            </Fragment>
          ))}
          <span
            aria-hidden
            className="pointer-events-none relative"
            style={{ gridColumn: 2, gridRow: `1 / span ${race.lanes.length}` }}
          >
            <span
              className="border-muted-foreground absolute inset-y-2 border-l-[1.5px] border-dashed"
              style={{ left: `${race.average * 100}%` }}
            />
          </span>
          <div
            className="text-muted-foreground relative h-9 text-xs"
            style={{ gridColumn: 2, gridRow: race.lanes.length + 1 }}
          >
            <span className="absolute top-0 left-0">0</span>
            <span className="absolute top-0 right-0 flex items-center gap-1 whitespace-nowrap">
              <Flag className="size-3.5" aria-hidden />
              {t(key("race.finish"))}
            </span>
            <span
              className="absolute bottom-0 flex -translate-x-1/2 items-center gap-1 whitespace-nowrap"
              style={{ left: `clamp(3.5rem, ${race.average * 100}%, calc(100% - 3.5rem))` }}
            >
              <span
                aria-hidden
                className="border-muted-foreground h-3 border-l-[1.5px] border-dashed"
              />
              {t(key("race.average"), { value: p100(race.average) })}
            </span>
          </div>
        </div>
        <figcaption className="text-muted-foreground text-xs">
          {t(key("race.caption"), { day: race.day })}
        </figcaption>
      </figure>
    </Question>
  );
}

// ---- 2. How many shops ----

function ListingBlock({ data, f, others, more, skip }: BlockProps) {
  const l = data.listing;
  const title = t(key("listing.question"));
  if (!l) return <Question title={title} skip={skip} />;
  const value = per100(l.pct)!;
  return (
    <Question
      title={title}
      verdict={l.verdict}
      sentence={worded("listing", l.verdict, {
        value,
        avg: p100(l.average),
        others: others!,
      })}
      term={t(key("listing.term"), { window: data.window })}
      info={<Info metric="listingPct" f={f} />}
      more={more}
      table={
        <NumbersTable
          head={["", t(key("of100")), t(key("shops"))]}
          rows={[
            [t(key("listing.sells")), value, int(l.listed)],
            [t(key("listing.notYet")), 100 - value, int(l.base - l.listed)],
          ]}
        />
      }
    >
      <figure className="flex flex-wrap items-center gap-x-6 gap-y-3">
        <Tip
          text={t(key("listing.caption"), {
            listed: int(l.listed),
            base: int(l.base),
            window: data.window,
          })}
          align="start"
        >
          <span
            role="img"
            aria-label={`${value} ${t(key("of100"))}`}
            className="grid w-fit grid-cols-10 gap-1"
          >
            {Array.from({ length: 100 }, (_, i) => (
              <Glyph key={i} name="shop" filled={i < value} className="size-5 sm:size-6" />
            ))}
          </span>
        </Tip>
        <figcaption className="flex min-w-0 flex-col gap-2">
          <span className="leading-none">
            <span className="text-6xl font-semibold">{value}</span>
            <span className="text-muted-foreground ml-1 text-lg">{t(key("of100"))}</span>
          </span>
          <span className="flex items-center gap-2 text-sm">
            <Glyph name="shop" filled className="size-4" />
            {t(key("listing.sells"))}
          </span>
          <span className="flex items-center gap-2 text-sm">
            <Glyph name="shop" filled={false} className="size-4" />
            {t(key("listing.notYet"))}
          </span>
          <span className="text-muted-foreground max-w-56 text-xs">
            {t(key("listing.caption"), {
              listed: int(l.listed),
              base: int(l.base),
              window: data.window,
            })}
          </span>
        </figcaption>
      </figure>
    </Question>
  );
}

// ---- 3. Repeat ----

function DotGrid({ value }: { value: number }) {
  return (
    <span aria-hidden className="grid w-fit grid-cols-10 gap-[3px]">
      {Array.from({ length: 100 }, (_, i) => (
        <span
          key={i}
          className="size-[7px] rounded-full"
          style={i < value ? { background: HIGHLIGHT } : { boxShadow: `inset 0 0 0 1px ${QUIET}` }}
        />
      ))}
    </span>
  );
}

function RepeatBlock({ data, f, others, more, skip }: BlockProps) {
  const r = data.repeat;
  const title = t(key("repeat.question"));
  if (!r) return <Question title={title} skip={skip} />;
  const steps = [
    { id: "base", count: r.base },
    { id: "listed", count: r.listed },
    { id: "again", count: r.repeat2 },
    { id: "thrice", count: r.repeat3 },
  ].map((s) => ({
    ...s,
    label: t(key(`repeat.steps.${s.id}`)),
    value: per100(s.count / r.base)!,
  }));
  return (
    <Question
      title={title}
      verdict={r.verdict}
      sentence={worded("repeat", r.verdict, {
        value: p100(r.pct),
        avg: p100(r.average),
        others: others!,
      })}
      term={t(key("repeat.term"), { window: data.window })}
      info={<Info metric="repeat" f={f} />}
      more={more}
      table={
        <NumbersTable
          head={[t(key("repeat.colStep")), t(key("repeat.colShops")), t(key("repeat.colPer100"))]}
          rows={steps.map((s) => [s.label, int(s.count), s.value])}
        />
      }
    >
      <figure className="flex flex-col gap-2">
        <figcaption className="text-muted-foreground text-xs">
          {t(key("repeat.caption"), { window: data.window })}
        </figcaption>
        <ol className="grid grid-cols-2 gap-x-4 gap-y-4 sm:flex sm:flex-wrap sm:items-start sm:gap-x-2">
          {steps.map((s, i) => (
            <li key={s.id} className="flex items-start gap-2">
              {i > 0 && (
                <ArrowRight
                  className="text-muted-foreground mt-9 hidden size-4 shrink-0 sm:block"
                  aria-hidden
                />
              )}
              <Tip
                focus
                text={t(key("repeat.tip"), { label: s.label, count: int(s.count), value: s.value })}
                align={i < 2 ? "start" : "end"}
                className="flex flex-col gap-1.5"
              >
                <DotGrid value={s.value} />
                <span className="text-2xl leading-none font-semibold">
                  {s.value}
                  <span className="text-muted-foreground ml-1 text-xs font-normal">
                    {t(key("of100"))}
                  </span>
                </span>
                <span className="max-w-24 text-xs leading-tight">{s.label}</span>
              </Tip>
            </li>
          ))}
        </ol>
      </figure>
    </Question>
  );
}

// ---- 4. Who reached the shelves faster ----

const MEDALS = [
  "bg-amber-300 text-amber-950",
  "bg-zinc-300 text-zinc-900",
  "bg-orange-300 text-orange-950",
];

function SpeedBlock({ data, f, others, more, skip, className }: BlockProps) {
  const s = data.speed;
  const title = t(key("speed.question"));
  if (!s) return <Question title={title} skip={skip} className={className} />;
  const max = Math.max(1, ...s.rows.map((r) => r.days ?? 0));
  const sentence =
    s.days === null
      ? s.average !== null
        ? t(key("speed.notReached"), { window: data.window, avg: days(s.average), others: others! })
        : null
      : worded("speed", s.verdict, { days: days(s.days), avg: days(s.average), others: others! });
  // Equal days share a place (1, 1, 3).
  const placeOf = (d: number | null) =>
    d === null ? null : 1 + s.rows.filter((x) => x.days !== null && x.days < d).length;
  const label = (d: number | null) =>
    d === null
      ? t(key("speed.notReachedBar"), { window: data.window })
      : t(key("speed.days"), { days: int(d) });
  return (
    <Question
      title={title}
      verdict={s.verdict}
      sentence={sentence}
      term={t(key("speed.term"))}
      info={<Info metric="tt" f={f} />}
      more={more}
      className={className}
      table={
        <NumbersTable
          head={[t(key("speed.colPlace")), t(key("speed.colLaunch")), t(key("speed.colDays"))]}
          rows={s.rows.map((r) => [
            String(placeOf(r.days) ?? "—"),
            launchName(r.launch),
            label(r.days),
          ])}
        />
      }
    >
      <figure className="flex flex-col gap-2">
        <figcaption className="text-muted-foreground text-xs">{t(key("speed.caption"))}</figcaption>
        <ol className="flex flex-col gap-2">
          {s.rows.map((r) => {
            const place = placeOf(r.days);
            return (
              <li
                key={r.launch.id}
                className="grid grid-cols-[1.75rem_minmax(0,1fr)] items-center gap-x-2 gap-y-0.5 text-sm md:grid-cols-[1.75rem_minmax(0,14rem)_minmax(0,1fr)]"
              >
                <span
                  className={cn(
                    "inline-flex size-6 items-center justify-center rounded-full text-xs font-bold",
                    place !== null && place <= 3 ? MEDALS[place - 1] : "text-muted-foreground",
                  )}
                  aria-label={place ? t(key("speed.place"), { place }) : undefined}
                >
                  {place ?? "–"}
                </span>
                <span className="flex min-w-0 items-center gap-1.5">
                  <span
                    className={cn("truncate", r.chosen && "font-semibold")}
                    title={launchName(r.launch)}
                  >
                    {launchShort(r.launch)}
                  </span>
                  {r.chosen && (
                    <span className="bg-secondary text-secondary-foreground shrink-0 rounded px-1.5 text-[11px]">
                      {t(key("speed.chosen"))}
                    </span>
                  )}
                </span>
                <span className="col-start-2 flex h-6 min-w-0 items-center gap-2 md:col-start-3">
                  {r.days !== null && (
                    <Tip
                      text={t(key("speed.tip"), {
                        name: launchShort(r.launch),
                        value: label(r.days),
                      })}
                      align="start"
                      className="block h-5"
                      style={{ width: `calc(${r.days / max} * (100% - 5rem))` }}
                    >
                      <span
                        className="block h-full rounded-r-[4px]"
                        style={{ background: r.chosen ? HIGHLIGHT : QUIET }}
                      />
                    </Tip>
                  )}
                  <span
                    className={cn(
                      "shrink-0 tabular-nums",
                      r.days === null
                        ? "text-muted-foreground text-xs"
                        : r.chosen && "font-semibold",
                    )}
                  >
                    {label(r.days)}
                  </span>
                </span>
              </li>
            );
          })}
        </ol>
      </figure>
    </Question>
  );
}

// ---- 5. The tile map ----

function RegionsBlock({ data, f, more, skip, className }: BlockProps) {
  const g = data.regions;
  const title = t(key("regions.question"));
  if (!g) return <Question title={title} skip={skip} className={className} />;
  const list = (items: { name: string; pct: number }[]) =>
    items
      .map((r) => t(key("regions.item"), { name: r.name, value: p100(r.pct) }))
      .join(t(key("regions.and")));
  const best = new Set(g.best.map((r) => r.name));
  const worst = new Set(g.worst.map((r) => r.name));
  const { placed, cc, unplaced } = placeRegions(g.rows);
  const tip = (r: (typeof g.rows)[number]) =>
    t(key("regions.tip"), {
      name: r.name,
      listed: int(r.listed),
      base: int(r.base),
      value: p100(r.pct),
    });
  const mark = (name: string) =>
    best.has(name) ? (
      <span aria-label={t(key("regions.best"))}> ▲</span>
    ) : worst.has(name) ? (
      <span aria-label={t(key("regions.worst"))}> ▼</span>
    ) : null;
  const tile = (r: (typeof g.rows)[number], small = false, span = 1) => (
    <span
      className={cn(
        "flex items-center justify-center rounded-md p-0.5 sm:p-1",
        small ? "h-14 w-20" : span > 1 ? "aspect-[2/1] w-full" : "aspect-square w-full",
      )}
      style={{ background: seqFill(r.pct) }}
    >
      <span className="bg-card/90 text-foreground flex max-w-full min-w-0 flex-col items-center rounded px-0.5 py-0.5 text-center leading-tight lg:w-full">
        <span className={cn("text-[9px] lg:hidden", small && "lg:block")}>
          {small ? r.name : r.name.slice(0, 3)}
        </span>
        {!small && (
          <span className="hidden max-w-full text-[10px] [overflow-wrap:anywhere] lg:block">
            {r.name}
          </span>
        )}
        <span className="text-xs font-semibold whitespace-nowrap tabular-nums sm:text-sm">
          {p100(r.pct)}
          {mark(r.name)}
        </span>
      </span>
    </span>
  );
  return (
    <Question
      title={title}
      verdict={g.verdict}
      sentence={t(key("regions.sentence"), {
        best: list(g.best),
        worst: list(g.worst),
        country: p100(g.country),
      })}
      term={t(key("regions.term"), { window: data.window })}
      info={<Info metric="regionCoverage" f={f} />}
      more={more}
      className={className}
      table={
        <NumbersTable
          head={[
            t(key("regions.colRegion")),
            t(key("regions.colValue")),
            t(key("regions.colShops")),
            t(key("regions.colBase")),
          ]}
          rows={[...g.rows]
            .sort((a, b) => b.pct - a.pct)
            .map((r) => [r.name, p100(r.pct), int(r.listed), int(r.base)])}
        />
      }
    >
      <figure className="flex flex-col gap-3">
        <div className="flex flex-wrap items-end gap-4">
          <div
            role="img"
            aria-label={title}
            className="grid w-full max-w-[680px] grid-cols-8 gap-1 sm:gap-1.5"
          >
            {placed.map((r) => (
              <Tip
                key={r.name}
                focus
                text={tip(r)}
                align={r.col <= 2 ? "start" : r.col >= 7 ? "end" : "center"}
                className="block"
                style={{ gridColumn: `${r.col} / span ${r.span}`, gridRow: r.row }}
              >
                {tile(r, false, r.span)}
              </Tip>
            ))}
          </div>
          {cc.length > 0 && (
            <div className="flex flex-col gap-1">
              {cc.map((r) => (
                <Tip key={r.name} focus text={tip(r)} align="start" className="block w-fit">
                  {tile(r, true)}
                </Tip>
              ))}
              <span className="text-muted-foreground text-[11px]">{t(key("regions.cc"))}</span>
            </div>
          )}
        </div>
        {unplaced.length > 0 && (
          <p className="text-sm">
            <span className="text-muted-foreground">{t(key("regions.unplaced"))} </span>
            {unplaced.map((r) => `${r.name} — ${p100(r.pct)}`).join("; ")}
          </p>
        )}
        <figcaption className="flex flex-col gap-1.5">
          <span className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs">
            <span className="flex items-center gap-1.5">
              <span className="tabular-nums">0</span>
              <span
                className="h-2.5 w-32 rounded-full"
                style={{
                  background: `linear-gradient(to right, ${seqFill(0)}, ${seqFill(0.5)}, ${seqFill(1)})`,
                }}
              />
              <span className="tabular-nums">100</span>
              <span className="text-muted-foreground">{t(key("regions.legend"))}</span>
            </span>
            <span>▲ {t(key("regions.best"))}</span>
            <span>▼ {t(key("regions.worst"))}</span>
          </span>
          <span className="text-muted-foreground text-xs">
            {t(key("regions.caption"))} {t(key("regions.small"), { min: MIN_REGION_BASE })}
          </span>
        </figcaption>
      </figure>
    </Question>
  );
}

// ---- 6. Backwall ----

function BackwallBlock({ data, f, more, skip }: BlockProps) {
  const b = data.backwall;
  const title = t(key("backwall.question"));
  if (!b) return <Question title={title} skip={skip} />;
  const groups = [
    { id: "yes" as const, color: HIGHLIGHT, ...b.yes },
    { id: "no" as const, color: QUIET, ...b.no },
  ];
  const bar = (share: number | null, color: string, text: string) => (
    <span className="flex h-6 min-w-0 items-center gap-2">
      <Tip
        text={text}
        align="start"
        className="block h-6"
        style={{ width: `calc(${share ?? 0} * (100% - 3rem))` }}
      >
        <span className="block h-full rounded-r-[4px]" style={{ background: color }} />
      </Tip>
      <span className="shrink-0 text-base font-semibold tabular-nums">{p100(share)}</span>
    </span>
  );
  return (
    <Question
      title={title}
      verdict={b.verdict}
      sentence={t(key(`backwall.${b.verdict ?? "usual"}`), {
        ratio: dec(b.ratio),
        yes: p100(b.yes.pct),
        no: p100(b.no.pct),
      })}
      term={t(key("backwall.term"), { window: data.window })}
      info={<Info metric="listingPct" f={f} />}
      more={more}
      table={
        <NumbersTable
          head={[
            t(key("backwall.colGroup")),
            t(key("backwall.colSells")),
            t(key("backwall.colAgain")),
            t(key("backwall.colShops")),
          ]}
          rows={groups.map((g) => [
            t(key(`backwall.${g.id}`)),
            p100(g.pct),
            p100(g.repeatPct),
            `${int(g.listed)} / ${int(g.base)}`,
          ])}
        />
      }
    >
      <figure className="flex flex-col gap-4">
        {(["sells", "again"] as const).map((metric) => (
          <div key={metric} className="flex flex-col gap-1.5">
            <span className="text-sm font-medium">
              {t(key(`backwall.${metric}`))}
              <span className="text-muted-foreground ml-1 text-xs font-normal">
                {t(key("of100"))}
              </span>
            </span>
            {groups.map((g) => (
              <div
                key={g.id}
                className="grid grid-cols-[6.5rem_minmax(0,1fr)] items-center gap-2 text-sm"
              >
                <span>{t(key(`backwall.${g.id}`))}</span>
                {metric === "sells"
                  ? bar(
                      g.pct,
                      g.color,
                      t(key("backwall.tip"), {
                        group: t(key(`backwall.${g.id}`)),
                        label: t(key("backwall.sells")),
                        count: int(g.listed),
                        base: int(g.base),
                        value: p100(g.pct),
                      }),
                    )
                  : bar(
                      g.repeatPct,
                      g.color,
                      t(key("backwall.againTip"), {
                        group: t(key(`backwall.${g.id}`)),
                        label: t(key("backwall.again")),
                        count: int(g.repeat2),
                        base: int(g.listed),
                        value: p100(g.repeatPct),
                      }),
                    )}
              </div>
            ))}
          </div>
        ))}
        <figcaption className="text-muted-foreground text-xs">
          {t(key("backwall.caution"))}
        </figcaption>
      </figure>
    </Question>
  );
}

// ---- 7. Did the goods reach the shops ----

function PipeBlock({ data, f, others, more, skip }: BlockProps) {
  const p = data.pipe;
  const title = t(key("pipe.question"));
  if (!p) return <Question title={title} skip={skip} />;
  const tenths = Math.min(10, Math.round(p.share * 10));
  return (
    <Question
      title={title}
      verdict={p.verdict}
      sentence={worded("pipe", p.verdict, {
        value: tenths,
        avg: p.average === null ? "—" : Math.round(p.average * 10),
        others: others!,
      })}
      term={t(key("pipe.term"), { window: data.window })}
      info={<Info metric="passThrough" f={f} />}
      more={more}
      table={
        <NumbersTable
          head={[t(key("pipe.colWhat")), unitLabel(f.unit)]}
          rows={[
            [t(key("pipe.shipped")), vol(p.sellIn, f.unit)],
            [t(key("pipe.reached")), vol(p.volume, f.unit)],
          ]}
        />
      }
    >
      <figure className="flex flex-col gap-3">
        <Tip text={t(key("pipe.packTip"))} align="start" className="block w-full max-w-sm">
          <span role="img" aria-label={`${tenths} / 10`} className="grid grid-cols-10 gap-1">
            {Array.from({ length: 10 }, (_, i) => (
              <Glyph key={i} name="pack" filled={i < tenths} className="h-auto w-full" />
            ))}
          </span>
        </Tip>
        <div className="flex flex-wrap items-center gap-x-3 gap-y-2 text-sm">
          <span className="flex items-center gap-2">
            <Factory className="text-muted-foreground size-5" aria-hidden />
            <span className="flex flex-col leading-tight">
              <span className="text-muted-foreground text-xs">{t(key("pipe.shipped"))}</span>
              <span className="font-semibold tabular-nums">{vol(p.sellIn, f.unit)}</span>
            </span>
          </span>
          <ArrowRight className="text-muted-foreground size-4" aria-hidden />
          <span className="flex items-center gap-2">
            <Store className="text-muted-foreground size-5" aria-hidden />
            <span className="flex flex-col leading-tight">
              <span className="text-muted-foreground text-xs">{t(key("pipe.reached"))}</span>
              <span className="font-semibold tabular-nums">{vol(p.volume, f.unit)}</span>
            </span>
          </span>
          <span className="text-muted-foreground text-xs">{unitLabel(f.unit)}</span>
        </div>
        {(p.share > 1 || p.narrowed) && (
          <figcaption className="text-muted-foreground text-xs">
            {[p.share > 1 && t(key("pipe.over")), p.narrowed && t(key("pipe.narrowed"))]
              .filter(Boolean)
              .join(" ")}
          </figcaption>
        )}
      </figure>
    </Question>
  );
}

// ---- 8. What to do next ----

const SOURCE: Record<Suggestion["kind"], string> = {
  regions: "regions",
  repeat: "repeat",
  stuck: "pipe",
  slow: "speed",
  backwall: "backwall",
};

function suggestionText(s: Suggestion, window: number): ReactNode {
  switch (s.kind) {
    case "regions":
      return t(key("next.regions"), {
        names: s.regions.map((r) => r.name).join(t(key("regions.and"))),
        values: s.regions.map((r) => p100(r.pct)).join(t(key("regions.and"))),
        country: p100(s.country),
      });
    case "repeat":
      return t(key("next.repeat"), { value: p100(s.pct), avg: p100(s.average) });
    case "stuck":
      return t(key("next.stuck"), { value: Math.round(s.share * 10) });
    case "slow":
      return s.days === null
        ? t(key("next.slowNotReached"), { window, avg: days(s.average) })
        : t(key("next.slow"), { days: days(s.days), avg: days(s.average) });
    case "backwall":
      return t(key("next.backwall"), { yes: p100(s.yes), no: p100(s.no) });
  }
}

function NextBlock({ data, className }: { data: Insights; className?: string }) {
  const title = t(key("next.question"));
  if (!data.complete)
    return (
      <Question
        title={title}
        skip={t(key("waitingBlock"), { days: data.available, window: data.window })}
        className={className}
      />
    );
  return (
    <Card className={cn("min-w-0 gap-3", className)}>
      <h2 className="font-display text-lg leading-tight font-semibold md:text-xl">{title}</h2>
      <p className="text-muted-foreground text-sm">{t(key("next.intro"))}</p>
      {data.suggestions.length ? (
        <ul className="grid gap-3 md:grid-cols-2">
          {data.suggestions.map((s) => (
            <li key={s.kind} className="bg-muted/60 flex items-start gap-3 rounded-xl p-3">
              <Lightbulb className="text-primary mt-0.5 size-5 shrink-0" aria-hidden />
              <span className="flex min-w-0 flex-col gap-1">
                <span className="text-sm leading-snug">{suggestionText(s, data.window)}</span>
                <span className="text-muted-foreground text-xs">
                  {t(key("next.from"), { block: t(key(`${SOURCE[s.kind]}.question`)) })}
                </span>
              </span>
            </li>
          ))}
        </ul>
      ) : (
        <p className="text-sm">{t(key("next.none"))}</p>
      )}
    </Card>
  );
}

// ---- The controls: which launch, which period, the other filters folded ----

function Chip({ href, active, children }: { href: string; active: boolean; children: ReactNode }) {
  return (
    <Link
      href={href}
      replace
      scroll={false}
      aria-current={active ? "true" : undefined}
      className={cn(
        "inline-flex items-center gap-1.5 rounded-full border px-3 py-1.5 text-sm whitespace-nowrap transition-colors",
        active
          ? "bg-primary text-primary-foreground border-primary font-semibold"
          : "bg-card hover:bg-accent/60",
      )}
    >
      {children}
    </Link>
  );
}

export function InsightsControls({
  f,
  launch,
  waves,
  skus,
  available,
  filters,
  filtersSet,
}: {
  f: LaunchFilters;
  launch: Launch;
  waves: Launch[];
  skus: Launch[];
  // Days of data of every launch.
  available: (l: Launch) => number;
  filters: ReactNode;
  filtersSet: number;
}) {
  const path = "/launches/insights";
  const chip = (l: Launch) => {
    const n = available(l);
    return (
      <Chip key={l.id} href={launchesHref(path, f, { l: l.id })} active={l.id === launch.id}>
        {launchShort(l)}
        {n < f.window && (
          <span className="rounded border border-current px-1 text-[10px] leading-4 font-normal opacity-80">
            {t("launches.status.inFlight", { days: n })}
          </span>
        )}
      </Chip>
    );
  };
  const group = (label: string, items: Launch[]) =>
    items.length > 0 && (
      <div className="flex flex-col gap-1.5">
        <span className="text-muted-foreground text-xs">{label}</span>
        <div className="flex flex-wrap gap-1.5">{items.map(chip)}</div>
      </div>
    );
  return (
    <section aria-label={t(key("which"))} className="flex flex-col gap-3 print:hidden">
      <div className="flex flex-col gap-2">
        <span className="text-sm font-semibold">{t(key("which"))}</span>
        {group(t(key("waves")), waves)}
        {group(t(key("skus")), skus)}
      </div>
      <div className="flex flex-col gap-1.5">
        <span className="text-sm font-semibold">{t(key("period"))}</span>
        <div className="flex flex-wrap gap-1.5">
          {INSIGHT_WINDOWS.map((w) => (
            <Chip
              key={w}
              href={launchesHref(path, { ...f, window: w }, { l: launch.id })}
              active={f.window === w}
            >
              {`D+${w}`}
              <span className="text-[11px] font-normal opacity-80">
                {t(key("periodChip"), { days: w })}
              </span>
            </Chip>
          ))}
        </div>
      </div>
      <details open={filtersSet > 0}>
        <summary className="text-muted-foreground hover:text-foreground w-fit cursor-pointer text-xs underline underline-offset-2">
          {filtersSet ? t(key("moreFiltersCount"), { count: filtersSet }) : t(key("moreFilters"))}
        </summary>
        <div className="mt-2">{filters}</div>
      </details>
    </section>
  );
}

// What is looked at, and how the verdicts are read.
export function InsightsHeader({ data, d0 }: { data: Insights; d0: string | null }) {
  return (
    <div className="flex flex-col gap-1">
      <p className="text-base font-semibold md:text-lg">
        {t(key("looking"), { name: launchName(data.launch), window: data.window })}
      </p>
      <p className="text-muted-foreground text-xs">
        {d0 && `${t(key("started"), { date: shortDate(d0) })}. `}
        {t(key("verdictsNote"))}
        {data.peers.count > 0 &&
          ` ${t(key("peersNote"), { count: data.peers.count, window: data.window })}`}
      </p>
      {!data.complete && (
        <p className="mt-1 rounded-xl border border-amber-500 px-3 py-2 text-sm text-amber-900 dark:text-amber-200">
          {t(key("waiting"), { days: data.available, window: data.window })}
        </p>
      )}
    </div>
  );
}
