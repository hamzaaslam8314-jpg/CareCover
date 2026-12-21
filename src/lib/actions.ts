// Authenticated HR mutations backed by Firebase Firestore; each coverage change records an audit entry.
import {
  collection,
  deleteDoc,
  doc,
  getDocs,
  limit,
  query,
  setDoc,
  updateDoc,
  where,
} from "firebase/firestore";
import {
  ensureRelations,
  ensureSettings,
  generateRegistrationToken,
  logAction,
  memberInputFromMember,
  syncOpenRegistrations,
  toPublicSettingsSnapshot,
  toRelationDefs,
  type Employee,
  type EmployeeWithMembers,
  type Member,
  type RegistrationInvite,
  type Relation,
  type Settings,
  type UserProfile,
} from "./data";
import { auth, db, handleFirestoreError, OperationType } from "./firebase";
import { deletionRefund, normalizeCnic, proratedPremium } from "./insurance-rules";

export function premiumFor(relation: Relation | undefined, effective: string, settings: Settings) {
  const annual = Number(relation?.annual_premium ?? 0);
  return {
    annual,
    prorated: proratedPremium(annual, effective, settings.policy_start, settings.policy_end),
  };
}

async function assertUniqueCnic(cnic: string | null, excludeMemberId?: string): Promise<void> {
  if (!cnic) return;
  let snap;
  try {
    snap = await getDocs(query(collection(db, "family_members"), where("cnic", "==", cnic)));
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, "family_members");
  }
  const conflict = snap.docs.find((d) => {
    const m = d.data() as Member;
    return m.id !== excludeMemberId && m.status !== "rejected";
  });
  if (conflict) {
    throw new Error("This CNIC is already registered under another person.");
  }
}

export async function createEmployee(input: {
  employee_code: string;
  full_name: string;
  date_of_joining: string;
  email: string | null;
  phone: string | null;
  department: string | null;
  designation: string | null;
}): Promise<Employee> {
  let codeSnap;
  try {
    codeSnap = await getDocs(
      query(
        collection(db, "employees"),
        where("employee_code", "==", input.employee_code),
        limit(1),
      ),
    );
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, "employees");
  }
  if (!codeSnap.empty) {
    throw new Error("This HR ID already exists.");
  }

  const [settings, relations] = await Promise.all([ensureSettings(), ensureRelations()]);
  const now = new Date().toISOString();
  const id = crypto.randomUUID();
  const token = generateRegistrationToken();
  const employee: Employee = {
    id,
    employee_code: input.employee_code,
    full_name: input.full_name,
    email: input.email,
    phone: input.phone,
    department: input.department,
    designation: input.designation,
    date_of_joining: input.date_of_joining,
    registration_token: token,
    status: "invited",
    marital_status: null,
    hr_remarks: null,
    submitted_at: null,
    reviewed_at: null,
    reviewed_by: null,
    date_of_leaving: null,
    archived_at: null,
    cleared_at: null,
    summary_lives: null,
    summary_premium: null,
    created_by: auth.currentUser?.uid ?? null,
    created_at: now,
    updated_at: now,
  };

  try {
    await setDoc(doc(db, "employees", id), employee);
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, `employees/${id}`);
  }

  const invite: RegistrationInvite = {
    token,
    employee_id: id,
    employee_code: employee.employee_code,
    full_name: employee.full_name,
    date_of_joining: employee.date_of_joining,
    status: "invited",
    marital_status: null,
    hr_remarks: null,
    settings: toPublicSettingsSnapshot(settings),
    relations: toRelationDefs(relations.filter((r) => r.is_active)),
    members: [],
    submitted_at: null,
    updated_at: now,
  };

  try {
    await setDoc(doc(db, "registrations", token), invite);
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, `registrations/${token}`);
  }

  await logAction("Employee created", employee, `Joining date ${employee.date_of_joining}`);
  return employee;
}

