# HAKEEM AI 2.0 — Existing Project Audit (`EXISTING_PROJECT_AUDIT.md`)

## 1. Executive Summary
This audit inspects the live **HAKEEM AI 2.0** codebase running in Google AI Studio Build and connected to **Google Cloud SQL for PostgreSQL (`europe-west1`)**. The platform operates as a **Modular Multi-Tenant Healthcare SaaS Monolith** built on React 19, TypeScript, Express, Drizzle ORM (`pg`), and a server-side Hybrid AI Gateway (`@google/genai` + Specialized Model Governance Registry).

---

## 2. Current Technology Stack (Verified)

| Layer | Technology | Status |
| :--- | :--- | :--- |
| **Frontend** | React 19 + TypeScript + Vite 6 + Tailwind CSS v4 (RTL Arabic & LTR English, Light/Dark themes) | Production-ready & verified |
| **Backend API** | Node.js + Express (`server.ts`, `src/apiApp.ts`) + Zod validation | Production-ready & verified |
| **Primary Database** | Google Cloud SQL for PostgreSQL (`europe-west1`) via `pg` + `drizzle-orm` (58 tables) | Provisioned & live |
| **Authentication** | Firebase Google Authentication + Password-hashed Staff Auth (`scrypt`) + PostgreSQL `user_sessions` | Active & tested |
| **Authorization (RBAC)** | 9 Roles (`SUPER_ADMIN`, `CLINIC_OWNER`, `CLINIC_MANAGER`, `DOCTOR`, `NURSE`, `RECEPTIONIST`, `ACCOUNTANT`, `PHARMACIST`, `LAB_TECH`) + custom per-staff permissions | Enforced server-side |
| **AI Orchestration** | `HAKEEM AI ENGINE` (`src/services/hakeemAiEngine.ts`) — Server-side `@google/genai` + 6-model Clinical Governance Registry | Active & tested |
| **Automated QA** | `node:test` unit suites + live PostgreSQL Multi-Tenant Anti-IDOR & RBAC integration suites (`src/tests/*.test.ts`) | 100% passing |

---

## 3. Component Audit Matrix

### A. Existing Working & Preserved Core Components (HAKEEM 1.0 + 2.0)
1. **Multi-Tenant Organization & Branch Core** (`tenants`, `branches`, `users`, `roles`, `permissions`, `user_roles`):
   - Strict server-side `tenantId` binding from verified session context (`req.authContext.tenantId`).
   - `rejectCrossTenantPayload` middleware blocks tampered `tenantId` / `tenant_id` in query strings or JSON payloads (`403 CROSS_TENANT_FORBIDDEN`) and logs `CROSS_TENANT_TAMPER_BLOCKED`.
2. **Core Clinical & Operational Modules** (`src/routes/clinicRoutes.ts`, `src/routes/operationsRoutes.ts`):
   - Patients & Auto-MRN, Allergies, Emergency Contacts, Unified EMR (`medical_visits`, `medical_records`, `vital_signs`, `diagnoses`), Prescriptions & Atomic Pharmacy Dispensing (`medications`, `inventory`, `inventory_movements`), Appointments with Double-Booking & Working-Hours Guard, Lab & Radiology Orders, Invoices & Idempotent Payments (`idempotency_key`), Expenses, Doctor Commissions, and Super Admin SaaS Console (`subscription_plans`, `subscriptions`).
3. **12-Specialty Modular Architecture** (`src/specialties/registry.ts`, `src/routes/specialtyRoutes.ts`, `src/components/MultiSpecialtyWorkspaceView.tsx`):
   - All 12 medical specialties (`DENTISTRY`, `INTERNAL_MEDICINE`, `DERMATOLOGY`, `CARDIOLOGY`, `OPHTHALMOLOGY`, `ORTHOPEDICS`, `PEDIATRICS`, `OBGYN`, `RADIOLOGY`, `ENT`, `PHYSIOTHERAPY`, `COSMETIC_MEDICINE`) have dedicated clinical schemas, examination templates, dashboards, and physician sign-off syncing into unified EMR.
