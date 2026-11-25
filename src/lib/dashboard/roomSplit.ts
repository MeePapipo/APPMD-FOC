import { prisma } from "@/lib/prisma";
import { batchSystemOfClass } from "@/lib/calc/accountTpb";
import type { RoomSplit } from "./entitlement";

type UsageLike = { assayCode: string; samples: number; systemClass: string; serial: string };

/**
 * Pure: an account's RoomSplit from its eLP usage, or null unless it runs BOTH a cobas 6800/8800 and a
 * cobas 5800. Single-model accounts keep the old platform detection; nothing changes for them.
 */
export function roomSplitFromUsage(rows: UsageLike[]): RoomSplit | null {
  const share: RoomSplit["share"] = {};
  const serials = { "6800": new Set<string>(), "5800": new Set<string>() };
  for (const r of rows) {
    const sys = batchSystemOfClass(r.systemClass);
    if (!sys) continue;
    serials[sys].add(r.serial);
    if (r.samples <= 0) continue;
    const e = (share[r.assayCode] ??= { "6800": 0, "5800": 0 });
    e[sys] += r.samples;
  }
  const ran = (sys: "6800" | "5800") => Object.values(share).some((e) => e[sys] > 0);
  if (!ran("6800") || !ran("5800")) return null;
  const label = (s: Set<string>) => [...s].sort().map((x) => `SN${x}`).join(", ");
  return { share, labels: { "6800": label(serials["6800"]), "5800": label(serials["5800"]) } };
}

/**
 * Each account's RoomSplit over the same eLP window the account TPB uses (TpbSettings.accountWindowMonths),
 * keyed by Account.id. One account when `accountId` is given.
 */
export async function loadRoomSplits(accountId?: string): Promise<Map<string, RoomSplit>> {
  const settings = await prisma.tpbSettings.findUnique({ where: { id: "singleton" }, select: { accountWindowMonths: true } });
  const months = await prisma.instrumentUsageMonth.findMany({
    distinct: ["month"],
    select: { month: true },
    orderBy: { month: "desc" },
    take: settings?.accountWindowMonths ?? 4,
  });
  const usage = await prisma.instrumentUsageMonth.findMany({
    where: { month: { in: months.map((m) => m.month) }, instrument: { accountId: accountId ?? { not: null } } },
    select: { assayCode: true, samples: true, instrument: { select: { accountId: true, systemClass: true, serial: true } } },
  });
  const byAccount = new Map<string, UsageLike[]>();
  for (const u of usage) {
    const id = u.instrument.accountId!;
    const list = byAccount.get(id) ?? [];
    list.push({ assayCode: u.assayCode, samples: u.samples, systemClass: u.instrument.systemClass, serial: u.instrument.serial });
    byAccount.set(id, list);
  }
  const out = new Map<string, RoomSplit>();
  for (const [id, rows] of byAccount) {
    const split = roomSplitFromUsage(rows);
    if (split) out.set(id, split);
  }
  return out;
}
