import { describe, expect, it } from "vitest";
import {
  deletionRefund,
  normalizeCnic,
  proratedPremium,
  validateFamily,
  type MemberInput,
  type RelationDef,
  type RuleSettings,
} from "@/lib/insurance-rules";

const relations: RelationDef[] = [
  { id: "self", name: "Self", category: "self", gender: "any" },
  { id: "father", name: "Father", category: "parent", gender: "male" },
  { id: "mother", name: "Mother", category: "parent", gender: "female" },
  { id: "spouse", name: "Spouse", category: "spouse", gender: "any" },
  { id: "son", name: "Son", category: "child", gender: "male" },
  { id: "daughter", name: "Daughter", category: "child", gender: "female" },
];
const settings: RuleSettings = {
  child_max_age_male: 25,
  child_max_age_female: 25,
  child_age_inclusive: true,
  max_spouses: 4,
  newborn_window_days: 30,
  cnic_required_from_age: 18,
  require_marriage_certificate: true,
  require_birth_certificate: true,
};
const today = "2026-12-09";

function member(over: Partial<MemberInput> & { key: string; relation_id: string }): MemberInput {
  return {
    full_name: "Test Person",
    gender: "male",
    date_of_birth: "1990-01-01",
    cnic: "",
    marital_status: "",
    document_path: null,
    ...over,
  };
}
const self = (over: Partial<MemberInput> = {}) =>
  member({
    key: "s",
    relation_id: "self",
    cnic: "35202-1234567-1",
    marital_status: "married",
    ...over,
  });
const run = (members: MemberInput[], enforceDocuments = true) =>
  validateFamily({
    members,
    relations,
    settings,
    today,
    dateOfJoining: "2026-11-01",
    enforceDocuments,
  });

describe("eligibility rules", () => {
  it("accepts a married employee with parents, spouse and child", () => {
    const r = run([
      self(),
      member({
        key: "f",
        relation_id: "father",
        date_of_birth: "1960-05-05",
        cnic: "35202-1234567-3",
      }),
      member({
        key: "w",
        relation_id: "spouse",
        gender: "female",
        date_of_birth: "1992-02-02",
        cnic: "35202-1234567-2",
        document_path: "x/m.pdf",
      }),
      member({
        key: "c",
        relation_id: "son",
        date_of_birth: "2020-03-03",
        marital_status: "single",
        document_path: "x/b.pdf",
      }),
    ]);
    expect(r.memberErrors).toEqual({});
    expect(r.ok).toBe(true);
  });

  it("does not let a single employee add a spouse or children", () => {
    const r = run([
      self({ marital_status: "single" }),
      member({
        key: "w",
        relation_id: "spouse",
        gender: "female",
        cnic: "35202-1234567-2",
        document_path: "x",
      }),
      member({
        key: "c",
        relation_id: "son",
        date_of_birth: "2020-03-03",
        marital_status: "single",
        document_path: "x",
      }),
    ]);
    expect(r.memberErrors["w"]).toContain("A spouse cannot be added when the employee is single.");
    expect(r.memberErrors["c"]).toContain("Children cannot be added when the employee is single.");
  });

  it("rejects married children", () => {
    const r = run([
      self({ date_of_birth: "1975-01-01" }),
      member({
        key: "d",
        relation_id: "daughter",
        gender: "female",
        date_of_birth: "2004-01-01",
        cnic: "35202-1234567-4",
        marital_status: "married",
        document_path: "x",
      }),
    ]);
    expect(r.memberErrors["d"]).toContain("Married children are not eligible for coverage.");
  });

  it("rejects children above the maximum age and accepts those at the limit", () => {
    const over = run([
      self({ date_of_birth: "1965-01-01" }),
      member({
        key: "c",
        relation_id: "son",
        date_of_birth: "2000-12-09",
        cnic: "35202-1234567-5",
        marital_status: "single",
        document_path: "x",
      }),
    ]);
    expect(over.ok).toBe(false); // turned 26 today
    const atLimit = run([
      self({ date_of_birth: "1965-01-01" }),
      member({
        key: "c",
        relation_id: "son",
        date_of_birth: "2000-12-10",
        cnic: "35202-1234567-5",
        marital_status: "single",
        document_path: "x",
      }),
    ]);
    expect(atLimit.ok).toBe(true); // still 25
  });

  it("blocks missing or invalid CNIC and date of birth", () => {
    const r = run([
      self({ cnic: "" }),
      member({ key: "f", relation_id: "father", date_of_birth: "", cnic: "123" }),
    ]);
    expect(r.memberErrors["s"]).toContain("CNIC is required.");
    expect(r.memberErrors["f"]).toContain("Date of birth is required.");
    expect(r.memberErrors["f"]).toContain("CNIC must be 13 digits (xxxxx-xxxxxxx-x).");
  });

  it("blocks the same CNIC used twice in one family", () => {
    const r = run([
      self(),
      member({
        key: "f",
        relation_id: "father",
        date_of_birth: "1960-01-01",
        cnic: "3520212345671",
      }),
    ]);
    expect(r.memberErrors["f"]?.[0]).toMatch(/already used/);
  });

  it("requires the marriage certificate for a spouse and the birth certificate for a child", () => {
    const r = run([
      self(),
      member({ key: "w", relation_id: "spouse", gender: "female", cnic: "35202-1234567-2" }),
      member({
        key: "c",
        relation_id: "son",
        date_of_birth: "2020-03-03",
        marital_status: "single",
      }),
    ]);
    expect(r.memberErrors["w"]).toContain("Marriage certificate is required.");
    expect(r.memberErrors["c"]).toContain("Birth certificate is required.");
  });

  it("allows only one father", () => {
    const r = run([
      self(),
      member({
        key: "f1",
        relation_id: "father",
        date_of_birth: "1960-01-01",
        cnic: "35202-1234567-6",
      }),
      member({
        key: "f2",
        relation_id: "father",
        date_of_birth: "1961-01-01",
        cnic: "35202-1234567-7",
      }),
    ]);
    expect(r.general).toContain("Only one Father can be added.");
  });

  it("formats CNIC as xxxxx-xxxxxxx-x", () => {
    expect(normalizeCnic("3520212345671")).toBe("35202-1234567-1");
    expect(normalizeCnic("35202-123")).toBeNull();
  });
});

