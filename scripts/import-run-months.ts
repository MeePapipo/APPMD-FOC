/**
 * Loads the run pattern (InstrumentRunMonth: physical runs, run days, Prepare and 5800 reservoir-drain gaps) from
 * eLP SamplesPerRunTable exports, for the wash/lysis allowance (src/lib/calc/fluidics.ts). Same parser as the
 * Admin > Instruments upload, which does this for each new month; this script is for back-filling many months.
 *
 * Only instruments the app already has (Instrument, by serial + class) are loaded; others are listed. Stored
 * instrument-months are replaced. Files may be UTF-16 (raw eLP export) or UTF-8.
 * Pass the files oldest first: an export often carries the first days of the next month, and the later file's
 * full month must be the one that stays.
 *
 * Run:
 *   DATABASE_URL=<db> npx tsx scripts/import-run-months.ts <SamplesPerRunTable files...>
 * Against Neon from the Roche network the WebSocket driver is used automatically (host ends .neon.tech); set
 * NODE_EXTRA_CA_CERTS=/etc/ssl/certs/ca-certificates.crt.
 */
import "dotenv/config";
import { readFileSync } from "node:fs";
import { basename } from "node:path";
import { PrismaClient } from "@prisma/client";
import { PrismaPg } from "@prisma/adapter-pg";
import { PrismaNeon } from "@prisma/adapter-neon";
import { neonConfig } from "@neondatabase/serverless";
import ws from "ws";
import { parseSamplesPerRun } from "../src/lib/admin/instrumentUsageImport";
import { instrumentKey } from "../src/lib/admin/instrumentMap";

const url = process.env.DATABASE_URL;
if (!url) throw new Error("Set DATABASE_URL.");
const files = process.argv.slice(2);
if (files.length === 0) throw new Error("Pass one or more SamplesPerRunTable files.");
neonConfig.webSocketConstructor = ws;
const prisma = new PrismaClient({
  adapter: new URL(url).hostname.endsWith(".neon.tech") ? new PrismaNeon({ connectionString: url }) : new PrismaPg({ connectionString: url }),
});

async function main() {
  const instruments = await prisma.instrument.findMany({ select: { id: true, serial: true, systemClass: true } });
  const idOf = new Map(instruments.map((i) => [instrumentKey(i.serial, i.systemClass), i.id]));
  const unknown = new Map<string, number>();
  for (const file of files) {
    const { runMonths, months } = parseSamplesPerRun(new Uint8Array(readFileSync(file)));
    const data = [];
    for (const r of runMonths) {
      const instrumentId = idOf.get(instrumentKey(r.serial, r.systemClass));
      if (!instrumentId) { unknown.set(`${r.serial} ${r.systemClass}`, (unknown.get(`${r.serial} ${r.systemClass}`) ?? 0) + r.runs); continue; }
      data.push({
        instrumentId, month: r.month, runs: r.runs, pairs: r.pairs, samples: r.samples, runDays: r.runDays, prepares: r.prepares, drains: r.drains,
        firstRunAt: new Date(r.firstRunAt), lastRunAt: new Date(r.lastRunAt),
      });
    }
    await prisma.$transaction([
      prisma.instrumentRunMonth.deleteMany({ where: { month: { in: [...new Set(data.map((d) => d.month))] }, instrumentId: { in: [...new Set(data.map((d) => d.instrumentId))] } } }),
      prisma.instrumentRunMonth.createMany({ data }),
    ]);
    console.log(`${basename(file)}: ${months.join(",")} -> ${data.length} instrument-months, ${data.reduce((s, d) => s + d.runs, 0)} runs`);
  }
  if (unknown.size) console.log("Not in the app's instruments (skipped):", [...unknown].map(([k, n]) => `${k} (${n} runs)`).join("; "));
}

main().finally(() => prisma.$disconnect());
