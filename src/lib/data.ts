// Firebase Auth user profiles, HR data queries, and token-gated employee registration forms via Cloud Firestore.
import { queryOptions } from "@tanstack/react-query";
import type { User } from "firebase/auth";
import {
  collection,
  deleteDoc,
  doc,
  getDoc,
  getDocs,
  limit,
  orderBy,
  query,
  setDoc,
  updateDoc,
  where,
} from "firebase/firestore";
import { auth, db, handleFirestoreError, OperationType, waitForAuthReady } from "./firebase";
import {
  impliedMarital,
  normalizeCnic,
  validateFamily,
  type Category,
  type Gender,
  type Marital,
  type MemberInput,
  type RelationDef,
  type RuleSettings,
} from "./insurance-rules";

export const BOOTSTRAP_ADMIN_EMAIL = "2600401@students.au.edu.pk";

export interface UserProfile {
  uid: string;
  email: string;
  full_name: string;
  role: "admin" | "hr" | "none";
  created_at: string;
}

export interface ExportColumn {
  header: string;
  field: string;
}

export interface PortalPoc {
  name: string;
  role: string;
  phone: string;
  email: string;
}

export interface Settings {
  id: number;
  portal_title: string;
  report_title: string;
  policy_start: string;
  policy_end: string;
  child_max_age_male: number;
  child_max_age_female: number;
  child_age_inclusive: boolean;
  max_spouses: number;
  newborn_window_days: number;
  cnic_required_from_age: number;
  require_marriage_certificate: boolean;
  require_birth_certificate: boolean;
  instructions: string;
  contact_name: string;
  contact_phone: string;
  panel_hospital_doc_id?: string | null;
  panel_hospital_doc_name?: string | null;
  insurance_policy_doc_id?: string | null;
  insurance_policy_doc_name?: string | null;
  pocs?: PortalPoc[] | null;
  addition_columns: ExportColumn[];
  deletion_columns: ExportColumn[];
  updated_at: string;
}

export interface Relation {
  id: string;
  name: string;
  category: string;
  gender: string;
  annual_premium: number;
  is_active: boolean;
  sort_order: number;
  created_at: string;
}

export interface Employee {
  id: string;
  employee_code: string;
  full_name: string;
  email: string | null;
  phone: string | null;
  department: string | null;
  designation: string | null;
  date_of_joining: string;
  registration_token: string;
  status: string;
  marital_status: string | null;
  hr_remarks: string | null;
  submitted_at: string | null;
  reviewed_at: string | null;
  reviewed_by: string | null;
  date_of_leaving: string | null;
  archived_at: string | null;
  cleared_at: string | null;
  summary_lives: number | null;
  summary_premium: number | null;
  created_by: string | null;
  created_at: string;
  updated_at: string;
}

export interface Member {
  id: string;
  employee_id: string;
  relation_id: string;
  full_name: string;
  gender: string;
  date_of_birth: string;
  cnic: string | null;
  marital_status: string;
  document_path: string | null;
  document_name: string | null;
  status: string;
  effective_date: string | null;
  approved_at: string | null;
  annual_premium: number | null;
  prorated_premium: number | null;
  deletion_date: string | null;
  deletion_reason: string | null;
  refund_amount: number | null;
  remarks: string | null;
  addition_exported_at: string | null;
  deletion_exported_at: string | null;
  created_at: string;
}

export interface AuditEntry {
  id: string;
  created_at: string;
  actor_id: string | null;
  actor_name: string;
  action: string;
  employee_id: string | null;
  employee_code: string | null;
  employee_name: string | null;
  details: string | null;
}

export type EmployeeWithMembers = Employee & {
  family_members: Member[];
};

export interface PublicFormSettings extends RuleSettings {
  portal_title: string;
  instructions: string;
  contact_name: string;
  contact_phone: string;
  panel_hospital_doc_id?: string | null;
  panel_hospital_doc_name?: string | null;
  insurance_policy_doc_id?: string | null;
  insurance_policy_doc_name?: string | null;
  pocs?: PortalPoc[] | null;
}

