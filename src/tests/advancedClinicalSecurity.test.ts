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

test('32-Tooth FDI Chart, Phased Dental Plans, Patient Consents, Health Intelligence Timeline, Executive Briefing, Anti-IDOR & RBAC', async () => {
  const ts = Date.now();
  const alphaOwnerEmail = `adv.alpha.${ts}@hakeem-test.local`;
  const betaOwnerEmail = `adv.beta.${ts}@hakeem-test.local`;
  const alphaAcctEmail = `adv.acct.${ts}@hakeem-test.local`;
  createdUserEmails.push(alphaOwnerEmail, betaOwnerEmail, alphaAcctEmail);

  // 1. Register Isolated Clinics Alpha & Beta
  const regAlpha = await apiCall('POST', '/api/auth/register-clinic', {
    body: {
      clinicNameAr: 'مركز ألفا لطب الأسنان الذكي',
      clinicNameEn: 'Alpha Smart Dental Center',
      ownerName: 'د. مروان ألفا',
      email: alphaOwnerEmail,
      password: 'AlphaAdvPassword#2026',
      phone: '01092220001',
      currency: 'EGP',
    },
  });
  assert.equal(regAlpha.status, 201);
  const alphaToken = regAlpha.data.sessionToken as string;
  const alphaTenantId = regAlpha.data.tenant.id as number;
  createdTenantIds.push(alphaTenantId);

  const regBeta = await apiCall('POST', '/api/auth/register-clinic', {
    body: {
      clinicNameAr: 'مركز بيتا الطبي المستقل',
      clinicNameEn: 'Beta Independent Clinic',
      ownerName: 'د. هاني بيتا',
      email: betaOwnerEmail,
      password: 'BetaAdvPassword#2026',
      phone: '01092220002',
      currency: 'EGP',
    },
  });
  assert.equal(regBeta.status, 201);
  const betaToken = regBeta.data.sessionToken as string;
  const betaTenantId = regBeta.data.tenant.id as number;
  createdTenantIds.push(betaTenantId);

  // 2. Create Doctor, Patient, and Accountant Staff in Clinic Alpha
  const alphaDocRes = await apiCall('POST', '/api/doctors', {
    token: alphaToken,
    body: {
      fullName: 'د. ندى استشاري الأسنان',
      qualification: 'استشاري طب وتجميل الأسنان',
      experienceYears: 9,
      phone: '01092221111',
      consultationFee: 600,
      revenueSharePercent: 40,
    },
  });
  assert.equal(alphaDocRes.status, 201);
  const alphaDoctorId = alphaDocRes.data.doctor.id as number;

  const alphaPatRes = await apiCall('POST', '/api/patients', {
    token: alphaToken,
    body: {
      fullName: 'ريم محمود اختبار',
      phone: '01092223333',
      gender: 'female',
      dateOfBirth: '1994-06-15',
      bloodType: 'O+',
    },
  });
  assert.equal(alphaPatRes.status, 201);
  const alphaPatientId = alphaPatRes.data.patient.id as number;

  const createAcct = await apiCall('POST', '/api/staff', {
    token: alphaToken,
    body: {
      fullName: 'سامح المحاسب',
      email: alphaAcctEmail,
      password: 'AcctAdvPassword#2026',
      primaryRole: 'ACCOUNTANT',
    },
  });
  assert.equal(createAcct.status, 201);

  const loginAcct = await apiCall('POST', '/api/auth/login', {
    body: {
      email: alphaAcctEmail,
      password: 'AcctAdvPassword#2026',
    },
  });
  assert.equal(loginAcct.status, 200);
  const acctToken = loginAcct.data.sessionToken as string;

  // 3. Test Patient Informed Consent Creation & Retrieval
  const consentRes = await apiCall('POST', '/api/consents', {
    token: alphaToken,
    body: {
      patientId: alphaPatientId,
      consentType: 'DENTAL_TREATMENT_PLAN',
      consentTitle: 'موافقة مستنيرة لخطة تجميل القوس العلوي',
      consentStatement:
        'أوافق على خطة العلاج المرحلية وأدرك أن المحاكاة التقويمية والابتسامة توضيحية فقط.',
      grantedByName: 'ريم محمود اختبار',
    },
  });
  assert.equal(consentRes.status, 201);
  const consentId = consentRes.data.consent.id as number;

  // 4. Test Interactive 32-Tooth FDI Dental Chart Validation & DMFT Calculation
  const invalidTooth = await apiCall('PUT', `/api/dental/chart/${alphaPatientId}/tooth`, {
    token: alphaToken,
    body: {
      toothNumber: '99',
      conditionCode: 'CARIES',
      surfaces: ['O'],
    },
  });
  assert.equal(invalidTooth.status, 400);

  const updateTooth26 = await apiCall('PUT', `/api/dental/chart/${alphaPatientId}/tooth`, {
    token: alphaToken,
    body: {
      toothNumber: '26',
      conditionCode: 'CARIES',
      surfaces: ['M', 'O'],
      periodontalPocketMm: 3.0,
      mobilityGrade: 0,
      doctorId: alphaDoctorId,
      clinicalNotes: 'تسوس إطباقي إنسي يحتاج حشوة كومبوزيت.',
    },
  });
  assert.equal(updateTooth26.status, 200);
  assert.equal(updateTooth26.data.summary.decayedCount, 1);
  assert.equal(updateTooth26.data.summary.dmftIndex, 1);

  const updateTooth11 = await apiCall('PUT', `/api/dental/chart/${alphaPatientId}/tooth`, {
    token: alphaToken,
    body: {
      toothNumber: '11',
      conditionCode: 'ORTHODONTIC_TARGET',
      surfaces: ['M'],
      shadeCode: 'A2',
      doctorId: alphaDoctorId,
    },
  });
  assert.equal(updateTooth11.status, 200);
  assert.equal(updateTooth11.data.summary.orthodonticTargetCount, 1);

  // 5. Test Phased Dental Treatment Plan Creation, Phase Status Update & Physician Approval
  const createPlanRes = await apiCall('POST', '/api/dental/treatment-plans', {
    token: alphaToken,
    body: {
      patientId: alphaPatientId,
      doctorId: alphaDoctorId,
      consentId,
      planTitle: 'خطة ترميم السن 26 وتجميل القواطع الأمامية',
      clinicalDiagnosis: 'تسوس إطباقي بالرحى 26 وفراغ أمامي 1.4 مم',
      phases: [
        {
          phaseOrder: 1,
          phaseTitle: 'المرحلة الترميمية',
          toothNumber: '26',
          procedureCode: 'D2392',
          procedureName: 'حشوة كومبوزيت MO للسن 26',
          estimatedFee: 1500,
          status: 'PLANNED',
        },
        {
          phaseOrder: 2,
          phaseTitle: 'المرحلة التجميلية',
          toothNumber: '11-21',
          procedureCode: 'D2962',
          procedureName: 'قشور خزفية لإغلاق الفراغ الوسطي',
          estimatedFee: 9000,
          status: 'PLANNED',
        },
      ],
      includeOrthodonticRoadmap: true,
      orthodonticTargetTeeth: ['11', '21'],
      discrepancyMm: 1.4,
    },
  });
  assert.equal(createPlanRes.status, 201);
  const alphaPlanId = createPlanRes.data.plan.id as number;
  assert.equal(createPlanRes.data.metrics.totalEstimatedCost, 10500);
  assert.equal(createPlanRes.data.plan.orthodonticStagesJson.length, 4);

  const patchPhase = await apiCall(
    'PATCH',
    `/api/dental/treatment-plans/${alphaPlanId}/phase-status`,
    {
      token: alphaToken,
      body: { phaseOrder: 1, status: 'COMPLETED' },
    },
  );
  assert.equal(patchPhase.status, 200);
  assert.equal(patchPhase.data.metrics.completionPercent, 50);

  const approvePlan = await apiCall(
    'POST',
    `/api/dental/treatment-plans/${alphaPlanId}/approve`,
    {
      token: alphaToken,
      body: {},
    },
  );
  assert.equal(approvePlan.status, 200);
  assert.equal(approvePlan.data.plan.status, 'DOCTOR_APPROVED');

  // 6. Test Longitudinal Patient Health Intelligence Timeline & Executive Briefing
  const timelineRes = await apiCall(
    'GET',
    `/api/patients/${alphaPatientId}/health-intelligence`,
    { token: alphaToken },
  );
  assert.equal(timelineRes.status, 200);
  assert.equal(timelineRes.data.patient.id, alphaPatientId);
  assert.equal(timelineRes.data.dentalSummary.dmftIndex, 1);
  assert.ok(timelineRes.data.timeline.length >= 1);

  const briefingOwner = await apiCall('GET', '/api/executive-briefing', {
    token: alphaToken,
  });
  assert.equal(briefingOwner.status, 200);
  assert.equal(typeof briefingOwner.data.metrics.pendingPhysicianAiReviews, 'number');

  // 7. Cross-Tenant Anti-IDOR Verification: Clinic Beta CANNOT access or mutate Clinic Alpha resources
  const idorChartGet = await apiCall('GET', `/api/dental/chart/${alphaPatientId}`, {
    token: betaToken,
  });
  assert.equal(idorChartGet.status, 404);

  const idorChartPut = await apiCall('PUT', `/api/dental/chart/${alphaPatientId}/tooth`, {
    token: betaToken,
    body: { toothNumber: '11', conditionCode: 'MISSING', surfaces: [] },
  });
  assert.equal(idorChartPut.status, 404);

  const idorPlanApprove = await apiCall(
    'POST',
    `/api/dental/treatment-plans/${alphaPlanId}/approve`,
    { token: betaToken, body: {} },
  );
  assert.equal(idorPlanApprove.status, 404);

  const idorTimeline = await apiCall(
    'GET',
    `/api/patients/${alphaPatientId}/health-intelligence`,
    { token: betaToken },
  );
  assert.equal(idorTimeline.status, 404);

  // 8. RBAC Verification: ACCOUNTANT blocked from clinical FDI chart, consents, voice scribe & patient timeline
  const rbacChart = await apiCall('GET', `/api/dental/chart/${alphaPatientId}`, {
    token: acctToken,
  });
  assert.equal(rbacChart.status, 403);

  const rbacConsents = await apiCall('GET', `/api/consents?patientId=${alphaPatientId}`, {
    token: acctToken,
  });
  assert.equal(rbacConsents.status, 403);

  const rbacVoice = await apiCall('GET', '/api/ai-engine/voice-scribe', {
    token: acctToken,
  });
  assert.equal(rbacVoice.status, 403);

  const rbacTimeline = await apiCall(
    'GET',
    `/api/patients/${alphaPatientId}/health-intelligence`,
    { token: acctToken },
  );
  assert.equal(rbacTimeline.status, 403);

  const briefingAcct = await apiCall('GET', '/api/executive-briefing', {
    token: acctToken,
  });
  assert.equal(briefingAcct.status, 200);
  assert.equal(briefingAcct.data.metrics.pendingPhysicianAiReviews, null);
});
