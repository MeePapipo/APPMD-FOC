/**
 * One-off analysis (not used by the app): give-away cost (FOC + Bonus) as % of
 * reagent revenue, per segment (assay group x cobas system), to seed KPI targets.
 *
 * Allocation: each account's give-away cost is split across the assay groups it
 * runs. Free main reagent goes straight to its own group; every other item is
 * split by the Quota value (the Calculator formula at master prices) each group
 * earns on its own, so HPV's heavier consumables-per-baht is not hidden in MPX's
 * revenue. Accounts with no Quota at all fall back to their revenue mix.
 * System: eLP installed base (Instrument, joined by account number) first,
 * the engine's platform markers second.
 *
 *   DATABASE_URL=... npx tsx scripts/analysis-giveaway-kpi.ts > out.csv
 */
import { prisma } from "@/lib/prisma";
import { loadEngineData, loadOwnTpbByAccount } from "@/lib/calc/service";
import { resolveAccountTpb } from "@/lib/calc/accountTpb";
import { accountNumberFromName, buildGot } from "@/lib/dashboard/accountGiven";
import { computeEntitlement, detectPlatform } from "@/lib/dashboard/entitlement";
import { inItemGroups } from "@/lib/dashboard/itemGroups";
import { loadAlertThresholds } from "@/lib/dashboard/alertSettings";

const WINDOWS = [
  { label: "2025", from: 2025 * 12 + 1, to: 2025 * 12 + 12 },
  { label: "R12M Oct25-Sep26", from: 2025 * 12 + 10, to: 2026 * 12 + 9 },
];

function groupOf(code: string): string {
  if (code === "MPX") return "Blood screening (MPX)";
  if (code.startsWith("HPV4800")) return "HPV 4800";
  if (code.startsWith("HPV")) return "HPV";
  if (/EGFR|KRAS|BRAF|PIK3CA/.test(code)) return "Oncology 4800";
  if (/^(HIVQ|HIVQ_PSC|HIVQL|HIVQL_DBS|HBV|HCV|CMV|EBV|BKV|HEV|HBVRNA|HDV|HBV4800|HCV4800|CMV4800)$/.test(code)) return "Virology";
  return "Other (CT/NG, MTB, SARS...)";
}

