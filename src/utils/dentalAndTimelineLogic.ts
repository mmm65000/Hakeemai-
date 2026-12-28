import type {
  DentalPlanPhaseItem,
  OrthodonticStagePreviewItem,
} from '../db/schema.ts';

export const FDI_UPPER_RIGHT_QUADRANT = ['18', '17', '16', '15', '14', '13', '12', '11'] as const;
export const FDI_UPPER_LEFT_QUADRANT = ['21', '22', '23', '24', '25', '26', '27', '28'] as const;
export const FDI_LOWER_RIGHT_QUADRANT = ['48', '47', '46', '45', '44', '43', '42', '41'] as const;
export const FDI_LOWER_LEFT_QUADRANT = ['31', '32', '33', '34', '35', '36', '37', '38'] as const;

export const ALL_FDI_PERMANENT_TEETH: readonly string[] = [
  ...FDI_UPPER_RIGHT_QUADRANT,
  ...FDI_UPPER_LEFT_QUADRANT,
  ...FDI_LOWER_RIGHT_QUADRANT,
  ...FDI_LOWER_LEFT_QUADRANT,
];

const VALID_FDI_SET = new Set<string>(ALL_FDI_PERMANENT_TEETH);

export const DENTAL_CONDITION_CODES = [
  'SOUND',
  'CARIES',
  'FILLED',
  'CROWN_VENEER',
  'ENDODONTIC_RCT',
  'IMPLANT',
  'MISSING',
  'EXTRACTION_PLANNED',
  'ORTHODONTIC_TARGET',
] as const;

export type DentalConditionCode = (typeof DENTAL_CONDITION_CODES)[number];

export const DENTAL_SURFACES = ['M', 'O', 'D', 'B', 'L'] as const;
export type DentalSurfaceCode = (typeof DENTAL_SURFACES)[number];

export const ORTHODONTIC_NON_CLINICAL_DISCLAIMER_AR =
  'خارطة مراحل الاصطفاف التقويمي المعروضة هي تصور زمني توضيحي للتثقيف الطبي فقط، ولا تُعد محاكاة ميكانيكية حيوية لحركة الجذور؛ يتطلب التخطيط التقويمي الفعلي قياسات سيفالومترية وقوالب ثلاثية الأبعاد تحت إشراف أخصائي تقويم الأسنان.';

export const ORTHODONTIC_NON_CLINICAL_DISCLAIMER_EN =
  'Illustrative orthodontic stage timeline is for patient education only and is not a biomechanical root-movement prediction; clinical orthodontic planning requires cephalometric analysis and 3D scans supervised by an orthodontist.';

export function isValidFdiTooth(toothNumber: string): boolean {
  return VALID_FDI_SET.has(toothNumber.trim());
}

export function getToothAnatomicalLabel(
  toothNumber: string,
  lang: 'ar' | 'en' = 'ar',
): string {
  const trimmed = toothNumber.trim();
  if (!isValidFdiTooth(trimmed)) return trimmed;
  const quadrant = trimmed[0];
  const pos = Number(trimmed[1]);

  const quadAr =
    quadrant === '1'
      ? 'علوي أيمن'
      : quadrant === '2'
      ? 'علوي أيسر'
      : quadrant === '3'
      ? 'سفلي أيسر'
      : 'سفلي أيمن';
  const quadEn =
    quadrant === '1'
      ? 'Upper Right'
      : quadrant === '2'
      ? 'Upper Left'
      : quadrant === '3'
      ? 'Lower Left'
      : 'Lower Right';

  const typeAr =
    pos === 1
      ? 'قاطع مركزي'
      : pos === 2
      ? 'قاطع جانبي'
      : pos === 3
      ? 'ناب'
      : pos === 4
      ? 'ضاحك أول'
      : pos === 5
      ? 'ضاحك ثانٍ'
      : pos === 6
      ? 'رحى أولى'
      : pos === 7
      ? 'رحى ثانية'
      : 'رحى ثالثة (ضرس عقل)';

  const typeEn =
    pos === 1
      ? 'Central Incisor'
      : pos === 2
      ? 'Lateral Incisor'
      : pos === 3
      ? 'Canine'
      : pos === 4
      ? 'First Premolar'
      : pos === 5
      ? 'Second Premolar'
      : pos === 6
      ? 'First Molar'
      : pos === 7
      ? 'Second Molar'
      : 'Third Molar';

  return lang === 'ar' ? `${typeAr} ${quadAr} (${trimmed})` : `${quadEn} ${typeEn} (${trimmed})`;
}

