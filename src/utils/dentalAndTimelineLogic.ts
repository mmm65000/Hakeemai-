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

export const ORTHODONTIC_SCREENSHOT_DISCLAIMER_AR =
  'التخطيط الحقيقي لحركة الأسنان يحتاج إلى بيانات وقياسات سريرية ونماذج متخصصة؛ لا ينبغي استخدام صورة مولدة وحدها لتحديد حركة الأسنان أو اعتماد العلاج.';

export const ORTHODONTIC_SCREENSHOT_DISCLAIMER_EN =
  'Real orthodontic tooth-movement planning requires clinical data, measurements, and specialized biomechanical models; a generated visual simulation alone must never be used to determine tooth movement or approve treatment.';

export type OrthodonticCasePreset =
  | 'MIDLINE_DIASTEMA'
  | 'ANTERIOR_CROWDING'
  | 'EXCESS_OVERJET'
  | 'CUSTOM_FDI_TARGETS';

export const ANTERIOR_UPPER_ARCH_TEETH = ['14', '13', '12', '11', '21', '22', '23', '24'] as const;
export const ANTERIOR_LOWER_ARCH_TEETH = ['44', '43', '42', '41', '31', '32', '33', '34'] as const;

export interface OrthodonticToothPose {
  toothNumber: string;
  arch: 'UPPER' | 'LOWER';
  slotIndex: number; // 0..7 left-to-right on viewer (patient right -> patient left)
  crownWidthFactor: number;
  dxMm: number;
  dyMm: number;
  rotationDeg: number;
  overjetMm: number;
  isTarget: boolean;
}

export interface InterproximalDiamondMarker {
  id: string;
  arch: 'UPPER' | 'LOWER';
  leftTooth: string;
  rightTooth: string;
  contactIndex: number; // 0..6 between slotIndex and slotIndex + 1
  kind: 'SPACE_CLOSURE' | 'IPR_REDUCTION';
  initialMm: number;
  currentMm: number;
  displayLabel: string; // e.g. ".5", ".3", ".2"
}

export interface OrthodonticSimulationInput {
  preset: OrthodonticCasePreset;
  discrepancyMm: number;
  totalStages: number;
  currentStage: number;
  targetTeeth?: ReadonlyArray<string>;
}

export interface OrthodonticSimulationSnapshot {
  preset: OrthodonticCasePreset;
  discrepancyMm: number;
  totalStages: number;
  currentStage: number;
  progressRatio: number; // 0..1
  alignmentImprovementPercent: number;
  initialOverjetMm: number;
  currentOverjetMm: number;
  targetOverjetMm: number;
  initialGapOrCrowdingMm: number;
  remainingGapMm: number;
  beforePoses: OrthodonticToothPose[];
  currentPoses: OrthodonticToothPose[];
  afterPoses: OrthodonticToothPose[];
  diamonds: InterproximalDiamondMarker[];
  stages: OrthodonticStagePreviewItem[];
  totalWeeks: number;
  disclaimerAr: string;
  disclaimerEn: string;
}

function formatMillimeterDiamondLabel(mmValue: number): string {
  const rounded = Math.round(Math.max(0, mmValue) * 10) / 10;
  if (rounded <= 0.04) return '0.0';
  if (rounded < 1) {
    return `.${Math.round(rounded * 10)}`;
  }
  return rounded.toFixed(1);
}

function getCrownWidthFactor(toothNumber: string): number {
  const pos = Number(toothNumber[1]);
  if (pos === 1) return 1.18; // Central incisor
  if (pos === 2) return 0.92; // Lateral incisor
  if (pos === 3) return 1.04; // Canine
  return 0.96; // First premolar
}

