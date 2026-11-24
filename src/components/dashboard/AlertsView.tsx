import { Card, Badge } from "@/components/ui";
import { ROW_HOVER } from "@/lib/hoverStyles";
import { cn } from "@/lib/cn";
import type { ActAccount, AnnualOverAccount, StandaloneFocAccount } from "@/lib/dashboard/alertLists";
import type { FinanceRow } from "@/lib/dashboard/focFinance";
import { RatioBadge } from "./RatioBadge";

export type FinanceTeamRow = FinanceRow;

const money = (n: number) => Math.round(n).toLocaleString();
const pct = (n: number | null) => (n === null ? "—" : `${n.toFixed(1)}%`);

/** Each list renders twice (phone card + table row); past the biggest hundred nobody reads on. */
const MAX_ROWS = 100;

const Overflow = ({ total }: { total: number }) =>
  total > MAX_ROWS ? (
    <p className="mb-3 text-xs text-muted">Showing the {MAX_ROWS} largest of {total.toLocaleString()}. Narrow the filters (team, account) to see the rest.</p>
  ) : null;

/**
 * Accounts rated Act on the segment KPI (biggest Above formula first),
 * accounts with stand-alone FOC past its threshold, then the
 * finance tables (cost and cost/revenue by month and by team). Figures are
 * within the selected year (all loaded months for All years), same as the drawer.
 */