export interface RegistrationInvite {
  token: string;
  employee_id: string;
  employee_code: string;
  full_name: string;
  date_of_joining: string;
  status: string;
  marital_status: string | null;
  hr_remarks: string | null;
  settings: PublicFormSettings;
  relations: RelationDef[];
  members: MemberInput[];
  submitted_at: string | null;
  updated_at: string;
}

export type LoadedRegistration =
  | { found: false }
  | {
      found: true;
      employee: {
        full_name: string;
        employee_code: string;
        date_of_joining: string;
        status: string;
        hr_remarks: string | null;
      };
      settings: PublicFormSettings;
      relations: RelationDef[];
      members: MemberInput[];
    };

const DEFAULT_ADDITION_COLUMNS: ExportColumn[] = [
  { header: "Emp Code", field: "employee_code" },
  { header: "Employee Name", field: "employee_name" },
  { header: "Member Name", field: "name" },
  { header: "Relation", field: "relation" },
  { header: "Gender", field: "gender" },
  { header: "Date of Birth", field: "date_of_birth" },
  { header: "CNIC", field: "cnic" },
  { header: "Marital Status", field: "marital_status" },
  { header: "Effective Date", field: "effective_date" },
  { header: "Annual Premium", field: "annual_premium" },
  { header: "Pro-rated Premium", field: "prorated_premium" },
  { header: "Remarks", field: "remarks" },
];

const DEFAULT_DELETION_COLUMNS: ExportColumn[] = [
  { header: "Emp Code", field: "employee_code" },
  { header: "Employee Name", field: "employee_name" },
  { header: "Member Name", field: "name" },
  { header: "Relation", field: "relation" },
  { header: "CNIC", field: "cnic" },
  { header: "Deletion Date", field: "deletion_date" },
  { header: "Deletion Reason", field: "deletion_reason" },
  { header: "Refund Amount", field: "refund_amount" },
];

function buildDefaultSettings(now: string): Settings {
  const year = new Date().getUTCFullYear();
  return {
    id: 1,
    portal_title: "CareCover Medical Insurance Portal",
    report_title: "Employee Medical Insurance Schedule",
    policy_start: `${year}-01-01`,
    policy_end: `${year}-12-31`,
    child_max_age_male: 25,
    child_max_age_female: 25,
    child_age_inclusive: true,
    max_spouses: 1,
    newborn_window_days: 30,
    cnic_required_from_age: 18,
    require_marriage_certificate: true,
    require_birth_certificate: true,
    instructions: [
      "Enter your own details first under Your details, then add each eligible family member.",
      "CNIC is required for everyone aged 18 or above (format xxxxx-xxxxxxx-x).",
      "If you are married, please upload your marriage certificate for your spouse and birth certificate/B-Form for each child.",
      "Check every date of birth and spelling carefully before submitting.",
    ].join("\n"),
    contact_name: "HR Compensation & Benefits",
    contact_phone: "+92-51-0000000",
    panel_hospital_doc_id: null,
    panel_hospital_doc_name: null,
    insurance_policy_doc_id: null,
    insurance_policy_doc_name: null,
    pocs: [],
    addition_columns: DEFAULT_ADDITION_COLUMNS,
    deletion_columns: DEFAULT_DELETION_COLUMNS,
    updated_at: now,
  };
}

