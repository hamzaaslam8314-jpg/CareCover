// Excel files are built in the browser; exceljs is loaded only when a download is requested.
import type { AuditEntry, EmployeeWithMembers, ExportColumn, Member, Relation } from "./data";

export const EXPORT_FIELDS: { value: string; label: string }[] = [
  { value: "name", label: "Member name" },
  { value: "employee_code", label: "Employee ID / HR ID" },
  { value: "employee_name", label: "Employee name" },
  { value: "marital_status", label: "Marital status" },
  { value: "date_of_birth", label: "Date of birth" },
  { value: "gender", label: "Gender" },
  { value: "relation", label: "Relation" },
  { value: "date_of_joining", label: "Date of joining" },
  { value: "cnic", label: "CNIC No." },
  { value: "remarks", label: "Remarks" },
  { value: "effective_date", label: "Coverage start date" },
  { value: "deletion_date", label: "Date of leaving / deletion" },
  { value: "deletion_reason", label: "Reason for deletion" },
  { value: "annual_premium", label: "Annual premium" },
  { value: "prorated_premium", label: "Pro-rated premium" },
  { value: "refund_amount", label: "Refund amount" },
  { value: "department", label: "Department" },
  { value: "designation", label: "Designation" },
  { value: "blank", label: "(Empty column)" },
];

const DATE_FIELDS = new Set([
  "date_of_birth",
  "date_of_joining",
  "effective_date",
  "deletion_date",
]);
const MONEY_FIELDS = new Set(["annual_premium", "prorated_premium", "refund_amount"]);
const WIDTHS: Record<string, number> = {
  name: 24,
  employee_name: 24,
  cnic: 17,
  remarks: 22,
  deletion_reason: 22,
};

const cap = (s: string) => (s ? s.charAt(0).toUpperCase() + s.slice(1) : "");
const asDate = (iso: string | null) => (iso ? new Date(`${iso}T00:00:00Z`) : null);

export interface ExportLine {
  employee: EmployeeWithMembers;
  member: Member;
  relation: Relation | undefined;
}

function cellValue(
  field: string,
  { employee, member, relation }: ExportLine,
): string | number | Date | null {
  switch (field) {
    case "name":
      return member.full_name;
    case "employee_code":
      return employee.employee_code;
    case "employee_name":
      return employee.full_name;
    case "marital_status":
      return cap(member.marital_status);
    case "date_of_birth":
      return asDate(member.date_of_birth);
    case "gender":
      return cap(member.gender);
    case "relation":
      return relation?.name ?? "";
    case "date_of_joining":
      return asDate(employee.date_of_joining);
    case "cnic":
      return member.cnic ?? "";
    case "remarks":
      return member.remarks ?? "";
    case "effective_date":
      return asDate(member.effective_date);
    case "deletion_date":
      return asDate(member.deletion_date);
    case "deletion_reason":
      return member.deletion_reason ?? "";
    case "annual_premium":
      return Number(member.annual_premium ?? 0);
    case "prorated_premium":
      return Number(member.prorated_premium ?? 0);
    case "refund_amount":
      return Number(member.refund_amount ?? 0);
    case "department":
      return employee.department ?? "";
    case "designation":
      return employee.designation ?? "";
    default:
      return "";
  }
}

const XLSX_TYPE = "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet";

/** Insurer layout: title in row 1, headings in row 2, one line per covered person from row 3. */
export async function buildInsurerWorkbook(
  title: string,
  sheetName: string,
  columns: ExportColumn[],
  lines: ExportLine[],
): Promise<Blob> {
  const ExcelJS = (await import("exceljs")).default;
  const wb = new ExcelJS.Workbook();
  const ws = wb.addWorksheet(sheetName);
  const thin = { style: "thin" as const };
  const border = { top: thin, left: thin, bottom: thin, right: thin };

  const count = Math.max(columns.length, 1);
  const from = count >= 5 ? 3 : 1;
  const to = count >= 5 ? 5 : count;
  ws.mergeCells(1, from, 1, to);
  const titleCell = ws.getCell(1, from);
  titleCell.value = title;
  titleCell.font = { name: "Calibri", size: 16, bold: true };
  titleCell.fill = { type: "pattern", pattern: "solid", fgColor: { argb: "FFFFCC00" } };
  titleCell.alignment = { horizontal: "center", vertical: "middle", wrapText: true };
  ws.getRow(1).height = 55;

  columns.forEach((col, i) => {
    const cell = ws.getCell(2, i + 1);
    cell.value = col.header;
    cell.font = { name: "Arial", size: 9, bold: true };
    cell.alignment = { horizontal: "center", vertical: "middle", wrapText: true };
    cell.border = border;
    ws.getColumn(i + 1).width = WIDTHS[col.field] ?? 15;
  });
  ws.getRow(2).height = 36;

  lines.forEach((line, r) => {
    columns.forEach((col, i) => {
      const cell = ws.getCell(r + 3, i + 1);
      cell.value = cellValue(col.field, line);
      cell.font = { name: "Arial", size: 8 };
      cell.alignment = { horizontal: "center", vertical: "middle" };
      cell.border = border;
      if (DATE_FIELDS.has(col.field)) cell.numFmt = "d-mmm-yy";
      if (MONEY_FIELDS.has(col.field)) cell.numFmt = "#,##0";
    });
  });

  return new Blob([await wb.xlsx.writeBuffer()], { type: XLSX_TYPE });
}

