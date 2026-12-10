import { t } from "@/lib/i18n";
import { cn } from "@/lib/utils";
import type { LaunchFilters } from "@/modules/launches/filters";
import type { ChannelGroup, SellInKind } from "@/modules/launches/rules";
import { launchName, pct, unitLabel, vol } from "@/modules/launches/texts";
import type { channelView, LaunchRow } from "@/modules/launches/views";

import { chartTexts } from "./compare";
import { LineChart } from "./line-chart";
import { Block, EstimateBadge, Info, NUM, STICKY, Table, TD, TH, type MetricKey } from "./parts";

// The chain's levels, each with its own look: sell-in deep and solid, the sub-dealer grey with
// a diagonal hatch (an intermediate link), sell-through the launch blue, the stock in trade a
// pale wash with a dashed edge (an estimate).
const LEVEL_STYLE = {
  sellIn: { background: "color-mix(in oklch, var(--series-1) 55%, black)" },
  subDealer: {
    background:
      "repeating-linear-gradient(45deg, var(--muted-foreground) 0 3px, color-mix(in oklch, var(--muted-foreground) 35%, transparent) 3px 6px)",
  },
  technical: { background: "color-mix(in oklch, var(--muted-foreground) 50%, transparent)" },
  sellThrough: { background: "var(--series-1)" },
  stock: {
    background: "color-mix(in oklch, var(--series-1) 18%, transparent)",
    outline: "1.5px dashed var(--series-1)",
    outlineOffset: "-1.5px",
  },
} as const;

// Channel groups in a fixed order of the palette; the groups that are «not the shelf» are grey.
export const CHANNEL_COLOR: Record<ChannelGroup, string> = {
  retail: "var(--series-1)",
  wholesale: "var(--series-2)",
  chain: "var(--series-3)",
  street: "var(--series-7)",
  cc: "var(--series-4)",
  sretail: "var(--series-5)",
  unspecified: "color-mix(in oklch, var(--muted-foreground) 70%, transparent)",
  subDealer: "color-mix(in oklch, var(--muted-foreground) 45%, transparent)",
  distributor: "color-mix(in oklch, var(--muted-foreground) 30%, transparent)",
};
const SELL_IN_COLOR: Record<SellInKind, string> = {
  distributor: "color-mix(in oklch, var(--series-1) 55%, black)",
  ka: "var(--series-3)",
  ws: "var(--series-2)",
  other: "color-mix(in oklch, var(--muted-foreground) 60%, transparent)",
};

// One whole split into parts: each part's share printed when it fits, every part named in the
// legend with its amount.
function Segments({
  parts,
  unit,
  label,
}: {
  parts: { key: string; label: string; value: number; color: string }[];
  unit: LaunchFilters["unit"];
  label: string;
}) {
  const total = parts.reduce((a, p) => a + Math.max(0, p.value), 0);
  if (!total) return <p className="text-muted-foreground text-sm">{t("launches.noData")}</p>;
  return (
    <div className="flex flex-col gap-2">
      <div className="flex h-7 gap-0.5 overflow-hidden rounded" role="img" aria-label={label}>
        {parts
          .filter((p) => p.value > 0)
          .map((p) => {
            const share = p.value / total;
            return (
              <span
                key={p.key}
                title={`${p.label}: ${vol(p.value, unit)} (${pct(share)})`}
                className="flex h-full items-center overflow-hidden rounded px-1.5 text-[11px] font-medium text-white"
                style={{ width: `${share * 100}%`, background: p.color }}
              >
                {share >= 0.08 ? pct(share) : ""}
              </span>
            );
          })}
      </div>
      <ul className="text-muted-foreground flex flex-wrap gap-x-4 gap-y-1 text-xs">
        {parts.map((p) => (
          <li key={p.key} className="flex items-center gap-1.5">
            <span className="size-2.5 rounded-sm" style={{ background: p.color }} />
            {p.label}
            <span className="text-foreground tabular-nums">{vol(p.value, unit)}</span>
          </li>
        ))}
      </ul>
    </div>
  );
}

