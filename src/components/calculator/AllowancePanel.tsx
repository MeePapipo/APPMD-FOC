"use client";

import type { AdjustedLine, AllowanceInfo } from "@/lib/calc/preview";
import { Badge } from "@/components/ui";
import { cn } from "@/lib/cn";
import { ROW_HOVER } from "@/lib/hoverStyles";
import { RoomQuotaNote } from "@/components/dashboard/RoomQuota";
import { lineLevel, QUOTA_REASONS, recommendedQty, type quotaCheckMissing } from "@/lib/calc/quotaCheck";

const n = (x: number) => x.toLocaleString();

/**
 * Cumulative give-away allowance for the chosen account: what Tableau says was
 * already given, what the account is entitled to in total once this order is
 * counted, and what is left. A line whose quantity on this order is more than
 * what is left would push the account over its quota; it is flagged, and the
 * rep decides what to do (the quantity is never changed for them).
 */
export function AllowancePanel({ allowance, lines, reason, note, onReason, onNote, missing, disabled }: {
  allowance: AllowanceInfo;
  lines: AdjustedLine[];
  reason: string;
  note: string;
  onReason: (code: string) => void;
  onNote: (text: string) => void;
  /** What the rep still owes before an over-quota order can be confirmed. */
  missing: ReturnType<typeof quotaCheckMissing>;
  disabled: boolean;
}) {
  const rows = lines
    .filter((line) => allowance.lines[line.materialNo])
    .map((line) => {
      const a = allowance.lines[line.materialNo];
      // Total past the quota once this order is counted; up to one per reagent bill is only a warning.
      const { level, pastQuota } = lineLevel(a.given, a.entitled, line.finalQty, allowance.grace);
      const recommended = recommendedQty(a.remaining, line.afterStockQty, allowance.grace);
      return { line, ...a, pastQuota, level, recommended };
    })
    .sort((x, y) => y.pastQuota - x.pastQuota || x.line.description.localeCompare(y.line.description));
  if (rows.length === 0) return null;
  const overCount = rows.filter((r) => r.level === "over").length;
  const warnCount = rows.filter((r) => r.level === "warning").length;

  return (
    <section aria-labelledby="allowance-heading" className="min-w-0">
      <h3 id="allowance-heading" className="text-sm font-semibold text-ink">Remaining allowance for this account</h3>
      <p className="mt-1 text-xs text-muted">
        {allowance.hasHistory
          ? `Actual FOC+Bonus comes from Tableau billing for ${allowance.year ?? "the latest year"}, up to ${allowance.asOf ?? "the last import"}; orders not billed yet are not counted.`
          : `This account has no give-away in ${allowance.year ?? "the latest year"} in the import, so the allowance is based on this order alone.`}{" "}
        The quota is what {allowance.year ? `${allowance.year}’s` : "that year’s"} reagent sales earn, and includes this order.
        {allowance.rooms && ` This account runs a cobas 6800/8800 (${allowance.rooms["6800"]}) and a cobas 5800 (${allowance.rooms["5800"]}): under each quota, "68" and "58" are what each one earns from the tests it ran in eLP.`}
      </p>
      {overCount > 0 ? (
        <p role="status" className="mt-2 rounded-lg bg-negative-tint px-3 py-2 text-sm text-negative">
          {overCount} item{overCount === 1 ? "" : "s"} on this order would go well past the remaining allowance.
        </p>
      ) : warnCount > 0 ? (
        <p role="status" className="mt-2 rounded-lg bg-warning-tint px-3 py-2 text-sm text-warning">
          {warnCount} item{warnCount === 1 ? "" : "s"} would go slightly past the allowance (within +1 per reagent bill, {n(allowance.grace)} bill{allowance.grace === 1 ? "" : "s"} this year).
        </p>
      ) : (
        <p role="status" className="mt-2 text-sm text-positive">Everything on this order is within the remaining allowance.</p>
      )}
      <div className="mt-3 overflow-x-auto">
        <table className="w-full min-w-[52rem] text-sm tabular-nums">
          <thead>
            <tr className="border-b border-line text-left text-xs text-muted">
              <th scope="col" className="py-2 pr-3">Item</th>
              <th scope="col" className="py-2 pr-3 text-right">Actual FOC+Bonus <span className="font-normal">(previous bills{allowance.year ? `, ${allowance.year}` : ""})</span></th>
              <th scope="col" className="py-2 pr-3 text-right">Quota{allowance.year ? ` ${allowance.year}` : ""}</th>
              <th scope="col" className="py-2 pr-3 text-right">Remaining</th>
              <th scope="col" className="py-2 pr-3 text-right">Recommended</th>
              <th scope="col" className="py-2 pr-3 text-right">This order</th>
              <th scope="col" className="py-2 pr-3 text-right">After this order</th>
              <th scope="col" className="py-2 text-right">Check</th>
            </tr>
          </thead>
          <tbody>
            {rows.map(({ line, given, entitled, remaining, pastQuota, level, byRoom, recommended }) => (
              <tr key={line.materialNo} className={cn("border-b border-line/60", ROW_HOVER)}>
                <td className="py-2 pr-3 text-ink">{line.description}</td>
                <td className="py-2 pr-3 text-right text-muted">{n(given)}</td>
                <td className="py-2 pr-3 text-right text-muted">{n(entitled)}<RoomQuotaNote q={byRoom} labels={allowance.rooms} /></td>
                <td className={cn("py-2 pr-3 text-right font-medium", remaining < 0 ? "text-negative" : "text-ink")}>{n(remaining)}</td>
                <td className="py-2 pr-3 text-right text-muted">{n(recommended)}</td>
                <td className={cn("py-2 pr-3 text-right font-medium", line.finalQty > recommended ? "text-negative" : "text-ink")}>{n(line.finalQty)}</td>
                <td className={cn("py-2 pr-3 text-right font-medium", remaining - line.finalQty < 0 ? "text-negative" : "text-ink")}>{n(remaining - line.finalQty)}</td>
                <td className="py-2 text-right">
                  {level === "over" && <Badge tone="negative">Over by {n(pastQuota)}</Badge>}
                  {level === "warning" && <Badge tone="warning">Over by {n(pastQuota)}</Badge>}
                  {level === "full" && <Badge tone="positive">Fully used</Badge>}
                  {level === "within" && <Badge tone="positive">Within</Badge>}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <p className="mt-2 text-xs text-muted">
        Recommended: what this order can carry without going well past the quota, after the site&apos;s stock. 0 means
        the account already has more than its quota of that item: send none unless there is a reason.
      </p>
      {overCount > 0 && (
        <OverQuotaCheck reason={reason} note={note} onReason={onReason} onNote={onNote} missing={missing} disabled={disabled} />
      )}
    </section>
  );
}

/**
 * Asked only when a line is red. The order is not blocked on quantity: the rep
 * states the site's stock and why, and that goes on the FOC Order Form for the
 * line manager who approves it.
 */
function OverQuotaCheck({ reason, note, onReason, onNote, missing, disabled }: {
  reason: string;
  note: string;
  onReason: (code: string) => void;
  onNote: (text: string) => void;
  missing: ReturnType<typeof quotaCheckMissing>;
  disabled: boolean;
}) {
  return (
    <fieldset disabled={disabled} className="mt-4 rounded-lg border border-negative/40 bg-negative-tint/40 p-4">
      <legend className="px-1 text-sm font-semibold text-ink">Over quota check</legend>
      <p className="text-sm text-muted">
        Before confirming: count the site&apos;s stock of every red item (enter it in <span className="text-ink">Stock on hand</span> above,
        0 if none), and say why this order needs more than the quota. Both go on the FOC Order Form for your line manager.
      </p>
      {missing.stockFor.length > 0 && (
        <p className="mt-2 text-sm text-negative">Stock on hand still missing for {missing.stockFor.length} red item{missing.stockFor.length === 1 ? "" : "s"}.</p>
      )}
      <div className="mt-3 grid gap-3 sm:grid-cols-2">
        <label className="block text-sm">
          <span className="font-medium text-ink">Reason</span>
          <select
            value={reason}
            onChange={(event) => onReason(event.target.value)}
            aria-invalid={missing.reason || undefined}
            className={cn("mt-1 block w-full rounded-lg border bg-surface px-2 py-1.5 text-sm", missing.reason ? "border-negative" : "border-line-strong")}
          >
            <option value="">Choose a reason…</option>
            {QUOTA_REASONS.map((r) => (
              <option key={r.code} value={r.code}>{r.label}</option>
            ))}
          </select>
        </label>
        <label className="block text-sm">
          <span className="font-medium text-ink">Note{reason === "OTHER" ? "" : " (optional)"}</span>
          <input
            type="text"
            value={note}
            maxLength={500}
            onChange={(event) => onNote(event.target.value)}
            aria-invalid={missing.note || undefined}
            placeholder="e.g. service ticket, contract no., runs 2 days a week"
            className={cn("mt-1 block w-full rounded-lg border bg-surface px-2 py-1.5 text-sm", missing.note ? "border-negative" : "border-line-strong")}
          />
        </label>
      </div>
    </fieldset>
  );
}
