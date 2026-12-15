import { BE_OFFSET, THAI_MONTHS } from "@/lib/dashboard/focActualsImport";
import { englishLabName, instrumentKey } from "./instrumentMap";

/**
 * Parsers for the two eLP "SamplesPerRun" exports (UTF-16 LE, tab-delimited).
 * Client-safe on purpose: the usage export is ~60 MB for one month, so the
 * browser reads it and sends only the summarised rows (a few hundred) to the server.
 *
 * SamplesPerRunTable: one row per instrument x run start x test x kit lot, one
 * column per run id; a filled cell is that test's sample count in that run.
 * SamplesPerRunAVGTable: one row per instrument with its laboratory name.
 */

/** eLP test name -> the master-data assay family. Other names are reported, not guessed. */
export const ELP_TEST_TO_ASSAY: Record<string, string> = {
  "HPV-GT": "HPV", // U_HPV_GT is left out of FOC on purpose (praditww, 2026-08-28 / 2026-10-26)
  "HIV-1": "HIVQ",
  "HIV-1/2Qual-Serum/Plasma": "HIVQL",
  MPX: "MPX", "MPX-E": "MPX",
  HBV: "HBV", "HBV-RNA-RUO": "HBVRNA",
  HCV: "HCV", CMV: "CMV", HEV: "HEV", EBV: "EBV", BKV: "BKV",
  "CT/NG": "CTNG",
  MTB: "MTB", "MTB-RIF/INH": "RIFINH",
  "SCoV2-QL": "SARS",
  Malaria: "MALARIA",
};

export type UsageRow = { month: string; serial: string; systemClass: string; assay: string; runs: number; samples: number };

/**
 * Run pattern per instrument x month (eLP's month; days and gaps in Thai local time), for the wash/lysis allowance. `runs` are physical
 * runs (a run with three tests is one run). `prepares` / `drains` count only the gaps between runs inside
 * the month; the gap before the first run is worked out later from the previous month's `lastRunAt`.
 */
export type RunMonthRow = {
  month: string; serial: string; systemClass: string;
  runs: number;
  /** Run x assay pairs of the assays the app knows: what a BATCH item counts as runs in the Calculator. */
  pairs: number;
  samples: number; runDays: number; prepares: number; drains: number;
  /** ISO, Thai local wall-clock time written as UTC ("2026-09-01T08:15:00.000Z" = 08:15 in Thailand). */
  firstRunAt: string; lastRunAt: string;
};

/** Idle longer than this before a run = the instrument went through Prepare again (RDK: idle in Ready 6 h). */
export const PREPARE_GAP_HOURS = 6;
/** No run (no reservoir fill) for longer than this = the 5800 wash reservoir is invalid and drained (RDK: 5-day dwell). */
export const DRAIN_GAP_DAYS = 5;

export type UsageParse = {
  rows: UsageRow[];
  runMonths: RunMonthRow[];
  months: string[]; // "2026-09", oldest first
  instruments: number;
  unknownTests: Record<string, number>; // eLP test names with no assay mapping -> cells seen
};

function decode(buf: Uint8Array): string {
  const utf16 = buf[0] === 0xff && buf[1] === 0xfe;
  return new TextDecoder(utf16 ? "utf-16le" : "utf-8").decode(buf).replace(/^﻿/, "");
}

/**
 * eLP date + time cells (UTC) -> Thai local wall-clock time as a Date whose UTC fields read as Thai time.
 * "วันอังคาร, 01 กันยายน 2569" + "17:30:00" -> 2026-09-02T00:30Z (00:30 on 2 Sep in Thailand).
 */
export function localRunTime(dateText: string, timeText: string): Date | null {
  const m = dateText.match(/(\d{1,2})\s+(\S+)\s+(\d{4})/);
  const t = timeText?.match(/^(\d{1,2}):(\d{2})(?::(\d{2}))?/);
  if (!m || !(m[2] in THAI_MONTHS) || !t) return null;
  const utc = Date.UTC(Number(m[3]) - BE_OFFSET, THAI_MONTHS[m[2]] - 1, Number(m[1]), Number(t[1]), Number(t[2]), Number(t[3] ?? 0));
  return new Date(utc + 7 * 3600_000);
}

/** "วันอังคาร, 01 กันยายน 2569" -> "2026-09". */
export function monthOfThaiDate(text: string): string | null {
  const m = text.match(/(\d{1,2})\s+(\S+)\s+(\d{4})/);
  if (!m || !(m[2] in THAI_MONTHS)) return null;
  const year = Number(m[3]) - BE_OFFSET;
  return `${year}-${String(THAI_MONTHS[m[2]]).padStart(2, "0")}`;
}