4. **Central `HAKEEM AI ENGINE` & Clinical Governance** (`src/services/hakeemAiEngine.ts`, `src/utils/aiGovernanceLogic.ts`):
   - Provider Abstraction Layer (`GOOGLE_GEMINI`, `VISUAL_SIMULATION`, `SPECIALIZED_MEDICAL`, `VISION_ANALYSIS`).
   - PII stripping (`sanitizePatientContextForAi`) before external model calls.
   - Explainable recommendations (`basisOfRecommendation`, `missingInformationJson`, `uncertaintyNotes`, `confidenceScore`, `clinical_evidence`) + mandatory Human-in-the-Loop physician review (`APPROVED`, `EDITED_AND_APPROVED`, `REJECTED`).
5. **Advanced `HAKEEM DENTAL AI` & `AI Smile Design`** (`src/components/DentalSmileStudio.tsx`):
   - Non-destructive upload of anterior smile & intraoral photos (`medical_images.is_original = true` with SHA-256 checksum).
   - FDI target tooth selector, VITA shade selector, procedure selector (`SMILE_MAKEOVER`, `VENEERS`, `TEETH_WHITENING`, `TOOTH_SHAPE`, `GUM_AESTHETIC`, `ORTHODONTIC_SIMULATION`), mandatory patient consent gate, 3 alternative simulated variations with permanent burned-in watermark (`AI GENERATED SIMULATION — NOT A CLINICAL RESULT`), Before/After split slider, separate persistence in `ai_generated_images`, doctor preview sign-off, and printable Before/After clinical report.
6. **Medical Imaging Center** (`src/components/MedicalImagingCenterView.tsx`, `src/routes/imagingAndAiRoutes.ts`):
   - Multi-modality study management (`PANORAMIC_XRAY`, `PERIAPICAL_XRAY`, `BITEWING_XRAY`, `CBCT`, `DICOM`, `DENTAL_PHOTO`, `XRAY`, `CT`, `MRI`, `ULTRASOUND`, `DERMOSCOPY`, `FUNDUS`, `ECG`), XSS MIME blocking (`image/svg+xml` / `text/html` rejected), Dark-Room Viewer (Zoom, Brightness, Contrast, X-Ray Invert, Side-by-Side Comparison), click-to-place ROI Boxes & millimeter measurements, and unvalidated diagnostic model blocking (`UNVALIDATED_BLOCKED`).

### B. External Production Integrations Requiring Customer Cloud Credentials (Transparent Boundaries)
1. **Private Google Cloud Storage Bucket (`GCS_MEDICAL_BUCKET`) & Signed URLs**:
   - Currently, `medical_images` and `ai_generated_images` store `storage_key` (`tenant_<id>/studies/<studyId>/<file>`) alongside SHA-256 checksums and protected authenticated API payloads for zero-config operation inside AI Studio.
   - For high-volume hospital PACS workloads, attach a private GCS bucket via Workload Identity / Service Account so binary payloads stream via short-lived V4 Signed URLs without storing base64 payloads in PostgreSQL.
2. **Google Cloud Healthcare API (Native DICOMweb / PACS & OHIF Viewer)**:
   - Single-frame DICOM previews and dental radiographs work today; multi-slice volumetric CBCT/CT/MRI series require provisioning a Google Cloud Healthcare API DICOM Store and connecting a DICOMweb endpoint.
3. **Clinically Validated Specialist Diagnostic Models (FDA / CE Cleared)**:
   - `HAKEEM_DENTAL_RADIOGRAPH_SPECIALIST` and `HAKEEM_RADIOLOGY_TRIAGE_SPECIALIST` are intentionally registered as `UNVALIDATED_BLOCKED` (`isEnabled: false`). Autonomous pathology detection remains blocked until a regulated third-party medical imaging model endpoint and clinical validation certificate are configured.
4. **PostgreSQL Row-Level Security (RLS) Enforcement Role**:
   - Application-layer `(id, tenantId)` isolation is strictly enforced and verified across all routes. SQL RLS policy definitions are provided in `database/policies/001_rls_tenant_isolation.sql` for production deployment with a non-superuser PostgreSQL runtime role (`NOBYPASSRLS`).
