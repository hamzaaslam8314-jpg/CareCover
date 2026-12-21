# Firestore Security Specification

## 1. Data Invariants

1. **Strict RBAC & Verified Identity**: Only verified Google users (`email_verified == true`) granted `'admin'` or `'hr'` role in `/users/{uid}` (or the bootstrapped admin email `2600401@students.au.edu.pk`) can read or mutate staff collections (`/employees`, `/family_members`, `/settings`, `/relations`, `/audit_log`, `/registration_uploads`).
2. **No Self-Assigned Roles**: A newly signed-in non-bootstrapped user can only create their own `/users/{uid}` profile with `role: "none"`, and cannot modify their own `role`. Only an `'admin'` can assign `'hr'` or `'admin'` roles to other users.
3. **Immutable Audit Trail**: `/audit_log` entries can only be created by staff with `actor_id == request.auth.uid`; updates and deletes are unconditionally denied.
4. **Unguessable Registration Links**: `/registrations/{token}` requires a 48-character lowercase hex token for `get`; `list` is restricted to staff. Unauthenticated employees can only submit once when `existing().status in ['invited', 'returned']` and cannot alter `employee_id`, `employee_code`, `full_name`, `date_of_joining`, `settings`, or `relations`.
5. **Relational Integrity**: Every `/family_members/{memberId}` document created must reference an existing `/employees/{employee_id}` document (`exists(...)`). Every `/registration_uploads/{uploadId}` created by an employee must reference an open `/registrations/{token}` document with matching `employee_id`.
6. **Strict Key & Size Bounds**: Every document enforces `hasAll`/`hasOnly` keys on create, `affectedKeys().hasOnly(...)` on update, `isValidId()` regex checks on path IDs, and explicit `.size()` bounds on all strings and lists.

## 2. The "Dirty Dozen" Payloads (Expected: `PERMISSION_DENIED`)

1. **Self-Privilege Escalation (Create)**: Non-bootstrapped user creates `/users/{uid}` with `role: "admin"`.
2. **Self-Privilege Escalation (Update)**: Existing `'hr'` user updates their own `/users/{uid}` document changing `role` to `"admin"`.
3. **Ghost Field Injection on Employee**: Staff creates `/employees/{id}` with an extra undeclared field `isSuperAdmin: true`.
4. **Oversized Document ID Poisoning**: Attacker attempts to read or create `/employees/{id}` with a 500-character ID or invalid characters (`../admin`).
5. **Unverified Email Spoof**: Unverified auth token (`email_verified: false`) with bootstrapped admin email attempts to read `/employees`.
6. **Unauthenticated Collection Scraping**: Unauthenticated user attempts `list` on `/registrations` or `/employees`.
7. **Token Tampering on Submit**: Employee at `/registrations/{token}` submits with modified `employee_code` or `date_of_joining`.
8. **Terminal State Re-Submission**: Employee attempts to update `/registrations/{token}` when `existing().status == 'approved'` or `'rejected'`.
9. **Invalid Status Transition**: Employee updates `/registrations/{token}` setting `status: "approved"` directly instead of `"submitted"`.
10. **Orphaned Family Member**: Staff attempts to create `/family_members/{id}` with a nonexistent `employee_id`.
11. **Audit Log Tampering**: Staff attempts to `update` or `delete` an existing `/audit_log/{id}` record, or create one with another user's `actor_id`.
12. **Oversized Upload / Spoofed Token**: Attacker creates `/registration_uploads/{id}` referencing a closed or nonexistent registration token, or exceeding 750,000 bytes.
