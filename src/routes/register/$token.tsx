import { useMemo, useState } from "react";
import { createFileRoute } from "@tanstack/react-router";
import {
  CheckCircle2,
  Download,
  FileText,
  KeyRound,
  Loader2,
  Mail,
  Phone,
  Plus,
  TriangleAlert,
} from "lucide-react";
import { toast } from "sonner";
import { BrandMark } from "@/components/brand";
import { Field, MemberFields } from "@/components/member-fields";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  formatDate,
  getPortalDocumentDataUrl,
  loadRegistrationByToken,
  parsePocs,
  STATUS_LABEL,
  submitRegistrationForm,
  uploadRegistrationCert,
  type LoadedRegistration,
} from "@/lib/data";
import { todayIso, validateFamily, type MemberInput } from "@/lib/insurance-rules";
import { matchesEmployeeHrId } from "@/lib/portal-helpers";

export const Route = createFileRoute("/register/$token")({
  ssr: false,
  loader: ({ params }) => loadRegistrationByToken(params.token),
  head: () => ({
    meta: [
      { title: "Medical insurance registration" },
      {
        name: "description",
        content: "Verify your HR ID and enter your own and your family members' details.",
      },
      { name: "robots", content: "noindex" },
      { property: "og:title", content: "Medical insurance registration" },
      {
        property: "og:description",
        content: "Verify your HR ID and enter your own and your family members' details.",
      },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
    ],
  }),
  component: RegisterPage,
  errorComponent: () => (
    <Shell>
      <Message
        title="This page didn't load"
        text="Please refresh the page. If the problem continues, contact HR."
      />
    </Shell>
  ),
  notFoundComponent: () => (
    <Shell>
      <Message
        title="Link not found"
        text="This registration link is not valid. Please ask HR for a new link."
      />
    </Shell>
  ),
});

function Shell({ children, title }: { children: React.ReactNode; title?: string }) {
  return (
    <div className="min-h-screen bg-background">
      <header className="border-b border-border bg-card">
        <div className="mx-auto flex max-w-4xl items-center gap-3 px-4 py-4">
          <BrandMark className="size-9 shrink-0" />
          <span className="truncate font-semibold text-foreground">
            {title ?? "Employee Medical Insurance Portal"}
          </span>
        </div>
      </header>
      <main className="mx-auto max-w-4xl px-4 py-8">{children}</main>
    </div>
  );
}

function Message({ title, text, good }: { title: string; text: string; good?: boolean }) {
  return (
    <div className="mx-auto max-w-lg rounded-xl border border-border bg-card p-8 text-center">
      {good ? (
        <CheckCircle2 className="mx-auto size-10 text-success" />
      ) : (
        <TriangleAlert className="mx-auto size-10 text-warning" />
      )}
      <h1 className="mt-4 text-xl font-semibold text-foreground">{title}</h1>
      <p className="mt-2 text-sm text-muted-foreground">{text}</p>
    </div>
  );
}

function RegisterPage() {
  const data = Route.useLoaderData();
  if (!data.found) {
    return (
      <Shell>
        <Message
          title="Link not found"
          text="This registration link is not valid. Please ask HR for a new link."
        />
      </Shell>
    );
  }
  return <RegistrationGate data={data} />;
}

type Loaded = Extract<LoadedRegistration, { found: true }>;

function RegistrationGate({ data }: { data: Loaded }) {
  const [enteredHrId, setEnteredHrId] = useState("");
  const [hrIdError, setHrIdError] = useState<string | null>(null);
  const [verified, setVerified] = useState(false);

  if (!verified) {
    return (
      <Shell title={data.settings.portal_title}>
        <form
          className="mx-auto max-w-md rounded-xl border border-border bg-card p-7 shadow-sm"
          onSubmit={(e) => {
            e.preventDefault();
            if (matchesEmployeeHrId(data.employee.employee_code, enteredHrId)) {
              setHrIdError(null);
              setVerified(true);
            } else {
              setHrIdError(
                "That HR ID does not match this registration link. Please enter the exact HR ID given by HR.",
              );
            }
          }}
          noValidate
        >
          <div className="flex size-11 items-center justify-center rounded-lg bg-secondary text-primary">
            <KeyRound className="size-5" />
          </div>
          <h1 className="mt-4 text-xl font-semibold text-foreground">Verify your HR ID</h1>
          <p className="mt-1.5 text-sm text-muted-foreground">
            Enter your Employee / HR ID to open your details, policy documents, and dependent
            registration form.
          </p>
          <div className="mt-5">
            <Field label="Employee HR ID">
              {(id) => (
                <Input
                  id={id}
                  autoFocus
                  placeholder="Enter your HR ID"
                  value={enteredHrId}
                  onChange={(e) => {
                    setEnteredHrId(e.target.value);
                    if (hrIdError) setHrIdError(null);
                  }}
                />
              )}
            </Field>
          </div>
          {hrIdError ? (
            <p
              className="mt-3 rounded-md bg-destructive-soft px-3 py-2 text-sm text-destructive"
              role="alert"
            >
              {hrIdError}
            </p>
          ) : null}
          <Button type="submit" className="mt-5 w-full" size="lg">
            Open portal
          </Button>
          <p className="mt-4 text-center text-xs text-muted-foreground">
            Need help? Contact {data.settings.contact_name} ({data.settings.contact_phone}).
          </p>
        </form>
      </Shell>
    );
  }

  return <RegistrationForm data={data} />;
}

