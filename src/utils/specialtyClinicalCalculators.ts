import crypto from 'node:crypto';

// ============================================================================
// 1. PROTECTED TEMPORARY SIGNED MEDICAL IMAGE TOKENS (HMAC-SHA256)
// ============================================================================

const EPHEMERAL_IMAGE_SIGNING_SECRET = crypto.randomBytes(32).toString('hex');

function resolveSigningSecret(explicitSecret?: string): string {
  if (explicitSecret && explicitSecret.length >= 16) {
    return explicitSecret;
  }
  const envSecret = process.env['MEDICAL_IMAGE_SIGNING_SECRET'];
  if (envSecret && envSecret.trim().length >= 16) {
    return envSecret.trim();
  }
  return EPHEMERAL_IMAGE_SIGNING_SECRET;
}

export interface SignedMedicalImageTokenPayload {
  tenantId: number;
  imageId: number;
  patientId: number;
  expiresAtMs: number;
}

export function issueSignedMedicalImageToken(params: {
  tenantId: number;
  imageId: number;
  patientId: number;
  ttlSeconds?: number;
  nowMs?: number;
  secretOverride?: string;
}): {
  token: string;
  expiresAtIso: string;
  ttlSeconds: number;
} {
  if (
    !Number.isInteger(params.tenantId) ||
    params.tenantId <= 0 ||
    !Number.isInteger(params.imageId) ||
    params.imageId <= 0 ||
    !Number.isInteger(params.patientId) ||
    params.patientId <= 0
  ) {
    throw new Error('معرفات العيادة أو الصورة الطبية أو المريض غير صالحة لإصدار رابط محمي.');
  }

  const clampedTtl = Math.max(30, Math.min(900, Math.floor(params.ttlSeconds ?? 300)));
  const now = params.nowMs ?? Date.now();
  const expiresAtMs = now + clampedTtl * 1000;

  const compactPayload = JSON.stringify({
    t: params.tenantId,
    i: params.imageId,
    p: params.patientId,
    exp: expiresAtMs,
  });

  const payloadB64 = Buffer.from(compactPayload, 'utf8').toString('base64url');
  const secret = resolveSigningSecret(params.secretOverride);
  const sigB64 = crypto.createHmac('sha256', secret).update(payloadB64).digest('base64url');

  return {
    token: `${payloadB64}.${sigB64}`,
    expiresAtIso: new Date(expiresAtMs).toISOString(),
    ttlSeconds: clampedTtl,
  };
}

export function verifySignedMedicalImageToken(
  token: string,
  options?: { nowMs?: number; secretOverride?: string },
):
  | { valid: true; payload: SignedMedicalImageTokenPayload }
  | { valid: false; reason: 'MALFORMED' | 'INVALID_SIGNATURE' | 'EXPIRED' } {
  if (typeof token !== 'string' || !token.includes('.')) {
    return { valid: false, reason: 'MALFORMED' };
  }

  const parts = token.split('.');
  if (parts.length !== 2 || !parts[0] || !parts[1]) {
    return { valid: false, reason: 'MALFORMED' };
  }

  const [payloadB64, providedSigB64] = parts;
  const secret = resolveSigningSecret(options?.secretOverride);
  const expectedSigBuf = crypto.createHmac('sha256', secret).update(payloadB64).digest();

  let providedSigBuf: Buffer;
  try {
    providedSigBuf = Buffer.from(providedSigB64, 'base64url');
  } catch {
    return { valid: false, reason: 'MALFORMED' };
  }

  if (
    providedSigBuf.length !== expectedSigBuf.length ||
    !crypto.timingSafeEqual(providedSigBuf, expectedSigBuf)
  ) {
    return { valid: false, reason: 'INVALID_SIGNATURE' };
  }

  let parsed: unknown;
  try {
    parsed = JSON.parse(Buffer.from(payloadB64, 'base64url').toString('utf8'));
  } catch {
    return { valid: false, reason: 'MALFORMED' };
  }

  if (!parsed || typeof parsed !== 'object') {
    return { valid: false, reason: 'MALFORMED' };
  }

  const obj = parsed as Record<string, unknown>;
  const tenantId = Number(obj['t']);
  const imageId = Number(obj['i']);
  const patientId = Number(obj['p']);
  const expiresAtMs = Number(obj['exp']);

  if (
    !Number.isInteger(tenantId) ||
    tenantId <= 0 ||
    !Number.isInteger(imageId) ||
    imageId <= 0 ||
    !Number.isInteger(patientId) ||
    patientId <= 0 ||
    !Number.isFinite(expiresAtMs)
  ) {
    return { valid: false, reason: 'MALFORMED' };
  }

  const now = options?.nowMs ?? Date.now();
  if (now > expiresAtMs) {
    return { valid: false, reason: 'EXPIRED' };
  }

  return {
    valid: true,
    payload: {
      tenantId,
      imageId,
      patientId,
      expiresAtMs,
    },
  };
}

// ============================================================================
// 2. LONGITUDINAL MEDICAL STUDY COMPARISON GUARD (ANTI-PATIENT-MIXING)
// ============================================================================

