/**
 * Fills the order desk's FOC Order Form (.xlsx) for one submission.
 *
 * The form is theirs, not ours: an admin uploads it (OrderFormTemplate) and we
 * only type into the cells a rep would type into by hand — Sold-to code (C6),
 * Created by (H10), the "Reason for request" box (B18:H18), and DKSH code +
 * quantity on the item rows (B/E from row 23). Every lookup formula, the FOC
 * Reason dropdown, comments, tables and drawings stay as they were.
 *
 * That is why this edits the sheet XML in place with JSZip rather than going
 * through ExcelJS: a load/save round trip through ExcelJS drops comments,
 * tables and drawings it does not model.
 */
import JSZip from "jszip";
import ExcelJS from "exceljs";

export const FIRST_ITEM_ROW = 23;
/** The form's own formulas run to row 297 (shared H23:H297). */
export const LAST_ITEM_ROW = 297;
const REASON_ROW = 18;

export interface OrderFormData {
  soldToCode: string | null;
  createdBy: string;
  reason: string;
  items: { dkshCode: string; qty: number }[];
}

export class OrderFormError extends Error {}

const escapeXml = (text: string) =>
  text.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;")
    // Characters XML 1.0 does not allow at all.
    .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F]/g, "");

function cellXml(ref: string, style: string | null, value: string | number): string {
  const s = style ? ` s="${style}"` : "";
  if (typeof value === "number") return `<c r="${ref}"${s}><v>${value}</v></c>`;
  return `<c r="${ref}"${s} t="inlineStr"><is><t xml:space="preserve">${escapeXml(value)}</t></is></c>`;
}

/** Codes made only of digits go in as numbers, the way a rep typing them would leave them. */
const codeValue = (code: string): string | number => (/^\d{1,15}$/.test(code) ? Number(code) : code);

/** Replaces one cell of a sheet, keeping its style. The template has every cell of the form area, so a missing one means the form changed. */
export function setCell(sheet: string, ref: string, value: string | number, styleOverride?: string): string {
  const re = new RegExp(`<c r="${ref}"((?:\\s+[a-zA-Z:]+="[^"]*")*)\\s*(?:/>|>[\\s\\S]*?</c>)`);
  const match = re.exec(sheet);
  if (!match) throw new OrderFormError(`The order form template has no cell ${ref}; was the form layout changed?`);
  if (/<f[\s>]/.test(match[0])) throw new OrderFormError(`Cell ${ref} of the order form holds a formula; was the form layout changed?`);
  const style = styleOverride ?? /\bs="(\d+)"/.exec(match[1])?.[1] ?? null;
  return sheet.slice(0, match.index) + cellXml(ref, style, value) + sheet.slice(match.index + match[0].length);
}

async function formSheetPath(zip: JSZip): Promise<string> {
  const workbook = await zip.file("xl/workbook.xml")?.async("string");
  const rels = await zip.file("xl/_rels/workbook.xml.rels")?.async("string");
  if (!workbook || !rels) throw new OrderFormError("Not an Excel workbook.");
  const rid = /<sheet\b[^>]*\bname="Form"[^>]*\br:id="([^"]+)"/.exec(workbook)?.[1];
  if (!rid) throw new OrderFormError('The workbook has no sheet named "Form".');
  const target = new RegExp(`<Relationship\\b[^>]*\\bId="${rid}"[^>]*\\bTarget="([^"]+)"`).exec(rels)?.[1]
    ?? new RegExp(`<Relationship\\b[^>]*\\bTarget="([^"]+)"[^>]*\\bId="${rid}"`).exec(rels)?.[1];
  if (!target) throw new OrderFormError("Could not find the Form sheet inside the workbook.");
  return target.startsWith("/") ? target.slice(1) : `xl/${target}`;
}