function RegistrationForm({ data }: { data: Loaded }) {
  const { token } = Route.useParams();
  const { employee, settings, relations } = data;
  const selfRelation = relations.find((r) => r.category === "self");
  const familyRelations = useMemo(
    () => relations.filter((r) => r.category !== "self"),
    [relations],
  );
  const pocs = useMemo(() => parsePocs(settings.pocs), [settings.pocs]);

  const [members, setMembers] = useState<MemberInput[]>(() =>
    data.members.length > 0
      ? data.members
      : [
          {
            key: "self",
            relation_id: selfRelation?.id ?? "",
            full_name: employee.full_name,
            gender: "",
            date_of_birth: "",
            cnic: "",
            marital_status: "",
            document_path: null,
            document_name: null,
          },
        ],
  );
  const [errors, setErrors] = useState<Record<string, string[]>>({});
  const [problems, setProblems] = useState<string[] | null>(null);
  const [uploading, setUploading] = useState<string | null>(null);
  const [downloadingDoc, setDownloadingDoc] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [done, setDone] = useState(false);

  const open = employee.status === "invited" || employee.status === "returned";
  const title = settings.portal_title;

  async function handleDownloadPolicyDoc(docId: string, fallbackName: string) {
    setDownloadingDoc(docId);
    try {
      const file = await getPortalDocumentDataUrl(docId);
      if (!file) {
        toast.error("Document could not be found.");
        return;
      }
      const a = document.createElement("a");
      a.href = file.dataUrl;
      a.download = file.fileName || fallbackName;
      document.body.appendChild(a);
      a.click();
      a.remove();
    } catch {
      toast.error("Could not download the document. Please try again.");
    } finally {
      setDownloadingDoc(null);
    }
  }

  const employeeDetailsCard = (
    <section
      className="mb-6 rounded-xl border border-border bg-card p-5"
      aria-labelledby="emp-details-heading"
    >
      <h2 id="emp-details-heading" className="text-base font-semibold text-foreground">
        Employee details
      </h2>
      <dl className="mt-3 grid gap-4 text-sm sm:grid-cols-2 lg:grid-cols-4">
        <div>
          <dt className="text-muted-foreground">Full name</dt>
          <dd className="mt-0.5 font-medium text-foreground">{employee.full_name}</dd>
        </div>
        <div>
          <dt className="text-muted-foreground">HR ID</dt>
          <dd className="mt-0.5 font-medium text-foreground">{employee.employee_code}</dd>
        </div>
        <div>
          <dt className="text-muted-foreground">Date of joining</dt>
          <dd className="mt-0.5 font-medium text-foreground">
            {formatDate(employee.date_of_joining)}
          </dd>
        </div>
        <div>
          <dt className="text-muted-foreground">Status</dt>
          <dd className="mt-0.5 font-medium text-foreground">
            {STATUS_LABEL[employee.status] ?? employee.status}
          </dd>
        </div>
      </dl>
    </section>
  );

  const resourcesCard =
    settings.panel_hospital_doc_id || settings.insurance_policy_doc_id || pocs.length > 0 ? (
      <section
        className="mb-6 rounded-xl border border-border bg-card p-5"
        aria-labelledby="policy-docs-heading"
      >
        <h2 id="policy-docs-heading" className="text-base font-semibold text-foreground">
          Policy documents &amp; Points of Contact (POC)
        </h2>
        {settings.panel_hospital_doc_id || settings.insurance_policy_doc_id ? (
          <div className="mt-3 flex flex-wrap gap-3">
            {settings.panel_hospital_doc_id ? (
              <Button
                type="button"
                variant="outline"
                disabled={downloadingDoc === settings.panel_hospital_doc_id}
                onClick={() =>
                  settings.panel_hospital_doc_id &&
                  void handleDownloadPolicyDoc(
                    settings.panel_hospital_doc_id,
                    settings.panel_hospital_doc_name ?? "Panel-Hospitals",
                  )
                }
              >
                {downloadingDoc === settings.panel_hospital_doc_id ? (
                  <Loader2 className="animate-spin" />
                ) : (
                  <FileText />
                )}
                <span>
                  Panel hospitals
                  {settings.panel_hospital_doc_name ? ` (${settings.panel_hospital_doc_name})` : ""}
                </span>
                <Download className="ml-1 size-3.5" />
              </Button>
            ) : null}
            {settings.insurance_policy_doc_id ? (
              <Button
                type="button"
                variant="outline"
                disabled={downloadingDoc === settings.insurance_policy_doc_id}
                onClick={() =>
                  settings.insurance_policy_doc_id &&
                  void handleDownloadPolicyDoc(
                    settings.insurance_policy_doc_id,
                    settings.insurance_policy_doc_name ?? "Insurance-Policy",
                  )
                }
              >
                {downloadingDoc === settings.insurance_policy_doc_id ? (
                  <Loader2 className="animate-spin" />
                ) : (
                  <FileText />
                )}
                <span>
                  Insurance policy
                  {settings.insurance_policy_doc_name
                    ? ` (${settings.insurance_policy_doc_name})`
                    : ""}
                </span>
                <Download className="ml-1 size-3.5" />
              </Button>
            ) : null}
          </div>
        ) : null}

        {pocs.length > 0 ? (
          <div className="mt-4 border-t border-border pt-4">
            <p className="text-xs font-medium uppercase tracking-wide text-muted-foreground">
              Support &amp; Insurer POCs
            </p>
            <ul className="mt-2 grid gap-3 sm:grid-cols-2">
              {pocs.map((poc, idx) => (
                <li
                  key={idx}
                  className="rounded-md border border-border bg-secondary/40 px-3.5 py-2.5 text-sm"
                >
                  <p className="font-semibold text-foreground">{poc.name || "Contact"}</p>
                  {poc.role ? <p className="text-xs text-muted-foreground">{poc.role}</p> : null}
                  <div className="mt-1.5 flex flex-wrap gap-x-4 gap-y-1 text-xs">
                    {poc.phone ? (
                      <a
                        href={`tel:${poc.phone.replace(/[^\d+]/g, "")}`}
                        className="inline-flex items-center gap-1 font-medium text-primary hover:underline"
                      >
                        <Phone className="size-3.5" /> {poc.phone}
                      </a>
                    ) : null}
                    {poc.email ? (
                      <a
                        href={`mailto:${poc.email}`}
                        className="inline-flex items-center gap-1 font-medium text-primary hover:underline"
                      >
                        <Mail className="size-3.5" /> {poc.email}
                      </a>
                    ) : null}
                  </div>
                </li>
              ))}
            </ul>
          </div>
        ) : null}
      </section>
    ) : null;

  if (done)
    return (
      <Shell title={title}>
        {employeeDetailsCard}
        {resourcesCard}
        <Message
          good
          title="Thank you, your form has been submitted"
          text="HR will review your details and contact you if anything needs to be corrected."
        />
      </Shell>
    );
  if (!open)
    return (
      <Shell title={title}>
        {employeeDetailsCard}
        {resourcesCard}
        <Message
          title="This form is already submitted"
          text={`Your details are with HR. For any changes, please contact ${settings.contact_name} (${settings.contact_phone}).`}
        />
      </Shell>
    );

  const patch = (key: string, p: Partial<MemberInput>) =>
    setMembers((list) => list.map((m) => (m.key === key ? { ...m, ...p } : m)));

  async function handleFile(key: string, file: File) {
    if (file.size > 500 * 1024) {
      toast.error("The file is larger than 500 KB. Please choose a smaller file.");
      return;
    }
    setUploading(key);
    try {
      const uploaded = await uploadRegistrationCert(token, file);
      patch(key, { document_path: uploaded.path, document_name: uploaded.name });
    } catch (err) {
      toast.error(
        err instanceof Error && err.message
          ? err.message
          : "The file could not be uploaded. Please try again.",
      );
    } finally {
      setUploading(null);
    }
  }

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    const result = validateFamily({
      members,
      relations,
      settings,
      today: todayIso(),
      dateOfJoining: employee.date_of_joining,
      enforceDocuments: true,
    });
    setErrors(result.memberErrors);
    if (!result.ok) {
      const list = [...result.general];
      for (const m of members)
        for (const msg of result.memberErrors[m.key] ?? [])
          list.push(`${m.full_name.trim() || "Family member"}: ${msg}`);
      setProblems(list);
      return;
    }
    setSaving(true);
    try {
      const res = await submitRegistrationForm(
        token,
        members.map((m) => ({ ...m, document_name: m.document_name ?? null })),
      );
      if (res.ok) setDone(true);
      else setProblems(res.errors);
    } catch {
      setProblems(["The form could not be submitted. Please check your connection and try again."]);
    } finally {
      setSaving(false);
    }
  }

  const instructions = settings.instructions
    .split("\n")
    .map((l) => l.trim())
    .filter(Boolean);
  const self = members.find((m) => m.relation_id === selfRelation?.id);
  const family = members.filter((m) => m !== self);

  return (
    <Shell title={title}>
      <div className="mb-6">
        <h1 className="text-2xl font-bold tracking-tight text-foreground">
          Medical insurance registration
        </h1>
        <p className="mt-1 text-sm text-muted-foreground">
          Review your employee record and policy documents below, then add your dependent details.
        </p>
      </div>

      {employeeDetailsCard}

      {employee.status === "returned" && employee.hr_remarks ? (
        <div
          className="mb-6 rounded-lg border border-warning/40 bg-warning-soft p-4 text-sm"
          role="alert"
        >
          <p className="font-semibold text-warning">HR returned your form for correction</p>
          <p className="mt-1 text-foreground">{employee.hr_remarks}</p>
        </div>
      ) : null}

      {resourcesCard}

      <section
        className="mb-8 rounded-lg border border-primary/25 bg-secondary p-5"
        aria-labelledby="instructions-heading"
      >
        <h2 id="instructions-heading" className="font-semibold text-foreground">
          Instructions
        </h2>
        <ol className="mt-3 list-decimal space-y-1.5 pl-5 text-sm text-foreground">
          {instructions.map((line) => (
            <li key={line}>{line}</li>
          ))}
        </ol>
        <div className="mt-4 border-t border-primary/20 pt-4 text-sm">
          <p className="text-muted-foreground">In case of any query, please contact:</p>
          <p className="mt-1 font-semibold text-foreground">{settings.contact_name}</p>
          <a
            href={`tel:${settings.contact_phone.replace(/[^\d+]/g, "")}`}
            className="mt-0.5 inline-flex items-center gap-1.5 font-medium text-primary"
          >
            <Phone className="size-4" /> {settings.contact_phone}
          </a>
        </div>
      </section>

      <form onSubmit={handleSubmit} noValidate className="space-y-8">
        <section>
          <h2 className="mb-3 text-lg font-semibold text-foreground">Your details</h2>
          {self ? (
            <MemberFields
              title="Employee (Self)"
              member={self}
              relations={relations}
              lockRelation
              errors={errors[self.key]}
              onChange={(p) => patch(self.key, p)}
            />
          ) : null}
        </section>

        <section>
          <div className="mb-3 grid grid-cols-[minmax(0,1fr)_auto] items-center gap-3">
            <div className="min-w-0">
              <h2 className="text-lg font-semibold text-foreground">Family members</h2>
              <p className="text-sm text-muted-foreground">
                Add your parents and, if you are married, your spouse and children.
              </p>
            </div>
          </div>
          <div className="space-y-4">
            {family.map((m, i) => (
              <MemberFields
                key={m.key}
                title={`Family member ${i + 1}${m.full_name.trim() ? ` — ${m.full_name.trim()}` : ""}`}
                member={m}
                relations={familyRelations}
                errors={errors[m.key]}
                onChange={(p) => patch(m.key, p)}
                onRemove={() => setMembers((list) => list.filter((x) => x.key !== m.key))}
                upload={{
                  busy: uploading === m.key,
                  onFile: (file) => void handleFile(m.key, file),
                }}
              />
            ))}
            <Button
              type="button"
              variant="outline"
              onClick={() =>
                setMembers((list) => [
                  ...list,
                  {
                    key: crypto.randomUUID(),
                    relation_id: "",
                    full_name: "",
                    gender: "",
                    date_of_birth: "",
                    cnic: "",
                    marital_status: "",
                    document_path: null,
                    document_name: null,
                  },
                ])
              }
            >
              <Plus /> Add family member
            </Button>
          </div>
        </section>

        <div className="flex flex-wrap items-center gap-3 border-t border-border pt-6">
          <Button type="submit" size="lg" disabled={saving || uploading !== null}>
            {saving ? <Loader2 className="animate-spin" /> : null} Submit registration
          </Button>
          <p className="text-sm text-muted-foreground">
            Please check every detail before submitting.
          </p>
        </div>
      </form>

      <AlertDialog open={problems !== null} onOpenChange={(o) => !o && setProblems(null)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Please correct the following before submitting</AlertDialogTitle>
            <AlertDialogDescription asChild>
              <ul className="max-h-72 list-disc space-y-1.5 overflow-y-auto pl-5 text-left text-sm text-foreground">
                {(problems ?? []).map((p) => (
                  <li key={p}>{p}</li>
                ))}
              </ul>
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogAction>OK, I will fix it</AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </Shell>
  );
}