export interface ComparableStudySummary {
  id: number;
  tenantId: number;
  patientId: number;
  modality: string;
  studyTitle: string;
  studyDate: string | Date;
  qualityStatus: string;
  annotationsCount: number;
  primaryMeasurementMm?: number | null;
}

export interface StudyComparisonOutcome {
  allowed: boolean;
  errorCode?: 'CROSS_TENANT_BLOCKED' | 'CROSS_PATIENT_BLOCKED' | 'IDENTICAL_STUDY';
  errorAr?: string;
  daysBetween?: number;
  sameModality?: boolean;
  annotationsDelta?: number;
  measurementDeltaMm?: number | null;
  chronologicalOrder?: 'A_OLDER_THAN_B' | 'B_OLDER_THAN_A' | 'SAME_DAY';
}

export function evaluateLongitudinalStudyComparison(
  studyA: ComparableStudySummary,
  studyB: ComparableStudySummary,
): StudyComparisonOutcome {
  if (studyA.tenantId !== studyB.tenantId) {
    return {
      allowed: false,
      errorCode: 'CROSS_TENANT_BLOCKED',
      errorAr: 'غير مصرح بمقارنة دراسات تصوير خارج نطاق المؤسسة الطبية الحالية.',
    };
  }

  if (studyA.patientId !== studyB.patientId) {
    return {
      allowed: false,
      errorCode: 'CROSS_PATIENT_BLOCKED',
      errorAr: 'منع خلط بيانات المرضى: لا يُسمح سريرياً بمقارنة دراستي تصوير لمريضين مختلفين.',
    };
  }

  if (studyA.id === studyB.id) {
    return {
      allowed: false,
      errorCode: 'IDENTICAL_STUDY',
      errorAr: 'يرجى اختيار دراسة ثانية مختلفة للمريض لإجراء المقارنة الزمنية.',
    };
  }

  const timeA = new Date(studyA.studyDate).getTime();
  const timeB = new Date(studyB.studyDate).getTime();
  const validDates = Number.isFinite(timeA) && Number.isFinite(timeB);
  const diffDays = validDates ? Math.round(Math.abs(timeB - timeA) / (1000 * 60 * 60 * 24)) : 0;

  let chronologicalOrder: 'A_OLDER_THAN_B' | 'B_OLDER_THAN_A' | 'SAME_DAY' = 'SAME_DAY';
  if (validDates && diffDays > 0) {
    chronologicalOrder = timeA < timeB ? 'A_OLDER_THAN_B' : 'B_OLDER_THAN_A';
  }

  const hasBothMeasurements =
    typeof studyA.primaryMeasurementMm === 'number' &&
    Number.isFinite(studyA.primaryMeasurementMm) &&
    typeof studyB.primaryMeasurementMm === 'number' &&
    Number.isFinite(studyB.primaryMeasurementMm);

  const measurementDeltaMm = hasBothMeasurements
    ? Number(((studyB.primaryMeasurementMm as number) - (studyA.primaryMeasurementMm as number)).toFixed(2))
    : null;

  return {
    allowed: true,
    daysBetween: diffDays,
    sameModality: studyA.modality === studyB.modality,
    annotationsDelta: studyB.annotationsCount - studyA.annotationsCount,
    measurementDeltaMm,
    chronologicalOrder,
  };
}

// ============================================================================
// 3. DERMATOLOGY AI — ABCDE LESION DOCUMENTATION & DIAMETER TRACKER
// ============================================================================

export interface DermatologyAbcdeInput {
  asymmetry: boolean;
  borderIrregular: boolean;
  colorVariation: boolean;
  diameterMm: number;
  previousDiameterMm?: number | null;
  evolvingSymptoms: boolean;
  fitzpatrickType?: string;
  anatomicalSite?: string;
}

export interface DermatologyAbcdeAssessment {
  positiveFlags: Array<'A' | 'B' | 'C' | 'D' | 'E'>;
  criteriaCount: number;
  diameterExceeds6Mm: boolean;
  diameterDeltaMm: number | null;
  growthPercent: number | null;
  documentationTier:
    | 'ROUTINE_DOCUMENTATION'
    | 'CLOSE_DERMOSCOPY_FOLLOWUP'
    | 'URGENT_SPECIALIST_BIOPSY_REVIEW';
  summaryAr: string;
  governanceDisclaimerAr: string;
}

