import { useState } from "react";
import { createFileRoute } from "@tanstack/react-router";
import { useQueryClient, useSuspenseQuery } from "@tanstack/react-query";
import { ArrowDown, ArrowUp, Download, FileText, Plus, Trash2, Upload } from "lucide-react";
import { toast } from "sonner";
import { Field, NativeSelect } from "@/components/member-fields";
import { PageHeader, Panel, RouteError, RouteNotFound } from "@/components/staff-ui";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Switch } from "@/components/ui/switch";
import { Textarea } from "@/components/ui/textarea";
import { saveSettings } from "@/lib/actions";
import {
  deletePortalDocument,
  getPortalDocumentDataUrl,
  logAction,
  parseColumns,
  parsePocs,
  settingsQuery,
  uploadPortalDocument,
  type ExportColumn,
  type PortalPoc,
} from "@/lib/data";
import { EXPORT_FIELDS } from "@/lib/excel";
import { isIsoDate } from "@/lib/insurance-rules";

export const Route = createFileRoute("/_authenticated/settings")({
  loader: ({ context }) => context.queryClient.ensureQueryData(settingsQuery),
  head: () => ({
    meta: [
      { title: "Rules & form — Medical Insurance Portal" },
      { name: "robots", content: "noindex" },
    ],
  }),
  component: SettingsPage,
  errorComponent: RouteError,
  notFoundComponent: RouteNotFound,
});