function buildDefaultRelations(now: string): Relation[] {
  return [
    {
      id: "rel-self",
      name: "Self",
      category: "self",
      gender: "any",
      annual_premium: 28000,
      is_active: true,
      sort_order: 1,
      created_at: now,
    },
    {
      id: "rel-spouse",
      name: "Spouse",
      category: "spouse",
      gender: "any",
      annual_premium: 28000,
      is_active: true,
      sort_order: 2,
      created_at: now,
    },
    {
      id: "rel-father",
      name: "Father",
      category: "parent",
      gender: "male",
      annual_premium: 42000,
      is_active: true,
      sort_order: 3,
      created_at: now,
    },
    {
      id: "rel-mother",
      name: "Mother",
      category: "parent",
      gender: "female",
      annual_premium: 42000,
      is_active: true,
      sort_order: 4,
      created_at: now,
    },
    {
      id: "rel-son",
      name: "Son",
      category: "child",
      gender: "male",
      annual_premium: 18000,
      is_active: true,
      sort_order: 5,
      created_at: now,
    },
    {
      id: "rel-daughter",
      name: "Daughter",
      category: "child",
      gender: "female",
      annual_premium: 18000,
      is_active: true,
      sort_order: 6,
      created_at: now,
    },
    {
      id: "rel-step-son",
      name: "Step Son",
      category: "child",
      gender: "male",
      annual_premium: 18000,
      is_active: false,
      sort_order: 7,
      created_at: now,
    },
    {
      id: "rel-step-daughter",
      name: "Step Daughter",
      category: "child",
      gender: "female",
      annual_premium: 18000,
      is_active: false,
      sort_order: 8,
      created_at: now,
    },
  ];
}

export async function ensureUserProfile(user: User): Promise<UserProfile> {
  const ref = doc(db, "users", user.uid);
  let snap;
  try {
    snap = await getDoc(ref);
  } catch (error) {
    handleFirestoreError(error, OperationType.GET, `users/${user.uid}`);
  }
  const isBootstrapped =
    Boolean(user.emailVerified) &&
    user.email?.toLowerCase() === BOOTSTRAP_ADMIN_EMAIL.toLowerCase();

  if (snap.exists()) {
    const existing = snap.data() as UserProfile;
    if (isBootstrapped && existing.role !== "admin") {
      try {
        await updateDoc(ref, { role: "admin" });
      } catch (error) {
        handleFirestoreError(error, OperationType.UPDATE, `users/${user.uid}`);
      }
      return { ...existing, role: "admin" };
    }
    return existing;
  }

  const profile: UserProfile = {
    uid: user.uid,
    email: (user.email ?? "").slice(0, 255),
    full_name: (user.displayName || user.email || "User").slice(0, 120),
    role: isBootstrapped ? "admin" : "none",
    created_at: new Date().toISOString(),
  };
  try {
    await setDoc(ref, profile);
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, `users/${user.uid}`);
  }
  return profile;
}

export async function loadCurrentUserProfile(): Promise<UserProfile | null> {
  const user = await waitForAuthReady();
  if (!user) return null;
  return ensureUserProfile(user);
}

export const usersQuery = queryOptions({
  queryKey: ["users"],
  queryFn: async (): Promise<UserProfile[]> => {
    let snap;
    try {
      snap = await getDocs(collection(db, "users"));
    } catch (error) {
      handleFirestoreError(error, OperationType.LIST, "users");
    }
    return snap.docs
      .map((d) => d.data() as UserProfile)
      .sort((a, b) => b.created_at.localeCompare(a.created_at));
  },
});

export function parseColumns(value: unknown): ExportColumn[] {
  if (!Array.isArray(value)) return [];
  const out: ExportColumn[] = [];
  for (const item of value) {
    if (item && typeof item === "object") {
      const rec = item as Record<string, unknown>;
      const header = rec["header"];
      const field = rec["field"];
      if (typeof header === "string" && typeof field === "string") out.push({ header, field });
    }
  }
  return out;
}

export function parsePocs(value: unknown): PortalPoc[] {
  if (!Array.isArray(value)) return [];
  const out: PortalPoc[] = [];
  for (const item of value) {
    if (item && typeof item === "object") {
      const rec = item as Record<string, unknown>;
      const name = typeof rec["name"] === "string" ? rec["name"] : "";
      const role = typeof rec["role"] === "string" ? rec["role"] : "";
      const phone = typeof rec["phone"] === "string" ? rec["phone"] : "";
      const email = typeof rec["email"] === "string" ? rec["email"] : "";
      if (name || role || phone || email) {
        out.push({ name, role, phone, email });
      }
    }
  }
  return out;
}