export function ChannelsView({
  f,
  row,
  data,
}: {
  f: LaunchFilters;
  row: LaunchRow;
  data: ReturnType<typeof channelView>;
}) {
  const s = data.stats;
  type LevelKey = keyof typeof LEVEL_STYLE;
  const level = (key: LevelKey, value: number, metric: MetricKey) => ({ key, value, metric });
  const levels = [
    level("sellIn", s.sellIn, "sellIn"),
    ...(f.sub ? [] : [level("subDealer", s.subDealer, "subDealer")]),
    ...(f.sub || !s.technical ? [] : [level("technical", s.technical, "subDealer")]),
    level("sellThrough", s.volume, "volume"),
    level("stock", s.stockInTrade, "stockInTrade"),
  ];
  const max = Math.max(1, ...levels.map((l) => Math.abs(l.value)));
  const channelTotal = data.channels.reduce((a, c) => a + c.volume, 0);
  return (
    <div className="flex flex-col gap-4 [&>*]:min-w-0">
      <p className="text-muted-foreground max-w-3xl text-sm">{t("launches.channels.intro")}</p>
      <div className="grid gap-4 lg:grid-cols-2">
        <Block
          title={t("launches.channels.waterfall", { window: f.window })}
          hint={`${launchName(row.launch)} · ${unitLabel(f.unit)}`}
          info={<Info metric="stockInTrade" f={f} />}
        >
          <ul className="flex flex-col gap-3">
            {levels.map((l) => (
              <li key={l.key} className="flex flex-col gap-1">
                <div className="flex items-center justify-between gap-2 text-sm">
                  <span className="flex items-center gap-1.5">
                    {t(`launches.channels.levels.${l.key}`)}
                    {l.key === "stock" && <EstimateBadge />}
                    <Info metric={l.metric} f={f} />
                  </span>
                  <span className="font-semibold tabular-nums">{vol(l.value, f.unit)}</span>
                </div>
                <span className="bg-muted block h-6 overflow-hidden rounded" aria-hidden>
                  <span
                    className="block h-full rounded"
                    style={{
                      width: `${(Math.max(0, l.value) / max) * 100}%`,
                      ...LEVEL_STYLE[l.key],
                    }}
                  />
                </span>
              </li>
            ))}
          </ul>
          <p className="text-muted-foreground text-xs">{t("launches.filters.pointNote")}</p>
        </Block>
        <Block title={t("launches.channels.passCurve")} info={<Info metric="passThrough" f={f} />}>
          <LineChart
            format="pct"
            height={240}
            texts={chartTexts(t("launches.channels.passCurve"), "%")}
            series={[
              {
                key: row.launch.id,
                label: t("launches.compare.label.passThrough"),
                color: "var(--series-1)",
                values: data.passThrough,
              },
            ]}
          />
        </Block>
      </div>

      <Block
        title={t("launches.channels.structure")}
        hint={`${t("launches.channels.structureHint")} ${t("launches.overview.unitNote", { unit: unitLabel(f.unit) })}`}
        info={<Info metric="volume" f={f} />}
      >
        <Segments
          label={t("launches.channels.structure")}
          unit={f.unit}
          parts={data.channels.map((c) => ({
            key: c.group,
            label: t(`launches.channel.${c.group}`),
            value: c.volume,
            color: CHANNEL_COLOR[c.group],
          }))}
        />
        <Table label={t("launches.channels.byWeek")}>
          <thead>
            <tr>
              <th className={cn(TH, STICKY, "z-30 text-left")}>{t("launches.card.weekColumn")}</th>
              {data.channels.map((c) => (
                <th key={c.group} className={cn(TH, "text-right")}>
                  <span className="inline-flex items-center gap-1">
                    <span
                      className="size-2 rounded-sm"
                      style={{ background: CHANNEL_COLOR[c.group] }}
                    />
                    {t(`launches.channel.${c.group}`)}
                  </span>
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {data.weeks.map((w) => {
              const total = w.channels.reduce((a, c) => a + c.volume, 0);
              return (
                <tr key={w.week}>
                  <th
                    scope="row"
                    className={cn(TD, STICKY, "text-left font-normal whitespace-nowrap")}
                  >
                    {t("launches.card.week", { n: w.week })}
                  </th>
                  {data.channels.map((c) => {
                    const v = w.channels.find((x) => x.group === c.group)?.volume ?? 0;
                    return (
                      <td key={c.group} className={cn(TD, NUM)}>
                        {vol(v, f.unit)}
                        <span className="text-muted-foreground block text-[11px]">
                          {pct(total ? v / total : null)}
                        </span>
                      </td>
                    );
                  })}
                </tr>
              );
            })}
            <tr>
              <th scope="row" className={cn(TD, STICKY, "text-left font-medium")}>
                {t("launches.quality.total")}
              </th>
              {data.channels.map((c) => (
                <td key={c.group} className={cn(TD, NUM, "font-medium")}>
                  {vol(c.volume, f.unit)}
                  <span className="text-muted-foreground block text-[11px]">
                    {pct(channelTotal ? c.volume / channelTotal : null)}
                  </span>
                </td>
              ))}
            </tr>
          </tbody>
        </Table>
      </Block>

      <Block
        title={t("launches.channels.direct")}
        hint={t("launches.channels.directHint")}
        info={<Info metric="sellIn" f={f} />}
      >
        <Segments
          label={t("launches.channels.direct")}
          unit={f.unit}
          parts={data.sellIn.map((k) => ({
            key: k.kind,
            label: t(`launches.sellInKind.${k.kind}`),
            value: k.volume,
            color: SELL_IN_COLOR[k.kind],
          }))}
        />
        <p className="text-muted-foreground text-xs">{t("launches.metric.passThrough.read")}</p>
      </Block>
    </div>
  );
}