describe("premium, pro-rated daily", () => {
  it("charges the full premium from the first day of the policy year", () => {
    expect(proratedPremium(36500, "2026-01-01", "2026-01-01", "2026-12-31")).toBe(36500);
    expect(proratedPremium(36500, "2025-06-01", "2026-01-01", "2026-12-31")).toBe(36500);
  });
  it("charges only the remaining days for a mid-year addition", () => {
    // 1 Dec to 31 Dec = 31 of 365 days
    expect(proratedPremium(36500, "2026-12-01", "2026-01-01", "2026-12-31")).toBe(3100);
  });
  it("refunds the unused days after a deletion", () => {
    // deleted 30 Nov: 31 unused days
    expect(deletionRefund(36500, "2026-01-01", "2026-11-30", "2026-01-01", "2026-12-31")).toBe(
      3100,
    );
    expect(deletionRefund(36500, "2026-01-01", "2026-12-31", "2026-01-01", "2026-12-31")).toBe(0);
  });
});

import { parseFlexibleDate, parseLeaverLines } from "@/lib/leavers";

describe("bulk leavers list", () => {
  it("reads the common date formats, day first", () => {
    expect(parseFlexibleDate("2026-12-31")).toBe("2026-12-31");
    expect(parseFlexibleDate("31-Dec-26")).toBe("2026-12-31");
    expect(parseFlexibleDate("5 March 2027")).toBe("2027-03-05");
    expect(parseFlexibleDate("05/03/2027")).toBe("2027-03-05");
    expect(parseFlexibleDate("31/02/2027")).toBeNull();
    expect(parseFlexibleDate("soon")).toBeNull();
  });
  it("reads HR ID and date of leaving from pasted lines and skips the heading", () => {
    const rows = parseLeaverLines(
      "HR ID\tDate of leaving\n1001\t31-Dec-26\n1002, 15/01/2027\n1003 2027-02-01\n1004\tunknown",
    );
    expect(rows.map((r) => [r.code, r.date])).toEqual([
      ["1001", "2026-12-31"],
      ["1002", "2027-01-15"],
      ["1003", "2027-02-01"],
      ["1004", null],
    ]);
  });
});
