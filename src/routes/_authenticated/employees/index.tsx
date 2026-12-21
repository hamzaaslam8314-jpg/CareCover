import { useState } from "react";
import { createFileRoute, Link } from "@tanstack/react-router";
import { useQueryClient, useSuspenseQuery } from "@tanstack/react-query";
import { Copy, Loader2, Mail, Plus, Search } from "lucide-react";
import { toast } from "sonner";
import { z } from "zod";
import { Field, NativeSelect } from "@/components/member-fields";
import { PageHeader, Panel, RouteError, RouteNotFound, StatusBadge } from "@/components/staff-ui";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { createEmployee, friendlyError } from "@/lib/actions";
import {
  employeesQuery,
  formatDate,
  formatMoney,
  logAction,
  settingsQuery,
  STATUS_LABEL,
  type Employee,
  type Settings,
} from "@/lib/data";
import { sendEmployeeInviteEmail } from "@/lib/gmail";
import { isIsoDate } from "@/lib/insurance-rules";
import { copyLink, registrationLink } from "@/lib/links";

export const Route = createFileRoute("/_authenticated/employees/")({
  validateSearch: z.object({ q: z.string().optional(), status: z.string().optional() }),
  loader: ({ context }) =>
    Promise.all([
      context.queryClient.ensureQueryData(employeesQuery),
      context.queryClient.ensureQueryData(settingsQuery),
    ]),
  head: () => ({
    meta: [
      { title: "Employees — Medical Insurance Portal" },
      { name: "robots", content: "noindex" },
    ],
  }),
  component: EmployeesPage,
  errorComponent: RouteError,
  notFoundComponent: RouteNotFound,
});

const employeeSchema = z.object({
  employee_code: z.string().trim().min(1, "HR ID is required").max(30),
  full_name: z.string().trim().min(2, "Name is required").max(100),
  date_of_joining: z.string().refine(isIsoDate, "Date of joining is required"),
  email: z.string().trim().max(255).email("Email is not valid").or(z.literal("")),
  phone: z.string().trim().max(30),
  department: z.string().trim().max(100),
  designation: z.string().trim().max(100),
});

function EmployeesPage() {
  const { data: employees } = useSuspenseQuery(employeesQuery);
  const { data: settings } = useSuspenseQuery(settingsQuery);
  const search = Route.useSearch();
  const navigate = Route.useNavigate();
  const [open, setOpen] = useState(false);

  const q = (search.q ?? "").toLowerCase();
  const rows = employees.filter(
    (e) =>
      (!search.status || e.status === search.status) &&
      (!q || e.full_name.toLowerCase().includes(q) || e.employee_code.toLowerCase().includes(q)),
  );

  return (
    <>
      <PageHeader
        title="Employees"
        description="Create an employee, then share the registration link so they can enter their family details."
        actions={
          <Button onClick={() => setOpen(true)}>
            <Plus /> Add employee
          </Button>
        }
      />
      <Panel>
        <div className="grid gap-3 border-b border-border p-4 sm:grid-cols-[minmax(0,1fr)_14rem]">
          <div className="relative">
            <Search className="pointer-events-none absolute left-3 top-2.5 size-4 text-muted-foreground" />
            <Input
              aria-label="Search employees"
              className="pl-9"
              placeholder="Search by name or HR ID"
              value={search.q ?? ""}
              onChange={(e) =>
                void navigate({
                  to: ".",
                  replace: true,
                  search: (prev) => ({ ...prev, q: e.target.value || undefined }),
                })
              }
            />
          </div>
          <NativeSelect
            aria-label="Filter by status"
            value={search.status ?? ""}
            onChange={(e) =>
              void navigate({
                to: ".",
                replace: true,
                search: (prev) => ({ ...prev, status: e.target.value || undefined }),
              })
            }
          >
            <option value="">All statuses</option>
            {Object.entries(STATUS_LABEL).map(([value, label]) => (
              <option key={value} value={value}>
                {label}
              </option>
            ))}
          </NativeSelect>
        </div>
        {rows.length === 0 ? (
          <p className="px-5 py-12 text-center text-sm text-muted-foreground">
            {employees.length === 0
              ? "No employees yet. Add your first employee to get a registration link."
              : "No employees match your search."}
          </p>
        ) : (
          <div className="overflow-x-auto">
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead className="pl-5">HR ID</TableHead>
                  <TableHead>Name</TableHead>
                  <TableHead>Joined</TableHead>
                  <TableHead>Status</TableHead>
                  <TableHead className="text-right">Lives</TableHead>
                  <TableHead className="text-right">Premium</TableHead>
                  <TableHead className="pr-5 text-right">Link</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {rows.map((e) => {
                  const active = e.family_members.filter((m) => m.status === "active");
                  const lives = e.cleared_at ? (e.summary_lives ?? 0) : active.length;
                  const premium = e.cleared_at
                    ? Number(e.summary_premium ?? 0)
                    : active.reduce((s, m) => s + Number(m.prorated_premium ?? 0), 0);
                  return (
                    <TableRow key={e.id}>
                      <TableCell className="pl-5 font-medium">{e.employee_code}</TableCell>
                      <TableCell>
                        <Link
                          to="/employees/$id"
                          params={{ id: e.id }}
                          className="font-medium text-primary underline-offset-4 hover:underline"
                        >
                          {e.full_name}
                        </Link>
                        {e.department ? (
                          <span className="block text-xs text-muted-foreground">
                            {e.department}
                          </span>
                        ) : null}
                      </TableCell>
                      <TableCell className="whitespace-nowrap">
                        {formatDate(e.date_of_joining)}
                      </TableCell>
                      <TableCell>
                        <StatusBadge status={e.status} />
                      </TableCell>
                      <TableCell className="text-right">{lives}</TableCell>
                      <TableCell className="whitespace-nowrap text-right">
                        {formatMoney(premium)}
                      </TableCell>
                      <TableCell className="pr-5 text-right">
                        <Button
                          variant="ghost"
                          size="sm"
                          onClick={() => void copyLink(e.registration_token)}
                          aria-label={`Copy registration link for ${e.full_name}`}
                        >
                          <Copy /> Copy
                        </Button>
                      </TableCell>
                    </TableRow>
                  );
                })}
              </TableBody>
            </Table>
          </div>
        )}
      </Panel>
      <AddEmployeeDialog open={open} onOpenChange={setOpen} settings={settings} />
    </>
  );
}