export async function updateFamilyMember(
  memberId: string,
  fields: {
    relation_id: string;
    full_name: string;
    gender: string;
    date_of_birth: string;
    cnic: string | null;
    marital_status: string;
    remarks: string | null;
  },
  employeeId: string,
): Promise<void> {
  await assertUniqueCnic(normalizeCnic(fields.cnic ?? ""), memberId);
  try {
    await updateDoc(doc(db, "family_members", memberId), fields);
    await updateDoc(doc(db, "employees", employeeId), {
      archived_at: null,
      updated_at: new Date().toISOString(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, `family_members/${memberId}`);
  }
}

export async function addFamilyMember(
  employee: Employee,
  fields: {
    relation_id: string;
    full_name: string;
    gender: string;
    date_of_birth: string;
    cnic: string | null;
    marital_status: string;
    remarks: string | null;
  },
  effectiveDate: string,
  relation: Relation | undefined,
  settings: Settings,
): Promise<void> {
  await assertUniqueCnic(normalizeCnic(fields.cnic ?? ""));
  const now = new Date().toISOString();
  const id = crypto.randomUUID();
  const isApproved = employee.status === "approved";
  const p = isApproved ? premiumFor(relation, effectiveDate, settings) : null;
  const member: Member = {
    id,
    employee_id: employee.id,
    relation_id: fields.relation_id,
    full_name: fields.full_name,
    gender: fields.gender,
    date_of_birth: fields.date_of_birth,
    cnic: fields.cnic,
    marital_status: fields.marital_status,
    document_path: null,
    document_name: null,
    status: isApproved ? "active" : "pending",
    effective_date: isApproved ? effectiveDate : null,
    approved_at: isApproved ? now : null,
    annual_premium: p ? p.annual : null,
    prorated_premium: p ? p.prorated : null,
    deletion_date: null,
    deletion_reason: null,
    refund_amount: null,
    remarks: fields.remarks,
    addition_exported_at: null,
    deletion_exported_at: null,
    created_at: now,
  };
  try {
    await setDoc(doc(db, "family_members", id), member);
    await updateDoc(doc(db, "employees", employee.id), {
      archived_at: null,
      updated_at: now,
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, `family_members/${id}`);
  }
}

export async function updateEmployeeMaritalStatus(
  employeeId: string,
  maritalStatus: string,
): Promise<void> {
  try {
    await updateDoc(doc(db, "employees", employeeId), {
      marital_status: maritalStatus,
      updated_at: new Date().toISOString(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, `employees/${employeeId}`);
  }
}

export async function approveEmployeeRegistration(
  emp: EmployeeWithMembers,
  pending: Member[],
  relById: Map<string, Relation>,
  settings: Settings,
): Promise<void> {
  for (const m of pending) {
    await assertUniqueCnic(m.cnic, m.id);
  }
  const now = new Date().toISOString();
  const reviewer = auth.currentUser?.uid ?? null;
  for (const m of pending) {
    const p = premiumFor(relById.get(m.relation_id), emp.date_of_joining, settings);
    try {
      await updateDoc(doc(db, "family_members", m.id), {
        status: "active",
        effective_date: emp.date_of_joining,
        approved_at: now,
        annual_premium: p.annual,
        prorated_premium: p.prorated,
      });
    } catch (error) {
      handleFirestoreError(error, OperationType.UPDATE, `family_members/${m.id}`);
    }
  }
  try {
    await updateDoc(doc(db, "employees", emp.id), {
      status: "approved",
      reviewed_at: now,
      reviewed_by: reviewer,
      hr_remarks: null,
      archived_at: null,
      updated_at: now,
    });
    await updateDoc(doc(db, "registrations", emp.registration_token), {
      status: "approved",
      hr_remarks: null,
      updated_at: now,
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, `employees/${emp.id}`);
  }
  await logAction(
    "Registration approved",
    emp,
    `${pending.length} member(s) covered from ${emp.date_of_joining}`,
  );
}

export async function returnOrRejectRegistration(
  emp: EmployeeWithMembers,
  pending: Member[],
  kind: "return" | "reject",
  remarks: string,
): Promise<void> {
  const now = new Date().toISOString();
  const reviewer = auth.currentUser?.uid ?? null;
  if (kind === "reject") {
    for (const m of pending) {
      try {
        await updateDoc(doc(db, "family_members", m.id), { status: "rejected" });
      } catch (error) {
        handleFirestoreError(error, OperationType.UPDATE, `family_members/${m.id}`);
      }
    }
  }
  const nextStatus = kind === "return" ? "returned" : "rejected";
  const currentMembers = emp.family_members
    .filter((m) => m.status === "pending" || m.status === "active")
    .map(memberInputFromMember);
  try {
    await updateDoc(doc(db, "employees", emp.id), {
      status: nextStatus,
      hr_remarks: remarks,
      reviewed_at: now,
      reviewed_by: reviewer,
      archived_at: null,
      updated_at: now,
    });
    await updateDoc(doc(db, "registrations", emp.registration_token), {
      status: nextStatus,
      hr_remarks: remarks,
      members: currentMembers,
      updated_at: now,
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, `employees/${emp.id}`);
  }
  await logAction(
    kind === "return" ? "Returned for correction" : "Registration rejected",
    emp,
    remarks,
  );
}

export async function deleteEmployeeRecord(emp: EmployeeWithMembers): Promise<void> {
  for (const m of emp.family_members) {
    try {
      await deleteDoc(doc(db, "family_members", m.id));
    } catch (error) {
      handleFirestoreError(error, OperationType.DELETE, `family_members/${m.id}`);
    }
  }
  try {
    const upSnap = await getDocs(
      query(collection(db, "registration_uploads"), where("employee_id", "==", emp.id)),
    );
    for (const u of upSnap.docs) {
      await deleteDoc(doc(db, "registration_uploads", u.id));
    }
    await deleteDoc(doc(db, "registrations", emp.registration_token));
    await deleteDoc(doc(db, "employees", emp.id));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, `employees/${emp.id}`);
  }
  await logAction("Employee deleted", emp);
}

/** Marks an active member as deleted from coverage and works out the refund. */
export async function removeFromCoverage(
  member: Member,
  employee: Employee,
  date: string,
  reason: string,
  settings: Settings,
) {
  const refund = deletionRefund(
    Number(member.annual_premium ?? 0),
    member.effective_date ?? employee.date_of_joining,
    date,
    settings.policy_start,
    settings.policy_end,
  );
  const now = new Date().toISOString();
  try {
    await updateDoc(doc(db, "family_members", member.id), {
      status: "deleted",
      deletion_date: date,
      deletion_reason: reason,
      refund_amount: refund,
    });
    await updateDoc(doc(db, "employees", employee.id), {
      archived_at: null,
      updated_at: now,
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, `family_members/${member.id}`);
  }
  await logAction(
    "Member removed from coverage",
    employee,
    `${member.full_name} — ${reason}, effective ${date}`,
  );
}

/** The employee and every covered dependent leave the policy from the date of leaving. */
export async function markEmployeeLeft(
  employee: EmployeeWithMembers,
  date: string,
  reason: string,
  settings: Settings,
) {
  for (const m of employee.family_members) {
    if (m.status === "active") {
      await removeFromCoverage(m, employee, date, `Employee left: ${reason}`, settings);
    }
    if (m.status === "pending") {
      try {
        await updateDoc(doc(db, "family_members", m.id), { status: "rejected" });
      } catch (error) {
        handleFirestoreError(error, OperationType.UPDATE, `family_members/${m.id}`);
      }
    }
  }
  const now = new Date().toISOString();
  try {
    await updateDoc(doc(db, "employees", employee.id), {
      status: "left",
      date_of_leaving: date,
      archived_at: null,
      updated_at: now,
    });
    await updateDoc(doc(db, "registrations", employee.registration_token), {
      status: "left",
      updated_at: now,
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, `employees/${employee.id}`);
  }
  await logAction("Employee marked as left", employee, `${reason}, date of leaving ${date}`);
}

export async function createRelation(input: {
  name: string;
  category: string;
  gender: string;
  annual_premium: number;
  sort_order: number;
}): Promise<void> {
  const existing = await ensureRelations();
  if (existing.some((r) => r.name.trim().toLowerCase() === input.name.trim().toLowerCase())) {
    throw new Error("A relation with this name already exists.");
  }
  const id = crypto.randomUUID();
  const rel: Relation = {
    id,
    name: input.name,
    category: input.category,
    gender: input.gender,
    annual_premium: input.annual_premium,
    is_active: true,
    sort_order: input.sort_order,
    created_at: new Date().toISOString(),
  };
  try {
    await setDoc(doc(db, "relations", id), rel);
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, `relations/${id}`);
  }
  await syncOpenRegistrations();
}

export async function updateRelation(
  relationId: string,
  patch: Partial<Pick<Relation, "annual_premium" | "is_active" | "name" | "sort_order">>,
): Promise<void> {
  try {
    await updateDoc(doc(db, "relations", relationId), patch);
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, `relations/${relationId}`);
  }
  await syncOpenRegistrations();
}

export async function deleteRelation(relationId: string): Promise<void> {
  let memSnap;
  try {
    memSnap = await getDocs(
      query(collection(db, "family_members"), where("relation_id", "==", relationId), limit(1)),
    );
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, "family_members");
  }
  if (!memSnap.empty) {
    throw new Error("This relation is used by registered members. Switch it off instead.");
  }
  try {
    await deleteDoc(doc(db, "relations", relationId));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, `relations/${relationId}`);
  }
  await syncOpenRegistrations();
}

export async function saveSettings(next: Omit<Settings, "id">): Promise<void> {
  const payload: Settings = { id: 1, ...next };
  try {
    await setDoc(doc(db, "settings", "1"), payload);
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, "settings/1");
  }
  await syncOpenRegistrations(payload);
}

export async function updateUserRole(
  targetUser: UserProfile,
  nextRole: "admin" | "hr" | "none",
): Promise<void> {
  try {
    await updateDoc(doc(db, "users", targetUser.uid), { role: nextRole });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, `users/${targetUser.uid}`);
  }
  await logAction("User role changed", null, `${targetUser.email} -> ${nextRole}`);
}

export async function markMembersReported(
  column: "addition_exported_at" | "deletion_exported_at",
  ids: string[],
): Promise<void> {
  const now = new Date().toISOString();
  const patch =
    column === "addition_exported_at"
      ? { addition_exported_at: now }
      : { deletion_exported_at: now };
  for (const id of ids) {
    try {
      await updateDoc(doc(db, "family_members", id), patch);
    } catch (error) {
      handleFirestoreError(error, OperationType.UPDATE, `family_members/${id}`);
    }
  }
}

export async function markEmployeesArchived(employees: Employee[]): Promise<void> {
  const now = new Date().toISOString();
  for (const emp of employees) {
    if (!emp.cleared_at) {
      try {
        await updateDoc(doc(db, "employees", emp.id), {
          archived_at: now,
          updated_at: now,
        });
      } catch (error) {
        handleFirestoreError(error, OperationType.UPDATE, `employees/${emp.id}`);
      }
    }
  }
}

export async function clearArchivedRecords(
  employees: EmployeeWithMembers[],
  scope: "closed" | "all",
): Promise<{ cleared: number }> {
  const candidates = employees.filter(
    (e) =>
      Boolean(e.archived_at) &&
      !e.cleared_at &&
      (scope === "all" || e.status === "left" || e.status === "rejected"),
  );
  const now = new Date().toISOString();
  for (const emp of candidates) {
    const active = emp.family_members.filter((m) => m.status === "active");
    const summaryLives = active.length;
    const summaryPremium = active.reduce((s, m) => s + Number(m.prorated_premium ?? 0), 0);
    for (const m of emp.family_members) {
      try {
        await deleteDoc(doc(db, "family_members", m.id));
      } catch (error) {
        handleFirestoreError(error, OperationType.DELETE, `family_members/${m.id}`);
      }
    }
    try {
      const upSnap = await getDocs(
        query(collection(db, "registration_uploads"), where("employee_id", "==", emp.id)),
      );
      for (const u of upSnap.docs) {
        await deleteDoc(doc(db, "registration_uploads", u.id));
      }
      await updateDoc(doc(db, "employees", emp.id), {
        cleared_at: now,
        summary_lives: summaryLives,
        summary_premium: summaryPremium,
        updated_at: now,
      });
    } catch (error) {
      handleFirestoreError(error, OperationType.UPDATE, `employees/${emp.id}`);
    }
  }
  await logAction(
    "Archived records cleared",
    null,
    `${candidates.length} employee record(s) cleared (${scope})`,
  );
  return { cleared: candidates.length };
}

export function friendlyError(error: { code?: string; message: string }): string {
  return error.message || "The change could not be saved. Please try again.";
}
