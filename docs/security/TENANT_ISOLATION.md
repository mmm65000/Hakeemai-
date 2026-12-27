# HAKEEM AI 2.0 — Multi-Tenant Isolation & Healthcare Data Security (`TENANT_ISOLATION.md`)

## 1. Defense-in-Depth Isolation Model
HAKEEM AI 2.0 enforces tenant isolation across **four independent layers** so that no clinic user can read, mutate, delete, or reference another clinic's data—even by tampering with route IDs, query filters, foreign keys, or JSON bodies.

### Layer 1 — Server-Derived Session Tenant Context (`src/middleware/auth.ts`)
- `tenantId` is resolved exclusively on the server from the authenticated user's verified session (`user_sessions` / `users.tenant_id`).
- Frontend headers or client state cannot override `req.authContext.tenantId`.

### Layer 2 — Explicit Anti-Tamper Payload Guard (`rejectCrossTenantPayload`)
- Every tenant-scoped router (`clinicRouter`, `operationsRouter`, `specialtyRouter`, `imagingAndAiRouter`) mounts `rejectCrossTenantPayload`.
- Any request supplying a mismatched `tenantId` or `tenant_id` in `req.query` or `req.body` is rejected immediately with `HTTP 403 CROSS_TENANT_FORBIDDEN` and recorded in `audit_logs` (`CROSS_TENANT_TAMPER_BLOCKED`).

### Layer 3 — Composite `(id, tenantId)` Queries & Foreign-Key Ownership Checks (`src/utils/tenantGuard.ts`)
- Every `SELECT`, `UPDATE`, and `DELETE` filters by `and(eq(table.id, resourceId), eq(table.tenantId, tenantId))`.
- Cross-tenant resource lookups return `HTTP 404` (preventing ID enumeration).
- Every relational write verifies that referenced `patientId`, `doctorId`, `branchId`, `visitId`, `appointmentId`, `templateId`, `sourceImageId`, and `studyId` belong to the caller's `tenantId` (`verifyPatientInTenant(tenantId, patientId)`, `verifyDoctorInTenant(tenantId, doctorId)`, etc.).

### Layer 4 — PostgreSQL Row-Level Security (RLS) Policy Script (`database/policies/001_rls_tenant_isolation.sql`)
- For dedicated Cloud SQL / VPS production deployments using a least-privilege application role (`hakeem_app_runtime` with `NOBYPASSRLS`), `database/policies/001_rls_tenant_isolation.sql` enables `FORCE ROW LEVEL SECURITY` across tenant-owned tables scoped to `NULLIF(current_setting('app.tenant_id', true), '')::integer`.

---

## 2. Clinical Confidentiality Within the Same Clinic (9-Role RBAC)
- Non-clinical staff (`ACCOUNTANT`, `RECEPTIONIST`, `PHARMACIST`) are blocked (`HTTP 403`) from accessing `/api/imaging/*`, `/api/ai-engine/smile-design/*`, `/api/ai-engine/clinical-copilot`, `/api/specialties/*/examinations`, and clinical EMR notes.
- Platform `SUPER_ADMIN` manages clinic subscriptions, quotas, and platform health without automatic clinical workflow access into patient EMR records.

---

## 3. Automated Security Verification Suites
- `src/tests/multiTenantSecurity.test.ts` — Core 39-table Anti-IDOR attack matrix & RBAC verification.
- `src/tests/specialtyMultiTenant.test.ts` — 58-table schema check + 12-specialty cross-tenant IDOR & non-clinical RBAC blocking.
- `src/tests/imagingAndAiSecurity.test.ts` — XSS upload vector blocking (`image/svg+xml` rejected), separate original vs. simulated image storage integrity, cross-tenant imaging/AI review Anti-IDOR (`404`), and `ACCOUNTANT` clinical confidentiality (`403`).

---

## 4. Regulatory & Privacy Readiness Notice
- Before onboarding real patient PHI in Egypt, GCC, or international jurisdictions, conduct a formal legal & compliance review under **Egyptian Personal Data Protection Law No. 151 of 2020** (and applicable Ministry of Health / HIPAA / GDPR rules), configure automated Cloud SQL PITR backups, and attach a private Google Cloud Storage bucket with Customer-Managed Encryption Keys (CMEK) if required.
