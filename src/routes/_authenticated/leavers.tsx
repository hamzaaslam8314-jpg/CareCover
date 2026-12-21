import { useState } from "react";
import { createFileRoute } from "@tanstack/react-router";
import { useQueryClient, useSuspenseQuery } from "@tanstack/react-query";
import { Loader2, Upload, UserMinus } from "lucide-react";
import { toast } from "sonner";
import { Field } from "@/components/member-fields";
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
import { Input } from "@/components/ui/input";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { Textarea } from "@/components/ui/textarea";
import { markEmployeeLeft } from "@/lib/actions";
import { employeesQuery, formatDate, settingsQuery, type EmployeeWithMembers } from "@/lib/data";
import { parseLeaverLines, readLeaverFile } from "@/lib/leavers";

export const Route = createFileRoute("/_authenticated/leavers")({
  loader: ({ context }) =>
    Promise.all([
      context.queryClient.ensureQueryData(employeesQuery),
      context.queryClient.ensureQueryData(settingsQuery),
    ]),
  head: () => ({
    meta: [
      { title: "Bulk leavers — Medical Insurance Portal" },
      { name: "robots", content: "noindex" },
    ],
  }),
  component: LeaversPage,
  errorComponent: RouteError,
  notFoundComponent: RouteNotFound,
});

interface Row {
  line: number;
  code: string;
  rawDate: string;
  date: string | null;
  employee: EmployeeWithMembers | null;
  problem: string | null;
}

