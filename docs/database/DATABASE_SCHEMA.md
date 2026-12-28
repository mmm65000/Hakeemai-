# HAKEEM AI 2.0 — PostgreSQL Database Schema Catalog (`DATABASE_SCHEMA.md`)

Source of truth: `src/db/schema.ts` (managed via Drizzle ORM & Cloud SQL PostgreSQL `europe-west1`). Total tables: **62** (39 Core + 23 Multi-Specialty, Medical Imaging, Dental FDI Charting & Treatment Planner, Informed Consents, Voice Clinical Scribe & Hybrid AI Governance).

---

## Domain 1: Identity, Tenancy & Access Control (8 Tables)
1. `tenants` — Clinic / healthcare organization accounts, slug, default currency (`EGP`), status, custom branding.
2. `branches` — Multi-branch locations per clinic (`tenant_id`, soft delete `deleted_at`).
3. `users` — Authenticated users (Firebase UID or hashed staff password `scrypt`, primary role, custom permission overrides).
4. `roles` — 9 standardized healthcare RBAC roles.
5. `permissions` — Granular capability codes (`emr:read`, `emr:write`, `billing:read`, `ai:use`, etc.).
6. `role_permissions` — Role-to-permission join table.
7. `user_roles` — Tenant-scoped user role memberships.
8. `user_sessions` — Server-side revocable session tokens with expiration and IP metadata.

## Domain 2: SaaS Platform Management (2 Tables)
9. `subscription_plans` — Configurable tiers (`FREE_TRIAL`, `BASIC`, `PROFESSIONAL`, `ENTERPRISE`) with user/branch/patient quotas and pricing.
10. `subscriptions` — Active/trial/expired subscription assignments per `tenant_id`.

## Domain 3: Shared Healthcare Core & Unified EMR (16 Tables)
11. `patients` — Tenant-isolated patient demographics, unique `(tenant_id, mrn)`, blood type, chronic diseases, current medications, soft delete.
12. `patient_contacts` — Emergency contacts linked to `patients`.
13. `patient_allergies` — Drug/food/environmental allergies and severity.
14. `specialties` — Tenant-scoped legacy/operational specialty directory (auto-synced with `clinic_specialties`).
15. `doctors` — Physician profiles, consultation fees, revenue-share percentages, branch & specialty bindings.
16. `doctor_schedules` — Weekly working hours and leave rules enforced during booking.
17. `clinic_services` — Priced clinical procedures per clinic.
18. `appointments` — Scheduled visits (`PENDING`, `CONFIRMED`, `CHECKED_IN`, `IN_PROGRESS`, `COMPLETED`, `CANCELLED`, `NO_SHOW`, `WAITLIST`).
19. `appointment_services` — Multi-service line items attached to appointments.
20. `medical_visits` — Unified clinical encounters.
21. `medical_records` —Immutable/audited clinical SOAP & examination records.
22. `vital_signs` — BP, HR, Temp, RR, SpO2, Weight, Height, auto-computed BMI.
23. `diagnoses` — ICD-10 / clinical diagnoses per visit.
24. `prescriptions` — Physician-signed prescriptions.
25. `prescription_items` — Drug name, active ingredient, concentration, dosage, frequency, duration.
26. `attachments` — General clinical documents linked to patient files.

## Domain 4: Multi-Specialty Architecture (5 Tables)
27. `medical_specialties` — Master catalog of all 12 medical specialties (`DENTISTRY` through `COSMETIC_MEDICINE`).
28. `clinic_specialties` — Per-clinic specialty activation (`is_enabled`), default fee, and duration (`UNIQUE(tenant_id, medical_specialty_id)`).
29. `specialty_modules` — Modular tools and capabilities per specialty.
30. `specialty_templates` — System-default and clinic-custom clinical examination templates.
31. `specialty_examinations` — Structured specialty records (`structured_data_json`, `DRAFT` vs `DOCTOR_APPROVED`, synced `visit_id`).

## Domain 5: Medical Imaging Center & Protected Originals (3 Tables)
32. `imaging_studies` — Study container (`study_uid`, `modality` including `PANORAMIC_XRAY`, `PERIAPICAL_XRAY`, `BITEWING_XRAY`, `CBCT`, `DICOM`, `DENTAL_PHOTO`, `quality_status`).
33. `medical_images` — Protected original clinical images (`is_original = true`, `sha256_checksum`, `storage_key`, `quality_score`, resolution metadata).
34. `imaging_annotations` — ROI bounding boxes, FDI tooth markers, and calibrated millimeter measurements (`coordinates_json`).

