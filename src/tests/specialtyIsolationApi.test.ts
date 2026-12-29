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

test('1. Single-Specialty Ophthalmology Registration: strictly provisions 1 specialty, auto-seeds doctor & schedule, and blocks disabled specialties with 403 SPECIALTY_NOT_ENABLED', async () => {
  const ts = Date.now();
  const ophthalEmail = `ophthal.solo.${ts}@hakeem-test.local`;
  createdUserEmails.push(ophthalEmail);

  const regRes = await apiCall('POST', '/api/auth/register-clinic', {
    body: {
      clinicNameAr: 'عيادة النور التخصصية للعيون والليزك',
      clinicNameEn: 'Al-Noor Eye & Lasik Clinic',
      ownerName: 'د. طارق منصور',
      email: ophthalEmail,
      password: 'OphthalSoloPassword#2026',
      phone: '01091112233',
      currency: 'EGP',
      practiceMode: 'SINGLE_SPECIALTY',
      primarySpecialtyCode: 'OPHTHALMOLOGY',
      // Even if extra codes are sent while practiceMode is SINGLE_SPECIALTY, server isolates strictly to OPHTHALMOLOGY
      additionalSpecialtyCodes: ['DENTISTRY', 'CARDIOLOGY'],
    },
  });

  assert.equal(regRes.status, 201);
  const token = regRes.data.sessionToken as string;
  const tenantId = regRes.data.tenant.id as number;
  createdTenantIds.push(tenantId);

  assert.equal(regRes.data.tenant.isSingleSpecialty, true);
  assert.equal(regRes.data.tenant.primarySpecialtyCode, 'OPHTHALMOLOGY');
  assert.deepEqual(regRes.data.tenant.enabledSpecialtyCodes, ['OPHTHALMOLOGY']);

  // Verify /api/auth/me preserves tenant specialty metadata
  const meRes = await apiCall('GET', '/api/auth/me', { token });
  assert.equal(meRes.status, 200);
  assert.equal(meRes.data.tenant.isSingleSpecialty, true);
  assert.deepEqual(meRes.data.tenant.enabledSpecialtyCodes, ['OPHTHALMOLOGY']);

  // Verify /api/specialties/catalog enables ONLY OPHTHALMOLOGY (1 of 12)
  const catRes = await apiCall('GET', '/api/specialties/catalog', { token });
  assert.equal(catRes.status, 200);
  const enabledInCatalog = catRes.data.specialties
    .filter((s: any) => s.clinicActivation?.isEnabled)
    .map((s: any) => s.code);
  assert.deepEqual(enabledInCatalog, ['OPHTHALMOLOGY']);

  // Verify owner doctor profile was auto-seeded for immediate clinical use
  const docsRes = await apiCall('GET', '/api/doctors', { token });
  assert.equal(docsRes.status, 200);
  assert.equal(docsRes.data.doctors.length, 1);
  const ownerDoctorId = docsRes.data.doctors[0].id as number;

  // Create an Ophthalmology patient
  const patRes = await apiCall('POST', '/api/patients', {
    token,
    body: {
      fullName: 'محمود مراجع العيون',
      gender: 'male',
      dateOfBirth: '1978-05-20',
      phone: '01094445566',
      allergies: 'Penicillin',
    },
  });
  assert.equal(patRes.status, 201);
  const patientId = patRes.data.patient.id as number;

  // Allowed: OPHTHALMOLOGY examination succeeds (201)
  const ophthalExamRes = await apiCall('POST', '/api/specialties/OPHTHALMOLOGY/examinations', {
    token,
    body: {
      patientId,
      doctorId: ownerDoctorId,
      chiefComplaint: 'إجهاد بصري وفحص ضغط العين',
      clinicalExamination: 'القرنية شفافة وضغط العين 18/17 مم زئبق',
      diagnosisCode: 'H40.0',
      diagnosisText: 'Glaucoma Suspect Follow-up',
      treatmentPlan: 'متابعة ضغط العين بعد 3 أشهر',
      structuredData: {
        visualAcuityOD: '6/6',
        visualAcuityOS: '6/9',
        iopOdMmHg: 18,
        iopOsMmHg: 17,
        slitLampExam: 'القرنية شفافة والحجرة الأمامية منتظمة',
        fundusFindings: 'القرص البصري سليم الحواف والشبكية ملتصقة',
      },
      approveNow: false,
    },
  });
  assert.equal(ophthalExamRes.status, 201);

  // Allowed: OPHTHALMOLOGY_ORTHO_METRICS quantitative workbench & universal Rx drug-allergy guardrail succeed (200)
  const ophthalWbRes = await apiCall('POST', '/api/ai-engine/specialty-workbench/analyze', {
    token,
    body: {
      patientId,
      workbenchType: 'OPHTHALMOLOGY_ORTHO_METRICS',
      generateAiDraft: false,
      ophthalOrthoInput: {
        iopRightMmHg: 22,
        iopLeftMmHg: 17,
        cupToDiscRight: 0.55,
        cupToDiscLeft: 0.4,
        activeRomDeg: 135,
        normalTargetRomDeg: 135,
      },
    },
  });
  assert.equal(ophthalWbRes.status, 200);

  const rxSafetyWbRes = await apiCall('POST', '/api/ai-engine/specialty-workbench/analyze', {
    token,
    body: {
      patientId,
      workbenchType: 'INTERNAL_MEDICINE_LABS_RX',
      generateAiDraft: false,
      internalMedicineInput: {
        labs: { creatinineMgDl: 2.2 },
        proposedMedications: ['Ibuprofen 400mg', 'Metformin 1000mg'],
      },
    },
  });
  assert.equal(rxSafetyWbRes.status, 200);
  assert.equal(rxSafetyWbRes.data.analysis.safetyConflicts.length >= 1, true);

  // Blocked (403 SPECIALTY_NOT_ENABLED): Unenabled specialties & Dental routes MUST reject server-side!
  const blockedEndpoints: Array<{ label: string; method: string; path: string; body?: unknown }> = [
    {
      label: 'POST Cardiology examination in Ophthalmology clinic',
      method: 'POST',
      path: '/api/specialties/CARDIOLOGY/examinations',
      body: {
        patientId,
        doctorId: ownerDoctorId,
        chiefComplaint: 'خفقان',
        clinicalExamination: 'نبض 80',
        diagnosisText: 'Palpitations',
        treatmentPlan: 'تخطيط قلب',
        structuredData: { nyhaClass: 'NYHA_I', ecgRhythm: 'NORMAL_SINUS' },
      },
    },
    {
      label: 'GET Cardiology examinations in Ophthalmology clinic',
      method: 'GET',
      path: '/api/specialties/CARDIOLOGY/examinations',
    },
    {
      label: 'POST Dentistry template in Ophthalmology clinic',
      method: 'POST',
      path: '/api/specialties/DENTISTRY/templates',
      body: {
        titleAr: 'قالب أسنان غير مصرح',
        chiefComplaintTemplate: 'ألم سن',
        examinationTemplate: 'فحص',
        assessmentTemplate: 'تسوس',
        planTemplate: 'حشو',
      },
    },
    {
      label: 'GET Dental FDI chart in Ophthalmology clinic',
      method: 'GET',
      path: `/api/dental/chart/${patientId}`,
    },
    {
      label: 'GET Dental treatment plans in Ophthalmology clinic',
      method: 'GET',
      path: '/api/dental/treatment-plans',
    },
    {
      label: 'GET Smile Design simulations in Ophthalmology clinic',
      method: 'GET',
      path: '/api/ai-engine/smile-design/simulations',
    },
    {
      label: 'POST Clinical Copilot for disabled CARDIOLOGY specialty',
      method: 'POST',
      path: '/api/ai-engine/clinical-copilot',
      body: {
        patientId,
        specialtyCode: 'CARDIOLOGY',
        clinicalQuestion: 'راجع تخطيط القلب',
      },
    },
    {
      label: 'POST Cardiology ECG workbench in Ophthalmology clinic',
      method: 'POST',
      path: '/api/ai-engine/specialty-workbench/analyze',
      body: {
        patientId,
        workbenchType: 'CARDIOLOGY_ECG_ECHO',
        generateAiDraft: false,
        cardiologyInput: {
          heartRateBpm: 80,
          qtIntervalMs: 420,
          systolicBp: 130,
          diastolicBp: 85,
          lvefPercent: 58,
          nyhaClass: 'NYHA_I',
        },
      },
    },
    {
      label: 'POST Voice Scribe for disabled DENTISTRY specialty',
      method: 'POST',
      path: '/api/ai-engine/voice-scribe',
      body: {
        patientId,
        doctorId: ownerDoctorId,
        specialtyCode: 'DENTISTRY',
        dictationText: 'تسوس بالسن 36 ويحتاج ترميم كومبوزيت',
      },
    },
  ];

  for (const check of blockedEndpoints) {
    const res = await apiCall(check.method, check.path, { token, body: check.body });
    assert.equal(
      res.status,
      403,
      `Expected 403 for [${check.label}], got ${res.status} (${JSON.stringify(res.data)})`,
    );
    assert.equal(
      res.data.code,
      'SPECIALTY_NOT_ENABLED',
      `Expected SPECIALTY_NOT_ENABLED code for [${check.label}], got ${JSON.stringify(res.data)}`,
    );
  }
});

