import { useState } from "react";
import { createFileRoute } from "@tanstack/react-router";
import { useQueryClient, useSuspenseQuery } from "@tanstack/react-query";
import { Archive, Download, Eraser, Loader2 } from "lucide-react";
import { toast } from "sonner";
import { Field, NativeSelect } from "@/components/member-fields";
import { PageHeader, Panel, RouteError, RouteNotFound } from "@/components/staff-ui";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";
import { clearArchivedRecords, markEmployeesArchived, markMembersReported } from "@/lib/actions";
import {
  auditQuery,
  employeesQuery,
  logAction,
  parseColumns,
  relationsQuery,
  settingsQuery,
} from "@/lib/data";
import {
  buildArchiveWorkbook,
  buildInsurerWorkbook,
  downloadBlob,
  type ExportLine,
} from "@/lib/excel";
import { todayIso } from "@/lib/insurance-rules";
import { listReportMonths, monthDateRange, type MonthOption } from "@/lib/portal-helpers";

export const Route = createFileRoute("/_authenticated/reports")({
  loader: ({ context }) =>
    Promise.all([
      context.queryClient.ensureQueryData(employeesQuery),
      context.queryClient.ensureQueryData(relationsQuery),
      context.queryClient.ensureQueryData(settingsQuery),
    ]),
  head: () => ({
    meta: [{ title: "Reports — Medical Insurance Portal" }, { name: "robots", content: "noindex" }],
  }),
  component: ReportsPage,
  errorComponent: RouteError,
  notFoundComponent: RouteNotFound,
});

const pkDate = (iso: string | null) =>
  iso ? new Date(new Date(iso).getTime() + 5 * 3_600_000).toISOString().slice(0, 10) : "";