function SettingsPage() {
  const { data: settings } = useSuspenseQuery(settingsQuery);
  const queryClient = useQueryClient();
  const [form, setForm] = useState(() => ({
    portal_title: settings.portal_title,
    report_title: settings.report_title,
    policy_start: settings.policy_start,
    policy_end: settings.policy_end,
    child_max_age_male: String(settings.child_max_age_male),
    child_max_age_female: String(settings.child_max_age_female),
    child_age_inclusive: settings.child_age_inclusive,
    max_spouses: String(settings.max_spouses),
    newborn_window_days: String(settings.newborn_window_days),
    cnic_required_from_age: String(settings.cnic_required_from_age),
    require_marriage_certificate: settings.require_marriage_certificate,
    require_birth_certificate: settings.require_birth_certificate,
    instructions: settings.instructions,
    contact_name: settings.contact_name,
    contact_phone: settings.contact_phone,
    panel_hospital_doc_id: settings.panel_hospital_doc_id ?? null,
    panel_hospital_doc_name: settings.panel_hospital_doc_name ?? null,
    insurance_policy_doc_id: settings.insurance_policy_doc_id ?? null,
    insurance_policy_doc_name: settings.insurance_policy_doc_name ?? null,
  }));
  const [pocs, setPocs] = useState<PortalPoc[]>(() => parsePocs(settings.pocs));
  const [addition, setAddition] = useState(() => parseColumns(settings.addition_columns));
  const [deletion, setDeletion] = useState(() => parseColumns(settings.deletion_columns));
  const [uploadingDoc, setUploadingDoc] = useState<"panel_hospital" | "insurance_policy" | null>(
    null,
  );
  const [retiredDocIds, setRetiredDocIds] = useState<string[]>([]);
  const [saving, setSaving] = useState(false);
  const text =
    (
      k: Exclude<
        keyof typeof form,
        | "child_age_inclusive"
        | "require_marriage_certificate"
        | "require_birth_certificate"
        | "panel_hospital_doc_id"
        | "panel_hospital_doc_name"
        | "insurance_policy_doc_id"
        | "insurance_policy_doc_name"
      >,
    ) =>
    (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) =>
      setForm((f) => ({ ...f, [k]: e.target.value }));

  async function handleDocUpload(kind: "panel_hospital" | "insurance_policy", file: File) {
    setUploadingDoc(kind);
    try {
      const uploaded = await uploadPortalDocument(kind, file);
      setForm((f) => {
        const previousId =
          kind === "panel_hospital" ? f.panel_hospital_doc_id : f.insurance_policy_doc_id;
        if (previousId && previousId !== uploaded.id) {
          setRetiredDocIds((prev) => [...prev, previousId]);
        }
        return kind === "panel_hospital"
          ? { ...f, panel_hospital_doc_id: uploaded.id, panel_hospital_doc_name: uploaded.name }
          : {
              ...f,
              insurance_policy_doc_id: uploaded.id,
              insurance_policy_doc_name: uploaded.name,
            };
      });
      toast.success(`${uploaded.name} uploaded. Click Save settings to publish to employee links.`);
    } catch (err) {
      toast.error(
        err instanceof Error && err.message ? err.message : "Could not upload the document.",
      );
    } finally {
      setUploadingDoc(null);
    }
  }

  function removeDoc(kind: "panel_hospital" | "insurance_policy") {
    setForm((f) => {
      const previousId =
        kind === "panel_hospital" ? f.panel_hospital_doc_id : f.insurance_policy_doc_id;
      if (previousId) {
        setRetiredDocIds((prev) => [...prev, previousId]);
      }
      return kind === "panel_hospital"
        ? { ...f, panel_hospital_doc_id: null, panel_hospital_doc_name: null }
        : { ...f, insurance_policy_doc_id: null, insurance_policy_doc_name: null };
    });
  }

  async function downloadPortalDoc(docId: string, fallbackName: string) {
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
      toast.error("Document could not be downloaded.");
    }
  }

  async function save(e: React.FormEvent) {
    e.preventDefault();
    const int = (v: string, min: number, max: number) => {
      const n = Number(v);
      return Number.isInteger(n) && n >= min && n <= max ? n : null;
    };
    const male = int(form.child_max_age_male, 0, 100);
    const female = int(form.child_max_age_female, 0, 100);
    const spouses = int(form.max_spouses, 0, 10);
    const newborn = int(form.newborn_window_days, 1, 366);
    const cnicAge = int(form.cnic_required_from_age, 0, 100);
    const problems: string[] = [];
    if (male === null || female === null) problems.push("Child age limits must be whole numbers.");
    if (spouses === null) problems.push("Maximum spouses must be between 0 and 10.");
    if (newborn === null) problems.push("Newborn registration days must be between 1 and 366.");
    if (cnicAge === null) problems.push("CNIC age must be a whole number.");
    if (
      !isIsoDate(form.policy_start) ||
      !isIsoDate(form.policy_end) ||
      form.policy_end <= form.policy_start
    )
      problems.push("The policy end date must be after the start date.");
    if (form.portal_title.trim().length < 2 || form.report_title.trim().length < 2)
      problems.push("Titles cannot be empty.");
    if (/zong/i.test(`${form.portal_title} ${form.report_title} ${form.instructions}`))
      problems.push("Please remove the operator name from the titles and instructions.");
    if (!form.contact_name.trim() || !form.contact_phone.trim())
      problems.push("Contact name and phone are required.");
    if (addition.length === 0 || deletion.length === 0)
      problems.push("Each report needs at least one column.");
    if (
      problems.length > 0 ||
      male === null ||
      female === null ||
      spouses === null ||
      newborn === null ||
      cnicAge === null
    ) {
      toast.error(problems[0] ?? "Please check the form.");
      return;
    }
    setSaving(true);
    try {
      const cleanedPocs = pocs
        .map((p) => ({
          name: p.name.trim().slice(0, 100),
          role: p.role.trim().slice(0, 100),
          phone: p.phone.trim().slice(0, 40),
          email: p.email.trim().slice(0, 120),
        }))
        .filter((p) => p.name || p.role || p.phone || p.email)
        .slice(0, 20);
      await saveSettings({
        portal_title: form.portal_title.trim().slice(0, 100),
        report_title: form.report_title.trim().slice(0, 150),
        policy_start: form.policy_start,
        policy_end: form.policy_end,
        child_max_age_male: male,
        child_max_age_female: female,
        child_age_inclusive: form.child_age_inclusive,
        max_spouses: spouses,
        newborn_window_days: newborn,
        cnic_required_from_age: cnicAge,
        require_marriage_certificate: form.require_marriage_certificate,
        require_birth_certificate: form.require_birth_certificate,
        instructions: form.instructions.trim().slice(0, 3000),
        contact_name: form.contact_name.trim().slice(0, 100),
        contact_phone: form.contact_phone.trim().slice(0, 40),
        panel_hospital_doc_id: form.panel_hospital_doc_id,
        panel_hospital_doc_name: form.panel_hospital_doc_name,
        insurance_policy_doc_id: form.insurance_policy_doc_id,
        insurance_policy_doc_name: form.insurance_policy_doc_name,
        pocs: cleanedPocs,
        addition_columns: addition.map((c) => ({ header: c.header, field: c.field })),
        deletion_columns: deletion.map((c) => ({ header: c.header, field: c.field })),
        updated_at: new Date().toISOString(),
      });
      for (const oldId of retiredDocIds) {
        if (oldId !== form.panel_hospital_doc_id && oldId !== form.insurance_policy_doc_id) {
          await deletePortalDocument(oldId).catch(() => undefined);
        }
      }
      setRetiredDocIds([]);
      setPocs(cleanedPocs);
      await logAction("Settings changed", null, "Rules, form, policy documents or POCs updated");
      await queryClient.invalidateQueries({ queryKey: ["settings"] });
      toast.success("Settings saved");
    } catch {
      toast.error("The settings could not be saved. Please try again.");
    } finally {
      setSaving(false);
    }
  }

  const toggle = (
    k: "child_age_inclusive" | "require_marriage_certificate" | "require_birth_certificate",
    label: string,
    hint: string,
  ) => (
    <label className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-4 rounded-md border border-border px-4 py-3">
      <span className="min-w-0">
        <span className="block text-sm font-medium text-foreground">{label}</span>
        <span className="block text-xs text-muted-foreground">{hint}</span>
      </span>
      <Switch checked={form[k]} onCheckedChange={(v) => setForm((f) => ({ ...f, [k]: v }))} />
    </label>
  );

  return (
    <form onSubmit={save} noValidate>
      <PageHeader
        title="Rules & form"
        description="Eligibility rules checked on every registration, the wording of the employee form, and the layout of the insurer reports."
        actions={
          <Button type="submit" disabled={saving}>
            Save settings
          </Button>
        }
      />
      <div className="space-y-6">
        <Panel title="Policy year" description="Premiums are pro-rated per day within this period.">
          <div className="grid gap-4 p-5 sm:grid-cols-2">
            <Field label="Policy start date">
              {(id) => (
                <Input
                  id={id}
                  type="date"
                  value={form.policy_start}
                  onChange={text("policy_start")}
                />
              )}
            </Field>
            <Field label="Policy end date">
              {(id) => (
                <Input id={id} type="date" value={form.policy_end} onChange={text("policy_end")} />
              )}
            </Field>
          </div>
        </Panel>

        <Panel title="Eligibility rules">
          <div className="grid gap-4 p-5 sm:grid-cols-2 lg:grid-cols-3">
            <Field label="Maximum age for sons">
              {(id) => (
                <Input
                  id={id}
                  inputMode="numeric"
                  value={form.child_max_age_male}
                  onChange={text("child_max_age_male")}
                />
              )}
            </Field>
            <Field label="Maximum age for daughters">
              {(id) => (
                <Input
                  id={id}
                  inputMode="numeric"
                  value={form.child_max_age_female}
                  onChange={text("child_max_age_female")}
                />
              )}
            </Field>
            <Field label="Maximum number of spouses">
              {(id) => (
                <Input
                  id={id}
                  inputMode="numeric"
                  value={form.max_spouses}
                  onChange={text("max_spouses")}
                />
              )}
            </Field>
            <Field
              label="Days allowed to register a newborn"
              hint="Later registrations are flagged for HR."
            >
              {(id) => (
                <Input
                  id={id}
                  inputMode="numeric"
                  value={form.newborn_window_days}
                  onChange={text("newborn_window_days")}
                />
              )}
            </Field>
            <Field label="CNIC required from age" hint="Younger members may leave it empty.">
              {(id) => (
                <Input
                  id={id}
                  inputMode="numeric"
                  value={form.cnic_required_from_age}
                  onChange={text("cnic_required_from_age")}
                />
              )}
            </Field>
          </div>
          <div className="grid gap-3 px-5 pb-5 lg:grid-cols-3">
            {toggle(
              "child_age_inclusive",
              "Covered through the maximum age",
              "On: a child stays covered until the birthday after the maximum age. Off: until they reach it.",
            )}
            {toggle(
              "require_marriage_certificate",
              "Marriage certificate required",
              "Employees must upload it for each spouse.",
            )}
            {toggle(
              "require_birth_certificate",
              "Birth certificate required",
              "Employees must upload it for each child.",
            )}
          </div>
          <p className="border-t border-border px-5 py-4 text-sm text-muted-foreground">
            Always checked: married and adopted children are not eligible, stepchildren are; one
            father and one mother; a single employee cannot add a spouse or children; the same CNIC
            cannot be registered twice, also across employees.
          </p>
        </Panel>

        <Panel title="Employee form" description="Shown at the top of the registration form.">
          <div className="grid gap-4 p-5 sm:grid-cols-2">
            <Field label="Portal title">
              {(id) => (
                <Input
                  id={id}
                  value={form.portal_title}
                  maxLength={100}
                  onChange={text("portal_title")}
                />
              )}
            </Field>
            <div className="hidden sm:block" />
            <div className="sm:col-span-2">
              <Field label="Instructions (one per line)">
                {(id) => (
                  <Textarea
                    id={id}
                    rows={5}
                    value={form.instructions}
                    maxLength={3000}
                    onChange={text("instructions")}
                  />
                )}
              </Field>
            </div>
            <Field label="Contact person">
              {(id) => (
                <Input
                  id={id}
                  value={form.contact_name}
                  maxLength={100}
                  onChange={text("contact_name")}
                />
              )}
            </Field>
            <Field label="Contact phone">
              {(id) => (
                <Input
                  id={id}
                  value={form.contact_phone}
                  maxLength={40}
                  onChange={text("contact_phone")}
                />
              )}
            </Field>
          </div>
        </Panel>

        <Panel
          title="Panel hospital, insurance policy & POCs"
          description="Documents and Point of Contact numbers shown to verified employees when they open their registration link (max 500 KB per file)."
        >
          <div className="grid gap-5 p-5 sm:grid-cols-2">
            <DocumentUploadCard
              label="Panel hospital list"
              hint="PDF, Excel, CSV, or image up to 500 KB."
              accept=".pdf,.xlsx,.xls,.csv,image/*"
              docId={form.panel_hospital_doc_id}
              docName={form.panel_hospital_doc_name}
              busy={uploadingDoc === "panel_hospital"}
              onUpload={(file) => void handleDocUpload("panel_hospital", file)}
              onDownload={() =>
                form.panel_hospital_doc_id &&
                void downloadPortalDoc(
                  form.panel_hospital_doc_id,
                  form.panel_hospital_doc_name ?? "Panel-Hospitals",
                )
              }
              onRemove={() => removeDoc("panel_hospital")}
            />
            <DocumentUploadCard
              label="Insurance policy document"
              hint="PDF or image up to 500 KB."
              accept=".pdf,image/*"
              docId={form.insurance_policy_doc_id}
              docName={form.insurance_policy_doc_name}
              busy={uploadingDoc === "insurance_policy"}
              onUpload={(file) => void handleDocUpload("insurance_policy", file)}
              onDownload={() =>
                form.insurance_policy_doc_id &&
                void downloadPortalDoc(
                  form.insurance_policy_doc_id,
                  form.insurance_policy_doc_name ?? "Insurance-Policy",
                )
              }
              onRemove={() => removeDoc("insurance_policy")}
            />
          </div>
          <div className="border-t border-border p-5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <h3 className="text-sm font-semibold text-foreground">
                  Point of Contact (POC) numbers
                </h3>
                <p className="text-xs text-muted-foreground">
                  Insurer, hospital desk, or HR contacts shown alongside the policy documents.
                </p>
              </div>
              <Button
                type="button"
                variant="outline"
                size="sm"
                disabled={pocs.length >= 20}
                onClick={() =>
                  setPocs((list) => [...list, { name: "", role: "", phone: "", email: "" }])
                }
              >
                <Plus /> Add POC
              </Button>
            </div>
            {pocs.length === 0 ? (
              <p className="mt-3 text-sm text-muted-foreground">No extra POC contacts added yet.</p>
            ) : (
              <ul className="mt-4 space-y-3">
                {pocs.map((poc, idx) => (
                  <li
                    key={idx}
                    className="grid gap-2 rounded-md border border-border p-3 sm:grid-cols-[minmax(0,1fr)_minmax(0,1fr)_minmax(0,1fr)_minmax(0,1fr)_auto]"
                  >
                    <Input
                      aria-label={`POC ${idx + 1} name`}
                      placeholder="Contact name"
                      maxLength={100}
                      value={poc.name}
                      onChange={(e) =>
                        setPocs((list) =>
                          list.map((item, j) =>
                            j === idx ? { ...item, name: e.target.value } : item,
                          ),
                        )
                      }
                    />
                    <Input
                      aria-label={`POC ${idx + 1} role`}
                      placeholder="Role / Insurer"
                      maxLength={100}
                      value={poc.role}
                      onChange={(e) =>
                        setPocs((list) =>
                          list.map((item, j) =>
                            j === idx ? { ...item, role: e.target.value } : item,
                          ),
                        )
                      }
                    />
                    <Input
                      aria-label={`POC ${idx + 1} phone`}
                      placeholder="Phone number"
                      maxLength={40}
                      value={poc.phone}
                      onChange={(e) =>
                        setPocs((list) =>
                          list.map((item, j) =>
                            j === idx ? { ...item, phone: e.target.value } : item,
                          ),
                        )
                      }
                    />
                    <Input
                      aria-label={`POC ${idx + 1} email`}
                      placeholder="Email (optional)"
                      type="email"
                      maxLength={120}
                      value={poc.email}
                      onChange={(e) =>
                        setPocs((list) =>
                          list.map((item, j) =>
                            j === idx ? { ...item, email: e.target.value } : item,
                          ),
                        )
                      }
                    />
                    <Button
                      type="button"
                      variant="ghost"
                      size="icon"
                      aria-label={`Remove POC ${idx + 1}`}
                      onClick={() => setPocs((list) => list.filter((_, j) => j !== idx))}
                    >
                      <Trash2 />
                    </Button>
                  </li>
                ))}
              </ul>
            )}
          </div>
        </Panel>

        <Panel
          title="Insurer report layout"
          description="The title and the columns of the Excel files, in the order the insurer needs them."
        >
          <div className="p-5">
            <Field label="Report title (first row of the sheet)">
              {(id) => (
                <Input
                  id={id}
                  value={form.report_title}
                  maxLength={150}
                  onChange={text("report_title")}
                />
              )}
            </Field>
          </div>
          <ColumnEditor title="Addition report columns" columns={addition} onChange={setAddition} />
          <ColumnEditor title="Deletion report columns" columns={deletion} onChange={setDeletion} />
        </Panel>
      </div>
      <div className="mt-6">
        <Button type="submit" disabled={saving}>
          Save settings
        </Button>
      </div>
    </form>
  );
}