export function evaluateDermatologyAbcdeLesion(
  input: DermatologyAbcdeInput,
): DermatologyAbcdeAssessment {
  const diameter = Math.max(0, Number(input.diameterMm) || 0);
  const prev =
    input.previousDiameterMm !== undefined &&
    input.previousDiameterMm !== null &&
    Number.isFinite(Number(input.previousDiameterMm)) &&
    Number(input.previousDiameterMm) > 0
      ? Number(input.previousDiameterMm)
      : null;

  const diameterDeltaMm = prev !== null ? Number((diameter - prev).toFixed(2)) : null;
  const growthPercent =
    prev !== null && prev > 0 ? Number((((diameter - prev) / prev) * 100).toFixed(1)) : null;

  const diameterExceeds6Mm = diameter >= 6.0;
  const significantGrowth = diameterDeltaMm !== null && diameterDeltaMm >= 1.0;
  const effectiveEvolution = Boolean(input.evolvingSymptoms) || significantGrowth;

  const positiveFlags: Array<'A' | 'B' | 'C' | 'D' | 'E'> = [];
  if (input.asymmetry) positiveFlags.push('A');
  if (input.borderIrregular) positiveFlags.push('B');
  if (input.colorVariation) positiveFlags.push('C');
  if (diameterExceeds6Mm) positiveFlags.push('D');
  if (effectiveEvolution) positiveFlags.push('E');

  const criteriaCount = positiveFlags.length;
  let documentationTier: DermatologyAbcdeAssessment['documentationTier'] = 'ROUTINE_DOCUMENTATION';
  if (criteriaCount >= 3 || (criteriaCount >= 2 && effectiveEvolution)) {
    documentationTier = 'URGENT_SPECIALIST_BIOPSY_REVIEW';
  } else if (criteriaCount >= 1) {
    documentationTier = 'CLOSE_DERMOSCOPY_FOLLOWUP';
  }

  const summaryAr =
    documentationTier === 'URGENT_SPECIALIST_BIOPSY_REVIEW'
      ? `توثيق استرشادي عالي الأولوية (${criteriaCount}/5 معايير ABCDE: ${positiveFlags.join(' · ')}) بقطر ${diameter} مم${
          diameterDeltaMm !== null ? ` (تغير القطر: ${diameterDeltaMm > 0 ? '+' : ''}${diameterDeltaMm} مم)` : ''
        } — يستدعي فحص ديرموسكوب متخصص وتقييم الحاجة لخزعة نسيجية بواسطة طبيب الجلدية.`
      : documentationTier === 'CLOSE_DERMOSCOPY_FOLLOWUP'
      ? `توثيق متابعة ديرموسكوبية قريبة (${criteriaCount}/5 معايير ABCDE: ${positiveFlags.join(' · ')}) بقطر ${diameter} مم — يُوصى بالتصوير المقارن قصير المدى.`
      : `توثيق جلدي روتيني (0/5 معايير ABCDE مقلقة · القطر ${diameter} مم) — متابعة دورية ووقاية شمسية بإشراف الطبيب.`;

  return {
    positiveFlags,
    criteriaCount,
    diameterExceeds6Mm,
    diameterDeltaMm,
    growthPercent,
    documentationTier,
    summaryAr,
    governanceDisclaimerAr:
      'أداة توثيق معياري مساعدة لطبيب الجلدية فقط — لا تصدر تصنيفاً آلياً للأورام الجلدية ولا تغني عن الديرموسكوب أو الفحص النسيجي (Biopsy).',
  };
}

// ============================================================================
// 4. CARDIOLOGY AI — 12-LEAD ECG QTc (BAZETT/FRIDERICIA) & ECHO LVEF ANALYZER
// ============================================================================

export interface CardiologyWorkbenchInput {
  heartRateBpm: number;
  qtIntervalMs: number;
  qrsDurationMs?: number;
  patientGender?: 'male' | 'female' | string;
  systolicBp: number;
  diastolicBp: number;
  lvefPercent: number;
  previousLvefPercent?: number | null;
  nyhaClass?: 'NYHA_I' | 'NYHA_II' | 'NYHA_III' | 'NYHA_IV' | string;
}

export interface CardiologyWorkbenchAssessment {
  qtcBazettMs: number;
  qtcFridericiaMs: number;
  qtcStatus: 'NORMAL' | 'BORDERLINE_PROLONGED' | 'HIGH_RISK_PROLONGED';
  meanArterialPressureMmHg: number;
  pulsePressureMmHg: number;
  bpStage: 'NORMAL_CONTROLLED' | 'ELEVATED_STAGE_1' | 'STAGE_2_UNCONTROLLED';
  lvefCategory: 'PRESERVED_NORMAL' | 'MILDLY_REDUCED' | 'REDUCED';
  lvefDeltaPercent: number | null;
  clinicalAlertsAr: string[];
  governanceDisclaimerAr: string;
}

