import React, { useEffect, useState } from 'react';
import {
  Activity,
  AlertTriangle,
  CheckCircle2,
  Eye,
  FlaskConical,
  HeartPulse,
  Printer,
  ShieldAlert,
  Sparkles,
} from 'lucide-react';
import { apiFetch } from '../lib/firebase';
import type { AppLanguage, MedicalSpecialtyCode } from '../types/hakeem';
import { getAllowedWorkbenchModesForSpecialties } from '../utils/specialtyIsolationLogic';
import type {
  CardiologyWorkbenchAssessment,
  DermatologyAbcdeAssessment,
  LabEvaluationFlag,
  OphthalmologyOrthoMetricsResult,
  PrescriptionSafetyConflict,
} from '../utils/specialtyClinicalCalculators';

export type SpecialtyWorkbenchMode =
  | 'INTERNAL_MEDICINE_LABS_RX'
  | 'CARDIOLOGY_ECG_ECHO'
  | 'DERMATOLOGY_ABCDE'
  | 'OPHTHALMOLOGY_ORTHO_METRICS';

interface PatientBasicOption {
  id: number;
  fullName: string;
  mrn: string;
}

interface WorkbenchAnalyzeResponse {
  workbenchType: SpecialtyWorkbenchMode;
  specialtyCode: string;
  patient: {
    id: number;
    mrn: string;
    fullName: string;
    gender: string;
    knownAllergies: string[];
    chronicConditions: string[];
  };
  analysis: Record<string, any>;
  basisSummaryAr: string;
  aiDraft: {
    recommendationId: number;
    aiResultId: number;
    summaryText: string;
    confidenceScore: string;
  } | null;
}

interface SpecialtyAiWorkbenchPanelProps {
  language: AppLanguage;
  canUseAi: boolean;
  initialPatientId?: number;
  initialSpecialtyCode?: MedicalSpecialtyCode;
  enabledSpecialtyCodes?: MedicalSpecialtyCode[];
  onRequestPrint: (title: string, lines: string[]) => void;
  onNotify: (msg: string, type?: 'success' | 'error') => void;
  onDataChanged?: () => void;
}

function mapSpecialtyToWorkbench(code?: MedicalSpecialtyCode): SpecialtyWorkbenchMode {
  if (code === 'CARDIOLOGY') return 'CARDIOLOGY_ECG_ECHO';
  if (code === 'DERMATOLOGY' || code === 'COSMETIC_MEDICINE') return 'DERMATOLOGY_ABCDE';
  if (code === 'OPHTHALMOLOGY' || code === 'ORTHOPEDICS' || code === 'PHYSIOTHERAPY') {
    return 'OPHTHALMOLOGY_ORTHO_METRICS';
  }
  return 'INTERNAL_MEDICINE_LABS_RX';
}

