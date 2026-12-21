import { useState } from "react";
import { createFileRoute } from "@tanstack/react-router";
import { useQueryClient, useSuspenseQuery } from "@tanstack/react-query";
import { Plus, Save, Trash2 } from "lucide-react";
import { toast } from "sonner";
import { Field, NativeSelect } from "@/components/member-fields";
import { PageHeader, Panel, RouteError, RouteNotFound } from "@/components/staff-ui";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Switch } from "@/components/ui/switch";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { createRelation, deleteRelation, friendlyError, updateRelation } from "@/lib/actions";
import {
  formatDate,
  formatMoney,
  logAction,
  relationsQuery,
  settingsQuery,
  type Relation,
} from "@/lib/data";

export const Route = createFileRoute("/_authenticated/premiums")({
  loader: ({ context }) =>
    Promise.all([
      context.queryClient.ensureQueryData(relationsQuery),
      context.queryClient.ensureQueryData(settingsQuery),
    ]),
  head: () => ({
    meta: [
      { title: "Premium settings — Medical Insurance Portal" },
      { name: "robots", content: "noindex" },
    ],
  }),
  component: PremiumsPage,
  errorComponent: RouteError,
  notFoundComponent: RouteNotFound,
});

const CATEGORY_LABEL: Record<string, string> = {
  self: "Employee",
  parent: "Parent",
  spouse: "Spouse",
  child: "Child",
};
const GENDER_LABEL: Record<string, string> = {
  any: "Any",
  male: "Male only",
  female: "Female only",
};

function parseAmount(value: string): number | null {
  const n = Number(value.replace(/,/g, ""));
  return value.trim() !== "" && Number.isFinite(n) && n >= 0 && n <= 100_000_000
    ? Math.round(n * 100) / 100
    : null;
}

function PremiumsPage() {
  const { data: relations } = useSuspenseQuery(relationsQuery);
  const { data: settings } = useSuspenseQuery(settingsQuery);
  const queryClient = useQueryClient();
  const refresh = () => queryClient.invalidateQueries({ queryKey: ["relations"] });
  const [draft, setDraft] = useState({ name: "", category: "child", gender: "any", premium: "" });

  async function addRelation(e: React.FormEvent) {
    e.preventDefault();
    const name = draft.name.trim();
    const amount = parseAmount(draft.premium);
    if (name.length < 2 || name.length > 40)
      return void toast.error("Please enter the relation name.");
    if (amount === null) return void toast.error("Please enter a valid premium amount.");
    try {
      await createRelation({
        name,
        category: draft.category,
        gender: draft.gender,
        annual_premium: amount,
        sort_order: 100 + relations.length,
      });
    } catch (err) {
      return void toast.error(
        err instanceof Error ? friendlyError({ message: err.message }) : "Could not add relation.",
      );
    }
    await logAction("Relation added", null, `${name}: ${formatMoney(amount)} per year`);
    setDraft({ name: "", category: "child", gender: "any", premium: "" });
    toast.success("Relation added");
    await refresh();
  }

  return (
    <>
      <PageHeader
        title="Premium settings"
        description={`Yearly premium per person for each relation. New approvals use these rates, pro-rated per day for the policy year ${formatDate(settings.policy_start)} to ${formatDate(settings.policy_end)}. Already approved members keep the rate they were approved with.`}
      />
      <Panel title="Premium per relation">
        <div className="overflow-x-auto">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead className="pl-5">Relation</TableHead>
                <TableHead>Type</TableHead>
                <TableHead>Gender</TableHead>
                <TableHead>Yearly premium (Rs)</TableHead>
                <TableHead>In use on form</TableHead>
                <TableHead className="pr-5 text-right">Actions</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {relations.map((r) => (
                <RelationRow key={r.id} relation={r} onChanged={refresh} />
              ))}
            </TableBody>
          </Table>
        </div>
      </Panel>

      <Panel
        className="mt-6"
        title="Add a relation"
        description="For example Wife, Husband or any relation your insurer covers."
      >
        <form
          onSubmit={addRelation}
          className="grid items-end gap-4 p-5 sm:grid-cols-2 lg:grid-cols-[1.4fr_1fr_1fr_1fr_auto]"
        >
          <Field label="Relation name">
            {(id) => (
              <Input
                id={id}
                value={draft.name}
                maxLength={40}
                onChange={(e) => setDraft({ ...draft, name: e.target.value })}
              />
            )}
          </Field>
          <Field label="Type">
            {(id) => (
              <NativeSelect
                id={id}
                value={draft.category}
                onChange={(e) => setDraft({ ...draft, category: e.target.value })}
              >
                <option value="parent">Parent</option>
                <option value="spouse">Spouse</option>
                <option value="child">Child</option>
              </NativeSelect>
            )}
          </Field>
          <Field label="Gender">
            {(id) => (
              <NativeSelect
                id={id}
                value={draft.gender}
                onChange={(e) => setDraft({ ...draft, gender: e.target.value })}
              >
                <option value="any">Any</option>
                <option value="male">Male only</option>
                <option value="female">Female only</option>
              </NativeSelect>
            )}
          </Field>
          <Field label="Yearly premium (Rs)">
            {(id) => (
              <Input
                id={id}
                inputMode="decimal"
                value={draft.premium}
                onChange={(e) => setDraft({ ...draft, premium: e.target.value })}
              />
            )}
          </Field>
          <Button type="submit">
            <Plus /> Add relation
          </Button>
        </form>
      </Panel>
    </>
  );
}

