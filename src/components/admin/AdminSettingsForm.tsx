"use client";

import { useState } from "react";
import { Button } from "@/components/ui";

type Values = {
  overPct6800: number;
  overPct5800: number;
  minOverUnits: number;
  warnMultiple: number;
  actMinCostYr: number;
  kpiExcludedAccounts: string; // comma-separated account numbers
  focStandaloneMin: number;
  floorPct: number; // shown as a percentage, stored as a 0-1 ratio
  minRuns: number;
  windowMonths: number;
  productLines: string; // comma-separated Product (Tableau PL3) names to import
  formulaProducts: string; // comma-separated Products whose quota is the formula
};

/** One segment row as the form edits it; revenue bands are entered in million THB a year. */
export type TargetRow = {
  key: string;
  label: string;
  system: string;
  team: string | null;
  targetPct: number | null;
  minRevYr: number | null;
  maxRevYr: number | null;
  active: boolean;
};
type TargetForm = { targetPct: string; minM: string; maxM: string; active: boolean };
const toM = (n: number | null) => (n === null ? "" : String(n / 1_000_000));
const fromM = (s: string) => (s.trim() === "" ? null : Math.round(Number(s) * 1_000_000));
const SMALL = "w-20 rounded-lg border border-line-strong bg-surface px-2 py-1.5 text-sm tabular-nums focus:border-brand focus:outline-none";

const INPUT = "w-28 rounded-lg border border-line-strong bg-surface px-3 py-2 text-sm tabular-nums focus:border-brand focus:outline-none";

function Field({ id, label, hint, value, onChange, step = 1, max }: {
  id: string; label: string; hint: string; value: string; onChange: (v: string) => void; step?: number; max?: number;
}) {
  return (
    <div>
      <label htmlFor={id} className="mb-1 block text-sm font-medium text-ink">{label}</label>
      <input id={id} type="number" min={0} max={max} step={step} required value={value} onChange={(e) => onChange(e.target.value)} className={INPUT} />
      <p className="mt-1 max-w-md text-xs text-muted">{hint}</p>
    </div>
  );
}

