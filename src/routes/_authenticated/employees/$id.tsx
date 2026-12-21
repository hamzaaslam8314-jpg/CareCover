import { useState } from "react";
import { createFileRoute, Link, notFound, useNavigate } from "@tanstack/react-router";
import { useQueryClient, useSuspenseQuery } from "@tanstack/react-query";
import {
  ArrowLeft,
  Check,
  Copy,
  Download,
  FileText,
  Mail,
  Pencil,
  Plus,
  RotateCcw,
  Trash2,
  UserMinus,
  X,
} from "lucide-react";
import { toast } from "sonner";
import { Field, MemberFields, NativeSelect } from "@/components/member-fields";
import { PageHeader, Panel, RouteError, RouteNotFound, StatusBadge } from "@/components/staff-ui";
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
import { Textarea } from "@/components/ui/textarea";
import {
  addFamilyMember,
  approveEmployeeRegistration,
  deleteEmployeeRecord,
  markEmployeeLeft,
  premiumFor,
  removeFromCoverage,
  returnOrRejectRegistration,
  updateEmployeeMaritalStatus,
  updateFamilyMember,
} from "@/lib/actions";
import {
  auditQuery,
  employeeQuery,
  formatDate,
  formatDateTime,
  formatMoney,
  getDocumentDataUrl,
  logAction,
  relationsQuery,
  settingsQuery,
  toRelationDefs,
  type EmployeeWithMembers,
  type Member,
  type Relation,
  type Settings,
} from "@/lib/data";
import { sendEmployeeInviteEmail } from "@/lib/gmail";
import {
  ageOn,
  impliedMarital,
  isIsoDate,
  normalizeCnic,
  todayIso,
  validateFamily,
  type Category,
  type Gender,
  type Marital,
  type MemberInput,
} from "@/lib/insurance-rules";
import { copyLink, registrationLink } from "@/lib/links";

export const Route = createFileRoute("/_authenticated/employees/$id")({
  loader: async ({ context, params }) => {
    if (!/^[0-9a-f-]{36}$/.test(params.id)) throw notFound();
    const [employee] = await Promise.all([
      context.queryClient.ensureQueryData(employeeQuery(params.id)),
      context.queryClient.ensureQueryData(relationsQuery),
      context.queryClient.ensureQueryData(settingsQuery),
      context.queryClient.ensureQueryData(auditQuery(params.id)),
    ]);
    if (!employee) throw notFound();
  },
  head: () => ({
    meta: [
      { title: "Employee — Medical Insurance Portal" },
      { name: "robots", content: "noindex" },
    ],
  }),
  component: EmployeePage,
  errorComponent: RouteError,
  notFoundComponent: RouteNotFound,
});

function toInput(m: Member): MemberInput {
  return {
    key: m.id,
    relation_id: m.relation_id,
    full_name: m.full_name,
    gender: m.gender as Gender,
    date_of_birth: m.date_of_birth,
    cnic: m.cnic ?? "",
    marital_status: m.marital_status as Marital,
    document_path: m.document_path,
    document_name: m.document_name,
  };
}

const cap = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);
const REMOVAL_REASONS = ["Divorce", "Child married", "Exceeded maximum age", "Deceased", "Other"];
const LEAVING_REASONS = ["Resigned", "Terminated", "Retired", "Deceased", "Other"];

type DialogState =
  | { kind: "member"; member: Member | null }
  | { kind: "remove"; member: Member }
  | { kind: "return" }
  | { kind: "reject" }
  | { kind: "left" }
  | { kind: "delete" }
  | { kind: "invite" }
  | null;

interface PreviewDoc {
  dataUrl: string;
  fileName: string;
  contentType: string;
}

