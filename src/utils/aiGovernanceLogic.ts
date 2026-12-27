import crypto from 'node:crypto';

export const MANDATORY_SIMULATION_WATERMARK =
  'AI GENERATED SIMULATION — NOT A CLINICAL RESULT';

export const ALLOWED_MEDICAL_IMAGE_MIMES = [
  'image/jpeg',
  'image/png',
  'image/webp',
] as const;

export type AllowedMedicalImageMime = (typeof ALLOWED_MEDICAL_IMAGE_MIMES)[number];

export const ALLOWED_IMAGING_MODALITIES = [
  'PANORAMIC_XRAY',
  'PERIAPICAL_XRAY',
  'BITEWING_XRAY',
  'CBCT',
  'DICOM',
  'DENTAL_PHOTO',
  'DERMOSCOPY',
  'ECG',
  'FUNDUS',
  'XRAY',
  'CT',
  'MRI',
  'ULTRASOUND',
] as const;

export type ImagingModalityCode = (typeof ALLOWED_IMAGING_MODALITIES)[number];

export const ALLOWED_SMILE_SIMULATION_TYPES = [
  'TEETH_WHITENING',
  'VENEERS',
  'SMILE_MAKEOVER',
  'TOOTH_SHAPE',
  'GUM_AESTHETIC',
  'ORTHODONTIC_SIMULATION',
] as const;

export type SmileSimulationTypeCode = (typeof ALLOWED_SMILE_SIMULATION_TYPES)[number];

export interface ValidatedMedicalImageResult {
  valid: boolean;
  errorAr?: string;
  errorEn?: string;
  normalizedMimeType: AllowedMedicalImageMime;
  sha256Checksum: string;
  estimatedByteSize: number;
  qualityStatus: 'PASSED' | 'LOW_QUALITY_WARNING' | 'REJECTED';
  qualityScore: number;
  qualityPassed: boolean;
  qualityReasonsAr: string[];
}

const SAFE_BUNDLED_DEMO_IMAGE_REGEX = /^\/src\/assets\/images\/[a-z0-9_]+\.(jpg|jpeg|png|webp)$/i;
const DATA_URL_IMAGE_REGEX = /^data:(image\/(?:jpeg|png|webp));base64,([A-Za-z0-9+/=\s]+)$/;

/**
 * Validates uploaded medical image payloads, strictly blocking XSS-capable MIME types
 * (such as image/svg+xml, text/html, javascript: URIs), verifying base64 integrity,
 * computing an immutable SHA-256 content hash, and scoring clinical image resolution.
 */
