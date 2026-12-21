// Reads pasted or uploaded "HR ID + date of leaving" lists.
import { isIsoDate } from "./insurance-rules";

const MONTHS = ["jan", "feb", "mar", "apr", "may", "jun", "jul", "aug", "sep", "oct", "nov", "dec"];

function build(y: number, m: number, d: number): string | null {
  const year = y < 100 ? 2000 + y : y;
  const iso = `${String(year).padStart(4, "0")}-${String(m).padStart(2, "0")}-${String(d).padStart(2, "0")}`;
  return isIsoDate(iso) ? iso : null;
}

/** Accepts 2026-12-31, 31-Dec-26, 31 December 2026, 31/12/2026 and 31-12-26 (day first). */
export function parseFlexibleDate(value: string): string | null {
  const v = value.trim();
  let m = /^(\d{4})-(\d{1,2})-(\d{1,2})$/.exec(v);
  if (m) return build(Number(m[1]), Number(m[2]), Number(m[3]));
  m = /^(\d{1,2})[\s\-/.]+([A-Za-z]{3,9})[\s\-/.,]+(\d{2}|\d{4})$/.exec(v);
  if (m) {
    const month = MONTHS.indexOf((m[2] ?? "").slice(0, 3).toLowerCase());
    return month < 0 ? null : build(Number(m[3]), month + 1, Number(m[1]));
  }
  m = /^(\d{1,2})[-/.](\d{1,2})[-/.](\d{2}|\d{4})$/.exec(v);
  if (m) return build(Number(m[3]), Number(m[2]), Number(m[1]));
  return null;
}

export interface LeaverLine {
  line: number;
  code: string;
  rawDate: string;
  date: string | null;
}

export function parseLeaverLines(text: string): LeaverLine[] {
  const out: LeaverLine[] = [];
  text.split(/\r?\n/).forEach((raw, i) => {
    const row = raw.trim();
    if (!row) return;
    let code = row;
    let rawDate = "";
    const sep = /^([^\t,;]+)[\t,;]+(.*)$/.exec(row);
    if (sep) {
      code = (sep[1] ?? "").trim();
      rawDate = (sep[2] ?? "").replace(/[\t,;]+$/, "").trim();
    } else {
      const space = row.search(/\s/);
      if (space > 0) {
        code = row.slice(0, space);
        rawDate = row.slice(space).trim();
      }
    }
    const date = parseFlexibleDate(rawDate);
    // A heading row such as "HR ID, Date of leaving" is skipped.
    if (
      out.length === 0 &&
      !date &&
      /id|code|employee/i.test(code) &&
      /date|leaving|dol/i.test(rawDate)
    )
      return;
    out.push({ line: i + 1, code, rawDate, date });
  });
  return out;
}

/** Turns the first sheet of an Excel file, or a CSV/text file, into "HR ID <tab> date" lines. */
export async function readLeaverFile(file: File): Promise<string> {
  if (!/\.xlsx$/i.test(file.name)) return file.text();
  const ExcelJS = (await import("exceljs")).default;
  const wb = new ExcelJS.Workbook();
  await wb.xlsx.load(await file.arrayBuffer());
  const ws = wb.worksheets[0];
  if (!ws) return "";
  const lines: string[] = [];
  ws.eachRow((row) => {
    const a = row.getCell(1).value;
    const b = row.getCell(2).value;
    const text = (v: unknown): string => {
      if (v instanceof Date) return v.toISOString().slice(0, 10);
      if (v && typeof v === "object") {
        const rec = v as Record<string, unknown>;
        if ("result" in rec) return text(rec["result"]);
        if ("text" in rec) return String(rec["text"]);
        return "";
      }
      return v === null || v === undefined ? "" : String(v);
    };
    const code = text(a).trim();
    if (code) lines.push(`${code}\t${text(b).trim()}`);
  });
  return lines.join("\n");
}
