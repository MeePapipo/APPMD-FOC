import { describe, expect, it } from "vitest";
import { localRunTime, monthOfThaiDate, parseLabTable, parseSamplesPerRun } from "./instrumentUsageImport";

const utf16 = (text: string) => new Uint8Array(Buffer.concat([Buffer.from([0xff, 0xfe]), Buffer.from(text, "utf16le")]));
const HEAD = ["System Class", "System Serial No", "Run Start Date", "Run Start Time", "Test Name", "Test Version", "Reagent Kit Lot Number"];

/** dims + one cell per run column (3 runs: r1, r2, r3). */
function usageFile(rows: { dims: [string, string, string, string]; cells: [string, string, string] }[]) {
  const top = ["", "", "", "", "", "", "", "Run ID", "Run ID", "Run ID"].join("\t");
  const labels = [...HEAD, "r1", "r2", "r3"].join("\t");
  const body = rows.map((r) => [r.dims[0], r.dims[1], r.dims[2], "01:00:00", r.dims[3], "1.0", "LOT", ...r.cells].join("\t"));
  return utf16([top, labels, ...body].join("\n") + "\n");
}

describe("monthOfThaiDate", () => {
  it("reads the Buddhist-era Thai date", () => {
    expect(monthOfThaiDate("วันอังคาร, 01 กันยายน 2569")).toBe("2026-09");
    expect(monthOfThaiDate("วันจันทร์, 31 สิงหาคม 2569")).toBe("2026-08");
  });
  it("is null for anything else", () => {
    expect(monthOfThaiDate("")).toBeNull();
    expect(monthOfThaiDate("2026-09-01")).toBeNull();
  });
});

describe("parseSamplesPerRun", () => {
  it("counts (run, test) pairs as runs and sums their samples, per instrument, month and assay", () => {
    const { rows, months, instruments } = parseSamplesPerRun(
      usageFile([
        { dims: ["c6800", "2124", "วันอังคาร, 01 กันยายน 2569", "HPV-GT"], cells: ["96", "", "40"] },
        { dims: ["c6800", "2124", "วันพุธ, 02 กันยายน 2569", "HPV-GT"], cells: ["", "50", ""] },
        { dims: ["c5800", "1295", "วันพุธ, 02 กันยายน 2569", "HCV"], cells: ["", "", "10"] },
      ]),
    );
    expect(months).toEqual(["2026-09"]);
    expect(instruments).toBe(2);
    expect(rows.find((r) => r.serial === "2124")).toMatchObject({ assay: "HPV", runs: 3, samples: 186 });
    expect(rows.find((r) => r.serial === "1295")).toMatchObject({ systemClass: "c5800", assay: "HCV", runs: 1, samples: 10 });
  });

  it("merges two kit-lot rows of the same run and test into one run", () => {
    const { rows } = parseSamplesPerRun(
      usageFile([
        { dims: ["c6800", "1", "วันอังคาร, 01 กันยายน 2569", "HBV"], cells: ["20", "", ""] },
        { dims: ["c6800", "1", "วันอังคาร, 01 กันยายน 2569", "HBV"], cells: ["30", "", ""] },
      ]),
    );
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ runs: 1, samples: 50 });
  });

  it("keeps the same serial on two system classes apart, and maps HIV-1 to HIVQ", () => {
    const { rows } = parseSamplesPerRun(
      usageFile([
        { dims: ["c6800", "1700", "วันอังคาร, 01 กันยายน 2569", "HIV-1"], cells: ["40", "", ""] },
        { dims: ["c5800", "1700", "วันอังคาร, 01 กันยายน 2569", "HIV-1"], cells: ["", "12", ""] },
      ]),
    );
    expect(rows.map((r) => `${r.systemClass}:${r.assay}:${r.samples}`).sort()).toEqual(["c5800:HIVQ:12", "c6800:HIVQ:40"]);
  });

  it("maps eLP's mixed-case Malaria to the master code MALARIA", () => {
    const { rows, unknownTests } = parseSamplesPerRun(
      usageFile([{ dims: ["c6800", "9", "วันอังคาร, 01 กันยายน 2569", "Malaria"], cells: ["30", "", ""] }]),
    );
    expect(rows.map((r) => r.assay)).toEqual(["MALARIA"]);
    expect(unknownTests).toEqual({});
  });

  it("leaves U_HPV_GT out of HPV and reports it as not counted", () => {
    const { rows, unknownTests } = parseSamplesPerRun(
      usageFile([
        { dims: ["c6800", "9", "วันอังคาร, 01 กันยายน 2569", "HPV-GT"], cells: ["90", "", ""] },
        { dims: ["c6800", "9", "วันอังคาร, 01 กันยายน 2569", "U_HPV_GT"], cells: ["", "4", ""] },
      ]),
    );
    expect(rows.map((r) => `${r.assay}:${r.runs}:${r.samples}`)).toEqual(["HPV:1:90"]);
    expect(unknownTests).toEqual({ U_HPV_GT: 1 });
  });

  it("splits months and reports tests it cannot map instead of guessing", () => {
    const { rows, months, unknownTests } = parseSamplesPerRun(
      usageFile([
        { dims: ["c6800", "1", "วันจันทร์, 31 สิงหาคม 2569", "MPX"], cells: ["96", "", ""] },
        { dims: ["c6800", "1", "วันอังคาร, 01 กันยายน 2569", "MPX"], cells: ["", "90", ""] },
        { dims: ["c6800", "1", "วันอังคาร, 01 กันยายน 2569", "NEWTEST"], cells: ["", "", "5"] },
      ]),
    );
    expect(months).toEqual(["2026-08", "2026-09"]);
    expect(rows).toHaveLength(2);
    expect(unknownTests).toEqual({ NEWTEST: 1 });
  });

  it("rejects a file that is not the usage export", () => {
    expect(() => parseSamplesPerRun(utf16("a\tb\nc\td\n"))).toThrow(/SamplesPerRunTable/);
  });
});

