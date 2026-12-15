"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { Button } from "@/components/ui";
import type { FluidicsRule } from "@/lib/calc/fluidics";

type RuleForm = Pick<FluidicsRule, "system" | "reagent" | "perUnitMl" | "prepareMl" | "drainMl" | "lotChangeMlPerMonth" | "packMl" | "usableMl">;
type Initial = { enabled: boolean; windowMonths: number; minRuns: number; rules: (RuleForm & { driver: FluidicsRule["driver"] })[]; coverage: string[] };

const REAGENT_LABEL: Record<FluidicsRule["reagent"], string> = { wash: "Wash", lysis: "Lysis", diluent: "Specimen diluent" };

const FIELDS: { key: keyof RuleForm; label: string; hint: string }[] = [
  { key: "perUnitMl", label: "Per run / test", hint: "mL a run uses: per run for 6800/8800 wash and lysis, per test for the 5800 and for diluent" },
  { key: "prepareMl", label: "Prepare", hint: "mL per Prepare (start-up after more than 6 h idle)" },
  { key: "drainMl", label: "Reservoir drain", hint: "mL thrown away (with the prime) when a 5800 reservoir goes 5 days without a run: wash ~2 L, diluent ~400 mL" },
  { key: "lotChangeMlPerMonth", label: "Lot change / month", hint: "mL per instrument per month: how often the lot changes x what a lot change throws away, plus new-bottle degas" },
  { key: "packMl", label: "Pack", hint: "Nominal pack volume, mL" },
  { key: "usableMl", label: "Usable", hint: "What a pack gives after dead volume, residual and degas, mL" },
];

/**
 * Admin settings of the wash/lysis/diluent allowance: the bulk-reagent figures (RDK, 2026-12-15) and the history window.
 * The run pattern itself comes from the eLP SamplesPerRunTable upload on the Instruments tab.
 */
export function FluidicsSettingsControl({ initial }: { initial: Initial }) {
  const router = useRouter();
  const shown = (v: unknown) => String(Number(Number(v).toFixed(4)));
  const [enabled, setEnabled] = useState(initial.enabled);
  const [windowMonths, setWindowMonths] = useState(String(initial.windowMonths));
  const [minRuns, setMinRuns] = useState(String(initial.minRuns));
  const [rules, setRules] = useState(initial.rules.map((r) => ({ ...r, values: Object.fromEntries(FIELDS.map((f) => [f.key, shown(r[f.key])])) as Record<string, string> })));
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<{ ok: boolean; text: string } | null>(null);

  async function save() {
    setBusy(true);
    setMessage(null);
    try {
      const body = {
        enabled,
        windowMonths: Number(windowMonths),
        minRuns: Number(minRuns),
        rules: rules.map((r) => ({
          system: r.system, reagent: r.reagent,
          // An untouched field keeps its exact figure (100/24 shows as 4.1667 but saves as 100/24).
          ...Object.fromEntries(FIELDS.map((f) => [f.key, r.values[f.key] === shown(r[f.key]) ? r[f.key] : Number(r.values[f.key])])),
        })),
      };
      const res = await fetch("/api/admin/fluidics-settings", { method: "PUT", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(json.error ?? "Could not save. Please try again.");
      setMessage({ ok: true, text: "Saved. The next calculation and Dashboard load use these figures." });
      router.refresh();
    } catch (cause) {
      setMessage({ ok: false, text: cause instanceof Error ? cause.message : "Could not save. Please try again." });
    } finally {
      setBusy(false);
    }
  }

  const input = "w-20 rounded-md border border-line-strong bg-surface px-2 py-1 text-right text-sm tabular-nums text-ink";

  return (
    <section aria-labelledby="fluidics-heading" className="mb-8 border-b border-line pb-6">
      <h2 id="fluidics-heading" className="text-base font-semibold text-ink">Wash, lysis and diluent allowance</h2>
      <p className="mt-1 max-w-4xl text-sm text-muted">
        Wash, lysis and specimen diluent are worked out from each account&apos;s eLP run pattern, not only from its runs: every Prepare (start-up
        after more than 6 hours idle), lot changes, and on the 5800 the wash and diluent reservoirs thrown away after 5 days without a run. An account with fewer runs than the
        minimum on a system uses the national average. Figures from RDK (bulk reagent backgrounds 438393, 410273, 395838).
      </p>
      <p className="mt-2 text-sm text-muted">
        {initial.coverage.length
          ? <>Run pattern loaded for {initial.coverage[0]} – {initial.coverage.at(-1)} ({initial.coverage.length} months). New months come in with the SamplesPerRunTable upload on the Instruments tab.</>
          : "No run pattern loaded yet: wash, lysis and diluent use the master figures. Upload the eLP SamplesPerRunTable on the Instruments tab."}
      </p>
      <div className="mt-3 flex flex-wrap items-center gap-4 text-sm text-ink">
        <label className="flex items-center gap-2">
          <input type="checkbox" checked={enabled} onChange={(e) => setEnabled(e.target.checked)} className="h-4 w-4 rounded border-line-strong accent-brand" disabled={busy} />
          Use the run pattern (off = master figures)
        </label>
        <label className="flex items-center gap-2">
          History window
          <input type="number" min={1} max={24} value={windowMonths} onChange={(e) => setWindowMonths(e.target.value)} className={input} disabled={busy} />
          months
        </label>
        <label className="flex items-center gap-2">
          Minimum runs for an account&apos;s own figure
          <input type="number" min={1} value={minRuns} onChange={(e) => setMinRuns(e.target.value)} className={input} disabled={busy} />
        </label>
      </div>
      <div className="mt-3 overflow-x-auto">
        <table className="text-sm">
          <thead>
            <tr className="text-left text-xs text-muted">
              <th className="py-1 pr-3 font-medium">Reagent</th>
              {FIELDS.map((f) => <th key={f.key} className="px-2 py-1 text-right font-medium" title={f.hint}>{f.label} (mL)</th>)}
            </tr>
          </thead>
          <tbody>
            {rules.map((r, i) => (
              <tr key={`${r.system}-${r.reagent}`} className="border-t border-line">
                <td className="py-1.5 pr-3 text-ink">
                  {REAGENT_LABEL[r.reagent]} {r.system === "6800" ? "6800/8800" : r.system}
                  <span className="ml-1 text-xs text-muted">({r.driver === "BATCH" ? "per run" : "per test"})</span>
                </td>
                {FIELDS.map((f) => (
                  <td key={f.key} className="px-2 py-1.5 text-right">
                    <input
                      type="number" min={0} step="any" aria-label={`${r.reagent} ${r.system} ${f.label}`}
                      value={r.values[f.key]} disabled={busy} className={input}
                      onChange={(e) => setRules((prev) => prev.map((x, j) => (j === i ? { ...x, values: { ...x.values, [f.key]: e.target.value } } : x)))}
                    />
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <div className="mt-3 flex items-center gap-3">
        <Button type="button" size="sm" onClick={() => void save()} disabled={busy}>{busy ? "Saving…" : "Save wash, lysis and diluent settings"}</Button>
        {message && <p role={message.ok ? "status" : "alert"} className={`text-sm ${message.ok ? "text-positive" : "text-negative"}`}>{message.text}</p>}
      </div>
    </section>
  );
}