export function parseSamplesPerRun(buf: Uint8Array): UsageParse {
  // Line by line, never holding the whole grid: one month is ~5,500 rows x ~5,000 columns.
  const lines = decode(buf).split("\n");
  const header = lines[1]?.replace(/\r$/, "").split("\t") ?? [];
  if (header[0] !== "System Class" || header[1] !== "System Serial No" || header[4] !== "Test Name") {
    throw new Error("ไม่ใช่ไฟล์ SamplesPerRunTable จาก eLP (ไม่พบหัวคอลัมน์ System Class / System Serial No / Test Name)");
  }

  // A run can carry several tests (and a test several kit lots); a "run" for TPB is one (run, test) pair.
  const pairs = new Map<string, { month: string; serial: string; systemClass: string; assay: string; samples: number }>();
  const unknownTests: Record<string, number> = {};
  // Physical runs: one column per run id, so the column index is the run within this file.
  const physical = new Map<number, { month: string; serial: string; systemClass: string; at: Date; samples: number }>();
  let lastDate = "";
  for (let i = 2; i < lines.length; i++) {
    const line = lines[i];
    if (!line || line === "\r") continue;
    const cells = line.replace(/\r$/, "").split("\t");
    if (cells[2]) lastDate = cells[2]; // merged date cells can come through blank
    const month = monthOfThaiDate(cells[2] || lastDate);
    const systemClass = cells[0], serial = cells[1], test = cells[4];
    if (!month || !serial || !systemClass || !test) continue;
    const assay = ELP_TEST_TO_ASSAY[test];
    const at = localRunTime(cells[2] || lastDate, cells[3] ?? "");
    for (let c = 7; c < cells.length; c++) {
      const v = cells[c];
      if (!v) continue;
      const samples = Number(v.replace(/,/g, ""));
      if (!Number.isFinite(samples)) continue;
      if (at) {
        const run = physical.get(c) ?? { month, serial, systemClass, at, samples: 0 };
        if (assay) run.samples += samples;
        physical.set(c, run);
      }
      if (!assay) { unknownTests[test] = (unknownTests[test] ?? 0) + 1; continue; }
      const key = `${c}|${test}|${serial}|${systemClass}`;
      const cur = pairs.get(key) ?? { month, serial, systemClass, assay, samples: 0 };
      cur.samples += samples;
      pairs.set(key, cur);
    }
  }

  const agg = new Map<string, UsageRow>();
  for (const p of pairs.values()) {
    const key = `${p.month}|${instrumentKey(p.serial, p.systemClass)}|${p.assay}`;
    const cur = agg.get(key) ?? { month: p.month, serial: p.serial, systemClass: p.systemClass, assay: p.assay, runs: 0, samples: 0 };
    cur.runs += 1;
    cur.samples += p.samples;
    agg.set(key, cur);
  }
  const rows = [...agg.values()].sort((a, b) => a.month.localeCompare(b.month) || a.serial.localeCompare(b.serial) || a.assay.localeCompare(b.assay));
  const pairsOf = new Map<string, number>();
  for (const r of rows) {
    const k = `${r.month}|${instrumentKey(r.serial, r.systemClass)}`;
    pairsOf.set(k, (pairsOf.get(k) ?? 0) + r.runs);
  }
  return {
    rows,
    runMonths: runMonthsOf([...physical.values()]).map((m) => ({ ...m, pairs: pairsOf.get(`${m.month}|${instrumentKey(m.serial, m.systemClass)}`) ?? 0 })),
    months: [...new Set(rows.map((r) => r.month))].sort(),
    instruments: new Set(rows.map((r) => instrumentKey(r.serial, r.systemClass))).size,
    unknownTests,
  };
}

/**
 * Physical runs -> one RunMonthRow per instrument x month. The month is eLP's own (its UTC date, like the usage
 * rows), so a month never straddles two export files; days and gaps use Thai local time.
 */
export function runMonthsOf(runs: { month: string; serial: string; systemClass: string; at: Date; samples: number }[]): Omit<RunMonthRow, "pairs">[] {
  const groups = new Map<string, typeof runs>();
  for (const r of runs) {
    const key = `${r.month}|${instrumentKey(r.serial, r.systemClass)}`;
    const list = groups.get(key) ?? [];
    list.push(r);
    groups.set(key, list);
  }
  const out: Omit<RunMonthRow, "pairs">[] = [];
  for (const [key, list] of groups) {
    list.sort((a, b) => a.at.getTime() - b.at.getTime());
    let prepares = 0, drains = 0;
    for (let i = 1; i < list.length; i++) {
      const gap = list[i].at.getTime() - list[i - 1].at.getTime();
      if (gap > PREPARE_GAP_HOURS * 3600_000) prepares++;
      if (gap > DRAIN_GAP_DAYS * 86_400_000) drains++;
    }
    out.push({
      month: key.slice(0, 7), serial: list[0].serial, systemClass: list[0].systemClass,
      runs: list.length,
      samples: list.reduce((s, r) => s + r.samples, 0),
      runDays: new Set(list.map((r) => r.at.toISOString().slice(0, 10))).size,
      prepares, drains,
      firstRunAt: list[0].at.toISOString(), lastRunAt: list.at(-1)!.at.toISOString(),
    });
  }
  return out.sort((a, b) => a.month.localeCompare(b.month) || a.serial.localeCompare(b.serial));
}

/** SamplesPerRunAVGTable -> "serial|class" -> English laboratory name. */
export function parseLabTable(buf: Uint8Array): Record<string, string> {
  const lines = decode(buf).split("\n").filter((l) => l.trim());
  const header = lines[0]?.replace(/\r$/, "").split("\t") ?? [];
  const idx = { lab: header.indexOf("Laboratory"), cls: header.indexOf("System Class"), serial: header.indexOf("System Serial No") };
  if (idx.lab < 0 || idx.cls < 0 || idx.serial < 0) {
    throw new Error("ไม่ใช่ไฟล์ SamplesPerRunAVGTable จาก eLP (ไม่พบหัวคอลัมน์ Laboratory / System Class / System Serial No)");
  }
  const labs: Record<string, string> = {};
  for (const line of lines.slice(1)) {
    const cells = line.replace(/\r$/, "").split("\t");
    const name = englishLabName(cells[idx.lab] ?? "");
    if (name && cells[idx.serial] && cells[idx.cls]) labs[instrumentKey(cells[idx.serial], cells[idx.cls])] = name;
  }
  return labs;
}