async function main() {
  const [{ assays, items, tpbInput: nationalTpb }, additional, alert, own, accounts, instruments] = await Promise.all([
    loadEngineData(),
    prisma.additionalFocItem.findMany({ where: { active: true }, select: { materialNo: true } }),
    loadAlertThresholds(),
    loadOwnTpbByAccount(),
    prisma.account.findMany({ select: { id: true, accountNumber: true } }),
    prisma.instrument.findMany({ select: { accountId: true, systemClass: true } }),
  ]);
  const additionalMats = new Set(additional.map((a) => a.materialNo));
  const idByNumber = new Map(accounts.map((a) => [a.accountNumber, a.id]));
  const sysById = new Map<string, Set<string>>();
  for (const i of instruments) {
    if (!i.accountId) continue;
    const s = sysById.get(i.accountId) ?? new Set<string>();
    s.add(i.systemClass.replace("c", ""));
    sysById.set(i.accountId, s);
  }
  // reagent material -> group (shared 5800/6800 materials map to the same code)
  const groupByMat = new Map<string, string>();
  for (const a of assays) if (!groupByMat.has(a.materialNo)) groupByMat.set(a.materialNo, groupOf(a.code));

  const rows = await prisma.focActual.findMany({
    where: { OR: [{ product: "MOLECULAR LAB" }, { product: null }] },
  });
  // Superseded kits still in the sales data but not in the master: count them as their successor
  // (same pack size), for revenue and for the Quota they earn.
  const ALIAS: Record<string, string> = { "06997716190": "09040862190" }; // MPX 480T CE-IVD -> IVD
  const kept = rows
    .filter((r) => inItemGroups(r.category, null)) // drops instruments, spare parts
    .map((r) => (ALIAS[r.materialNo] ? { ...r, materialNo: ALIAS[r.materialNo] } : r));

  type Agg = { rev: number; foc: number; bonus: number; accts: Set<string>; ratios: number[] };
  const out = new Map<string, Agg>();
  const detail: string[][] = [];

  for (const w of WINDOWS) {
    const byAcct = new Map<string, typeof kept>();
    for (const r of kept) {
      const p = r.year * 12 + r.month;
      if (p < w.from || p > w.to) continue;
      const l = byAcct.get(r.accountName) ?? [];
      l.push(r);
      byAcct.set(r.accountName, l);
    }
    for (const [name, list] of byAcct) {
      const no = accountNumberFromName(name);
      const id = no ? idByNumber.get(no) : undefined;
      const ownTpb = id ? own.ownByAccount.get(id) : undefined;
      const tpbInput = ownTpb ? resolveAccountTpb(nationalTpb, ownTpb, own.settings).input : nationalTpb;

      // revenue + directly-attributable free reagent per group
      const rev = new Map<string, number>();
      const direct = new Map<string, { foc: number; bonus: number }>();
      let poolFoc = 0, poolBonus = 0;
      for (const r of list) {
        const g = groupByMat.get(r.materialNo);
        if (g) {
          rev.set(g, (rev.get(g) ?? 0) + r.revenue);
          const d = direct.get(g) ?? { foc: 0, bonus: 0 };
          d.foc += r.focCost; d.bonus += r.bonusCost;
          direct.set(g, d);
        } else { poolFoc += r.focCost; poolBonus += r.bonusCost; }
      }
      const totalRev = [...rev.values()].reduce((s, v) => s + v, 0);
      if (totalRev <= 0 && poolFoc + poolBonus <= 0) continue;

      // Quota value each group earns on its own (non-reagent rows kept so platform detection is unchanged)
      const groups = [...new Set([...rev.keys(), ...direct.keys()])];
      const quota = new Map<string, number>();
      for (const g of groups) {
        const sub = list.filter((r) => { const gg = groupByMat.get(r.materialNo); return !gg || gg === g; });
        const e = computeEntitlement(buildGot(sub), assays, items, additionalMats, tpbInput, alert);
        quota.set(g, e.net.entitledValue);
      }
      const qSum = [...quota.values()].reduce((s, v) => s + v, 0);
      const weight = (g: string) => (qSum > 0 ? (quota.get(g) ?? 0) / qSum : totalRev > 0 ? (rev.get(g) ?? 0) / totalRev : 1 / Math.max(1, groups.length));

      // system: eLP first, platform markers second
      const elp = id ? sysById.get(id) : undefined;
      let sys: string;
      if (elp && elp.size) {
        const has658 = [...elp].sort().join("+");
        sys = has658;
      } else {
        const p = detectPlatform(buildGot(list)).platform;
        sys = p === "both" ? "5800+6800" : p === "unknown" ? "unknown" : p.replace("+4800", "");
      }
      const sysLabel = (g: string) => (g.includes("4800") ? "4800" : sys.includes("8800") ? "6800/8800" : sys);

      if (groups.length === 0) groups.push("(no reagent sale)");
      for (const g of groups) {
        const wgt = groups.length === 1 ? 1 : weight(g);
        const d = direct.get(g) ?? { foc: 0, bonus: 0 };
        const foc = d.foc + poolFoc * wgt, bonus = d.bonus + poolBonus * wgt, r = rev.get(g) ?? 0;
        const key = `${w.label}|${g}|${sysLabel(g)}`;
        const a = out.get(key) ?? { rev: 0, foc: 0, bonus: 0, accts: new Set(), ratios: [] };
        a.rev += r; a.foc += foc; a.bonus += bonus; a.accts.add(name);
        if (r > 0) a.ratios.push((foc + bonus) / r);
        out.set(key, a);
        detail.push([w.label, name, g, sysLabel(g), r.toFixed(0), foc.toFixed(0), bonus.toFixed(0), r > 0 ? ((100 * (foc + bonus)) / r).toFixed(1) : "", wgt.toFixed(3)]);
      }
    }
  }

  const pct = (xs: number[], q: number) => {
    if (!xs.length) return "";
    const s = [...xs].sort((a, b) => a - b), i = (s.length - 1) * q, lo = Math.floor(i), hi = Math.ceil(i);
    return (100 * (s[lo] + (s[hi] - s[lo]) * (i - lo))).toFixed(1);
  };
  console.log("SUMMARY");
  console.log("window,group,system,accounts,revenue,foc,bonus,pct_total,pct_bonus,p25,p50,p75");
  for (const [k, a] of [...out].sort()) {
    const [w, g, s] = k.split("|");
    console.log([w, g, s, a.accts.size, a.rev.toFixed(0), a.foc.toFixed(0), a.bonus.toFixed(0),
      a.rev > 0 ? ((100 * (a.foc + a.bonus)) / a.rev).toFixed(1) : "", a.rev > 0 ? ((100 * a.bonus) / a.rev).toFixed(1) : "",
      pct(a.ratios, 0.25), pct(a.ratios, 0.5), pct(a.ratios, 0.75)].map((v) => `"${v}"`).join(","));
  }
  console.log("DETAIL");
  console.log("window,account,group,system,revenue,foc,bonus,pct,alloc_weight");
  for (const d of detail) console.log(d.map((v) => `"${v.replace(/"/g, "'")}"`).join(","));
  await prisma.$disconnect();
}
main();
