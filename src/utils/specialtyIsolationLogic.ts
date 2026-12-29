import type { AppLanguage, MedicalSpecialtyCode } from '../types/hakeem';
import type { SpecialtyWorkbenchMode } from '../components/SpecialtyAiWorkbenchPanel';

export type ClinicPracticeMode = 'SINGLE_SPECIALTY' | 'MULTI_SPECIALTY';

export const VALID_MEDICAL_SPECIALTY_CODES: readonly MedicalSpecialtyCode[] = [
  'DENTISTRY',
  'INTERNAL_MEDICINE',
  'CARDIOLOGY',
  'OPHTHALMOLOGY',
  'DERMATOLOGY',
  'PEDIATRICS',
  'OBGYN',
  'ORTHOPEDICS',
  'ENT',
  'RADIOLOGY',
  'PHYSIOTHERAPY',
  'COSMETIC_MEDICINE',
] as const;

const VALID_SPECIALTY_SET = new Set<string>(VALID_MEDICAL_SPECIALTY_CODES);

export function isValidMedicalSpecialtyCode(code: unknown): code is MedicalSpecialtyCode {
  return typeof code === 'string' && VALID_SPECIALTY_SET.has(code.trim().toUpperCase());
}

export function normalizeMedicalSpecialtyCode(code: unknown): MedicalSpecialtyCode | null {
  if (typeof code !== 'string') return null;
  const upper = code.trim().toUpperCase();
  return VALID_SPECIALTY_SET.has(upper) ? (upper as MedicalSpecialtyCode) : null;
}

const SPECIALTY_NAME_KEYWORDS: ReadonlyArray<{
  code: MedicalSpecialtyCode;
  pattern: RegExp;
}> = [
  { code: 'DENTISTRY', pattern: /أسنان|اسنان|ابتسامة|تقويم|dental|dentist|smile|orthodont/i },
  { code: 'CARDIOLOGY', pattern: /قلب|أوعية|cardio|heart/i },
  { code: 'OPHTHALMOLOGY', pattern: /عيون|رمد|إبصار|ophthal|eye|vision/i },
  { code: 'DERMATOLOGY', pattern: /جلدية|ليزر|بشرة|derma|skin/i },
  { code: 'PEDIATRICS', pattern: /أطفال|اطفال|حديثي الولادة|pediat|child/i },
  { code: 'OBGYN', pattern: /نساء|توليد|حمل|obgyn|obstet|gynec/i },
  { code: 'ORTHOPEDICS', pattern: /عظام|مفاصل|كسور|orthop|bone|joint/i },
  { code: 'ENT', pattern: /أنف|أذن|حنجرة|\bent\b|otolaryng/i },
  { code: 'RADIOLOGY', pattern: /أشعة|اشعة|تصوير|radiol|imaging|xray/i },
  { code: 'PHYSIOTHERAPY', pattern: /علاج طبيعي|تأهيل|physio|rehab/i },
  { code: 'COSMETIC_MEDICINE', pattern: /تجميل|فيلر|بوتوكس|cosmetic|aesthetic/i },
  { code: 'INTERNAL_MEDICINE', pattern: /باطنة|باطنه|internal med/i },
];

/**
 * Infers matching medical specialty codes from clinic names ONLY when a raw API caller
 * omits explicit `primarySpecialtyCode`. Defaults to `['INTERNAL_MEDICINE']`.
 */
export function inferFallbackSpecialtiesFromClinicName(
  clinicNameAr?: string | null,
  clinicNameEn?: string | null,
): MedicalSpecialtyCode[] {
  const combined = `${clinicNameAr ?? ''} ${clinicNameEn ?? ''}`.trim();
  if (!combined) return ['INTERNAL_MEDICINE'];

  const matched: MedicalSpecialtyCode[] = [];
  for (const entry of SPECIALTY_NAME_KEYWORDS) {
    if (entry.pattern.test(combined) && !matched.includes(entry.code)) {
      matched.push(entry.code);
    }
  }

  return matched.length > 0 ? matched : ['INTERNAL_MEDICINE'];
}

export interface ResolveRegistrationSpecialtiesInput {
  primarySpecialtyCode?: string | null;
  practiceMode?: ClinicPracticeMode;
  additionalSpecialtyCodes?: readonly string[] | null;
  clinicNameAr?: string | null;
  clinicNameEn?: string | null;
}

/**
 * Resolves the exact list of medical specialties to enable when creating a clinic account.
 * - When `practiceMode === 'SINGLE_SPECIALTY'` (default when `primarySpecialtyCode` is given),
 *   strictly isolates the account to `[primarySpecialtyCode]`.
 * - When `practiceMode === 'MULTI_SPECIALTY'`, enables `[primarySpecialtyCode, ...additional]`,
 *   deduplicated while preserving primary specialty first.
 */