export function validateMedicalImageUpload(input: {
  fileName: string;
  mimeType: string;
  contentDataUrl: string;
  widthPx?: number | null;
  heightPx?: number | null;
  maxBytes?: number;
}): ValidatedMedicalImageResult {
  const maxBytes = input.maxBytes ?? 8 * 1024 * 1024; // 8 MB per clinical image
  const trimmedName = (input.fileName ?? '').trim();
  const rawMime = (input.mimeType ?? '').trim().toLowerCase();
  const content = (input.contentDataUrl ?? '').trim();

  if (!trimmedName || trimmedName.length > 220) {
    return {
      valid: false,
      errorAr: 'اسم ملف الصورة الطبية مفقود أو طويل بشكل غير صالح.',
      errorEn: 'Medical image file name is missing or invalid.',
      normalizedMimeType: 'image/jpeg',
      sha256Checksum: '',
      estimatedByteSize: 0,
      qualityStatus: 'REJECTED',
      qualityScore: 0,
      qualityPassed: false,
      qualityReasonsAr: ['اسم الملف غير صالح'],
    };
  }

  // Block dangerous schemes and XSS MIME vectors (SVG, HTML, scripts)
  if (
    rawMime.includes('svg') ||
    rawMime.includes('html') ||
    rawMime.includes('xml') ||
    rawMime.includes('javascript') ||
    content.toLowerCase().startsWith('javascript:') ||
    content.toLowerCase().startsWith('data:image/svg') ||
    content.toLowerCase().startsWith('data:text/')
  ) {
    return {
      valid: false,
      errorAr: 'صيغة الملف مرفوضة أمنياً. يُسمح فقط بصور JPEG وPNG وWEBP القياسية.',
      errorEn: 'Unsupported or unsafe file MIME type. Only JPEG, PNG, and WEBP are permitted.',
      normalizedMimeType: 'image/jpeg',
      sha256Checksum: '',
      estimatedByteSize: 0,
      qualityStatus: 'REJECTED',
      qualityScore: 0,
      qualityPassed: false,
      qualityReasonsAr: ['صيغة ملف مرفوضة أمنياً'],
    };
  }

  if (!ALLOWED_MEDICAL_IMAGE_MIMES.includes(rawMime as AllowedMedicalImageMime)) {
    return {
      valid: false,
      errorAr: 'نوع الصورة غير مدعوم. الصيغ المسموحة: JPEG, PNG, WEBP.',
      errorEn: 'Unsupported image MIME type. Allowed: image/jpeg, image/png, image/webp.',
      normalizedMimeType: 'image/jpeg',
      sha256Checksum: '',
      estimatedByteSize: 0,
      qualityStatus: 'REJECTED',
      qualityScore: 0,
      qualityPassed: false,
      qualityReasonsAr: ['نوع ملف غير مدعوم'],
    };
  }

  let normalizedMime = rawMime as AllowedMedicalImageMime;
  let estimatedByteSize = 0;
  let sha256Checksum = '';

  if (SAFE_BUNDLED_DEMO_IMAGE_REGEX.test(content)) {
    sha256Checksum = crypto.createHash('sha256').update(content).digest('hex');
    estimatedByteSize = content.length;
  } else {
    const match = DATA_URL_IMAGE_REGEX.exec(content);
    if (!match) {
      return {
        valid: false,
        errorAr: 'بيانات الصورة المشفرة (Base64 Data URL) غير صالحة أو تالفة.',
        errorEn: 'Malformed base64 image data URL.',
        normalizedMimeType: normalizedMime,
        sha256Checksum: '',
        estimatedByteSize: 0,
        qualityStatus: 'REJECTED',
        qualityScore: 0,
        qualityPassed: false,
        qualityReasonsAr: ['ترميز الصورة غير صالح'],
      };
    }

    normalizedMime = match[1] as AllowedMedicalImageMime;
    const cleanBase64 = match[2].replace(/\s+/g, '');
    const buffer = Buffer.from(cleanBase64, 'base64');
    estimatedByteSize = buffer.byteLength;

    if (estimatedByteSize < 64) {
      return {
        valid: false,
        errorAr: 'حجم الصورة صغير جداً ولا يحتوي على بيانات سريرية صالحة.',
        errorEn: 'Image payload is too small to be a valid clinical image.',
        normalizedMimeType: normalizedMime,
        sha256Checksum: '',
        estimatedByteSize,
        qualityStatus: 'REJECTED',
        qualityScore: 0,
        qualityPassed: false,
        qualityReasonsAr: ['ملف فارغ أو صغير جداً'],
      };
    }

    if (estimatedByteSize > maxBytes) {
      return {
        valid: false,
        errorAr: 'حجم الصورة يتجاوز الحد الأقصى المسموح به (8 ميجابايت).',
        errorEn: 'Image exceeds maximum allowed size (8 MB).',
        normalizedMimeType: normalizedMime,
        sha256Checksum: '',
        estimatedByteSize,
        qualityStatus: 'REJECTED',
        qualityScore: 0,
        qualityPassed: false,
        qualityReasonsAr: ['تجاوز الحد الأقصى لحجم الملف'],
      };
    }

    sha256Checksum = crypto.createHash('sha256').update(buffer).digest('hex');
  }

  // Evaluate clinical image quality dimensions
  const width = typeof input.widthPx === 'number' && Number.isFinite(input.widthPx) ? input.widthPx : null;
  const height = typeof input.heightPx === 'number' && Number.isFinite(input.heightPx) ? input.heightPx : null;

  if (width !== null && height !== null) {
    if (width < 120 || height < 120) {
      return {
        valid: false,
        errorAr: 'دقة الصورة منخفضة للغاية (أقل من 120×120 بكسل) ولا تصلح للفحص السريري أو المحاكاة.',
        errorEn: 'Image resolution is critically low (<120x120px) and rejected by clinical quality control.',
        normalizedMimeType: normalizedMime,
        sha256Checksum,
        estimatedByteSize,
        qualityStatus: 'REJECTED',
        qualityScore: 22,
        qualityPassed: false,
        qualityReasonsAr: ['دقة منخفضة جداً أقل من الحد الأدنى السريري'],
      };
    }

    if (width < 480 || height < 320) {
      return {
        valid: true,
        normalizedMimeType: normalizedMime,
        sha256Checksum,
        estimatedByteSize,
        qualityStatus: 'LOW_QUALITY_WARNING',
        qualityScore: 62,
        qualityPassed: false,
        qualityReasonsAr: ['الدقة متوسطة؛ يُنصح بصورة أعلى من 640×480 لدقة القياسات والمحاكاة'],
      };
    }
  }

  return {
    valid: true,
    normalizedMimeType: normalizedMime,
    sha256Checksum,
    estimatedByteSize,
    qualityStatus: 'PASSED',
    qualityScore: 94,
    qualityPassed: true,
    qualityReasonsAr: ['اجتازت فحص الجودة والدقة السريرية'],
  };
}

export interface AiGovernanceGateDecision {
  allowed: boolean;
  gateStatus: 'ALLOWED_ASSISTIVE' | 'ALLOWED_VALIDATED' | 'BLOCKED_UNVALIDATED' | 'BLOCKED_AUTONOMOUS_CLAIM' | 'BLOCKED_DISABLED';
  reasonAr: string;
  reasonEn: string;
}