function ReportsPage() {
  const { data: employees } = useSuspenseQuery(employeesQuery);
  const { data: relations } = useSuspenseQuery(relationsQuery);
  const { data: settings } = useSuspenseQuery(settingsQuery);
  const queryClient = useQueryClient();
  const relById = new Map(relations.map((r) => [r.id, r]));
  const [busy, setBusy] = useState<string | null>(null);
  const [confirmClear, setConfirmClear] = useState(false);
  const [scope, setScope] = useState<"closed" | "all">("closed");

  const sorted = (lines: ExportLine[]) =>
    [...lines].sort(
      (a, b) =>
        a.employee.employee_code.localeCompare(b.employee.employee_code, undefined, {
          numeric: true,
        }) ||
        (a.relation?.sort_order ?? 999) - (b.relation?.sort_order ?? 999) ||
        a.member.date_of_birth.localeCompare(b.member.date_of_birth),
    );
  const all: ExportLine[] = employees.flatMap((e) =>
    e.family_members.map((m) => ({ employee: e, member: m, relation: relById.get(m.relation_id) })),
  );

  async function exportReport(kind: "addition" | "deletion", lines: ExportLine[]) {
    if (lines.length === 0)
      return void toast.message("There is nothing to report for this selection.");
    setBusy(kind);
    try {
      const columns = parseColumns(
        kind === "addition" ? settings.addition_columns : settings.deletion_columns,
      );
      const blob = await buildInsurerWorkbook(
        settings.report_title,
        kind === "addition" ? "Addition Form" : "Deletion Form",
        columns,
        sorted(lines),
      );
      downloadBlob(
        blob,
        `${kind === "addition" ? "Addition" : "Deletion"}-Report-${todayIso()}.xlsx`,
      );
      await markMembersReported(
        kind === "addition" ? "addition_exported_at" : "deletion_exported_at",
        lines.map((l) => l.member.id),
      );
      await logAction(
        kind === "addition" ? "Addition report downloaded" : "Deletion report downloaded",
        null,
        `${lines.length} line(s)`,
      );
      await queryClient.invalidateQueries({ queryKey: ["employees"] });
      toast.success("Report downloaded");
    } catch {
      toast.error("The report could not be created. Please try again.");
    }
    setBusy(null);
  }

  async function downloadArchive() {
    setBusy("archive");
    try {
      const audit = await queryClient.fetchQuery({ ...auditQuery(), staleTime: 0 });
      const blob = await buildArchiveWorkbook(employees, relations, audit);
      downloadBlob(blob, `Insurance-Complete-Records-${todayIso()}.xlsx`);
      await markEmployeesArchived(employees);
      await logAction("Complete records downloaded", null, `${employees.length} employee(s)`);
      await queryClient.invalidateQueries({ queryKey: ["employees"] });
      toast.success("Complete records downloaded");
    } catch {
      toast.error("The file could not be created. Please try again.");
    }
    setBusy(null);
  }

  async function runClear() {
    setConfirmClear(false);
    setBusy("clear");
    try {
      const res = await clearArchivedRecords(employees, scope);
      toast.success(`${res.cleared} employee record(s) cleared`);
    } catch {
      toast.error("The records could not be cleared. Please try again.");
    }
    await queryClient.invalidateQueries({ queryKey: ["employees"] });
    await queryClient.invalidateQueries({ queryKey: ["audit"] });
    setBusy(null);
  }

  const archived = employees.filter((e) => e.archived_at && !e.cleared_at);
  const clearable = archived.filter(
    (e) => scope === "all" || e.status === "left" || e.status === "rejected",
  );

  const additionMonths = listReportMonths(
    settings.policy_start,
    settings.policy_end,
    all
      .filter(
        (l) =>
          l.member.approved_at && (l.member.status === "active" || l.member.status === "deleted"),
      )
      .map((l) => pkDate(l.member.approved_at)),
  );

  return (
    <>
      <PageHeader
        title="Reports"
        description="Download additions and deletions as separate Excel files in the insurer's format, and keep a complete local archive."
      />
      <div className="grid gap-6 xl:grid-cols-2">
        <ReportCard
          title="Addition report"
          description="Approved members to be added to the policy."
          dateLabel="Approved"
          monthOptions={additionMonths}
          busy={busy === "addition"}
          pick={(from, to, onlyNew) =>
            all.filter((l) => {
              if (
                !l.member.approved_at ||
                (l.member.status !== "active" && l.member.status !== "deleted")
              )
                return false;
              const d = pkDate(l.member.approved_at);
              return (
                (!from || d >= from) &&
                (!to || d <= to) &&
                (!onlyNew || !l.member.addition_exported_at)
              );
            })
          }
          onDownload={(lines) => void exportReport("addition", lines)}
        />
        <ReportCard
          title="Deletion report"
          description="Members removed from coverage and employees who left."
          dateLabel="Removed"
          busy={busy === "deletion"}
          pick={(from, to, onlyNew) =>
            all.filter((l) => {
              if (l.member.status !== "deleted") return false;
              const d = l.member.deletion_date ?? "";
              return (
                (!from || d >= from) &&
                (!to || d <= to) &&
                (!onlyNew || !l.member.deletion_exported_at)
              );
            })
          }
          onDownload={(lines) => void exportReport("deletion", lines)}
        />
      </div>

      <Panel
        className="mt-6"
        title="Local archive"
        description="Download everything first, then clear the detailed records you no longer need online."
      >
        <div className="grid gap-6 p-5 lg:grid-cols-2">
          <div>
            <h3 className="font-medium text-foreground">1. Download complete records</h3>
            <p className="mt-1 text-sm text-muted-foreground">
              One Excel file with all employees, every family member with premiums, and the full
              activity log. Records are marked as archived; any later change removes that mark.
            </p>
            <Button
              className="mt-4"
              onClick={() => void downloadArchive()}
              disabled={busy !== null}
            >
              {busy === "archive" ? <Loader2 className="animate-spin" /> : <Archive />} Download
              complete records
            </Button>
          </div>
          <div>
            <h3 className="font-medium text-foreground">2. Clear archived records</h3>
            <p className="mt-1 text-sm text-muted-foreground">
              Removes family details and uploaded certificates of archived employees. The employee
              line, covered lives, premium total and the activity log are kept.
            </p>
            <div className="mt-4 grid gap-3 sm:grid-cols-[minmax(0,1fr)_auto] sm:items-end">
              <Field label="Which records">
                {(id) => (
                  <NativeSelect
                    id={id}
                    value={scope}
                    onChange={(e) => setScope(e.target.value === "all" ? "all" : "closed")}
                  >
                    <option value="closed">Only employees who left or were rejected</option>
                    <option value="all">All archived employees</option>
                  </NativeSelect>
                )}
              </Field>
              <Button
                variant="outline"
                disabled={busy !== null || clearable.length === 0}
                onClick={() => setConfirmClear(true)}
              >
                {busy === "clear" ? <Loader2 className="animate-spin" /> : <Eraser />} Clear{" "}
                {clearable.length} record(s)
              </Button>
            </div>
            <p className="mt-2 text-xs text-muted-foreground">
              {archived.length} employee record(s) are archived and unchanged since the last
              download.
            </p>
          </div>
        </div>
      </Panel>

      <AlertDialog open={confirmClear} onOpenChange={setConfirmClear}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Clear {clearable.length} archived record(s)?</AlertDialogTitle>
            <AlertDialogDescription>
              Family details and certificates of these employees are permanently removed from the
              online system. Make sure the downloaded file is saved safely. This cannot be undone.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancel</AlertDialogCancel>
            <AlertDialogAction onClick={() => void runClear()}>
              Yes, clear records
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </>
  );
}

