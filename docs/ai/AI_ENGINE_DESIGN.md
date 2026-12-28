# HAKEEM AI 2.0 — Central Hybrid AI Engine Design (`AI_ENGINE_DESIGN.md`)

## 1. Core Architectural Principle
`HAKEEM AI ENGINE` (`src/services/hakeemAiEngine.ts` + `src/utils/aiGovernanceLogic.ts`) separates **Language & Clinical Summarization**, **Non-Clinical Visual Simulation (`AI Smile Design`)**, and **Regulated Medical Image Pathology Analysis**.

- **All AI calls execute server-side only** (`/api/ai-engine/*` and `/api/ai/chat`).
- **Zero browser exposure of API keys** (`process.env.GEMINI_API_KEY` stays strictly on the Node.js server with `store: false`).
- **Mandatory PII Sanitization**: `sanitizePatientContextForAi` strips patient names, phone numbers, emails, national IDs, and physical addresses before building any external LLM prompt.

---

## 2. Governed Model Registry (`ai_models`, `ai_model_versions`, `ai_model_validations`)

| Model Code | Provider Type | Task Domain | Validation Status | Runtime Policy |
| :--- | :--- | :--- | :--- | :--- |
| `HAKEEM_CLINICAL_COPILOT` | `GOOGLE_GEMINI` | 12-Specialty Clinical Summarization & Decision Support | `VALIDATED_ASSISTIVE` | Active — Outputs marked `AI_SUGGESTION_PENDING` until physician sign-off |
| `HAKEEM_DENTAL_CLINICAL_COPILOT` | `GOOGLE_GEMINI` | Dentistry Case Synthesis, FDI Review & Treatment Drafts | `VALIDATED_ASSISTIVE` | Active — Explainable Basis + Missing Info + Uncertainty required |
| `HAKEEM_SMILE_VISUAL_SIMULATOR` | `VISUAL_SIMULATION` | Non-Clinical Anterior Dental Aesthetic Simulation | `ASSISTIVE_ONLY` | Active — Requires patient consent, separate `ai_generated_images` storage & permanent watermark |
| `HAKEEM_IMAGING_CHECKLIST_ASSISTANT` | `GOOGLE_GEMINI` | Non-Diagnostic Systematic Physician Reporting Checklist | `ASSISTIVE_ONLY` | Active — Organizes review structure without autonomous pathology claims |
| `HAKEEM_DENTAL_RADIOGRAPH_SPECIALIST` | `SPECIALIZED_MEDICAL` | Autonomous Caries / Periapical / Bone-Loss Detection | `UNVALIDATED_BLOCKED` | **Blocked** — Rejects autonomous diagnostic requests & logs `BLOCKED_UNVALIDATED` |
| `HAKEEM_RADIOLOGY_TRIAGE_SPECIALIST` | `SPECIALIZED_MEDICAL` | Autonomous CT / MRI / X-Ray Pathology Triage | `UNVALIDATED_BLOCKED` | **Blocked** — Awaits regulated third-party model endpoint & clinical validation certificate |

---

## 3. Mandatory Clinical Safety Invariants

1. **Explainable Clinical Output**:
   Every specialty recommendation persists:
   - `basis_of_recommendation` (clinical parameters used)
   - `missing_information_json` (labs, imaging, or history needed to confirm)
   - `uncertainty_notes` & calibrated `confidence_score` (`0.15 – 0.94`, never `100%`)
   - `clinical_evidence` citations linking back to patient vitals/history.
2. **Human-in-the-Loop Physician Review (`/api/ai-engine/results/:id/review`)**:
   - Physicians with `emr:write` explicitly choose `APPROVED`, `EDITED_AND_APPROVED`, or `REJECTED`.
   - Every decision writes an immutable record to `ai_reviews`, `doctor_approvals`, and `ai_audit_logs`.
3. **AI Smile Design Visual Simulation Safeguards**:
   - Original photos in `medical_images` (`is_original = true`) are **never** mutated or overwritten.
   - Simulations are saved separately in `ai_generated_images` with `source_image_id`, `model_used`, `model_version`, `parameters_json`, and permanent watermark:
     **`AI GENERATED SIMULATION — NOT A CLINICAL RESULT`**.
4. **Protected Temporary Signed Medical Image URLs & Longitudinal Comparison Guard**:
   - Short-lived (300s) HMAC-SHA256 signed image URLs (`POST /api/imaging/images/:id/signed-url` -> `GET /api/imaging/stream/:token`) bind `(tenantId, imageId, patientId, expiresAtMs)` and verify constant-time cryptographic signatures before streaming private image buffers (`Cache-Control: private, no-store`).
   - Longitudinal study comparison (`GET /api/imaging/studies/:id/compare/:compareId`) strictly enforces `tenantId` and `patientId` identity so studies from two different patients can never be mixed.
5. **Specialty Quantitative Workbenches & Prescription Safety Guardrails (`/api/ai-engine/specialty-workbench/analyze`)**:
   - Combines deterministic specialty calculators (Internal Medicine Lab Flags + Drug–Allergy/Disease Contraindication Guardrail, Cardiology 12-Lead ECG QTc Bazett/Fridericia + Echo LVEF Delta, Dermatology ABCDE Lesion & Diameter Tracker, Ophthalmology IOP/Cup-to-Disc & Orthopedics Joint ROM Recovery) with optional PII-stripped Gemini assistive drafts queued for physician sign-off.
