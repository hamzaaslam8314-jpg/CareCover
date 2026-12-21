import { useState } from "react";
import { createFileRoute, Link } from "@tanstack/react-router";
import { useQueryClient, useSuspenseQuery } from "@tanstack/react-query";
import { toast } from "sonner";
import { Panel, PageHeader, RouteError, RouteNotFound, StatusBadge } from "@/components/staff-ui";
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
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { removeFromCoverage } from "@/lib/actions";
import {
  employeesQuery,
  formatDate,
  formatMoney,
  relationsQuery,
  settingsQuery,
  type EmployeeWithMembers,
  type Member,
} from "@/lib/data";
import { ageOn, childMaxAge, childWithinAge, todayIso, type Gender } from "@/lib/insurance-rules";

export const Route = createFileRoute("/_authenticated/dashboard")({
  loader: ({ context }) =>
    Promise.all([
      context.queryClient.ensureQueryData(employeesQuery),
      context.queryClient.ensureQueryData(relationsQuery),
      context.queryClient.ensureQueryData(settingsQuery),
    ]),
  head: () => ({
    meta: [
      { title: "Dashboard — Medical Insurance Portal" },
      { name: "robots", content: "noindex" },
    ],
  }),
  component: Dashboard,
  errorComponent: RouteError,
  notFoundComponent: RouteNotFound,
});

