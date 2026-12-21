import { createFileRoute } from "@tanstack/react-router";
import { useSuspenseQuery } from "@tanstack/react-query";
import { PageHeader, Panel, RouteError, RouteNotFound } from "@/components/staff-ui";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { auditQuery, formatDateTime } from "@/lib/data";

const query = auditQuery();

export const Route = createFileRoute("/_authenticated/activity")({
  loader: ({ context }) => context.queryClient.ensureQueryData(query),
  head: () => ({
    meta: [
      { title: "Activity log — Medical Insurance Portal" },
      { name: "robots", content: "noindex" },
    ],
  }),
  component: ActivityPage,
  errorComponent: RouteError,
  notFoundComponent: RouteNotFound,
});

function ActivityPage() {
  const { data: entries } = useSuspenseQuery(query);
  return (
    <>
      <PageHeader
        title="Activity log"
        description="A permanent record of who did what. Entries cannot be edited or deleted. Showing the latest 500."
      />
      <Panel>
        {entries.length === 0 ? (
          <p className="px-5 py-12 text-center text-sm text-muted-foreground">No activity yet.</p>
        ) : (
          <div className="overflow-x-auto">
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead className="pl-5">When</TableHead>
                  <TableHead>Who</TableHead>
                  <TableHead>Action</TableHead>
                  <TableHead>Employee</TableHead>
                  <TableHead className="pr-5">Details</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {entries.map((a) => (
                  <TableRow key={a.id}>
                    <TableCell className="whitespace-nowrap pl-5">
                      {formatDateTime(a.created_at)}
                    </TableCell>
                    <TableCell>{a.actor_name}</TableCell>
                    <TableCell className="font-medium">{a.action}</TableCell>
                    <TableCell>
                      {a.employee_name ? `${a.employee_name} (${a.employee_code ?? ""})` : "—"}
                    </TableCell>
                    <TableCell className="pr-5 text-muted-foreground">{a.details ?? "—"}</TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </div>
        )}
      </Panel>
    </>
  );
}