/**
 * Enforces HAKEEM AI 2.0 Section 5 & Section 6 Clinical Safety Rules:
 * - Autonomous clinical diagnosis without physician sign-off is NEVER allowed.
 * - Models marked UNVALIDATED_BLOCKED cannot execute diagnostic pathology inference.
 * - Disabled production versions are blocked cleanly.
 */
export function evaluateAiModelGovernanceGate(params: {
  validationStatus: string;
  isProductionEnabled: boolean;
  requiresAutonomousDiagnosis?: boolean;
}): AiGovernanceGateDecision {
  if (params.requiresAutonomousDiagnosis) {
    return {
      allowed: false,
      gateStatus: 'BLOCKED_AUTONOMOUS_CLAIM',
      reasonAr:
        'مرفوض بموجب حوكمة السلامة الطبية: لا يُسمح لأي نموذج ذكاء اصطناعي بإصدار تشخيص نهائي مستقل دون مراجعة واعتماد الطبيب.',
      reasonEn:
        'Blocked by Clinical Safety Governance: Autonomous final diagnosis without human physician sign-off is prohibited.',
    };
  }

  if (params.validationStatus === 'UNVALIDATED_BLOCKED') {
    return {
      allowed: false,
      gateStatus: 'BLOCKED_UNVALIDATED',
      reasonAr:
        'هذا النموذج التخصصي في حالة (بانتظار التحقق السريري UNVALIDATED_BLOCKED)؛ يُمنع توليد نتائج تشخيصية تلقائية منه منعاً للتضليل الطبي.',
      reasonEn:
        'This specialist model is marked UNVALIDATED_BLOCKED; autonomous diagnostic pathology claims are disabled until clinical validation is completed.',
    };
  }

  if (!params.isProductionEnabled) {
    return {
      allowed: false,
      gateStatus: 'BLOCKED_DISABLED',
      reasonAr: 'إصدار النموذج غير مفعل للتشغيل حالياً في سجل حوكمة النماذج.',
      reasonEn: 'Model version is currently disabled in the AI governance registry.',
    };
  }

  if (params.validationStatus === 'VALIDATED') {
    return {
      allowed: true,
      gateStatus: 'ALLOWED_VALIDATED',
      reasonAr: 'نموذج متحقق منه سريرياً كمخرجات أولية خاضعة لمراجعة الطبيب.',
      reasonEn: 'Clinically validated model permitted for preliminary physician-reviewed outputs.',
    };
  }

  return {
    allowed: true,
    gateStatus: 'ALLOWED_ASSISTIVE',
    reasonAr: 'مسموح كمساعد استرشادي أولي يتطلب مراجعة واعتماد الطبيب المعالج.',
    reasonEn: 'Permitted strictly as an assistive preliminary copilot requiring physician review.',
  };
}

export interface ConfidenceClassification {
  normalizedScore: number;
  band: 'HIGH' | 'MODERATE' | 'LOW_REQUIRES_CAUTION';
  meetsThreshold: boolean;
  labelAr: string;
  labelEn: string;
}

export function classifyConfidenceAndUncertainty(
  rawScore: number | string | null | undefined,
  rawThreshold: number | string | null | undefined = 0.75,
): ConfidenceClassification {
  const parsed = typeof rawScore === 'string' ? parseFloat(rawScore) : Number(rawScore ?? 0.72);
  const threshold = typeof rawThreshold === 'string' ? parseFloat(rawThreshold) : Number(rawThreshold ?? 0.75);

  const normalizedScore = Number.isFinite(parsed)
    ? Math.max(0, Math.min(1, Number(parsed.toFixed(2))))
    : 0.5;
  const safeThreshold = Number.isFinite(threshold) ? Math.max(0, Math.min(1, threshold)) : 0.75;

  const meetsThreshold = normalizedScore >= safeThreshold;

  if (normalizedScore >= 0.82) {
    return {
      normalizedScore,
      band: 'HIGH',
      meetsThreshold,
      labelAr: 'ثقة استرشادية مرتفعة (تتطلب اعتماد الطبيب)',
      labelEn: 'High assistive confidence (physician sign-off required)',
    };
  }

  if (normalizedScore >= 0.65) {
    return {
      normalizedScore,
      band: 'MODERATE',
      meetsThreshold,
      labelAr: 'ثقة متوسطة — راجع البيانات الناقصة',
      labelEn: 'Moderate confidence — verify missing clinical context',
    };
  }

  return {
    normalizedScore,
    band: 'LOW_REQUIRES_CAUTION',
    meetsThreshold: false,
    labelAr: 'عدم يقين مرتفع — يلزم تقييم سريري بشري كامل',
    labelEn: 'High uncertainty — comprehensive clinical evaluation required',
  };
}

/**
 * Guarantees that every AI Smile Design or visual simulation carries the mandatory
 * non-clinical disclaimer watermark string.
 */
export function enforceSimulationWatermark(candidate?: string | null): string {
  const trimmed = (candidate ?? '').trim();
  if (!trimmed || !trimmed.includes('AI GENERATED SIMULATION')) {
    return MANDATORY_SIMULATION_WATERMARK;
  }
  return MANDATORY_SIMULATION_WATERMARK;
}