export function evaluateCardiologyHemodynamicsAndEcg(
  input: CardiologyWorkbenchInput,
): CardiologyWorkbenchAssessment {
  const hr = Math.max(30, Math.min(240, Number(input.heartRateBpm) || 75));
  const qtMs = Math.max(200, Math.min(750, Number(input.qtIntervalMs) || 390));
  const qrsMs = Number(input.qrsDurationMs) || 92;
  const sbp = Math.max(60, Math.min(280, Number(input.systolicBp) || 120));
  const dbp = Math.max(35, Math.min(180, Number(input.diastolicBp) || 80));
  const lvef = Math.max(10, Math.min(85, Number(input.lvefPercent) || 60));

  const rrSeconds = 60 / hr;
  const qtcBazettMs = Math.round(qtMs / Math.sqrt(rrSeconds));
  const qtcFridericiaMs = Math.round(qtMs / Math.cbrt(rrSeconds));

  const isFemale = String(input.patientGender ?? '').toLowerCase() === 'female';
  const borderlineCutoff = isFemale ? 460 : 450;

  let qtcStatus: CardiologyWorkbenchAssessment['qtcStatus'] = 'NORMAL';
  if (qtcBazettMs >= 500) {
    qtcStatus = 'HIGH_RISK_PROLONGED';
  } else if (qtcBazettMs > borderlineCutoff) {
    qtcStatus = 'BORDERLINE_PROLONGED';
  }

  const meanArterialPressureMmHg = Math.round(dbp + (sbp - dbp) / 3);
  const pulsePressureMmHg = Math.round(sbp - dbp);

  let bpStage: CardiologyWorkbenchAssessment['bpStage'] = 'NORMAL_CONTROLLED';
  if (sbp >= 140 || dbp >= 90) {
    bpStage = 'STAGE_2_UNCONTROLLED';
  } else if (sbp >= 130 || dbp >= 80) {
    bpStage = 'ELEVATED_STAGE_1';
  }

  let lvefCategory: CardiologyWorkbenchAssessment['lvefCategory'] = 'PRESERVED_NORMAL';
  if (lvef <= 40) {
    lvefCategory = 'REDUCED';
  } else if (lvef < 50) {
    lvefCategory = 'MILDLY_REDUCED';
  }

  const prevLvef =
    input.previousLvefPercent !== undefined &&
    input.previousLvefPercent !== null &&
    Number.isFinite(Number(input.previousLvefPercent))
      ? Number(input.previousLvefPercent)
      : null;

  const lvefDeltaPercent = prevLvef !== null ? Number((lvef - prevLvef).toFixed(1)) : null;

  const clinicalAlertsAr: string[] = [];
  if (qtcStatus === 'HIGH_RISK_PROLONGED') {
    clinicalAlertsAr.push(
      `تنبيه تخطيط القلب: تطاول شديد في فترة QTc Bazett (${qtcBazettMs} ms >= 500 ms) — يستوجب مراجعة فورية للأدوية المطيلة لـ QT والأملاح بواسطة طبيب القلب.`,
    );
  } else if (qtcStatus === 'BORDERLINE_PROLONGED') {
    clinicalAlertsAr.push(
      `ملاحظة ECG: فترة QTc Bazett حدية/مرتفعة (${qtcBazettMs} ms · Fridericia ${qtcFridericiaMs} ms).`,
    );
  }
  if (qrsMs >= 120) {
    clinicalAlertsAr.push(
      `اتساع مركب QRS (${qrsMs} ms >= 120 ms) — يستدعي فحص التوصيل البطيني على شريط 12-Lead ECG الأصلي.`,
    );
  }
  if (bpStage === 'STAGE_2_UNCONTROLLED') {
    clinicalAlertsAr.push(
      `ضغط الدم غير مضبوط (${sbp}/${dbp} mmHg · MAP ${meanArterialPressureMmHg} mmHg) — يحتاج مراجعة الالتزام الدوائي وسجل القياس المنزلي.`,
    );
  }
  if (lvefCategory === 'REDUCED') {
    clinicalAlertsAr.push(`انخفاض كفاءة البطين الأيسر (LVEF ${lvef}% <= 40%) — فئة HFrEF.`);
  } else if (lvefCategory === 'MILDLY_REDUCED') {
    clinicalAlertsAr.push(`انخفاض طفيف بكفاءة البطين الأيسر (LVEF ${lvef}% — 41%–49%).`);
  }
  if (lvefDeltaPercent !== null && lvefDeltaPercent <= -5) {
    clinicalAlertsAr.push(
      `تراجع في كفاءة البطين الأيسر بمقدار ${lvefDeltaPercent}% مقارنة بالإيكو السابق (${prevLvef}% -> ${lvef}%).`,
    );
  }

  return {
    qtcBazettMs,
    qtcFridericiaMs,
    qtcStatus,
    meanArterialPressureMmHg,
    pulsePressureMmHg,
    bpStage,
    lvefCategory,
    lvefDeltaPercent,
    clinicalAlertsAr,
    governanceDisclaimerAr:
      'حسابات ديناميكا الدم وQTc مساعدة سريرياً ولا تحل محل قراءة استشاري القلب المباشرة لشريط 12-Lead ECG وتقرير الإيكو.',
  };
}

// ============================================================================
// 5. INTERNAL MEDICINE AI — LAB PANEL & DRUG-ALLERGY / DISEASE SAFETY GUARDRAIL
// ============================================================================

export interface InternalMedicineLabValues {
  hba1cPercent?: number | null;
  fastingGlucoseMgDl?: number | null;
  creatinineMgDl?: number | null;
  potassiumMeqL?: number | null;
  hemoglobinGDl?: number | null;
  ldlMgDl?: number | null;
  tshMiuL?: number | null;
}

export interface LabEvaluationFlag {
  code: string;
  labelAr: string;
  value: number;
  unit: string;
  referenceRange: string;
  status: 'NORMAL' | 'ABNORMAL_LOW' | 'ABNORMAL_HIGH' | 'CRITICAL_ALERT';
  noteAr: string;
}

export interface PrescriptionSafetyConflict {
  severity: 'CONTRAINDICATED_ALLERGY' | 'HIGH_CAUTION_DISEASE' | 'ELECTROLYTE_RENAL_CAUTION';
  medicationMatched: string;
  triggerSourceAr: string;
  warningAr: string;
}

