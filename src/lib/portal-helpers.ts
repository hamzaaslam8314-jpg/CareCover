// Pure helper functions for HR ID verification and month-wise report filtering.

export function matchesEmployeeHrId(expectedCode: string, enteredCode: string): boolean {
  const expected = expectedCode.trim();
  const entered = enteredCode.trim();
  if (!expected || !entered) return false;
  return expected.toLowerCase() === entered.toLowerCase();
}

export interface MonthOption {
  value: string; // YYYY-MM
  label: string;
}

export function monthDateRange(ym: string): { from: string; to: string } | null {
  if (!/^\d{4}-\d{2}$/.test(ym)) return null;
  const [yStr, mStr] = ym.split("-");
  const year = Number(yStr);
  const month = Number(mStr);
  if (!Number.isInteger(year) || !Number.isInteger(month) || month < 1 || month > 12) return null;
  const lastDay = new Date(Date.UTC(year, month, 0)).getUTCDate();
  return {
    from: `${yStr}-${mStr}-01`,
    to: `${yStr}-${mStr}-${String(lastDay).padStart(2, "0")}`,
  };
}

export function formatMonthLabel(ym: string): string {
  if (!/^\d{4}-\d{2}$/.test(ym)) return ym;
  const [yStr, mStr] = ym.split("-");
  const d = new Date(Date.UTC(Number(yStr), Number(mStr) - 1, 1));
  if (Number.isNaN(d.getTime())) return ym;
  return d.toLocaleDateString("en-GB", { month: "short", year: "numeric", timeZone: "UTC" });
}

export function listReportMonths(
  policyStart: string,
  policyEnd: string,
  extraIsoDates: string[] = [],
): MonthOption[] {
  const set = new Set<string>();
  if (/^\d{4}-\d{2}-\d{2}$/.test(policyStart) && /^\d{4}-\d{2}-\d{2}$/.test(policyEnd)) {
    const startYm = policyStart.slice(0, 7);
    const endYm = policyEnd.slice(0, 7);
    if (startYm <= endYm) {
      let [y, m] = startYm.split("-").map(Number) as [number, number];
      let guard = 0;
      while (guard < 48) {
        const ym = `${String(y).padStart(4, "0")}-${String(m).padStart(2, "0")}`;
        set.add(ym);
        if (ym >= endYm) break;
        m += 1;
        if (m > 12) {
          m = 1;
          y += 1;
        }
        guard += 1;
      }
    }
  }
  for (const iso of extraIsoDates) {
    if (/^\d{4}-\d{2}/.test(iso)) {
      set.add(iso.slice(0, 7));
    }
  }
  return Array.from(set)
    .sort()
    .map((ym) => ({ value: ym, label: formatMonthLabel(ym) }));
}