export interface DentalChartSummaryMetrics {
  totalPermanentTeeth: number;
  soundCount: number;
  decayedCount: number;
  missingCount: number;
  filledOrRestoredCount: number;
  orthodonticTargetCount: number;
  dmftIndex: number;
}

export function computeDmftAndChartSummary(
  conditions: ReadonlyArray<{ toothNumber: string; conditionCode: string }>,
): DentalChartSummaryMetrics {
  const latestByTooth = new Map<string, string>();
  for (const row of conditions) {
    const code = row.toothNumber.trim();
    if (isValidFdiTooth(code)) {
      latestByTooth.set(code, row.conditionCode);
    }
  }

  let decayedCount = 0;
  let missingCount = 0;
  let filledOrRestoredCount = 0;
  let orthodonticTargetCount = 0;

  for (const tooth of ALL_FDI_PERMANENT_TEETH) {
    const status = latestByTooth.get(tooth) ?? 'SOUND';
    if (status === 'CARIES' || status === 'EXTRACTION_PLANNED') {
      decayedCount += 1;
    } else if (status === 'MISSING') {
      missingCount += 1;
    } else if (
      status === 'FILLED' ||
      status === 'CROWN_VENEER' ||
      status === 'ENDODONTIC_RCT' ||
      status === 'IMPLANT'
    ) {
      filledOrRestoredCount += 1;
    } else if (status === 'ORTHODONTIC_TARGET') {
      orthodonticTargetCount += 1;
    }
  }

  const nonSound =
    decayedCount + missingCount + filledOrRestoredCount + orthodonticTargetCount;
  return {
    totalPermanentTeeth: ALL_FDI_PERMANENT_TEETH.length,
    soundCount: Math.max(0, ALL_FDI_PERMANENT_TEETH.length - nonSound),
    decayedCount,
    missingCount,
    filledOrRestoredCount,
    orthodonticTargetCount,
    dmftIndex: decayedCount + missingCount + filledOrRestoredCount,
  };
}

export interface DentalPlanSummaryMetrics {
  totalEstimatedCost: number;
  completedCost: number;
  remainingCost: number;
  totalPhasesCount: number;
  completedPhasesCount: number;
  completionPercent: number;
}

export function calculateDentalPlanMetrics(
  phases: ReadonlyArray<Pick<DentalPlanPhaseItem, 'estimatedFee' | 'status'>>,
): DentalPlanSummaryMetrics {
  let totalEstimatedCost = 0;
  let completedCost = 0;
  let completedPhasesCount = 0;

  for (const p of phases) {
    const fee = Number.isFinite(p.estimatedFee) && p.estimatedFee > 0 ? p.estimatedFee : 0;
    totalEstimatedCost += fee;
    if (p.status === 'COMPLETED') {
      completedCost += fee;
      completedPhasesCount += 1;
    }
  }

  const totalPhasesCount = phases.length;
  const completionPercent =
    totalPhasesCount > 0 ? Math.round((completedPhasesCount / totalPhasesCount) * 100) : 0;

  return {
    totalEstimatedCost: Math.round(totalEstimatedCost * 100) / 100,
    completedCost: Math.round(completedCost * 100) / 100,
    remainingCost: Math.round(Math.max(0, totalEstimatedCost - completedCost) * 100) / 100,
    totalPhasesCount,
    completedPhasesCount,
    completionPercent,
  };
}