export function toRelationDefs(relations: Relation[]): RelationDef[] {
  return relations.map((r) => ({
    id: r.id,
    name: r.name,
    category: r.category as Category,
    gender: r.gender as Gender | "any",
  }));
}

export function toRuleSettings(s: Settings): RuleSettings {
  return s;
}

export function toPublicSettingsSnapshot(s: Settings): PublicFormSettings {
  return {
    portal_title: s.portal_title,
    instructions: s.instructions,
    contact_name: s.contact_name,
    contact_phone: s.contact_phone,
    panel_hospital_doc_id: s.panel_hospital_doc_id ?? null,
    panel_hospital_doc_name: s.panel_hospital_doc_name ?? null,
    insurance_policy_doc_id: s.insurance_policy_doc_id ?? null,
    insurance_policy_doc_name: s.insurance_policy_doc_name ?? null,
    pocs: parsePocs(s.pocs),
    child_max_age_male: s.child_max_age_male,
    child_max_age_female: s.child_max_age_female,
    child_age_inclusive: s.child_age_inclusive,
    max_spouses: s.max_spouses,
    newborn_window_days: s.newborn_window_days,
    cnic_required_from_age: s.cnic_required_from_age,
    require_marriage_certificate: s.require_marriage_certificate,
    require_birth_certificate: s.require_birth_certificate,
  };
}

export function generateRegistrationToken(): string {
  const bytes = new Uint8Array(24);
  crypto.getRandomValues(bytes);
  return Array.from(bytes, (b) => b.toString(16).padStart(2, "0")).join("");
}

export async function ensureSettings(): Promise<Settings> {
  const ref = doc(db, "settings", "1");
  let snap;
  try {
    snap = await getDoc(ref);
  } catch (error) {
    handleFirestoreError(error, OperationType.GET, "settings/1");
  }
  if (snap.exists()) return snap.data() as Settings;
  const now = new Date().toISOString();
  const defaults = buildDefaultSettings(now);
  try {
    await setDoc(ref, defaults);
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, "settings/1");
  }
  return defaults;
}

export async function ensureRelations(): Promise<Relation[]> {
  let snap;
  try {
    snap = await getDocs(collection(db, "relations"));
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, "relations");
  }
  if (snap.empty) {
    const defaults = buildDefaultRelations(new Date().toISOString());
    for (const rel of defaults) {
      try {
        await setDoc(doc(db, "relations", rel.id), rel);
      } catch (error) {
        handleFirestoreError(error, OperationType.CREATE, `relations/${rel.id}`);
      }
    }
    return defaults;
  }
  return snap.docs
    .map((d) => d.data() as Relation)
    .sort((a, b) => a.sort_order - b.sort_order || a.name.localeCompare(b.name));
}

function sortMembers(list: Member[]): Member[] {
  return [...list].sort((a, b) => a.created_at.localeCompare(b.created_at));
}