export interface InternalMedicineSafetyResult {
  labFlags: LabEvaluationFlag[];
  abnormalLabsCount: number;
  criticalLabsCount: number;
  safetyConflicts: PrescriptionSafetyConflict[];
  isClearOfKnownConflicts: boolean;
  governanceDisclaimerAr: string;
}

const PENICILLIN_KEYWORDS = [
  'amoxicillin',
  'augmentin',
  'ampicillin',
  'penicillin',
  'piperacillin',
  'اموكسيسيلين',
  'أموكسيسيلين',
  'أوجمنتين',
  'اوجمنتين',
  'بنسلين',
];

const SULFA_KEYWORDS = [
  'sulfamethoxazole',
  'bactrim',
  'septrin',
  'cotrimoxazole',
  'sulfasalazine',
  'سلفا',
  'سبترين',
];

const NSAID_KEYWORDS = [
  'ibuprofen',
  'diclofenac',
  'voltaren',
  'cataflam',
  'ketoprofen',
  'naproxen',
  'meloxicam',
  'celecoxib',
  'بروفين',
  'إيبوبروفين',
  'ايبوبروفين',
  'فولتارين',
  'كتافلام',
  'ديكلوفيناك',
  'نابروكسين',
];

const NON_SELECTIVE_BETA_BLOCKER_KEYWORDS = ['propranolol', 'carvedilol', 'بروبرانولول', 'إندرال', 'اندرال'];

const HYPERKALEMIA_RISK_MEDS = [
  'spironolactone',
  'ramipril',
  'enalapril',
  'lisinopril',
  'valsartan',
  'losartan',
  'candesartan',
  'سبيرونولاكتون',
  'راميبريل',
  'لوسارتان',
  'فالسارتان',
];

const METFORMIN_KEYWORDS = ['metformin', 'glucophage', 'ميتفورمين', 'جلوكوفاج'];

function matchesAnyKeyword(haystack: string, keywords: string[]): boolean {
  const norm = haystack.toLowerCase();
  return keywords.some((kw) => norm.includes(kw.toLowerCase()));
}