export function AdminSettingsForm({ initial, targets }: { initial: Values; targets: TargetRow[] }) {
  const [form, setForm] = useState(() => Object.fromEntries(Object.entries(initial).map(([k, v]) => [k, String(v)])) as Record<keyof Values, string>);
  const [rows, setRows] = useState<Record<string, TargetForm>>(() =>
    Object.fromEntries(targets.map((t) => [t.key, { targetPct: t.targetPct === null ? "" : String(t.targetPct), minM: toM(t.minRevYr), maxM: toM(t.maxRevYr), active: t.active }])),
  );
  const setRow = (key: string, patch: Partial<TargetForm>) => setRows((r) => ({ ...r, [key]: { ...r[key], ...patch } }));
  const [saving, setSaving] = useState(false);
  const [message, setMessage] = useState<{ tone: "ok" | "error"; text: string } | null>(null);
  const set = (key: keyof Values) => (value: string) => setForm((f) => ({ ...f, [key]: value }));

  async function save(event: React.FormEvent) {
    event.preventDefault();
    setSaving(true);
    setMessage(null);
    try {
      const response = await fetch("/api/admin/settings", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          alert: {
            overPct6800: Number(form.overPct6800), overPct5800: Number(form.overPct5800), minOverUnits: Number(form.minOverUnits), focStandaloneMin: Number(form.focStandaloneMin),
            warnMultiple: Number(form.warnMultiple), actMinCostYr: Number(form.actMinCostYr),
            kpiExcludedAccounts: form.kpiExcludedAccounts.split(/[\s,]+/).map((x) => x.trim()).filter(Boolean),
          },
          segmentTargets: targets.map((t) => {
            const r = rows[t.key];
            return { key: t.key, targetPct: r.targetPct.trim() === "" ? null : Number(r.targetPct), minRevYr: fromM(r.minM), maxRevYr: fromM(r.maxM), active: r.active };
          }),
          tpb: { accountFloorRatio: Number(form.floorPct) / 100, accountMinRuns: Number(form.minRuns), accountWindowMonths: Number(form.windowMonths) },
          focImport: {
            allowedProductLines: form.productLines.split(",").map((x) => x.trim()).filter(Boolean),
            formulaProducts: form.formulaProducts.split(",").map((x) => x.trim()).filter(Boolean),
          },
        }),
      });
      const data = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(data.error ?? "Save failed. Please check the values.");
      setMessage({ tone: "ok", text: "Saved." });
    } catch (cause) {
      setMessage({ tone: "error", text: cause instanceof Error ? cause.message : "Save failed." });
    } finally {
      setSaving(false);
    }
  }

  return (
    <form onSubmit={save} className="space-y-8">
      <section aria-labelledby="kpi-heading">
        <h2 id="kpi-heading" className="mb-1 text-sm font-semibold text-ink">Account KPI: segment targets</h2>
        <p className="mb-4 max-w-2xl text-xs text-muted">
          The account verdict. Give-away cost (FOC + Bonus, at Tableau cost) as a percentage of main-reagent revenue is compared with the
          target of the account&apos;s segments, weighted by their revenue. On target at or below it, Watch up to the warning multiple, Act above it.
          A segment is an assay group on a system; the revenue band (million THB a year) splits HPV into tiers, and the first active row that fits is used.
          Leave the target empty for &quot;case by case&quot;: that segment is then rated against the formula itself.
        </p>
        <div className="mb-5 overflow-x-auto">
          <table className="min-w-[40rem] text-sm">
            <thead className="bg-brand-tint text-xs text-muted">
              <tr className="border-y border-line text-left">
                <th scope="col" className="px-3 py-2">Segment</th>
                <th scope="col" className="px-3 py-2">System</th>
                <th scope="col" className="px-3 py-2">Team</th>
                <th scope="col" className="px-3 py-2 text-right">From (M/yr)</th>
                <th scope="col" className="px-3 py-2 text-right">Below (M/yr)</th>
                <th scope="col" className="px-3 py-2 text-right">Target (%)</th>
                <th scope="col" className="px-3 py-2 text-center">Active</th>
              </tr>
            </thead>
            <tbody>
              {targets.map((t) => {
                const r = rows[t.key];
                return (
                  <tr key={t.key} className="border-b border-line/60">
                    <th scope="row" className="px-3 py-1.5 text-left font-normal text-ink">{t.label}</th>
                    <td className="px-3 py-1.5 text-xs text-muted">{t.system === "any" ? "any" : t.system === "6800" ? "6800/8800" : t.system}</td>
                    <td className="px-3 py-1.5 text-xs text-muted">{t.team ?? "any"}</td>
                    <td className="px-3 py-1.5 text-right">
                      <input aria-label={`${t.label}: band from (million THB a year)`} type="number" min={0} step={0.1} value={r.minM} onChange={(e) => setRow(t.key, { minM: e.target.value })} className={SMALL} />
                    </td>
                    <td className="px-3 py-1.5 text-right">
                      <input aria-label={`${t.label}: band below (million THB a year)`} type="number" min={0} step={0.1} value={r.maxM} onChange={(e) => setRow(t.key, { maxM: e.target.value })} className={SMALL} />
                    </td>
                    <td className="px-3 py-1.5 text-right">
                      <input aria-label={`${t.label}: target %`} type="number" min={0} max={1000} step={0.5} value={r.targetPct} placeholder="case" onChange={(e) => setRow(t.key, { targetPct: e.target.value })} className={SMALL} />
                    </td>
                    <td className="px-3 py-1.5 text-center">
                      <input aria-label={`${t.label}: active`} type="checkbox" checked={r.active} onChange={(e) => setRow(t.key, { active: e.target.checked })} className="h-4 w-4 accent-[var(--brand)]" />
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
        <div className="flex flex-wrap gap-x-8 gap-y-5">
          <Field id="warnmult" label="Watch up to (× target)" hint="1.5 means up to 1.5 times the target is Watch; above it is Act." value={form.warnMultiple} onChange={set("warnMultiple")} step={0.1} max={10} />
          <Field id="actmin" label="Flag Act accounts from (THB a year)" hint="An Act account is flagged (Alerts list, Flagged only filter) only when its give-away cost, annualised, reaches this." value={form.actMinCostYr} onChange={set("actMinCostYr")} step={10000} max={100000000} />
          <Field id="focmin" label="Stand-alone FOC flagged from (THB, selected year)" hint="FOC given with no reagent sale (it carries VAT; main reagent given free counts too) is not compared with the formula; an account is flagged once its FOC cost in the year selected on the Dashboard reaches this (the latest 12 months of data when the Year filter is All years)." value={form.focStandaloneMin} onChange={set("focStandaloneMin")} step={1000} max={100000000} />
        </div>
        <label htmlFor="kpiex" className="mb-1 mt-5 block text-sm font-medium text-ink">Accounts with no segment target (comma-separated account numbers)</label>
        <input id="kpiex" type="text" value={form.kpiExcludedAccounts} onChange={(e) => set("kpiExcludedAccounts")(e.target.value)} className="w-full max-w-md rounded-lg border border-line-strong bg-surface px-3 py-2 text-sm tabular-nums focus:border-brand focus:outline-none" />
        <p className="mt-1 max-w-md text-xs text-muted">Tenders and other special contracts, e.g. MoH Cambodia. Leading zeros are optional. These accounts show &quot;No segment target&quot; and are never flagged on the KPI.</p>
      </section>

      <section aria-labelledby="alert-heading">
        <h2 id="alert-heading" className="mb-1 text-sm font-semibold text-ink">Item Over Quota (information)</h2>
        <p className="mb-4 max-w-2xl text-xs text-muted">
          Shown on each item, not counted as an alert. Each reagent bill (a month with reagent sales) is allowed +1 of an item as extra Bonus: over quota by no more than the
          number of bills is a yellow Warning, over by more than that is a red Over Quota. The percentage below is used only when an account&apos;s bill count is unknown (no reagent sales in the period): then an item is red when the
          excess is at least the minimum number of units <em>and</em> more than that percentage of its entitlement, and yellow otherwise.
        </p>
        <div className="flex flex-wrap gap-x-8 gap-y-5">
          <Field id="pct6800" label="cobas 6800/8800: over by more than (%)" hint="Also used for cobas 4800. An account with both platforms uses the lower of the two percentages." value={form.overPct6800} onChange={set("overPct6800")} step={0.5} max={1000} />
          <Field id="pct5800" label="cobas 5800: over by more than (%)" hint="Used for accounts on cobas 5800 only." value={form.overPct5800} onChange={set("overPct5800")} step={0.5} max={1000} />
          <Field id="minunits" label="and at least (units)" hint="Smaller overshoots, such as rounding crumbs, are ignored." value={form.minOverUnits} onChange={set("minOverUnits")} step={0.5} max={1000} />
        </div>
      </section>

      <section aria-labelledby="tpb-heading">
        <h2 id="tpb-heading" className="mb-1 text-sm font-semibold text-ink">Per-account TPB</h2>
        <p className="mb-4 max-w-2xl text-xs text-muted">
          With enough runs, an account&apos;s own tests per run replaces the national TPB when working out how many
          runs an order needs. It is never taken below the floor, so a site that runs a few samples per run does not
          earn several times the consumables of a site that fills its plate.
        </p>
        <div className="flex flex-wrap gap-x-8 gap-y-5">
          <Field id="floor" label="Floor (% of national TPB)" hint="50 means the account's TPB is never counted as lower than half the national value." value={form.floorPct} onChange={set("floorPct")} step={1} max={100} />
          <Field id="minruns" label="Minimum runs to trust an account's own TPB" hint="Below this, the national TPB is used." value={form.minRuns} onChange={set("minRuns")} max={1000} />
          <Field id="window" label="Months of usage to pool" hint="The latest months loaded in Instrument usage." value={form.windowMonths} onChange={set("windowMonths")} max={24} />
        </div>
      </section>

      <section aria-labelledby="import-heading">
        <h2 id="import-heading" className="mb-1 text-sm font-semibold text-ink">FOC import: Products</h2>
        <p className="mb-4 max-w-2xl text-xs text-muted">
          The Tableau export covers every Product (PL3: Molecular Lab, Core Lab, ...) in the company. Only rows whose Product is listed
          here are imported, so Core Lab or NPC rows never mix into the Molecular figures.
        </p>
        <label htmlFor="lines" className="mb-1 block text-sm font-medium text-ink">Products to import (comma-separated)</label>
        <input id="lines" type="text" required value={form.productLines} onChange={(e) => set("productLines")(e.target.value)} className="w-full max-w-md rounded-lg border border-line-strong bg-surface px-3 py-2 text-sm focus:border-brand focus:outline-none" />
        <p className="mt-1 max-w-md text-xs text-muted">Names as Tableau writes them, e.g. MOLECULAR LAB. Not case sensitive.</p>
              <label htmlFor="formula" className="mb-1 mt-4 block text-sm font-medium text-ink">Products whose quota is the formula (comma-separated)</label>
        <input id="formula" type="text" required value={form.formulaProducts} onChange={(e) => set("formulaProducts")(e.target.value)} className="w-full max-w-md rounded-lg border border-line-strong bg-surface px-3 py-2 text-sm focus:border-brand focus:outline-none" />
        <p className="mt-1 max-w-md text-xs text-muted">These use the cumulative Calculator formula (Molecular Lab). Every other imported Product uses the yearly Quota(Year) from the Tableau file.</p>
      </section>

      <div className="flex items-center gap-3">
        <Button type="submit" disabled={saving}>{saving ? "Saving..." : "Save settings"}</Button>
        {message && (
          <p role={message.tone === "error" ? "alert" : "status"} className={message.tone === "error" ? "text-sm text-negative" : "text-sm text-positive"}>
            {message.text}
          </p>
        )}
      </div>
    </form>
  );
}
