// A launch's listing curve in a grid row (80 × 24): one series, no axis, a gap where there is
// no data. Its numbers are in the row and on the card.
export function Sparkline({ values, label }: { values: (number | null)[]; label: string }) {
  const W = 80;
  const H = 24;
  const n = 90;
  let d = "";
  let open = false;
  values.forEach((v, i) => {
    if (v === null) {
      open = false;
      return;
    }
    const x = (i / (n - 1)) * (W - 2) + 1;
    const y = H - 2 - (Math.min(100, v) / 100) * (H - 4);
    d += `${open ? "L" : "M"}${x.toFixed(1)},${y.toFixed(1)}`;
    open = true;
  });
  return (
    <svg
      viewBox={`0 0 ${W} ${H}`}
      width={W}
      height={H}
      role="img"
      aria-label={label}
      className="text-muted-foreground"
    >
      <line x1={1} x2={W - 1} y1={H - 2} y2={H - 2} stroke="currentColor" strokeOpacity={0.3} />
      <path d={d} fill="none" stroke="var(--series-1)" strokeWidth={1.5} strokeLinejoin="round" />
    </svg>
  );
}
