# HAKEEM AI 2.0 — Module Dependency Map (`MODULE_MAP.md`)

## 1. Domain Modules & Boundaries

1. **Identity, Tenancy & RBAC (`src/middleware/auth.ts`, `src/routes/authRoutes.ts`, `src/utils/tenantGuard.ts`)**
   - Authenticates Firebase ID tokens and staff `user_sessions`.
   - Resolves `tenantId`, `branchId`, `primaryRole`, and effective permission matrix.
   - Blocks Super Admin platform routes from automatic patient clinical peeking unless operating within an authorized clinic membership.

2. **Core Healthcare & Clinic Operations (`src/routes/clinicRoutes.ts`, `src/routes/operationsRoutes.ts`)**
   - Shared across all 12 specialties: `patients`, `appointments`, `doctors`, `medical_visits`, `medical_records`, `vital_signs`, `prescriptions`, `medications`, `inventory`, `invoices`, `payments`, `expenses`, `laboratory_orders`, `radiology_orders`.
   - Never duplicated per specialty.

3. **Multi-Specialty Clinical Registry & HAKEEM CORE Hub (`src/specialties/registry.ts`, `src/routes/specialtyRoutes.ts`, `src/components/MultiSpecialtyWorkspaceView.tsx`)**
   - Declarative definitions for all 12 specialties (`DENTISTRY`, `INTERNAL_MEDICINE`, `DERMATOLOGY`, `CARDIOLOGY`, `OPHTHALMOLOGY`, `ORTHOPEDICS`, `PEDIATRICS`, `OBGYN`, `RADIOLOGY`, `ENT`, `PHYSIOTHERAPY`, `COSMETIC_MEDICINE`), unified `HAKEEM CORE` architecture hub, and Shared Core Engines bar (`AI Medical Assistant`, `Medical Image Analysis`, `Clinical Decision Support`, `Patient Records & EMR`, `Reports & Analytics`).
   - Adding a 13th specialty requires only registering a new descriptor in `src/specialties/registry.ts` and running catalog sync (`ensureMultiSpecialtyCatalogSeed`).

4. **Medical Imaging Center & Dental X-Ray AI (`src/components/MedicalImagingCenterView.tsx`, `/api/imaging/*`)**
   - Manages `imaging_studies`, immutable original `medical_images` (`is_original = true`), side-by-side `Original vs Annotated ROI` split viewing (`Panoramic`, `Periapical`, `Bitewing`, `CBCT`, `DICOM`), `imaging_annotations` (ROI boxes, tooth markers, millimeter measurements), short-lived HMAC-SHA256 signed image streaming (`/api/imaging/stream/:token`), and anti-patient-mixing longitudinal study comparisons.

5. **4-Pillar HAKEEM Dental AI Suite (`src/components/DentalSmileStudio.tsx`, `src/components/DentalChartAndPlanner.tsx`, `src/components/OrthodonticSimulationStudio.tsx`, `/api/ai-engine/smile-design/*`, `/api/dental/*`)**
   - Covers (A) AI Smile Design Studio with permanent `AI GENERATED SIMULATION — NOT A CLINICAL RESULT` watermark, (B) Dental X-Ray AI with Original-vs-Annotated ROI side-by-side split, (C) 32-tooth FDI Odontogram & Dental Copilot treatment planner with itemized Accounting invoice generation, and (D) Interactive AI Orthodontic Simulation Studio with interproximal IPR/spacing diamond markers (`.5`, `.3`, `.2` mm), `0..N` stage scrubber player, multi-angle Before/After visual comparison, and mandatory clinical governance disclaimer.

6. **Central HAKEEM AI Engine & Specialty Workbenches (`src/services/hakeemAiEngine.ts`, `src/utils/aiGovernanceLogic.ts`, `src/utils/specialtyClinicalCalculators.ts`, `src/components/AiMedicalCenterView.tsx`, `src/components/SpecialtyAiWorkbenchPanel.tsx`)**
   - Routes tasks across `GOOGLE_GEMINI` (`@google/genai`), `VISUAL_SIMULATION`, deterministic specialty clinical calculators (Internal Medicine Rx/Lab safety, Cardiology ECG QTc/Echo LVEF, Dermatology ABCDE, Ophthalmology/Orthopedics metrics), and gated `SPECIALIZED_MEDICAL` adapters.
   - Enforces `ai_models` / `ai_model_versions` / `ai_model_validations` governance rules, records `ai_requests`, `ai_results`, `clinical_recommendations`, `clinical_evidence`, `ai_reviews`, `doctor_approvals`, and `ai_audit_logs`.

7. **SaaS Platform Administration (`SuperAdminConsole` in `src/App.tsx`, `/api/super-admin/*`)**
   - Manages `tenants`, `subscription_plans` (`FREE_TRIAL`, `BASIC`, `PROFESSIONAL`, `ENTERPRISE`), `subscriptions`, quota limits, and platform-level `audit_logs`.

---

## 2. Dependency Rules
- **UI Components (`src/components/*`)** never import database drivers, `@google/genai`, or environment secrets; all communication flows strictly through authenticated `/api/*` endpoints.
- **Pure Domain Rules (`src/utils/clinicalLogic.ts`, `src/utils/aiGovernanceLogic.ts`, `src/utils/dentalAndTimelineLogic.ts`, `src/utils/specialtyClinicalCalculators.ts`, `src/specialties/registry.ts`)** have zero Express or DOM dependencies and are covered by deterministic `node:test` suites.
- **Specialty & AI Modules** reference `patients.id` and `tenants.id` via foreign keys and sync approved clinical encounters back into `medical_visits` and `medical_records`.

