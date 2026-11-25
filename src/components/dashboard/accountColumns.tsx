import type { ReactNode } from "react";
import { Badge } from "@/components/ui";
import { cn } from "@/lib/cn";
import type { NetSummary } from "@/lib/dashboard/entitlement";
import type { KpiVerdict } from "@/lib/dashboard/segmentKpi";
import { KPI_TONE, annualQuotaLine, itemsLine, kpiSummary, quotaSortValue } from "@/lib/dashboard/accountQuota";
import { DeltaChip } from "./DeltaChip";
import { RatioBadge } from "./RatioBadge";

/**
 * The Accounts list's row type and column definitions, in one place: a new
 * per-account field is one property on `AccountRow` plus one entry in
 * `ACCOUNT_COLUMNS` (the table header, the sort and the cell all come from it).
 * The phone cards and the drawer KPIs read the same row.
 */
export type AccountRow = {
  accountName: string;
  revenue: number;
  focCost: number;
  bonusCost: number;
  totalCost: number;
  ratio: number;
  warnCount?: number; // items over quota but within +1 per bill (yellow)
  overCount: number; // items over quota beyond the alert thresholds (cumulative, information only)
  overCost: number; // their excess value
  net: NetSummary | null; // Bonus vs Quota Bonus (information) and stand-alone FOC, null = none
  kpi: KpiVerdict | null; // account verdict: cost/revenue vs the segment target, null = none
  flagged: boolean; // Act on the KPI past the minimum cost, or stand-alone FOC past its threshold (annual Products: an item over its yearly quota)
  annual: { itemsWithQuota: number; itemsOver: number; excessUnits: number } | null; // annual-quota Products only
  monthlyCost: number[]; // FOC + Bonus cost, Jan..Dec of the selected year
  /** The same months of the previous year, for the change chips; absent when there is nothing to compare with. */
  prev?: { revenue: number; totalCost: number; label: string } | null;
};

/** A figure with its change against last year in small print underneath. */
function WithDelta({ value, delta, align = "right" }: { value: ReactNode; delta: ReactNode; align?: "left" | "right" }) {
  return (
    <span className={cn("inline-flex flex-col gap-0.5", align === "right" ? "items-end" : "items-start")}>
      {value}
      {delta}
    </span>
  );
}

/** Revenue / cost chips for a row; null when the row has no earlier year to compare with. */
export function revenueDelta(r: AccountRow, compact = true) {
  return r.prev ? <DeltaChip cur={r.revenue} prev={r.prev.revenue} upIs="good" label={r.prev.label} compact={compact} /> : null;
}
export function costDelta(r: AccountRow, compact = true) {
  return r.prev ? <DeltaChip cur={r.totalCost} prev={r.prev.totalCost} upIs="bad" label={r.prev.label} compact={compact} /> : null;
}
/** Cost % of revenue, moved in percentage points; skipped when either year has no revenue to divide by. */
export function ratioDelta(r: AccountRow, compact = true) {
  if (!r.prev || r.prev.revenue <= 0 || !Number.isFinite(r.ratio)) return null;
  return <DeltaChip cur={r.ratio * 100} prev={(r.prev.totalCost / r.prev.revenue) * 100} mode="pp" upIs="bad" label={r.prev.label} compact={compact} />;
}

export const money = (n: number) => Math.round(n).toLocaleString();

/** "PICHIT HOSPITAL  (0052027798)" -> name and number. */
export function splitName(full: string): { label: string; number: string | null } {
  const m = full.match(/^(.*?)\s*\(([^()]+)\)\s*$/);
  return m ? { label: m[1], number: m[2] } : { label: full, number: null };
}

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