export function AlertsView({
  mode = "formula",
  annualOver = [],
  act,
  standalone,
  byMonth,
  byTeam,
}: {
  /** Annual-quota Products list items over their yearly quota instead of the KPI and stand-alone FOC. */
  mode?: "formula" | "annual";
  annualOver?: AnnualOverAccount[];
  act: ActAccount[];
  standalone: StandaloneFocAccount[];
  byMonth: FinanceRow[];
  byTeam: FinanceRow[];
}) {
  const over = act.slice(0, MAX_ROWS);
  const foc = standalone.slice(0, MAX_ROWS);
  const annual = mode === "annual";
  return (
    <div className="space-y-6">
      {annual && <AnnualOverCard rows={annualOver} />}
      {!annual && (<>
      <Card className="p-4">
        <h2 className="mb-1 text-sm font-semibold text-ink">Accounts to act on</h2>
        <p className="mb-3 text-xs text-muted">
          Accounts rated Act: they gave away (FOC + Bonus, at cost) more than the warning multiple of their segment&apos;s target. Priority accounts come first, then the biggest Above formula.
          <br />Above formula = given beyond what the formula allows; cut it or record the reason. Low volume = small batches, so even the formula is above the target; plan volume with the lab.
          Priority = large enough in a year (Admin › Settings) to follow up first. The items listed are for information: reps may swap one item for another.
        </p>
        {act.length === 0 ? (
          <p className="py-8 text-center text-sm text-muted">No accounts to act on for this filter.</p>
        ) : (
          <>
            <Overflow total={act.length} />
            <div className="divide-y divide-line border-y border-line md:hidden">
              {over.map((r) => (
                <div key={r.accountName} className="py-3">
                  <div className="flex items-start justify-between gap-3">
                    <div className="min-w-0">
                      <h3 className="truncate text-sm font-medium text-ink">{r.accountName}</h3>
                      <p className="text-xs text-muted">{r.team ?? "—"}</p>
                    </div>
                    <span className="inline-flex shrink-0 items-center gap-2 text-sm font-medium tabular-nums text-negative">
                      {money(r.aboveFormula)}
                      {r.flagged && <Badge tone="negative">Priority</Badge>}
                    </span>
                  </div>
                  <p className="mt-1 text-xs tabular-nums text-muted">
                    Gave away {pct(r.costPct)} of revenue, target {pct(r.targetPct)} · Above formula {money(r.aboveFormula)} · Low volume {money(r.lowVolume)}
                  </p>
                  {r.topItems.length > 0 && (
                    <p className="mt-1 text-xs text-muted">{r.topItems.map((i) => `${i.productName} (+${i.over.toLocaleString()})`).join(" · ")}</p>
                  )}
                </div>
              ))}
            </div>
            <div className="hidden overflow-x-auto md:block">
              <table className="w-full min-w-[60rem] text-sm">
                <thead className="bg-brand-tint text-xs text-muted">
                  <tr className="border-y border-line text-left">
                    <th scope="col" className="px-3 py-2">Account</th>
                    <th scope="col" className="px-3 py-2 text-right">Revenue</th>
                    <th scope="col" className="px-3 py-2 text-right">FOC+Bonus cost</th>
                    <th scope="col" className="px-3 py-2 text-right">Gave away (% of revenue) vs target</th>
                    <th scope="col" className="px-3 py-2 text-right">Above formula</th>
                    <th scope="col" className="px-3 py-2 text-right">Low volume</th>
                    <th scope="col" className="px-3 py-2">Items above formula</th>
                  </tr>
                </thead>
                <tbody>
                  {over.map((r) => (
                    <tr key={r.accountName} className={cn("border-b border-line/60 align-top", ROW_HOVER)}>
                      <td className="max-w-64 px-3 py-2">
                        <div className="truncate" title={r.accountName}>{r.accountName}</div>
                        {r.team && <div className="text-xs text-muted">{r.team}</div>}
                      </td>
                      <td className="px-3 py-2 text-right tabular-nums">{money(r.revenue)}</td>
                      <td className="px-3 py-2 text-right tabular-nums">{money(r.givenCost)}</td>
                      <td className="px-3 py-2 text-right tabular-nums">
                        <span className="font-medium text-negative">{pct(r.costPct)}</span> <span className="text-xs text-muted">vs {pct(r.targetPct)}</span>
                      </td>
                      <td className="px-3 py-2 text-right tabular-nums">
                        <span className="inline-flex items-center gap-2">
                          <span className="font-medium text-negative">{money(r.aboveFormula)}</span>
                          {r.flagged && <Badge tone="negative">Priority</Badge>}
                        </span>
                      </td>
                      <td className="px-3 py-2 text-right tabular-nums">{money(r.lowVolume)}</td>
                      <td className="px-3 py-2 text-xs text-muted">
                        {r.topItems.length === 0 ? "—" : (
                          <ul className="space-y-0.5">
                            {r.topItems.map((i) => (
                              <li key={i.materialNo} title={`Given ${i.free.toLocaleString()} of ${i.expected.toLocaleString()}`}>
                                <span className="text-ink">{i.productName}</span> +{i.over.toLocaleString()} · {money(i.excessValue)}
                              </li>
                            ))}
                          </ul>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </>
        )}
      </Card>

      <Card className="p-4">
        <h2 className="mb-1 text-sm font-semibold text-ink">FOC with no sale</h2>
        <p className="mb-3 text-xs text-muted">
          Free goods given without a reagent bill alongside (they carry VAT), for accounts over the limit set in Admin › Settings.
        </p>
        {standalone.length === 0 ? (
          <p className="py-8 text-center text-sm text-muted">No account is over the limit for this filter.</p>
        ) : (
          <>
            <Overflow total={standalone.length} />
            <div className="overflow-x-auto">
              <table className="w-full min-w-[28rem] text-sm">
                <thead className="bg-brand-tint text-xs text-muted">
                  <tr className="border-y border-line text-left">
                    <th scope="col" className="px-3 py-2">Account</th>
                    <th scope="col" className="px-3 py-2">Team</th>
                    <th scope="col" className="px-3 py-2 text-right">FOC with no sale (THB)</th>
                  </tr>
                </thead>
                <tbody>
                  {foc.map((r) => (
                    <tr key={r.accountName} className={cn("border-b border-line/60", ROW_HOVER)}>
                      <td className="max-w-64 truncate px-3 py-2" title={r.accountName}>{r.accountName}</td>
                      <td className="px-3 py-2 text-xs text-muted">{r.team ?? "—"}</td>
                      <td className="px-3 py-2 text-right tabular-nums">
                        <span className="inline-flex items-center gap-2">{money(r.cost)} <Badge tone="warning">Over limit</Badge></span>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </>
        )}
      </Card>
      </>)}

      <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
        <FinanceTable title="Cost by month" firstHeader="Month" rows={byMonth} />
        <FinanceTable title="Cost by team" firstHeader="Team" rows={byTeam} />
      </div>
    </div>
  );
}

/** Annual-quota Products: accounts with items given beyond their yearly quota, by excess units. */
function AnnualOverCard({ rows }: { rows: AnnualOverAccount[] }) {
  const shown = rows.slice(0, MAX_ROWS);
  return (
    <Card className="p-4">
      <h2 className="mb-1 text-sm font-semibold text-ink">Accounts over quota</h2>
      <p className="mb-3 text-xs text-muted">
        Items given (FOC + Bonus units in the year) beyond their yearly quota set in Tableau, past the minimum units in Settings, by excess units.
      </p>
      {rows.length === 0 ? (
        <p className="py-8 text-center text-sm text-muted">No accounts over quota for this filter.</p>
      ) : (
        <>
          <Overflow total={rows.length} />
          <div className="divide-y divide-line border-y border-line md:hidden">
            {shown.map((r) => (
              <div key={r.accountName} className="py-3">
                <div className="flex items-start justify-between gap-3">
                  <div className="min-w-0">
                    <h3 className="truncate text-sm font-medium text-ink">{r.accountName}</h3>
                    <p className="text-xs text-muted">{r.team ?? "—"}</p>
                  </div>
                  <span className="shrink-0 text-sm font-medium tabular-nums text-negative">+{money(r.excessUnits)}</span>
                </div>
                <p className="mt-1 text-xs tabular-nums text-muted">{r.itemsOver} of {r.itemsWithQuota} items over quota</p>
                <p className="mt-1 text-xs text-muted">{r.topItems.map((i) => `${i.productName} (+${i.diff.toLocaleString()})`).join(" · ")}</p>
              </div>
            ))}
          </div>
          <div className="hidden overflow-x-auto md:block">
            <table className="w-full min-w-[48rem] text-sm">
              <thead className="bg-brand-tint text-xs text-muted">
                <tr className="border-y border-line text-left">
                  <th scope="col" className="px-3 py-2">Account</th>
                  <th scope="col" className="px-3 py-2 text-right">Items over / with quota</th>
                  <th scope="col" className="px-3 py-2 text-right">Excess units</th>
                  <th scope="col" className="px-3 py-2">Worst items</th>
                </tr>
              </thead>
              <tbody>
                {shown.map((r) => (
                  <tr key={r.accountName} className={cn("border-b border-line/60 align-top", ROW_HOVER)}>
                    <td className="max-w-64 px-3 py-2">
                      <div className="truncate" title={r.accountName}>{r.accountName}</div>
                      {r.team && <div className="text-xs text-muted">{r.team}</div>}
                    </td>
                    <td className="px-3 py-2 text-right tabular-nums">{r.itemsOver} / {r.itemsWithQuota}</td>
                    <td className="px-3 py-2 text-right font-medium tabular-nums text-negative">+{money(r.excessUnits)}</td>
                    <td className="px-3 py-2 text-xs text-muted">
                      <ul className="space-y-0.5">
                        {r.topItems.map((i) => (
                          <li key={i.materialNo} title={`Given ${i.given.toLocaleString()} of ${i.quota.toLocaleString()}`}>
                            <span className="text-ink">{i.productName}</span> +{i.diff.toLocaleString()} · {i.pct === null ? "" : `${Math.round(i.pct)}%`}
                          </li>
                        ))}
                      </ul>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </>
      )}
    </Card>
  );
}

function FinanceTable({ title, firstHeader, rows }: { title: string; firstHeader: string; rows: FinanceRow[] }) {
  const sum = (pick: (r: FinanceRow) => number) => rows.reduce((t, r) => t + pick(r), 0);
  const revenue = sum((r) => r.revenue);
  const totalCost = sum((r) => r.totalCost);
  return (
    <Card className="p-4">
      <h2 className="mb-3 text-sm font-semibold text-ink">{title}</h2>
      <div className="overflow-x-auto">
        <table className="w-full min-w-[28rem] text-sm">
          <thead className="bg-brand-tint text-xs text-muted">
            <tr className="border-y border-line">
              <th scope="col" className="px-3 py-2 text-left">{firstHeader}</th>
              <th scope="col" className="px-3 py-2 text-right">Revenue</th>
              <th scope="col" className="px-3 py-2 text-right">FOC</th>
              <th scope="col" className="px-3 py-2 text-right">Bonus</th>
              <th scope="col" className="px-3 py-2 text-right">Total</th>
              <th scope="col" className="px-3 py-2 text-right">Cost/rev</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((r) => (
              <tr key={r.key} className={cn("border-b border-line/60", ROW_HOVER)}>
                <th scope="row" className="px-3 py-2 text-left font-normal">{r.label}</th>
                <td className="px-3 py-2 text-right tabular-nums">{money(r.revenue)}</td>
                <td className="px-3 py-2 text-right tabular-nums">{money(r.focCost)}</td>
                <td className="px-3 py-2 text-right tabular-nums">{money(r.bonusCost)}</td>
                <td className="px-3 py-2 text-right tabular-nums">{money(r.totalCost)}</td>
                <td className="px-3 py-2 text-right"><RatioBadge ratio={r.ratio} /></td>
              </tr>
            ))}
          </tbody>
          {rows.length > 1 && (
            <tfoot>
              <tr className="border-t border-line-strong text-xs font-medium">
                <th scope="row" className="px-3 py-2 text-left">Total</th>
                <td className="px-3 py-2 text-right tabular-nums">{money(revenue)}</td>
                <td className="px-3 py-2 text-right tabular-nums">{money(sum((r) => r.focCost))}</td>
                <td className="px-3 py-2 text-right tabular-nums">{money(sum((r) => r.bonusCost))}</td>
                <td className="px-3 py-2 text-right tabular-nums">{money(totalCost)}</td>
                <td className="px-3 py-2 text-right"><RatioBadge ratio={revenue > 0 ? totalCost / revenue : totalCost > 0 ? Infinity : 0} /></td>
              </tr>
            </tfoot>
          )}
        </table>
      </div>
    </Card>
  );
}
