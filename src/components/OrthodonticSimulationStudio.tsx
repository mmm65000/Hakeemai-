import React, { useEffect, useMemo, useState } from 'react';
import {
  CheckCircle2,
  Pause,
  Play,
  Printer,
  RefreshCw,
  RotateCcw,
  Save,
  ShieldAlert,
  SkipBack,
  SkipForward,
  SlidersHorizontal,
} from 'lucide-react';
import { apiFetch } from '../lib/firebase';
import type { AppLanguage } from '../types/hakeem';
import type { DentalPlanPhaseItem, OrthodonticStagePreviewItem } from '../db/schema';
import {
  ANTERIOR_LOWER_ARCH_TEETH,
  ANTERIOR_UPPER_ARCH_TEETH,
  ORTHODONTIC_SCREENSHOT_DISCLAIMER_AR,
  ORTHODONTIC_SCREENSHOT_DISCLAIMER_EN,
  computeOrthodonticSimulationSnapshot,
  type InterproximalDiamondMarker,
  type OrthodonticCasePreset,
  type OrthodonticToothPose,
} from '../utils/dentalAndTimelineLogic';
import type { PrintableImageBlock } from './DentalSmileStudio';

interface PatientOption {
  id: number;
  fullName: string;
  mrn: string;
}

interface DoctorOption {
  id: number;
  fullName: string;
  qualification?: string;
  specialty?: string;
}

interface ToothConditionRow {
  id: number;
  toothNumber: string;
  conditionCode: string;
}

interface PersistedDentalPlanRow {
  id: number;
  planTitle: string;
  status: 'DRAFT' | 'APPROVED' | 'IN_PROGRESS' | 'COMPLETED';
  totalEstimatedCost: string;
  phasesJson: DentalPlanPhaseItem[];
  orthodonticStagesJson: OrthodonticStagePreviewItem[];
  clinicalDisclaimer: string;
  doctorName: string | null;
  createdAt: string;
}

interface OrthodonticSimulationStudioProps {
  language: AppLanguage;
  canWriteEmr: boolean;
  initialPatientId?: number;
  onRequestPrint: (
    title: string,
    lines: string[],
    images?: PrintableImageBlock[],
  ) => void;
  onNotify: (msg: string, type?: 'success' | 'error') => void;
  onDataChanged?: () => void;
}

const CASE_PRESETS: Array<{
  code: OrthodonticCasePreset;
  labelAr: string;
  labelEn: string;
  defaultMm: number;
}> = [
  {
    code: 'ANTERIOR_CROWDING',
    labelAr: 'تزاحم أمامي مع برد مينا بيني (Anterior Crowding + IPR)',
    labelEn: 'Anterior Crowding with Interproximal IPR',
    defaultMm: 1.6,
  },
  {
    code: 'MIDLINE_DIASTEMA',
    labelAr: 'فراغ وسطي وبيني بالأسنان الأمامية (Midline & Anterior Diastema)',
    labelEn: 'Midline & Anterior Spacing Closure',
    defaultMm: 2.2,
  },
  {
    code: 'EXCESS_OVERJET',
    labelAr: 'بروز أمامي علوي زائد (Excess Maxillary Overjet)',
    labelEn: 'Excess Maxillary Overjet Retraction',
    defaultMm: 2.4,
  },
  {
    code: 'CUSTOM_FDI_TARGETS',
    labelAr: 'مزامنة الأسنان المستهدفة من مخطط FDI للمريض',
    labelEn: 'Custom Target Teeth from Patient FDI Chart',
    defaultMm: 1.5,
  },
];

const SLOT_X_COORDS = [66, 102, 137, 177, 223, 263, 298, 334] as const;

interface DentalArchSvgProps {
  poses: OrthodonticToothPose[];
  diamonds?: InterproximalDiamondMarker[];
  showDiamonds?: boolean;
  showFdiNumbers?: boolean;
  showAttachments?: boolean;
  mode?: 'FULL_FRONTAL' | 'UPPER_FOCUS';
  captionLabel?: string;
  testId?: string;
}

