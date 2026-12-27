import test from 'node:test';
import assert from 'node:assert/strict';
import type { Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import * as dotenv from 'dotenv';
import { inArray } from 'drizzle-orm';
import { createApiApp } from '../apiApp.ts';
import { db, pool } from '../db/index.ts';
import { tenants, users } from '../db/schema.ts';

dotenv.config();

let server: Server;
let baseUrl = '';
const createdTenantIds: number[] = [];
const createdUserEmails: string[] = [];

async function apiCall<T = Record<string, any>>(
  method: string,
  path: string,
  options: {
    token?: string;
    body?: unknown;
    headers?: Record<string, string>;
  } = {},
): Promise<{ status: number; data: T }> {
  const headers: Record<string, string> = {
    ...(options.body !== undefined ? { 'Content-Type': 'application/json' } : {}),
    ...(options.token ? { Authorization: `Bearer ${options.token}` } : {}),
    ...(options.headers ?? {}),
  };

  const response = await fetch(`${baseUrl}${path}`, {
    method,
    headers,
    body: options.body !== undefined ? JSON.stringify(options.body) : undefined,
  });

  const text = await response.text();
  let data: any = {};
  try {
    data = text ? JSON.parse(text) : {};
  } catch {
    data = { raw: text };
  }
  return { status: response.status, data };
}

test.before(async () => {
  const app = createApiApp();
  await new Promise<void>((resolve) => {
    server = app.listen(0, '127.0.0.1', () => resolve());
  });
  const addr = server.address() as AddressInfo;
  baseUrl = `http://127.0.0.1:${addr.port}`;
});

test.after(async () => {
  try {
    if (createdUserEmails.length > 0) {
      await db.delete(users).where(inArray(users.email, createdUserEmails));
    }
    if (createdTenantIds.length > 0) {
      await db.delete(tenants).where(inArray(tenants.id, createdTenantIds));
    }
  } finally {
    if (server) {
      await new Promise<void>((resolve) => server.close(() => resolve()));
    }
    await pool.end();
  }
});

test('1. HAKEEM AI 2.0 Schema Verification: all 58 PostgreSQL tables (39 Core + 19 Multi-Specialty & AI Governance) exist', async () => {
  const expectedNewTables = [
    'ai_audit_logs',
    'ai_generated_images',
    'ai_model_validations',
    'ai_model_versions',
    'ai_models',
    'ai_requests',
    'ai_results',
    'ai_reviews',
    'clinic_specialties',
    'clinical_evidence',
    'clinical_recommendations',
    'doctor_approvals',
    'imaging_annotations',
    'imaging_studies',
    'medical_images',
    'medical_specialties',
    'specialty_examinations',
    'specialty_modules',
    'specialty_templates',
  ];

  const tablesRes = await pool.query<{ table_name: string }>(
    `SELECT table_name FROM information_schema.tables WHERE table_schema = 'public' ORDER BY table_name`,
  );
  const actualTables = tablesRes.rows.map((r) => r.table_name);
  assert.equal(actualTables.length >= 58, true, `Expected >= 58 tables, found ${actualTables.length}`);

  for (const tbl of expectedNewTables) {
    assert.equal(actualTables.includes(tbl), true, `Missing HAKEEM 2.0 table: ${tbl}`);
  }
});

test('2. Multi-Specialty Activation, Examination Lifecycle, Physician Approval -> Unified EMR Sync, Anti-IDOR & RBAC Confidentiality', async () => {
  const ts = Date.now();
  const alphaEmail = `spec.alpha.${ts}@hakeem-test.local`;
  const betaEmail = `spec.beta.${ts}@hakeem-test.local`;
  createdUserEmails.push(alphaEmail, betaEmail);

  // Register Clinic SpecAlpha & Clinic SpecBeta
  const regAlpha = await apiCall('POST', '/api/auth/register-clinic', {
    body: {
      clinicNameAr: 'مركز ألفا متعدد التخصصات',
      clinicNameEn: 'SpecAlpha Polyclinic',
      ownerName: 'د. مازن ألفا',
      email: alphaEmail,
      password: 'SpecAlphaPassword#2026',
      phone: '01081112222',
      currency: 'EGP',
    },
  });
  assert.equal(regAlpha.status, 201);
  const alphaToken = regAlpha.data.sessionToken as string;
  const alphaTenantId = regAlpha.data.tenant.id as number;
  createdTenantIds.push(alphaTenantId);

  const regBeta = await apiCall('POST', '/api/auth/register-clinic', {
    body: {
      clinicNameAr: 'مركز بيتا للأسنان والقلب',
      clinicNameEn: 'SpecBeta Medical Center',
      ownerName: 'د. رانيا بيتا',
      email: betaEmail,
      password: 'SpecBetaPassword#2026',
      phone: '01083334444',
      currency: 'SAR',
    },
  });
  assert.equal(regBeta.status, 201);
  const betaToken = regBeta.data.sessionToken as string;
  const betaTenantId = regBeta.data.tenant.id as number;
  createdTenantIds.push(betaTenantId);

  // 1. Catalog returns all 12 specialties + AI governance models
  const catAlpha = await apiCall('GET', '/api/specialties/catalog', { token: alphaToken });
  assert.equal(catAlpha.status, 200);
  assert.equal(catAlpha.data.specialties.length, 12);
  assert.equal(catAlpha.data.aiGovernanceModels.length >= 3, true);

  // 2. Clinic Owner enables multiple specialties (DENTISTRY, CARDIOLOGY, DERMATOLOGY, COSMETIC_MEDICINE)
  const actRes = await apiCall('PUT', '/api/specialties/clinic-activation', {
    token: alphaToken,
    body: {
      items: [
        { code: 'DENTISTRY', isEnabled: true, defaultConsultationFee: 700, defaultDurationMin: 30 },
        { code: 'CARDIOLOGY', isEnabled: true, defaultConsultationFee: 850, defaultDurationMin: 30 },
        { code: 'DERMATOLOGY', isEnabled: true, defaultConsultationFee: 600, defaultDurationMin: 20 },
        { code: 'COSMETIC_MEDICINE', isEnabled: true, defaultConsultationFee: 900, defaultDurationMin: 30 },
      ],
    },
  });
  assert.equal(actRes.status, 200);
  assert.equal(actRes.data.ok, true);

  // Attempting to disable ALL 12 specialties is rejected with 400
  const allTwelveCodes = catAlpha.data.specialties.map((s: any) => ({
    code: s.code,
    isEnabled: false,
  }));
  const disableAllRes = await apiCall('PUT', '/api/specialties/clinic-activation', {
    token: alphaToken,
    body: { items: allTwelveCodes },
  });
  assert.equal(disableAllRes.status, 400);

  // Sync check: legacy /api/directory now exposes the newly activated specialties for doctors & appointments!
  const alphaDir = await apiCall('GET', '/api/directory', { token: alphaToken });
  assert.equal(alphaDir.status, 200);
  assert.equal(
    alphaDir.data.specialties.some((s: any) => s.nameEn === 'Cardiology' && s.isActive === true),
    true,
  );
  const alphaMainBranchId = alphaDir.data.branches[0].id as number;
  const alphaDentalLegacySpec = alphaDir.data.specialties.find((s: any) => s.nameEn === 'Dentistry');
  assert.ok(alphaDentalLegacySpec);

  // Seed Doctor & Patient in Alpha and Beta
  const alphaDocRes = await apiCall('POST', '/api/doctors', {
    token: alphaToken,
    body: {
      fullName: 'د. هاني أسنان ألفا',
      qualification: 'استشاري تجميل وجراحة الأسنان',
      specialtyId: alphaDentalLegacySpec.id,
      branchId: alphaMainBranchId,
      phone: '01071112222',
      consultationFee: 700,
      revenueSharePercent: 40,
    },
  });
  assert.equal(alphaDocRes.status, 201);
  const alphaDoctorId = alphaDocRes.data.doctor.id as number;

  const alphaPatRes = await apiCall('POST', '/api/patients', {
    token: alphaToken,
    body: {
      fullName: 'ياسمين مريضة أسنان ألفا',
      gender: 'female',
      dateOfBirth: '1994-09-14',
      phone: '01073334444',
      bloodType: 'O+',
    },
  });
  assert.equal(alphaPatRes.status, 201);
  const alphaPatientId = alphaPatRes.data.patient.id as number;

  const betaDir = await apiCall('GET', '/api/directory', { token: betaToken });
  const betaDocRes = await apiCall('POST', '/api/doctors', {
    token: betaToken,
    body: {
      fullName: 'د. سامر بيتا',
      qualification: 'استشاري قلب',
      specialtyId: betaDir.data.specialties[0].id,
      branchId: betaDir.data.branches[0].id,
      phone: '01075556666',
      consultationFee: 800,
      revenueSharePercent: 45,
    },
  });
  assert.equal(betaDocRes.status, 201);
  const betaDoctorId = betaDocRes.data.doctor.id as number;

  const betaPatRes = await apiCall('POST', '/api/patients', {
    token: betaToken,
    body: {
      fullName: 'خالد مريض بيتا السري',
      gender: 'male',
      dateOfBirth: '1980-02-10',
      phone: '01078889999',
    },
  });
  assert.equal(betaPatRes.status, 201);
  const betaPatientId = betaPatRes.data.patient.id as number;

  // Create Beta custom template & Beta specialty examination (IDOR targets)
  const betaTplRes = await apiCall('POST', '/api/specialties/CARDIOLOGY/templates', {
    token: betaToken,
    body: {
      titleAr: 'قالب بيتا الخاص للقلب',
      chiefComplaintTemplate: 'خفقان بيتا',
      examinationTemplate: 'فحص بيتا',
      assessmentTemplate: 'تقييم بيتا',
      planTemplate: 'خطة بيتا',
    },
  });
  assert.equal(betaTplRes.status, 201);
  const betaTemplateId = betaTplRes.data.template.id as number;

  const betaExamRes = await apiCall('POST', '/api/specialties/CARDIOLOGY/examinations', {
    token: betaToken,
    body: {
      patientId: betaPatientId,
      doctorId: betaDoctorId,
      chiefComplaint: 'ألم صدري مع المجهود',
      clinicalExamination: 'ضغط الدم 145/90، نبض منتظم',
      diagnosisCode: 'I20.9',
      diagnosisText: 'Angina Pectoris',
      treatmentPlan: 'تخطيط قلب بالمجهود وإيكو',
      structuredData: {
        nyhaClass: 'NYHA_II',
        ecgRhythm: 'ISCHEMIC_STT',
        heartRateBpm: 86,
        lvefPercent: 56,
      },
      approveNow: false,
    },
  });
  assert.equal(betaExamRes.status, 201);
  const betaExamId = betaExamRes.data.examination.id as number;

  // 3. Dentistry Draft -> Edit -> Physician Approval -> Unified EMR Sync in Clinic Alpha
  const badDentalExam = await apiCall('POST', '/api/specialties/DENTISTRY/examinations', {
    token: alphaToken,
    body: {
      patientId: alphaPatientId,
      doctorId: alphaDoctorId,
      chiefComplaint: 'ألم بالأسنان',
      clinicalExamination: 'نخر سطحي',
      diagnosisText: 'Dental Caries',
      treatmentPlan: 'حشو تجميلي',
      structuredData: {
        targetTeeth: [], // Empty required FDI teeth -> must fail 400!
        procedureCategory: 'RESTORATIVE',
      },
    },
  });
  assert.equal(badDentalExam.status, 400);

  const alphaDraftRes = await apiCall('POST', '/api/specialties/DENTISTRY/examinations', {
    token: alphaToken,
    body: {
      patientId: alphaPatientId,
      doctorId: alphaDoctorId,
      chiefComplaint: 'استشارة تجميل ابتسامة القوس العلوي',
      clinicalExamination: 'فراغات بسيطة بين 11 و 21 ولثة سليمة تماماً',
      clinicalAssessment: 'مناسبة لقشور الفينير المحافظة',
      diagnosisCode: 'K07.3',
      diagnosisText: 'Diastema & Aesthetic Anterior Discoloration',
      treatmentPlan: 'تصميم ابتسامة رقمي وتحضير فينير 13–23',
      structuredData: {
        targetTeeth: ['13', '12', '11', '21', '22', '23'],
        procedureCategory: 'SMILE_DESIGN_VENEERS',
        periodontalStatus: 'HEALTHY',
        occlusionClass: 'CLASS_I',
        dmftScore: 1,
        currentShade: 'A3',
        targetShade: 'BL2',
        radiographType: 'PANORAMIC',
      },
      approveNow: false,
    },
  });
  assert.equal(alphaDraftRes.status, 201);
  const alphaExamId = alphaDraftRes.data.examination.id as number;
  assert.equal(alphaDraftRes.data.examination.encounterStatus, 'DRAFT');
  assert.equal(alphaDraftRes.data.examination.visitId, null);

  // Approve draft examination -> must transition to DOCTOR_APPROVED and create unified EMR visit + record + doctor_approvals
  const approveRes = await apiCall('POST', `/api/specialties/examinations/${alphaExamId}/approve`, {
    token: alphaToken,
    body: {
      clinicalAttestation: 'تمت المراجعة السريرية الشاملة واعتماد خطة تجميل الأسنان 13–23.',
    },
  });
  assert.equal(approveRes.status, 200);
  assert.equal(approveRes.data.examination.encounterStatus, 'DOCTOR_APPROVED');
  assert.equal(typeof approveRes.data.visitId, 'number');
  assert.equal(typeof approveRes.data.emrRecordId, 'number');

  // Verify unified EMR patient full profile now contains the synced visit & record!
  const alphaPatFull = await apiCall('GET', `/api/patients/${alphaPatientId}/full`, {
    token: alphaToken,
  });
  assert.equal(alphaPatFull.status, 200);
  assert.equal(alphaPatFull.data.records.length, 1);
  assert.equal(
    alphaPatFull.data.records[0].medicalNotes.includes('13, 12, 11, 21, 22, 23'),
    true,
  );

  // Cross-specialty patient endpoint returns the Dentistry record
  const patSpecRecords = await apiCall('GET', `/api/patients/${alphaPatientId}/specialty-records`, {
    token: alphaToken,
  });
  assert.equal(patSpecRecords.status, 200);
  assert.equal(patSpecRecords.data.specialtyExaminations.length, 1);
  assert.equal(patSpecRecords.data.specialtyExaminations[0].specialtyCode, 'DENTISTRY');

  // System templates cannot be deleted (400), custom templates CAN be created & deleted
  const dentTemplates = await apiCall('GET', '/api/specialties/DENTISTRY/templates', {
    token: alphaToken,
  });
  assert.equal(dentTemplates.status, 200);
  const sysTpl = dentTemplates.data.templates.find((t: any) => t.isSystemDefault);
  assert.ok(sysTpl);
  assert.equal(
    (await apiCall('DELETE', `/api/specialties/templates/${sysTpl.id}`, { token: alphaToken })).status,
    400,
  );

  const customAlphaTpl = await apiCall('POST', '/api/specialties/DENTISTRY/templates', {
    token: alphaToken,
    body: {
      titleAr: 'قالب زراعة فورية ألفا',
      chiefComplaintTemplate: 'فقد سن تعويضي',
      examinationTemplate: 'كثافة عظمية جيدة',
      assessmentTemplate: 'مناسب لزراعة فورية',
      planTemplate: 'غرسة تيتانيوم',
      structuredDefaults: { targetTeeth: ['36'], procedureCategory: 'IMPLANTOLOGY' },
    },
  });
  assert.equal(customAlphaTpl.status, 201);
  assert.equal(
    (
      await apiCall('DELETE', `/api/specialties/templates/${customAlphaTpl.data.template.id}`, {
        token: alphaToken,
      })
    ).status,
    200,
  );

  // 4. ANTI-IDOR ATTACK MATRIX across Multi-Specialty Endpoints (Alpha -> Beta IDs MUST ALL RETURN 404!)
  const idorChecks: Array<{ label: string; method: string; path: string; body?: unknown }> = [
    {
      label: 'GET Beta specialty examination by ID',
      method: 'GET',
      path: `/api/specialties/examinations/${betaExamId}`,
    },
    {
      label: 'PUT Beta specialty examination by ID',
      method: 'PUT',
      path: `/api/specialties/examinations/${betaExamId}`,
      body: { diagnosisText: 'Tampered Diagnosis' },
    },
    {
      label: 'POST approve Beta specialty examination by ID',
      method: 'POST',
      path: `/api/specialties/examinations/${betaExamId}/approve`,
      body: {},
    },
    {
      label: 'DELETE Beta custom template by ID',
      method: 'DELETE',
      path: `/api/specialties/templates/${betaTemplateId}`,
    },
    {
      label: 'GET Beta patient specialty records',
      method: 'GET',
      path: `/api/patients/${betaPatientId}/specialty-records`,
    },
    {
      label: 'GET Alpha examinations filtered by Beta patientId',
      method: 'GET',
      path: `/api/specialties/CARDIOLOGY/examinations?patientId=${betaPatientId}`,
    },
    {
      label: 'POST Alpha examination injecting Beta patientId',
      method: 'POST',
      path: '/api/specialties/DENTISTRY/examinations',
      body: {
        patientId: betaPatientId,
        doctorId: alphaDoctorId,
        chiefComplaint: 'محاولة اختراق',
        clinicalExamination: 'فحص',
        diagnosisText: 'Caries',
        treatmentPlan: 'حشو',
        structuredData: { targetTeeth: ['11'], procedureCategory: 'RESTORATIVE' },
      },
    },
    {
      label: 'POST Alpha examination injecting Beta doctorId',
      method: 'POST',
      path: '/api/specialties/DENTISTRY/examinations',
      body: {
        patientId: alphaPatientId,
        doctorId: betaDoctorId,
        chiefComplaint: 'محاولة اختراق طبيب',
        clinicalExamination: 'فحص',
        diagnosisText: 'Caries',
        treatmentPlan: 'حشو',
        structuredData: { targetTeeth: ['11'], procedureCategory: 'RESTORATIVE' },
      },
    },
    {
      label: 'POST Alpha examination injecting Beta custom templateId',
      method: 'POST',
      path: '/api/specialties/CARDIOLOGY/examinations',
      body: {
        patientId: alphaPatientId,
        doctorId: alphaDoctorId,
        templateId: betaTemplateId,
        chiefComplaint: 'محاولة قالب خارجي',
        clinicalExamination: 'فحص',
        diagnosisText: 'HTN',
        treatmentPlan: 'متابعة',
        structuredData: { nyhaClass: 'NYHA_I', ecgRhythm: 'NORMAL_SINUS' },
      },
    },
  ];

  for (const check of idorChecks) {
    const res = await apiCall(check.method, check.path, { token: alphaToken, body: check.body });
    assert.equal(
      res.status,
      404,
      `Multi-Specialty IDOR check failed [${check.label}]: expected 404, got ${res.status} (${JSON.stringify(res.data)})`,
    );
  }

  // Verify Beta custom template does NOT leak into Alpha's template listing
  const alphaCardioTpls = await apiCall('GET', '/api/specialties/CARDIOLOGY/templates', {
    token: alphaToken,
  });
  assert.equal(
    alphaCardioTpls.data.templates.some((t: any) => t.id === betaTemplateId),
    false,
  );

  // 5. RBAC CLINICAL CONFIDENTIALITY: Accountant & Receptionist blocked from specialty clinical records!
  const accEmail = `spec.acc.${ts}@hakeem-test.local`;
  const recEmail = `spec.rec.${ts}@hakeem-test.local`;
  createdUserEmails.push(accEmail, recEmail);

  for (const st of [
    { fullName: 'محاسب التخصصات', email: accEmail, primaryRole: 'ACCOUNTANT' },
    { fullName: 'استقبال التخصصات', email: recEmail, primaryRole: 'RECEPTIONIST' },
  ]) {
    const r = await apiCall('POST', '/api/staff', {
      token: alphaToken,
      body: { ...st, password: 'StaffSpecPassword#2026', branchId: alphaMainBranchId },
    });
    assert.equal(r.status, 201);
  }

  const accLogin = await apiCall('POST', '/api/auth/login', {
    body: { email: accEmail, password: 'StaffSpecPassword#2026' },
  });
  const recLogin = await apiCall('POST', '/api/auth/login', {
    body: { email: recEmail, password: 'StaffSpecPassword#2026' },
  });
  const accToken = accLogin.data.sessionToken as string;
  const recToken = recLogin.data.sessionToken as string;

  // Non-clinical roles receive 403 on specialty examinations & clinic-activation
  assert.equal(
    (await apiCall('GET', '/api/specialties/DENTISTRY/examinations', { token: accToken })).status,
    403,
  );
  assert.equal(
    (await apiCall('GET', `/api/specialties/examinations/${alphaExamId}`, { token: recToken })).status,
    403,
  );
  assert.equal(
    (await apiCall('GET', `/api/patients/${alphaPatientId}/specialty-records`, { token: accToken }))
      .status,
    403,
  );
  assert.equal(
    (
      await apiCall('PUT', '/api/specialties/clinic-activation', {
        token: recToken,
        body: { items: [{ code: 'DENTISTRY', isEnabled: true }] },
      })
    ).status,
    403,
  );

  // Receptionist viewing specialty dashboard gets aggregate operational KPIs ONLY, with clinicalRestricted=true & redacted revenueSharePercent
  const recSpecDash = await apiCall('GET', '/api/specialties/DENTISTRY/dashboard', {
    token: recToken,
  });
  assert.equal(recSpecDash.status, 200);
  assert.equal(recSpecDash.data.clinicalRestricted, true);
  assert.equal(recSpecDash.data.recentExaminations.length, 0);
  assert.equal(recSpecDash.data.doctors[0].revenueSharePercent, '0');
});