function ColumnEditor({
  title,
  columns,
  onChange,
}: {
  title: string;
  columns: ExportColumn[];
  onChange: (c: ExportColumn[]) => void;
}) {
  const update = (i: number, patch: Partial<ExportColumn>) =>
    onChange(columns.map((c, j) => (j === i ? { ...c, ...patch } : c)));
  const move = (i: number, by: number) => {
    const next = [...columns];
    const a = next[i];
    const b = next[i + by];
    if (!a || !b) return;
    next[i] = b;
    next[i + by] = a;
    onChange(next);
  };
  return (
    <div className="border-t border-border p-5">
      <h3 className="text-sm font-semibold text-foreground">{title}</h3>
      <ul className="mt-3 space-y-2">
        {columns.map((c, i) => (
          <li
            key={i}
            className="grid items-center gap-2 sm:grid-cols-[2rem_minmax(0,1.3fr)_minmax(0,1fr)_auto]"
          >
            <span className="text-sm text-muted-foreground">{i + 1}.</span>
            <Input
              aria-label={`${title}: heading ${i + 1}`}
              value={c.header}
              maxLength={80}
              onChange={(e) => update(i, { header: e.target.value })}
            />
            <NativeSelect
              aria-label={`${title}: content ${i + 1}`}
              value={c.field}
              onChange={(e) => update(i, { field: e.target.value })}
            >
              {EXPORT_FIELDS.map((f) => (
                <option key={f.value} value={f.value}>
                  {f.label}
                </option>
              ))}
            </NativeSelect>
            <div className="flex gap-1">
              <Button
                type="button"
                variant="ghost"
                size="icon"
                aria-label={`Move column ${i + 1} up`}
                disabled={i === 0}
                onClick={() => move(i, -1)}
              >
                <ArrowUp />
              </Button>
              <Button
                type="button"
                variant="ghost"
                size="icon"
                aria-label={`Move column ${i + 1} down`}
                disabled={i === columns.length - 1}
                onClick={() => move(i, 1)}
              >
                <ArrowDown />
              </Button>
              <Button
                type="button"
                variant="ghost"
                size="icon"
                aria-label={`Remove column ${i + 1}`}
                onClick={() => onChange(columns.filter((_, j) => j !== i))}
              >
                <Trash2 />
              </Button>
            </div>
          </li>
        ))}
      </ul>
      <Button
        type="button"
        variant="outline"
        size="sm"
        className="mt-3"
        onClick={() => onChange([...columns, { header: "New column", field: "blank" }])}
      >
        <Plus /> Add column
      </Button>
    </div>
  );
}

