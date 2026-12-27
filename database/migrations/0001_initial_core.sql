-- ============================================================================
-- HAKEEM AI 2.0 — Foundational Non-Destructive PostgreSQL Migration Reference
-- File: database/migrations/0001_initial_core.sql
--
-- Note: Active schema synchronization in Google AI Studio is managed via
-- Drizzle ORM (`src/db/schema.ts` -> 58 live tables in Cloud SQL PostgreSQL).
-- Every statement below uses `IF NOT EXISTS` so running it against an existing
-- database preserves 100% of existing tenant, clinical, and financial data.
-- ============================================================================

CREATE TABLE IF NOT EXISTS tenants (
  id SERIAL PRIMARY KEY,
  name_ar VARCHAR(180) NOT NULL,
  name_en VARCHAR(180) NOT NULL,
  slug VARCHAR(120) NOT NULL UNIQUE,
  owner_email VARCHAR(200) NOT NULL,
  phone VARCHAR(40),
  address TEXT,
  currency VARCHAR(12) NOT NULL DEFAULT 'EGP',
  language VARCHAR(8) NOT NULL DEFAULT 'ar',
  timezone VARCHAR(60) NOT NULL DEFAULT 'Africa/Cairo',
  tax_rate NUMERIC(5,2) NOT NULL DEFAULT 0,
  status VARCHAR(24) NOT NULL DEFAULT 'ACTIVE',
  is_demo BOOLEAN NOT NULL DEFAULT FALSE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS medical_specialties (
  id SERIAL PRIMARY KEY,
  code VARCHAR(60) NOT NULL UNIQUE,
  name_ar VARCHAR(160) NOT NULL,
  name_en VARCHAR(160) NOT NULL,
  category VARCHAR(60) NOT NULL DEFAULT 'CLINICAL',
  icon_name VARCHAR(60) NOT NULL DEFAULT 'Stethoscope',
  description_ar TEXT,
  description_en TEXT,
  supports_medical_imaging BOOLEAN NOT NULL DEFAULT FALSE,
  supports_visual_simulation BOOLEAN NOT NULL DEFAULT FALSE,
  ai_capabilities_json JSONB NOT NULL DEFAULT '[]'::jsonb,
  default_form_schema_json JSONB NOT NULL DEFAULT '[]'::jsonb,
  is_core BOOLEAN NOT NULL DEFAULT TRUE,
  sort_order INTEGER NOT NULL DEFAULT 1,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS clinic_specialties (
  id SERIAL PRIMARY KEY,
  tenant_id INTEGER NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  medical_specialty_id INTEGER NOT NULL REFERENCES medical_specialties(id) ON DELETE CASCADE,
  is_enabled BOOLEAN NOT NULL DEFAULT TRUE,
  default_consultation_fee NUMERIC(12,2) NOT NULL DEFAULT 500,
  default_duration_min INTEGER NOT NULL DEFAULT 30,
  custom_config_json JSONB NOT NULL DEFAULT '{}'::jsonb,
  activated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT clinic_specialties_tenant_spec_uniq UNIQUE (tenant_id, medical_specialty_id)
);

CREATE TABLE IF NOT EXISTS ai_models (
  id SERIAL PRIMARY KEY,
  code VARCHAR(80) NOT NULL UNIQUE,
  name VARCHAR(180) NOT NULL,
  provider VARCHAR(60) NOT NULL,
  task_category VARCHAR(60) NOT NULL,
  specialty_code VARCHAR(60),
  intended_use TEXT NOT NULL,
  known_limitations TEXT NOT NULL,
  validation_status VARCHAR(40) NOT NULL DEFAULT 'UNVALIDATED_BLOCKED',
  requires_human_review BOOLEAN NOT NULL DEFAULT TRUE,
  is_enabled BOOLEAN NOT NULL DEFAULT FALSE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