/** Adds a wrapping copy of cell style `base` to styles.xml and returns its index. */
function addWrapStyle(styles: string, base: string): { styles: string; index: string } {
  const block = /<cellXfs\b[^>]*>([\s\S]*?)<\/cellXfs>/.exec(styles);
  if (!block) throw new OrderFormError("The order form template has no cell styles.");
  const xfs = block[1].match(/<xf\b[^>]*?(?:\/>|>[\s\S]*?<\/xf>)/g) ?? [];
  const src = xfs[Number(base)];
  if (!src) throw new OrderFormError("The reason box style is missing from the template.");
  let wrapped: string;
  if (/<alignment\b/.test(src)) {
    wrapped = src.replace(/<alignment\b([^>]*?)\s*(\/?)>/, (_m, attrs: string, close: string) =>
      `<alignment${attrs.replace(/\s+(wrapText|vertical)="[^"]*"/g, "")} vertical="top" wrapText="1"${close ? "/" : ""}>`);
  } else if (src.endsWith("/>")) {
    wrapped = `${src.slice(0, -2)} applyAlignment="1"><alignment vertical="top" wrapText="1"/></xf>`;
  } else {
    wrapped = src.replace(/<\/xf>$/, `<alignment vertical="top" wrapText="1"/></xf>`);
  }
  const index = String(xfs.length);
  const inner = block[1] + wrapped;
  const open = block[0].slice(0, block[0].indexOf(">") + 1).replace(/\bcount="\d+"/, `count="${xfs.length + 1}"`);
  return { styles: styles.replace(block[0], `${open}${inner}</cellXfs>`), index };
}

/** Rough row height for the wrapped reason text across B:H (about 100 characters a line at the form's font). */
function reasonRowHeight(text: string): number {
  const lines = text.split("\n").reduce((sum, line) => sum + Math.max(1, Math.ceil(line.length / 100)), 0);
  return Math.max(44.25, Math.min(409, lines * 15 + 6));
}

export async function fillOrderForm(template: Uint8Array, data: OrderFormData): Promise<Buffer> {
  const zip = await JSZip.loadAsync(template);
  const path = await formSheetPath(zip);
  let sheet = await zip.file(path)?.async("string");
  if (!sheet) throw new OrderFormError("The Form sheet is missing from the workbook.");

  const capacity = LAST_ITEM_ROW - FIRST_ITEM_ROW + 1;
  if (data.items.length > capacity) throw new OrderFormError(`The order form holds ${capacity} items; this order has ${data.items.length}.`);

  if (data.soldToCode) sheet = setCell(sheet, "C6", codeValue(data.soldToCode));
  sheet = setCell(sheet, "H10", data.createdBy);
  data.items.forEach((item, i) => {
    const row = FIRST_ITEM_ROW + i;
    sheet = setCell(sheet!, `B${row}`, codeValue(item.dkshCode));
    sheet = setCell(sheet!, `E${row}`, item.qty);
  });

  // The reason box is seven bordered cells in a row with no wrapping; merge it and give the text a wrapping style.
  if (data.reason) {
    const stylesXml = await zip.file("xl/styles.xml")?.async("string");
    const base = /<c r="B18"[^>]*\bs="(\d+)"/.exec(sheet)?.[1];
    if (stylesXml && base) {
      const { styles, index } = addWrapStyle(stylesXml, base);
      zip.file("xl/styles.xml", styles);
      sheet = setCell(sheet, `B${REASON_ROW}`, data.reason, index);
      if (!/<mergeCell ref="B18:H18"\/>/.test(sheet)) {
        sheet = /<mergeCells\b/.test(sheet)
          ? sheet.replace(/<mergeCells count="(\d+)">/, (_m, c: string) => `<mergeCells count="${Number(c) + 1}"><mergeCell ref="B18:H18"/>`)
          : sheet.replace("</sheetData>", `</sheetData><mergeCells count="1"><mergeCell ref="B18:H18"/></mergeCells>`);
      }
    } else {
      sheet = setCell(sheet, `B${REASON_ROW}`, data.reason);
    }
    const height = reasonRowHeight(data.reason);
    sheet = sheet.replace(/<row r="18"([^>]*)>/, (_m, attrs: string) =>
      `<row r="18"${attrs.replace(/\s+(ht|customHeight)="[^"]*"/g, "")} ht="${height}" customHeight="1">`);
  }
  zip.file(path, sheet);

  // The lookups beside each code (customer name, product name) recalculate when the file is opened.
  const workbook = (await zip.file("xl/workbook.xml")!.async("string"))
    .replace(/<calcPr\b([^>]*?)\s*\/>/, (_m, attrs: string) => `<calcPr${attrs.replace(/\s+fullCalcOnLoad="[^"]*"/, "")} fullCalcOnLoad="1"/>`);
  zip.file("xl/workbook.xml", workbook);

  return zip.generateAsync({ type: "nodebuffer", compression: "DEFLATE" });
}