function RelationRow({
  relation,
  onChanged,
}: {
  relation: Relation;
  onChanged: () => Promise<void>;
}) {
  const [value, setValue] = useState(String(Number(relation.annual_premium)));
  const amount = parseAmount(value);
  const dirty = amount !== Number(relation.annual_premium);

  async function save() {
    if (amount === null) return void toast.error("Please enter a valid premium amount.");
    try {
      await updateRelation(relation.id, { annual_premium: amount });
    } catch (err) {
      return void toast.error(
        err instanceof Error ? friendlyError({ message: err.message }) : "Save failed.",
      );
    }
    await logAction(
      "Premium changed",
      null,
      `${relation.name}: ${formatMoney(Number(relation.annual_premium))} to ${formatMoney(amount)} per year`,
    );
    toast.success(`Premium for ${relation.name} saved`);
    await onChanged();
  }
  async function toggle(active: boolean) {
    try {
      await updateRelation(relation.id, { is_active: active });
    } catch (err) {
      return void toast.error(
        err instanceof Error ? friendlyError({ message: err.message }) : "Update failed.",
      );
    }
    await logAction(active ? "Relation switched on" : "Relation switched off", null, relation.name);
    await onChanged();
  }
  async function remove() {
    try {
      await deleteRelation(relation.id);
    } catch (err) {
      return void toast.error(
        err instanceof Error ? friendlyError({ message: err.message }) : "Delete failed.",
      );
    }
    await logAction("Relation deleted", null, relation.name);
    toast.success("Relation deleted");
    await onChanged();
  }

  return (
    <TableRow>
      <TableCell className="pl-5 font-medium">{relation.name}</TableCell>
      <TableCell>{CATEGORY_LABEL[relation.category] ?? relation.category}</TableCell>
      <TableCell>{GENDER_LABEL[relation.gender] ?? relation.gender}</TableCell>
      <TableCell>
        <div className="flex items-center gap-2">
          <Input
            aria-label={`Yearly premium for ${relation.name}`}
            className="w-36"
            inputMode="decimal"
            value={value}
            onChange={(e) => setValue(e.target.value)}
          />
          <Button
            size="sm"
            disabled={!dirty}
            onClick={() => void save()}
            aria-label={`Save premium for ${relation.name}`}
          >
            <Save /> Save
          </Button>
        </div>
      </TableCell>
      <TableCell>
        <Switch
          aria-label={`${relation.name} in use on form`}
          checked={relation.is_active}
          disabled={relation.category === "self"}
          onCheckedChange={(v) => void toggle(v)}
        />
      </TableCell>
      <TableCell className="pr-5 text-right">
        {relation.category === "self" ? null : (
          <Button
            variant="ghost"
            size="icon"
            aria-label={`Delete ${relation.name}`}
            onClick={() => void remove()}
          >
            <Trash2 />
          </Button>
        )}
      </TableCell>
    </TableRow>
  );
}
