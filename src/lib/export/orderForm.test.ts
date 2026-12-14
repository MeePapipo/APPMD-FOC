import { describe, expect, it } from "vitest";
import ExcelJS from "exceljs";
import JSZip from "jszip";
import { fillOrderForm, orderFormItems, OrderFormError, readOrderFormTemplate, setCell } from "./orderForm";

/** A miniature of the order desk's form: the same labels, input cells, a formula, a comment and a Customer Master. */
async function template(): Promise<Uint8Array> {
  const wb = new ExcelJS.Workbook();
  const form = wb.addWorksheet("Form");
  form.getCell("B6").value = "Sold to code:";
  form.getCell("C6").value = null;
  form.getCell("C6").fill = { type: "pattern", pattern: "solid", fgColor: { argb: "FFFFFF00" } };
  form.getCell("D6").value = { formula: "IFERROR(VLOOKUP(--C6,'Customer Master'!A:D,2,FALSE),\"\")" };
  form.getCell("G10").value = "Created by";
  form.getCell("H10").fill = { type: "pattern", pattern: "solid", fgColor: { argb: "FFEEEEEE" } };
  form.getCell("B17").value = "Reason for request: ";
  for (const col of ["B", "C", "D", "E", "F", "G", "H"]) form.getCell(`${col}18`).border = { top: { style: "thin" } };
  form.getCell("B22").value = "รหัสสินค้า\n(DKSH)";
  form.getCell("C6").note = "Type the DKSH customer code";
  for (let r = 23; r <= 30; r++) {
    form.getCell(`B${r}`).border = { left: { style: "thin" } };
    form.getCell(`E${r}`).border = { left: { style: "thin" } };
    form.getCell(`C${r}`).value = { formula: `IFERROR(VLOOKUP(--B${r},'Material Master'!A:C,2,FALSE),"")` };
  }
  const customers = wb.addWorksheet("Customer Master");
  customers.addRow(["DKSH New Code", "SAPCode", "Customer Name"]);
  customers.addRow([170006989, 52027117, "A HOSPITAL"]);
  customers.addRow(["170007147", "0052609813", "B HOSPITAL"]);
  return new Uint8Array(await wb.xlsx.writeBuffer());
}

async function readBack(buffer: Buffer) {
  const wb = new ExcelJS.Workbook();
  await wb.xlsx.load(buffer as unknown as ArrayBuffer);
  return wb.getWorksheet("Form")!;
}

describe("fillOrderForm", () => {
  it("types into the rep's cells only and leaves formulas, comments and styles alone", async () => {
    const tpl = await template();
    const out = await fillOrderForm(tpl, {
      soldToCode: "170006989",
      createdBy: "Somchai <rep@example.com>",
      reason: "Quota check: เกินโควตา 1 รายการ\n- Wash: แนะนำ 0, ขอ 4",
      items: [{ dkshCode: "100130869", qty: 4 }, { dkshCode: "X-1", qty: 2 }],
    });
    const form = await readBack(out);
    expect(form.getCell("C6").value).toBe(170006989);
    expect(form.getCell("H10").value).toBe("Somchai <rep@example.com>");
    expect(form.getCell("B18").value).toBe("Quota check: เกินโควตา 1 รายการ\n- Wash: แนะนำ 0, ขอ 4");
    expect(form.getCell("B18").alignment?.wrapText).toBe(true);
    expect(form.getCell("B18").isMerged).toBe(true);
    expect(form.getCell("B23").value).toBe(100130869);
    expect(form.getCell("E23").value).toBe(4);
    expect(form.getCell("B24").value).toBe("X-1");
    expect(form.getCell("B25").value).toBeNull();
    expect((form.getCell("D6").value as ExcelJS.CellFormulaValue).formula).toContain("VLOOKUP(--C6");
    expect((form.getCell("C23").value as ExcelJS.CellFormulaValue).formula).toContain("VLOOKUP(--B23");
    expect(form.getCell("C6").fill).toMatchObject({ fgColor: { argb: "FFFFFF00" } });
    expect(form.getCell("B23").border?.left?.style).toBe("thin");

    const before = await JSZip.loadAsync(tpl);
    const after = await JSZip.loadAsync(out);
    const comments = Object.keys(before.files).find((f) => /comments\d*\.xml$/.test(f))!;
    expect(await after.file(comments)!.async("string")).toBe(await before.file(comments)!.async("string"));
    expect(await after.file("xl/workbook.xml")!.async("string")).toContain('fullCalcOnLoad="1"');
  });

  it("escapes XML in text and refuses a form whose input cell became a formula", async () => {
    const out = await fillOrderForm(await template(), { soldToCode: null, createdBy: "A & B <c>", reason: "", items: [] });
    expect((await readBack(out)).getCell("H10").value).toBe("A & B <c>");
    expect(() => setCell('<c r="C6" s="1"><f>1+1</f><v>2</v></c>', "C6", 1)).toThrow(OrderFormError);
    expect(() => setCell('<c r="C7"/>', "C6", 1)).toThrow(/no cell C6/);
  });
});

describe("readOrderFormTemplate", () => {
  it("maps SAP codes (leading zeros dropped) to the DKSH customer code", async () => {
    const { sapToDksh } = await readOrderFormTemplate(await template());
    expect(sapToDksh.get("52027117")).toBe("170006989");
    expect(sapToDksh.get("52609813")).toBe("170007147");
  });

  it("rejects a workbook that is not the form", async () => {
    const wb = new ExcelJS.Workbook();
    wb.addWorksheet("Sheet1").getCell("A1").value = 1;
    await expect(readOrderFormTemplate(new Uint8Array(await wb.xlsx.writeBuffer()))).rejects.toThrow(/sheet named "Form"/);
    await expect(readOrderFormTemplate(new Uint8Array([1, 2, 3]))).rejects.toThrow(OrderFormError);
  });
});

describe("orderFormItems", () => {
  it("lists free reagent boxes and give-aways, merges equal codes and reports lines without a DKSH code", () => {
    const { items, missingDksh } = orderFormItems({
      reagents: [
        { dkshCode: "1", freeQty: 2, description: "HPV" },
        { dkshCode: "9", freeQty: 0, description: "sold only" },
      ],
      focItems: [
        { dkshCode: "2", finalQty: 3, description: "Wash" },
        { dkshCode: "2", finalQty: 1, description: "Wash again" },
        { dkshCode: "3", finalQty: 0, description: "not sent" },
        { dkshCode: null, finalQty: 1, description: "Tips" },
      ],
      additionalFocItems: [{ dkshCode: "4", qty: 5, description: "Racks" }],
    });
    expect(items).toEqual([{ dkshCode: "1", qty: 2 }, { dkshCode: "2", qty: 4 }, { dkshCode: "4", qty: 5 }]);
    expect(missingDksh).toEqual(["Tips × 1"]);
  });
});