export function resolveRegistrationSpecialtyCodes(
  input: ResolveRegistrationSpecialtiesInput,
): {
  primarySpecialtyCode: MedicalSpecialtyCode;
  enabledSpecialtyCodes: MedicalSpecialtyCode[];
  practiceMode: ClinicPracticeMode;
} {
  const normalizedPrimary = normalizeMedicalSpecialtyCode(input.primarySpecialtyCode);

  if (!normalizedPrimary) {
    const inferred = inferFallbackSpecialtiesFromClinicName(
      input.clinicNameAr,
      input.clinicNameEn,
    );
    return {
      primarySpecialtyCode: inferred[0],
      enabledSpecialtyCodes: inferred,
      practiceMode: inferred.length > 1 ? 'MULTI_SPECIALTY' : 'SINGLE_SPECIALTY',
    };
  }

  const mode: ClinicPracticeMode =
    input.practiceMode === 'MULTI_SPECIALTY' ? 'MULTI_SPECIALTY' : 'SINGLE_SPECIALTY';

  if (mode === 'SINGLE_SPECIALTY') {
    return {
      primarySpecialtyCode: normalizedPrimary,
      enabledSpecialtyCodes: [normalizedPrimary],
      practiceMode: 'SINGLE_SPECIALTY',
    };
  }

  const result: MedicalSpecialtyCode[] = [normalizedPrimary];
  for (const raw of input.additionalSpecialtyCodes ?? []) {
    const code = normalizeMedicalSpecialtyCode(raw);
    if (code && !result.includes(code)) {
      result.push(code);
    }
  }

  return {
    primarySpecialtyCode: normalizedPrimary,
    enabledSpecialtyCodes: result,
    practiceMode: result.length > 1 ? 'MULTI_SPECIALTY' : 'SINGLE_SPECIALTY',
  };
}

export function isSpecialtyEnabledForClinic(
  specialtyCode: string,
  enabledCodes?: readonly MedicalSpecialtyCode[] | null,
): boolean {
  const normalized = normalizeMedicalSpecialtyCode(specialtyCode);
  if (!normalized) return false;
  if (!enabledCodes || enabledCodes.length === 0) return false;
  return enabledCodes.includes(normalized);
}

export const SPECIALTY_SHORT_LABELS: Record<
  MedicalSpecialtyCode,
  { ar: string; en: string; clinicNavAr: string; clinicNavEn: string; doctorQualificationAr: string }
> = {
  DENTISTRY: {
    ar: 'طب وجراحة الأسنان',
    en: 'Dentistry',
    clinicNavAr: 'عيادة طب الأسنان',
    clinicNavEn: 'Dental Clinic',
    doctorQualificationAr: 'أخصائي طب وجراحة وتجميل الأسنان',
  },
  INTERNAL_MEDICINE: {
    ar: 'الباطنة العامة',
    en: 'Internal Medicine',
    clinicNavAr: 'عيادة الباطنة العامة',
    clinicNavEn: 'Internal Medicine',
    doctorQualificationAr: 'استشاري الأمراض الباطنية العامة',
  },
  CARDIOLOGY: {
    ar: 'القلب والأوعية الدموية',
    en: 'Cardiology',
    clinicNavAr: 'عيادة القلب والأوعية',
    clinicNavEn: 'Cardiology Clinic',
    doctorQualificationAr: 'استشاري أمراض القلب والأوعية الدموية',
  },
  OPHTHALMOLOGY: {
    ar: 'طب وجراحة العيون',
    en: 'Ophthalmology',
    clinicNavAr: 'عيادة طب وجراحة العيون',
    clinicNavEn: 'Ophthalmology Clinic',
    doctorQualificationAr: 'استشاري طب وجراحة العيون والليزك',
  },
  DERMATOLOGY: {
    ar: 'الجلدية والليزر',
    en: 'Dermatology',
    clinicNavAr: 'عيادة الجلدية والليزر',
    clinicNavEn: 'Dermatology Clinic',
    doctorQualificationAr: 'أخصائي الأمراض الجلدية والعلاج بالليزر',
  },
  PEDIATRICS: {
    ar: 'طب الأطفال وحديثي الولادة',
    en: 'Pediatrics',
    clinicNavAr: 'عيادة طب الأطفال',
    clinicNavEn: 'Pediatrics Clinic',
    doctorQualificationAr: 'استشاري طب الأطفال وحديثي الولادة',
  },
  OBGYN: {
    ar: 'النساء والتوليد',
    en: 'OB/GYN',
    clinicNavAr: 'عيادة النساء والتوليد',
    clinicNavEn: 'OB/GYN Clinic',
    doctorQualificationAr: 'استشاري أمراض النساء والتوليد',
  },
  ORTHOPEDICS: {
    ar: 'جراحة العظام والمفاصل',
    en: 'Orthopedics',
    clinicNavAr: 'عيادة العظام والمفاصل',
    clinicNavEn: 'Orthopedics Clinic',
    doctorQualificationAr: 'استشاري جراحة العظام والمفاصل',
  },
  ENT: {
    ar: 'الأنف والأذن والحنجرة',
    en: 'ENT Clinic',
    clinicNavAr: 'عيادة الأنف والأذن',
    clinicNavEn: 'ENT Clinic',
    doctorQualificationAr: 'أخصائي الأنف والأذن والحنجرة',
  },
  RADIOLOGY: {
    ar: 'الأشعة والتصوير التشخيصي',
    en: 'Radiology',
    clinicNavAr: 'وحدة الأشعة التشخيصية',
    clinicNavEn: 'Diagnostic Radiology',
    doctorQualificationAr: 'استشاري الأشعة والتصوير التشخيصي',
  },
  PHYSIOTHERAPY: {
    ar: 'العلاج الطبيعي والتأهيل',
    en: 'Physiotherapy',
    clinicNavAr: 'مركز العلاج الطبيعي',
    clinicNavEn: 'Physiotherapy Rehab',
    doctorQualificationAr: 'أخصائي العلاج الطبيعي والتأهيل الحركي',
  },
  COSMETIC_MEDICINE: {
    ar: 'الطب التجميلي غير الجراحي',
    en: 'Aesthetic Medicine',
    clinicNavAr: 'عيادة الطب التجميلي',
    clinicNavEn: 'Aesthetic Clinic',
    doctorQualificationAr: 'أخصائي الطب التجميلي غير الجراحي',
  },
};

