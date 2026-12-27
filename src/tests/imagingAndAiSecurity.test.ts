import test from 'node:test';
import assert from 'node:assert/strict';
import type { Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import * as dotenv from 'dotenv';
import { inArray } from 'drizzle-orm';
import { createApiApp } from '../apiApp.ts';
import { db, pool } from '../db/index.ts';
import { tenants, users } from '../db/schema.ts';
import { MANDATORY_SIMULATION_WATERMARK } from '../utils/aiGovernanceLogic.ts';

dotenv.config();

let server: Server;
let baseUrl = '';
const createdTenantIds: number[] = [];
const createdUserEmails: string[] = [];

const VALID_SAMPLE_PNG_DATA_URL = `data:image/png;base64,${Buffer.alloc(256, 0xcd).toString('base64')}`;
const VALID_SIMULATED_JPG_DATA_URL = `data:image/jpeg;base64,${Buffer.alloc(320, 0xef).toString('base64')}`;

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

test('Medical Imaging Center, AI Smile Design Separate Storage & Watermark, Governance Gate, Human Review, Anti-IDOR & RBAC', async () => {
  const ts = Date.now();
  const alphaEmail = `img.alpha.${ts}@hakeem-test.local`;
  const betaEmail = `img.beta.${ts}@hakeem-test.local`;
  const alphaAcctEmail = `acct.alpha.${ts}@hakeem-test.local`;
  createdUserEmails.push(alphaEmail, betaEmail, alphaAcctEmail);

  // 1. Register Isolated Clinics Alpha & Beta
  const regAlpha = await apiCall('POST', '/api/auth/register-clinic', {
    body: {
      clinicNameAr: 'مركز ألفا للتصوير وتصميم الابتسامة',
      clinicNameEn: 'Alpha Dental & Imaging Center',
      ownerName: 'د. طارق ألفا',
      email: alphaEmail,
      password: 'AlphaImgPassword#2026',
      phone: '01091110001',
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
      clinicNameEn: 'Beta Medical Clinic',
      ownerName: 'د. سمر بيتا',
      email: betaEmail,
      password: 'BetaImgPassword#2026',
      phone: '01092220002',
      currency: 'SAR',
    },
  });
  assert.equal(regBeta.status, 201);
  const betaToken = regBeta.data.sessionToken as string;
  const betaTenantId = regBeta.data.tenant.id as number;
  createdTenantIds.push(betaTenantId);

  // Create Doctor & Patient in Alpha & Beta
  const alphaDir = await apiCall('GET', '/api/directory', { token: alphaToken });
  const alphaBranchId = alphaDir.data.branches[0].id as number;
  const alphaSpecId = alphaDir.data.specialties[0].id as number;

  const alphaDocRes = await apiCall('POST', '/api/doctors', {
    token: alphaToken,
    body: {
      fullName: 'د. ندى تجميل الأسنان',
      qualification: 'استشاري تجميل الأسنان',
      specialtyId: alphaSpecId,
      branchId: alphaBranchId,
      phone: '01091112222',
      consultationFee: 700,
      revenueSharePercent: 40,
    },
  });
  assert.equal(alphaDocRes.status, 201);
  const alphaDoctorId = alphaDocRes.data.doctor.id as number;

  const alphaPatRes = await apiCall('POST', '/api/patients', {
    token: alphaToken,
    body: {
      fullName: 'مريضة ألفا لتصميم الابتسامة',
      gender: 'female',
      dateOfBirth: '1994-05-12',
      phone: '01093330001',
    },
  });
  assert.equal(alphaPatRes.status, 201);
  const alphaPatientId = alphaPatRes.data.patient.id as number;

  const betaDir = await apiCall('GET', '/api/directory', { token: betaToken });
  const betaDocRes = await apiCall('POST', '/api/doctors', {
    token: betaToken,
    body: {
      fullName: 'د. وليد بيتا',
      qualification: 'استشاري أشعة',
      specialtyId: betaDir.data.specialties[0].id,
      branchId: betaDir.data.branches[0].id,
      phone: '01092223333',
      consultationFee: 600,
      revenueSharePercent: 40,
    },
  });
  assert.equal(betaDocRes.status, 201);
  const betaDoctorId = betaDocRes.data.doctor.id as number;

  const betaPatRes = await apiCall('POST', '/api/patients', {
    token: betaToken,
    body: {
      fullName: 'مريض بيتا السري',
      gender: 'male',
      dateOfBirth: '1988-08-20',
      phone: '01094440002',
    },
  });
  assert.equal(betaPatRes.status, 201);
  const betaPatientId = betaPatRes.data.patient.id as number;

  // 2. XSS Upload Vector Blocking (SVG & Tiny Resolution Rejected with 400)
  const svgBlocked = await apiCall('POST', '/api/imaging/studies', {
    token: alphaToken,
    body: {
      patientId: alphaPatientId,
      modality: 'DENTAL_PHOTO',
      bodyRegion: 'ANTERIOR_SMILE',
      studyTitle: 'Malicious SVG Test',
      imageCategory: 'SMILE_PHOTO',
      fileName: 'xss.svg',
      mimeType: 'image/svg+xml',
      contentDataUrl: 'data:image/svg+xml;base64,PHN2ZyBvbmxvYWQ9ImFsZXJ0KDEpIj48L3N2Zz4=',
      widthPx: 800,
      heightPx: 600,
    },
  });
  assert.equal(svgBlocked.status, 400);

  // 3. Upload Original Protected Dental Smile Photo & Panoramic X-Ray in Alpha and Beta
  const alphaSmileStudy = await apiCall('POST', '/api/imaging/studies', {
    token: alphaToken,
    body: {
      patientId: alphaPatientId,
      doctorId: alphaDoctorId,
      specialtyCode: 'DENTISTRY',
      modality: 'DENTAL_PHOTO',
      bodyRegion: 'ANTERIOR_TEETH_13_23',
      studyTitle: 'صورة ابتسامة أمامية أصلية ألفا',
      imageCategory: 'SMILE_PHOTO',
      fileName: 'alpha_smile_original.png',
      mimeType: 'image/png',
      contentDataUrl: VALID_SAMPLE_PNG_DATA_URL,
      widthPx: 1280,
      heightPx: 960,
    },
  });
  assert.equal(alphaSmileStudy.status, 201);
  assert.equal(alphaSmileStudy.data.image.isOriginal, true);
  assert.equal(alphaSmileStudy.data.study.qualityStatus, 'PASSED');
  const alphaSmileStudyId = alphaSmileStudy.data.study.id as number;
  const alphaSmileImageId = alphaSmileStudy.data.image.id as number;
  const originalChecksum = alphaSmileStudy.data.image.sha256Checksum as string;
  assert.equal(originalChecksum.length, 64);

  const betaOpgStudy = await apiCall('POST', '/api/imaging/studies', {
    token: betaToken,
    body: {
      patientId: betaPatientId,
      doctorId: betaDoctorId,
      specialtyCode: 'DENTISTRY',
      modality: 'PANORAMIC_XRAY',
      bodyRegion: 'FULL_ARCH_OPG',
      studyTitle: 'بانوراما أسنان بيتا السرية',
      imageCategory: 'RADIOGRAPH',
      fileName: 'beta_opg.png',
      mimeType: 'image/png',
      contentDataUrl: VALID_SAMPLE_PNG_DATA_URL,
      widthPx: 1600,
      heightPx: 900,
    },
  });
  assert.equal(betaOpgStudy.status, 201);
  const betaStudyId = betaOpgStudy.data.study.id as number;
  const betaImageId = betaOpgStudy.data.image.id as number;

  // 4. Add ROI Annotation on Alpha Image & Beta Image
  const alphaAnnRes = await apiCall('POST', `/api/imaging/images/${alphaSmileImageId}/annotations`, {
    token: alphaToken,
    body: {
      label: 'فراغ وسطي 11–21',
      annotationType: 'MEASUREMENT',
      coordinatesJson: { xPercent: 50, yPercent: 50 },
      measurementValue: 1.4,
      measurementUnit: 'mm',
    },
  });
  assert.equal(alphaAnnRes.status, 201);

  const betaAnnRes = await apiCall('POST', `/api/imaging/images/${betaImageId}/annotations`, {
    token: betaToken,
    body: {
      label: 'علامة بيتا الخاصة',
      annotationType: 'ROI_BOX',
      coordinatesJson: { xPercent: 40, yPercent: 40, widthPercent: 20, heightPercent: 20 },
    },
  });
  assert.equal(betaAnnRes.status, 201);
  const betaAnnotationId = betaAnnRes.data.annotation.id as number;

  // 5. AI Smile Design: Consent Enforcement, 3 Variations, Separate Storage & Mandatory Watermark
  const noConsentSmile = await apiCall('POST', '/api/ai-engine/smile-design/analyze', {
    token: alphaToken,
    body: {
      patientId: alphaPatientId,
      sourceImageId: alphaSmileImageId,
      simulationType: 'VENEERS',
      targetTeeth: ['13', '12', '11', '21', '22', '23'],
      requestedShade: 'BL2',
      consentVerified: false,
      useAiClinicalNotes: false,
    },
  });
  assert.equal(noConsentSmile.status, 400);

  const smilePlan = await apiCall('POST', '/api/ai-engine/smile-design/analyze', {
    token: alphaToken,
    body: {
      patientId: alphaPatientId,
      sourceImageId: alphaSmileImageId,
      simulationType: 'VENEERS',
      targetTeeth: ['13', '12', '11', '21', '22', '23'],
      requestedShade: 'BL2',
      consentVerified: true,
      useAiClinicalNotes: false,
    },
  });
  assert.equal(smilePlan.status, 201);
  assert.equal(smilePlan.data.variations.length, 3);
  assert.equal(smilePlan.data.mandatoryWatermark, MANDATORY_SIMULATION_WATERMARK);
  const alphaAiResultId = smilePlan.data.aiResult.id as number;
  const alphaAiRequestId = smilePlan.data.aiRequest.id as number;

  // Save Simulation Variation to ai_generated_images
  const saveSimRes = await apiCall('POST', '/api/ai-engine/smile-design/save-simulation', {
    token: alphaToken,
    body: {
      patientId: alphaPatientId,
      sourceImageId: alphaSmileImageId,
      aiRequestId: alphaAiRequestId,
      simulationType: 'VENEERS',
      targetTeeth: ['13', '12', '11', '21', '22', '23'],
      parametersJson: { variationKey: 'BALANCED_VENEER', targetShade: 'BL2' },
      generatedDataUrl: VALID_SIMULATED_JPG_DATA_URL,
      doctorNotes: 'تصور مبدئي لقشور خزفية محافظة BL2',
      consentVerified: true,
    },
  });
  assert.equal(saveSimRes.status, 201);
  assert.equal(saveSimRes.data.simulation.watermarkText, MANDATORY_SIMULATION_WATERMARK);
  assert.equal(saveSimRes.data.simulation.approvalStatus, 'DRAFT_SIMULATION');
  const alphaSimId = saveSimRes.data.simulation.id as number;

  // Verify Original Medical Image was NEVER overwritten or mutated
  const checkStudyAfterSim = await apiCall('GET', `/api/imaging/studies/${alphaSmileStudyId}`, {
    token: alphaToken,
  });
  assert.equal(checkStudyAfterSim.status, 200);
  assert.equal(checkStudyAfterSim.data.images[0].isOriginal, true);
  assert.equal(checkStudyAfterSim.data.images[0].sha256Checksum, originalChecksum);
  assert.equal(checkStudyAfterSim.data.images[0].contentDataUrl, VALID_SAMPLE_PNG_DATA_URL);
  assert.equal(checkStudyAfterSim.data.generatedSimulations.length, 1);

  // Doctor Approves Smile Simulation Preview
  const approveSim = await apiCall(
    'POST',
    `/api/ai-engine/smile-design/simulations/${alphaSimId}/approve`,
    {
      token: alphaToken,
      body: {
        doctorId: alphaDoctorId,
        doctorNotes: 'معتمد كتصور مبدئي للمريضة بعد شرح القيود السريرية.',
      },
    },
  );
  assert.equal(approveSim.status, 200);
  assert.equal(approveSim.data.simulation.approvalStatus, 'DOCTOR_APPROVED_PREVIEW');

  // 6. Governance Safety Gate Blocks Autonomous Diagnostic Pathology on Unvalidated Specialist Model
  const blockedGate = await apiCall('POST', '/api/ai-engine/imaging-assist', {
    token: betaToken,
    body: {
      studyId: betaStudyId,
      mode: 'SPECIALIST_DIAGNOSTIC',
    },
  });
  assert.equal(blockedGate.status, 200);
  assert.equal(blockedGate.data.blockedByGovernance, true);
  assert.equal(blockedGate.data.aiRequest.status, 'BLOCKED_UNVALIDATED');

  // 7. Human-in-the-Loop Physician Review (EDITED_AND_APPROVED)
  const reviewRes = await apiCall('POST', `/api/ai-engine/results/${alphaAiResultId}/review`, {
    token: alphaToken,
    body: {
      decision: 'EDITED_AND_APPROVED',
      editedSummaryText: 'تمت المراجعة والتعديل بواسطة د. ندى: القوس العلوي مناسب للفينير المحافظ بعد علاج اللثة.',
      reviewNotes: 'توقيع استشاري تجميل الأسنان.',
      doctorId: alphaDoctorId,
    },
  });
  assert.equal(reviewRes.status, 200);
  assert.equal(reviewRes.data.aiResult.reviewStatus, 'DOCTOR_EDITED');

  // 8. FULL CROSS-TENANT ANTI-IDOR MATRIX (Alpha Token vs Beta Entities -> Strict 404s)
  const idorReadBetaStudy = await apiCall('GET', `/api/imaging/studies/${betaStudyId}`, {
    token: alphaToken,
  });
  assert.equal(idorReadBetaStudy.status, 404);

  const idorAnnotateBetaImg = await apiCall(
    'POST',
    `/api/imaging/images/${betaImageId}/annotations`,
    {
      token: alphaToken,
      body: {
        label: 'محاولة اختراق',
        annotationType: 'POINT',
        coordinatesJson: { xPercent: 10, yPercent: 10 },
      },
    },
  );
  assert.equal(idorAnnotateBetaImg.status, 404);

  const idorDeleteBetaAnn = await apiCall(
    'DELETE',
    `/api/imaging/annotations/${betaAnnotationId}`,
    {
      token: alphaToken,
    },
  );
  assert.equal(idorDeleteBetaAnn.status, 404);

  const idorApproveAlphaSimByBeta = await apiCall(
    'POST',
    `/api/ai-engine/smile-design/simulations/${alphaSimId}/approve`,
    {
      token: betaToken,
      body: { doctorNotes: 'Cross-tenant hijack attempt' },
    },
  );
  assert.equal(idorApproveAlphaSimByBeta.status, 404);

  const idorReviewAlphaResultByBeta = await apiCall(
    'POST',
    `/api/ai-engine/results/${alphaAiResultId}/review`,
    {
      token: betaToken,
      body: { decision: 'APPROVED' },
    },
  );
  assert.equal(idorReviewAlphaResultByBeta.status, 404);

  const idorCrossPatientUpload = await apiCall('POST', '/api/imaging/studies', {
    token: alphaToken,
    body: {
      patientId: betaPatientId,
      modality: 'DENTAL_PHOTO',
      bodyRegion: 'SMILE',
      studyTitle: 'Cross Tenant Patient Injection',
      imageCategory: 'SMILE_PHOTO',
      fileName: 'inject.png',
      mimeType: 'image/png',
      contentDataUrl: VALID_SAMPLE_PNG_DATA_URL,
      widthPx: 800,
      heightPx: 600,
    },
  });
  assert.equal(idorCrossPatientUpload.status, 404);

  // 9. RBAC Clinical Confidentiality: Accountant Cannot Access Medical Images or Smile Simulations
  const createAcct = await apiCall('POST', '/api/staff', {
    token: alphaToken,
    body: {
      fullName: 'محاسب ألفا',
      email: alphaAcctEmail,
      password: 'AcctAlphaPassword#2026',
      primaryRole: 'ACCOUNTANT',
      branchId: alphaBranchId,
    },
  });
  assert.equal(createAcct.status, 201);

  const acctLogin = await apiCall('POST', '/api/auth/login', {
    body: {
      email: alphaAcctEmail,
      password: 'AcctAlphaPassword#2026',
    },
  });
  assert.equal(acctLogin.status, 200);
  const acctToken = acctLogin.data.sessionToken as string;

  const acctImagingBlocked = await apiCall('GET', '/api/imaging/studies', { token: acctToken });
  assert.equal(acctImagingBlocked.status, 403);

  const acctSmileBlocked = await apiCall('GET', '/api/ai-engine/smile-design/simulations', {
    token: acctToken,
  });
  assert.equal(acctSmileBlocked.status, 403);

  const acctCopilotBlocked = await apiCall('POST', '/api/ai-engine/clinical-copilot', {
    token: acctToken,
    body: {
      patientId: alphaPatientId,
      specialtyCode: 'DENTISTRY',
      clinicalQuestion: 'محاولة وصول للسجل السريري من المحاسب',
    },
  });
  assert.equal(acctCopilotBlocked.status, 403);

  const acctOverview = await apiCall('GET', '/api/ai-engine/overview', { token: acctToken });
  assert.equal(acctOverview.status, 200);
  assert.equal(acctOverview.data.clinicalRestricted, true);
  assert.equal(acctOverview.data.recommendations.length, 0);
});