function memberToInput(m: Member): MemberInput {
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

/** Syncs any submitted public registration docs into employees + family_members + audit_log. */
async function syncSubmittedRegistrations(targetEmployeeId?: string): Promise<void> {
  let regSnap;
  try {
    regSnap = await getDocs(
      query(collection(db, "registrations"), where("status", "==", "submitted")),
    );
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, "registrations");
  }
  const regs = regSnap.docs
    .map((d) => d.data() as RegistrationInvite)
    .filter(
      (r) => (!targetEmployeeId || r.employee_id === targetEmployeeId) && r.members.length > 0,
    );
  if (regs.length === 0) return;

  const relations = await ensureRelations();
  const relById = new Map(relations.map((r) => [r.id, r]));

  for (const reg of regs) {
    const empRef = doc(db, "employees", reg.employee_id);
    let empSnap;
    try {
      empSnap = await getDoc(empRef);
    } catch (error) {
      handleFirestoreError(error, OperationType.GET, `employees/${reg.employee_id}`);
    }
    if (!empSnap.exists()) continue;
    const emp = empSnap.data() as Employee;
    if (emp.status !== "invited" && emp.status !== "returned") continue;

    let existingMemSnap;
    try {
      existingMemSnap = await getDocs(
        query(collection(db, "family_members"), where("employee_id", "==", emp.id)),
      );
    } catch (error) {
      handleFirestoreError(error, OperationType.LIST, "family_members");
    }
    for (const d of existingMemSnap.docs) {
      const m = d.data() as Member;
      if (m.status === "pending") {
        try {
          await deleteDoc(doc(db, "family_members", m.id));
        } catch (error) {
          handleFirestoreError(error, OperationType.DELETE, `family_members/${m.id}`);
        }
      }
    }

    const now = new Date().toISOString();
    for (const input of reg.members) {
      const rel = relById.get(input.relation_id);
      const marital =
        (rel ? impliedMarital(rel.category as Category) : null) ??
        (input.marital_status === "married" ? "married" : "single");
      const memberId = crypto.randomUUID();
      const memberDoc: Member = {
        id: memberId,
        employee_id: emp.id,
        relation_id: input.relation_id,
        full_name: input.full_name.trim().slice(0, 120),
        gender: input.gender === "female" ? "female" : "male",
        date_of_birth: input.date_of_birth,
        cnic: normalizeCnic(input.cnic),
        marital_status: marital,
        document_path: input.document_path ?? null,
        document_name: input.document_name ?? null,
        status: "pending",
        effective_date: null,
        approved_at: null,
        annual_premium: null,
        prorated_premium: null,
        deletion_date: null,
        deletion_reason: null,
        refund_amount: null,
        remarks: null,
        addition_exported_at: null,
        deletion_exported_at: null,
        created_at: now,
      };
      try {
        await setDoc(doc(db, "family_members", memberId), memberDoc);
      } catch (error) {
        handleFirestoreError(error, OperationType.CREATE, `family_members/${memberId}`);
      }
    }

    try {
      await updateDoc(empRef, {
        status: "submitted",
        marital_status: reg.marital_status ?? null,
        submitted_at: reg.submitted_at ?? now,
        hr_remarks: null,
        archived_at: null,
        updated_at: now,
      });
      await updateDoc(doc(db, "registrations", reg.token), {
        members: [],
        updated_at: now,
      });
    } catch (error) {
      handleFirestoreError(error, OperationType.UPDATE, `employees/${emp.id}`);
    }

    await logAction(
      "Registration submitted",
      emp,
      `${reg.members.length} family member(s) submitted by employee`,
      emp.full_name,
    );
  }
}

export const settingsQuery = queryOptions({
  queryKey: ["settings"],
  queryFn: ensureSettings,
});

export const relationsQuery = queryOptions({
  queryKey: ["relations"],
  queryFn: ensureRelations,
});

export const employeesQuery = queryOptions({
  queryKey: ["employees"],
  queryFn: async (): Promise<EmployeeWithMembers[]> => {
    await syncSubmittedRegistrations();
    let empSnap;
    let memSnap;
    try {
      [empSnap, memSnap] = await Promise.all([
        getDocs(collection(db, "employees")),
        getDocs(collection(db, "family_members")),
      ]);
    } catch (error) {
      handleFirestoreError(error, OperationType.LIST, "employees");
    }
    const membersByEmp = new Map<string, Member[]>();
    for (const d of memSnap.docs) {
      const m = d.data() as Member;
      const list = membersByEmp.get(m.employee_id) ?? [];
      list.push(m);
      membersByEmp.set(m.employee_id, list);
    }
    return empSnap.docs
      .map((d) => {
        const emp = d.data() as Employee;
        return {
          ...emp,
          family_members: sortMembers(membersByEmp.get(emp.id) ?? []),
        };
      })
      .sort((a, b) => b.created_at.localeCompare(a.created_at));
  },
});

