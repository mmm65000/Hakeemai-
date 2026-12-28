import React, { useEffect, useMemo, useState } from 'react';
import {
  CheckCircle2,
  ClipboardCheck,
  CreditCard,
  FileCheck2,
  Plus,
  Printer,
  RefreshCw,
  Save,
  ShieldAlert,
  Trash2,
} from 'lucide-react';
import { apiFetch } from '../lib/firebase';
import type { AppLanguage } from '../types/hakeem';
import {
  DENTAL_SURFACES,
  FDI_LOWER_LEFT_QUADRANT,
  FDI_LOWER_RIGHT_QUADRANT,
  FDI_UPPER_LEFT_QUADRANT,
  FDI_UPPER_RIGHT_QUADRANT,
  ORTHODONTIC_NON_CLINICAL_DISCLAIMER_AR,
  ORTHODONTIC_NON_CLINICAL_DISCLAIMER_EN,
  getToothAnatomicalLabel,
  type DentalConditionCode,
  type DentalChartSummaryMetrics,
  type DentalPlanSummaryMetrics,
  type DentalSurfaceCode,
} from '../utils/dentalAndTimelineLogic';
import { formatMoney } from '../utils/exportHelpers';

interface PatientOption {
  id: number;
  fullName: string;
  mrn: string;
}

interface DoctorOption {
  id: number;
  fullName: string;
  qualification: string;
}

interface ToothConditionRow {
  id: number;
  toothNumber: string;
  conditionCode: DentalConditionCode;
  surfacesJson: string[];
  periodontalPocketMm: string | null;
  mobilityGrade: number;
  shadeCode: string | null;
  clinicalNotes: string | null;
  updatedAt: string;
}

interface PatientConsentRow {
  id: number;
  patientId: number;
  consentType: string;
  consentTitle: string;
  consentStatement: string;
  grantedByName: string;
  isGranted: boolean;
  grantedAt: string;
}

interface DentalPlanPhaseRow {
  phaseOrder: number;
  phaseTitle: string;
  toothNumber: string;
  procedureCode: string;
  procedureName: string;
  estimatedFee: number;
  status: 'PLANNED' | 'IN_PROGRESS' | 'COMPLETED';
  notes?: string;
}

interface OrthodonticStageRow {
  stageNumber: number;
  stageTitleAr: string;
  stageTitleEn: string;
  durationWeeks: number;
  targetTeeth: string[];
  expectedVisualMilestoneAr: string;
  expectedVisualMilestoneEn: string;
}

interface DentalTreatmentPlanRow {
  id: number;
  patientId: number;
  patientName: string;
  patientMrn: string;
  doctorId: number;
  doctorName: string;
  consentId: number | null;
  consentTitle: string | null;
  planTitle: string;
  clinicalDiagnosis: string;
  phasesJson: DentalPlanPhaseRow[];
  orthodonticStagesJson: OrthodonticStageRow[];
  totalEstimatedCost: string;
  currency: string;
  status: string;
  clinicalDisclaimer: string;
  linkedInvoiceId?: number | null;
  linkedInvoiceNumber?: string | null;
  linkedInvoiceStatus?: string | null;
  metrics: DentalPlanSummaryMetrics;
  createdAt: string;
}

interface DentalChartAndPlannerProps {
  language: AppLanguage;
  canWriteEmr: boolean;
  initialPatientId?: number;
  onRequestPrint: (title: string, lines: string[]) => void;
  onNotify: (msg: string, type?: 'success' | 'error') => void;
}

const CONDITION_META: Record<
  DentalConditionCode,
  {
    shortTag: string;
    labelAr: string;
    labelEn: string;
    boxClass: string;
  }
> = {
  SOUND: {
    shortTag: '—',
    labelAr: 'سليم (Sound)',
    labelEn: 'Sound',
    boxClass:
      'bg-white dark:bg-slate-900 text-slate-800 dark:text-slate-200 border-slate-200 dark:border-slate-700',
  },
  CARIES: {
    shortTag: 'CAR',
    labelAr: 'تسوس نشط (Caries)',
    labelEn: 'Active Caries',
    boxClass:
      'bg-red-50 dark:bg-red-950/40 text-red-800 dark:text-red-300 border-red-300 dark:border-red-800',
  },
  FILLED: {
    shortTag: 'FIL',
    labelAr: 'حشوة ترميمية (Filled)',
    labelEn: 'Restored / Filled',
    boxClass:
      'bg-sky-50 dark:bg-sky-950/40 text-sky-900 dark:text-sky-300 border-sky-300 dark:border-sky-800',
  },
  CROWN_VENEER: {
    shortTag: 'VEN',
    labelAr: 'تاج / قشرة خزفية (Crown/Veneer)',
    labelEn: 'Crown / Veneer',
    boxClass:
      'bg-teal-50 dark:bg-teal-950/40 text-teal-900 dark:text-teal-300 border-teal-300 dark:border-teal-800',
  },
  ENDODONTIC_RCT: {
    shortTag: 'RCT',
    labelAr: 'علاج عصب (Endodontic RCT)',
    labelEn: 'Endodontic RCT',
    boxClass:
      'bg-amber-50 dark:bg-amber-950/40 text-amber-900 dark:text-amber-300 border-amber-300 dark:border-amber-800',
  },
  IMPLANT: {
    shortTag: 'IMP',
    labelAr: 'زرعة سنية (Implant)',
    labelEn: 'Dental Implant',
    boxClass:
      'bg-emerald-50 dark:bg-emerald-950/40 text-emerald-900 dark:text-emerald-300 border-emerald-300 dark:border-emerald-800',
  },
  MISSING: {
    shortTag: 'MIS',
    labelAr: 'مفقود (Missing)',
    labelEn: 'Missing Tooth',
    boxClass:
      'bg-slate-100 dark:bg-slate-800/80 text-slate-400 dark:text-slate-500 border-dashed border-slate-300 dark:border-slate-700',
  },
  EXTRACTION_PLANNED: {
    shortTag: 'EXT',
    labelAr: 'مخطط للخلع (Extraction Planned)',
    labelEn: 'Extraction Planned',
    boxClass:
      'bg-rose-50 dark:bg-rose-950/40 text-rose-900 dark:text-rose-300 border-rose-300 dark:border-rose-800',
  },
  ORTHODONTIC_TARGET: {
    shortTag: 'ORT',
    labelAr: 'مستهدف تقويمياً / فراغ (Ortho/Diastema)',
    labelEn: 'Orthodontic / Diastema Target',
    boxClass:
      'bg-indigo-50 dark:bg-indigo-950/40 text-indigo-900 dark:text-indigo-300 border-indigo-300 dark:border-indigo-800',
  },
};