/** Twelve tiny bars, scaled to the account's own busiest month. */
export function Sparkline({ values, year }: { values: number[]; year: number }) {
  const max = Math.max(0, ...values);
  const peak = max > 0 ? values.indexOf(max) : -1;
  return (
    <svg
      viewBox="0 0 48 16"
      className="h-5 w-16"
      role="img"
      aria-label={peak >= 0 ? `Monthly cost ${year}, peak ${MONTHS[peak]} ${money(max)} THB` : `No cost in ${year}`}
    >
      {values.map((v, i) => {
        const h = max > 0 && v > 0 ? Math.max(1, (v / max) * 16) : 0;
        return (
          <rect key={i} x={i * 4} y={16 - h} width={3} height={h} rx={0.5} fill="var(--brand)" opacity={i === peak ? 1 : 0.55}>
            <title>{`${MONTHS[i]} ${year}: ${money(v)} THB`}</title>
          </rect>
        );
      })}
      <line x1={0} y1={15.5} x2={48} y2={15.5} stroke="var(--line-strong)" strokeWidth={0.5} />
    </svg>
  );
}

/** Account verdict: annual-quota Products show items over the yearly quota; formula Products the segment KPI (status, cost/revenue vs target, the split). */
export function QuotaCell({ row, align = "right", compact = false }: { row: AccountRow; align?: "left" | "right"; /** Drawer header: status and target only; the KPI block below explains the rest. */ compact?: boolean }) {
  if (row.annual) {
    const line = annualQuotaLine(row.annual);
    if (!line) return <span className="text-xs text-muted">—</span>;
    const cls = align === "right" ? "items-end text-right" : "items-start text-left";
    return (
      <span className={cn("inline-flex flex-col gap-0.5", cls)} title={`Items given more than their yearly quota set in Tableau; ${row.annual.excessUnits.toLocaleString()} units above`}>
        {row.annual.itemsOver > 0 ? <Badge tone="negative">Over Quota</Badge> : <span className="text-xs text-muted">Within</span>}
        <span className="text-[11px] tabular-nums text-muted">{line}</span>
      </span>
    );
  }
  const q = kpiSummary(row.kpi);
  if (!q) return <span className="text-xs text-muted">—</span>;
  const cls = align === "right" ? "items-end text-right" : "items-start text-left";
  const items = itemsLine(row.overCount, row.warnCount ?? 0);
  const k = row.kpi!;
  const title =
    q.status === "none"
      ? k.revenue > 0
        ? "No target and no quota for this account's assays, so no cost/revenue verdict."
        : "No main-reagent revenue in the period, so no cost/revenue verdict."
      : q.status === "excluded"
        ? "This account has no segment target (Admin › Settings › excluded accounts)."
        : `Gave away ${money(k.givenCost)} THB (FOC + Bonus) on ${money(k.revenue)} THB main-reagent revenue; the target allows ${money(k.targetCost)} THB. ` +
          "Over Quota = given beyond the quota the formula allows (cut it or record the reason). Low volume = small batches, so even the quota is above the target." +
          (k.flagged ? " Priority = rated Act and large enough in a year to follow up first." : "") +
          (items ? ` ${items}.` : "");
  const badges = (
    <span className="inline-flex flex-wrap items-center gap-1">
      {q.status === "none" || q.status === "excluded" ? <span className="text-xs text-muted">{q.label}</span> : <Badge tone={KPI_TONE[q.status]}>{q.label}</Badge>}
      {k.flagged && <Badge tone="negative">Priority</Badge>}
    </span>
  );
  if (compact)
    return (
      <span className={cn("inline-flex flex-col gap-0.5", cls)} title={title}>
        {badges}
        {k.targetPct !== null && q.status !== "none" && q.status !== "excluded" && <span className="text-[11px] tabular-nums text-muted">target {k.targetPct}%</span>}
      </span>
    );
  return (
    <span className={cn("inline-flex flex-col gap-0.5", cls)} title={title}>
      {badges}
      {q.line && (
        <span className="text-[11px] tabular-nums text-muted">
          <span className={cn(q.status === "act" && "font-semibold text-negative")}>{q.line}</span>
        </span>
      )}
      {q.split && <span className="text-[11px] tabular-nums text-muted">{q.split}</span>}
    </span>
  );
}