/**
 * Computes the sidebar navigation label for the Specialty Workspace based on the clinic's enabled specialties.
 * - Single-specialty clinic: shows the exact specialty clinic name (e.g. "عيادة طب وجراحة العيون")
 * - Multi-specialty center: shows "التخصصات الطبية (N)"
 */
export function getWorkspaceSpecialtyNavLabel(
  enabledCodes: readonly MedicalSpecialtyCode[] | undefined | null,
  language: AppLanguage,
): string {
  const isAr = language === 'ar';
  if (!enabledCodes || enabledCodes.length === 0) {
    return isAr ? 'التخصص الطبي' : 'Specialty Workspace';
  }
  if (enabledCodes.length === 1) {
    const meta = SPECIALTY_SHORT_LABELS[enabledCodes[0]];
    return meta ? (isAr ? meta.clinicNavAr : meta.clinicNavEn) : enabledCodes[0];
  }
  return isAr
    ? `التخصصات الطبية (${enabledCodes.length})`
    : `Medical Specialties (${enabledCodes.length})`;
}

/**
 * Maps enabled clinic specialties to the allowed quantitative AI workbenches so doctors only see
 * calculators relevant to their clinic's enabled specialty(ies) plus universal Rx drug-allergy safety.
 */
export function getAllowedWorkbenchModesForSpecialties(
  enabledCodes?: readonly MedicalSpecialtyCode[] | null,
): SpecialtyWorkbenchMode[] {
  if (!enabledCodes || enabledCodes.length === 0) {
    return [
      'INTERNAL_MEDICINE_LABS_RX',
      'CARDIOLOGY_ECG_ECHO',
      'DERMATOLOGY_ABCDE',
      'OPHTHALMOLOGY_ORTHO_METRICS',
    ];
  }

  const allowed: SpecialtyWorkbenchMode[] = [];
  const add = (mode: SpecialtyWorkbenchMode) => {
    if (!allowed.includes(mode)) allowed.push(mode);
  };

  for (const code of enabledCodes) {
    if (code === 'CARDIOLOGY') {
      add('CARDIOLOGY_ECG_ECHO');
    }
    if (code === 'DERMATOLOGY' || code === 'COSMETIC_MEDICINE') {
      add('DERMATOLOGY_ABCDE');
    }
    if (code === 'OPHTHALMOLOGY' || code === 'ORTHOPEDICS' || code === 'PHYSIOTHERAPY') {
      add('OPHTHALMOLOGY_ORTHO_METRICS');
    }
    if (
      code === 'INTERNAL_MEDICINE' ||
      code === 'PEDIATRICS' ||
      code === 'OBGYN' ||
      code === 'ENT' ||
      code === 'DENTISTRY' ||
      code === 'RADIOLOGY'
    ) {
      add('INTERNAL_MEDICINE_LABS_RX');
    }
  }

  // Always keep Rx & Allergy Drug-Safety Guardrail available as secondary safety tool if not yet added
  add('INTERNAL_MEDICINE_LABS_RX');

  return allowed;
}
