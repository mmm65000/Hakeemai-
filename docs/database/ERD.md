# HAKEEM AI 2.0 — PostgreSQL Entity Relationship Diagram (`ERD.md`)

## 1. Complete 58-Table Multi-Tenant Relational ERD

```mermaid
erDiagram
    TENANTS ||--o{ BRANCHES : owns
    TENANTS ||--o{ USERS : employs
    TENANTS ||--o{ SUBSCRIPTIONS : subscribes
    SUBSCRIPTION_PLANS ||--o{ SUBSCRIPTIONS : defines

    USERS ||--o{ USER_ROLES : assigned
    ROLES ||--o{ USER_ROLES : grants
    ROLES ||--o{ ROLE_PERMISSIONS : maps
    PERMISSIONS ||--o{ ROLE_PERMISSIONS : defines
    USERS ||--o{ USER_SESSIONS : authenticates

    TENANTS ||--o{ CLINIC_SPECIALTIES : activates
    MEDICAL_SPECIALTIES ||--o{ CLINIC_SPECIALTIES : catalogs
    MEDICAL_SPECIALTIES ||--o{ SPECIALTY_MODULES : includes
    MEDICAL_SPECIALTIES ||--o{ SPECIALTY_TEMPLATES : provides

    TENANTS ||--o{ PATIENTS : manages
    PATIENTS ||--o{ PATIENT_CONTACTS : emergency_contacts
    PATIENTS ||--o{ PATIENT_ALLERGIES : allergies
    PATIENTS ||--o{ ATTACHMENTS : files

    TENANTS ||--o{ DOCTORS : staffs
    DOCTORS ||--o{ DOCTOR_SCHEDULES : schedules
    PATIENTS ||--o{ APPOINTMENTS : books
    DOCTORS ||--o{ APPOINTMENTS : attends
    APPOINTMENTS ||--o{ APPOINTMENT_SERVICES : bills_services

    PATIENTS ||--o{ MEDICAL_VISITS : visits
    MEDICAL_VISITS ||--o{ MEDICAL_RECORDS : documents
    MEDICAL_VISITS ||--o{ VITAL_SIGNS : measures
    MEDICAL_VISITS ||--o{ DIAGNOSES : codes
    PATIENTS ||--o{ SPECIALTY_EXAMINATIONS : undergoes
    MEDICAL_SPECIALTIES ||--o{ SPECIALTY_EXAMINATIONS : structures

    MEDICAL_VISITS ||--o{ PRESCRIPTIONS : prescribes
    PRESCRIPTIONS ||--o{ PRESCRIPTION_ITEMS : contains
    MEDICATIONS ||--o{ INVENTORY : stocked_in
    MEDICATIONS ||--o{ INVENTORY_MOVEMENTS : moves
    SUPPLIERS ||--o{ MEDICATIONS : supplies

    PATIENTS ||--o{ LABORATORY_ORDERS : orders_lab
    LABORATORY_ORDERS ||--o{ LABORATORY_RESULTS : yields
    PATIENTS ||--o{ RADIOLOGY_ORDERS : orders_rad

    PATIENTS ||--o{ IMAGING_STUDIES : imaged_in
    IMAGING_STUDIES ||--o{ MEDICAL_IMAGES : stores_originals
    MEDICAL_IMAGES ||--o{ IMAGING_ANNOTATIONS : annotated_with
    MEDICAL_IMAGES ||--o{ AI_GENERATED_IMAGES : source_for_simulation

    AI_MODELS ||--o{ AI_MODEL_VERSIONS : versions
    AI_MODEL_VERSIONS ||--o{ AI_MODEL_VALIDATIONS : validated_by
    AI_MODELS ||--o{ AI_REQUESTS : executes
    AI_REQUESTS ||--o{ AI_RESULTS : produces
    AI_RESULTS ||--o{ AI_REVIEWS : reviewed_by_doctor
    AI_RESULTS ||--o{ CLINICAL_RECOMMENDATIONS : explains
    CLINICAL_RECOMMENDATIONS ||--o{ CLINICAL_EVIDENCE : cites
    TENANTS ||--o{ DOCTOR_APPROVALS : signs_off
    TENANTS ||--o{ AI_AUDIT_LOGS : audits_ai

    PATIENTS ||--o{ INVOICES : billed
    INVOICES ||--o{ INVOICE_ITEMS : line_items
    INVOICES ||--o{ PAYMENTS : paid_via
    DOCTORS ||--o{ DOCTOR_COMMISSIONS : earns
    TENANTS ||--o{ EXPENSES : incurs
    TENANTS ||--o{ NOTIFICATIONS : alerts
    TENANTS ||--o{ AUDIT_LOGS : audits_security
```

---

## 2. Core Relational Invariants
- **Tenant Ownership (`tenant_id`)**: Every clinic-owned clinical, imaging, financial, inventory, and AI transaction table carries a `NOT NULL` foreign key to `tenants(id)` with `ON DELETE CASCADE` (for isolated tenant lifecycle cleanup) and composite `(tenant_id, ...)` indexes.
- **Original vs. Simulated Image Separation**: `medical_images` (`is_original = true`, `sha256_checksum`) never stores simulated pixels. All cosmetic/dental visual simulations live strictly in `ai_generated_images` referencing `source_image_id -> medical_images(id)` with mandatory `watermark_text`.
- **Physician Attestation Boundary**: `specialty_examinations`, `ai_results`, `clinical_recommendations`, and `ai_generated_images` track explicit human approval states backed by `ai_reviews` and `doctor_approvals`.