describe("parseLabTable", () => {
  it("maps serial + class to the English lab name", () => {
    const text = ["City\tCountry\tLaboratory\tSystem Class\tSystem Key\tSystem Serial No", "Phichit\tThailand\tPICHIT HOSPITAL  รพ.พิจิตร\tc5800\t1700.c5800.th\t1700"].join("\n");
    expect(parseLabTable(utf16(text))).toEqual({ "1700|c5800": "PICHIT HOSPITAL" });
  });
});

/** Wide file with a time per row and one run column per row (row i fills run column i). */
function timedFile(rows: { cls: string; serial: string; date: string; time: string; test: string; samples: number }[]) {
  const top = ["", "", "", "", "", "", "", ...rows.map(() => "Run ID")].join("\t");
  const labels = [...HEAD, ...rows.map((_, i) => `r${i}`)].join("\t");
  const body = rows.map((r, i) => [r.cls, r.serial, r.date, r.time, r.test, "1.0", "LOT", ...rows.map((_, j) => (j === i ? String(r.samples) : ""))].join("\t"));
  return utf16([top, labels, ...body].join("\n") + "\n");
}

describe("localRunTime", () => {
  it("turns eLP's UTC date and time into Thai wall-clock time", () => {
    expect(localRunTime("วันอังคาร, 01 กันยายน 2569", "17:30:00")?.toISOString()).toBe("2026-09-02T00:30:00.000Z");
    expect(localRunTime("วันอังคาร, 01 กันยายน 2569", "")).toBeNull();
  });
});

describe("parseSamplesPerRun run pattern", () => {
  it("counts physical runs, run days, Prepare (> 6 h idle) and 5800 drains (> 5 days) inside the month", () => {
    const d = (day: string) => `วันอังคาร, ${day} กันยายน 2569`;
    const { runMonths } = parseSamplesPerRun(timedFile([
      // 1 Sep: two runs 2 h apart (one Prepare at the start, not counted inside the month), the second carries two tests.
      { cls: "c5800", serial: "9", date: d("01"), time: "01:00:00", test: "HBV", samples: 10 },
      { cls: "c5800", serial: "9", date: d("01"), time: "03:00:00", test: "HCV", samples: 5 },
      // same day 10 h later: Prepare
      { cls: "c5800", serial: "9", date: d("01"), time: "13:00:00", test: "HBV", samples: 4 },
      // 8 Sep: > 5 days idle -> Prepare + drain
      { cls: "c5800", serial: "9", date: d("08"), time: "02:00:00", test: "HBV", samples: 6 },
    ]));
    expect(runMonths).toHaveLength(1);
    expect(runMonths[0]).toMatchObject({ month: "2026-09", serial: "9", runs: 4, pairs: 4, samples: 25, runDays: 2, prepares: 2, drains: 1 });
    expect(runMonths[0].firstRunAt).toBe("2026-09-01T08:00:00.000Z");
    expect(runMonths[0].lastRunAt).toBe("2026-09-08T09:00:00.000Z");
  });

  it("keeps eLP's month even when Thai time is already the next day", () => {
    const { runMonths } = parseSamplesPerRun(timedFile([
      { cls: "c6800", serial: "5", date: "วันพุธ, 30 กันยายน 2569", time: "20:00:00", test: "HBV", samples: 90 },
    ]));
    expect(runMonths[0]).toMatchObject({ month: "2026-09", runDays: 1, prepares: 0, drains: 0 });
    expect(runMonths[0].firstRunAt).toBe("2026-10-01T03:00:00.000Z");
  });
});