function DentalArchSvg({
  poses,
  diamonds = [],
  showDiamonds = true,
  showFdiNumbers = true,
  showAttachments = true,
  mode = 'FULL_FRONTAL',
  captionLabel,
  testId,
}: DentalArchSvgProps) {
  const upperPoses = poses.filter((p) => p.arch === 'UPPER');
  const lowerPoses = poses.filter((p) => p.arch === 'LOWER');
  const isCompact = mode === 'UPPER_FOCUS';
  const viewBox = isCompact ? '25 22 350 155' : '0 0 400 265';

  return (
    <svg
      viewBox={viewBox}
      direction="ltr"
      data-testid={testId}
      role="img"
      aria-label={captionLabel || 'Orthodontic dental arch visual simulation'}
      className="w-full h-auto block select-none [direction:ltr]"
    >
      <defs>
        <linearGradient id="ortho-bg-grad" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stopColor="#F8FAFC" />
          <stop offset="100%" stopColor="#E2E8F0" />
        </linearGradient>
        <linearGradient id="ortho-gingiva-upper" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stopColor="#C97378" />
          <stop offset="60%" stopColor="#DF8B90" />
          <stop offset="100%" stopColor="#E79B9F" />
        </linearGradient>
        <linearGradient id="ortho-gingiva-lower" x1="0" y1="1" x2="0" y2="0">
          <stop offset="0%" stopColor="#C46D73" />
          <stop offset="65%" stopColor="#DC878C" />
          <stop offset="100%" stopColor="#E6989C" />
        </linearGradient>
        <linearGradient id="ortho-enamel-grad" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stopColor="#FFFFFF" />
          <stop offset="72%" stopColor="#F7F5EE" />
          <stop offset="100%" stopColor="#E7E2D3" />
        </linearGradient>
      </defs>

      {/* Studio backdrop */}
      <rect x="0" y="0" width="400" height="265" rx="12" fill="url(#ortho-bg-grad)" />

      {/* Oral cavity dark interior */}
      <ellipse cx="200" cy="124" rx="154" ry="52" fill="#4A2026" />

      {/* Upper Maxillary Gingiva Contour */}
      <path
        d="M 42 96 C 50 34, 122 24, 200 24 C 278 24, 350 34, 358 96 C 325 108, 265 112, 200 112 C 135 112, 75 108, 42 96 Z"
        fill="url(#ortho-gingiva-upper)"
        stroke="#B86268"
        strokeWidth="1.2"
      />

      {/* Lower Mandibular Gingiva Contour */}
      {!isCompact && (
        <path
          d="M 48 152 C 80 140, 138 136, 200 136 C 262 136, 320 140, 352 152 C 344 206, 274 218, 200 218 C 126 218, 56 206, 48 152 Z"
          fill="url(#ortho-gingiva-lower)"
          stroke="#B35D63"
          strokeWidth="1.2"
        />
      )}

      {/* Lower Mandibular Teeth Crowns (rendered behind upper incisal overlap) */}
      {!isCompact &&
        lowerPoses.map((pose) => {
          const archCurveY = Math.pow(Math.abs(pose.slotIndex - 3.5), 1.7) * 1.4;
          const cx = SLOT_X_COORDS[pose.slotIndex] + pose.dxMm * 7.2;
          const cy = 144 + archCurveY + pose.dyMm * 5.8;
          const w = 26 * pose.crownWidthFactor;
          const h = pose.slotIndex === 3 || pose.slotIndex === 4 ? 34 : 32;

          return (
            <g
              key={pose.toothNumber}
              transform={`translate(${cx.toFixed(1)}, ${cy.toFixed(1)}) rotate(${pose.rotationDeg.toFixed(1)})`}
            >
              <path
                d={`M ${(-w * 0.46).toFixed(1)} ${(-h * 0.44).toFixed(1)}
                    Q 0 ${(-h * 0.52).toFixed(1)} ${(w * 0.46).toFixed(1)} ${(-h * 0.44).toFixed(1)}
                    L ${(w * 0.38).toFixed(1)} ${(h * 0.38).toFixed(1)}
                    Q 0 ${(h * 0.52).toFixed(1)} ${(-w * 0.38).toFixed(1)} ${(h * 0.38).toFixed(1)} Z`}
                fill="url(#ortho-enamel-grad)"
                stroke="#C7BFA9"
                strokeWidth="1.15"
              />
              {showAttachments && pose.isTarget && (
                <rect
                  x="-3.2"
                  y="-3"
                  width="6.4"
                  height="4.4"
                  rx="1.2"
                  fill="#E18D8D"
                  opacity="0.85"
                />
              )}
              {showFdiNumbers && (
                <text
                  x="0"
                  y={h * 0.24}
                  textAnchor="middle"
                  fontSize="7.5"
                  fontFamily="monospace"
                  fontWeight="700"
                  fill="#64748B"
                >
                  {pose.toothNumber}
                </text>
              )}
            </g>
          );
        })}

      {/* Upper Maxillary Teeth Crowns */}
      {upperPoses.map((pose) => {
        const archCurveY = -Math.pow(Math.abs(pose.slotIndex - 3.5), 1.65) * 1.45;
        const cx = SLOT_X_COORDS[pose.slotIndex] + pose.dxMm * 7.5;
        const cy = 104 + archCurveY + pose.dyMm * 6.0;
        const w = 31 * pose.crownWidthFactor;
        const isCentral = pose.slotIndex === 3 || pose.slotIndex === 4;
        const isCanine = pose.slotIndex === 1 || pose.slotIndex === 6;
        const h = isCentral ? 44 : isCanine ? 42 : 38;

        return (
          <g
            key={pose.toothNumber}
            transform={`translate(${cx.toFixed(1)}, ${cy.toFixed(1)}) rotate(${pose.rotationDeg.toFixed(1)})`}
          >
            <path
              d={
                isCanine
                  ? `M ${(-w * 0.42).toFixed(1)} ${(-h * 0.44).toFixed(1)}
                     Q 0 ${(-h * 0.56).toFixed(1)} ${(w * 0.42).toFixed(1)} ${(-h * 0.44).toFixed(1)}
                     L ${(w * 0.46).toFixed(1)} ${(h * 0.28).toFixed(1)}
                     Q 0 ${(h * 0.56).toFixed(1)} ${(-w * 0.46).toFixed(1)} ${(h * 0.28).toFixed(1)} Z`
                  : `M ${(-w * 0.42).toFixed(1)} ${(-h * 0.45).toFixed(1)}
                     Q 0 ${(-h * 0.55).toFixed(1)} ${(w * 0.42).toFixed(1)} ${(-h * 0.45).toFixed(1)}
                     L ${(w * 0.47).toFixed(1)} ${(h * 0.40).toFixed(1)}
                     Q 0 ${(h * 0.48).toFixed(1)} ${(-w * 0.47).toFixed(1)} ${(h * 0.40).toFixed(1)} Z`
              }
              fill="url(#ortho-enamel-grad)"
              stroke="#C5BDA6"
              strokeWidth="1.2"
            />
            {/* Subtle specular enamel highlight */}
            <path
              d={`M ${(-w * 0.22).toFixed(1)} ${(-h * 0.22).toFixed(1)} L ${(-w * 0.18).toFixed(1)} ${(h * 0.22).toFixed(1)}`}
              stroke="#FFFFFF"
              strokeWidth="2.2"
              strokeLinecap="round"
              opacity="0.7"
            />
            {showAttachments && pose.isTarget && (
              <rect
                x="-3.6"
                y="-4"
                width="7.2"
                height="5"
                rx="1.4"
                fill="#E07A7A"
                opacity="0.82"
              />
            )}
            {showFdiNumbers && (
              <text
                x="0"
                y={-h * 0.18}
                textAnchor="middle"
                fontSize="8"
                fontFamily="monospace"
                fontWeight="700"
                fill="#475569"
              >
                {pose.toothNumber}
              </text>
            )}
          </g>
        );
      })}

      {/* Midline Reference Guide */}
      <line
        x1="200"
        y1="30"
        x2="200"
        y2={isCompact ? '156' : '212'}
        stroke="#0EA5E9"
        strokeWidth="0.9"
        strokeDasharray="3 3"
        opacity="0.55"
      />

      {/* Interproximal IPR / Spacing Diamond Markers (.5, .3, .2 mm) */}
      {showDiamonds &&
        !isCompact &&
        diamonds.map((dm, idx) => {
          const contactX =
            (SLOT_X_COORDS[dm.contactIndex] + SLOT_X_COORDS[dm.contactIndex + 1]) * 0.5;
          const anchorY = dm.arch === 'UPPER' ? 105 : 148;
          const badgeY = 236 + (idx % 2 === 0 ? -4 : 5);

          return (
            <g key={dm.id}>
              <line
                x1={contactX}
                y1={anchorY}
                x2={contactX}
                y2={badgeY - 12}
                stroke="#475569"
                strokeWidth="1"
                opacity="0.75"
              />
              <circle cx={contactX} cy={anchorY} r="2.2" fill="#0F172A" />
              <polygon
                points={`${contactX},${badgeY - 12} ${contactX + 12},${badgeY} ${contactX},${badgeY + 12} ${contactX - 12},${badgeY}`}
                fill="#FFFFFF"
                stroke="#1E293B"
                strokeWidth="1.35"
              />
              <text
                x={contactX}
                y={badgeY + 3}
                textAnchor="middle"
                fontSize="8.5"
                fontFamily="monospace"
                fontWeight="700"
                fill="#0F172A"
              >
                {dm.displayLabel}
              </text>
            </g>
          );
        })}
    </svg>
  );
}