export interface DentalPlanInvoiceLineItem {
  description: string;
  quantity: number;
  unitPrice: number;
  lineTotal: number;
}

export function formatDentalPlanInvoiceMarker(planId: number): string {
  return `[DENTAL-PLAN-#${planId}]`;
}

export function extractDentalPlanIdFromInvoiceItemDescription(description: string): number | null {
  const match = /^\[DENTAL-PLAN-#(\d+)\]/u.exec(description.trim());
  if (!match) return null;
  const parsed = Number(match[1]);
  return Number.isSafeInteger(parsed) && parsed > 0 ? parsed : null;
}

export function buildDentalPlanInvoiceLineItems(
  planId: number,
  planTitle: string,
  phases: ReadonlyArray<
    Pick<
      DentalPlanPhaseItem,
      'phaseOrder' | 'toothNumber' | 'procedureCode' | 'procedureName' | 'estimatedFee'
    >
  >,
): DentalPlanInvoiceLineItem[] {
  const marker = formatDentalPlanInvoiceMarker(planId);
  const cleanTitle = planTitle.trim() || 'خطة علاج أسنان';
  const items: DentalPlanInvoiceLineItem[] = [];

  for (const ph of phases) {
    const fee = Number.isFinite(ph.estimatedFee) ? Math.round(ph.estimatedFee * 100) / 100 : 0;
    if (fee <= 0) continue;
    const toothLabel = ph.toothNumber?.trim() ? `FDI ${ph.toothNumber.trim()}` : 'FDI';
    const procCode = ph.procedureCode?.trim() ? ` (${ph.procedureCode.trim()})` : '';
    items.push({
      description: `${marker} المرحلة ${ph.phaseOrder} [${toothLabel}]${procCode}: ${ph.procedureName.trim()} — ${cleanTitle}`,
      quantity: 1,
      unitPrice: fee,
      lineTotal: fee,
    });
  }

  return items;
}

export function buildIllustrativeOrthodonticRoadmap(
  targetTeeth: ReadonlyArray<string>,
  discrepancyMm = 1.4,
): {
  stages: OrthodonticStagePreviewItem[];
  totalWeeks: number;
  disclaimerAr: string;
  disclaimerEn: string;
} {
  const validTargets = targetTeeth.filter((t) => isValidFdiTooth(t));
  const effectiveTeeth = validTargets.length > 0 ? validTargets : ['13', '12', '11', '21', '22', '23'];
  const clampedMm = Math.min(8, Math.max(0.5, Number.isFinite(discrepancyMm) ? discrepancyMm : 1.4));
  const baseFactor = Math.max(1, Math.round(clampedMm * 2.5));

  const stages: OrthodonticStagePreviewItem[] = [
    {
      stageNumber: 1,
      stageTitleAr: '01. التسوية الأولية وتهيئة القوس السني (Leveling & Alignment)',
      stageTitleEn: '01. Initial Leveling & Arch Alignment',
      durationWeeks: 4 + baseFactor,
      targetTeeth: effectiveTeeth,
      expectedVisualMilestoneAr:
        'تخفيف التزاحم الطفيف وتهيئة نقاط التماس للأسنان الأمامية المستهدفة دون إجهاد اللثة.',
      expectedVisualMilestoneEn:
        'Gentle initial alignment and contact-point preparation across target anterior teeth.',
    },
    {
      stageNumber: 2,
      stageTitleAr: '02. تقريب المحاور وإغلاق الفراغات البينية تدريجياً (Space Closure)',
      stageTitleEn: '02. Progressive Midline & Interdental Space Closure',
      durationWeeks: 6 + baseFactor * 2,
      targetTeeth: effectiveTeeth,
      expectedVisualMilestoneAr: `تقليص الفراغ البيني المقدر (${clampedMm.toFixed(1)} مم) تدريجياً مع ضبط خط الوسط العلوي.`,
      expectedVisualMilestoneEn: `Gradual reduction of estimated ${clampedMm.toFixed(1)}mm spacing while harmonizing dental midline.`,
    },
    {
      stageNumber: 3,
      stageTitleAr: '03. الضبط التفصيلي للإطباق والحواف القاطعة (Finishing & Detailing)',
      stageTitleEn: '03. Occlusal Finishing & Incisal Edge Detailing',
      durationWeeks: 4 + baseFactor,
      targetTeeth: effectiveTeeth,
      expectedVisualMilestoneAr:
        'تحقيق التناظر البصري لقوس الابتسامة واستقرار نقاط الإطباق الأمامية والخلفية.',
      expectedVisualMilestoneEn:
        'Refining incisal symmetry, smile arc harmony, and stable occlusal contacts.',
    },
    {
      stageNumber: 4,
      stageTitleAr: '04. التثبيت الحيوي والمتابعة الدورية (Retention Phase)',
      stageTitleEn: '04. Post-Alignment Retention & Stability Monitoring',
      durationWeeks: 12,
      targetTeeth: effectiveTeeth,
      expectedVisualMilestoneAr:
        'تركيب المثبت التقويمي (Retainer) للحفاظ على استقرار الاصطفاف ومنع النكس.',
      expectedVisualMilestoneEn:
        'Placement of orthodontic retainer to maintain alignment and prevent relapse.',
    },
  ];

  const totalWeeks = stages.reduce((acc, st) => acc + st.durationWeeks, 0);
  return {
    stages,
    totalWeeks,
    disclaimerAr: ORTHODONTIC_NON_CLINICAL_DISCLAIMER_AR,
    disclaimerEn: ORTHODONTIC_NON_CLINICAL_DISCLAIMER_EN,
  };
}

export type HealthTimelineCategory =
  | 'VISIT_EMR'
  | 'SPECIALTY_EXAM'
  | 'VITAL_SIGNS'
  | 'DENTAL_PLAN'
  | 'IMAGING_STUDY'
  | 'SMILE_SIMULATION'
  | 'LAB_RAD_ORDER'
  | 'PRESCRIPTION'
  | 'AI_RECOMMENDATION';

export interface HealthTimelineEvent {
  uid: string;
  category: HealthTimelineCategory;
  occurredAt: string; // ISO string
  titleAr: string;
  titleEn: string;
  subtitle: string;
  summary: string;
  specialtyCode?: string | null;
  statusTag?: string | null;
  metrics?: Record<string, string | number | boolean | null>;
}

export function mergeAndSortHealthTimeline(
  events: ReadonlyArray<HealthTimelineEvent>,
): {
  timeline: HealthTimelineEvent[];
  countsByCategory: Record<HealthTimelineCategory, number>;
} {
  const countsByCategory: Record<HealthTimelineCategory, number> = {
    VISIT_EMR: 0,
    SPECIALTY_EXAM: 0,
    VITAL_SIGNS: 0,
    DENTAL_PLAN: 0,
    IMAGING_STUDY: 0,
    SMILE_SIMULATION: 0,
    LAB_RAD_ORDER: 0,
    PRESCRIPTION: 0,
    AI_RECOMMENDATION: 0,
  };

  const seen = new Set<string>();
  const deduped: HealthTimelineEvent[] = [];

  for (const ev of events) {
    if (!ev.uid || seen.has(ev.uid)) continue;
    seen.add(ev.uid);
    countsByCategory[ev.category] = (countsByCategory[ev.category] ?? 0) + 1;
    deduped.push(ev);
  }

  deduped.sort((a, b) => {
    const ta = Date.parse(a.occurredAt) || 0;
    const tb = Date.parse(b.occurredAt) || 0;
    if (tb !== ta) return tb - ta;
    return b.uid.localeCompare(a.uid);
  });

  return {
    timeline: deduped,
    countsByCategory,
  };
}
