// Eligibility and premium rules shared by the employee form, the server check and the HR screens.
export type Category = "self" | "parent" | "spouse" | "child";
export type Gender = "male" | "female";
export type Marital = "single" | "married";

export interface RelationDef {
  id: string;
  name: string;
  category: Category;
  gender: Gender | "any";
}

export interface RuleSettings {
  child_max_age_male: number;
  child_max_age_female: number;
  child_age_inclusive: boolean;
  max_spouses: number;
  newborn_window_days: number;
  cnic_required_from_age: number;
  require_marriage_certificate: boolean;
  require_birth_certificate: boolean;
}

export interface MemberInput {
  key: string;
  relation_id: string;
  full_name: string;
  gender: Gender | "";
  date_of_birth: string;
  cnic: string;
  marital_status: Marital | "";
  document_path: string | null;
  document_name?: string | null;
}

export interface ValidationResult {
  ok: boolean;
  memberErrors: Record<string, string[]>;
  general: string[];
  warnings: string[];
}

const DAY = 86_400_000;

export function isIsoDate(value: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const d = new Date(`${value}T00:00:00Z`);
  return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === value;
}

function toTime(iso: string): number {
  return new Date(`${iso}T00:00:00Z`).getTime();
}

/** Whole days from a to b (b - a). */
export function daysBetween(a: string, b: string): number {
  return Math.round((toTime(b) - toTime(a)) / DAY);
}

/** Completed years of age on a given day. */
export function ageOn(dob: string, on: string): number {
  const [by = 0, bm = 0, bd = 0] = dob.split("-").map(Number);
  const [oy = 0, om = 0, od = 0] = on.split("-").map(Number);
  let age = oy - by;
  if (om < bm || (om === bm && od < bd)) age -= 1;
  return age;
}

/** Today's date in Pakistan (UTC+5) as yyyy-mm-dd. */
export function todayIso(now: Date = new Date()): string {
  return new Date(now.getTime() + 5 * 3_600_000).toISOString().slice(0, 10);
}

/** Returns the CNIC as xxxxx-xxxxxxx-x, or null when it is not 13 digits. */
export function normalizeCnic(value: string): string | null {
  const digits = value.replace(/\D/g, "");
  if (digits.length !== 13) return null;
  return `${digits.slice(0, 5)}-${digits.slice(5, 12)}-${digits.slice(12)}`;
}

/** Formats partial input as the user types. */
export function formatCnicInput(value: string): string {
  const d = value.replace(/\D/g, "").slice(0, 13);
  if (d.length <= 5) return d;
  if (d.length <= 12) return `${d.slice(0, 5)}-${d.slice(5)}`;
  return `${d.slice(0, 5)}-${d.slice(5, 12)}-${d.slice(12)}`;
}

export function childMaxAge(gender: Gender, s: RuleSettings): number {
  return gender === "male" ? s.child_max_age_male : s.child_max_age_female;
}

export function childWithinAge(age: number, gender: Gender, s: RuleSettings): boolean {
  const max = childMaxAge(gender, s);
  return s.child_age_inclusive ? age <= max : age < max;
}

/** Marital status is asked for the employee and for children; parents and spouses are married. */
export function impliedMarital(category: Category): Marital | null {
  return category === "parent" || category === "spouse" ? "married" : null;
}