function LateralOverjetSvg({
  overjetMm,
  label,
}: {
  overjetMm: number;
  label: string;
}) {
  // Sagittal side profile showing lower incisor fixed and upper incisor protruding by overjetMm
  const upperOffsetX = Math.min(34, Math.max(8, overjetMm * 6.5));
  return (
    <svg
      viewBox="0 0 240 118"
      direction="ltr"
      role="img"
      aria-label={label}
      className="w-full h-auto block select-none [direction:ltr]"
    >
      <rect x="0" y="0" width="240" height="118" rx="10" fill="#F1F5F9" />

      {/* Posterior buccal molar occlusion segments */}
      <path
        d="M 24 24 L 146 24 C 156 24, 166 32, 168 48 L 24 48 Z"
        fill="#DF8B90"
      />
      <path
        d="M 24 72 L 146 72 C 154 72, 160 82, 158 96 L 24 96 Z"
        fill="#D98287"
      />

      {[42, 72, 102, 130].map((x, i) => (
        <g key={x}>
          <rect
            x={x}
            y={42}
            width={25}
            height={19}
            rx={5}
            fill="#FAF8F2"
            stroke="#C5BDA6"
            strokeWidth="1.1"
          />
          <rect
            x={x + (i % 2 === 0 ? 2 : 0)}
            y={58}
            width={24}
            height={18}
            rx={5}
            fill="#F6F3EA"
            stroke="#C5BDA6"
            strokeWidth="1.1"
          />
        </g>
      ))}

      {/* Lower Central Incisor Profile */}
      <path
        d="M 152 76 L 166 54 L 173 56 L 165 82 Z"
        fill="#F8F6EE"
        stroke="#BFB69E"
        strokeWidth="1.2"
      />

      {/* Upper Central Incisor Profile (shifts horizontally by overjetMm) */}
      <path
        d={`M ${(154 + upperOffsetX * 0.45).toFixed(1)} 36
            L ${(166 + upperOffsetX).toFixed(1)} 63
            L ${(158 + upperOffsetX).toFixed(1)} 66
            L ${(146 + upperOffsetX * 0.35).toFixed(1)} 42 Z`}
        fill="#FFFFFF"
        stroke="#B8AF96"
        strokeWidth="1.25"
      />

      {/* Overjet Measurement Caliper Line */}
      <line
        x1="169"
        y1="68"
        x2={164 + upperOffsetX}
        y2="68"
        stroke="#0F766E"
        strokeWidth="1.5"
      />
      <text
        x="120"
        y="109"
        textAnchor="middle"
        fontSize="9.5"
        fontFamily="monospace"
        fontWeight="700"
        fill="#173D5A"
      >
        Overjet: {overjetMm.toFixed(1)} mm
      </text>
    </svg>
  );
}

