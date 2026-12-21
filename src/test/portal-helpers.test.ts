import { describe, expect, it } from "vitest";
import { buildInviteEmailContent, buildInviteMimeRaw } from "@/lib/gmail";
import { listReportMonths, matchesEmployeeHrId, monthDateRange } from "@/lib/portal-helpers";

describe("HR ID verification gate", () => {
  it("matches exact HR ID ignoring leading/trailing whitespace and case", () => {
    expect(matchesEmployeeHrId("EMP-1042", "EMP-1042")).toBe(true);
    expect(matchesEmployeeHrId("EMP-1042", " emp-1042 ")).toBe(true);
  });

  it("rejects empty or mismatched HR IDs", () => {
    expect(matchesEmployeeHrId("EMP-1042", "")).toBe(false);
    expect(matchesEmployeeHrId("EMP-1042", "   ")).toBe(false);
    expect(matchesEmployeeHrId("EMP-1042", "EMP-1043")).toBe(false);
    expect(matchesEmployeeHrId("", "EMP-1042")).toBe(false);
  });
});

describe("month-wise Addition report helpers", () => {
  it("computes leap-year and regular month start/end bounds", () => {
    expect(monthDateRange("2026-02")).toEqual({ from: "2026-02-01", to: "2026-02-28" });
    expect(monthDateRange("2024-02")).toEqual({ from: "2024-02-01", to: "2024-02-29" });
    expect(monthDateRange("2026-12")).toEqual({ from: "2026-12-01", to: "2026-12-31" });
    expect(monthDateRange("invalid")).toBeNull();
  });

  it("lists all months across policy period plus extra approved months", () => {
    const months = listReportMonths("2026-01-01", "2026-03-31", ["2026-05-14"]);
    expect(months.map((m) => m.value)).toEqual(["2026-01", "2026-02", "2026-03", "2026-05"]);
  });
});

describe("employee invite email formatting", () => {
  it("includes unique registration link and HR ID instructions in raw MIME payload", () => {
    const input = {
      to: "sana.khan@example.com",
      employeeName: "Sana Khan",
      employeeCode: "EMP-205",
      registrationUrl: "https://portal.example.com/register/abc123",
      portalTitle: "CareCover Medical Insurance Portal",
      contactName: "HR Desk",
      contactPhone: "+92-51-0000000",
    };
    const { subject, body } = buildInviteEmailContent(input);
    expect(subject).toContain("EMP-205");
    expect(body).toContain("https://portal.example.com/register/abc123");
    expect(body).toContain("HR ID: EMP-205");

    const raw = buildInviteMimeRaw(input);
    expect(raw).not.toMatch(/[+/=]/);
    const decoded = Buffer.from(raw.replace(/-/g, "+").replace(/_/g, "/"), "base64").toString(
      "utf8",
    );
    expect(decoded).toContain("To: sana.khan@example.com");
    expect(decoded).toContain("https://portal.example.com/register/abc123");
  });
});