/** Complete records for local archiving: employees, every family member and the activity log. */
export async function buildArchiveWorkbook(
  employees: EmployeeWithMembers[],
  relations: Relation[],
  audit: AuditEntry[],
): Promise<Blob> {
  const ExcelJS = (await import("exceljs")).default;
  const wb = new ExcelJS.Workbook();
  const rel = new Map(relations.map((r) => [r.id, r.name]));
  const sheet = (name: string, headers: string[], rows: (string | number | Date | null)[][]) => {
    const ws = wb.addWorksheet(name);
    ws.addRow(headers).font = { bold: true };
    for (const row of rows) ws.addRow(row);
    ws.columns.forEach((c) => {
      c.width = 20;
    });
  };
  const ts = (v: string | null) => (v ? new Date(v) : null);

  sheet(
    "Employees",
    [
      "HR ID",
      "Name",
      "Email",
      "Phone",
      "Department",
      "Designation",
      "Date of joining",
      "Status",
      "Marital status",
      "Submitted",
      "Reviewed",
      "Date of leaving",
      "HR remarks",
      "Lives covered",
      "Pro-rated premium",
    ],
    employees.map((e) => {
      const active = e.family_members.filter((m) => m.status === "active");
      return [
        e.employee_code,
        e.full_name,
        e.email,
        e.phone,
        e.department,
        e.designation,
        asDate(e.date_of_joining),
        e.status,
        e.marital_status,
        ts(e.submitted_at),
        ts(e.reviewed_at),
        asDate(e.date_of_leaving),
        e.hr_remarks,
        e.cleared_at ? (e.summary_lives ?? 0) : active.length,
        e.cleared_at
          ? Number(e.summary_premium ?? 0)
          : active.reduce((s, m) => s + Number(m.prorated_premium ?? 0), 0),
      ];
    }),
  );
  sheet(
    "Family members",
    [
      "HR ID",
      "Employee",
      "Member name",
      "Relation",
      "Gender",
      "Date of birth",
      "CNIC",
      "Marital status",
      "Status",
      "Coverage start",
      "Annual premium",
      "Pro-rated premium",
      "Deletion date",
      "Deletion reason",
      "Refund",
      "Remarks",
      "Addition reported",
      "Deletion reported",
    ],
    employees.flatMap((e) =>
      e.family_members.map((m) => [
        e.employee_code,
        e.full_name,
        m.full_name,
        rel.get(m.relation_id) ?? "",
        m.gender,
        asDate(m.date_of_birth),
        m.cnic,
        m.marital_status,
        m.status,
        asDate(m.effective_date),
        m.annual_premium === null ? null : Number(m.annual_premium),
        m.prorated_premium === null ? null : Number(m.prorated_premium),
        asDate(m.deletion_date),
        m.deletion_reason,
        m.refund_amount === null ? null : Number(m.refund_amount),
        m.remarks,
        ts(m.addition_exported_at),
        ts(m.deletion_exported_at),
      ]),
    ),
  );
  sheet(
    "Activity log",
    ["When", "Who", "Action", "HR ID", "Employee", "Details"],
    audit.map((a) => [
      new Date(a.created_at),
      a.actor_name,
      a.action,
      a.employee_code,
      a.employee_name,
      a.details,
    ]),
  );
  return new Blob([await wb.xlsx.writeBuffer()], { type: XLSX_TYPE });
}

export function downloadBlob(blob: Blob, filename: string) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 10_000);
}