export function evaluateInternalMedicineLabsAndRxSafety(params: {
  labs: InternalMedicineLabValues;
  proposedMedications: string[];
  knownAllergies: string[];
  chronicConditions: string[];
}): InternalMedicineSafetyResult {
  const labFlags: LabEvaluationFlag[] = [];
  const { labs } = params;

  if (typeof labs.hba1cPercent === 'number' && Number.isFinite(labs.hba1cPercent) && labs.hba1cPercent > 0) {
    const v = labs.hba1cPercent;
    const status: LabEvaluationFlag['status'] =
      v >= 9.0 ? 'CRITICAL_ALERT' : v >= 6.5 ? 'ABNORMAL_HIGH' : v >= 5.7 ? 'ABNORMAL_HIGH' : 'NORMAL';
    labFlags.push({
      code: 'HBA1C',
      labelAr: 'السكر التراكمي (HbA1c)',
      value: v,
      unit: '%',
      referenceRange: '4.0 – 5.6%',
      status,
      noteAr:
        v >= 9.0
          ? 'ارتفاع شديد بالسكر التراكمي يستدعي تكثيف خطة ضبط السكري.'
          : v >= 6.5
          ? 'نطاق السكري — يُراجع مقابل الهدف العلاجي الفردي للمريض.'
          : v >= 5.7
          ? 'نطاق ما قبل السكري (Prediabetes).'
          : 'ضمن النطاق الطبيعي.',
    });
  }

  if (
    typeof labs.fastingGlucoseMgDl === 'number' &&
    Number.isFinite(labs.fastingGlucoseMgDl) &&
    labs.fastingGlucoseMgDl > 0
  ) {
    const v = labs.fastingGlucoseMgDl;
    const status: LabEvaluationFlag['status'] =
      v < 54 || v >= 250
        ? 'CRITICAL_ALERT'
        : v < 70
        ? 'ABNORMAL_LOW'
        : v >= 126
        ? 'ABNORMAL_HIGH'
        : v >= 100
        ? 'ABNORMAL_HIGH'
        : 'NORMAL';
    labFlags.push({
      code: 'FBS',
      labelAr: 'سكر الدم الصائم (Fasting Glucose)',
      value: v,
      unit: 'mg/dL',
      referenceRange: '70 – 99 mg/dL',
      status,
      noteAr:
        v < 70
          ? 'هبوط بسكر الدم يستوجب التدخل ومراجعة جرعات خافضات السكر.'
          : v >= 250
          ? 'فرط سكر دم ملحوظ يستوجب تقييماً سريرياً وفحص الكيتونات/الإماهة.'
          : v >= 100
          ? 'أعلى من المعدل الصائم الطبيعي.'
          : 'ضمن المعدل الصائم الطبيعي.',
    });
  }

  if (
    typeof labs.creatinineMgDl === 'number' &&
    Number.isFinite(labs.creatinineMgDl) &&
    labs.creatinineMgDl > 0
  ) {
    const v = labs.creatinineMgDl;
    const status: LabEvaluationFlag['status'] =
      v >= 2.5 ? 'CRITICAL_ALERT' : v > 1.3 ? 'ABNORMAL_HIGH' : 'NORMAL';
    labFlags.push({
      code: 'CREATININE',
      labelAr: 'كرياتينين المصل (Serum Creatinine)',
      value: v,
      unit: 'mg/dL',
      referenceRange: '0.6 – 1.3 mg/dL',
      status,
      noteAr:
        v > 1.3
          ? 'ارتفاع الكرياتينين — يلزم حساب eGFR وضبط جرعات الأدوية المفرزة كلوياً.'
          : 'وظيفة الكلى المبدئية ضمن الحدود المرجعية.',
    });
  }

  if (
    typeof labs.potassiumMeqL === 'number' &&
    Number.isFinite(labs.potassiumMeqL) &&
    labs.potassiumMeqL > 0
  ) {
    const v = labs.potassiumMeqL;
    const status: LabEvaluationFlag['status'] =
      v >= 6.0 || v < 3.0
        ? 'CRITICAL_ALERT'
        : v > 5.1
        ? 'ABNORMAL_HIGH'
        : v < 3.5
        ? 'ABNORMAL_LOW'
        : 'NORMAL';
    labFlags.push({
      code: 'POTASSIUM',
      labelAr: 'بوتاسيوم المصل (Serum Potassium K+)',
      value: v,
      unit: 'mEq/L',
      referenceRange: '3.5 – 5.1 mEq/L',
      status,
      noteAr:
        v >= 6.0
          ? 'فرط بوتاسيوم حرج يستوجب تخطيط قلب فوري ومراجعة الأدوية الحابسة للبوتاسيوم.'
          : v > 5.1
          ? 'ارتفاع بالبوتاسيوم — يُراعى الحذر مع مثبطات ACEi/ARBs.'
          : v < 3.5
          ? 'نقص بالبوتاسيوم يستدعي مراجعة مدرات البول والتعويض.'
          : 'ضمن النطاق الطبيعي.',
    });
  }

  if (
    typeof labs.hemoglobinGDl === 'number' &&
    Number.isFinite(labs.hemoglobinGDl) &&
    labs.hemoglobinGDl > 0
  ) {
    const v = labs.hemoglobinGDl;
    const status: LabEvaluationFlag['status'] =
      v < 8.0 ? 'CRITICAL_ALERT' : v < 12.0 ? 'ABNORMAL_LOW' : v > 17.5 ? 'ABNORMAL_HIGH' : 'NORMAL';
    labFlags.push({
      code: 'HGB',
      labelAr: 'الهيموجلوبين (Hemoglobin)',
      value: v,
      unit: 'g/dL',
      referenceRange: '12.0 – 17.5 g/dL',
      status,
      noteAr:
        v < 8.0
          ? 'فقر دم شديد يستلزم تقييماً عاجلاً.'
          : v < 12.0
          ? 'انخفاض بالهيموجلوبين (فقر دم) يستدعي دراسة مخزون الحديد ومؤشرات الكريات.'
          : 'ضمن النطاق الطبيعي.',
    });
  }

  if (typeof labs.ldlMgDl === 'number' && Number.isFinite(labs.ldlMgDl) && labs.ldlMgDl > 0) {
    const v = labs.ldlMgDl;
    const status: LabEvaluationFlag['status'] =
      v >= 190 ? 'CRITICAL_ALERT' : v >= 130 ? 'ABNORMAL_HIGH' : 'NORMAL';
    labFlags.push({
      code: 'LDL',
      labelAr: 'الكوليسترول الضار (LDL-C)',
      value: v,
      unit: 'mg/dL',
      referenceRange: '< 130 mg/dL (<70 لمرضى القلب)',
      status,
      noteAr: v >= 130 ? 'ارتفاع LDL-C فوق الحد المرجعي العام.' : 'مقبول وفق التصنيف العام.',
    });
  }

  if (typeof labs.tshMiuL === 'number' && Number.isFinite(labs.tshMiuL) && labs.tshMiuL > 0) {
    const v = labs.tshMiuL;
    const status: LabEvaluationFlag['status'] =
      v > 10.0 ? 'CRITICAL_ALERT' : v > 4.5 ? 'ABNORMAL_HIGH' : v < 0.4 ? 'ABNORMAL_LOW' : 'NORMAL';
    labFlags.push({
      code: 'TSH',
      labelAr: 'الهرمون المنبه للدرقية (TSH)',
      value: v,
      unit: 'mIU/L',
      referenceRange: '0.4 – 4.5 mIU/L',
      status,
      noteAr:
        v > 4.5
          ? 'ارتفاع TSH (احتمال قصور الغدة الدرقية — يُستكمل بـ Free T4).'
          : v < 0.4
          ? 'انخفاض TSH (احتمال فرط نشاط الدرقية).'
          : 'ضمن النطاق السوي.',
    });
  }

  // Evaluate Drug-Allergy & Drug-Condition Safety Guardrails
  const safetyConflicts: PrescriptionSafetyConflict[] = [];
  const allergiesJoined = params.knownAllergies.join(' | ');
  const conditionsJoined = params.chronicConditions.join(' | ');

  const hasPenicillinAllergy = matchesAnyKeyword(allergiesJoined, [
    'penicillin',
    'amoxicillin',
    'بنسلين',
    'اموكسيسيلين',
    'أموكسيسيلين',
  ]);
  const hasSulfaAllergy = matchesAnyKeyword(allergiesJoined, ['sulfa', 'سلفا']);
  const hasNsaidAllergy = matchesAnyKeyword(allergiesJoined, [
    'nsaid',
    'aspirin',
    'ibuprofen',
    'diclofenac',
    'أسبرين',
    'اسبرين',
    'مسكنات',
    'بروفين',
    'فولتارين',
  ]);

  const hasRenalRisk =
    (typeof labs.creatinineMgDl === 'number' && labs.creatinineMgDl >= 1.5) ||
    matchesAnyKeyword(conditionsJoined, ['ckd', 'renal', 'kidney', 'قصور كلوي', 'فشل كلوي', 'كلى']);
  const hasPepticUlcer = matchesAnyKeyword(conditionsJoined, ['ulcer', 'gastritis', 'قرحة', 'نزيف معدي']);
  const hasHypertensionOrHf = matchesAnyKeyword(conditionsJoined, [
    'hypertension',
    'heart failure',
    'ضغط',
    'فشل القلب',
    'قصور القلب',
  ]);
  const hasAsthma = matchesAnyKeyword(conditionsJoined, ['asthma', 'bronchospasm', 'ربو', 'حساسية صدر']);
  const hasHyperkalemia = typeof labs.potassiumMeqL === 'number' && labs.potassiumMeqL >= 5.2;

  for (const rawMed of params.proposedMedications) {
    const med = rawMed.trim();
    if (!med) continue;

    if (hasPenicillinAllergy && matchesAnyKeyword(med, PENICILLIN_KEYWORDS)) {
      safetyConflicts.push({
        severity: 'CONTRAINDICATED_ALLERGY',
        medicationMatched: med,
        triggerSourceAr: 'حساسية مسجلة للبنسلين ومشتقاته',
        warningAr: `تعارض حساسية دوائية حرج: المريض مسجل بحساسية للبنسلين — تجنب وصف (${med}) ومراجعة بديل آمن غير بيتا-لاكتام.`,
      });
    }

    if (hasSulfaAllergy && matchesAnyKeyword(med, SULFA_KEYWORDS)) {
      safetyConflicts.push({
        severity: 'CONTRAINDICATED_ALLERGY',
        medicationMatched: med,
        triggerSourceAr: 'حساسية مسجلة لمركبات السلفا',
        warningAr: `تعارض حساسية دوائية حرج: المريض مسجل بحساسية للسلفا — يُمنع وصف (${med}).`,
      });
    }

    if (matchesAnyKeyword(med, NSAID_KEYWORDS)) {
      if (hasNsaidAllergy) {
        safetyConflicts.push({
          severity: 'CONTRAINDICATED_ALLERGY',
          medicationMatched: med,
          triggerSourceAr: 'حساسية مسجلة لمضادات الالتهاب غير الستيرويدية / الأسبرين',
          warningAr: `تعارض حساسية دوائية: المريض لديه حساسية لمسكنات NSAIDs — تجنب (${med}).`,
        });
      }
      if (hasRenalRisk || hasPepticUlcer) {
        safetyConflicts.push({
          severity: 'ELECTROLYTE_RENAL_CAUTION',
          medicationMatched: med,
          triggerSourceAr: hasRenalRisk ? 'ارتفاع الكرياتينين / اعتلال كلوي' : 'تاريخ قرحة معدية',
          warningAr: `تحذير سلامة سريرية: مضادات الالتهاب غير الستيرويدية (${med}) قد تفاقم تدهور وظائف الكلى أو القرحة المعدية.`,
        });
      } else if (hasHypertensionOrHf) {
        safetyConflicts.push({
          severity: 'HIGH_CAUTION_DISEASE',
          medicationMatched: med,
          triggerSourceAr: 'تاريخ ارتفاع ضغط الدم / أمراض القلب',
          warningAr: `تنبيه دوائي: استخدام (${med}) قد يرفع ضغط الدم ويقلل فعالية خافضات الضغط — يُستخدم بأقل جرعة ولأقصر مدة عند الضرورة فقط.`,
        });
      }
    }

    if (hasAsthma && matchesAnyKeyword(med, NON_SELECTIVE_BETA_BLOCKER_KEYWORDS)) {
      safetyConflicts.push({
        severity: 'HIGH_CAUTION_DISEASE',
        medicationMatched: med,
        triggerSourceAr: 'تاريخ ربو شعبي / تشنج قصبي',
        warningAr: `تحذير سريري: حاصرات بيتا غير الانتقائية (${med}) قد تثير تشنجاً قصبياً لدى مرضى الربو.`,
      });
    }

    if (hasHyperkalemia && matchesAnyKeyword(med, HYPERKALEMIA_RISK_MEDS)) {
      safetyConflicts.push({
        severity: 'ELECTROLYTE_RENAL_CAUTION',
        medicationMatched: med,
        triggerSourceAr: `ارتفاع بوتاسيوم المصل (${labs.potassiumMeqL} mEq/L)`,
        warningAr: `تنبيه كهارل الدم: الدواء (${med}) قد يزيد ارتفاع البوتاسيوم الحالي — يلزم مراقبة K+ ووظائف الكلى.`,
      });
    }

    if (
      typeof labs.creatinineMgDl === 'number' &&
      labs.creatinineMgDl >= 1.6 &&
      matchesAnyKeyword(med, METFORMIN_KEYWORDS)
    ) {
      safetyConflicts.push({
        severity: 'ELECTROLYTE_RENAL_CAUTION',
        medicationMatched: med,
        triggerSourceAr: `ارتفاع الكرياتينين (${labs.creatinineMgDl} mg/dL)`,
        warningAr: `تنبيه كلوي: يُراجع معدل الترشيح الكبيبي eGFR قبل الاستمرار على (${med}) لتفادي الحماض اللبني.`,
      });
    }
  }

  const abnormalLabsCount = labFlags.filter((f) => f.status !== 'NORMAL').length;
  const criticalLabsCount = labFlags.filter((f) => f.status === 'CRITICAL_ALERT').length;

  return {
    labFlags,
    abnormalLabsCount,
    criticalLabsCount,
    safetyConflicts,
    isClearOfKnownConflicts: safetyConflicts.length === 0,
    governanceDisclaimerAr:
      'نظام فحص استرشادي مساعد للطبيب والصيدلي الإكلينيكي — لا يُعد بديلاً عن المراجعة الدوائية الكاملة والقرار الطبي النهائي.',
  };
}