function ReportCard(props: {
  title: string;
  description: string;
  dateLabel: string;
  monthOptions?: MonthOption[];
  busy: boolean;
  pick: (from: string, to: string, onlyNew: boolean) => ExportLine[];
  onDownload: (lines: ExportLine[]) => void;
}) {
  const [month, setMonth] = useState("");
  const [from, setFrom] = useState("");
  const [to, setTo] = useState("");
  const [onlyNew, setOnlyNew] = useState(true);
  const lines = props.pick(from, to, onlyNew);
  const handleMonthChange = (ym: string) => {
    setMonth(ym);
    if (!ym) {
      setFrom("");
      setTo("");
      return;
    }
    const range = monthDateRange(ym);
    if (range) {
      setFrom(range.from);
      setTo(range.to);
    }
  };
  const week = () => {
    const end = todayIso();
    const start = new Date(new Date(`${end}T00:00:00Z`).getTime() - 6 * 86_400_000)
      .toISOString()
      .slice(0, 10);
    setMonth("");
    setFrom(start);
    setTo(end);
  };
  return (
    <Panel title={props.title} description={props.description}>
      <div className="space-y-4 p-5">
        {props.monthOptions && props.monthOptions.length > 0 ? (
          <Field label={`${props.dateLabel} month (optional)`}>
            {(id) => (
              <NativeSelect
                id={id}
                value={month}
                onChange={(e) => handleMonthChange(e.target.value)}
              >
                <option value="">All months</option>
                {props.monthOptions?.map((m) => (
                  <option key={m.value} value={m.value}>
                    {m.label}
                  </option>
                ))}
              </NativeSelect>
            )}
          </Field>
        ) : null}
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label={`${props.dateLabel} from (optional)`}>
            {(id) => (
              <Input
                id={id}
                type="date"
                value={from}
                onChange={(e) => {
                  setMonth("");
                  setFrom(e.target.value);
                }}
              />
            )}
          </Field>
          <Field label={`${props.dateLabel} to (optional)`}>
            {(id) => (
              <Input
                id={id}
                type="date"
                value={to}
                onChange={(e) => {
                  setMonth("");
                  setTo(e.target.value);
                }}
              />
            )}
          </Field>
        </div>
        <div className="flex flex-wrap items-center gap-x-5 gap-y-2">
          <label className="flex items-center gap-2 text-sm text-foreground">
            <Checkbox checked={onlyNew} onCheckedChange={(v) => setOnlyNew(v === true)} /> Only
            records not reported before
          </label>
          <Button type="button" variant="link" className="h-auto p-0" onClick={week}>
            Last 7 days
          </Button>
          <Button
            type="button"
            variant="link"
            className="h-auto p-0"
            onClick={() => {
              setMonth("");
              setFrom("");
              setTo("");
            }}
          >
            Any date
          </Button>
        </div>
        <div className="flex flex-wrap items-center justify-between gap-3 border-t border-border pt-4">
          <p className="text-sm text-muted-foreground">
            <span className="font-semibold text-foreground">{lines.length}</span> line(s) in this
            report
          </p>
          <Button onClick={() => props.onDownload(lines)} disabled={props.busy}>
            {props.busy ? <Loader2 className="animate-spin" /> : <Download />} Download Excel
          </Button>
        </div>
      </div>
    </Panel>
  );
}
