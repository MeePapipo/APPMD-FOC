import { describe, expect, it } from "vitest";
import { computeEntitlement, type MaterialGiven, type RoomSplit } from "./entitlement";
import { roomSplitFromUsage } from "./roomSplit";
import type { AssayLite, ItemLite } from "@/lib/calc/types";
import type { TpbTableInput } from "@/lib/calc/tpb";

const tpbInput: TpbTableInput = { floors: { "6800": 24, "5800": 6 }, values: [] };

// 6800 and 5800 share reagent kits (same material, same code); each system has its own batch row.
const assays: AssayLite[] = [
  { system: "6800", code: "MPX", description: "MPX", materialNo: "R-MPX", batchRow: 1, packSize: 96, price: 1000 },
  { system: "6800", code: "HIV", description: "HIV", materialNo: "R-HIV", batchRow: 2, packSize: 96, price: 1000 },
  { system: "6800", code: "HBV", description: "HBV", materialNo: "R-HBV", batchRow: 3, packSize: 96, price: 1000 },
  { system: "5800", code: "MPX", description: "MPX", materialNo: "R-MPX", batchRow: 1, packSize: 96, price: 1000 },
  { system: "5800", code: "HIV", description: "HIV", materialNo: "R-HIV", batchRow: 2, packSize: 96, price: 1000 },
  { system: "5800", code: "HBV", description: "HBV", materialNo: "R-HBV", batchRow: 3, packSize: 96, price: 1000 },
];
const base = { appliesTo: null, coverage: 1, price: 100, onDemand: false, optional: false } as const;
const items: ItemLite[] = [
  // WASH: one material on both models, per run on the 6800, per test on the 5800 (as in the master file).
  { ...base, system: "6800", materialNo: "WASH", description: "Wash", driver: "BATCH", consumption: 1, packSize: 1 },
  { ...base, system: "5800", materialNo: "WASH", description: "Wash", driver: "TEST", consumption: 1, packSize: 96 },
  // Model-specific plates.
  { ...base, system: "6800", materialNo: "PLATE68", description: "Plate 6800", driver: "BATCH", consumption: 1, packSize: 1 },
  { ...base, system: "5800", materialNo: "PLATE58", description: "Plate 5800", driver: "BATCH", consumption: 1, packSize: 1 },
];

const given = (o: Partial<MaterialGiven>): MaterialGiven => ({ sold: 0, foc: 0, bonus: 0, freeCost: 0, productName: "x", ...o });
// 10 kits of MPX (960 tests) and 2 kits of HIV (192 tests) sold.
const got = () => new Map<string, MaterialGiven>([["R-MPX", given({ sold: 10 })], ["R-HIV", given({ sold: 2 })]]);

const rooms: RoomSplit = {
  share: { MPX: { "6800": 100, "5800": 0 }, HIV: { "6800": 0, "5800": 50 } },
  labels: { "6800": "SN2145", "5800": "SN1672" },
};

describe("roomSplitFromUsage", () => {
  it("is null for an account with only one model, so nothing changes for it", () => {
    expect(roomSplitFromUsage([{ assayCode: "MPX", samples: 10, systemClass: "c6800", serial: "1" }, { assayCode: "HIV", samples: 5, systemClass: "c8800", serial: "2" }])).toBeNull();
  });
  it("gives each assay's samples per model and names the instruments", () => {
    const r = roomSplitFromUsage([
      { assayCode: "MPX", samples: 40, systemClass: "c6800", serial: "2145" },
      { assayCode: "HIV", samples: 30, systemClass: "c5800", serial: "1672" },
      { assayCode: "HIV", samples: 10, systemClass: "c6800", serial: "2145" },
    ]);
    expect(r).toEqual({ share: { MPX: { "6800": 40, "5800": 0 }, HIV: { "6800": 10, "5800": 30 } }, labels: { "6800": "SN2145", "5800": "SN1672" } });
  });
});

describe("computeEntitlement with a room split", () => {
  const row = (r: ReturnType<typeof computeEntitlement>, mat: string) => r.rows.find((x) => x.materialNo === mat);

  it("each model earns from the tests it runs; the account quota is the sum, and byRoom adds up to it", () => {
    const r = computeEntitlement(got(), assays, items, new Set(), tpbInput, undefined, null, rooms);
    // 6800 runs MPX only: 960 / 24 = 40 runs -> 40 WASH, 40 6800 plates. 5800 runs HIV only: 192 tests -> 2 WASH, 192 / 6 = 32 plates.
    expect(row(r, "WASH")).toMatchObject({ expected: 42, byRoom: { "6800": 40, "5800": 2, "4800": 0, unassigned: 0 } });
    expect(row(r, "PLATE68")).toMatchObject({ expected: 40, byRoom: { "6800": 40, "5800": 0, "4800": 0, unassigned: 0 } });
    expect(row(r, "PLATE58")).toMatchObject({ expected: 32, byRoom: { "6800": 0, "5800": 32, "4800": 0, unassigned: 0 } });
    expect(r.rooms).toEqual(rooms.labels);
    expect(r.platform.platform).toBe("both");
    expect(r.assayTests).toEqual([{ code: "HIV", tests: 192, batches: 32 }, { code: "MPX", tests: 960, batches: 40 }]);
  });

  it("without a split every test is assumed on each model and the larger figure taken (the old rule, kept for everyone else)", () => {
    const r = computeEntitlement(got(), assays, items, new Set(), tpbInput, undefined, null, null);
    // All 1152 tests on the 6800: 40 + 8 runs; all on the 5800: 160 + 32 runs.
    expect(row(r, "PLATE68")?.expected).toBe(48);
    expect(row(r, "PLATE58")?.expected).toBe(192);
    expect(row(r, "WASH")?.expected).toBe(48);
    expect(row(r, "WASH")?.byRoom).toBeUndefined();
  });

  it("an assay eLP has no usage for keeps the old rule on its own tests, shown as not split", () => {
    const g = got();
    g.set("R-HBV", given({ sold: 1 })); // 96 tests, no eLP share
    const r = computeEntitlement(g, assays, items, new Set(), tpbInput, undefined, null, rooms);
    // HBV alone: 6800 -> 4 runs -> 4 WASH; 5800 -> 96 tests -> 1 WASH. Max = 4, unassigned.
    expect(row(r, "WASH")).toMatchObject({ expected: 46, byRoom: { "6800": 40, "5800": 2, "4800": 0, unassigned: 4 } });
  });

  it("an assay run on both models is split by its eLP share", () => {
    const both: RoomSplit = { ...rooms, share: { ...rooms.share, MPX: { "6800": 75, "5800": 25 } } };
    const r = computeEntitlement(got(), assays, items, new Set(), tpbInput, undefined, null, both);
    // MPX 720 tests on the 6800 (30 runs), 240 on the 5800 (40 runs) + HIV 192 (32 runs).
    expect(row(r, "PLATE68")?.byRoom).toMatchObject({ "6800": 30 });
    expect(row(r, "PLATE58")?.byRoom).toMatchObject({ "5800": 72 });
  });
});