export const employeeQuery = (id: string) =>
  queryOptions({
    queryKey: ["employees", id],
    queryFn: async (): Promise<EmployeeWithMembers | null> => {
      await syncSubmittedRegistrations(id);
      let empSnap;
      let memSnap;
      try {
        [empSnap, memSnap] = await Promise.all([
          getDoc(doc(db, "employees", id)),
          getDocs(query(collection(db, "family_members"), where("employee_id", "==", id))),
        ]);
      } catch (error) {
        handleFirestoreError(error, OperationType.GET, `employees/${id}`);
      }
      if (!empSnap.exists()) return null;
      const emp = empSnap.data() as Employee;
      const members = sortMembers(memSnap.docs.map((d) => d.data() as Member));
      return { ...emp, family_members: members };
    },
  });

export const auditQuery = (employeeId?: string) =>
  queryOptions({
    queryKey: ["audit", employeeId ?? "all"],
    queryFn: async (): Promise<AuditEntry[]> => {
      try {
        if (employeeId) {
          const snap = await getDocs(
            query(collection(db, "audit_log"), where("employee_id", "==", employeeId)),
          );
          return snap.docs
            .map((d) => d.data() as AuditEntry)
            .sort((a, b) => b.created_at.localeCompare(a.created_at))
            .slice(0, 500);
        }
        const snap = await getDocs(
          query(collection(db, "audit_log"), orderBy("created_at", "desc"), limit(500)),
        );
        return snap.docs.map((d) => d.data() as AuditEntry);
      } catch (error) {
        handleFirestoreError(error, OperationType.LIST, "audit_log");
      }
    },
  });

export async function logAction(
  action: string,
  employee?: Pick<Employee, "id" | "employee_code" | "full_name"> | null,
  details?: string,
  actorNameOverride?: string,
) {
  const user = auth.currentUser;
  const actorName = actorNameOverride ?? user?.displayName ?? user?.email ?? "Staff";
  const id = crypto.randomUUID();
  const entry: AuditEntry = {
    id,
    created_at: new Date().toISOString(),
    actor_id: user?.uid ?? null,
    actor_name: actorName.slice(0, 120),
    action: action.slice(0, 120),
    employee_id: employee?.id ?? null,
    employee_code: employee?.employee_code ?? null,
    employee_name: employee?.full_name ?? null,
    details: details ? details.slice(0, 500) : null,
  };
  try {
    await setDoc(doc(db, "audit_log", id), entry);
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, `audit_log/${id}`);
  }
}

export async function loadRegistrationByToken(token: string): Promise<LoadedRegistration> {
  if (!/^[a-f0-9]{48}$/.test(token)) return { found: false };
  let snap;
  try {
    snap = await getDoc(doc(db, "registrations", token));
  } catch (error) {
    handleFirestoreError(error, OperationType.GET, `registrations/${token}`);
  }
  if (!snap.exists()) return { found: false };
  const reg = snap.data() as RegistrationInvite;
  return {
    found: true,
    employee: {
      full_name: reg.full_name,
      employee_code: reg.employee_code,
      date_of_joining: reg.date_of_joining,
      status: reg.status,
      hr_remarks: reg.hr_remarks,
    },
    settings: reg.settings,
    relations: reg.relations,
    members: reg.members,
  };
}

function readFileAsDataUrl(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === "string") resolve(reader.result);
      else reject(new Error("Could not read file"));
    };
    reader.onerror = () => reject(new Error("Could not read file"));
    reader.readAsDataURL(file);
  });
}