function Dashboard() {
  const { data: employees } = useSuspenseQuery(employeesQuery);
  const { data: relations } = useSuspenseQuery(relationsQuery);
  const { data: settings } = useSuspenseQuery(settingsQuery);
  const queryClient = useQueryClient();
  const [consent, setConsent] = useState<{
    member: Member;
    employee: EmployeeWithMembers;
    age: number;
  } | null>(null);
  const today = todayIso();
  const relById = new Map(relations.map((r) => [r.id, r]));

  const active = employees.flatMap((e) =>
    e.family_members.filter((m) => m.status === "active").map((m) => ({ m, e })),
  );
  const waiting = employees.filter((e) => e.status === "submitted");
  const annual = active.reduce((s, x) => s + Number(x.m.annual_premium ?? 0), 0);
  const prorated = active.reduce((s, x) => s + Number(x.m.prorated_premium ?? 0), 0);

  const overAge = active.flatMap(({ m, e }) => {
    if (relById.get(m.relation_id)?.category !== "child") return [];
    const age = ageOn(m.date_of_birth, today);
    return childWithinAge(age, m.gender as Gender, settings)
      ? []
      : [{ member: m, employee: e, age }];
  });

  const byRelation = relations
    .map((r) => {
      const rows = active.filter((x) => x.m.relation_id === r.id);
      return {
        name: r.name,
        lives: rows.length,
        cost: rows.reduce((s, x) => s + Number(x.m.prorated_premium ?? 0), 0),
      };
    })
    .filter((r) => r.lives > 0);

  const stats = [
    { label: "Employees", value: String(employees.length) },
    { label: "Awaiting review", value: String(waiting.length) },
    { label: "Lives covered", value: String(active.length) },
    {
      label: "Premium this policy year",
      value: formatMoney(prorated),
      note: `${formatMoney(annual)} at full-year rates`,
    },
  ];

  async function confirmRemoval() {
    if (!consent) return;
    try {
      await removeFromCoverage(
        consent.member,
        consent.employee,
        today,
        "Exceeded maximum age",
        settings,
      );
      toast.success(`${consent.member.full_name} marked for deletion`);
      await queryClient.invalidateQueries({ queryKey: ["employees"] });
      await queryClient.invalidateQueries({ queryKey: ["audit"] });
    } catch {
      toast.error("The change could not be saved. Please try again.");
    }
    setConsent(null);
  }

  return (
    <>
      <PageHeader
        title="Dashboard"
        description={`Policy year ${formatDate(settings.policy_start)} to ${formatDate(settings.policy_end)}`}
      />
      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        {stats.map((s) => (
          <div key={s.label} className="rounded-lg border border-border bg-card p-5">
            <p className="text-sm text-muted-foreground">{s.label}</p>
            <p className="mt-2 text-2xl font-bold tracking-tight text-foreground">{s.value}</p>
            {s.note ? <p className="mt-1 text-xs text-muted-foreground">{s.note}</p> : null}
          </div>
        ))}
      </div>

      <div className="mt-6 grid gap-6 xl:grid-cols-2">
        <Panel title="Awaiting your review" description="Registrations submitted by employees">
          {waiting.length === 0 ? (
            <p className="px-5 py-8 text-center text-sm text-muted-foreground">
              Nothing is waiting for review.
            </p>
          ) : (
            <ul className="divide-y divide-border">
              {waiting.map((e) => (
                <li
                  key={e.id}
                  className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-3 px-5 py-3"
                >
                  <div className="min-w-0">
                    <p className="truncate font-medium text-foreground">{e.full_name}</p>
                    <p className="truncate text-sm text-muted-foreground">
                      HR ID {e.employee_code} · {e.family_members.length} member(s) · submitted{" "}
                      {formatDate(e.submitted_at)}
                    </p>
                  </div>
                  <Button asChild size="sm" variant="outline">
                    <Link to="/employees/$id" params={{ id: e.id }}>
                      Review
                    </Link>
                  </Button>
                </li>
              ))}
            </ul>
          )}
        </Panel>

        <Panel title="Cost by relation" description="Covered lives and pro-rated premium">
          {byRelation.length === 0 ? (
            <p className="px-5 py-8 text-center text-sm text-muted-foreground">
              No approved members yet.
            </p>
          ) : (
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead className="pl-5">Relation</TableHead>
                  <TableHead className="text-right">Lives</TableHead>
                  <TableHead className="pr-5 text-right">Premium</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {byRelation.map((r) => (
                  <TableRow key={r.name}>
                    <TableCell className="pl-5 font-medium">{r.name}</TableCell>
                    <TableCell className="text-right">{r.lives}</TableCell>
                    <TableCell className="pr-5 text-right">{formatMoney(r.cost)}</TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          )}
        </Panel>
      </div>

      <Panel
        className="mt-6"
        title="Children over the age limit"
        description="These children have passed the maximum covered age. They are removed only after you confirm."
      >
        {overAge.length === 0 ? (
          <p className="px-5 py-8 text-center text-sm text-muted-foreground">
            No covered child is over the age limit.
          </p>
        ) : (
          <div className="overflow-x-auto">
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead className="pl-5">Child</TableHead>
                  <TableHead>Employee</TableHead>
                  <TableHead>Age</TableHead>
                  <TableHead>Status</TableHead>
                  <TableHead className="pr-5 text-right">Action</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {overAge.map((x) => (
                  <TableRow key={x.member.id}>
                    <TableCell className="pl-5 font-medium">{x.member.full_name}</TableCell>
                    <TableCell>
                      <Link
                        to="/employees/$id"
                        params={{ id: x.employee.id }}
                        className="text-primary underline-offset-4 hover:underline"
                      >
                        {x.employee.full_name} ({x.employee.employee_code})
                      </Link>
                    </TableCell>
                    <TableCell>
                      {x.age} (limit {childMaxAge(x.member.gender as Gender, settings)})
                    </TableCell>
                    <TableCell>
                      <StatusBadge status={x.member.status} kind="member" />
                    </TableCell>
                    <TableCell className="pr-5 text-right">
                      <Button size="sm" variant="outline" onClick={() => setConsent(x)}>
                        Mark for deletion
                      </Button>
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </div>
        )}
      </Panel>

      <AlertDialog open={consent !== null} onOpenChange={(o) => !o && setConsent(null)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Remove {consent?.member.full_name} from coverage?</AlertDialogTitle>
            <AlertDialogDescription>
              {consent?.member.full_name} is {consent?.age} years old, above the covered age.
              Confirming marks them as deleted from today and adds them to the next deletion report.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Keep covered</AlertDialogCancel>
            <AlertDialogAction onClick={() => void confirmRemoval()}>
              Yes, mark for deletion
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </>
  );
}