## Domain 6: Hybrid HAKEEM AI Engine, Dental Smile Design & Clinical Governance (11 Tables)
35. `ai_models` — Registered models (`GOOGLE_GEMINI`, `VISUAL_SIMULATION`, `SPECIALIZED_MEDICAL`), `validation_status` (`VALIDATED_ASSISTIVE`, `ASSISTIVE_ONLY`, `UNVALIDATED_BLOCKED`), intended use, known limitations.
36. `ai_model_versions` — Version lifecycle, supported input MIME/modalities, confidence threshold.
37. `ai_model_validations` — Clinical validation benchmark records and validation authority notes.
38. `ai_requests` — Every server-side AI/simulation invocation (`sanitized_context_hash`, latency, status including `BLOCKED_UNVALIDATED`).
39. `ai_results` — Structured outputs, `confidence_score`, `uncertainty_level`, `review_status` (`AI_SUGGESTION_PENDING`, `DOCTOR_APPROVED`, `DOCTOR_EDITED`, `DOCTOR_REJECTED`).
40. `ai_generated_images` — **Strictly separated** visual simulations (`AI Smile Design`), storing `source_image_id`, `simulation_type`, `target_teeth_json`, `parameters_json`, `model_used`, `model_version`, mandatory `watermark_text`, and doctor preview approval.
41. `ai_reviews` — Human-in-the-loop physician review decisions and edited clinical text.
42. `clinical_recommendations` — Explainable AI items (`basis_of_recommendation`, `missing_information_json`, `uncertainty_notes`).
43. `clinical_evidence` — Citations back to specific vital signs, lab findings, or patient history entries.
44. `doctor_approvals` — Formal physician attestations across specialty exams, AI results, and smile simulations.
45. `ai_audit_logs` — Immutable medical AI governance log (`safety_check_status`, provider, model version, IP).
*(Note: `ai_interactions` from Core v1 is also preserved as table #46 for operational/financial chat history.)*

## Domain 7: Pharmacy, Lab, Finance & Security Audit (12 Tables)
47. `medications` — Clinic pharmacy catalog, buy/sell price, reorder threshold, expiry date.
48. `inventory` — Branch-scoped stock balances.
49. `inventory_movements` — Atomic stock-in / stock-out / prescription-dispense ledger.
50. `suppliers` — Pharmaceutical and medical supply vendors.
51. `laboratory_orders` — Lab test requests (`REQUESTED -> IN_PROGRESS -> COMPLETED -> REVIEWED`).
52. `laboratory_results` — Quantitative/qualitative findings and abnormal flags.
53. `radiology_orders` — Operational radiology worklist orders.
54. `invoices` — Tax/discount-aware patient invoices (`UNPAID`, `PARTIAL`, `PAID`, `CANCELLED`).
55. `invoice_items` — Billed services/items per invoice.
56. `payments` — Atomic payment receipts protected by `UNIQUE(tenant_id, idempotency_key)`.
57. `expenses` — Clinic operational expenses.
58. `doctor_commissions`, `notifications`, `audit_logs` — Physician revenue share ledger, in-app alert center, and security audit trail.

## Domain 8: Advanced Dental FDI Charting, Informed Consents & Voice Clinical Scribe (4 Tables)
59. `patient_consents` — Documented patient informed consents for dental plans, clinical procedures, and non-clinical AI visual simulations (`tenant_id`, `patient_id`, `consent_type`, `granted_by_name`, `granted_at`).
60. `dental_tooth_conditions` — Interactive 32-tooth FDI Odontogram clinical state (`UNIQUE(tenant_id, patient_id, tooth_number)`, `condition_code`, `surfaces_json`, `periodontal_pocket_mm`, `mobility_grade`, `shade_code`).
61. `dental_treatment_plans` — Phased restorative/cosmetic dental treatment plans (`phases_json`, `orthodontic_stages_json`, `total_estimated_cost`, linked `consent_id`, physician approval status, and mandatory clinical disclaimer).
62. `voice_clinical_dictations` — `HAKEEM Voice Clinical Scribe` audio/text dictation transcripts and structured SOAP JSON drafts (`DRAFT_AI_SCRIBE` -> `APPROVED_TO_EMR` linked to `approved_examination_id`).


## Domain 8: Advanced Dental FDI Charting, Informed Consents & Voice Clinical Scribe (4 Tables)
59. `patient_consents` — Documented patient informed consents for dental plans, clinical procedures, and non-clinical AI visual simulations (`tenant_id`, `patient_id`, `consent_type`, `granted_by_name`, `granted_at`).
60. `dental_tooth_conditions` — Interactive 32-tooth FDI Odontogram clinical state (`UNIQUE(tenant_id, patient_id, tooth_number)`, `condition_code`, `surfaces_json`, `periodontal_pocket_mm`, `mobility_grade`, `shade_code`).
61. `dental_treatment_plans` — Phased restorative/cosmetic dental treatment plans (`phases_json`, `orthodontic_stages_json`, `total_estimated_cost`, linked `consent_id`, physician approval status, and mandatory clinical disclaimer).
62. `voice_clinical_dictations` — `HAKEEM Voice Clinical Scribe` audio/text dictation transcripts and structured SOAP JSON drafts (`DRAFT_AI_SCRIBE` -> `APPROVED_TO_EMR` linked to `approved_examination_id`).