const EMPTY = {
  employee_code: "",
  full_name: "",
  date_of_joining: "",
  email: "",
  phone: "",
  department: "",
  designation: "",
};

function AddEmployeeDialog({
  open,
  onOpenChange,
  settings,
}: {
  open: boolean;
  onOpenChange: (o: boolean) => void;
  settings: Settings;
}) {
  const queryClient = useQueryClient();
  const [form, setForm] = useState(EMPTY);
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [sendingEmail, setSendingEmail] = useState(false);
  const [emailSent, setEmailSent] = useState(false);
  const [emailError, setEmailError] = useState<string | null>(null);
  const [created, setCreated] = useState<Employee | null>(null);
  const set = (k: keyof typeof EMPTY) => (e: React.ChangeEvent<HTMLInputElement>) =>
    setForm((f) => ({ ...f, [k]: e.target.value }));

  function close(o: boolean) {
    if (!o) {
      setForm(EMPTY);
      setError(null);
      setCreated(null);
      setEmailSent(false);
      setEmailError(null);
    }
    onOpenChange(o);
  }

  async function save(e: React.FormEvent) {
    e.preventDefault();
    const parsed = employeeSchema.safeParse(form);
    if (!parsed.success) {
      setError(parsed.error.issues[0]?.message ?? "Please check the form.");
      return;
    }
    setSaving(true);
    const v = parsed.data;
    try {
      const data = await createEmployee({
        employee_code: v.employee_code,
        full_name: v.full_name,
        date_of_joining: v.date_of_joining,
        email: v.email || null,
        phone: v.phone || null,
        department: v.department || null,
        designation: v.designation || null,
      });
      await queryClient.invalidateQueries({ queryKey: ["employees"] });
      await queryClient.invalidateQueries({ queryKey: ["audit"] });
      setError(null);
      setEmailSent(false);
      setEmailError(null);
      setCreated(data);
    } catch (err) {
      setError(
        err instanceof Error
          ? friendlyError({ message: err.message })
          : "The employee could not be saved.",
      );
    } finally {
      setSaving(false);
    }
  }

  async function sendInvite() {
    if (!created?.email) return;
    setSendingEmail(true);
    setEmailError(null);
    try {
      await sendEmployeeInviteEmail({
        to: created.email,
        employeeName: created.full_name,
        employeeCode: created.employee_code,
        registrationUrl: registrationLink(created.registration_token),
        portalTitle: settings.portal_title,
        contactName: settings.contact_name,
        contactPhone: settings.contact_phone,
      });
      await logAction("Invite email sent", created, `Sent to ${created.email}`);
      await queryClient.invalidateQueries({ queryKey: ["audit"] });
      setEmailSent(true);
      toast.success(`Invite email sent to ${created.email}`);
    } catch (err) {
      const message =
        err instanceof Error && err.message
          ? err.message
          : "Could not send the invite email via Gmail.";
      setEmailError(message);
      toast.error(message);
    } finally {
      setSendingEmail(false);
    }
  }

  return (
    <Dialog open={open} onOpenChange={close}>
      <DialogContent className="sm:max-w-xl">
        {created ? (
          <>
            <DialogHeader>
              <DialogTitle>Employee added</DialogTitle>
              <DialogDescription>
                {created.email
                  ? `Personal link created for ${created.full_name}. They will enter HR ID ${created.employee_code} to unlock the form.`
                  : `Share this personal link with ${created.full_name}. They will enter HR ID ${created.employee_code} to unlock the form.`}
              </DialogDescription>
            </DialogHeader>
            <div className="space-y-4">
              <Input
                readOnly
                aria-label="Registration link"
                value={registrationLink(created.registration_token)}
                onFocus={(e) => e.target.select()}
              />
              {created.email ? (
                <div className="rounded-lg border border-border bg-secondary/50 p-4 text-sm">
                  <p className="font-medium text-foreground">
                    {emailSent
                      ? `Invite email sent to ${created.email}`
                      : `Send invite email to ${created.email}?`}
                  </p>
                  <p className="mt-1 text-xs text-muted-foreground">
                    {emailSent
                      ? "The employee received their unique registration link and HR ID instructions via Gmail."
                      : `This will send an email from your connected Gmail account containing the registration link and HR ID (${created.employee_code}).`}
                  </p>
                  {emailError ? (
                    <p
                      className="mt-2 rounded-md bg-destructive-soft px-3 py-2 text-xs text-destructive"
                      role="alert"
                    >
                      {emailError}
                    </p>
                  ) : null}
                </div>
              ) : null}
            </div>
            <DialogFooter>
              <Button variant="outline" onClick={() => close(false)}>
                {created.email && !emailSent ? "Skip email" : "Done"}
              </Button>
              <Button
                variant={created.email && !emailSent ? "outline" : "default"}
                onClick={() => void copyLink(created.registration_token)}
              >
                <Copy /> Copy link
              </Button>
              {created.email && !emailSent ? (
                <Button disabled={sendingEmail} onClick={() => void sendInvite()}>
                  {sendingEmail ? <Loader2 className="animate-spin" /> : <Mail />}
                  Send invite email
                </Button>
              ) : null}
            </DialogFooter>
          </>
        ) : (
          <form onSubmit={save} noValidate>
            <DialogHeader>
              <DialogTitle>Add employee</DialogTitle>
              <DialogDescription>
                A personal registration link is created when you save.
              </DialogDescription>
            </DialogHeader>
            <div className="my-5 grid gap-4 sm:grid-cols-2">
              <Field label="Employee ID / HR ID">
                {(id) => (
                  <Input
                    id={id}
                    value={form.employee_code}
                    onChange={set("employee_code")}
                    maxLength={30}
                  />
                )}
              </Field>
              <Field label="Full name">
                {(id) => (
                  <Input
                    id={id}
                    value={form.full_name}
                    onChange={set("full_name")}
                    maxLength={100}
                  />
                )}
              </Field>
              <Field label="Date of joining">
                {(id) => (
                  <Input
                    id={id}
                    type="date"
                    value={form.date_of_joining}
                    onChange={set("date_of_joining")}
                  />
                )}
              </Field>
              <Field
                label="Email (optional)"
                hint="Add email to send the unique registration link directly via Gmail."
              >
                {(id) => (
                  <Input
                    id={id}
                    type="email"
                    placeholder="employee@company.com"
                    value={form.email}
                    onChange={set("email")}
                    maxLength={255}
                  />
                )}
              </Field>
              <Field label="Phone (optional)">
                {(id) => (
                  <Input id={id} value={form.phone} onChange={set("phone")} maxLength={30} />
                )}
              </Field>
              <Field label="Department (optional)">
                {(id) => (
                  <Input
                    id={id}
                    value={form.department}
                    onChange={set("department")}
                    maxLength={100}
                  />
                )}
              </Field>
              <Field label="Designation (optional)">
                {(id) => (
                  <Input
                    id={id}
                    value={form.designation}
                    onChange={set("designation")}
                    maxLength={100}
                  />
                )}
              </Field>
            </div>
            {error ? (
              <p
                className="mb-4 rounded-md bg-destructive-soft px-3 py-2 text-sm text-destructive"
                role="alert"
              >
                {error}
              </p>
            ) : null}
            <DialogFooter>
              <Button type="button" variant="outline" onClick={() => close(false)}>
                Cancel
              </Button>
              <Button type="submit" disabled={saving}>
                Save employee
              </Button>
            </DialogFooter>
          </form>
        )}
      </DialogContent>
    </Dialog>
  );
}