export async function uploadRegistrationCert(
  token: string,
  file: File,
): Promise<{ path: string; name: string }> {
  if (!/^[a-f0-9]{48}$/.test(token)) throw new Error("Invalid registration link.");
  if (file.size > 500 * 1024) {
    throw new Error("The file is larger than 500 KB. Please choose a smaller or compressed file.");
  }
  let snap;
  try {
    snap = await getDoc(doc(db, "registrations", token));
  } catch (error) {
    handleFirestoreError(error, OperationType.GET, `registrations/${token}`);
  }
  if (!snap.exists()) throw new Error("This registration link is not valid.");
  const reg = snap.data() as RegistrationInvite;
  if (reg.status !== "invited" && reg.status !== "returned") {
    throw new Error("This registration has already been submitted.");
  }
  const dataUrl = await readFileAsDataUrl(file);
  if (dataUrl.length > 750_000) {
    throw new Error(
      "The encoded file exceeds the maximum allowed size. Please use a smaller file.",
    );
  }
  const uploadId = crypto.randomUUID();
  const payload = {
    id: uploadId,
    token,
    employee_id: reg.employee_id,
    file_name: file.name.slice(0, 200),
    content_type: (file.type || "application/octet-stream").slice(0, 120),
    data_url: dataUrl,
    created_at: new Date().toISOString(),
  };
  try {
    await setDoc(doc(db, "registration_uploads", uploadId), payload);
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, `registration_uploads/${uploadId}`);
  }
  return { path: uploadId, name: payload.file_name };
}

export async function submitRegistrationForm(
  token: string,
  members: MemberInput[],
): Promise<{ ok: true } | { ok: false; errors: string[] }> {
  if (!/^[a-f0-9]{48}$/.test(token)) return { ok: false, errors: ["Invalid registration link."] };
  const ref = doc(db, "registrations", token);
  let snap;
  try {
    snap = await getDoc(ref);
  } catch (error) {
    handleFirestoreError(error, OperationType.GET, `registrations/${token}`);
  }
  if (!snap.exists()) return { ok: false, errors: ["This registration link was not found."] };
  const reg = snap.data() as RegistrationInvite;
  if (reg.status !== "invited" && reg.status !== "returned") {
    return {
      ok: false,
      errors: ["This registration has already been submitted."],
    };
  }

  const today = new Date(Date.now() + 5 * 3_600_000).toISOString().slice(0, 10);
  const check = validateFamily({
    members,
    relations: reg.relations,
    settings: reg.settings,
    today,
    dateOfJoining: reg.date_of_joining,
    enforceDocuments: true,
  });
  if (!check.ok) {
    const list = [...check.general];
    for (const m of members) {
      for (const msg of check.memberErrors[m.key] ?? []) {
        list.push(`${m.full_name.trim() || "Family member"}: ${msg}`);
      }
    }
    return { ok: false, errors: list };
  }

  const selfRel = reg.relations.find((r) => r.category === "self");
  const selfMember = members.find((m) => m.relation_id === selfRel?.id);
  const marital =
    selfMember?.marital_status === "married" || selfMember?.marital_status === "single"
      ? selfMember.marital_status
      : null;

  const normalizedMembers: MemberInput[] = members.map((m) => {
    const rel = reg.relations.find((r) => r.id === m.relation_id);
    const implied = rel ? impliedMarital(rel.category) : null;
    return {
      key: m.key,
      relation_id: m.relation_id,
      full_name: m.full_name.trim(),
      gender: m.gender,
      date_of_birth: m.date_of_birth,
      cnic: normalizeCnic(m.cnic) ?? "",
      marital_status: implied ?? m.marital_status,
      document_path: m.document_path ?? null,
      document_name: m.document_name ?? null,
    };
  });

  const now = new Date().toISOString();
  try {
    await updateDoc(ref, {
      members: normalizedMembers,
      status: "submitted",
      marital_status: marital,
      submitted_at: now,
      updated_at: now,
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, `registrations/${token}`);
  }
  return { ok: true };
}

export async function getDocumentDataUrl(
  uploadId: string,
): Promise<{ dataUrl: string; fileName: string; contentType: string } | null> {
  if (!uploadId) return null;
  let snap;
  try {
    snap = await getDoc(doc(db, "registration_uploads", uploadId));
  } catch (error) {
    handleFirestoreError(error, OperationType.GET, `registration_uploads/${uploadId}`);
  }
  if (!snap.exists()) return null;
  const data = snap.data() as { data_url: string; file_name: string; content_type: string };
  return { dataUrl: data.data_url, fileName: data.file_name, contentType: data.content_type };
}

export async function uploadPortalDocument(
  kind: "panel_hospital" | "insurance_policy",
  file: File,
): Promise<{ id: string; name: string }> {
  if (file.size > 500 * 1024) {
    throw new Error("The file is larger than 500 KB. Please choose a smaller or compressed file.");
  }
  const dataUrl = await readFileAsDataUrl(file);
  if (dataUrl.length > 750_000) {
    throw new Error(
      "The encoded file exceeds the maximum allowed size. Please use a smaller file.",
    );
  }
  const docId = `${kind === "panel_hospital" ? "panel" : "policy"}-${crypto.randomUUID()}`;
  const payload = {
    id: docId,
    kind,
    file_name: file.name.slice(0, 200),
    content_type: (file.type || "application/octet-stream").slice(0, 120),
    data_url: dataUrl,
    updated_at: new Date().toISOString(),
  };
  try {
    await setDoc(doc(db, "portal_documents", docId), payload);
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, `portal_documents/${docId}`);
  }
  return { id: docId, name: payload.file_name };
}