function EmployeePage() {
  const { id } = Route.useParams();
  const { data: employee } = useSuspenseQuery(employeeQuery(id));
  const { data: relations } = useSuspenseQuery(relationsQuery);
  const { data: settings } = useSuspenseQuery(settingsQuery);
  const { data: audit } = useSuspenseQuery(auditQuery(id));
  const queryClient = useQueryClient();
  const navigate = useNavigate();
  const [dialog, setDialog] = useState<DialogState>(null);
  const [problems, setProblems] = useState<string[] | null>(null);
  const [previewDoc, setPreviewDoc] = useState<PreviewDoc | null>(null);
  const [busy, setBusy] = useState(false);

  if (!employee) return <RouteNotFound />;
  const emp: EmployeeWithMembers = employee;
  const relById = new Map(relations.map((r) => [r.id, r]));
  const defs = toRelationDefs(relations);
  const today = todayIso();
  const members = emp.family_members;
  const current = members.filter((m) => m.status === "pending" || m.status === "active");
  const pending = members.filter((m) => m.status === "pending");
  const canEdit = emp.status !== "left" && emp.status !== "rejected" && !emp.cleared_at;

  const check = validateFamily({
    members: current.map(toInput),
    relations: defs,
    settings,
    today,
    dateOfJoining: emp.date_of_joining,
    enforceDocuments: false,
  });

  const refresh = async () => {
    await queryClient.invalidateQueries({ queryKey: ["employees"] });
    await queryClient.invalidateQueries({ queryKey: ["audit"] });
  };
  const run = async (work: () => Promise<void>, success: string) => {
    setBusy(true);
    try {
      await work();
      toast.success(success);
      setDialog(null);
    } catch (e) {
      toast.error(
        e instanceof Error && e.message
          ? e.message
          : "The change could not be saved. Please try again.",
      );
    } finally {
      await refresh();
      setBusy(false);
    }
  };

  function approve() {
    if (!check.ok) {
      const list = [...check.general];
      for (const m of current)
        for (const msg of check.memberErrors[m.id] ?? []) list.push(`${m.full_name}: ${msg}`);
      setProblems(list);
      return;
    }
    void run(
      () => approveEmployeeRegistration(emp, pending, relById, settings),
      "Registration approved",
    );
  }

  async function viewDocument(path: string) {
    try {
      const docData = await getDocumentDataUrl(path);
      if (!docData) throw new Error("missing");
      setPreviewDoc(docData);
    } catch {
      toast.error("The document could not be opened.");
    }
  }

  const livePremium = (m: Member) =>
    m.status === "pending"
      ? premiumFor(relById.get(m.relation_id), emp.date_of_joining, settings)
      : { annual: Number(m.annual_premium ?? 0), prorated: Number(m.prorated_premium ?? 0) };
  const totals = current.reduce(
    (t, m) => {
      const p = livePremium(m);
      return { annual: t.annual + p.annual, prorated: t.prorated + p.prorated };
    },
    { annual: 0, prorated: 0 },
  );

  return (
    <>
      <Link
        to="/employees"
        className="mb-4 inline-flex items-center gap-1.5 text-sm font-medium text-primary underline-offset-4 hover:underline"
      >
        <ArrowLeft className="size-4" /> All employees
      </Link>
      <PageHeader
        title={emp.full_name}
        description={`HR ID ${emp.employee_code} · Joined ${formatDate(emp.date_of_joining)}${emp.department ? ` · ${emp.department}` : ""}${emp.designation ? ` · ${emp.designation}` : ""}`}
        actions={
          <>
            {emp.status === "submitted" ? (
              <>
                <Button onClick={approve} disabled={busy}>
                  <Check /> Approve
                </Button>
                <Button variant="outline" onClick={() => setDialog({ kind: "return" })}>
                  <RotateCcw /> Return for correction
                </Button>
                <Button variant="outline" onClick={() => setDialog({ kind: "reject" })}>
                  <X /> Reject
                </Button>
              </>
            ) : null}
            {emp.status === "approved" ? (
              <Button variant="outline" onClick={() => setDialog({ kind: "left" })}>
                <UserMinus /> Mark as left
              </Button>
            ) : null}
            {emp.status === "invited" || emp.status === "rejected" ? (
              <Button variant="outline" onClick={() => setDialog({ kind: "delete" })}>
                <Trash2 /> Delete employee
              </Button>
            ) : null}
          </>
        }
      />

      <div className="mb-6 flex flex-wrap items-center gap-x-6 gap-y-2 rounded-lg border border-border bg-card px-5 py-4 text-sm">
        <span className="flex items-center gap-2">
          <span className="text-muted-foreground">Status</span> <StatusBadge status={emp.status} />
        </span>
        {emp.marital_status ? (
          <span>
            <span className="text-muted-foreground">Marital status</span>{" "}
            <span className="font-medium">{cap(emp.marital_status)}</span>
          </span>
        ) : null}
        {emp.submitted_at ? (
          <span>
            <span className="text-muted-foreground">Submitted</span>{" "}
            <span className="font-medium">{formatDate(emp.submitted_at)}</span>
          </span>
        ) : null}
        {emp.date_of_leaving ? (
          <span>
            <span className="text-muted-foreground">Left on</span>{" "}
            <span className="font-medium">{formatDate(emp.date_of_leaving)}</span>
          </span>
        ) : null}
        {emp.email ? (
          <span>
            <span className="text-muted-foreground">Email</span>{" "}
            <span className="font-medium">{emp.email}</span>
          </span>
        ) : null}
        <span>
          <span className="text-muted-foreground">Premium this policy year</span>{" "}
          <span className="font-medium">
            {formatMoney(emp.cleared_at ? Number(emp.summary_premium ?? 0) : totals.prorated)}
          </span>
        </span>
      </div>

      {emp.hr_remarks ? (
        <div className="mb-6 rounded-lg border border-warning/40 bg-warning-soft px-5 py-4 text-sm">
          <p className="font-semibold text-warning">HR remarks</p>
          <p className="mt-1 text-foreground">{emp.hr_remarks}</p>
        </div>
      ) : null}

      {emp.status === "invited" || emp.status === "returned" ? (
        <Panel
          className="mb-6"
          title="Registration link"
          description={`Share this personal link with the employee. They will enter HR ID ${emp.employee_code} to unlock it.`}
        >
          <div className="flex flex-wrap items-center gap-2 p-5">
            <Input
              readOnly
              className="min-w-[16rem] flex-1"
              aria-label="Registration link"
              value={registrationLink(emp.registration_token)}
              onFocus={(e) => e.target.select()}
            />
            <Button variant="outline" onClick={() => void copyLink(emp.registration_token)}>
              <Copy /> Copy link
            </Button>
            {emp.email ? (
              <Button disabled={busy} onClick={() => setDialog({ kind: "invite" })}>
                <Mail /> Send invite email
              </Button>
            ) : null}
          </div>
        </Panel>
      ) : null}

      {(!check.ok || check.warnings.length > 0) && current.length > 0 ? (
        <div
          className="mb-6 rounded-lg border border-warning/40 bg-warning-soft px-5 py-4 text-sm"
          role="status"
        >
          <p className="font-semibold text-warning">Checks to look at</p>
          <ul className="mt-2 list-disc space-y-1 pl-5 text-foreground">
            {check.general.map((g) => (
              <li key={g}>{g}</li>
            ))}
            {current.flatMap((m) =>
              (check.memberErrors[m.id] ?? []).map((msg) => (
                <li key={m.id + msg}>
                  {m.full_name}: {msg}
                </li>
              )),
            )}
            {check.warnings.map((w) => (
              <li key={w}>{w}</li>
            ))}
          </ul>
        </div>
      ) : null}

      <Panel
        title="Covered family"
        description={
          emp.cleared_at
            ? `Detailed records were cleared on ${formatDate(emp.cleared_at)} after archiving (${emp.summary_lives ?? 0} lives).`
            : "Employee and family members with their premium per person"
        }
        actions={
          canEdit ? (
            <Button size="sm" onClick={() => setDialog({ kind: "member", member: null })}>
              <Plus /> Add member
            </Button>
          ) : undefined
        }
      >
        {members.length === 0 ? (
          <p className="px-5 py-10 text-center text-sm text-muted-foreground">
            {emp.cleared_at
              ? "No detailed records are kept online for this employee."
              : "The employee has not entered any details yet."}
          </p>
        ) : (
          <div className="overflow-x-auto">
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead className="pl-5">Name</TableHead>
                  <TableHead>Relation</TableHead>
                  <TableHead>Gender</TableHead>
                  <TableHead>Date of birth</TableHead>
                  <TableHead>CNIC</TableHead>
                  <TableHead>Marital</TableHead>
                  <TableHead>Status</TableHead>
                  <TableHead className="text-right">Annual</TableHead>
                  <TableHead className="text-right">Pro-rated</TableHead>
                  <TableHead className="pr-5 text-right">Actions</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {members.map((m) => {
                  const p = livePremium(m);
                  return (
                    <TableRow key={m.id}>
                      <TableCell className="pl-5 font-medium">{m.full_name}</TableCell>
                      <TableCell>{relById.get(m.relation_id)?.name ?? "—"}</TableCell>
                      <TableCell>{cap(m.gender)}</TableCell>
                      <TableCell className="whitespace-nowrap">
                        {formatDate(m.date_of_birth)}{" "}
                        <span className="text-xs text-muted-foreground">
                          ({ageOn(m.date_of_birth, today)} y)
                        </span>
                      </TableCell>
                      <TableCell className="whitespace-nowrap">{m.cnic ?? "—"}</TableCell>
                      <TableCell>{cap(m.marital_status)}</TableCell>
                      <TableCell>
                        <StatusBadge status={m.status} kind="member" />
                        {m.status === "deleted" ? (
                          <span className="mt-1 block text-xs text-muted-foreground">
                            {formatDate(m.deletion_date)} · {m.deletion_reason} · refund{" "}
                            {formatMoney(m.refund_amount)}
                          </span>
                        ) : null}
                      </TableCell>
                      <TableCell className="whitespace-nowrap text-right">
                        {formatMoney(p.annual)}
                      </TableCell>
                      <TableCell className="whitespace-nowrap text-right">
                        {formatMoney(p.prorated)}
                      </TableCell>
                      <TableCell className="pr-5">
                        <div className="flex justify-end gap-1">
                          {m.document_path ? (
                            <Button
                              variant="ghost"
                              size="icon"
                              aria-label={`View certificate of ${m.full_name}`}
                              onClick={() => void viewDocument(m.document_path ?? "")}
                            >
                              <FileText />
                            </Button>
                          ) : null}
                          {canEdit && (m.status === "pending" || m.status === "active") ? (
                            <Button
                              variant="ghost"
                              size="icon"
                              aria-label={`Edit ${m.full_name}`}
                              onClick={() => setDialog({ kind: "member", member: m })}
                            >
                              <Pencil />
                            </Button>
                          ) : null}
                          {canEdit && m.status === "active" ? (
                            <Button
                              variant="ghost"
                              size="icon"
                              aria-label={`Remove ${m.full_name} from coverage`}
                              onClick={() => setDialog({ kind: "remove", member: m })}
                            >
                              <UserMinus />
                            </Button>
                          ) : null}
                        </div>
                      </TableCell>
                    </TableRow>
                  );
                })}
                <TableRow>
                  <TableCell colSpan={7} className="pl-5 font-semibold">
                    Total for current members
                  </TableCell>
                  <TableCell className="whitespace-nowrap text-right font-semibold">
                    {formatMoney(totals.annual)}
                  </TableCell>
                  <TableCell className="whitespace-nowrap text-right font-semibold">
                    {formatMoney(totals.prorated)}
                  </TableCell>
                  <TableCell />
                </TableRow>
              </TableBody>
            </Table>
          </div>
        )}
      </Panel>

      <Panel
        className="mt-6"
        title="History"
        description="Everything that happened on this employee's record"
      >
        {audit.length === 0 ? (
          <p className="px-5 py-8 text-center text-sm text-muted-foreground">No activity yet.</p>
        ) : (
          <ul className="divide-y divide-border">
            {audit.map((a) => (
              <li key={a.id} className="px-5 py-3 text-sm">
                <p className="font-medium text-foreground">{a.action}</p>
                <p className="text-muted-foreground">
                  {formatDateTime(a.created_at)} · {a.actor_name}
                  {a.details ? ` · ${a.details}` : ""}
                </p>
              </li>
            ))}
          </ul>
        )}
      </Panel>

      {dialog?.kind === "member" ? (
        <MemberDialog
          employee={emp}
          member={dialog.member}
          relations={relations}
          settings={settings}
          busy={busy}
          onClose={() => setDialog(null)}
          onSave={(input, effective, remarks) => {
            const editing = dialog.member;
            const relation = relById.get(input.relation_id);
            const fields = {
              relation_id: input.relation_id,
              full_name: input.full_name.trim(),
              gender: input.gender as string,
              date_of_birth: input.date_of_birth,
              cnic: normalizeCnic(input.cnic),
              marital_status:
                (relation ? impliedMarital(relation.category as Category) : null) ??
                (input.marital_status as string),
              remarks: remarks || null,
            };
            void run(async () => {
              if (editing) {
                await updateFamilyMember(editing.id, fields, emp.id);
                await logAction("Member details edited", emp, fields.full_name);
              } else {
                await addFamilyMember(emp, fields, effective, relation, settings);
                await logAction(
                  emp.status === "approved" ? "Member added to coverage" : "Member added by HR",
                  emp,
                  emp.status === "approved"
                    ? `${fields.full_name} (${relation?.name ?? ""}) from ${effective}`
                    : `${fields.full_name} (${relation?.name ?? ""})`,
                );
              }
              const self = defs.find((d) => d.category === "self");
              if (self && input.relation_id === self.id) {
                await updateEmployeeMaritalStatus(emp.id, fields.marital_status);
              }
            }, "Member saved");
          }}
        />
      ) : null}

      {dialog?.kind === "remove" ? (
        <ReasonDialog
          title={`Remove ${dialog.member.full_name} from coverage`}
          description="The member is marked as deleted from the date you choose and added to the next deletion report. The refund is worked out per day."
          reasons={REMOVAL_REASONS}
          confirm="Remove from coverage"
          busy={busy}
          onClose={() => setDialog(null)}
          onConfirm={(date, reason) =>
            void run(
              () => removeFromCoverage(dialog.member, emp, date, reason, settings),
              "Member removed from coverage",
            )
          }
        />
      ) : null}

      {dialog?.kind === "left" ? (
        <ReasonDialog
          title={`Mark ${emp.full_name} as left`}
          description="The employee and all covered family members are removed from the date of leaving and added to the next deletion report."
          dateLabel="Date of leaving"
          reasons={LEAVING_REASONS}
          confirm="Mark as left"
          busy={busy}
          onClose={() => setDialog(null)}
          onConfirm={(date, reason) =>
            void run(() => markEmployeeLeft(emp, date, reason, settings), "Employee marked as left")
          }
        />
      ) : null}

      {dialog?.kind === "return" || dialog?.kind === "reject" ? (
        <RemarksDialog
          title={dialog.kind === "return" ? "Return for correction" : "Reject registration"}
          description={
            dialog.kind === "return"
              ? "The employee's link opens again and shows your remarks so they can correct the form."
              : "The registration is closed. The employee sees that it was not accepted."
          }
          confirm={dialog.kind === "return" ? "Return to employee" : "Reject"}
          busy={busy}
          onClose={() => setDialog(null)}
          onConfirm={(remarks) => {
            const kind = dialog.kind;
            void run(
              () => returnOrRejectRegistration(emp, pending, kind, remarks),
              kind === "return" ? "Returned to the employee" : "Registration rejected",
            );
          }}
        />
      ) : null}

      <AlertDialog open={dialog?.kind === "delete"} onOpenChange={(o) => !o && setDialog(null)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Delete {emp.full_name}?</AlertDialogTitle>
            <AlertDialogDescription>
              The employee and their registration link are removed. The activity log keeps a record
              of this.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancel</AlertDialogCancel>
            <AlertDialogAction
              onClick={() =>
                void run(async () => {
                  await deleteEmployeeRecord(emp);
                  queryClient.removeQueries({ queryKey: ["employees", emp.id] });
                  await navigate({ to: "/employees" });
                }, "Employee deleted")
              }
            >
              Delete employee
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      <AlertDialog open={dialog?.kind === "invite"} onOpenChange={(o) => !o && setDialog(null)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Send invite email to {emp.email}?</AlertDialogTitle>
            <AlertDialogDescription>
              This sends an email from your Gmail account with {emp.full_name}&apos;s personal
              registration link and instructions to unlock it using HR ID{" "}
              <span className="font-semibold text-foreground">{emp.employee_code}</span>.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancel</AlertDialogCancel>
            <AlertDialogAction
              disabled={busy}
              onClick={() => {
                if (!emp.email) return;
                const email = emp.email;
                void run(async () => {
                  await sendEmployeeInviteEmail({
                    to: email,
                    employeeName: emp.full_name,
                    employeeCode: emp.employee_code,
                    registrationUrl: registrationLink(emp.registration_token),
                    portalTitle: settings.portal_title,
                    contactName: settings.contact_name,
                    contactPhone: settings.contact_phone,
                  });
                  await logAction("Invite email sent", emp, `Sent to ${email}`);
                }, `Invite email sent to ${email}`);
              }}
            >
              Send email
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      <AlertDialog open={problems !== null} onOpenChange={(o) => !o && setProblems(null)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>This registration cannot be approved yet</AlertDialogTitle>
            <AlertDialogDescription asChild>
              <ul className="list-disc space-y-1.5 pl-5 text-left text-sm text-foreground">
                {(problems ?? []).map((p) => (
                  <li key={p}>{p}</li>
                ))}
              </ul>
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogAction>OK</AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      <Dialog open={previewDoc !== null} onOpenChange={(o) => !o && setPreviewDoc(null)}>
        <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-3xl">
          <DialogHeader>
            <DialogTitle>{previewDoc?.fileName ?? "Uploaded document"}</DialogTitle>
            <DialogDescription>Certificate submitted with the registration.</DialogDescription>
          </DialogHeader>
          {previewDoc ? (
            <div className="my-2">
              {previewDoc.contentType.startsWith("image/") ? (
                <img
                  src={previewDoc.dataUrl}
                  alt={previewDoc.fileName}
                  className="max-h-[65vh] w-full rounded-md border border-border object-contain"
                />
              ) : (
                <iframe
                  src={previewDoc.dataUrl}
                  title={previewDoc.fileName}
                  className="h-[65vh] w-full rounded-md border border-border"
                />
              )}
            </div>
          ) : null}
          <DialogFooter>
            {previewDoc ? (
              <Button asChild variant="outline">
                <a href={previewDoc.dataUrl} download={previewDoc.fileName}>
                  <Download /> Download
                </a>
              </Button>
            ) : null}
            <Button onClick={() => setPreviewDoc(null)}>Close</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  );
}

function MemberDialog(props: {
  employee: EmployeeWithMembers;
  member: Member | null;
  relations: Relation[];
  settings: Settings;
  busy: boolean;
  onClose: () => void;
  onSave: (input: MemberInput, effective: string, remarks: string) => void;
}) {
  const { employee, member, relations, settings } = props;
  const defs = toRelationDefs(relations.filter((r) => r.is_active || r.id === member?.relation_id));
  const [input, setInput] = useState<MemberInput>(() =>
    member
      ? toInput(member)
      : {
          key: "new",
          relation_id: "",
          full_name: "",
          gender: "",
          date_of_birth: "",
          cnic: "",
          marital_status: "",
          document_path: null,
        },
  );
  const [effective, setEffective] = useState(todayIso());
  const [remarks, setRemarks] = useState(member?.remarks ?? "");
  const [errors, setErrors] = useState<string[]>([]);
  const addingToApproved = !member && employee.status === "approved";

  function save(e: React.FormEvent) {
    e.preventDefault();
    const others = employee.family_members
      .filter((m) => (m.status === "pending" || m.status === "active") && m.id !== member?.id)
      .map(toInput);
    const result = validateFamily({
      members: [...others, input],
      relations: toRelationDefs(relations),
      settings,
      today: todayIso(),
      dateOfJoining: employee.date_of_joining,
      enforceDocuments: false,
    });
    const list = [
      ...(result.memberErrors[input.key] ?? []),
      ...result.general.filter((g) => !g.includes("own details")),
    ];
    if (addingToApproved && !isIsoDate(effective)) list.push("Coverage start date is required.");
    setErrors(list);
    if (list.length === 0) props.onSave(input, effective, remarks.trim());
  }

  return (
    <Dialog open onOpenChange={(o) => !o && props.onClose()}>
      <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-3xl">
        <form onSubmit={save} noValidate>
          <DialogHeader>
            <DialogTitle>{member ? `Edit ${member.full_name}` : "Add member"}</DialogTitle>
            <DialogDescription>
              The same eligibility rules as the employee form are checked when you save.
            </DialogDescription>
          </DialogHeader>
          <div className="my-5 space-y-4">
            <MemberFields
              title="Member details"
              member={input}
              relations={defs}
              errors={errors}
              onChange={(p) => setInput((m) => ({ ...m, ...p }))}
            />
            <div className="grid gap-4 sm:grid-cols-2">
              {addingToApproved ? (
                <Field
                  label="Coverage start date"
                  hint="For a newborn use the date of birth; for a new spouse the date of marriage."
                >
                  {(id) => (
                    <Input
                      id={id}
                      type="date"
                      value={effective}
                      onChange={(e) => setEffective(e.target.value)}
                    />
                  )}
                </Field>
              ) : null}
              <Field label="Remarks for the report (optional)">
                {(id) => (
                  <Input
                    id={id}
                    value={remarks}
                    maxLength={200}
                    onChange={(e) => setRemarks(e.target.value)}
                  />
                )}
              </Field>
            </div>
          </div>
          <DialogFooter>
            <Button type="button" variant="outline" onClick={props.onClose}>
              Cancel
            </Button>
            <Button type="submit" disabled={props.busy}>
              Save member
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

function ReasonDialog(props: {
  title: string;
  description: string;
  dateLabel?: string;
  reasons: string[];
  confirm: string;
  busy: boolean;
  onClose: () => void;
  onConfirm: (date: string, reason: string) => void;
}) {
  const [date, setDate] = useState(todayIso());
  const [reason, setReason] = useState(props.reasons[0] ?? "Other");
  const [note, setNote] = useState("");
  const [error, setError] = useState<string | null>(null);
  return (
    <Dialog open onOpenChange={(o) => !o && props.onClose()}>
      <DialogContent>
        <form
          noValidate
          onSubmit={(e) => {
            e.preventDefault();
            if (!isIsoDate(date)) return setError("Please choose a valid date.");
            if (reason === "Other" && note.trim().length < 3)
              return setError("Please describe the reason.");
            props.onConfirm(
              date,
              reason === "Other"
                ? note.trim()
                : note.trim()
                  ? `${reason} — ${note.trim()}`
                  : reason,
            );
          }}
        >
          <DialogHeader>
            <DialogTitle>{props.title}</DialogTitle>
            <DialogDescription>{props.description}</DialogDescription>
          </DialogHeader>
          <div className="my-5 grid gap-4">
            <Field label={props.dateLabel ?? "Effective date"}>
              {(id) => (
                <Input id={id} type="date" value={date} onChange={(e) => setDate(e.target.value)} />
              )}
            </Field>
            <Field label="Reason">
              {(id) => (
                <NativeSelect id={id} value={reason} onChange={(e) => setReason(e.target.value)}>
                  {props.reasons.map((r) => (
                    <option key={r} value={r}>
                      {r}
                    </option>
                  ))}
                </NativeSelect>
              )}
            </Field>
            <Field label="Note (optional)">
              {(id) => (
                <Input
                  id={id}
                  value={note}
                  maxLength={200}
                  onChange={(e) => setNote(e.target.value)}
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
            <Button type="button" variant="outline" onClick={props.onClose}>
              Cancel
            </Button>
            <Button type="submit" disabled={props.busy}>
              {props.confirm}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

function RemarksDialog(props: {
  title: string;
  description: string;
  confirm: string;
  busy: boolean;
  onClose: () => void;
  onConfirm: (remarks: string) => void;
}) {
  const [remarks, setRemarks] = useState("");
  const [error, setError] = useState(false);
  return (
    <Dialog open onOpenChange={(o) => !o && props.onClose()}>
      <DialogContent>
        <form
          noValidate
          onSubmit={(e) => {
            e.preventDefault();
            if (remarks.trim().length < 3) return setError(true);
            props.onConfirm(remarks.trim());
          }}
        >
          <DialogHeader>
            <DialogTitle>{props.title}</DialogTitle>
            <DialogDescription>{props.description}</DialogDescription>
          </DialogHeader>
          <div className="my-5">
            <Field label="Remarks for the employee">
              {(id) => (
                <Textarea
                  id={id}
                  rows={4}
                  maxLength={500}
                  value={remarks}
                  onChange={(e) => setRemarks(e.target.value)}
                />
              )}
            </Field>
            {error ? (
              <p className="mt-2 text-sm text-destructive" role="alert">
                Please write what needs to be corrected.
              </p>
            ) : null}
          </div>
          <DialogFooter>
            <Button type="button" variant="outline" onClick={props.onClose}>
              Cancel
            </Button>
            <Button type="submit" disabled={props.busy}>
              {props.confirm}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