export function OrthodonticSimulationStudio({
  language,
  canWriteEmr,
  initialPatientId,
  onRequestPrint,
  onNotify,
  onDataChanged,
}: OrthodonticSimulationStudioProps) {
  const isAr = language === 'ar';

  const [patients, setPatients] = useState<PatientOption[]>([]);
  const [doctors, setDoctors] = useState<DoctorOption[]>([]);
  const [selectedPatientId, setSelectedPatientId] = useState<number>(initialPatientId ?? 0);
  const [selectedDoctorId, setSelectedDoctorId] = useState<number>(0);
  const [chartConditions, setChartConditions] = useState<ToothConditionRow[]>([]);
  const [persistedPlans, setPersistedPlans] = useState<PersistedDentalPlanRow[]>([]);
  const [loading, setLoading] = useState<boolean>(true);

  // Simulation Configuration
  const [preset, setPreset] = useState<OrthodonticCasePreset>('ANTERIOR_CROWDING');
  const [discrepancyMm, setDiscrepancyMm] = useState<number>(1.6);
  const [totalStages, setTotalStages] = useState<number>(5);
  const [currentStage, setCurrentStage] = useState<number>(0);
  const [isPlaying, setIsPlaying] = useState<boolean>(false);
  const [targetTeeth, setTargetTeeth] = useState<string[]>([
    '13',
    '12',
    '11',
    '21',
    '22',
    '23',
    '42',
    '41',
    '31',
    '32',
  ]);

  // Visual Overlays
  const [showDiamonds, setShowDiamonds] = useState<boolean>(true);
  const [showFdiNumbers, setShowFdiNumbers] = useState<boolean>(true);
  const [showAttachments, setShowAttachments] = useState<boolean>(true);

  // Treatment Plan Persistence Form
  const [planFeeEstimate, setPlanFeeEstimate] = useState<string>('14500');
  const [clinicalNotes, setClinicalNotes] = useState<string>('');
  const [savingPlan, setSavingPlan] = useState<boolean>(false);

  const loadDirectory = async () => {
    setLoading(true);
    try {
      const [patRes, docRes] = await Promise.all([
        apiFetch<{ patients: PatientOption[] }>('/api/patients?pageSize=60'),
        apiFetch<{ doctors: DoctorOption[] }>('/api/doctors'),
      ]);
      const patList = patRes.patients ?? [];
      const docList = docRes.doctors ?? [];
      setPatients(patList);
      setDoctors(docList);

      const targetPat =
        initialPatientId && patList.some((p) => p.id === initialPatientId)
          ? initialPatientId
          : patList[0]?.id ?? 0;
      setSelectedPatientId(targetPat);

      const dentalDoc =
        docList.find((d) =>
          /أسنان|تقويم|dent|ortho/i.test(`${d.qualification ?? ''} ${d.specialty ?? ''}`),
        ) ?? docList[0];
      if (dentalDoc) {
        setSelectedDoctorId(dentalDoc.id);
      }
    } catch (err) {
      onNotify(
        err instanceof Error ? err.message : 'تعذر تحميل بيانات محاكاة تقويم الأسنان.',
        'error',
      );
    } finally {
      setLoading(false);
    }
  };

  const loadPatientOrthodonticContext = async (patientId: number) => {
    if (!patientId) {
      setChartConditions([]);
      setPersistedPlans([]);
      return;
    }
    try {
      const [chartRes, plansRes] = await Promise.all([
        apiFetch<{
          conditions: ToothConditionRow[];
        }>(`/api/dental/chart/${patientId}`),
        apiFetch<{
          plans: PersistedDentalPlanRow[];
        }>(`/api/dental/treatment-plans?patientId=${patientId}`),
      ]);
      const conds = chartRes.conditions ?? [];
      setChartConditions(conds);
      setPersistedPlans(
        (plansRes.plans ?? []).filter(
          (pl) => Array.isArray(pl.orthodonticStagesJson) && pl.orthodonticStagesJson.length > 0,
        ),
      );

      const fdiOrthoTargets = conds
        .filter((c) => c.conditionCode === 'ORTHODONTIC_TARGET')
        .map((c) => c.toothNumber);
      if (fdiOrthoTargets.length > 0) {
        setTargetTeeth(fdiOrthoTargets);
      }
    } catch {
      // Non-blocking if patient has no dental chart rows yet
    }
  };

  useEffect(() => {
    void loadDirectory();
  }, [initialPatientId]);

  useEffect(() => {
    if (selectedPatientId > 0) {
      void loadPatientOrthodonticContext(selectedPatientId);
    }
  }, [selectedPatientId]);

  // Stage Timeline Auto-Player
  useEffect(() => {
    if (!isPlaying) return;
    const timer = window.setInterval(() => {
      setCurrentStage((prev) => {
        if (prev >= totalStages) {
          setIsPlaying(false);
          return totalStages;
        }
        return prev + 1;
      });
    }, 850);
    return () => window.clearInterval(timer);
  }, [isPlaying, totalStages]);

  const snapshot = useMemo(
    () =>
      computeOrthodonticSimulationSnapshot({
        preset,
        discrepancyMm,
        totalStages,
        currentStage,
        targetTeeth,
      }),
    [preset, discrepancyMm, totalStages, currentStage, targetTeeth],
  );

  const selectedPatient = useMemo(
    () => patients.find((p) => p.id === selectedPatientId) ?? null,
    [patients, selectedPatientId],
  );

  const fdiOrthoTargetCount = useMemo(
    () => chartConditions.filter((c) => c.conditionCode === 'ORTHODONTIC_TARGET').length,
    [chartConditions],
  );

  const toggleTargetTooth = (tooth: string) => {
    setTargetTeeth((prev) =>
      prev.includes(tooth) ? prev.filter((t) => t !== tooth) : [...prev, tooth],
    );
  };

  const handleSelectPreset = (nextPreset: OrthodonticCasePreset) => {
    setPreset(nextPreset);
    const meta = CASE_PRESETS.find((c) => c.code === nextPreset);
    if (meta) {
      setDiscrepancyMm(meta.defaultMm);
    }
    setCurrentStage(0);
    setIsPlaying(false);
  };

  const handleSaveSimulationToPatientPlan = async () => {
    if (!selectedPatientId) {
      onNotify(isAr ? 'يرجى اختيار المريض أولاً.' : 'Select a patient first.', 'error');
      return;
    }
    if (targetTeeth.length === 0) {
      onNotify(
        isAr ? 'يرجى تحديد سن واحد على الأقل ضمن نطاق التقويم.' : 'Select at least one tooth.',
        'error',
      );
      return;
    }

    const effectiveDoctorId = selectedDoctorId || doctors[0]?.id || 0;
    if (!effectiveDoctorId) {
      onNotify(
        isAr ? 'يرجى اختيار طبيب الأسنان المشرف.' : 'Select supervising dentist.',
        'error',
      );
      return;
    }

    const totalFee = Math.max(0, Number(planFeeEstimate) || 14500);
    const alignerFee = Math.round(totalFee * 0.85);
    const retainerFee = Math.max(0, totalFee - alignerFee);
    const presetMeta = CASE_PRESETS.find((c) => c.code === preset);

    setSavingPlan(true);
    try {
      await apiFetch('/api/dental/treatment-plans', {
        method: 'POST',
        body: JSON.stringify({
          patientId: selectedPatientId,
          doctorId: effectiveDoctorId,
          planTitle: isAr
            ? `خطة ومحاكاة تقويم الأسنان (${presetMeta?.labelAr.split('(')[0]?.trim() ?? preset}) — ${totalStages} مراحل`
            : `AI Orthodontic Simulation Plan (${totalStages} Stages)`,
          clinicalDiagnosis:
            clinicalNotes.trim() ||
            `محاكاة بصرية لتقويم الأسنان (${totalStages} مراحل افتراضية · التفاوت الأولي ${snapshot.discrepancyMm} مم · البروز الأولي ${snapshot.initialOverjetMm} مم ← المستهدف ${snapshot.targetOverjetMm} مم).`,
          includeOrthodonticRoadmap: true,
          orthodonticTargetTeeth: targetTeeth,
          discrepancyMm: snapshot.discrepancyMm,
          phases: [
            {
              phaseOrder: 1,
              phaseTitle: isAr
                ? 'مرحلة الاصطفاف التقويمي المرحلي للقوس السني'
                : 'Active Phased Arch Alignment',
              toothNumber: targetTeeth[0] ?? '11',
              procedureCode: 'D8090',
              procedureName: isAr
                ? `قوالب تقويم الأسنان المرحلية (${totalStages} مراحل — الأسنان ${targetTeeth.slice(0, 6).join(', ')})`
                : `Comprehensive Orthodontic Alignment (${totalStages} Stages)`,
              estimatedFee: alignerFee,
              status: 'PLANNED',
            },
            {
              phaseOrder: 2,
              phaseTitle: isAr
                ? 'مرحلة التثبيت الحيوي والمتابعة'
                : 'Post-Alignment Retention Phase',
              toothNumber: '21',
              procedureCode: 'D8680',
              procedureName: isAr
                ? 'جهاز التثبيت الحيوي بعد التقويم (Orthodontic Retainer)'
                : 'Post-Alignment Orthodontic Retention',
              estimatedFee: retainerFee,
              status: 'PLANNED',
            },
          ],
        }),
      });

      onNotify(
        isAr
          ? 'تم حفظ خارطة مراحل محاكاة التقويم في خطط علاج المريض بقاعدة البيانات بنجاح.'
          : 'Saved orthodontic simulation stages to patient dental treatment plans.',
      );
      await loadPatientOrthodonticContext(selectedPatientId);
      onDataChanged?.();
    } catch (err) {
      onNotify(
        err instanceof Error ? err.message : 'تعذر حفظ خطة محاكاة التقويم.',
        'error',
      );
    } finally {
      setSavingPlan(false);
    }
  };

  const handlePrintOrthodonticReport = () => {
    const presetLabel =
      CASE_PRESETS.find((c) => c.code === preset)?.[isAr ? 'labelAr' : 'labelEn'] ?? preset;

    onRequestPrint(
      isAr
        ? `تقرير محاكاة تقويم الأسنان التوضيحي (AI Orthodontic Simulation) — ${
            selectedPatient?.fullName ?? ''
          }`
        : `AI Orthodontic Simulation Preview — ${selectedPatient?.fullName ?? ''}`,
      [
        `المريض: ${selectedPatient?.fullName ?? '—'} · رقم الملف: ${selectedPatient?.mrn ?? '—'}`,
        `حالة المحاكاة البصرية: ${presetLabel}`,
        `الأسنان المستهدفة (FDI): ${targetTeeth.join(', ')}`,
        `التفاوت البيني / التزاحم المقدر: ${snapshot.initialGapOrCrowdingMm} mm ← المتبقي عند المرحلة (${snapshot.currentStage}/${snapshot.totalStages}): ${snapshot.remainingGapMm} mm`,
        `البروز الأمامي العلوي (Overjet): ${snapshot.initialOverjetMm} mm (Before) ← ${snapshot.targetOverjetMm} mm (After)`,
        ...snapshot.stages.map(
          (st) =>
            `${st.stageTitleAr} (${st.durationWeeks} أسابيع): ${st.expectedVisualMilestoneAr}`,
        ),
        `تنبيه سريري إلزامي: ${ORTHODONTIC_SCREENSHOT_DISCLAIMER_AR}`,
        'AI GENERATED SIMULATION — NOT A CLINICAL RESULT',
      ],
    );
  };

  if (loading) {
    return (
      <div className="p-8 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 text-center text-xs text-slate-500 dark:text-slate-400">
        {isAr
          ? 'جاري تهيئة محاكي تقويم الأسنان التفاعلي (AI Orthodontic Simulation)...'
          : 'Loading AI Orthodontic Simulation Studio...'}
      </div>
    );
  }

  return (
    <div className="space-y-6">
      {/* Mandatory Verbatim Clinical Disclaimer Banner (Matches Spec Section 2.D & Screenshot 3) */}
      <div className="p-4 rounded-xl bg-amber-50/85 dark:bg-amber-950/30 border border-amber-200 dark:border-amber-800/70 flex items-start gap-3">
        <ShieldAlert className="w-5 h-5 text-amber-700 dark:text-amber-400 shrink-0 mt-0.5" />
        <div className="text-xs leading-relaxed text-amber-950 dark:text-amber-200 space-y-1">
          <div className="font-bold">
            {isAr
              ? 'D. محاكاة تقويم الأسنان — AI Orthodontic Simulation (إخلاء مسؤولية سريري إلزامي):'
              : 'D. AI Orthodontic Simulation — Mandatory Clinical Governance:'}
          </div>
          <p className="font-medium">
            {isAr ? ORTHODONTIC_SCREENSHOT_DISCLAIMER_AR : ORTHODONTIC_SCREENSHOT_DISCLAIMER_EN}
          </p>
        </div>
      </div>

      {/* Main 12-Col Orthodontic Workspace */}
      <div className="grid grid-cols-1 xl:grid-cols-12 gap-6 items-start">
        {/* Left Column (4 cols): Patient, Case Preset, Discrepancy mm, FDI Targets & Plan Persistence */}
        <section className="xl:col-span-4 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5 space-y-4">
          <div className="flex items-center justify-between border-b border-slate-200 dark:border-slate-800 pb-3">
            <div>
              <h3 className="text-base font-bold text-[#173D5A] dark:text-white">
                {isAr ? 'إعدادات محاكاة القوس السني' : 'Arch Simulation Parameters'}
              </h3>
              <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                {isAr
                  ? 'عرض حالة الأسنان الحالية ومراحل الاصطفاف الافتراضية'
                  : 'Configure initial malocclusion, IPR spacing, and virtual stages'}
              </p>
            </div>
            <button
              type="button"
              onClick={() => void loadPatientOrthodonticContext(selectedPatientId)}
              aria-label={isAr ? 'تحديث بيانات تقويم المريض' : 'Refresh patient orthodontic data'}
              className="p-2 rounded-lg border border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800"
            >
              <RefreshCw className="w-3.5 h-3.5" />
            </button>
          </div>

          {/* Patient & Treating Orthodontist */}
          <div className="space-y-3">
            <div className="space-y-1">
              <label
                htmlFor="ortho-patient-select"
                className="block text-xs font-semibold text-slate-800 dark:text-slate-200"
              >
                {isAr ? 'ملف المريض' : 'Patient Record'}
              </label>
              <select
                id="ortho-patient-select"
                value={selectedPatientId}
                onChange={(e) => setSelectedPatientId(Number(e.target.value))}
                className="w-full h-10 px-3 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-xs text-slate-900 dark:text-slate-100"
              >
                <option value={0}>{isAr ? '— اختر المريض —' : '— Select Patient —'}</option>
                {patients.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.fullName} · {p.mrn}
                  </option>
                ))}
              </select>
              {fdiOrthoTargetCount > 0 && (
                <div className="text-[11px] text-[#173D5A] dark:text-[#4DB7BD] font-mono tabular-nums">
                  {isAr
                    ? `تم رصد ${fdiOrthoTargetCount} أسنان موسومة كهدف تقويمي (ORT) في مخطط FDI للمريض`
                    : `${fdiOrthoTargetCount} ORT target teeth synced from patient FDI chart`}
                </div>
              )}
            </div>

            <div className="space-y-1">
              <label
                htmlFor="ortho-doctor-select"
                className="block text-xs font-semibold text-slate-800 dark:text-slate-200"
              >
                {isAr ? 'أخصائي التقويم / طبيب الأسنان' : 'Supervising Dentist / Orthodontist'}
              </label>
              <select
                id="ortho-doctor-select"
                value={selectedDoctorId}
                onChange={(e) => setSelectedDoctorId(Number(e.target.value))}
                className="w-full h-9 px-3 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-xs text-slate-900 dark:text-slate-100"
              >
                {doctors.map((d) => {
                  const docMeta = d.qualification || d.specialty;
                  return (
                    <option key={d.id} value={d.id}>
                      {docMeta ? `${d.fullName} (${docMeta})` : d.fullName}
                    </option>
                  );
                })}
              </select>
            </div>
          </div>

          {/* Clinical Case Preset */}
          <div className="space-y-1.5">
            <label
              htmlFor="ortho-case-preset"
              className="block text-xs font-semibold text-slate-800 dark:text-slate-200"
            >
              {isAr ? 'نمط الحالة التقويمية الحالية' : 'Initial Malocclusion Pattern'}
            </label>
            <select
              id="ortho-case-preset"
              value={preset}
              onChange={(e) => handleSelectPreset(e.target.value as OrthodonticCasePreset)}
              className="w-full h-10 px-3 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-xs text-slate-900 dark:text-slate-100"
            >
              {CASE_PRESETS.map((c) => (
                <option key={c.code} value={c.code}>
                  {isAr ? c.labelAr : c.labelEn}
                </option>
              ))}
            </select>
          </div>

          {/* Discrepancy (mm) & Virtual Stages Count */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div className="space-y-1">
              <label
                htmlFor="ortho-discrepancy-range"
                className="block text-xs font-semibold text-slate-800 dark:text-slate-200"
              >
                {isAr ? 'مقدار التفاوت:' : 'Discrepancy:'}{' '}
                <span className="font-mono tabular-nums text-[#173D5A] dark:text-[#4DB7BD]">
                  {discrepancyMm.toFixed(1)} mm
                </span>
              </label>
              <input
                id="ortho-discrepancy-range"
                type="range"
                min={0.6}
                max={4.0}
                step={0.2}
                value={discrepancyMm}
                onChange={(e) => setDiscrepancyMm(Number(e.target.value))}
                className="w-full accent-[#173D5A] dark:accent-[#4DB7BD] h-8"
              />
            </div>

            <div className="space-y-1">
              <label
                htmlFor="ortho-stages-count"
                className="block text-xs font-semibold text-slate-800 dark:text-slate-200"
              >
                {isAr ? 'عدد المراحل الافتراضية:' : 'Virtual Stages:'}{' '}
                <span className="font-mono tabular-nums text-[#173D5A] dark:text-[#4DB7BD]">
                  {totalStages}
                </span>
              </label>
              <input
                id="ortho-stages-count"
                type="range"
                min={4}
                max={8}
                step={1}
                value={totalStages}
                onChange={(e) => {
                  const nextTotal = Number(e.target.value);
                  setTotalStages(nextTotal);
                  setCurrentStage((prev) => Math.min(prev, nextTotal));
                }}
                className="w-full accent-[#173D5A] dark:accent-[#4DB7BD] h-8"
              />
            </div>
          </div>

          {/* Target Anterior FDI Teeth Selector */}
          <div className="space-y-1.5">
            <div className="flex items-center justify-between text-xs">
              <span className="font-semibold text-slate-800 dark:text-slate-200">
                {isAr ? 'الأسنان المشمولة بالمحاكاة (FDI)' : 'Target Arch Teeth (FDI)'}{' '}
                <span className="font-mono tabular-nums text-slate-500">({targetTeeth.length})</span>
              </span>
              <button
                type="button"
                onClick={() =>
                  setTargetTeeth([...ANTERIOR_UPPER_ARCH_TEETH, ...ANTERIOR_LOWER_ARCH_TEETH])
                }
                className="text-[11px] font-medium text-[#173D5A] dark:text-[#4DB7BD] hover:underline"
              >
                {isAr ? 'تحديد القوسين' : 'Select Both Arches'}
              </button>
            </div>
            <div
              className="p-2.5 rounded-lg bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 space-y-1.5"
              dir="ltr"
            >
              <div className="grid grid-cols-8 gap-1">
                {ANTERIOR_UPPER_ARCH_TEETH.map((t) => {
                  const active = targetTeeth.includes(t);
                  return (
                    <button
                      key={t}
                      type="button"
                      onClick={() => toggleTargetTooth(t)}
                      aria-pressed={active}
                      className={`h-7 rounded text-[11px] font-mono tabular-nums font-semibold border transition-colors ${
                        active
                          ? 'bg-[#173D5A] text-white border-[#173D5A] dark:bg-[#4DB7BD] dark:text-slate-950'
                          : 'bg-white dark:bg-slate-900 text-slate-600 dark:text-slate-300 border-slate-200 dark:border-slate-700'
                      }`}
                    >
                      {t}
                    </button>
                  );
                })}
              </div>
              <div className="grid grid-cols-8 gap-1">
                {ANTERIOR_LOWER_ARCH_TEETH.map((t) => {
                  const active = targetTeeth.includes(t);
                  return (
                    <button
                      key={t}
                      type="button"
                      onClick={() => toggleTargetTooth(t)}
                      aria-pressed={active}
                      className={`h-7 rounded text-[11px] font-mono tabular-nums font-semibold border transition-colors ${
                        active
                          ? 'bg-[#173D5A] text-white border-[#173D5A] dark:bg-[#4DB7BD] dark:text-slate-950'
                          : 'bg-white dark:bg-slate-900 text-slate-600 dark:text-slate-300 border-slate-200 dark:border-slate-700'
                      }`}
                    >
                      {t}
                    </button>
                  );
                })}
              </div>
            </div>
          </div>

          {/* Save Orthodontic Roadmap to Patient Treatment Plan */}
          <div className="pt-3 border-t border-slate-200 dark:border-slate-800 space-y-3">
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
              <div>
                <label
                  htmlFor="ortho-fee-input"
                  className="block text-[11px] font-semibold text-slate-700 dark:text-slate-300 mb-1"
                >
                  {isAr ? 'التكلفة التقديرية للخطة' : 'Estimated Plan Fee'}
                </label>
                <input
                  id="ortho-fee-input"
                  type="number"
                  min={0}
                  value={planFeeEstimate}
                  onChange={(e) => setPlanFeeEstimate(e.target.value)}
                  className="w-full h-9 px-2.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-xs font-mono tabular-nums"
                />
              </div>
              <div>
                <label
                  htmlFor="ortho-notes-input"
                  className="block text-[11px] font-semibold text-slate-700 dark:text-slate-300 mb-1"
                >
                  {isAr ? 'ملاحظات سريرية' : 'Clinical Notes'}
                </label>
                <input
                  id="ortho-notes-input"
                  type="text"
                  value={clinicalNotes}
                  onChange={(e) => setClinicalNotes(e.target.value)}
                  placeholder={isAr ? 'يتطلب فحص سيفالومتري...' : 'Requires cephalometric exam...'}
                  className="w-full h-9 px-2.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-xs"
                />
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              {canWriteEmr && (
                <button
                  type="button"
                  disabled={savingPlan || !selectedPatientId}
                  onClick={() => void handleSaveSimulationToPatientPlan()}
                  className="flex-1 h-10 px-3.5 rounded-lg bg-[#173D5A] hover:bg-[#102B40] text-white text-xs font-semibold inline-flex items-center justify-center gap-1.5 whitespace-nowrap disabled:opacity-50"
                >
                  <Save className="w-3.5 h-3.5 text-[#4DB7BD]" />
                  <span>
                    {savingPlan
                      ? isAr
                        ? 'جاري الحفظ...'
                        : 'Saving...'
                      : isAr
                      ? 'حفظ مراحل المحاكاة في خطة علاج المريض'
                      : 'Save Stages to Patient Plan'}
                  </span>
                </button>
              )}

              <button
                type="button"
                onClick={handlePrintOrthodonticReport}
                className="h-10 px-3 rounded-lg border border-slate-300 dark:border-slate-700 text-xs font-semibold text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 inline-flex items-center gap-1.5 whitespace-nowrap"
              >
                <Printer className="w-3.5 h-3.5" />
                <span>{isAr ? 'طباعة التقرير' : 'Print'}</span>
              </button>
            </div>
          </div>
        </section>

        {/* Right Column (8 cols): Interactive Arch Stage Player + Multi-Angle Before/After Grid */}
        <section className="xl:col-span-8 space-y-5">
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-stretch">
            {/* Left Half (7 cols): Interactive Dental Arch Simulator with IPR Diamonds (.5, .3, .2) & Stage Scrubber */}
            <div className="lg:col-span-7 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-4 flex flex-col justify-between space-y-3">
              {/* Interactive CAD-Style Display Toggles Toolbar */}
              <div className="flex flex-wrap items-center justify-between gap-2 pb-2.5 border-b border-slate-200 dark:border-slate-800">
                <div>
                  <h4 className="text-sm font-bold text-[#173D5A] dark:text-white">
                    {isAr
                      ? 'محاكي القوس السني ومؤشرات التماس (IPR)'
                      : 'Interactive Dental Arch & IPR Simulator'}
                  </h4>
                  <div className="text-[11px] text-slate-500 dark:text-slate-400 font-mono tabular-nums">
                    Stage {snapshot.currentStage} / {snapshot.totalStages} ·{' '}
                    {isAr ? 'نسبة المحاذاة:' : 'Alignment:'} {snapshot.alignmentImprovementPercent}% ·{' '}
                    {isAr ? 'المتبقي:' : 'Remaining:'} {snapshot.remainingGapMm.toFixed(1)} mm
                  </div>
                </div>

                <div className="flex flex-wrap items-center gap-1 text-[11px]">
                  <button
                    type="button"
                    onClick={() => setShowDiamonds((v) => !v)}
                    aria-pressed={showDiamonds}
                    className={`px-2 py-1 rounded border font-semibold transition-colors whitespace-nowrap ${
                      showDiamonds
                        ? 'bg-[#173D5A] text-white border-[#173D5A] dark:bg-[#4DB7BD] dark:text-slate-950'
                        : 'border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300'
                    }`}
                  >
                    IPR (mm)
                  </button>
                  <button
                    type="button"
                    onClick={() => setShowAttachments((v) => !v)}
                    aria-pressed={showAttachments}
                    className={`px-2 py-1 rounded border font-semibold transition-colors whitespace-nowrap ${
                      showAttachments
                        ? 'bg-[#173D5A] text-white border-[#173D5A] dark:bg-[#4DB7BD] dark:text-slate-950'
                        : 'border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300'
                    }`}
                  >
                    Attach
                  </button>
                  <button
                    type="button"
                    onClick={() => setShowFdiNumbers((v) => !v)}
                    aria-pressed={showFdiNumbers}
                    className={`px-2 py-1 rounded border font-semibold transition-colors whitespace-nowrap ${
                      showFdiNumbers
                        ? 'bg-[#173D5A] text-white border-[#173D5A] dark:bg-[#4DB7BD] dark:text-slate-950'
                        : 'border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300'
                    }`}
                  >
                    FDI #
                  </button>
                </div>
              </div>

              {/* Main Anatomical Arch Viewport */}
              <div className="relative rounded-xl overflow-hidden border border-slate-200 dark:border-slate-800 bg-slate-100">
                <DentalArchSvg
                  poses={snapshot.currentPoses}
                  diamonds={snapshot.diamonds}
                  showDiamonds={showDiamonds}
                  showFdiNumbers={showFdiNumbers}
                  showAttachments={showAttachments}
                  captionLabel={`Orthodontic Arch Stage ${snapshot.currentStage} of ${snapshot.totalStages}`}
                  testId="ortho-interactive-arch-svg"
                />
                <div
                  dir="ltr"
                  className="px-3 py-1.5 bg-slate-900/90 text-[10px] font-mono text-slate-200 flex items-center justify-between gap-2"
                >
                  <span className="truncate">AI GENERATED SIMULATION — NOT A CLINICAL RESULT</span>
                  <span className="text-[#4DB7BD] whitespace-nowrap shrink-0">
                    Overjet: {snapshot.currentOverjetMm.toFixed(1)} mm
                  </span>
                </div>
              </div>

              {/* Stage Scrubber Player Bar (Matches Screenshot 3 bottom player controls: |<  Play  >|  0 ---- 5) */}
              <div
                className="p-3 rounded-lg bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 space-y-2"
                dir="ltr"
              >
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    aria-label={isAr ? 'العودة للمرحلة 0 (الحالة الحالية)' : 'Reset to Stage 0'}
                    onClick={() => {
                      setIsPlaying(false);
                      setCurrentStage(0);
                    }}
                    className="h-8 w-8 rounded-md border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-200 inline-flex items-center justify-center hover:bg-slate-100 dark:hover:bg-slate-800"
                  >
                    <RotateCcw className="w-3.5 h-3.5" />
                  </button>
                  <button
                    type="button"
                    aria-label={isAr ? 'المرحلة السابقة' : 'Previous stage'}
                    onClick={() => {
                      setIsPlaying(false);
                      setCurrentStage((s) => Math.max(0, s - 1));
                    }}
                    className="h-8 w-8 rounded-md border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-200 inline-flex items-center justify-center hover:bg-slate-100 dark:hover:bg-slate-800"
                  >
                    <SkipBack className="w-3.5 h-3.5" />
                  </button>
                  <button
                    type="button"
                    aria-label={
                      isPlaying
                        ? isAr
                          ? 'إيقاف تشغيل المراحل مؤقتاً'
                          : 'Pause stage playback'
                        : isAr
                        ? 'تشغيل محاكاة المراحل تلقائياً'
                        : 'Play virtual alignment stages'
                    }
                    onClick={() => {
                      if (currentStage >= totalStages) {
                        setCurrentStage(0);
                      }
                      setIsPlaying((p) => !p);
                    }}
                    className="h-8 px-3 rounded-md bg-[#173D5A] text-white dark:bg-[#4DB7BD] dark:text-slate-950 text-xs font-semibold inline-flex items-center gap-1.5 whitespace-nowrap"
                  >
                    {isPlaying ? <Pause className="w-3.5 h-3.5" /> : <Play className="w-3.5 h-3.5" />}
                    <span>{isPlaying ? 'Pause' : 'Play'}</span>
                  </button>
                  <button
                    type="button"
                    aria-label={isAr ? 'المرحلة التالية' : 'Next stage'}
                    onClick={() => {
                      setIsPlaying(false);
                      setCurrentStage((s) => Math.min(totalStages, s + 1));
                    }}
                    className="h-8 w-8 rounded-md border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-200 inline-flex items-center justify-center hover:bg-slate-100 dark:hover:bg-slate-800"
                  >
                    <SkipForward className="w-3.5 h-3.5" />
                  </button>

                  <div className="flex-1 ps-2">
                    <input
                      type="range"
                      aria-label={isAr ? 'شريط مراحل تقويم الأسنان' : 'Orthodontic stage timeline slider'}
                      min={0}
                      max={totalStages}
                      step={1}
                      value={currentStage}
                      onChange={(e) => {
                        setIsPlaying(false);
                        setCurrentStage(Number(e.target.value));
                      }}
                      className="w-full accent-[#D97706]"
                    />
                  </div>
                </div>

                <div className="flex items-center justify-between text-[11px] font-mono tabular-nums text-slate-500 dark:text-slate-400 px-1">
                  <span>0 (Before)</span>
                  {Array.from({ length: totalStages - 1 }, (_, idx) => (
                    <span key={idx + 1}>{idx + 1}</span>
                  ))}
                  <span className="font-bold text-[#173D5A] dark:text-[#4DB7BD]">
                    {totalStages} (After)
                  </span>
                </div>
              </div>
            </div>

            {/* Right Half (5 cols): Multi-Angle Before vs After Visual Comparison (Matches Screenshot 3 Right Panel) */}
            <div className="lg:col-span-5 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-4 space-y-3">
              <div className="flex items-center justify-between border-b border-slate-200 dark:border-slate-800 pb-2.5">
                <h4 className="text-sm font-bold text-[#173D5A] dark:text-white">
                  {isAr
                    ? 'مقارنة الوضع الحالي بالنتيجة الافتراضية'
                    : 'Before vs Virtual After Comparison'}
                </h4>
                <SlidersHorizontal className="w-4 h-4 text-[#4DB7BD]" />
              </div>

              <div className="grid grid-cols-2 gap-2 text-center text-xs font-bold text-slate-700 dark:text-slate-200">
                <div className="py-1 rounded bg-slate-100 dark:bg-slate-800">
                  Before · {isAr ? 'الحالي' : 'Initial'}
                </div>
                <div className="py-1 rounded bg-[#173D5A]/10 dark:bg-[#4DB7BD]/15 text-[#173D5A] dark:text-[#4DB7BD]">
                  After · {isAr ? 'الافتراضي' : 'Aligned'}
                </div>
              </div>

              {/* Angle 1: Full Frontal Occlusion */}
              <div className="space-y-1">
                <div className="text-[11px] font-semibold text-slate-600 dark:text-slate-300">
                  {isAr ? '01. الإطباق الأمامي الكامل' : '01. Frontal Arch Alignment'}
                </div>
                <div className="grid grid-cols-2 gap-2">
                  <div className="rounded-lg overflow-hidden border border-slate-200 dark:border-slate-800">
                    <DentalArchSvg
                      poses={snapshot.beforePoses}
                      showDiamonds={false}
                      showFdiNumbers={false}
                      showAttachments={false}
                      captionLabel="Before Frontal Occlusion"
                    />
                  </div>
                  <div className="rounded-lg overflow-hidden border border-[#4DB7BD]/60">
                    <DentalArchSvg
                      poses={snapshot.afterPoses}
                      showDiamonds={false}
                      showFdiNumbers={false}
                      showAttachments={false}
                      captionLabel="After Frontal Occlusion"
                    />
                  </div>
                </div>
              </div>

              {/* Angle 2: Maxillary Spacing / Midline Focus */}
              <div className="space-y-1">
                <div className="text-[11px] font-semibold text-slate-600 dark:text-slate-300">
                  {isAr ? '02. انتظام القوس العلوي ونقاط التماس' : '02. Upper Arch & Contact Closure'}
                </div>
                <div className="grid grid-cols-2 gap-2">
                  <div className="rounded-lg overflow-hidden border border-slate-200 dark:border-slate-800">
                    <DentalArchSvg
                      poses={snapshot.beforePoses}
                      mode="UPPER_FOCUS"
                      showDiamonds={false}
                      showFdiNumbers={false}
                      showAttachments={false}
                      captionLabel="Before Upper Arch"
                    />
                  </div>
                  <div className="rounded-lg overflow-hidden border border-[#4DB7BD]/60">
                    <DentalArchSvg
                      poses={snapshot.afterPoses}
                      mode="UPPER_FOCUS"
                      showDiamonds={false}
                      showFdiNumbers={false}
                      showAttachments={false}
                      captionLabel="After Upper Arch"
                    />
                  </div>
                </div>
              </div>

              {/* Angle 3: Lateral Sagittal Overjet Profile */}
              <div className="space-y-1">
                <div className="text-[11px] font-semibold text-slate-600 dark:text-slate-300">
                  {isAr ? '03. البروز الجانبي وعلاقة الفكين (Overjet)' : '03. Sagittal Overjet Profile'}
                </div>
                <div className="grid grid-cols-2 gap-2">
                  <div className="rounded-lg overflow-hidden border border-slate-200 dark:border-slate-800">
                    <LateralOverjetSvg
                      overjetMm={snapshot.initialOverjetMm}
                      label={`Before Overjet ${snapshot.initialOverjetMm} mm`}
                    />
                  </div>
                  <div className="rounded-lg overflow-hidden border border-[#4DB7BD]/60">
                    <LateralOverjetSvg
                      overjetMm={snapshot.targetOverjetMm}
                      label={`After Overjet ${snapshot.targetOverjetMm} mm`}
                    />
                  </div>
                </div>
              </div>
            </div>
          </div>

          {/* Virtual Treatment Stages Breakdown & Persisted Patient Orthodontic Plans */}
          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-200 dark:border-slate-800 pb-3">
              <div>
                <h4 className="text-sm font-bold text-[#173D5A] dark:text-white">
                  {isAr
                    ? `خارطة مراحل العلاج التقويمي الافتراضية (${snapshot.totalWeeks} أسبوعاً تقديرياً)`
                    : `Virtual Orthodontic Stages Roadmap (~${snapshot.totalWeeks} weeks)`}
                </h4>
                <p className="text-xs text-slate-500 dark:text-slate-400">
                  {isAr
                    ? 'انقر على أي مرحلة لمعاينة تموضع الأسنان المتوقع عندها مباشرةً على القوس السني أعلاه'
                    : 'Click any stage below to preview its virtual tooth alignment on the arch above'}
                </p>
              </div>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-3">
              {snapshot.stages.map((st) => {
                const isActiveStage = currentStage === st.stageNumber;
                return (
                  <button
                    key={st.stageNumber}
                    type="button"
                    onClick={() => {
                      setIsPlaying(false);
                      setCurrentStage(st.stageNumber);
                    }}
                    className={`text-start p-3 rounded-lg border transition-colors space-y-1 ${
                      isActiveStage
                        ? 'border-[#173D5A] dark:border-[#4DB7BD] bg-slate-50 dark:bg-slate-800/80'
                        : 'border-slate-200 dark:border-slate-800 hover:bg-slate-50 dark:hover:bg-slate-800/40'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2 text-xs font-bold text-[#173D5A] dark:text-white">
                      <span className="line-clamp-1">
                        {isAr ? st.stageTitleAr : st.stageTitleEn}
                      </span>
                      <span className="font-mono tabular-nums text-[11px] text-[#4DB7BD] shrink-0">
                        {st.durationWeeks}w
                      </span>
                    </div>
                    <p className="text-[11px] text-slate-600 dark:text-slate-300 leading-relaxed">
                      {isAr ? st.expectedVisualMilestoneAr : st.expectedVisualMilestoneEn}
                    </p>
                  </button>
                );
              })}
            </div>

            {persistedPlans.length > 0 && (
              <div className="pt-3 border-t border-slate-200 dark:border-slate-800 space-y-2">
                <div className="text-xs font-bold text-[#173D5A] dark:text-white">
                  {isAr
                    ? `خطط التقويم المحفوظة في ملف المريض (${persistedPlans.length})`
                    : `Saved Patient Orthodontic Plans (${persistedPlans.length})`}
                </div>
                <div className="divide-y divide-slate-200 dark:divide-slate-800">
                  {persistedPlans.map((pl) => (
                    <div
                      key={pl.id}
                      className="py-2 flex flex-wrap items-center justify-between gap-2 text-xs"
                    >
                      <div className="flex items-center gap-2">
                        <CheckCircle2 className="w-3.5 h-3.5 text-[#22A06B] shrink-0" />
                        <span className="font-semibold text-slate-800 dark:text-slate-100">
                          {pl.planTitle}
                        </span>
                      </div>
                      <div className="text-[11px] font-mono tabular-nums text-slate-500 dark:text-slate-400">
                        {pl.status} · {pl.orthodonticStagesJson.length}{' '}
                        {isAr ? 'مراحل' : 'stages'} · {Number(pl.totalEstimatedCost).toLocaleString()}
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            )}
          </div>
        </section>
      </div>
    </div>
  );
}
