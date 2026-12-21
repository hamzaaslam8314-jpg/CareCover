import { useId, type ReactNode, type SelectHTMLAttributes } from "react";
import { FileCheck2, Loader2, Trash2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { cn } from "@/lib/utils";
import {
  formatCnicInput,
  impliedMarital,
  type Gender,
  type Marital,
  type MemberInput,
  type RelationDef,
} from "@/lib/insurance-rules";

export function NativeSelect({ className, ...props }: SelectHTMLAttributes<HTMLSelectElement>) {
  return (
    <select
      className={cn(
        "h-9 w-full rounded-md border border-input bg-background px-3 text-sm shadow-xs focus-visible:outline-hidden focus-visible:ring-1 focus-visible:ring-ring disabled:cursor-not-allowed disabled:opacity-60",
        className,
      )}
      {...props}
    />
  );
}

export function Field({
  label,
  children,
  hint,
}: {
  label: string;
  children: (id: string) => ReactNode;
  hint?: string;
}) {
  const id = useId();
  return (
    <div className="min-w-0 space-y-1.5">
      <Label htmlFor={id}>{label}</Label>
      {children(id)}
      {hint ? <p className="text-xs text-muted-foreground">{hint}</p> : null}
    </div>
  );
}

interface Props {
  title: string;
  member: MemberInput;
  relations: RelationDef[];
  errors?: string[] | undefined;
  lockRelation?: boolean;
  onChange: (patch: Partial<MemberInput>) => void;
  onRemove?: () => void;
  upload?: { busy: boolean; onFile: (file: File) => void };
}

export function MemberFields({
  title,
  member,
  relations,
  errors,
  lockRelation,
  onChange,
  onRemove,
  upload,
}: Props) {
  const relation = relations.find((r) => r.id === member.relation_id);
  const category = relation?.category;
  const asksMarital = category === "self" || category === "child";
  const documentLabel =
    category === "spouse"
      ? "Marriage certificate"
      : category === "child"
        ? "Birth certificate"
        : null;
  const hasErrors = !!errors && errors.length > 0;

  return (
    <fieldset
      className={cn(
        "rounded-lg border bg-card p-4 sm:p-5",
        hasErrors ? "border-destructive/60" : "border-border",
      )}
    >
      <div className="mb-4 grid grid-cols-[minmax(0,1fr)_auto] items-center gap-2">
        <legend className="truncate text-sm font-semibold text-foreground">{title}</legend>
        {onRemove ? (
          <Button
            type="button"
            variant="ghost"
            size="sm"
            onClick={onRemove}
            aria-label={`Remove ${title}`}
          >
            <Trash2 /> Remove
          </Button>
        ) : null}
      </div>
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
        {lockRelation ? null : (
          <Field label="Relation">
            {(id) => (
              <NativeSelect
                id={id}
                value={member.relation_id}
                onChange={(e) => {
                  const next = relations.find((r) => r.id === e.target.value);
                  const patch: Partial<MemberInput> = { relation_id: e.target.value };
                  if (next && next.gender !== "any") patch.gender = next.gender;
                  if (next) patch.marital_status = impliedMarital(next.category) ?? "";
                  onChange(patch);
                }}
              >
                <option value="">Select relation</option>
                {relations.map((r) => (
                  <option key={r.id} value={r.id}>
                    {r.name}
                  </option>
                ))}
              </NativeSelect>
            )}
          </Field>
        )}
        <Field label="Full name">
          {(id) => (
            <Input
              id={id}
              value={member.full_name}
              maxLength={100}
              placeholder="As written on CNIC"
              onChange={(e) => onChange({ full_name: e.target.value })}
            />
          )}
        </Field>
        <Field label="Gender">
          {(id) => (
            <NativeSelect
              id={id}
              value={member.gender}
              disabled={!!relation && relation.gender !== "any"}
              onChange={(e) => onChange({ gender: e.target.value as Gender | "" })}
            >
              <option value="">Select gender</option>
              <option value="male">Male</option>
              <option value="female">Female</option>
            </NativeSelect>
          )}
        </Field>
        <Field label="Date of birth">
          {(id) => (
            <Input
              id={id}
              type="date"
              value={member.date_of_birth}
              onChange={(e) => onChange({ date_of_birth: e.target.value })}
            />
          )}
        </Field>
        <Field label="CNIC / B-Form No." hint="13 digits: xxxxx-xxxxxxx-x">
          {(id) => (
            <Input
              id={id}
              inputMode="numeric"
              value={member.cnic}
              placeholder="xxxxx-xxxxxxx-x"
              onChange={(e) => onChange({ cnic: formatCnicInput(e.target.value) })}
            />
          )}
        </Field>
        {asksMarital ? (
          <Field label="Marital status">
            {(id) => (
              <NativeSelect
                id={id}
                value={member.marital_status}
                onChange={(e) => onChange({ marital_status: e.target.value as Marital | "" })}
              >
                <option value="">Select status</option>
                <option value="single">Single</option>
                <option value="married">Married</option>
              </NativeSelect>
            )}
          </Field>
        ) : null}
        {upload && documentLabel ? (
          <Field label={documentLabel} hint="PDF, JPG or PNG, up to 500 KB">
            {(id) => (
              <div className="space-y-1.5">
                <Input
                  id={id}
                  type="file"
                  accept="application/pdf,image/jpeg,image/png,image/webp"
                  disabled={upload.busy}
                  onChange={(e) => {
                    const file = e.target.files?.[0];
                    if (file) upload.onFile(file);
                  }}
                />
                {upload.busy ? (
                  <p className="flex items-center gap-1.5 text-xs text-muted-foreground">
                    <Loader2 className="size-3.5 animate-spin" /> Uploading…
                  </p>
                ) : member.document_path ? (
                  <p className="flex items-center gap-1.5 text-xs text-success">
                    <FileCheck2 className="size-3.5 shrink-0" />
                    <span className="truncate">Uploaded: {member.document_name ?? "document"}</span>
                  </p>
                ) : null}
              </div>
            )}
          </Field>
        ) : null}
      </div>
      {hasErrors ? (
        <ul
          className="mt-4 space-y-1 rounded-md bg-destructive-soft px-3 py-2 text-sm text-destructive"
          role="alert"
        >
          {errors.map((e) => (
            <li key={e}>{e}</li>
          ))}
        </ul>
      ) : null}
    </fieldset>
  );
}