// ============================================================================
// 6. OPHTHALMOLOGY & ORTHOPEDICS QUANTITATIVE CLINICAL METRICS
// ============================================================================

export interface OphthalmologyOrthoMetricsResult {
  iopStatus: 'NORMAL' | 'OCULAR_HYPERTENSION_ALERT';
  iopAsymmetryMmHg: number;
  iopAsymmetryFlag: boolean;
  cupToDiscAlert: boolean;
  romRecoveryPercent: number;
  romGainDeg: number | null;
  summaryNotesAr: string[];
}

export function evaluateOphthalmologyAndOrthopedicsMetrics(input: {
  iopRightMmHg: number;
  iopLeftMmHg: number;
  cupToDiscRight: number;
  cupToDiscLeft: number;
  activeRomDeg: number;
  normalTargetRomDeg: number;
  previousRomDeg?: number | null;
  vasPainScore?: number;
}): OphthalmologyOrthoMetricsResult {
  const od = Math.max(4, Number(input.iopRightMmHg) || 15);
  const os = Math.max(4, Number(input.iopLeftMmHg) || 15);
  const cdR = Math.max(0.1, Math.min(1.0, Number(input.cupToDiscRight) || 0.3));
  const cdL = Math.max(0.1, Math.min(1.0, Number(input.cupToDiscLeft) || 0.3));

  const iopAsymmetryMmHg = Number(Math.abs(od - os).toFixed(1));
  const iopAsymmetryFlag = iopAsymmetryMmHg >= 3;
  const iopStatus = od > 21 || os > 21 ? 'OCULAR_HYPERTENSION_ALERT' : 'NORMAL';
  const cupToDiscAlert = cdR >= 0.6 || cdL >= 0.6 || Math.abs(cdR - cdL) >= 0.2;

  const targetRom = Math.max(10, Number(input.normalTargetRomDeg) || 120);
  const activeRom = Math.max(0, Number(input.activeRomDeg) || 0);
  const romRecoveryPercent = Math.min(100, Math.round((activeRom / targetRom) * 100));

  const prevRom =
    input.previousRomDeg !== undefined &&
    input.previousRomDeg !== null &&
    Number.isFinite(Number(input.previousRomDeg))
      ? Number(input.previousRomDeg)
      : null;
  const romGainDeg = prevRom !== null ? Number((activeRom - prevRom).toFixed(1)) : null;

  const summaryNotesAr: string[] = [];
  if (iopStatus === 'OCULAR_HYPERTENSION_ALERT') {
    summaryNotesAr.push(`ارتفاع ضغط العين فوق 21 مم زئبق (OD: ${od} · OS: ${os} mmHg).`);
  }
  if (iopAsymmetryFlag) {
    summaryNotesAr.push(`تباين ضغط العين بين الجهتين (${iopAsymmetryMmHg} mmHg >= 3 mmHg).`);
  }
  if (cupToDiscAlert) {
    summaryNotesAr.push(
      `نسبة التقعر للقرص البصري تستدعي تقييم العصب البصري ومجال الإبصار (OD: ${cdR} · OS: ${cdL}).`,
    );
  }
  summaryNotesAr.push(
    `استعادة مدى حركة المفصل: ${romRecoveryPercent}% (${activeRom}° من أصل ${targetRom}°)${
      romGainDeg !== null ? ` · التحسن عن الجلسة السابقة: ${romGainDeg > 0 ? '+' : ''}${romGainDeg}°` : ''
    }.`,
  );

  return {
    iopStatus,
    iopAsymmetryMmHg,
    iopAsymmetryFlag,
    cupToDiscAlert,
    romRecoveryPercent,
    romGainDeg,
    summaryNotesAr,
  };
}
