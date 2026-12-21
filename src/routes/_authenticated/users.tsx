import { useState } from "react";
import { createFileRoute, redirect } from "@tanstack/react-router";
import { useQueryClient, useSuspenseQuery } from "@tanstack/react-query";
import { toast } from "sonner";
import { NativeSelect } from "@/components/member-fields";
import { PageHeader, Panel, RouteError, RouteNotFound } from "@/components/staff-ui";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { updateUserRole } from "@/lib/actions";
import { formatDate, usersQuery, type UserProfile } from "@/lib/data";

export const Route = createFileRoute("/_authenticated/users")({
  beforeLoad: ({ context }) => {
    if (context.profile.role !== "admin") {
      throw redirect({ to: "/dashboard" });
    }
  },
  loader: ({ context }) => context.queryClient.ensureQueryData(usersQuery),
  head: () => ({
    meta: [
      { title: "Staff access — Medical Insurance Portal" },
      { name: "robots", content: "noindex" },
    ],
  }),
  component: UsersPage,
  errorComponent: RouteError,
  notFoundComponent: RouteNotFound,
});

function UsersPage() {
  const { profile } = Route.useRouteContext();
  const { data: users } = useSuspenseQuery(usersQuery);
  const queryClient = useQueryClient();
  const [busyUid, setBusyUid] = useState<string | null>(null);

  async function onChangeRole(target: UserProfile, nextRole: "admin" | "hr" | "none") {
    if (target.role === nextRole) return;
    setBusyUid(target.uid);
    try {
      await updateUserRole(target, nextRole);
      await queryClient.invalidateQueries({ queryKey: ["users"] });
      await queryClient.invalidateQueries({ queryKey: ["audit"] });
      toast.success(`Updated role for ${target.full_name}`);
    } catch {
      toast.error("Could not update role. Please try again.");
    } finally {
      setBusyUid(null);
    }
  }

  return (
    <>
      <PageHeader
        title="Staff access"
        description="Assign Admin or HR access to staff members who have signed in with Google."
      />
      <Panel title="Portal users">
        {users.length === 0 ? (
          <p className="px-5 py-12 text-center text-sm text-muted-foreground">
            No signed-in users found.
          </p>
        ) : (
          <div className="overflow-x-auto">
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead className="pl-5">Name</TableHead>
                  <TableHead>Email</TableHead>
                  <TableHead>Joined</TableHead>
                  <TableHead className="pr-5 text-right">Role</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {users.map((u) => (
                  <TableRow key={u.uid}>
                    <TableCell className="pl-5 font-medium">{u.full_name}</TableCell>
                    <TableCell>{u.email}</TableCell>
                    <TableCell className="whitespace-nowrap">{formatDate(u.created_at)}</TableCell>
                    <TableCell className="pr-5 text-right">
                      <div className="inline-block w-36">
                        <NativeSelect
                          aria-label={`Role for ${u.email}`}
                          value={u.role}
                          disabled={busyUid === u.uid || u.uid === profile.uid}
                          onChange={(e) =>
                            void onChangeRole(u, e.target.value as "admin" | "hr" | "none")
                          }
                        >
                          <option value="admin">Admin</option>
                          <option value="hr">HR</option>
                          <option value="none">No access</option>
                        </NativeSelect>
                      </div>
                    </TableCell>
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