export async function deletePortalDocument(docId: string): Promise<void> {
  if (!docId) return;
  try {
    await deleteDoc(doc(db, "portal_documents", docId));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, `portal_documents/${docId}`);
  }
}

export async function getPortalDocumentDataUrl(
  docId: string,
): Promise<{ dataUrl: string; fileName: string; contentType: string } | null> {
  if (!docId) return null;
  let snap;
  try {
    snap = await getDoc(doc(db, "portal_documents", docId));
  } catch (error) {
    handleFirestoreError(error, OperationType.GET, `portal_documents/${docId}`);
  }
  if (!snap.exists()) return null;
  const data = snap.data() as { data_url: string; file_name: string; content_type: string };
  return { dataUrl: data.data_url, fileName: data.file_name, contentType: data.content_type };
}

export async function syncOpenRegistrations(settings?: Settings, relations?: Relation[]) {
  const [s, rels, regSnap] = await Promise.all([
    settings ? Promise.resolve(settings) : ensureSettings(),
    relations ? Promise.resolve(relations) : ensureRelations(),
    getDocs(collection(db, "registrations")).catch((error) =>
      handleFirestoreError(error, OperationType.LIST, "registrations"),
    ),
  ]);
  const activeDefs = toRelationDefs(rels.filter((r) => r.is_active));
  const settingsSnapshot = toPublicSettingsSnapshot(s);
  const now = new Date().toISOString();
  for (const d of regSnap.docs) {
    const reg = d.data() as RegistrationInvite;
    if (reg.status === "invited" || reg.status === "returned") {
      try {
        await updateDoc(doc(db, "registrations", reg.token), {
          settings: settingsSnapshot,
          relations: activeDefs,
          updated_at: now,
        });
      } catch (error) {
        handleFirestoreError(error, OperationType.UPDATE, `registrations/${reg.token}`);
      }
    }
  }
}

export function memberInputFromMember(m: Member): MemberInput {
  return memberToInput(m);
}

export function formatDate(iso: string | null | undefined): string {
  if (!iso) return "—";
  const d = new Date(iso.length === 10 ? `${iso}T00:00:00Z` : iso);
  if (Number.isNaN(d.getTime())) return "—";
  return d.toLocaleDateString("en-GB", {
    day: "2-digit",
    month: "short",
    year: "numeric",
    timeZone: iso.length === 10 ? "UTC" : "Asia/Karachi",
  });
}

export function formatDateTime(iso: string): string {
  return new Date(iso).toLocaleString("en-GB", {
    day: "2-digit",
    month: "short",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
    timeZone: "Asia/Karachi",
  });
}

export function formatMoney(n: number | null | undefined): string {
  return `Rs ${Math.round(Number(n ?? 0)).toLocaleString("en-PK")}`;
}

export const STATUS_LABEL: Record<string, string> = {
  invited: "Link sent",
  submitted: "Awaiting review",
  returned: "Returned for correction",
  approved: "Approved",
  rejected: "Rejected",
  left: "Left",
};
