# HAKEEM AI 2.0 — System Architecture (`SYSTEM_ARCHITECTURE.md`)

## 1. Architectural Pattern
**HAKEEM AI 2.0** uses a **Modular Multi-Tenant Healthcare SaaS Monolith** with a **Hybrid AI Orchestration Gateway**. This keeps transactional consistency across clinical, financial, pharmacy, and multi-specialty workflows in PostgreSQL while decoupling AI model routing, medical image storage keys, and future background worker queues.

---

## 2. Target & Active System Diagram

```mermaid
flowchart TB
    U["Users: Super Admin, Clinic Owners, Doctors, Nurses, Staff"] --> FE["HAKEEM Web App (React 19 + TS + RTL/LTR)"]
    FE --> API["Express REST API Gateway (/api/*)"]
    API --> AUTH["Auth, Session Guard & 9-Role RBAC + Anti-Tenant-Tamper"]
    AUTH --> CORE["HAKEEM Core Business Layer"]
    CORE --> TENANT["Multi-Tenant & Branch Management"]
    CORE --> SPEC["12 Medical Specialty Modules"]
    CORE --> BILL["Financials, Pharmacy & SaaS Subscriptions"]
    CORE --> DB[("Cloud SQL for PostgreSQL — 58 Tables")]
    SPEC --> DENT["Advanced Dental AI & AI Smile Design"]
    SPEC --> IMG_MOD["Medical Imaging Center & ROI Viewer"]
    CORE --> AI["HAKEEM AI ENGINE (Central Gateway & Router)"]
    AI --> REG["Model Registry & Clinical Validation Gate"]
    AI --> GEM["Server-Side Google Gemini Provider (@google/genai)"]
    AI --> SIM["Non-Destructive Visual Simulation Pipeline (Watermarked)"]
    AI --> MED_MODELS["Specialized Medical Model Adapters (Gated until Validated)"]
    DENT --> STORAGE["Protected Image Storage Layer (PostgreSQL Metadata + GCS Key Ready)"]
    IMG_MOD --> STORAGE
    API --> AUDIT["Immutable Security & AI Audit Trail (audit_logs + ai_audit_logs)"]
```

---

## 3. Layered Responsibilities

| Layer | Code Modules | Core Responsibility |
| :--- | :--- | :--- |
| **Presentation Layer** | `src/App.tsx`, `src/components/*` | RTL/LTR responsive healthcare UI, 12-Specialty Workspace, AI Medical Center, Dental Smile Studio, Dark-Room Radiograph Viewer |
| **API & Security Boundary** | `src/apiApp.ts`, `src/middleware/auth.ts`, `src/utils/tenantGuard.ts` | Session verification, 9-role RBAC enforcement, cross-tenant payload rejection, Zod input validation |
| **Core Healthcare Business** | `src/routes/clinicRoutes.ts`, `src/routes/operationsRoutes.ts`, `src/utils/clinicalLogic.ts` | Patients, MRN, Appointments, Unified EMR, Prescriptions, Pharmacy Inventory, Invoicing, Commissions, SaaS Admin |
| **12-Specialty Engine** | `src/specialties/registry.ts`, `src/routes/specialtyRoutes.ts` | Dynamic clinical forms, examination templates, FDI tooth rules, draft-to-physician-approved lifecycle, EMR synchronization |
| **Medical Imaging Center** | `src/routes/imagingAndAiRoutes.ts` (`/api/imaging/*`), `src/utils/aiGovernanceLogic.ts` | MIME/XSS validation, SHA-256 checksums, `is_original` preservation, imaging studies, ROI & measurement annotations |
| **HAKEEM AI Engine** | `src/services/hakeemAiEngine.ts`, `src/routes/imagingAndAiRoutes.ts` (`/api/ai-engine/*`) | Model Registry, Validation Gate (`UNVALIDATED_BLOCKED` vs `ASSISTIVE_ONLY`), PII sanitization, Explainable AI, Physician Review |
| **Data & Persistence** | `src/db/schema.ts`, `src/db/index.ts`, `src/db/seedSpecialties.ts` | 58 normalized PostgreSQL tables with foreign keys, composite tenant indexes, atomic transactions, and idempotency keys |