export function SpecialtyAiWorkbenchPanel({
  language,
  canUseAi,
  initialPatientId,
  initialSpecialtyCode,
  enabledSpecialtyCodes,
  onRequestPrint,
  onNotify,
  onDataChanged,
}: SpecialtyAiWorkbenchPanelProps) {
  const isAr = language === 'ar';

  const allowedModes = getAllowedWorkbenchModesForSpecialties(enabledSpecialtyCodes);
  const hasInternalMedicineEnabled =
    !enabledSpecialtyCodes ||
    enabledSpecialtyCodes.length === 0 ||
    enabledSpecialtyCodes.includes('INTERNAL_MEDICINE');

  const resolvePreferredMode = (preferredCode?: MedicalSpecialtyCode): SpecialtyWorkbenchMode => {
    if (preferredCode) {
      const mapped = mapSpecialtyToWorkbench(preferredCode);
      if (allowedModes.includes(mapped)) return mapped;
    }
    if (enabledSpecialtyCodes && enabledSpecialtyCodes.length > 0) {
      const primaryMapped = mapSpecialtyToWorkbench(enabledSpecialtyCodes[0]);
      if (allowedModes.includes(primaryMapped)) return primaryMapped;
    }
    return allowedModes[0] ?? 'INTERNAL_MEDICINE_LABS_RX';
  };

  const [patients, setPatients] = useState<PatientBasicOption[]>([]);
  const [selectedPatientId, setSelectedPatientId] = useState<number>(initialPatientId ?? 0);
  const [activeMode, setActiveMode] = useState<SpecialtyWorkbenchMode>(() =>
    resolvePreferredMode(initialSpecialtyCode),
  );
  const [generateAiDraft, setGenerateAiDraft] = useState<boolean>(false);
  const [loadingPatients, setLoadingPatients] = useState<boolean>(true);
  const [analyzing, setAnalyzing] = useState<boolean>(false);
  const [result, setResult] = useState<WorkbenchAnalyzeResponse | null>(null);

  // 1. Internal Medicine Labs & Rx Safety Inputs
  const [imLabs, setImLabs] = useState({
    hba1cPercent: '7.8',
    fastingGlucoseMgDl: '164',
    creatinineMgDl: '1.65',
    potassiumMeqL: '5.4',
    hemoglobinGDl: '11.4',
    ldlMgDl: '148',
    tshMiuL: '3.2',
  });
  const [proposedMedsText, setProposedMedsText] = useState<string>(
    'Amoxicillin 500mg, Ibuprofen 400mg, Metformin 1000mg',
  );

  // 2. Cardiology 12-Lead ECG QTc & Echo LVEF Inputs
  const [cardioForm, setCardioForm] = useState({
    heartRateBpm: '84',
    qtIntervalMs: '430',
    qrsDurationMs: '104',
    systolicBp: '148',
    diastolicBp: '92',
    lvefPercent: '46',
    previousLvefPercent: '52',
    nyhaClass: 'NYHA_II',
  });

  // 3. Dermatology ABCDE & Lesion Diameter Inputs
  const [dermForm, setDermForm] = useState({
    asymmetry: true,
    borderIrregular: true,
    colorVariation: false,
    diameterMm: '6.4',
    previousDiameterMm: '5.1',
    evolvingSymptoms: true,
    fitzpatrickType: 'III',
    anatomicalSite: 'أعلى الكتف الأيسر',
  });

  // 4. Ophthalmology & Orthopedics Quantitative Metrics Inputs
  const [ophthalOrthoForm, setOphthalOrthoForm] = useState({
    iopRightMmHg: '23',
    iopLeftMmHg: '18',
    cupToDiscRight: '0.62',
    cupToDiscLeft: '0.45',
    activeRomDeg: '98',
    normalTargetRomDeg: '135',
    previousRomDeg: '82',
  });

  useEffect(() => {
    if (initialSpecialtyCode) {
      const next = resolvePreferredMode(initialSpecialtyCode);
      setActiveMode(next);
      setResult(null);
      return;
    }
    if (!allowedModes.includes(activeMode)) {
      setActiveMode(resolvePreferredMode());
      setResult(null);
    }
  }, [initialSpecialtyCode, enabledSpecialtyCodes]);

  useEffect(() => {
    const loadPatients = async () => {
      setLoadingPatients(true);
      try {
        const res = await apiFetch<{ patients: PatientBasicOption[] }>('/api/patients?pageSize=60');
        const list = res.patients ?? [];
        setPatients(list);
        if (initialPatientId && list.some((p) => p.id === initialPatientId)) {
          setSelectedPatientId(initialPatientId);
        } else if (list[0] && selectedPatientId === 0) {
          setSelectedPatientId(list[0].id);
        }
      } catch (err) {
        onNotify(
          err instanceof Error ? err.message : 'تعذر تحميل قائمة المرضى للأدوات التخصصية.',
          'error',
        );
      } finally {
        setLoadingPatients(false);
      }
    };
    void loadPatients();
  }, [initialPatientId]);

  const parseOptionalFloat = (val: string): number | null => {
    const trimmed = val.trim();
    if (!trimmed) return null;
    const num = Number(trimmed);
    return Number.isFinite(num) ? num : null;
  };

  const handleRunAnalysis = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedPatientId) {
      onNotify(
        isAr ? 'يرجى اختيار ملف المريض أولاً لإجراء التحليل التخصصي.' : 'Select a patient first.',
        'error',
      );
      return;
    }

    setAnalyzing(true);
    try {
      const payload: Record<string, unknown> = {
        patientId: selectedPatientId,
        workbenchType: activeMode,
        generateAiDraft: canUseAi ? generateAiDraft : false,
        language,
      };

      if (activeMode === 'INTERNAL_MEDICINE_LABS_RX') {
        const meds = proposedMedsText
          .split(/[,،;\n]+/)
          .map((m) => m.trim())
          .filter(Boolean)
          .slice(0, 15);
        payload.internalMedicineInput = {
          labs: {
            hba1cPercent: parseOptionalFloat(imLabs.hba1cPercent),
            fastingGlucoseMgDl: parseOptionalFloat(imLabs.fastingGlucoseMgDl),
            creatinineMgDl: parseOptionalFloat(imLabs.creatinineMgDl),
            potassiumMeqL: parseOptionalFloat(imLabs.potassiumMeqL),
            hemoglobinGDl: parseOptionalFloat(imLabs.hemoglobinGDl),
            ldlMgDl: parseOptionalFloat(imLabs.ldlMgDl),
            tshMiuL: parseOptionalFloat(imLabs.tshMiuL),
          },
          proposedMedications: meds,
        };
      } else if (activeMode === 'CARDIOLOGY_ECG_ECHO') {
        const hr = Number(cardioForm.heartRateBpm);
        const qt = Number(cardioForm.qtIntervalMs);
        const sbp = Number(cardioForm.systolicBp);
        const dbp = Number(cardioForm.diastolicBp);
        const lvef = Number(cardioForm.lvefPercent);
        if (!hr || !qt || !sbp || !dbp || !lvef) {
          onNotify(
            isAr
              ? 'يرجى إدخال قراءات النبض وفترة QT وضغط الدم وLVEF بشكل رقمي صحيح.'
              : 'Please enter valid numeric ECG, BP, and LVEF values.',
            'error',
          );
          setAnalyzing(false);
          return;
        }
        payload.cardiologyInput = {
          heartRateBpm: hr,
          qtIntervalMs: qt,
          qrsDurationMs: parseOptionalFloat(cardioForm.qrsDurationMs) ?? undefined,
          systolicBp: sbp,
          diastolicBp: dbp,
          lvefPercent: lvef,
          previousLvefPercent: parseOptionalFloat(cardioForm.previousLvefPercent),
          nyhaClass: cardioForm.nyhaClass,
        };
      } else if (activeMode === 'DERMATOLOGY_ABCDE') {
        const diam = Number(dermForm.diameterMm);
        if (!Number.isFinite(diam) || diam < 0) {
          onNotify(
            isAr ? 'يرجى إدخال قطر الآفة الجلدية بالمليمتر.' : 'Enter valid lesion diameter (mm).',
            'error',
          );
          setAnalyzing(false);
          return;
        }
        payload.dermatologyInput = {
          asymmetry: dermForm.asymmetry,
          borderIrregular: dermForm.borderIrregular,
          colorVariation: dermForm.colorVariation,
          diameterMm: diam,
          previousDiameterMm: parseOptionalFloat(dermForm.previousDiameterMm),
          evolvingSymptoms: dermForm.evolvingSymptoms,
          fitzpatrickType: dermForm.fitzpatrickType,
          anatomicalSite: dermForm.anatomicalSite,
        };
      } else {
        payload.ophthalOrthoInput = {
          iopRightMmHg: Number(ophthalOrthoForm.iopRightMmHg) || 16,
          iopLeftMmHg: Number(ophthalOrthoForm.iopLeftMmHg) || 16,
          cupToDiscRight: Number(ophthalOrthoForm.cupToDiscRight) || 0.3,
          cupToDiscLeft: Number(ophthalOrthoForm.cupToDiscLeft) || 0.3,
          activeRomDeg: Number(ophthalOrthoForm.activeRomDeg) || 90,
          normalTargetRomDeg: Number(ophthalOrthoForm.normalTargetRomDeg) || 135,
          previousRomDeg: parseOptionalFloat(ophthalOrthoForm.previousRomDeg),
        };
      }

      const res = await apiFetch<WorkbenchAnalyzeResponse>(
        '/api/ai-engine/specialty-workbench/analyze',
        {
          method: 'POST',
          body: JSON.stringify(payload),
        },
      );

      setResult(res);
      if (res.aiDraft) {
        onDataChanged?.();
      }
      onNotify(
        isAr
          ? 'تم تنفيذ الفحص السريري المساعد ومطابقة ملف المريض بنجاح.'
          : 'Completed specialty clinical calculation and patient record safety check.',
      );
    } catch (err) {
      onNotify(
        err instanceof Error ? err.message : 'تعذر تشغيل الأداة السريرية التخصصية.',
        'error',
      );
    } finally {
      setAnalyzing(false);
    }
  };

  const handlePrintResult = () => {
    if (!result) return;
    const lines: string[] = [
      `المريض: ${result.patient.fullName} · رقم الملف: ${result.patient.mrn}`,
      `التخصص والأداة: ${result.specialtyCode} — ${result.workbenchType}`,
      `الحساسيات الدوائية المسجلة بالملف: ${
        result.patient.knownAllergies.length > 0
          ? result.patient.knownAllergies.join(' ، ')
          : 'لا توجد حساسيات مسجلة'
      }`,
      `الأمراض المزمنة المسجلة: ${
        result.patient.chronicConditions.length > 0
          ? result.patient.chronicConditions.join(' ، ')
          : 'لا توجد أمراض مزمنة مسجلة'
      }`,
      `ملخص القياس السريري: ${result.basisSummaryAr}`,
    ];

    if (result.workbenchType === 'INTERNAL_MEDICINE_LABS_RX') {
      const conflicts = (result.analysis.safetyConflicts ?? []) as PrescriptionSafetyConflict[];
      for (const c of conflicts) {
        lines.push(`تحذير دوائي [${c.medicationMatched}]: ${c.warningAr}`);
      }
    } else if (result.workbenchType === 'CARDIOLOGY_ECG_ECHO') {
      const alerts = (result.analysis.clinicalAlertsAr ?? []) as string[];
      for (const a of alerts) {
        lines.push(`تنبيه قلبي: ${a}`);
      }
    }

    if (result.aiDraft) {
      lines.push(`مسودة التوصية السريرية (بانتظار اعتماد الطبيب): ${result.aiDraft.summaryText}`);
    }
    lines.push(
      'إخلاء مسؤولية حوكمة: مخرجات مساعدة استرشادية للطبيب المعالج فقط ولا تُعد تشخيصاً أو وصفة ذاتية مستقلة.',
    );

    onRequestPrint(
      isAr
        ? `تقرير الفحص التخصصي وفحص السلامة الدوائية — ${result.patient.fullName}`
        : `Specialty Clinical Workbench Report — ${result.patient.fullName}`,
      lines,
    );
  };

  const allWorkbenches: Array<{
    id: SpecialtyWorkbenchMode;
    labelAr: string;
    labelEn: string;
    icon: React.ComponentType<{ className?: string }>;
  }> = [
    {
      id: 'INTERNAL_MEDICINE_LABS_RX',
      labelAr: hasInternalMedicineEnabled
        ? 'الباطنة: التحاليل وفحص تعارضات الوصفة والحساسية'
        : 'حارس السلامة الدوائية وفحص تعارضات الحساسية والتحاليل',
      labelEn: hasInternalMedicineEnabled
        ? 'Internal Med: Labs & Rx Safety Guardrail'
        : 'Rx Drug-Allergy Safety & Lab Guardrail',
      icon: FlaskConical,
    },
    {
      id: 'CARDIOLOGY_ECG_ECHO',
      labelAr: 'القلب: تخطيط ECG QTc وكفاءة البطين LVEF',
      labelEn: 'Cardiology: ECG QTc & Echo LVEF',
      icon: HeartPulse,
    },
    {
      id: 'DERMATOLOGY_ABCDE',
      labelAr: 'الجلدية: توثيق الآفات ABCDE ونمو القطر',
      labelEn: 'Dermatology: ABCDE Lesion Tracker',
      icon: Sparkles,
    },
    {
      id: 'OPHTHALMOLOGY_ORTHO_METRICS',
      labelAr: 'العيون والعظام: ضغط العين IOP ومدى الحركة ROM',
      labelEn: 'Ophthalmology IOP & Ortho ROM',
      icon: Eye,
    },
  ];
  const workbenches = allWorkbenches.filter((wb) => allowedModes.includes(wb.id));

  return (
    <div className="space-y-6">
      {/* Sub-Workbench Mode Selector */}
      <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-4 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h2 className="text-base font-bold text-[#173D5A] dark:text-white">
              {isAr
                ? 'الحاسبات السريرية التخصصية وحارس السلامة الدوائية (Specialty Clinical Workbenches)'
                : 'Specialty Quantitative Workbenches & Prescription Safety Guardrails'}
            </h2>
            <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
              {isAr
                ? 'أدوات القياس السريري المخصصة لتخصصات عيادتك المفعلة مع مطابقة فورية لحساسيات المريض وأمراضه المزمنة'
                : 'Clinical calculators scoped to your enabled clinic specialties alongside live patient allergy and chronic disease checks'}
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-1.5 pt-2 border-t border-slate-100 dark:border-slate-800">
          {workbenches.map((wb) => {
            const Icon = wb.icon;
            const active = activeMode === wb.id;
            return (
              <button
                key={wb.id}
                type="button"
                onClick={() => {
                  setActiveMode(wb.id);
                  setResult(null);
                }}
                className={`px-3 py-2 rounded-lg text-xs font-semibold inline-flex items-center gap-1.5 transition-colors whitespace-nowrap ${
                  active
                    ? 'bg-[#173D5A] text-white dark:bg-[#4DB7BD] dark:text-slate-950'
                    : 'bg-slate-50 dark:bg-slate-950 text-slate-700 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800'
                }`}
              >
                <Icon className="w-3.5 h-3.5 shrink-0" />
                <span>{isAr ? wb.labelAr : wb.labelEn}</span>
              </button>
            );
          })}
        </div>
      </div>

      {/* Main 12-Col Grid: Form Left (5 cols) + Results Right (7 cols) */}
      <div className="grid grid-cols-1 xl:grid-cols-12 gap-6 items-start">
        {/* Left Input Panel */}
        <section className="xl:col-span-5 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5 space-y-4">
          <form onSubmit={handleRunAnalysis} className="space-y-4 text-xs">
            <div>
              <label htmlFor="wb-patient-select" className="block font-semibold mb-1">
                {isAr ? 'ملف المريض (لمطابقة الحساسيات والأمراض المزمنة)' : 'Patient Record'}
              </label>
              <select
                id="wb-patient-select"
                disabled={loadingPatients}
                value={selectedPatientId}
                onChange={(e) => {
                  setSelectedPatientId(Number(e.target.value));
                  setResult(null);
                }}
                className="w-full h-10 px-3 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100"
              >
                <option value={0}>{isAr ? '— اختر المريض —' : '— Select Patient —'}</option>
                {patients.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.fullName} · {p.mrn}
                  </option>
                ))}
              </select>
            </div>

            {/* MODE 1: INTERNAL MEDICINE LABS & RX SAFETY */}
            {activeMode === 'INTERNAL_MEDICINE_LABS_RX' && (
              <div className="space-y-3">
                <div className="font-bold text-[#173D5A] dark:text-[#4DB7BD] border-b border-slate-100 dark:border-slate-800 pb-1.5">
                  {isAr ? 'نتائج التحاليل المخبرية الحديثة' : 'Recent Laboratory Panel'}
                </div>
                <div className="grid grid-cols-2 gap-2.5">
                  <div>
                    <label htmlFor="im-hba1c" className="block text-[11px] font-medium mb-1">
                      HbA1c (%)
                    </label>
                    <input
                      id="im-hba1c"
                      type="number"
                      step="0.1"
                      value={imLabs.hba1cPercent}
                      onChange={(e) => setImLabs((s) => ({ ...s, hba1cPercent: e.target.value }))}
                      className="w-full h-9 px-2.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 font-mono tabular-nums"
                    />
                  </div>
                  <div>
                    <label htmlFor="im-fbs" className="block text-[11px] font-medium mb-1">
                      Fasting Glucose (mg/dL)
                    </label>
                    <input
                      id="im-fbs"
                      type="number"
                      step="1"
                      value={imLabs.fastingGlucoseMgDl}
                      onChange={(e) =>
                        setImLabs((s) => ({ ...s, fastingGlucoseMgDl: e.target.value }))
                      }
                      className="w-full h-9 px-2.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 font-mono tabular-nums"
                    />
                  </div>
                  <div>
                    <label htmlFor="im-creat" className="block text-[11px] font-medium mb-1">
                      Creatinine (mg/dL)
                    </label>
                    <input
                      id="im-creat"
                      type="number"
                      step="0.05"
                      value={imLabs.creatinineMgDl}
                      onChange={(e) => setImLabs((s) => ({ ...s, creatinineMgDl: e.target.value }))}
                      className="w-full h-9 px-2.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 font-mono tabular-nums"
                    />
                  </div>
                  <div>
                    <label htmlFor="im-k" className="block text-[11px] font-medium mb-1">
                      Potassium K+ (mEq/L)
                    </label>
                    <input
                      id="im-k"
                      type="number"
                      step="0.1"
                      value={imLabs.potassiumMeqL}
                      onChange={(e) => setImLabs((s) => ({ ...s, potassiumMeqL: e.target.value }))}
                      className="w-full h-9 px-2.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 font-mono tabular-nums"
                    />
                  </div>
                  <div>
                    <label htmlFor="im-hgb" className="block text-[11px] font-medium mb-1">
                      Hemoglobin (g/dL)
                    </label>
                    <input
                      id="im-hgb"
                      type="number"
                      step="0.1"
                      value={imLabs.hemoglobinGDl}
                      onChange={(e) => setImLabs((s) => ({ ...s, hemoglobinGDl: e.target.value }))}
                      className="w-full h-9 px-2.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 font-mono tabular-nums"
                    />
                  </div>
                  <div>
                    <label htmlFor="im-ldl" className="block text-[11px] font-medium mb-1">
                      LDL-C (mg/dL)
                    </label>
                    <input
                      id="im-ldl"
                      type="number"
                      step="1"
                      value={imLabs.ldlMgDl}
                      onChange={(e) => setImLabs((s) => ({ ...s, ldlMgDl: e.target.value }))}
                      className="w-full h-9 px-2.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 font-mono tabular-nums"
                    />
                  </div>
                </div>

                <div>
                  <label htmlFor="im-proposed-meds" className="block font-semibold mb-1">
                    {isAr
                      ? 'الأدوية المقترح وصفها (افصل بينها بفاصلة لفحص تعارض الحساسية والكلى والضغط)'
                      : 'Proposed Prescription Medications (comma-separated)'}
                  </label>
                  <textarea
                    id="im-proposed-meds"
                    rows={2}
                    value={proposedMedsText}
                    onChange={(e) => setProposedMedsText(e.target.value)}
                    placeholder="Amoxicillin 500mg, Ibuprofen 400mg, Ramipril 5mg..."
                    className="w-full p-2.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 font-mono text-xs"
                  />
                </div>
              </div>
            )}

            {/* MODE 2: CARDIOLOGY ECG QTc & ECHO LVEF */}
            {activeMode === 'CARDIOLOGY_ECG_ECHO' && (
              <div className="space-y-3">
                <div className="font-bold text-[#173D5A] dark:text-[#4DB7BD] border-b border-slate-100 dark:border-slate-800 pb-1.5">
                  {isAr
                    ? 'قياسات تخطيط القلب 12-Lead ECG والإيكو وضغط الدم'
                    : '12-Lead ECG, Hemodynamics & Echo LVEF'}
                </div>
                <div className="grid grid-cols-2 gap-2.5">
                  <div>
                    <label htmlFor="cardio-hr" className="block text-[11px] font-medium mb-1">
                      {isAr ? 'معدل النبض HR (bpm)' : 'Heart Rate (bpm)'}
                    </label>
                    <input
                      id="cardio-hr"
                      type="number"
                      value={cardioForm.heartRateBpm}
                      onChange={(e) =>
                        setCardioForm((s) => ({ ...s, heartRateBpm: e.target.value }))
                      }
                      className="w-full h-9 px-2.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 font-mono tabular-nums"
                    />
                  </div>
                  <div>
                    <label htmlFor="cardio-qt" className="block text-[11px] font-medium mb-1">
                      {isAr ? 'فترة QT المقاسة (ms)' : 'Measured QT (ms)'}
                    </label>
                    <input
                      id="cardio-qt"
                      type="number"
                      value={cardioForm.qtIntervalMs}
                      onChange={(e) =>
                        setCardioForm((s) => ({ ...s, qtIntervalMs: e.target.value }))
                      }
                      className="w-full h-9 px-2.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 font-mono tabular-nums"
                    />
                  </div>
                  <div>
                    <label htmlFor="cardio-qrs" className="block text-[11px] font-medium mb-1">
                      {isAr ? 'عرض مركب QRS (ms)' : 'QRS Duration (ms)'}
                    </label>
                    <input
                      id="cardio-qrs"
                      type="number"
                      value={cardioForm.qrsDurationMs}
                      onChange={(e) =>
                        setCardioForm((s) => ({ ...s, qrsDurationMs: e.target.value }))
                      }
                      className="w-full h-9 px-2.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 font-mono tabular-nums"
                    />
                  </div>
                  <div>
                    <label htmlFor="cardio-nyha" className="block text-[11px] font-medium mb-1">
                      NYHA Class
                    </label>
                    <select
                      id="cardio-nyha"
                      value={cardioForm.nyhaClass}
                      onChange={(e) => setCardioForm((s) => ({ ...s, nyhaClass: e.target.value }))}
                      className="w-full h-9 px-2.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                    >
                      <option value="NYHA_I">NYHA Class I</option>
                      <option value="NYHA_II">NYHA Class II</option>
                      <option value="NYHA_III">NYHA Class III</option>
                      <option value="NYHA_IV">NYHA Class IV</option>
                    </select>
                  </div>
                  <div>
                    <label htmlFor="cardio-sbp" className="block text-[11px] font-medium mb-1">
                      {isAr ? 'الضغط الانقباضي SBP' : 'Systolic BP (mmHg)'}
                    </label>
                    <input
                      id="cardio-sbp"
                      type="number"
                      value={cardioForm.systolicBp}
                      onChange={(e) => setCardioForm((s) => ({ ...s, systolicBp: e.target.value }))}
                      className="w-full h-9 px-2.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 font-mono tabular-nums"
                    />
                  </div>
                  <div>
                    <label htmlFor="cardio-dbp" className="block text-[11px] font-medium mb-1">
                      {isAr ? 'الضغط الانبساطي DBP' : 'Diastolic BP (mmHg)'}
                    </label>
                    <input
                      id="cardio-dbp"
                      type="number"
                      value={cardioForm.diastolicBp}
                      onChange={(e) =>
                        setCardioForm((s) => ({ ...s, diastolicBp: e.target.value }))
                      }
                      className="w-full h-9 px-2.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 font-mono tabular-nums"
                    />
                  </div>
                  <div>
                    <label htmlFor="cardio-lvef" className="block text-[11px] font-medium mb-1">
                      {isAr ? 'كفاءة البطين الحالية LVEF (%)' : 'Current LVEF (%)'}
                    </label>
                    <input
                      id="cardio-lvef"
                      type="number"
                      value={cardioForm.lvefPercent}
                      onChange={(e) =>
                        setCardioForm((s) => ({ ...s, lvefPercent: e.target.value }))
                      }
                      className="w-full h-9 px-2.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 font-mono tabular-nums"
                    />
                  </div>
                  <div>
                    <label htmlFor="cardio-prev-lvef" className="block text-[11px] font-medium mb-1">
                      {isAr ? 'LVEF السابق للمقارنة (%)' : 'Prior LVEF (%)'}
                    </label>
                    <input
                      id="cardio-prev-lvef"
                      type="number"
                      value={cardioForm.previousLvefPercent}
                      onChange={(e) =>
                        setCardioForm((s) => ({ ...s, previousLvefPercent: e.target.value }))
                      }
                      className="w-full h-9 px-2.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 font-mono tabular-nums"
                    />
                  </div>
                </div>
              </div>
            )}

            {/* MODE 3: DERMATOLOGY ABCDE LESION DOCUMENTATION */}
            {activeMode === 'DERMATOLOGY_ABCDE' && (
              <div className="space-y-3">
                <div className="font-bold text-[#173D5A] dark:text-[#4DB7BD] border-b border-slate-100 dark:border-slate-800 pb-1.5">
                  {isAr
                    ? 'معايير توثيق الآفات الجلدية الصبغية (ABCDE Dermoscopy)'
                    : 'Pigmented Lesion ABCDE Criteria & Diameter Tracking'}
                </div>

                <div className="space-y-2">
                  {[
                    {
                      key: 'asymmetry' as const,
                      labelAr: 'A — عدم تناظر شكل الآفة (Asymmetry)',
                      labelEn: 'A — Asymmetry across axes',
                    },
                    {
                      key: 'borderIrregular' as const,
                      labelAr: 'B — عدم انتظام أو تعرج الحواف (Border Irregularity)',
                      labelEn: 'B — Border irregularity / notching',
                    },
                    {
                      key: 'colorVariation' as const,
                      labelAr: 'C — تعدد الألوان أو التصبغ غير المتجانس (Color Variation)',
                      labelEn: 'C — Color variation (multiple shades)',
                    },
                    {
                      key: 'evolvingSymptoms' as const,
                      labelAr: 'E — تغير حديث في الحجم أو اللون أو حكة/نزف (Evolution)',
                      labelEn: 'E — Evolving size, shape, or symptoms',
                    },
                  ].map((item) => (
                    <label
                      key={item.key}
                      className="flex items-center gap-2.5 p-2 rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-950 cursor-pointer"
                    >
                      <input
                        type="checkbox"
                        checked={dermForm[item.key]}
                        onChange={(e) =>
                          setDermForm((s) => ({ ...s, [item.key]: e.target.checked }))
                        }
                        className="rounded accent-[#173D5A]"
                      />
                      <span className="font-medium text-slate-800 dark:text-slate-200">
                        {isAr ? item.labelAr : item.labelEn}
                      </span>
                    </label>
                  ))}
                </div>

                <div className="grid grid-cols-2 gap-2.5">
                  <div>
                    <label htmlFor="derm-diam" className="block text-[11px] font-medium mb-1">
                      {isAr ? 'D — القطر الحالي (mm)' : 'D — Current Diameter (mm)'}
                    </label>
                    <input
                      id="derm-diam"
                      type="number"
                      step="0.1"
                      value={dermForm.diameterMm}
                      onChange={(e) => setDermForm((s) => ({ ...s, diameterMm: e.target.value }))}
                      className="w-full h-9 px-2.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 font-mono tabular-nums"
                    />
                  </div>
                  <div>
                    <label htmlFor="derm-prev-diam" className="block text-[11px] font-medium mb-1">
                      {isAr ? 'القطر السابق للمقارنة (mm)' : 'Prior Diameter (mm)'}
                    </label>
                    <input
                      id="derm-prev-diam"
                      type="number"
                      step="0.1"
                      value={dermForm.previousDiameterMm}
                      onChange={(e) =>
                        setDermForm((s) => ({ ...s, previousDiameterMm: e.target.value }))
                      }
                      className="w-full h-9 px-2.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 font-mono tabular-nums"
                    />
                  </div>
                </div>
              </div>
            )}

            {/* MODE 4: OPHTHALMOLOGY IOP & ORTHOPEDICS ROM */}
            {activeMode === 'OPHTHALMOLOGY_ORTHO_METRICS' && (
              <div className="space-y-3">
                <div className="font-bold text-[#173D5A] dark:text-[#4DB7BD] border-b border-slate-100 dark:border-slate-800 pb-1.5">
                  {isAr
                    ? 'قياسات ضغط العين والتقعر البصري ومدى حركة المفاصل'
                    : 'Intraocular Pressure (IOP), Cup/Disc & Joint ROM'}
                </div>
                <div className="grid grid-cols-2 gap-2.5">
                  <div>
                    <label htmlFor="iop-od" className="block text-[11px] font-medium mb-1">
                      IOP Right OD (mmHg)
                    </label>
                    <input
                      id="iop-od"
                      type="number"
                      value={ophthalOrthoForm.iopRightMmHg}
                      onChange={(e) =>
                        setOphthalOrthoForm((s) => ({ ...s, iopRightMmHg: e.target.value }))
                      }
                      className="w-full h-9 px-2.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 font-mono tabular-nums"
                    />
                  </div>
                  <div>
                    <label htmlFor="iop-os" className="block text-[11px] font-medium mb-1">
                      IOP Left OS (mmHg)
                    </label>
                    <input
                      id="iop-os"
                      type="number"
                      value={ophthalOrthoForm.iopLeftMmHg}
                      onChange={(e) =>
                        setOphthalOrthoForm((s) => ({ ...s, iopLeftMmHg: e.target.value }))
                      }
                      className="w-full h-9 px-2.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 font-mono tabular-nums"
                    />
                  </div>
                  <div>
                    <label htmlFor="cd-od" className="block text-[11px] font-medium mb-1">
                      Cup-to-Disc OD (0.1–1.0)
                    </label>
                    <input
                      id="cd-od"
                      type="number"
                      step="0.05"
                      value={ophthalOrthoForm.cupToDiscRight}
                      onChange={(e) =>
                        setOphthalOrthoForm((s) => ({ ...s, cupToDiscRight: e.target.value }))
                      }
                      className="w-full h-9 px-2.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 font-mono tabular-nums"
                    />
                  </div>
                  <div>
                    <label htmlFor="cd-os" className="block text-[11px] font-medium mb-1">
                      Cup-to-Disc OS (0.1–1.0)
                    </label>
                    <input
                      id="cd-os"
                      type="number"
                      step="0.05"
                      value={ophthalOrthoForm.cupToDiscLeft}
                      onChange={(e) =>
                        setOphthalOrthoForm((s) => ({ ...s, cupToDiscLeft: e.target.value }))
                      }
                      className="w-full h-9 px-2.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 font-mono tabular-nums"
                    />
                  </div>
                  <div>
                    <label htmlFor="rom-active" className="block text-[11px] font-medium mb-1">
                      {isAr ? 'مدى الحركة الحالي (°)' : 'Active Joint ROM (°)'}
                    </label>
                    <input
                      id="rom-active"
                      type="number"
                      value={ophthalOrthoForm.activeRomDeg}
                      onChange={(e) =>
                        setOphthalOrthoForm((s) => ({ ...s, activeRomDeg: e.target.value }))
                      }
                      className="w-full h-9 px-2.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 font-mono tabular-nums"
                    />
                  </div>
                  <div>
                    <label htmlFor="rom-target" className="block text-[11px] font-medium mb-1">
                      {isAr ? 'المدى الطبيعي المستهدف (°)' : 'Target Normal ROM (°)'}
                    </label>
                    <input
                      id="rom-target"
                      type="number"
                      value={ophthalOrthoForm.normalTargetRomDeg}
                      onChange={(e) =>
                        setOphthalOrthoForm((s) => ({ ...s, normalTargetRomDeg: e.target.value }))
                      }
                      className="w-full h-9 px-2.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 font-mono tabular-nums"
                    />
                  </div>
                </div>
              </div>
            )}

            {/* Optional Governed Gemini Clinical Draft Toggle */}
            {canUseAi && (
              <label className="flex items-start gap-2.5 p-2.5 rounded-lg bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 cursor-pointer">
                <input
                  type="checkbox"
                  checked={generateAiDraft}
                  onChange={(e) => setGenerateAiDraft(e.target.checked)}
                  className="mt-0.5 rounded accent-[#173D5A]"
                />
                <span className="text-[11px] text-slate-700 dark:text-slate-300 leading-relaxed">
                  {isAr
                    ? 'إرفاق مسودة توصية سريرية مفسرة عبر HAKEEM AI (تجريد الهوية PII تلقائياً وإرسالها لطابور اعتماد الطبيب)'
                    : 'Also generate PII-stripped HAKEEM AI clinical draft queued for physician review'}
                </span>
              </label>
            )}

            <button
              type="submit"
              disabled={analyzing || !selectedPatientId}
              className="w-full h-10 px-4 rounded-lg bg-[#173D5A] hover:bg-[#102B40] text-white font-semibold inline-flex items-center justify-center gap-2 disabled:opacity-50"
            >
              <Activity className="w-3.5 h-3.5 text-[#4DB7BD]" />
              <span>
                {analyzing
                  ? isAr
                    ? 'جاري الحساب وفحص التعارضات...'
                    : 'Running Clinical Analysis...'
                  : isAr
                  ? 'تشغيل الفحص السريري ومطابقة سلامة المريض'
                  : 'Run Clinical Calculator & Safety Check'}
              </span>
            </button>
          </form>
        </section>

        {/* Right Output Panel */}
        <section className="xl:col-span-7 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-200 dark:border-slate-800 pb-3">
            <div>
              <h3 className="text-base font-bold text-[#173D5A] dark:text-white">
                {isAr
                  ? 'مخرجات القياس السريري وتنبيهات السلامة الدوائية'
                  : 'Clinical Assessment & Safety Guardrail Output'}
              </h3>
              <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                {isAr
                  ? 'نتائج حتمية قابلة للتدقيق مربوطة بسجل حساسيات المريض وأمراضه المزمنة'
                  : 'Auditable quantitative clinical calculations cross-referenced against patient EMR'}
              </p>
            </div>

            {result && (
              <button
                type="button"
                onClick={handlePrintResult}
                className="h-9 px-3 rounded-lg border border-slate-200 dark:border-slate-700 text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 inline-flex items-center gap-1.5"
              >
                <Printer className="w-3.5 h-3.5" />
                <span>{isAr ? 'طباعة التقرير' : 'Print'}</span>
              </button>
            )}
          </div>

          {!result ? (
            <div className="p-10 text-center text-xs text-slate-500 dark:text-slate-400 border border-dashed border-slate-200 dark:border-slate-800 rounded-xl">
              {isAr
                ? 'اختر المريض وأدخل المؤشرات على اليمين ثم اضغط "تشغيل الفحص السريري ومطابقة سلامة المريض" لعرض التنبيهات والمقاييس.'
                : 'Select a patient and run the clinical calculator to view results and safety alerts.'}
            </div>
          ) : (
            <div className="space-y-4 text-xs">
              {/* Patient Allergy & Chronic Context Bar */}
              <div className="p-3.5 rounded-lg bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 space-y-1.5">
                <div className="font-bold text-[#173D5A] dark:text-white">
                  {result.patient.fullName} ·{' '}
                  <span className="font-mono">{result.patient.mrn}</span>
                </div>
                <div className="text-slate-600 dark:text-slate-300">
                  <strong>{isAr ? 'الحساسيات المسجلة بملف المريض: ' : 'Recorded Allergies: '}</strong>
                  {result.patient.knownAllergies.length > 0 ? (
                    <span className="text-[#DC5252] font-semibold">
                      {result.patient.knownAllergies.join(' · ')}
                    </span>
                  ) : (
                    <span>{isAr ? 'لا توجد حساسية دوائية مسجلة' : 'None recorded'}</span>
                  )}
                </div>
                <div className="text-slate-600 dark:text-slate-300">
                  <strong>{isAr ? 'الأمراض المزمنة المسجلة: ' : 'Chronic Conditions: '}</strong>
                  {result.patient.chronicConditions.length > 0
                    ? result.patient.chronicConditions.join(' · ')
                    : isAr
                    ? 'لا توجد أمراض مزمنة مسجلة'
                    : 'None recorded'}
                </div>
              </div>

              {/* INTERNAL MEDICINE OUTPUT */}
              {result.workbenchType === 'INTERNAL_MEDICINE_LABS_RX' && (
                <div className="space-y-4">
                  {/* Drug-Allergy & Disease Guardrail Alerts */}
                  <div className="space-y-2">
                    <div className="font-bold text-slate-900 dark:text-slate-100">
                      {isAr
                        ? 'فحص تعارضات الوصفة المقترحة مع الحساسية والكلى والأمراض المزمنة'
                        : 'Prescription Contraindication & Caution Guardrail'}
                    </div>
                    {(result.analysis.safetyConflicts as PrescriptionSafetyConflict[])?.length ===
                    0 ? (
                      <div className="p-3 rounded-lg bg-emerald-50/80 dark:bg-emerald-950/30 border border-emerald-200 dark:border-emerald-900 text-[#22A06B] font-semibold flex items-center gap-2">
                        <CheckCircle2 className="w-4 h-4 shrink-0" />
                        <span>
                          {isAr
                            ? 'لم يُرصد تعارض مباشر بين الأدوية المقترحة وحساسيات المريض أو وظائف الكلى المدخلة.'
                            : 'No direct allergy or renal/disease conflicts detected for proposed medications.'}
                        </span>
                      </div>
                    ) : (
                      <div className="space-y-2">
                        {(result.analysis.safetyConflicts as PrescriptionSafetyConflict[]).map(
                          (conf, idx) => {
                            const isCritical = conf.severity === 'CONTRAINDICATED_ALLERGY';
                            return (
                              <div
                                key={idx}
                                className={`p-3 rounded-lg border flex items-start gap-2.5 ${
                                  isCritical
                                    ? 'bg-red-50 dark:bg-red-950/40 border-red-200 dark:border-red-900 text-red-900 dark:text-red-200'
                                    : 'bg-amber-50 dark:bg-amber-950/30 border-amber-200 dark:border-amber-800 text-amber-900 dark:text-amber-200'
                                }`}
                              >
                                <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
                                <div className="space-y-0.5">
                                  <div className="font-bold">
                                    {conf.medicationMatched} — {conf.triggerSourceAr}
                                  </div>
                                  <div>{conf.warningAr}</div>
                                </div>
                              </div>
                            );
                          },
                        )}
                      </div>
                    )}
                  </div>

                  {/* Lab Reference Table */}
                  <div className="space-y-2">
                    <div className="font-bold text-slate-900 dark:text-slate-100">
                      {isAr ? 'تقييم المؤشرات المخبرية مقابل النطاق المرجعي' : 'Laboratory Panel Flags'}
                    </div>
                    <div className="overflow-x-auto border border-slate-200 dark:border-slate-800 rounded-lg">
                      <table className="w-full text-start border-collapse">
                        <thead>
                          <tr className="bg-slate-50 dark:bg-slate-950 border-b border-slate-200 dark:border-slate-800 text-[11px] text-slate-500">
                            <th className="py-2 px-3 text-start">{isAr ? 'التحليل' : 'Test'}</th>
                            <th className="py-2 px-3 text-start">{isAr ? 'القيمة' : 'Value'}</th>
                            <th className="py-2 px-3 text-start">{isAr ? 'المرجعي' : 'Ref Range'}</th>
                            <th className="py-2 px-3 text-start">{isAr ? 'التقييم السريري' : 'Interpretation'}</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                          {((result.analysis.labFlags as LabEvaluationFlag[]) ?? []).map((lf) => (
                            <tr key={lf.code}>
                              <td className="py-2 px-3 font-semibold">{lf.labelAr}</td>
                              <td
                                className={`py-2 px-3 font-mono tabular-nums font-bold ${
                                  lf.status === 'CRITICAL_ALERT'
                                    ? 'text-[#DC5252]'
                                    : lf.status !== 'NORMAL'
                                    ? 'text-[#E6A23C]'
                                    : 'text-[#22A06B]'
                                }`}
                              >
                                {lf.value} {lf.unit}
                              </td>
                              <td className="py-2 px-3 font-mono text-[11px] text-slate-500">
                                {lf.referenceRange}
                              </td>
                              <td className="py-2 px-3 text-slate-700 dark:text-slate-300">
                                {lf.noteAr}
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  </div>
                </div>
              )}

              {/* CARDIOLOGY OUTPUT */}
              {result.workbenchType === 'CARDIOLOGY_ECG_ECHO' && (() => {
                const c = result.analysis as CardiologyWorkbenchAssessment;
                return (
                  <div className="space-y-4">
                    <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                      <div className="p-3 rounded-lg border border-slate-200 dark:border-slate-800">
                        <div className="text-[11px] text-slate-500">QTc Bazett</div>
                        <div
                          className={`text-base font-bold font-mono tabular-nums mt-0.5 ${
                            c.qtcStatus === 'HIGH_RISK_PROLONGED'
                              ? 'text-[#DC5252]'
                              : c.qtcStatus === 'BORDERLINE_PROLONGED'
                              ? 'text-[#E6A23C]'
                              : 'text-[#22A06B]'
                          }`}
                        >
                          {c.qtcBazettMs} ms
                        </div>
                      </div>
                      <div className="p-3 rounded-lg border border-slate-200 dark:border-slate-800">
                        <div className="text-[11px] text-slate-500">QTc Fridericia</div>
                        <div className="text-base font-bold font-mono tabular-nums text-[#173D5A] dark:text-white mt-0.5">
                          {c.qtcFridericiaMs} ms
                        </div>
                      </div>
                      <div className="p-3 rounded-lg border border-slate-200 dark:border-slate-800">
                        <div className="text-[11px] text-slate-500">MAP / Pulse Pressure</div>
                        <div className="text-base font-bold font-mono tabular-nums text-[#173D5A] dark:text-white mt-0.5">
                          {c.meanArterialPressureMmHg} / {c.pulsePressureMmHg} mmHg
                        </div>
                      </div>
                      <div className="p-3 rounded-lg border border-slate-200 dark:border-slate-800">
                        <div className="text-[11px] text-slate-500">Echo LVEF Delta</div>
                        <div className="text-base font-bold font-mono tabular-nums text-[#173D5A] dark:text-[#4DB7BD] mt-0.5">
                          {c.lvefCategory}
                          {c.lvefDeltaPercent !== null
                            ? ` (${c.lvefDeltaPercent > 0 ? '+' : ''}${c.lvefDeltaPercent}%)`
                            : ''}
                        </div>
                      </div>
                    </div>

                    {c.clinicalAlertsAr.length > 0 && (
                      <div className="space-y-1.5">
                        {c.clinicalAlertsAr.map((al, i) => (
                          <div
                            key={i}
                            className="p-3 rounded-lg bg-amber-50 dark:bg-amber-950/30 border border-amber-200 dark:border-amber-800 text-amber-900 dark:text-amber-200"
                          >
                            {al}
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                );
              })()}

              {/* DERMATOLOGY OUTPUT */}
              {result.workbenchType === 'DERMATOLOGY_ABCDE' && (() => {
                const d = result.analysis as DermatologyAbcdeAssessment;
                return (
                  <div className="space-y-3">
                    <div className="grid grid-cols-3 gap-3">
                      <div className="p-3 rounded-lg border border-slate-200 dark:border-slate-800">
                        <div className="text-[11px] text-slate-500">ABCDE Criteria</div>
                        <div className="text-base font-bold font-mono tabular-nums text-[#173D5A] dark:text-white mt-0.5">
                          {d.criteriaCount} / 5 ({d.positiveFlags.join('·') || 'None'})
                        </div>
                      </div>
                      <div className="p-3 rounded-lg border border-slate-200 dark:border-slate-800">
                        <div className="text-[11px] text-slate-500">Diameter Delta</div>
                        <div className="text-base font-bold font-mono tabular-nums text-[#173D5A] dark:text-white mt-0.5">
                          {d.diameterDeltaMm !== null
                            ? `${d.diameterDeltaMm > 0 ? '+' : ''}${d.diameterDeltaMm} mm (${d.growthPercent}%)`
                            : 'Baseline'}
                        </div>
                      </div>
                      <div className="p-3 rounded-lg border border-slate-200 dark:border-slate-800">
                        <div className="text-[11px] text-slate-500">Documentation Priority</div>
                        <div
                          className={`text-xs font-bold font-mono mt-1 ${
                            d.documentationTier === 'URGENT_SPECIALIST_BIOPSY_REVIEW'
                              ? 'text-[#DC5252]'
                              : d.documentationTier === 'CLOSE_DERMOSCOPY_FOLLOWUP'
                              ? 'text-[#E6A23C]'
                              : 'text-[#22A06B]'
                          }`}
                        >
                          {d.documentationTier}
                        </div>
                      </div>
                    </div>
                    <div className="p-3.5 rounded-lg bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 leading-relaxed">
                      {d.summaryAr}
                    </div>
                  </div>
                );
              })()}

              {/* OPHTHALMOLOGY & ORTHOPEDICS OUTPUT */}
              {result.workbenchType === 'OPHTHALMOLOGY_ORTHO_METRICS' && (() => {
                const o = result.analysis as OphthalmologyOrthoMetricsResult;
                return (
                  <div className="space-y-3">
                    <div className="grid grid-cols-3 gap-3">
                      <div className="p-3 rounded-lg border border-slate-200 dark:border-slate-800">
                        <div className="text-[11px] text-slate-500">IOP Status</div>
                        <div
                          className={`text-xs font-bold font-mono mt-1 ${
                            o.iopStatus === 'OCULAR_HYPERTENSION_ALERT'
                              ? 'text-[#DC5252]'
                              : 'text-[#22A06B]'
                          }`}
                        >
                          {o.iopStatus} (Δ {o.iopAsymmetryMmHg} mmHg)
                        </div>
                      </div>
                      <div className="p-3 rounded-lg border border-slate-200 dark:border-slate-800">
                        <div className="text-[11px] text-slate-500">Optic Cup-to-Disc</div>
                        <div
                          className={`text-xs font-bold font-mono mt-1 ${
                            o.cupToDiscAlert ? 'text-[#E6A23C]' : 'text-[#22A06B]'
                          }`}
                        >
                          {o.cupToDiscAlert ? 'SPECIALIST_REVIEW_ALERT' : 'WITHIN_BASELINE'}
                        </div>
                      </div>
                      <div className="p-3 rounded-lg border border-slate-200 dark:border-slate-800">
                        <div className="text-[11px] text-slate-500">Joint ROM Recovery</div>
                        <div className="text-base font-bold font-mono tabular-nums text-[#173D5A] dark:text-[#4DB7BD] mt-0.5">
                          {o.romRecoveryPercent}%
                          {o.romGainDeg !== null
                            ? ` (${o.romGainDeg > 0 ? '+' : ''}${o.romGainDeg}°)`
                            : ''}
                        </div>
                      </div>
                    </div>
                    <div className="space-y-1.5">
                      {o.summaryNotesAr.map((note, idx) => (
                        <div
                          key={idx}
                          className="p-3 rounded-lg bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800"
                        >
                          {note}
                        </div>
                      ))}
                    </div>
                  </div>
                );
              })()}

              {/* Optional AI Draft Result Block */}
              {result.aiDraft && (
                <div className="p-3.5 rounded-lg bg-slate-50 dark:bg-slate-950 border border-[#4DB7BD] space-y-1.5">
                  <div className="font-bold text-[#173D5A] dark:text-[#4DB7BD]">
                    {isAr
                      ? 'مسودة توصية HAKEEM AI المضافة إلى طابور اعتماد الطبيب (AI_SUGGESTION_PENDING):'
                      : 'HAKEEM AI Clinical Draft Queued for Physician Review:'}
                  </div>
                  <p className="text-slate-800 dark:text-slate-200 whitespace-pre-line leading-relaxed">
                    {result.aiDraft.summaryText}
                  </p>
                </div>
              )}

              {/* Mandatory Clinical Governance Disclaimer */}
              <div className="p-3 rounded-lg bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 flex items-start gap-2 text-[11px] text-slate-500 dark:text-slate-400">
                <ShieldAlert className="w-4 h-4 text-[#173D5A] dark:text-[#4DB7BD] shrink-0 mt-0.5" />
                <span>
                  {String(
                    result.analysis.governanceDisclaimerAr ??
                      'مخرجات مساعدة استرشادية خاضعة للمراجعة والتوقيع الطبي البشري ولا تُعد قراراً علاجياً مستقلاً.',
                  )}
                </span>
              </div>
            </div>
          )}
        </section>
      </div>
    </div>
  );
}