test('2. Multi-Specialty Polyclinic Registration: provisions exact selected subset (CARDIOLOGY + INTERNAL_MEDICINE) and blocks unselected DENTISTRY', async () => {
  const ts = Date.now();
  const polyEmail = `cardio.im.poly.${ts}@hakeem-test.local`;
  createdUserEmails.push(polyEmail);

  const regRes = await apiCall('POST', '/api/auth/register-clinic', {
    body: {
      clinicNameAr: 'مركز القلب والباطنة التخصصي',
      clinicNameEn: 'Heart & Internal Medicine Polyclinic',
      ownerName: 'د. سلمى الكردي',
      email: polyEmail,
      password: 'PolyClinicPassword#2026',
      phone: '01097778899',
      currency: 'SAR',
      practiceMode: 'MULTI_SPECIALTY',
      primarySpecialtyCode: 'CARDIOLOGY',
      additionalSpecialtyCodes: ['INTERNAL_MEDICINE'],
    },
  });

  assert.equal(regRes.status, 201);
  const token = regRes.data.sessionToken as string;
  const tenantId = regRes.data.tenant.id as number;
  createdTenantIds.push(tenantId);

  assert.equal(regRes.data.tenant.isSingleSpecialty, false);
  assert.equal(regRes.data.tenant.primarySpecialtyCode, 'CARDIOLOGY');
  assert.deepEqual(regRes.data.tenant.enabledSpecialtyCodes, ['CARDIOLOGY', 'INTERNAL_MEDICINE']);

  const patRes = await apiCall('POST', '/api/patients', {
    token,
    body: {
      fullName: 'عبدالله مريض القلب والباطنة',
      gender: 'male',
      dateOfBirth: '1969-11-02',
      phone: '01092221100',
    },
  });
  assert.equal(patRes.status, 201);
  const patientId = patRes.data.patient.id as number;

  // Allowed: CARDIOLOGY_ECG_ECHO workbench succeeds (200)
  const cardioWb = await apiCall('POST', '/api/ai-engine/specialty-workbench/analyze', {
    token,
    body: {
      patientId,
      workbenchType: 'CARDIOLOGY_ECG_ECHO',
      generateAiDraft: false,
      cardiologyInput: {
        heartRateBpm: 82,
        qtIntervalMs: 424,
        systolicBp: 142,
        diastolicBp: 88,
        lvefPercent: 54,
        nyhaClass: 'NYHA_II',
      },
    },
  });
  assert.equal(cardioWb.status, 200);

  // Blocked: Dermatology ABCDE & Dental Treatment Plans remain disabled (403 SPECIALTY_NOT_ENABLED)
  const dermWb = await apiCall('POST', '/api/ai-engine/specialty-workbench/analyze', {
    token,
    body: {
      patientId,
      workbenchType: 'DERMATOLOGY_ABCDE',
      generateAiDraft: false,
      dermatologyInput: {
        asymmetry: true,
        borderIrregular: false,
        colorVariation: false,
        diameterMm: 4.5,
        evolvingSymptoms: false,
      },
    },
  });
  assert.equal(dermWb.status, 403);
  assert.equal(dermWb.data.code, 'SPECIALTY_NOT_ENABLED');

  const dentalPlans = await apiCall('GET', '/api/dental/treatment-plans', { token });
  assert.equal(dentalPlans.status, 403);
  assert.equal(dentalPlans.data.code, 'SPECIALTY_NOT_ENABLED');
});