export function validateFamily(input: {
  members: MemberInput[];
  relations: RelationDef[];
  settings: RuleSettings;
  today: string;
  dateOfJoining?: string | null;
  enforceDocuments: boolean;
}): ValidationResult {
  const { members, relations, settings, today, enforceDocuments } = input;
  const rel = new Map(relations.map((r) => [r.id, r]));
  const memberErrors: Record<string, string[]> = {};
  const general: string[] = [];
  const warnings: string[] = [];
  const add = (key: string, message: string) => {
    (memberErrors[key] ??= []).push(message);
  };

  const selfs = members.filter((m) => rel.get(m.relation_id)?.category === "self");
  if (selfs.length === 0) general.push("The employee's own details are missing.");
  if (selfs.length > 1) general.push("Only one member can be the employee (Self).");
  const self = selfs[0];
  const selfDobOk = self ? isIsoDate(self.date_of_birth) : false;

  const cnicSeen = new Map<string, string>();
  const perRelation = new Map<string, number>();
  let spouses = 0;

  for (const m of members) {
    const r = rel.get(m.relation_id);
    const label = m.full_name.trim() || "This member";
    if (!r) {
      add(m.key, "Please select the relation.");
      continue;
    }
    perRelation.set(r.id, (perRelation.get(r.id) ?? 0) + 1);

    const name = m.full_name.trim();
    if (name.length < 2) add(m.key, "Name is required.");
    else if (name.length > 100) add(m.key, "Name must be less than 100 characters.");

    if (m.gender !== "male" && m.gender !== "female") add(m.key, "Gender is required.");
    else if (r.gender !== "any" && m.gender !== r.gender)
      add(m.key, `${r.name} must be ${r.gender}.`);

    let age: number | null = null;
    if (!m.date_of_birth) add(m.key, "Date of birth is required.");
    else if (!isIsoDate(m.date_of_birth)) add(m.key, "Date of birth is not a valid date.");
    else if (m.date_of_birth > today) add(m.key, "Date of birth cannot be in the future.");
    else age = ageOn(m.date_of_birth, today);

    const cnicRaw = m.cnic.trim();
    const cnic = cnicRaw ? normalizeCnic(cnicRaw) : null;
    if (cnicRaw && !cnic) add(m.key, "CNIC must be 13 digits (xxxxx-xxxxxxx-x).");
    if (!cnicRaw && (age === null || age >= settings.cnic_required_from_age))
      add(m.key, "CNIC is required.");
    if (cnic) {
      const other = cnicSeen.get(cnic);
      if (other !== undefined) add(m.key, `CNIC ${cnic} is already used for ${other}.`);
      else cnicSeen.set(cnic, label);
    }

    const marital = impliedMarital(r.category) ?? m.marital_status;
    if (marital !== "single" && marital !== "married") add(m.key, "Marital status is required.");

    if (r.category === "self" && age !== null && age < 18)
      add(m.key, "The employee must be at least 18 years old.");

    if (r.category === "parent" && self && selfDobOk && age !== null) {
      if (m.date_of_birth >= self.date_of_birth)
        add(m.key, `${r.name} must be older than the employee.`);
    }

    if (r.category === "spouse") {
      spouses += 1;
      if (self && self.marital_status === "single")
        add(m.key, "A spouse cannot be added when the employee is single.");
      if (self && self.gender && m.gender && self.gender === m.gender)
        add(m.key, "Spouse gender must be different from the employee's.");
      if (enforceDocuments && settings.require_marriage_certificate && !m.document_path)
        add(m.key, "Marriage certificate is required.");
    }

    if (r.category === "child") {
      if (self && self.marital_status === "single")
        add(m.key, "Children cannot be added when the employee is single.");
      if (marital === "married") add(m.key, "Married children are not eligible for coverage.");
      if (age !== null && (m.gender === "male" || m.gender === "female")) {
        if (!childWithinAge(age, m.gender, settings))
          add(
            m.key,
            `${label} is ${age} years old; children are covered up to ${childMaxAge(m.gender, settings)} years.`,
          );
      }
      if (self && selfDobOk && age !== null && m.date_of_birth <= self.date_of_birth)
        add(m.key, "A child must be younger than the employee.");
      if (enforceDocuments && settings.require_birth_certificate && !m.document_path)
        add(m.key, "Birth certificate is required.");
      if (
        age !== null &&
        input.dateOfJoining &&
        m.date_of_birth > input.dateOfJoining &&
        daysBetween(m.date_of_birth, today) > settings.newborn_window_days
      )
        warnings.push(
          `${label} was born after the joining date and is being registered more than ${settings.newborn_window_days} days after birth.`,
        );
    }
  }

  for (const r of relations) {
    if (r.category === "parent" && (perRelation.get(r.id) ?? 0) > 1)
      general.push(`Only one ${r.name} can be added.`);
  }
  if (spouses > settings.max_spouses)
    general.push(`No more than ${settings.max_spouses} spouse(s) can be added.`);

  const ok = general.length === 0 && Object.keys(memberErrors).length === 0;
  return { ok, memberErrors, general, warnings };
}

function round2(n: number): number {
  return Math.round(n * 100) / 100;
}

/** Per-life premium for the part of the policy year from the effective date, counted daily. */
export function proratedPremium(
  annual: number,
  effective: string,
  policyStart: string,
  policyEnd: string,
): number {
  const total = daysBetween(policyStart, policyEnd) + 1;
  if (total <= 0 || effective > policyEnd) return 0;
  const start = effective < policyStart ? policyStart : effective;
  return round2((annual * (daysBetween(start, policyEnd) + 1)) / total);
}

/** Refund for the days after the deletion date until the policy ends, counted daily. */
export function deletionRefund(
  annual: number,
  effective: string,
  deletionDate: string,
  policyStart: string,
  policyEnd: string,
): number {
  const total = daysBetween(policyStart, policyEnd) + 1;
  if (total <= 0 || effective > policyEnd || deletionDate >= policyEnd) return 0;
  const start = effective < policyStart ? policyStart : effective;
  const paidDays = daysBetween(start, policyEnd) + 1;
  const unusedDays = Math.min(paidDays, daysBetween(deletionDate, policyEnd));
  return round2((annual * Math.max(0, unusedDays)) / total);
}