/**
 * Checks an uploaded file is the order form and reads its Customer Master:
 * SAP code (our accountNumber) -> DKSH New Code (the form's Sold-to code).
 */
export async function readOrderFormTemplate(file: Uint8Array): Promise<{ sapToDksh: Map<string, string> }> {
  const zip = await JSZip.loadAsync(file).catch(() => {
    throw new OrderFormError("This is not an .xlsx file.");
  });
  const path = await formSheetPath(zip);
  const sheet = await zip.file(path)!.async("string");
  // The cells we write into must exist and be plain (fillOrderForm re-checks each one).
  for (const ref of ["C6", "H10", "B18", `B${FIRST_ITEM_ROW}`, `E${FIRST_ITEM_ROW}`]) setCell(sheet, ref, "");

  const wb = new ExcelJS.Workbook();
  await wb.xlsx.load(file as unknown as ArrayBuffer);
  const form = wb.getWorksheet("Form");
  const label = (ref: string) => String(form?.getCell(ref).value ?? "").toLowerCase();
  if (!label("B6").includes("sold to") || !label("B22").includes("dksh")) {
    throw new OrderFormError("The Form sheet does not look like the FOC Order Form (Sold to code / item table not where expected).");
  }
  const customers = wb.getWorksheet("Customer Master");
  if (!customers) throw new OrderFormError('The workbook has no "Customer Master" sheet.');
  const header = (col: number) => String(customers.getRow(1).getCell(col).value ?? "").trim().toLowerCase();
  if (!header(1).includes("dksh") || !header(2).includes("sap")) {
    throw new OrderFormError('"Customer Master" should start with the DKSH code and SAPCode columns.');
  }
  const text = (v: ExcelJS.CellValue) => {
    const raw = v && typeof v === "object" && "result" in v ? v.result : v;
    return raw === null || raw === undefined ? "" : String(raw).trim();
  };
  const sapToDksh = new Map<string, string>();
  customers.eachRow((row, n) => {
    if (n === 1) return;
    const dksh = text(row.getCell(1).value);
    const sap = text(row.getCell(2).value).replace(/^0+/, "");
    if (dksh && sap && !sapToDksh.has(sap)) sapToDksh.set(sap, dksh);
  });
  return { sapToDksh };
}

/** Items for the form: give-aways only (the reagent sold is billed, not given), one row per DKSH code. */
export function orderFormItems(doc: {
  focItems: { dkshCode: string | null; finalQty: number; description: string }[];
  additionalFocItems: { dkshCode: string | null; qty: number; description: string }[];
  reagents: { dkshCode: string | null; freeQty: number; description: string }[];
}): { items: { dkshCode: string; qty: number }[]; missingDksh: string[] } {
  const rows = [
    ...doc.reagents.filter((r) => r.freeQty > 0).map((r) => ({ code: r.dkshCode, qty: r.freeQty, description: r.description })),
    ...doc.focItems.filter((i) => i.finalQty > 0).map((i) => ({ code: i.dkshCode, qty: i.finalQty, description: i.description })),
    ...doc.additionalFocItems.filter((i) => i.qty > 0).map((i) => ({ code: i.dkshCode, qty: i.qty, description: i.description })),
  ];
  const byCode = new Map<string, number>();
  const missingDksh: string[] = [];
  for (const row of rows) {
    const code = row.code?.trim();
    if (!code) {
      missingDksh.push(`${row.description} × ${row.qty}`);
      continue;
    }
    byCode.set(code, (byCode.get(code) ?? 0) + row.qty);
  }
  return { items: [...byCode].map(([dkshCode, qty]) => ({ dkshCode, qty })), missingDksh };
}