export function computeOrthodonticSimulationSnapshot(
  input: OrthodonticSimulationInput,
): OrthodonticSimulationSnapshot {
  const totalStages = Math.min(10, Math.max(3, Math.round(input.totalStages || 5)));
  const currentStage = Math.min(totalStages, Math.max(0, Math.round(input.currentStage || 0)));
  const clampedMm =
    Math.round(
      Math.min(4.5, Math.max(0.5, Number.isFinite(input.discrepancyMm) ? input.discrepancyMm : 1.6)) *
        10,
    ) / 10;

  // Smooth ease-in-out interpolation across virtual aligner stages (0 at stage 0, 1 at totalStages)
  const linearT = totalStages > 0 ? currentStage / totalStages : 1;
  const easedT =
    currentStage === 0
      ? 0
      : currentStage === totalStages
      ? 1
      : Math.round((3 * linearT * linearT - 2 * linearT * linearT * linearT) * 1000) / 1000;

  const validCustomTargets = (input.targetTeeth ?? []).filter((t) => isValidFdiTooth(t));
  const defaultTargets = ['13', '12', '11', '21', '22', '23', '42', '41', '31', '32'];
  const activeTargetSet = new Set<string>(
    validCustomTargets.length > 0 ? validCustomTargets : defaultTargets,
  );

  const scale = clampedMm / 1.6;
  const targetOverjetMm = 2.0;
  const initialOverjetMm =
    input.preset === 'EXCESS_OVERJET'
      ? Math.round((2.4 + clampedMm * 1.35) * 10) / 10
      : input.preset === 'MIDLINE_DIASTEMA'
      ? Math.round((2.4 + clampedMm * 0.45) * 10) / 10
      : Math.round((2.2 + clampedMm * 0.35) * 10) / 10;

  const buildPoseList = (t: number): OrthodonticToothPose[] => {
    const rem = 1 - t;
    const poses: OrthodonticToothPose[] = [];

    const computeInitialOffsets = (
      tooth: string,
      arch: 'UPPER' | 'LOWER',
      slotIndex: number,
    ): { dx: number; dy: number; rot: number } => {
      const isLeftOfViewer = slotIndex < 4; // patient right quadrant (1x / 4x)
      const signFromMidline = isLeftOfViewer ? -1 : 1;
      const distFromMidline = Math.abs(slotIndex - 3.5); // 0.5, 1.5, 2.5, 3.5

      if (input.preset === 'MIDLINE_DIASTEMA') {
        if (arch === 'UPPER') {
          const gapOffset =
            distFromMidline < 1
              ? signFromMidline * (clampedMm * 0.62)
              : distFromMidline < 2
              ? signFromMidline * (clampedMm * 0.34)
              : signFromMidline * (clampedMm * 0.14);
          const dy = distFromMidline < 1 ? -0.45 * scale : distFromMidline < 2 ? 0.35 * scale : 0;
          const rot = distFromMidline < 1 ? signFromMidline * 4.5 * scale : -signFromMidline * 3 * scale;
          return { dx: gapOffset, dy, rot };
        }
        return {
          dx: signFromMidline * (distFromMidline < 1.6 ? clampedMm * 0.18 : 0),
          dy: distFromMidline < 1 ? 0.3 * scale : -0.2 * scale,
          rot: signFromMidline * 2.5 * scale,
        };
      }

      if (input.preset === 'ANTERIOR_CROWDING') {
        const alt = slotIndex % 2 === 0 ? 1 : -1;
        const crowdFactor = distFromMidline < 2.6 ? 1 : 0.35;
        const dx = -signFromMidline * (0.42 * scale * crowdFactor);
        const dy = alt * (0.75 * scale * crowdFactor);
        const rot = alt * (arch === 'UPPER' ? 9.5 : 11.0) * Math.min(1.6, scale) * crowdFactor;
        return { dx, dy, rot };
      }

      if (input.preset === 'EXCESS_OVERJET') {
        if (arch === 'UPPER') {
          const flare = distFromMidline < 2 ? 1 : 0.4;
          return {
            dx: signFromMidline * (0.32 * scale * flare),
            dy: -0.85 * scale * flare,
            rot: signFromMidline * 5.5 * scale * flare,
          };
        }
        return {
          dx: -signFromMidline * 0.2 * scale,
          dy: 0.45 * scale * (distFromMidline < 2 ? 1 : 0.3),
          rot: (slotIndex % 2 === 0 ? 1 : -1) * 5.0 * scale,
        };
      }

      // CUSTOM_FDI_TARGETS
      if (!activeTargetSet.has(tooth)) {
        return { dx: 0, dy: 0, rot: 0 };
      }
      const alt = slotIndex % 2 === 0 ? 1 : -1;
      return {
        dx: signFromMidline * 0.38 * scale * alt,
        dy: alt * 0.55 * scale,
        rot: alt * 7.5 * scale,
      };
    };

    ANTERIOR_UPPER_ARCH_TEETH.forEach((tooth, idx) => {
      const init = computeInitialOffsets(tooth, 'UPPER', idx);
      poses.push({
        toothNumber: tooth,
        arch: 'UPPER',
        slotIndex: idx,
        crownWidthFactor: getCrownWidthFactor(tooth),
        dxMm: Math.round(init.dx * rem * 100) / 100 || 0,
        dyMm: Math.round(init.dy * rem * 100) / 100 || 0,
        rotationDeg: Math.round(init.rot * rem * 10) / 10 || 0,
        overjetMm: Math.round((targetOverjetMm + (initialOverjetMm - targetOverjetMm) * rem) * 10) / 10,
        isTarget: activeTargetSet.has(tooth),
      });
    });

    ANTERIOR_LOWER_ARCH_TEETH.forEach((tooth, idx) => {
      const init = computeInitialOffsets(tooth, 'LOWER', idx);
      poses.push({
        toothNumber: tooth,
        arch: 'LOWER',
        slotIndex: idx,
        crownWidthFactor: getCrownWidthFactor(tooth),
        dxMm: Math.round(init.dx * rem * 100) / 100 || 0,
        dyMm: Math.round(init.dy * rem * 100) / 100 || 0,
        rotationDeg: Math.round(init.rot * rem * 10) / 10 || 0,
        overjetMm: targetOverjetMm,
        isTarget: activeTargetSet.has(tooth),
      });
    });

    return poses;
  };

  // Build interproximal IPR / spacing diamond markers along contacts (1..5 across anterior teeth, matching clinical `.5`, `.3`, `.2` mm markers)
  const rawContacts: Array<{
    arch: 'UPPER' | 'LOWER';
    contactIndex: number;
    leftTooth: string;
    rightTooth: string;
    weight: number;
    kind: 'SPACE_CLOSURE' | 'IPR_REDUCTION';
  }> =
    input.preset === 'MIDLINE_DIASTEMA'
      ? [
          { arch: 'UPPER', contactIndex: 1, leftTooth: '13', rightTooth: '12', weight: 0.2, kind: 'SPACE_CLOSURE' },
          { arch: 'UPPER', contactIndex: 2, leftTooth: '12', rightTooth: '11', weight: 0.3, kind: 'SPACE_CLOSURE' },
          { arch: 'UPPER', contactIndex: 3, leftTooth: '11', rightTooth: '21', weight: 0.5, kind: 'SPACE_CLOSURE' },
          { arch: 'UPPER', contactIndex: 4, leftTooth: '21', rightTooth: '22', weight: 0.3, kind: 'SPACE_CLOSURE' },
          { arch: 'UPPER', contactIndex: 5, leftTooth: '22', rightTooth: '23', weight: 0.2, kind: 'SPACE_CLOSURE' },
        ]
      : [
          { arch: 'LOWER', contactIndex: 1, leftTooth: '43', rightTooth: '42', weight: 0.5, kind: 'IPR_REDUCTION' },
          { arch: 'LOWER', contactIndex: 2, leftTooth: '42', rightTooth: '41', weight: 0.2, kind: 'IPR_REDUCTION' },
          { arch: 'LOWER', contactIndex: 3, leftTooth: '41', rightTooth: '31', weight: 0.2, kind: 'IPR_REDUCTION' },
          { arch: 'LOWER', contactIndex: 4, leftTooth: '31', rightTooth: '32', weight: 0.2, kind: 'IPR_REDUCTION' },
          { arch: 'LOWER', contactIndex: 5, leftTooth: '32', rightTooth: '33', weight: 0.2, kind: 'IPR_REDUCTION' },
          { arch: 'LOWER', contactIndex: 6, leftTooth: '33', rightTooth: '34', weight: 0.3, kind: 'IPR_REDUCTION' },
        ];

  const iprScale = Math.min(1.5, Math.max(0.75, clampedMm / 1.6));
  const diamonds: InterproximalDiamondMarker[] = rawContacts.map((c) => {
    const initialVal =
      c.kind === 'IPR_REDUCTION'
        ? Math.min(0.6, Math.max(0.2, Math.round(c.weight * iprScale * 10) / 10))
        : Math.max(0.2, Math.round(clampedMm * c.weight * 10) / 10);
    const currentVal = Math.round(initialVal * (1 - easedT) * 10) / 10;
    return {
      id: `${c.arch}-${c.leftTooth}-${c.rightTooth}`,
      arch: c.arch,
      leftTooth: c.leftTooth,
      rightTooth: c.rightTooth,
      contactIndex: c.contactIndex,
      kind: c.kind,
      initialMm: initialVal,
      currentMm: currentVal,
      displayLabel: formatMillimeterDiamondLabel(currentStage === 0 ? initialVal : currentVal),
    };
  });

  // Build N-stage roadmap matching totalStages
  const targetArray = Array.from(activeTargetSet);
  const weeksPerStage = Math.max(3, Math.round(2.5 + clampedMm * 1.4));
  const stages: OrthodonticStagePreviewItem[] = Array.from({ length: totalStages }, (_, i) => {
    const stageNum = i + 1;
    const stageRatio = Math.round((stageNum / totalStages) * 100);
    if (stageNum === 1) {
      return {
        stageNumber: 1,
        stageTitleAr: '01. التسوية الأولية وتهيئة نقاط التماس (Initial Leveling & IPR Prep)',
        stageTitleEn: '01. Initial Leveling & Interproximal Contact Preparation',
        durationWeeks: weeksPerStage,
        targetTeeth: targetArray,
        expectedVisualMilestoneAr:
          'تهيئة القوس السني وتخفيف نقاط التزاحم أو الفراغ الأولي تدريجياً بنسبة 20%.',
        expectedVisualMilestoneEn:
          'Initial arch leveling and progressive contact relief across target anterior segment.',
      };
    }
    if (stageNum === totalStages) {
      return {
        stageNumber: stageNum,
        stageTitleAr: `0${stageNum}. الضبط النهائي للإطباق والتثبيت الحيوي (Finishing & Retention)`,
        stageTitleEn: `0${stageNum}. Occlusal Finishing & Post-Alignment Retention`,
        durationWeeks: 8,
        targetTeeth: targetArray,
        expectedVisualMilestoneAr:
          'اكتمال اصطفاف القوس السني الافتراضي (100%) واستقرار البروز الأمامي وتركيب المثبت (Retainer).',
        expectedVisualMilestoneEn:
          '100% virtual arch alignment milestone with overjet harmony and retainer stabilization.',
      };
    }
    return {
      stageNumber: stageNum,
      stageTitleAr: `0${stageNum}. تحريك تدريجي للمحاور وإغلاق الفراغات (${stageRatio}%)`,
      stageTitleEn: `0${stageNum}. Progressive Axial Torque & Space Closure (${stageRatio}%)`,
      durationWeeks: weeksPerStage,
      targetTeeth: targetArray,
      expectedVisualMilestoneAr: `وصول نسبة المحاذاة البصرية الافتراضية إلى ${stageRatio}% مع تقليص التفاوت إلى ${(
        clampedMm *
        (1 - stageNum / totalStages)
      ).toFixed(1)} مم.`,
      expectedVisualMilestoneEn: `Reaching ${stageRatio}% virtual alignment milestone along the anterior arch.`,
    };
  });

  const totalWeeks = stages.reduce((acc, s) => acc + s.durationWeeks, 0);
  const remainingGapMm = Math.round(clampedMm * (1 - easedT) * 100) / 100;
  const currentOverjetMm =
    Math.round((targetOverjetMm + (initialOverjetMm - targetOverjetMm) * (1 - easedT)) * 10) / 10;

  return {
    preset: input.preset,
    discrepancyMm: clampedMm,
    totalStages,
    currentStage,
    progressRatio: easedT,
    alignmentImprovementPercent: Math.round(easedT * 100),
    initialOverjetMm,
    currentOverjetMm,
    targetOverjetMm,
    initialGapOrCrowdingMm: clampedMm,
    remainingGapMm,
    beforePoses: buildPoseList(0),
    currentPoses: buildPoseList(easedT),
    afterPoses: buildPoseList(1),
    diamonds,
    stages,
    totalWeeks,
    disclaimerAr: ORTHODONTIC_SCREENSHOT_DISCLAIMER_AR,
    disclaimerEn: ORTHODONTIC_SCREENSHOT_DISCLAIMER_EN,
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