export function DentalChartAndPlanner({
  language,
  canWriteEmr,
  initialPatientId,
  onRequestPrint,
  onNotify,
}: DentalChartAndPlannerProps) {
  const isAr = language === 'ar';

  const [patients, setPatients] = useState<PatientOption[]>([]);
  const [doctors, setDoctors] = useState<DoctorOption[]>([]);
  const [selectedPatientId, setSelectedPatientId] = useState<number>(initialPatientId ?? 0);
  const [selectedDoctorId, setSelectedDoctorId] = useState<number>(0);

  const [conditions, setConditions] = useState<ToothConditionRow[]>([]);
  const [summary, setSummary] = useState<DentalChartSummaryMetrics>({
    totalPermanentTeeth: 32,
    soundCount: 32,
    decayedCount: 0,
    missingCount: 0,
    filledOrRestoredCount: 0,
    orthodonticTargetCount: 0,
    dmftIndex: 0,
  });
  const [consents, setConsents] = useState<PatientConsentRow[]>([]);
  const [plans, setPlans] = useState<DentalTreatmentPlanRow[]>([]);
  const [loading, setLoading] = useState<boolean>(true);

  // Selected FDI Tooth Inspector State
  const [activeTooth, setActiveTooth] = useState<string>('11');
  const [toothConditionDraft, setToothConditionDraft] = useState<DentalConditionCode>('SOUND');
  const [toothSurfacesDraft, setToothSurfacesDraft] = useState<DentalSurfaceCode[]>([]);
  const [toothPocketDraft, setToothPocketDraft] = useState<string>('2.0');
  const [toothMobilityDraft, setToothMobilityDraft] = useState<number>(0);
  const [toothShadeDraft, setToothShadeDraft] = useState<string>('A2');
  const [toothNotesDraft, setToothNotesDraft] = useState<string>('');
  const [savingTooth, setSavingTooth] = useState<boolean>(false);

  // Informed Consent Form State
  const [showConsentForm, setShowConsentForm] = useState<boolean>(false);
  const [consentTitleDraft, setConsentTitleDraft] = useState<string>(
    'إقرار موافقة مستنيرة لخطة تجميل وترميم الأسنان والمحاكاة التوضيحية',
  );
  const [grantedByNameDraft, setGrantedByNameDraft] = useState<string>('');
  const [savingConsent, setSavingConsent] = useState<boolean>(false);

  // New Dental Treatment Plan Form State
  const [showPlanForm, setShowPlanForm] = useState<boolean>(false);
  const [planTitleDraft, setPlanTitleDraft] = useState<string>('');
  const [planDiagnosisDraft, setPlanDiagnosisDraft] = useState<string>('');
  const [planConsentIdDraft, setPlanConsentIdDraft] = useState<number>(0);
  const [includeOrthoRoadmap, setIncludeOrthoRoadmap] = useState<boolean>(true);
  const [orthoDiscrepancyMm, setOrthoDiscrepancyMm] = useState<number>(1.2);
  const [planPhasesDraft, setPlanPhasesDraft] = useState<
    Array<{
      toothNumber: string;
      procedureCode: string;
      procedureName: string;
      estimatedFee: string;
    }>
  >([
    {
      toothNumber: '13-23',
      procedureCode: 'D2962',
      procedureName: 'تحضير وتركيب قشور خزفية تجميلية محافظة',
      estimatedFee: '12000',
    },
  ]);
  const [savingPlan, setSavingPlan] = useState<boolean>(false);

  const conditionByTooth = useMemo(() => {
    const map = new Map<string, ToothConditionRow>();
    for (const c of conditions) {
      map.set(c.toothNumber, c);
    }
    return map;
  }, [conditions]);

  const syncInspectorForTooth = (toothCode: string, list: ToothConditionRow[]) => {
    const found = list.find((c) => c.toothNumber === toothCode);
    if (found) {
      setToothConditionDraft(found.conditionCode);
      setToothSurfacesDraft((found.surfacesJson ?? []) as DentalSurfaceCode[]);
      setToothPocketDraft(found.periodontalPocketMm ?? '2.0');
      setToothMobilityDraft(found.mobilityGrade ?? 0);
      setToothShadeDraft(found.shadeCode ?? 'A2');
      setToothNotesDraft(found.clinicalNotes ?? '');
    } else {
      setToothConditionDraft('SOUND');
      setToothSurfacesDraft([]);
      setToothPocketDraft('2.0');
      setToothMobilityDraft(0);
      setToothShadeDraft('A2');
      setToothNotesDraft('');
    }
  };

  const loadPatientDentalData = async (patientId: number) => {
    if (!patientId) return;
    try {
      const [chartRes, consentsRes, plansRes] = await Promise.all([
        apiFetch<{
          conditions: ToothConditionRow[];
          summary: DentalChartSummaryMetrics;
        }>(`/api/dental/chart/${patientId}`),
        apiFetch<{ consents: PatientConsentRow[] }>(`/api/consents?patientId=${patientId}`),
        apiFetch<{ plans: DentalTreatmentPlanRow[] }>(
          `/api/dental/treatment-plans?patientId=${patientId}`,
        ),
      ]);

      const conds = chartRes.conditions ?? [];
      setConditions(conds);
      setSummary(chartRes.summary);
      setConsents(consentsRes.consents ?? []);
      setPlans(plansRes.plans ?? []);
      if (consentsRes.consents?.[0]) {
        setPlanConsentIdDraft(consentsRes.consents[0].id);
      } else {
        setPlanConsentIdDraft(0);
      }
      syncInspectorForTooth(activeTooth, conds);
    } catch (err) {
      onNotify(
        err instanceof Error ? err.message : 'تعذر تحميل مخطط الأسنان وخطط العلاج.',
        'error',
      );
    }
  };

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

      const defaultDentist =
        docList.find((d) => d.qualification.includes('أسنان')) ?? docList[0];
      if (defaultDentist && selectedDoctorId === 0) {
        setSelectedDoctorId(defaultDentist.id);
      }

      const fatmaPat = patList.find((p) => p.fullName.includes('فاطمة'));
      const resolvedPatientId =
        initialPatientId && patList.some((p) => p.id === initialPatientId)
          ? initialPatientId
          : fatmaPat?.id ?? patList[0]?.id ?? 0;

      setSelectedPatientId(resolvedPatientId);
      const chosenPat = patList.find((p) => p.id === resolvedPatientId);
      if (chosenPat) {
        setGrantedByNameDraft(chosenPat.fullName);
      }
      if (resolvedPatientId > 0) {
        await loadPatientDentalData(resolvedPatientId);
      }
    } catch (err) {
      onNotify(
        err instanceof Error ? err.message : 'تعذر تهيئة وحدة مخطط الأسنان التفاعلي.',
        'error',
      );
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void loadDirectory();
  }, []);

  const handleSelectPatient = async (nextId: number) => {
    setSelectedPatientId(nextId);
    const chosen = patients.find((p) => p.id === nextId);
    if (chosen) {
      setGrantedByNameDraft(chosen.fullName);
    }
    if (nextId > 0) {
      await loadPatientDentalData(nextId);
    }
  };

  const handleSelectTooth = (toothCode: string) => {
    setActiveTooth(toothCode);
    syncInspectorForTooth(toothCode, conditions);
  };

  const toggleSurface = (surf: DentalSurfaceCode) => {
    setToothSurfacesDraft((prev) =>
      prev.includes(surf) ? prev.filter((s) => s !== surf) : [...prev, surf],
    );
  };

  const handleSaveToothCondition = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedPatientId) return;
    setSavingTooth(true);
    try {
      const pocketVal = Number(toothPocketDraft);
      await apiFetch(`/api/dental/chart/${selectedPatientId}/tooth`, {
        method: 'PUT',
        body: JSON.stringify({
          toothNumber: activeTooth,
          conditionCode: toothConditionDraft,
          surfaces: toothSurfacesDraft,
          periodontalPocketMm: Number.isFinite(pocketVal) ? pocketVal : null,
          mobilityGrade: toothMobilityDraft,
          shadeCode: toothShadeDraft.trim() || null,
          clinicalNotes: toothNotesDraft.trim() || null,
          doctorId: selectedDoctorId || null,
        }),
      });
      onNotify(
        isAr
          ? `تم تحديث وتوثيق حالة السن (${activeTooth}) في مخطط FDI بنجاح.`
          : `Updated tooth ${activeTooth} clinical status.`,
      );
      await loadPatientDentalData(selectedPatientId);
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'تعذر حفظ حالة السن.', 'error');
    } finally {
      setSavingTooth(false);
    }
  };

  const handleCreateConsent = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedPatientId || !grantedByNameDraft.trim()) return;
    setSavingConsent(true);
    try {
      await apiFetch('/api/consents', {
        method: 'POST',
        body: JSON.stringify({
          patientId: selectedPatientId,
          consentType: 'DENTAL_TREATMENT_PLAN',
          consentTitle: consentTitleDraft.trim(),
          consentStatement:
            'أقر بالاطلاع على خطة العلاج السني المرحلية والتكلفة التقديرية، وأدرك أن المحاكاة البصرية ومراحل الاصطفاف التقويمي هي وسائل توضيحية وليست ضماناً لنتيجة سريرية مطابقة.',
          grantedByName: grantedByNameDraft.trim(),
          isGranted: true,
        }),
      });
      setShowConsentForm(false);
      onNotify(
        isAr
          ? 'تم توثيق إقرار الموافقة المستنيرة للمريض بنجاح.'
          : 'Recorded patient informed consent.',
      );
      await loadPatientDentalData(selectedPatientId);
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'تعذر حفظ الموافقة المستنيرة.', 'error');
    } finally {
      setSavingConsent(false);
    }
  };

  const handleCreateDentalPlan = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedPatientId || !selectedDoctorId || !planTitleDraft.trim() || !planDiagnosisDraft.trim()) {
      onNotify(
        isAr ? 'يرجى استكمال عنوان الخطة والتشخيص السريري والطبيب المعالج.' : 'Complete plan fields.',
        'error',
      );
      return;
    }

    setSavingPlan(true);
    try {
      const orthoTargets = conditions
        .filter((c) => c.conditionCode === 'ORTHODONTIC_TARGET' || c.conditionCode === 'CROWN_VENEER')
        .map((c) => c.toothNumber);

      await apiFetch('/api/dental/treatment-plans', {
        method: 'POST',
        body: JSON.stringify({
          patientId: selectedPatientId,
          doctorId: selectedDoctorId,
          consentId: planConsentIdDraft || null,
          planTitle: planTitleDraft.trim(),
          clinicalDiagnosis: planDiagnosisDraft.trim(),
          phases: planPhasesDraft.map((ph, idx) => ({
            phaseOrder: idx + 1,
            phaseTitle: `${isAr ? 'المرحلة' : 'Phase'} ${idx + 1}`,
            toothNumber: ph.toothNumber.trim() || '11',
            procedureCode: ph.procedureCode.trim() || 'D0000',
            procedureName: ph.procedureName.trim(),
            estimatedFee: Math.max(0, Number(ph.estimatedFee) || 0),
            status: 'PLANNED',
          })),
          includeOrthodonticRoadmap: includeOrthoRoadmap,
          orthodonticTargetTeeth:
            orthoTargets.length > 0 ? orthoTargets : ['13', '12', '11', '21', '22', '23'],
          discrepancyMm: orthoDiscrepancyMm,
        }),
      });

      setShowPlanForm(false);
      setPlanTitleDraft('');
      setPlanDiagnosisDraft('');
      onNotify(
        isAr
          ? 'تم إنشاء خطة علاج الأسنان المرحلية وحساب التكلفة التقديرية بنجاح.'
          : 'Created phased dental treatment plan.',
      );
      await loadPatientDentalData(selectedPatientId);
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'تعذر إنشاء خطة العلاج.', 'error');
    } finally {
      setSavingPlan(false);
    }
  };

  const handleUpdatePhaseStatus = async (
    planId: number,
    phaseOrder: number,
    status: 'PLANNED' | 'IN_PROGRESS' | 'COMPLETED',
  ) => {
    try {
      await apiFetch(`/api/dental/treatment-plans/${planId}/phase-status`, {
        method: 'PATCH',
        body: JSON.stringify({ phaseOrder, status }),
      });
      await loadPatientDentalData(selectedPatientId);
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'تعذر تحديث حالة المرحلة.', 'error');
    }
  };

  const [creatingInvoicePlanId, setCreatingInvoicePlanId] = useState<number | null>(null);

  const handleApprovePlan = async (planId: number) => {
    try {
      await apiFetch(`/api/dental/treatment-plans/${planId}/approve`, {
        method: 'POST',
        body: JSON.stringify({}),
      });
      onNotify(
        isAr
          ? 'تم اعتماد خطة علاج الأسنان بتوقيع الطبيب وحفظها في سجل الاعتمادات.'
          : 'Dental treatment plan approved by doctor.',
      );
      await loadPatientDentalData(selectedPatientId);
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'تعذر اعتماد الخطة.', 'error');
    }
  };

  const handleCreatePlanInvoice = async (planId: number) => {
    setCreatingInvoicePlanId(planId);
    try {
      const res = await apiFetch<{
        alreadyExists: boolean;
        invoice: { id: number; invoiceNumber: string; totalAmount: string; currency: string };
      }>(`/api/dental/treatment-plans/${planId}/create-invoice`, {
        method: 'POST',
        body: JSON.stringify({}),
      });
      onNotify(
        res.alreadyExists
          ? isAr
            ? `توجد فاتورة مالية مرتبطة مسبقاً بهذه الخطة (${res.invoice.invoiceNumber}) دون تكرار.`
            : `Plan is already linked to invoice ${res.invoice.invoiceNumber}.`
          : isAr
          ? `تم إصدار فاتورة مالية مفصلة للخطة برقم (${res.invoice.invoiceNumber}) وترحيلها لقسم المحاسبة.`
          : `Generated itemized clinic invoice (${res.invoice.invoiceNumber}) in Accounting.`,
      );
      await loadPatientDentalData(selectedPatientId);
    } catch (err) {
      onNotify(
        err instanceof Error ? err.message : 'تعذر إصدار الفاتورة المالية لخطة العلاج.',
        'error',
      );
    } finally {
      setCreatingInvoicePlanId(null);
    }
  };

  const renderToothButton = (tooth: string) => {
    const row = conditionByTooth.get(tooth);
    const code: DentalConditionCode = row?.conditionCode ?? 'SOUND';
    const meta = CONDITION_META[code] ?? CONDITION_META.SOUND;
    const isSelected = activeTooth === tooth;

    return (
      <button
        key={tooth}
        type="button"
        onClick={() => handleSelectTooth(tooth)}
        aria-pressed={isSelected}
        aria-label={`${getToothAnatomicalLabel(tooth, isAr ? 'ar' : 'en')} — ${
          isAr ? meta.labelAr : meta.labelEn
        }`}
        className={`h-14 rounded-lg border p-1 flex flex-col items-center justify-between transition-colors ${
          meta.boxClass
        } ${
          isSelected
            ? 'ring-2 ring-[#173D5A] dark:ring-[#4DB7BD]'
            : 'hover:border-[#4DB7BD]'
        }`}
      >
        <span className="text-[11px] font-mono tabular-nums font-bold">{tooth}</span>
        <span className="text-[10px] font-mono font-semibold tracking-tight">{meta.shortTag}</span>
        <span className="text-[9px] font-mono text-slate-500 dark:text-slate-400 truncate max-w-full">
          {row?.surfacesJson && row.surfacesJson.length > 0 ? row.surfacesJson.join('') : '·'}
        </span>
      </button>
    );
  };

  if (loading) {
    return (
      <div className="p-8 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 text-center text-xs text-slate-500">
        {isAr
          ? 'جاري تحميل مخطط الأسنان الدائمة (32 سناً — FDI) وخطط العلاج المرحلية...'
          : 'Loading 32-Tooth FDI Odontogram & Dental Treatment Planner...'}
      </div>
    );
  }

  return (
    <div className="space-y-6">
      {/* Patient & Doctor Selector + DMFT Summary Strip */}
      <section className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5 space-y-4">
        <div className="flex flex-wrap items-end justify-between gap-4">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 flex-1 min-w-[260px]">
            <div>
              <label
                htmlFor="fdi-patient-select"
                className="block text-xs font-semibold text-slate-700 dark:text-slate-200 mb-1"
              >
                {isAr ? 'ملف المريض' : 'Patient Record'}
              </label>
              <select
                id="fdi-patient-select"
                value={selectedPatientId}
                onChange={(e) => void handleSelectPatient(Number(e.target.value))}
                className="w-full h-10 px-3 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-xs text-slate-900 dark:text-slate-100"
              >
                {patients.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.fullName} · {p.mrn}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label
                htmlFor="fdi-doctor-select"
                className="block text-xs font-semibold text-slate-700 dark:text-slate-200 mb-1"
              >
                {isAr ? 'طبيب الأسنان المعالج' : 'Treating Dentist'}
              </label>
              <select
                id="fdi-doctor-select"
                value={selectedDoctorId}
                onChange={(e) => setSelectedDoctorId(Number(e.target.value))}
                className="w-full h-10 px-3 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-xs text-slate-900 dark:text-slate-100"
              >
                {doctors.map((d) => (
                  <option key={d.id} value={d.id}>
                    {d.fullName}
                  </option>
                ))}
              </select>
            </div>
          </div>

          <button
            type="button"
            onClick={() => void loadPatientDentalData(selectedPatientId)}
            className="h-10 px-3.5 rounded-lg border border-slate-200 dark:border-slate-700 text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 inline-flex items-center gap-1.5 whitespace-nowrap"
          >
            <RefreshCw className="w-3.5 h-3.5" />
            <span>{isAr ? 'تحديث المخطط' : 'Refresh Chart'}</span>
          </button>
        </div>

        {/* DMFT & Clinical Counts Strip */}
        <div className="grid grid-cols-2 sm:grid-cols-6 gap-4 pt-4 border-t border-slate-200 dark:border-slate-800 text-xs">
          <div>
            <div className="text-slate-500 dark:text-slate-400">
              {isAr ? 'مؤشر DMFT القياسي' : 'DMFT Index'}
            </div>
            <div className="text-lg font-bold font-mono tabular-nums text-[#173D5A] dark:text-white mt-0.5">
              {summary.dmftIndex}
            </div>
          </div>
          <div>
            <div className="text-slate-500 dark:text-slate-400">
              {isAr ? 'أسنان سليمة' : 'Sound Teeth'}
            </div>
            <div className="text-lg font-bold font-mono tabular-nums text-[#22A06B] mt-0.5">
              {summary.soundCount}
            </div>
          </div>
          <div>
            <div className="text-slate-500 dark:text-slate-400">
              {isAr ? 'تسوس / للخلع' : 'Decayed / Ext'}
            </div>
            <div className="text-lg font-bold font-mono tabular-nums text-[#DC5252] mt-0.5">
              {summary.decayedCount}
            </div>
          </div>
          <div>
            <div className="text-slate-500 dark:text-slate-400">
              {isAr ? 'ترميمات وفينير' : 'Restored / Veneer'}
            </div>
            <div className="text-lg font-bold font-mono tabular-nums text-sky-700 dark:text-sky-300 mt-0.5">
              {summary.filledOrRestoredCount}
            </div>
          </div>
          <div>
            <div className="text-slate-500 dark:text-slate-400">
              {isAr ? 'مستهدف تقويمياً' : 'Ortho Targets'}
            </div>
            <div className="text-lg font-bold font-mono tabular-nums text-indigo-700 dark:text-indigo-300 mt-0.5">
              {summary.orthodonticTargetCount}
            </div>
          </div>
          <div>
            <div className="text-slate-500 dark:text-slate-400">
              {isAr ? 'مفقود' : 'Missing'}
            </div>
            <div className="text-lg font-bold font-mono tabular-nums text-slate-600 dark:text-slate-400 mt-0.5">
              {summary.missingCount}
            </div>
          </div>
        </div>
      </section>

      {/* Main 12-Col Odontogram + Tooth Inspector */}
      <div className="grid grid-cols-1 xl:grid-cols-12 gap-6 items-start">
        {/* 32-Tooth FDI Odontogram (8 cols) */}
        <section className="xl:col-span-8 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5 space-y-5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h3 className="text-base font-bold text-[#173D5A] dark:text-white">
                {isAr
                  ? 'مخطط الأسنان التفاعلي الكامل (32 سناً — نظام FDI الدولي)'
                  : 'Interactive 32-Tooth FDI Odontogram'}
              </h3>
              <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                {isAr
                  ? 'انقر على أي سن لعرض أو تحديث التشخيص السريري والأسطح المصابة (M · O · D · B · L) وعمق الجيب اللثوي'
                  : 'Click any tooth to inspect or update its clinical diagnosis, surfaces, and periodontal pocket'}
              </p>
            </div>
          </div>

          {/* Upper Arch (Maxilla: Q1 18..11 | Q2 21..28) */}
          <div className="space-y-3" dir="ltr">
            <div className="flex items-center justify-between text-[11px] font-semibold text-slate-500 dark:text-slate-400">
              <span>Q1 · Upper Right (18–11)</span>
              <span>MAXILLARY ARCH · القوس العلوي</span>
              <span>Q2 · Upper Left (21–28)</span>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div className="grid grid-cols-8 gap-1">
                {FDI_UPPER_RIGHT_QUADRANT.map((t) => renderToothButton(t))}
              </div>
              <div className="grid grid-cols-8 gap-1">
                {FDI_UPPER_LEFT_QUADRANT.map((t) => renderToothButton(t))}
              </div>
            </div>

            <div className="border-t border-dashed border-slate-200 dark:border-slate-800 my-2" />

            {/* Lower Arch (Mandible: Q4 48..41 | Q3 31..38) */}
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div className="grid grid-cols-8 gap-1">
                {FDI_LOWER_RIGHT_QUADRANT.map((t) => renderToothButton(t))}
              </div>
              <div className="grid grid-cols-8 gap-1">
                {FDI_LOWER_LEFT_QUADRANT.map((t) => renderToothButton(t))}
              </div>
            </div>

            <div className="flex items-center justify-between text-[11px] font-semibold text-slate-500 dark:text-slate-400">
              <span>Q4 · Lower Right (48–41)</span>
              <span>MANDIBULAR ARCH · القوس السفلي</span>
              <span>Q3 · Lower Left (31–38)</span>
            </div>
          </div>

          {/* Quiet Text Legend (No pill sandwich) */}
          <div className="pt-3 border-t border-slate-100 dark:border-slate-800 text-[11px] text-slate-500 dark:text-slate-400 leading-relaxed">
            <span className="font-semibold text-slate-700 dark:text-slate-300">
              {isAr ? 'دليل الرموز السريرية: ' : 'Clinical Legend: '}
            </span>
            <span>CAR = {isAr ? 'تسوس نشط' : 'Caries'}</span>
            <span className="mx-1.5">·</span>
            <span>FIL = {isAr ? 'حشوة ترميمية' : 'Filled'}</span>
            <span className="mx-1.5">·</span>
            <span>VEN = {isAr ? 'تاج / فينير' : 'Crown/Veneer'}</span>
            <span className="mx-1.5">·</span>
            <span>RCT = {isAr ? 'علاج عصب' : 'Endo RCT'}</span>
            <span className="mx-1.5">·</span>
            <span>IMP = {isAr ? 'زرعة' : 'Implant'}</span>
            <span className="mx-1.5">·</span>
            <span>ORT = {isAr ? 'مستهدف تقويمياً / فراغ' : 'Ortho Target'}</span>
            <span className="mx-1.5">·</span>
            <span>MIS = {isAr ? 'مفقود' : 'Missing'}</span>
          </div>
        </section>

        {/* Selected Tooth Clinical Inspector (4 cols) */}
        <section className="xl:col-span-4 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5 space-y-4">
          <div className="border-b border-slate-200 dark:border-slate-800 pb-3">
            <div className="text-xs font-mono tabular-nums text-[#4DB7BD] font-semibold">
              FDI #{activeTooth}
            </div>
            <h3 className="text-base font-bold text-[#173D5A] dark:text-white mt-0.5">
              {getToothAnatomicalLabel(activeTooth, isAr ? 'ar' : 'en')}
            </h3>
          </div>

          <form onSubmit={handleSaveToothCondition} className="space-y-3.5 text-xs">
            <div>
              <label htmlFor="tooth-condition-select" className="block font-semibold mb-1">
                {isAr ? 'الحالة السريرية للسن' : 'Tooth Clinical Status'}
              </label>
              <select
                id="tooth-condition-select"
                value={toothConditionDraft}
                onChange={(e) => setToothConditionDraft(e.target.value as DentalConditionCode)}
                disabled={!canWriteEmr}
                className="w-full h-10 px-3 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100"
              >
                {(Object.keys(CONDITION_META) as DentalConditionCode[]).map((code) => (
                  <option key={code} value={code}>
                    {isAr ? CONDITION_META[code].labelAr : CONDITION_META[code].labelEn}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <span className="block font-semibold mb-1.5">
                {isAr ? 'الأسطح السنية المتأثرة (Surfaces)' : 'Affected Surfaces'}
              </span>
              <div className="grid grid-cols-5 gap-1.5" dir="ltr">
                {DENTAL_SURFACES.map((surf) => {
                  const active = toothSurfacesDraft.includes(surf);
                  return (
                    <button
                      key={surf}
                      type="button"
                      disabled={!canWriteEmr}
                      onClick={() => toggleSurface(surf)}
                      aria-pressed={active}
                      className={`h-9 rounded-lg font-mono font-bold border transition-colors ${
                        active
                          ? 'bg-[#173D5A] text-white border-[#173D5A] dark:bg-[#4DB7BD] dark:text-slate-950'
                          : 'bg-slate-50 dark:bg-slate-950 text-slate-700 dark:text-slate-300 border-slate-200 dark:border-slate-700'
                      }`}
                    >
                      {surf}
                    </button>
                  );
                })}
              </div>
            </div>

            <div className="grid grid-cols-3 gap-2.5">
              <div>
                <label htmlFor="tooth-pocket-input" className="block font-semibold mb-1">
                  {isAr ? 'الجيب (مم)' : 'Pocket (mm)'}
                </label>
                <input
                  id="tooth-pocket-input"
                  type="number"
                  step="0.5"
                  min="0"
                  max="15"
                  value={toothPocketDraft}
                  onChange={(e) => setToothPocketDraft(e.target.value)}
                  disabled={!canWriteEmr}
                  className="w-full h-9 px-2.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 font-mono tabular-nums"
                />
              </div>

              <div>
                <label htmlFor="tooth-mobility-select" className="block font-semibold mb-1">
                  {isAr ? 'الحركة (0–3)' : 'Mobility'}
                </label>
                <select
                  id="tooth-mobility-select"
                  value={toothMobilityDraft}
                  onChange={(e) => setToothMobilityDraft(Number(e.target.value))}
                  disabled={!canWriteEmr}
                  className="w-full h-9 px-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 font-mono tabular-nums"
                >
                  <option value={0}>0</option>
                  <option value={1}>I</option>
                  <option value={2}>II</option>
                  <option value={3}>III</option>
                </select>
              </div>

              <div>
                <label htmlFor="tooth-shade-input" className="block font-semibold mb-1">
                  {isAr ? 'اللون VITA' : 'Shade'}
                </label>
                <input
                  id="tooth-shade-input"
                  type="text"
                  value={toothShadeDraft}
                  onChange={(e) => setToothShadeDraft(e.target.value)}
                  disabled={!canWriteEmr}
                  className="w-full h-9 px-2.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 font-mono"
                />
              </div>
            </div>

            <div>
              <label htmlFor="tooth-notes-input" className="block font-semibold mb-1">
                {isAr ? 'ملاحظات سريرية للسن' : 'Clinical Tooth Notes'}
              </label>
              <textarea
                id="tooth-notes-input"
                rows={2}
                value={toothNotesDraft}
                onChange={(e) => setToothNotesDraft(e.target.value)}
                disabled={!canWriteEmr}
                placeholder={
                  isAr
                    ? 'مثال: تسوس مينا سطحي أو فراغ وسطي 1.2 مم...'
                    : 'e.g. Superficial occlusal caries or diastema...'
                }
                className="w-full p-2.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
              />
            </div>

            {canWriteEmr && (
              <button
                type="submit"
                disabled={savingTooth}
                className="w-full h-10 px-4 rounded-lg bg-[#173D5A] hover:bg-[#102B40] text-white font-semibold inline-flex items-center justify-center gap-2 disabled:opacity-50"
              >
                <Save className="w-3.5 h-3.5 text-[#4DB7BD]" />
                <span>
                  {savingTooth
                    ? isAr
                      ? 'جاري الحفظ...'
                      : 'Saving...'
                    : isAr
                    ? `حفظ حالة السن (${activeTooth})`
                    : `Save Tooth #${activeTooth}`}
                </span>
              </button>
            )}
          </form>
        </section>
      </div>

      {/* Phased Dental Treatment Plans, Informed Consent & Orthodontic Illustrative Roadmap */}
      <section className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5 space-y-5">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-200 dark:border-slate-800 pb-4">
          <div>
            <h3 className="text-base font-bold text-[#173D5A] dark:text-white">
              {isAr
                ? 'خطط علاج الأسنان المرحلية، الموافقة المستنيرة، وخارطة الاصطفاف التقويمي التوضيحية'
                : 'Phased Dental Treatment Plans, Informed Consents & Orthodontic Roadmap'}
            </h3>
            <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
              {isAr
                ? `إقرارات الموافقة الموثقة للمريض: ${consents.length} · الخطط العلاجية المسجلة: ${plans.length}`
                : `Documented Patient Consents: ${consents.length} · Treatment Plans: ${plans.length}`}
            </p>
          </div>

          {canWriteEmr && (
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={() => setShowConsentForm((v) => !v)}
                className="h-9 px-3.5 rounded-lg border border-slate-300 dark:border-slate-700 text-xs font-semibold text-slate-800 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 inline-flex items-center gap-1.5 whitespace-nowrap"
              >
                <ClipboardCheck className="w-3.5 h-3.5 text-[#4DB7BD]" />
                <span>
                  {isAr ? 'تسجيل موافقة مستنيرة للمريض' : 'Record Informed Consent'}
                </span>
              </button>

              <button
                type="button"
                onClick={() => setShowPlanForm((v) => !v)}
                className="h-9 px-3.5 rounded-lg bg-[#173D5A] hover:bg-[#102B40] text-white text-xs font-semibold inline-flex items-center gap-1.5 whitespace-nowrap"
              >
                <Plus className="w-3.5 h-3.5 text-[#4DB7BD]" />
                <span>{isAr ? 'خطة علاج مرحلية جديدة' : 'New Treatment Plan'}</span>
              </button>
            </div>
          )}
        </div>

        {/* Collapsible Informed Consent Form */}
        {showConsentForm && canWriteEmr && (
          <form
            onSubmit={handleCreateConsent}
            className="p-4 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 space-y-3 text-xs"
          >
            <div className="font-bold text-[#173D5A] dark:text-white">
              {isAr
                ? 'توثيق إقرار موافقة مستنيرة (patient_consents)'
                : 'Document Patient Informed Consent'}
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="block font-semibold mb-1">
                  {isAr ? 'عنوان الإقرار' : 'Consent Title'}
                </label>
                <input
                  type="text"
                  required
                  value={consentTitleDraft}
                  onChange={(e) => setConsentTitleDraft(e.target.value)}
                  className="w-full h-9 px-3 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900"
                />
              </div>
              <div>
                <label className="block font-semibold mb-1">
                  {isAr ? 'اسم المقر بالموافقة (المريض أو الولي)' : 'Granted By Full Name'}
                </label>
                <input
                  type="text"
                  required
                  value={grantedByNameDraft}
                  onChange={(e) => setGrantedByNameDraft(e.target.value)}
                  className="w-full h-9 px-3 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900"
                />
              </div>
            </div>
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setShowConsentForm(false)}
                className="px-3 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700"
              >
                {isAr ? 'إلغاء' : 'Cancel'}
              </button>
              <button
                type="submit"
                disabled={savingConsent}
                className="px-4 py-1.5 rounded-lg bg-[#22A06B] text-white font-semibold"
              >
                {savingConsent
                  ? isAr
                    ? 'جاري التوثيق...'
                    : 'Saving...'
                  : isAr
                  ? 'حفظ وتوثيق الإقرار'
                  : 'Save Consent'}
              </button>
            </div>
          </form>
        )}

        {/* Collapsible New Phased Dental Plan Form */}
        {showPlanForm && canWriteEmr && (
          <form
            onSubmit={handleCreateDentalPlan}
            className="p-4 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 space-y-4 text-xs"
          >
            <div className="font-bold text-[#173D5A] dark:text-white">
              {isAr ? 'إنشاء خطة علاج أسنان مرحلية جديدة' : 'Create Phased Dental Treatment Plan'}
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <div>
                <label className="block font-semibold mb-1">
                  {isAr ? 'عنوان الخطة العلاجية' : 'Plan Title'}
                </label>
                <input
                  type="text"
                  required
                  value={planTitleDraft}
                  onChange={(e) => setPlanTitleDraft(e.target.value)}
                  placeholder={isAr ? 'مثال: خطة ترميم وتجميل القوس العلوي' : 'e.g. Maxillary Aesthetic Plan'}
                  className="w-full h-9 px-3 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900"
                />
              </div>
              <div>
                <label className="block font-semibold mb-1">
                  {isAr ? 'التشخيص السريري المعتمد' : 'Clinical Diagnosis'}
                </label>
                <input
                  type="text"
                  required
                  value={planDiagnosisDraft}
                  onChange={(e) => setPlanDiagnosisDraft(e.target.value)}
                  placeholder={isAr ? 'مثال: فراغ وسطي وتسوس إطباقي' : 'e.g. Midline diastema & caries'}
                  className="w-full h-9 px-3 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900"
                />
              </div>
              <div>
                <label className="block font-semibold mb-1">
                  {isAr ? 'ربط بإقرار موافقة المريض' : 'Linked Patient Consent'}
                </label>
                <select
                  value={planConsentIdDraft}
                  onChange={(e) => setPlanConsentIdDraft(Number(e.target.value))}
                  className="w-full h-9 px-3 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900"
                >
                  <option value={0}>{isAr ? '— بدون إقرار مربوط —' : '— None —'}</option>
                  {consents.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.consentTitle} ({c.grantedByName})
                    </option>
                  ))}
                </select>
              </div>
            </div>

            {/* Dynamic Phases List */}
            <div className="space-y-2">
              <div className="flex items-center justify-between">
                <span className="font-semibold">
                  {isAr ? 'مراحل وإجراءات الخطة (Phases)' : 'Treatment Phases'}
                </span>
                <button
                  type="button"
                  onClick={() =>
                    setPlanPhasesDraft((prev) => [
                      ...prev,
                      {
                        toothNumber: activeTooth,
                        procedureCode: 'D2391',
                        procedureName: '',
                        estimatedFee: '1500',
                      },
                    ])
                  }
                  className="px-2.5 py-1 rounded border border-slate-300 dark:border-slate-700 font-semibold inline-flex items-center gap-1"
                >
                  <Plus className="w-3 h-3" />
                  <span>{isAr ? 'إضافة مرحلة' : 'Add Phase'}</span>
                </button>
              </div>

              {planPhasesDraft.map((ph, idx) => (
                <div key={idx} className="grid grid-cols-1 sm:grid-cols-12 gap-2 items-center">
                  <input
                    type="text"
                    value={ph.toothNumber}
                    onChange={(e) =>
                      setPlanPhasesDraft((prev) =>
                        prev.map((item, i) =>
                          i === idx ? { ...item, toothNumber: e.target.value } : item,
                        ),
                      )
                    }
                    placeholder="FDI (11)"
                    className="sm:col-span-2 h-9 px-2.5 rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 font-mono"
                  />
                  <input
                    type="text"
                    value={ph.procedureCode}
                    onChange={(e) =>
                      setPlanPhasesDraft((prev) =>
                        prev.map((item, i) =>
                          i === idx ? { ...item, procedureCode: e.target.value } : item,
                        ),
                      )
                    }
                    placeholder="Code"
                    className="sm:col-span-2 h-9 px-2.5 rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 font-mono"
                  />
                  <input
                    type="text"
                    required
                    value={ph.procedureName}
                    onChange={(e) =>
                      setPlanPhasesDraft((prev) =>
                        prev.map((item, i) =>
                          i === idx ? { ...item, procedureName: e.target.value } : item,
                        ),
                      )
                    }
                    placeholder={isAr ? 'وصف الإجراء السريري...' : 'Procedure description...'}
                    className="sm:col-span-5 h-9 px-2.5 rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900"
                  />
                  <input
                    type="number"
                    min="0"
                    value={ph.estimatedFee}
                    onChange={(e) =>
                      setPlanPhasesDraft((prev) =>
                        prev.map((item, i) =>
                          i === idx ? { ...item, estimatedFee: e.target.value } : item,
                        ),
                      )
                    }
                    placeholder={isAr ? 'التكلفة' : 'Fee'}
                    className="sm:col-span-2 h-9 px-2.5 rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 font-mono tabular-nums"
                  />
                  {planPhasesDraft.length > 1 && (
                    <button
                      type="button"
                      onClick={() =>
                        setPlanPhasesDraft((prev) => prev.filter((_, i) => i !== idx))
                      }
                      aria-label={isAr ? 'حذف المرحلة' : 'Remove phase'}
                      className="sm:col-span-1 h-9 rounded border border-red-200 text-red-600 inline-flex items-center justify-center"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  )}
                </div>
              ))}
            </div>

            <div className="flex flex-wrap items-center justify-between gap-3 pt-2 border-t border-slate-200 dark:border-slate-800">
              <div className="flex flex-wrap items-center gap-4">
                <label className="inline-flex items-center gap-2 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={includeOrthoRoadmap}
                    onChange={(e) => setIncludeOrthoRoadmap(e.target.checked)}
                    className="w-4 h-4 rounded border-slate-300"
                  />
                  <span>
                    {isAr
                      ? 'تضمين خارطة مراحل الاصطفاف التقويمي التوضيحية (4 مراحل)'
                      : 'Include 4-Stage Illustrative Orthodontic Roadmap'}
                  </span>
                </label>

                {includeOrthoRoadmap && (
                  <label className="inline-flex items-center gap-1.5">
                    <span>{isAr ? 'الفراغ/التزاحم المقدر (مم):' : 'Discrepancy (mm):'}</span>
                    <input
                      type="number"
                      step="0.2"
                      min="0.5"
                      max="8"
                      value={orthoDiscrepancyMm}
                      onChange={(e) => setOrthoDiscrepancyMm(Number(e.target.value) || 1.2)}
                      className="w-16 h-8 px-2 rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 font-mono tabular-nums"
                    />
                  </label>
                )}
              </div>

              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => setShowPlanForm(false)}
                  className="px-3 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700"
                >
                  {isAr ? 'إلغاء' : 'Cancel'}
                </button>
                <button
                  type="submit"
                  disabled={savingPlan}
                  className="px-4 py-1.5 rounded-lg bg-[#173D5A] text-white font-semibold"
                >
                  {savingPlan
                    ? isAr
                      ? 'جاري الحفظ...'
                      : 'Saving...'
                    : isAr
                    ? 'حفظ الخطة العلاجية'
                    : 'Save Plan'}
                </button>
              </div>
            </div>
          </form>
        )}

        {/* Existing Dental Treatment Plans List */}
        {plans.length === 0 ? (
          <div className="p-8 text-center text-xs text-slate-500 border border-dashed border-slate-200 dark:border-slate-800 rounded-xl">
            {isAr
              ? 'لا توجد خطط علاج أسنان مسجلة لهذا المريض بعد. أنشئ خطة مرحلية جديدة أعلاه.'
              : 'No dental treatment plans recorded for this patient yet.'}
          </div>
        ) : (
          <div className="divide-y divide-slate-200 dark:divide-slate-800 space-y-6">
            {plans.map((plan) => {
              const isApproved =
                plan.status === 'DOCTOR_APPROVED' || plan.status === 'COMPLETED';
              return (
                <div key={plan.id} className="pt-5 first:pt-0 space-y-4 text-xs">
                  <div className="flex flex-wrap items-start justify-between gap-3">
                    <div className="space-y-1">
                      <div className="text-slate-500 dark:text-slate-400">
                        <span>{plan.doctorName}</span>
                        <span className="mx-1.5">·</span>
                        <span className="font-mono tabular-nums">
                          {isAr ? 'نسبة الإنجاز:' : 'Progress:'} {plan.metrics.completionPercent}% (
                          {plan.metrics.completedPhasesCount}/{plan.metrics.totalPhasesCount})
                        </span>
                        {plan.consentTitle && (
                          <>
                            <span className="mx-1.5">·</span>
                            <span className="text-[#22A06B]">
                              {isAr ? 'موافقة المريض موثقة' : 'Patient Consent Linked'}
                            </span>
                          </>
                        )}
                        {plan.linkedInvoiceNumber && (
                          <>
                            <span className="mx-1.5">·</span>
                            <span className="font-mono tabular-nums text-[#173D5A] dark:text-[#4DB7BD] font-semibold">
                              {isAr ? 'فاتورة مرتبطة:' : 'Invoice:'} {plan.linkedInvoiceNumber}
                            </span>
                          </>
                        )}
                      </div>
                      <h4 className="text-sm font-bold text-[#173D5A] dark:text-white">
                        {plan.planTitle}
                      </h4>
                      <p className="text-slate-600 dark:text-slate-300">{plan.clinicalDiagnosis}</p>
                    </div>

                    <div className="flex flex-wrap items-center gap-2">
                      <div className="text-end me-2">
                        <div className="text-[11px] text-slate-500">
                          {isAr ? 'إجمالي التكلفة التقديرية' : 'Estimated Total'}
                        </div>
                        <div className="text-base font-bold font-mono tabular-nums text-[#173D5A] dark:text-[#4DB7BD]">
                          {formatMoney(plan.metrics.totalEstimatedCost, plan.currency)}
                        </div>
                      </div>

                      <button
                        type="button"
                        onClick={() =>
                          onRequestPrint(plan.planTitle, [
                            `المريض: ${plan.patientName} (${plan.patientMrn}) · الطبيب المعالج: ${plan.doctorName}`,
                            `التشخيص السريري: ${plan.clinicalDiagnosis}`,
                            `حالة الاعتماد: ${plan.status} · الموافقة المستنيرة: ${
                              plan.consentTitle ?? 'غير مربوطة'
                            }${plan.linkedInvoiceNumber ? ` · الفاتورة: ${plan.linkedInvoiceNumber}` : ''}`,
                            ...plan.phasesJson.map(
                              (ph) =>
                                `المرحلة ${ph.phaseOrder} [FDI ${ph.toothNumber}] (${ph.procedureCode}): ${ph.procedureName} — ${ph.estimatedFee} ${plan.currency} [${ph.status}]`,
                            ),
                            `الإجمالي التقديري: ${plan.metrics.totalEstimatedCost} ${plan.currency}`,
                            `تنبيه سريري: ${plan.clinicalDisclaimer}`,
                          ])
                        }
                        className="h-9 px-3 rounded-lg border border-slate-200 dark:border-slate-700 font-medium inline-flex items-center gap-1.5 whitespace-nowrap"
                      >
                        <Printer className="w-3.5 h-3.5" />
                        <span>{isAr ? 'طباعة الخطة' : 'Print Plan'}</span>
                      </button>

                      {canWriteEmr && (
                        <button
                          type="button"
                          disabled={creatingInvoicePlanId === plan.id}
                          onClick={() => void handleCreatePlanInvoice(plan.id)}
                          className={`h-9 px-3 rounded-lg border font-semibold inline-flex items-center gap-1.5 whitespace-nowrap transition-colors ${
                            plan.linkedInvoiceNumber
                              ? 'border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 text-[#173D5A] dark:text-[#4DB7BD]'
                              : 'border-[#173D5A] dark:border-[#4DB7BD] bg-[#173D5A] text-white hover:bg-[#102B40]'
                          } disabled:opacity-50`}
                        >
                          <CreditCard className="w-3.5 h-3.5" />
                          <span>
                            {creatingInvoicePlanId === plan.id
                              ? isAr
                                ? 'جاري الفوترة...'
                                : 'Invoicing...'
                              : plan.linkedInvoiceNumber
                              ? isAr
                                ? `مُفوترة (${plan.linkedInvoiceNumber})`
                                : `Invoiced (${plan.linkedInvoiceNumber})`
                              : isAr
                              ? 'إصدار فاتورة مالية للخطة'
                              : 'Generate Clinic Invoice'}
                          </span>
                        </button>
                      )}

                      {isApproved ? (
                        <span className="text-[#22A06B] font-semibold inline-flex items-center gap-1 px-2">
                          <CheckCircle2 className="w-4 h-4" />
                          <span>{isAr ? 'معتمدة طبياً' : 'Doctor Approved'}</span>
                        </span>
                      ) : (
                        canWriteEmr && (
                          <button
                            type="button"
                            onClick={() => void handleApprovePlan(plan.id)}
                            className="h-9 px-3.5 rounded-lg bg-[#22A06B] hover:bg-emerald-700 text-white font-semibold inline-flex items-center gap-1.5 whitespace-nowrap"
                          >
                            <FileCheck2 className="w-3.5 h-3.5" />
                            <span>{isAr ? 'اعتماد الطبيب' : 'Approve Plan'}</span>
                          </button>
                        )
                      )}
                    </div>
                  </div>

                  {/* Phases Table */}
                  <div className="overflow-x-auto border border-slate-200 dark:border-slate-800 rounded-lg">
                    <table className="w-full text-start border-collapse">
                      <thead>
                        <tr className="bg-slate-50 dark:bg-slate-950 border-b border-slate-200 dark:border-slate-800 text-[11px] text-slate-500">
                          <th className="py-2.5 px-3 text-start">#</th>
                          <th className="py-2.5 px-3 text-start">FDI</th>
                          <th className="py-2.5 px-3 text-start">
                            {isAr ? 'المرحلة والإجراء العلاجي' : 'Phase & Procedure'}
                          </th>
                          <th className="py-2.5 px-3 text-end">
                            {isAr ? 'التكلفة التقديرية' : 'Est. Fee'}
                          </th>
                          <th className="py-2.5 px-3 text-end">
                            {isAr ? 'حالة التنفيذ' : 'Phase Status'}
                          </th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-200 dark:divide-slate-800">
                        {plan.phasesJson.map((ph) => (
                          <tr
                            key={ph.phaseOrder}
                            className="hover:bg-slate-50/70 dark:hover:bg-slate-800/40"
                          >
                            <td className="py-2.5 px-3 font-mono tabular-nums">
                              0{ph.phaseOrder}
                            </td>
                            <td className="py-2.5 px-3 font-mono tabular-nums font-semibold">
                              {ph.toothNumber}
                            </td>
                            <td className="py-2.5 px-3">
                              <div className="font-semibold text-slate-800 dark:text-slate-100">
                                {ph.procedureName}
                              </div>
                              <div className="text-[11px] text-slate-500">
                                {ph.phaseTitle} · {ph.procedureCode}
                              </div>
                            </td>
                            <td className="py-2.5 px-3 text-end font-mono tabular-nums font-semibold">
                              {formatMoney(ph.estimatedFee, plan.currency)}
                            </td>
                            <td className="py-2.5 px-3 text-end">
                              {canWriteEmr ? (
                                <select
                                  aria-label={`${ph.procedureName} status`}
                                  value={ph.status}
                                  onChange={(e) =>
                                    void handleUpdatePhaseStatus(
                                      plan.id,
                                      ph.phaseOrder,
                                      e.target.value as 'PLANNED' | 'IN_PROGRESS' | 'COMPLETED',
                                    )
                                  }
                                  className="h-8 px-2 rounded border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-[11px] font-semibold"
                                >
                                  <option value="PLANNED">
                                    {isAr ? 'مخطط (Planned)' : 'Planned'}
                                  </option>
                                  <option value="IN_PROGRESS">
                                    {isAr ? 'قيد التنفيذ' : 'In Progress'}
                                  </option>
                                  <option value="COMPLETED">
                                    {isAr ? 'مكتمل ✓' : 'Completed'}
                                  </option>
                                </select>
                              ) : (
                                <span className="font-mono">{ph.status}</span>
                              )}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>

                  {/* Orthodontic Illustrative 4-Stage Roadmap (When present) */}
                  {plan.orthodonticStagesJson && plan.orthodonticStagesJson.length > 0 && (
                    <div className="p-4 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 space-y-3">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div className="font-bold text-[#173D5A] dark:text-white">
                          {isAr
                            ? 'خارطة مراحل الاصطفاف التقويمي التوضيحية (Orthodontic Stage Timeline Preview)'
                            : 'Illustrative Orthodontic Stage Timeline Preview'}
                        </div>
                        <span className="font-mono tabular-nums text-[11px] text-slate-500">
                          {isAr ? 'إجمالي المدة التقديرية التوضيحية:' : 'Illustrative Duration:'}{' '}
                          {plan.orthodonticStagesJson.reduce((a, s) => a + s.durationWeeks, 0)}{' '}
                          {isAr ? 'أسبوعاً' : 'weeks'}
                        </span>
                      </div>

                      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
                        {plan.orthodonticStagesJson.map((st) => (
                          <div
                            key={st.stageNumber}
                            className="p-3 rounded-lg bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 space-y-1"
                          >
                            <div className="flex items-center justify-between font-mono tabular-nums text-[11px] text-[#4DB7BD] font-semibold">
                              <span>STAGE 0{st.stageNumber}</span>
                              <span>
                                {st.durationWeeks} {isAr ? 'أسبوع' : 'wks'}
                              </span>
                            </div>
                            <div className="font-bold text-slate-900 dark:text-slate-100">
                              {isAr ? st.stageTitleAr : st.stageTitleEn}
                            </div>
                            <p className="text-[11px] text-slate-500 dark:text-slate-400 leading-relaxed">
                              {isAr
                                ? st.expectedVisualMilestoneAr
                                : st.expectedVisualMilestoneEn}
                            </p>
                          </div>
                        ))}
                      </div>

                      <div className="flex items-start gap-2 pt-2 border-t border-slate-200 dark:border-slate-800 text-[11px] text-amber-800 dark:text-amber-300">
                        <ShieldAlert className="w-4 h-4 shrink-0 mt-0.5" />
                        <span>
                          {isAr
                            ? ORTHODONTIC_NON_CLINICAL_DISCLAIMER_AR
                            : ORTHODONTIC_NON_CLINICAL_DISCLAIMER_EN}
                        </span>
                      </div>
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        )}
      </section>
    </div>
  );
}