function DocumentUploadCard(props: {
  label: string;
  hint: string;
  accept: string;
  docId: string | null;
  docName: string | null;
  busy: boolean;
  onUpload: (file: File) => void;
  onDownload: () => void;
  onRemove: () => void;
}) {
  return (
    <div className="rounded-md border border-border p-4">
      <p className="text-sm font-medium text-foreground">{props.label}</p>
      <p className="mt-0.5 text-xs text-muted-foreground">{props.hint}</p>
      {props.docId && props.docName ? (
        <div className="mt-3 flex flex-wrap items-center justify-between gap-2 rounded-md bg-secondary px-3 py-2 text-sm">
          <span className="flex min-w-0 items-center gap-2 font-medium text-foreground">
            <FileText className="size-4 shrink-0 text-primary" />
            <span className="truncate">{props.docName}</span>
          </span>
          <div className="flex items-center gap-1">
            <Button
              type="button"
              variant="ghost"
              size="sm"
              onClick={props.onDownload}
              aria-label={`Download ${props.label}`}
            >
              <Download className="size-4" />
            </Button>
            <Button
              type="button"
              variant="ghost"
              size="sm"
              onClick={props.onRemove}
              aria-label={`Remove ${props.label}`}
            >
              <Trash2 className="size-4" />
            </Button>
          </div>
        </div>
      ) : (
        <p className="mt-3 text-xs text-muted-foreground">No file uploaded yet.</p>
      )}
      <div className="mt-3">
        <label className="inline-flex cursor-pointer items-center gap-2 rounded-md border border-border bg-background px-3 py-1.5 text-xs font-medium text-foreground hover:bg-muted">
          <Upload className="size-3.5" />
          {props.busy ? "Uploading..." : props.docId ? "Replace file" : "Upload file"}
          <input
            type="file"
            accept={props.accept}
            disabled={props.busy}
            className="sr-only"
            onChange={(e) => {
              const file = e.target.files?.[0];
              if (file) props.onUpload(file);
              e.target.value = "";
            }}
          />
        </label>
      </div>
    </div>
  );
}