function LeaversPage() {
  const { data: employees } = useSuspenseQuery(employeesQuery);
  const { data: settings } = useSuspenseQuery(settingsQuery);
  const queryClient = useQueryClient();
  const [text, setText] = useState("");
  const [confirm, setConfirm] = useState(false);
  const [working, setWorking] = useState(false);

  const byCode = new Map(employees.map((e) => [e.employee_code.trim().toLowerCase(), e]));
  const seen = new Set<string>();
  const rows: Row[] = parseLeaverLines(text).map((l) => {
    const key = l.code.toLowerCase();
    const employee = byCode.get(key) ?? null;
    let problem: string | null = null;
    if (!employee) problem = "HR ID not found";
    else if (seen.has(key)) problem = "Listed twice";
    else if (employee.status === "left")
      problem = `Already left on ${formatDate(employee.date_of_leaving)}`;
    else if (employee.status === "rejected")
      problem = "Registration was rejected, nothing is covered";
    else if (!l.date)
      problem = l.rawDate ? `Date "${l.rawDate}" was not understood` : "Date of leaving is missing";
    else if (l.date < employee.date_of_joining)
      problem = "Date of leaving is before the joining date";
    seen.add(key);
    return { ...l, employee, problem };
  });
  const ready = rows.filter((r) => !r.problem);
  const lives = ready.reduce(
    (s, r) => s + (r.employee?.family_members.filter((m) => m.status === "active").length ?? 0),
    0,
  );

  async function onFile(file: File | undefined) {
    if (!file) return;
    try {
      setText(await readLeaverFile(file));
    } catch {
      toast.error("The file could not be read. Please use an Excel (.xlsx) or CSV file.");
    }
  }

  async function apply() {
    setConfirm(false);
    setWorking(true);
    let done = 0;
    const failed: string[] = [];
    for (const r of ready) {
      if (!r.employee || !r.date) continue;
      try {
        await markEmployeeLeft(r.employee, r.date, "Bulk leavers list", settings);
        done += 1;
      } catch {
        failed.push(r.code);
      }
    }
    await queryClient.invalidateQueries({ queryKey: ["employees"] });
    await queryClient.invalidateQueries({ queryKey: ["audit"] });
    setWorking(false);
    if (failed.length > 0)
      toast.error(`${done} processed. Could not process: ${failed.join(", ")}`);
    else {
      toast.success(`${done} employee(s) and their dependents removed from coverage`);
      setText(
        rows
          .filter((r) => r.problem)
          .map((r) => `${r.code}\t${r.rawDate}`)
          .join("\n"),
      );
    }
  }

  return (
    <>
      <PageHeader
        title="Bulk leavers"
        description="Paste or upload HR IDs with their date of leaving. Each employee and all their covered dependents are removed from that date and added to the next deletion report, with the refund worked out per day."
      />
      <Panel
        title="1. Add the list"
        description="One employee per line: HR ID, then the date of leaving. Copy two columns straight from Excel, or upload a file with HR ID in the first column and the date in the second."
      >
        <div className="grid gap-4 p-5 lg:grid-cols-[minmax(0,1fr)_18rem]">
          <Field
            label="HR ID and date of leaving"
            hint="Dates like 31-Dec-26, 31/12/2026 or 2026-12-31 are understood (day first)."
          >
            {(id) => (
              <Textarea
                id={id}
                rows={8}
                className="font-mono text-sm"
                placeholder={"1001\t31-Dec-26\n1002\t15/01/2027"}
                value={text}
                onChange={(e) => setText(e.target.value)}
              />
            )}
          </Field>
          <Field label="Or upload Excel / CSV" hint="Excel (.xlsx), CSV or text file.">
            {(id) => (
              <div className="flex items-center gap-2">
                <Upload className="size-4 shrink-0 text-muted-foreground" />
                <Input
                  id={id}
                  type="file"
                  accept=".xlsx,.csv,.txt"
                  onChange={(e) => {
                    void onFile(e.target.files?.[0]);
                    e.target.value = "";
                  }}
                />
              </div>
            )}
          </Field>
        </div>
      </Panel>

      <Panel
        className="mt-6"
        title="2. Check and confirm"
        description={
          rows.length === 0
            ? "The list appears here as soon as you add it."
            : `${ready.length} of ${rows.length} line(s) ready · ${lives} covered life/lives will be removed`
        }
        actions={
          <Button disabled={ready.length === 0 || working} onClick={() => setConfirm(true)}>
            {working ? <Loader2 className="animate-spin" /> : <UserMinus />} Remove {ready.length}{" "}
            employee(s)
          </Button>
        }
      >
        {rows.length === 0 ? (
          <p className="px-5 py-10 text-center text-sm text-muted-foreground">
            Nothing to check yet.
          </p>
        ) : (
          <div className="overflow-x-auto">
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead className="pl-5">HR ID</TableHead>
                  <TableHead>Employee</TableHead>
                  <TableHead>Date of leaving</TableHead>
                  <TableHead className="text-right">Covered lives</TableHead>
                  <TableHead className="pr-5">Result</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {rows.map((r) => (
                  <TableRow key={r.line}>
                    <TableCell className="pl-5 font-medium">{r.code}</TableCell>
                    <TableCell>{r.employee?.full_name ?? "—"}</TableCell>
                    <TableCell className="whitespace-nowrap">
                      {r.date ? formatDate(r.date) : r.rawDate || "—"}
                    </TableCell>
                    <TableCell className="text-right">
                      {r.employee
                        ? r.employee.family_members.filter((m) => m.status === "active").length
                        : "—"}
                    </TableCell>
                    <TableCell className="pr-5">
                      {r.problem ? (
                        <span className="rounded-full bg-destructive-soft px-2.5 py-0.5 text-xs font-medium text-destructive">
                          {r.problem}
                        </span>
                      ) : (
                        <span className="rounded-full bg-success-soft px-2.5 py-0.5 text-xs font-medium text-success">
                          Ready
                        </span>
                      )}
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </div>
        )}
      </Panel>

      <AlertDialog open={confirm} onOpenChange={setConfirm}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Remove {ready.length} employee(s) from coverage?</AlertDialogTitle>
            <AlertDialogDescription>
              These employees and their {lives} covered family member(s) are marked as deleted from
              each date of leaving. Lines with a problem are skipped and stay in the list.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancel</AlertDialogCancel>
            <AlertDialogAction onClick={() => void apply()}>Yes, remove them</AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </>
  );
}
