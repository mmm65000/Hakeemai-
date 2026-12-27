-- ============================================================================
-- HAKEEM AI 2.0 — PostgreSQL Row-Level Security (RLS) Tenant Isolation Policies
-- File: database/policies/001_rls_tenant_isolation.sql
--
-- Usage (Production Hardening with Least-Privilege Runtime Role):
--   1. Run as Cloud SQL admin / migration user.
--   2. Connect the Node.js application using a non-superuser role
--      (e.g. hakeem_app_runtime WITH LOGIN NOBYPASSRLS) and set:
--      SET LOCAL app.tenant_id = '<verified_tenant_id>'; inside tenant transactions.
-- ============================================================================

DO $$
DECLARE
  tbl TEXT;
  tenant_tables TEXT[] := ARRAY[
    'branches',
    'patients',
    'doctors',
    'appointments',
    'medical_visits',
    'medical_records',
    'vital_signs',
    'diagnoses',
    'prescriptions',
    'medications',
    'inventory',
    'inventory_movements',
    'laboratory_orders',
    'radiology_orders',
    'invoices',
    'payments',
    'expenses',
    'doctor_commissions',
    'clinic_specialties',
    'specialty_examinations',
    'imaging_studies',
    'medical_images',
    'imaging_annotations',
    'ai_requests',
    'ai_results',
    'ai_generated_images',
    'ai_reviews',
    'clinical_recommendations',
    'clinical_evidence',
    'doctor_approvals',
    'ai_audit_logs',
    'audit_logs'
  ];
BEGIN
  FOREACH tbl IN ARRAY tenant_tables LOOP
    EXECUTE format('ALTER TABLE %I ENABLE ROW LEVEL SECURITY;', tbl);
    EXECUTE format('ALTER TABLE %I FORCE ROW LEVEL SECURITY;', tbl);
    EXECUTE format('DROP POLICY IF EXISTS hakeem_tenant_isolation_policy ON %I;', tbl);
    EXECUTE format(
      'CREATE POLICY hakeem_tenant_isolation_policy ON %I
         USING (tenant_id = NULLIF(current_setting(''app.tenant_id'', true), '''')::integer)
         WITH CHECK (tenant_id = NULLIF(current_setting(''app.tenant_id'', true), '''')::integer);',
      tbl
    );
  END LOOP;
END $$;