/** Stand-alone FOC cost (no reagent sold with it), with an amber Flag past the admin threshold. */
export function FocOnlyCell({ row }: { row: AccountRow }) {
  if (!row.net) return <span className="text-xs text-muted">—</span>;
  const { focStandaloneCost, focFlagged } = row.net;
  if (focStandaloneCost <= 0) return <span className="text-xs text-muted">—</span>;
  return (
    <span className="inline-flex items-center gap-2" title="FOC with no sale: free goods given without a reagent bill alongside (includes main reagent given free, e.g. to compensate for a breakdown). Over limit = past the amount set in Admin › Settings.">
      <span className="tabular-nums">{money(focStandaloneCost)}</span>
      {focFlagged && <Badge tone="warning">Over limit</Badge>}
    </span>
  );
}

export type AccountColumn = {
  key: string;
  label: string;
  align?: "right";
  /** Value the header sorts by; omit for a column that is not sortable. */
  sortValue?: (r: AccountRow) => number | string;
  cell: (r: AccountRow, ctx: { year: number }) => ReactNode;
  /** Shown as a tooltip on the header. */
  hint?: string;
};

// The Account column (name + number, the row's focus target) is rendered by
// the table itself; these are the columns after it.
export const ACCOUNT_COLUMNS: AccountColumn[] = [
  { key: "revenue", label: "Revenue", align: "right", sortValue: (r) => r.revenue, hint: "Small arrow: change against the same months of the previous year (hover for that figure)", cell: (r) => <WithDelta value={<span className="tabular-nums">{money(r.revenue)}</span>} delta={revenueDelta(r)} /> },
  { key: "totalCost", label: "FOC+Bonus cost", align: "right", sortValue: (r) => r.totalCost, hint: "Small arrow: change against the same months of the previous year; red = more cost, green = less", cell: (r) => <WithDelta value={<span className="tabular-nums">{money(r.totalCost)}</span>} delta={costDelta(r)} /> },
  { key: "ratio", label: "Cost/revenue", align: "right", sortValue: (r) => r.ratio, hint: "Small arrow: move in percentage points against the same months of the previous year", cell: (r) => <WithDelta value={<RatioBadge ratio={r.ratio} />} delta={ratioDelta(r)} /> },
  { key: "quota", label: "KPI", align: "right", sortValue: quotaSortValue, hint: "Give-away (FOC + Bonus, at cost) as % of main-reagent revenue, against the target for the account's segment (Admin › Settings). On target = at or under it; Watch = over it, up to the warning multiple; Act = more than that. Priority = Act and large enough in a year to follow up first. Over Quota = given beyond the quota the formula allows; Low volume = small batches, so even the quota is above the target. ", cell: (r) => <QuotaCell row={r} /> },
  { key: "focOnly", label: "FOC, no sale", align: "right", sortValue: (r) => r.net?.focStandaloneCost ?? 0, hint: "FOC with no sale (THB): free goods given without a reagent bill alongside; carries VAT. Includes main reagent given free (e.g. compensation for a breakdown). Over limit = past the amount set in Admin › Settings.", cell: (r) => <FocOnlyCell row={r} /> },
  { key: "trend", label: "Monthly cost", hint: "FOC+Bonus cost, Jan to Dec of the selected year", cell: (r, { year }) => <Sparkline values={r.monthlyCost} year={year} /> },
];

export const ACCOUNT_NAME_COLUMN: Pick<AccountColumn, "key" | "label" | "align" | "hint" | "sortValue"> = {
  key: "accountName",
  label: "Account",
  sortValue: (r) => r.accountName.toLowerCase(),
};

/** NaN-safe compare (Infinity - Infinity is NaN, and N/A ratios are Infinity). */
export function compareValues(a: number | string, b: number | string): number {
  if (typeof a === "string" || typeof b === "string") return String(a).localeCompare(String(b));
  return a === b ? 0 : a < b ? -1 : 1;
}

/** The columns for a Product: annual-quota Products have no KPI (their column is the yearly Quota) and no stand-alone FOC. */
export const columnsFor = (annual: boolean): AccountColumn[] =>
  annual
    ? ACCOUNT_COLUMNS.filter((c) => c.key !== "focOnly").map((c) =>
        c.key === "quota" ? { ...c, label: "Quota", hint: "Items given more than their yearly quota set in Tableau. Item-level detail is in the account drawer." } : c,
      )
    : ACCOUNT_COLUMNS;
