import React, { useEffect, useState } from 'react';
import {
  Activity,
  Bot,
  CheckCircle2,
  Edit3,
  Eye,
  FileCheck2,
  FlaskConical,
  Mic,
  RefreshCw,
  Send,
  ShieldCheck,
  Smile,
  Stethoscope,
  XCircle,
} from 'lucide-react';
import { apiFetch } from '../lib/firebase';
import type { AppLanguage, MedicalSpecialtyCode } from '../types/hakeem';
import { MEDICAL_SPECIALTY_REGISTRY } from '../specialties/registry';
import {
  DentalSmileStudio,
  type DentalSubMode,
  type PrintableImageBlock,
} from './DentalSmileStudio';
import { MedicalImagingCenterView } from './MedicalImagingCenterView';
import { AiAssistantView } from './AiAssistantView';
import { VoiceClinicalScribePanel } from './VoiceClinicalScribePanel';
import { PatientHealthTimelinePanel } from './PatientHealthTimelinePanel';
import { SpecialtyAiWorkbenchPanel } from './SpecialtyAiWorkbenchPanel';
import { SpecialtyClinicalAiStudio } from './SpecialtyClinicalAiStudio';
import type { SpecialtyStudioSubMode } from '../utils/specialtyAiClinicalSuiteLogic';

export type AiMedicalCenterTab =
  | 'specialty_studio'
  | 'specialty_copilot'
  | 'specialty_workbench'
  | 'voice_scribe'
  | 'dental_smile'
  | 'imaging_center'
  | 'health_timeline'
  | 'governance_audit'
  | 'operational_assistant';

interface GovernedModelItem {
  id: number;
  code: string;
  name: string;
  provider: string;
  specialtyCode: string | null;
  capabilityType: string;
  intendedUseAr: string;
  intendedUseEn: string;
  supportedImageTypesJson: string[];
  knownLimitationsAr: string;
  knownLimitationsEn: string;
  versions: Array<{
    id: number;
    versionTag: string;
    providerModelId: string;
    validationStatus: string;
    confidenceThreshold: string;
    isProductionEnabled: boolean;
    validations: Array<{
      id: number;
      validationScope: string;
      clinicalStatus: string;
      notes: string | null;
    }>;
  }>;
}

interface ExplainableRecommendationRow {
  id: number;
  aiResultId: number | null;
  patientId: number;
  patientName: string;
  patientMrn: string;
  specialtyCode: string;
  specialtyNameAr: string;
  specialtyNameEn: string;
  title: string;
  recommendationText: string;
  basisOfRecommendation: string;
  uncertaintyLevel: string;
  missingInfoText: string | null;
  reviewStatus: string;
  resultReviewStatus: string;
  confidenceScore: string;
  uncertaintyNotes: string | null;
  structuredOutputJson: {
    differentialConsiderations?: string[];
    recommendedFollowUps?: string[];
  };
  evidence: Array<{
    id: number;
    sourceType: string;
    sourceReference: string;
    evidenceExcerpt: string;
  }>;
  createdAt: string;
}

interface AiAuditLogItem {
  id: number;
  specialtyCode: string | null;
  action: string;
  modelProvider: string | null;
  modelVersion: string | null;
  safetyCheckStatus: string;
  patientId: number | null;
  createdAt: string;
}

interface AiOverviewResponse {
  models: GovernedModelItem[];
  usageStats: {
    totalRequests: number;
    completedRequests: number;
    blockedGovernanceRequests: number;
    pendingHumanReviews: number;
    approvedByDoctors: number;
    rejectedByDoctors: number;
    savedSmileSimulations: number;
  };
  clinicalRestricted: boolean;
  recommendations: ExplainableRecommendationRow[];
  auditLogs: AiAuditLogItem[];
}

interface PatientBasicOption {
  id: number;
  fullName: string;
  mrn: string;
}

interface AiMedicalCenterViewProps {
  language: AppLanguage;
  canReadEmr: boolean;
  canWriteEmr: boolean;
  canUseAi: boolean;
  initialTab?: AiMedicalCenterTab;
  initialSpecialtyCode?: MedicalSpecialtyCode;
  initialPatientId?: number;
  initialDentalSubMode?: DentalSubMode;
  initialSpecialtyStudioMode?: SpecialtyStudioSubMode;
  enabledSpecialtyCodes?: MedicalSpecialtyCode[];
  onRequestPrint: (
    title: string,
    lines: string[],
    images?: PrintableImageBlock[],
  ) => void;
  onNotify: (msg: string, type?: 'success' | 'error') => void;
}

const SPECIALTY_COPILOT_PROMPTS: Partial<Record<MedicalSpecialtyCode, string>> = {
  DENTISTRY: 'راجع فحص الأسنان وخطة التجميل أو الترميم واقترح نقاط المتابعة السريرية والوقائية قبل البدء.',
  INTERNAL_MEDICINE: 'لخص التاريخ المرضي والأمراض المزمنة واقترح الفحوصات الاستكمالية وخطة المتابعة الباطنية.',
  DERMATOLOGY: 'راجع توثيق الآفة الجلدية ومعايير ABCDE واقترح نقاط المتابعة الديرموسكوبية والوقاية.',
  CARDIOLOGY: 'راجع قراءات ضغط الدم وNYHA وكفاءة البطين الأيسر واقترح نقاط المتابعة القلبية والتحاليل المطلوبة.',
  OPHTHALMOLOGY: 'راجع حدة الإبصار وضغط العين وفحص الشبكية واقترح خطة المتابعة الدورية.',
  ORTHOPEDICS: 'راجع مدى الحركة ومقياس الألم والمفصل المصاب واقترح خطة التأهيل والتصوير الاستكمالي.',
  PEDIATRICS: 'راجع مؤشرات النمو والوزن والطول وحالة التطعيمات واقترح نقاط متابعة طب الأطفال.',
  OBGYN: 'راجع عمر الحمل والعلامات الحيوية الجنينية وعوامل الخطورة واقترح متابعة الرعاية الجنينية.',
  RADIOLOGY: 'صغ قائمة فحص منهجية وهيكل تقرير إشعاعي أولي لمراجعة أخصائي الأشعة.',
  ENT: 'راجع فحص الأذن والأنف والحنجرة والسمع واقترح خطة المتابعة السريرية.',
  PHYSIOTHERAPY: 'راجع القدرة الوظيفية ومستوى الألم وعدد الجلسات واقترح أهداف التأهيل الحركي.',
  COSMETIC_MEDICINE: 'راجع الإجراء التجميلي غير الجراحي ونوع البشرة وموانع الاستعمال وتعليمات ما بعد الجلسة.',
};

export function AiMedicalCenterView({
  language,
  canReadEmr,
  canWriteEmr,
  canUseAi,
  initialTab,
  initialSpecialtyCode,
  initialPatientId,
  initialDentalSubMode,
  initialSpecialtyStudioMode,
  enabledSpecialtyCodes,
  onRequestPrint,
  onNotify,
}: AiMedicalCenterViewProps) {
  const isAr = language === 'ar';

  const availableSpecialties =
    enabledSpecialtyCodes && enabledSpecialtyCodes.length > 0
      ? MEDICAL_SPECIALTY_REGISTRY.filter((sp) => enabledSpecialtyCodes.includes(sp.code))
      : MEDICAL_SPECIALTY_REGISTRY;

  const isDentistryEnabled =
    !enabledSpecialtyCodes ||
    enabledSpecialtyCodes.length === 0 ||
    enabledSpecialtyCodes.includes('DENTISTRY');

  const isSingleSpecialtyClinic = availableSpecialties.length === 1;

  const resolveValidSpecialty = (preferred?: MedicalSpecialtyCode): MedicalSpecialtyCode => {
    if (preferred && availableSpecialties.some((sp) => sp.code === preferred)) {
      return preferred;
    }
    return availableSpecialties[0]?.code ?? 'INTERNAL_MEDICINE';
  };

  const sanitizeTab = (tab?: AiMedicalCenterTab): AiMedicalCenterTab => {
    if (tab === 'dental_smile' && !isDentistryEnabled) {
      return canReadEmr ? 'specialty_studio' : 'operational_assistant';
    }
    if (tab) return tab;
    if (!canReadEmr) return 'operational_assistant';
    if (isSingleSpecialtyClinic && availableSpecialties[0]?.code === 'DENTISTRY') {
      return 'dental_smile';
    }
    return 'specialty_studio';
  };

  const [activeTab, setActiveTab] = useState<AiMedicalCenterTab>(() => sanitizeTab(initialTab));
  const [overview, setOverview] = useState<AiOverviewResponse | null>(null);
  const [executiveBriefing, setExecutiveBriefing] = useState<{
    date: string;
    metrics: {
      todayAppointments: number | null;
      unconfirmedBookings: number | null;
      openInvoicesCount: number | null;
      openInvoicesRemainingAmount: number | null;
      lowStockMedicationsCount: number | null;
      pendingPhysicianAiReviews: number | null;
      enabledSpecialtiesCount: number;
    };
  } | null>(null);
  const [patients, setPatients] = useState<PatientBasicOption[]>([]);
  const [loadingOverview, setLoadingOverview] = useState<boolean>(true);

  const initialResolvedSpecialty = resolveValidSpecialty(initialSpecialtyCode);

  // Specialty Clinical Copilot Form State
  const [selectedSpecialty, setSelectedSpecialty] = useState<MedicalSpecialtyCode>(
    initialResolvedSpecialty,
  );
  const [selectedPatientId, setSelectedPatientId] = useState<number>(initialPatientId ?? 0);
  const [clinicalQuestion, setClinicalQuestion] = useState<string>(
    SPECIALTY_COPILOT_PROMPTS[initialResolvedSpecialty] ?? '',
  );
  const [runningCopilot, setRunningCopilot] = useState<boolean>(false);

  // Physician Human-in-the-Loop Edit/Approval State
  const [editingResultId, setEditingResultId] = useState<number | null>(null);
  const [editedTextDraft, setEditedTextDraft] = useState<string>('');
  const [reviewNotesDraft, setReviewNotesDraft] = useState<string>('');
  const [submittingReviewId, setSubmittingReviewId] = useState<number | null>(null);

  useEffect(() => {
    if (initialTab) {
      setActiveTab(sanitizeTab(initialTab));
    }
  }, [initialTab, isDentistryEnabled]);

  useEffect(() => {
    if (activeTab === 'dental_smile' && !isDentistryEnabled) {
      setActiveTab(canReadEmr ? 'specialty_copilot' : 'operational_assistant');
    }
  }, [activeTab, isDentistryEnabled, canReadEmr]);

  useEffect(() => {
    if (initialSpecialtyCode && availableSpecialties.some((s) => s.code === initialSpecialtyCode)) {
      setSelectedSpecialty(initialSpecialtyCode);
      setClinicalQuestion(SPECIALTY_COPILOT_PROMPTS[initialSpecialtyCode] ?? '');
      return;
    }
    if (!availableSpecialties.some((s) => s.code === selectedSpecialty)) {
      const nextCode = availableSpecialties[0]?.code ?? 'INTERNAL_MEDICINE';
      setSelectedSpecialty(nextCode);
      setClinicalQuestion(SPECIALTY_COPILOT_PROMPTS[nextCode] ?? '');
    }
  }, [initialSpecialtyCode, enabledSpecialtyCodes]);

  useEffect(() => {
    if (initialPatientId) {
      setSelectedPatientId(initialPatientId);
    }
  }, [initialPatientId]);

  const loadAiEngineOverview = async () => {
    setLoadingOverview(true);
    try {
      const reqs: Promise<any>[] = [
        apiFetch<AiOverviewResponse>('/api/ai-engine/overview'),
        apiFetch('/api/executive-briefing').catch(() => null),
      ];
      if (canReadEmr) {
        reqs.push(apiFetch<{ patients: PatientBasicOption[] }>('/api/patients?pageSize=60'));
      }
      const [ovRes, briefRes, patRes] = await Promise.all(reqs);
      setOverview(ovRes);
      if (briefRes) {
        setExecutiveBriefing(briefRes);
      }
      if (patRes?.patients) {
        setPatients(patRes.patients);
        if (initialPatientId && patRes.patients.some((p: PatientBasicOption) => p.id === initialPatientId)) {
          setSelectedPatientId(initialPatientId);
        } else if (patRes.patients[0] && selectedPatientId === 0) {
          setSelectedPatientId(patRes.patients[0].id);
        }
      }
    } catch (err) {
      onNotify(
        err instanceof Error ? err.message : 'تعذر تحميل مركز حكيم للذكاء الطبي.',
        'error',
      );
    } finally {
      setLoadingOverview(false);
    }
  };

  useEffect(() => {
    void loadAiEngineOverview();
  }, [canReadEmr]);

  const handleSpecialtySelect = (code: MedicalSpecialtyCode) => {
    setSelectedSpecialty(code);
    setClinicalQuestion(
      SPECIALTY_COPILOT_PROMPTS[code] ??
        'لخص الحالة السريرية واقترح نقاط المتابعة والفحوصات الاستكمالية لمراجعة الطبيب.',
    );
  };

  const handleRunClinicalCopilot = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedPatientId || !clinicalQuestion.trim()) return;
    setRunningCopilot(true);
    try {
      await apiFetch('/api/ai-engine/clinical-copilot', {
        method: 'POST',
        body: JSON.stringify({
          patientId: selectedPatientId,
          specialtyCode: selectedSpecialty,
          clinicalQuestion: clinicalQuestion.trim(),
          language,
        }),
      });
      onNotify(
        isAr
          ? 'تم توليد مسودة المساعد السريري التخصصي مع الأدلة السريرية ودرجة عدم اليقين للمراجعة البشرية.'
          : 'Generated explainable specialty clinical copilot suggestion pending physician review.',
      );
      await loadAiEngineOverview();
    } catch (err) {
      onNotify(
        err instanceof Error ? err.message : 'تعذر تنفيذ تحليل المساعد السريري.',
        'error',
      );
    } finally {
      setRunningCopilot(false);
    }
  };

  const handlePhysicianDecision = async (
    aiResultId: number,
    decision: 'APPROVED' | 'EDITED_AND_APPROVED' | 'REJECTED',
  ) => {
    setSubmittingReviewId(aiResultId);
    try {
      await apiFetch(`/api/ai-engine/results/${aiResultId}/review`, {
        method: 'POST',
        body: JSON.stringify({
          decision,
          editedSummaryText:
            decision === 'EDITED_AND_APPROVED' ? editedTextDraft.trim() : undefined,
          reviewNotes: reviewNotesDraft.trim() || undefined,
        }),
      });

      setEditingResultId(null);
      setEditedTextDraft('');
      setReviewNotesDraft('');
      onNotify(
        decision === 'REJECTED'
          ? isAr
            ? 'تم رفض مسودة الذكاء الاصطناعي وتوثيق القرار في سجل التدقيق.'
            : 'Rejected AI suggestion and logged review.'
          : isAr
          ? 'تم اعتماد التوصية السريرية بتوقيع الطبيب وحفظها في سجل الاعتمادات.'
          : 'Physician review approved and recorded.',
      );
      await loadAiEngineOverview();
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'تعذر حفظ مراجعة الطبيب.', 'error');
    } finally {
      setSubmittingReviewId(null);
    }
  };

  const visibleModels = (overview?.models ?? []).filter(
    (m) =>
      !m.specialtyCode ||
      !enabledSpecialtyCodes ||
      enabledSpecialtyCodes.length === 0 ||
      enabledSpecialtyCodes.includes(m.specialtyCode as MedicalSpecialtyCode),
  );

  const tabs: Array<{
    id: AiMedicalCenterTab;
    labelAr: string;
    labelEn: string;
    icon: React.ComponentType<{ className?: string }>;
    visible: boolean;
  }> = [
    {
      id: 'specialty_studio',
      labelAr: isSingleSpecialtyClinic
        ? `استوديو الأشعة والتشخيص والأدوية AI — ${availableSpecialties[0].nameAr}`
        : 'استوديو الذكاء التخصصي (أشعة · تشخيص · أدوية)',
      labelEn: isSingleSpecialtyClinic
        ? `${availableSpecialties[0].nameEn} AI Clinical Studio`
        : 'Specialty AI Studio (Scans · Diagnosis · Rx)',
      icon: Stethoscope,
      visible: canReadEmr,
    },
    {
      id: 'specialty_copilot',
      labelAr: isSingleSpecialtyClinic
        ? `المساعد المفسر — ${availableSpecialties[0].nameAr}`
        : `المساعدات المفسرة (${availableSpecialties.length})`,
      labelEn: isSingleSpecialtyClinic
        ? `${availableSpecialties[0].nameEn} Copilot`
        : `Explainable Copilots (${availableSpecialties.length})`,
      icon: FileCheck2,
      visible: canReadEmr,
    },
    {
      id: 'specialty_workbench',
      labelAr: 'أدوات الذكاء التخصصية وفحص التعارضات',
      labelEn: 'Specialty Workbenches & Rx Safety',
      icon: FlaskConical,
      visible: canReadEmr,
    },
    {
      id: 'voice_scribe',
      labelAr: 'المساعد الصوتي السريري (Voice Scribe)',
      labelEn: 'Voice Clinical Scribe',
      icon: Mic,
      visible: canReadEmr,
    },
    {
      id: 'dental_smile',
      labelAr: 'ذكاء طب الأسنان ومخطط FDI',
      labelEn: 'Dental AI & FDI Chart',
      icon: Smile,
      visible: canReadEmr && isDentistryEnabled,
    },
    {
      id: 'imaging_center',
      labelAr: 'مركز الصور والأشعة الطبية',
      labelEn: 'Medical Imaging Center',
      icon: Eye,
      visible: canReadEmr,
    },
    {
      id: 'health_timeline',
      labelAr: 'الخط الزمني الذكي للمريض',
      labelEn: 'Patient Health Intelligence',
      icon: Activity,
      visible: canReadEmr,
    },
    {
      id: 'governance_audit',
      labelAr: 'حوكمة النماذج وسجل التدقيق',
      labelEn: 'Governance & Audit',
      icon: ShieldCheck,
      visible: true,
    },
    {
      id: 'operational_assistant',
      labelAr: 'المساعد الإداري والتشغيلي',
      labelEn: 'Operational AI',
      icon: Bot,
      visible: canUseAi,
    },
  ];

  return (
    <div className="space-y-6">
      {/* AI MEDICAL CENTER Header + Real-Time Engine KPIs */}
      <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-6 space-y-5">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div className="space-y-1">
            <h1 className="text-2xl font-bold text-[#173D5A] dark:text-white">
              {isAr
                ? isSingleSpecialtyClinic
                  ? `مركز حكيم للذكاء الطبي — ${availableSpecialties[0].nameAr}`
                  : 'مركز حكيم للذكاء الطبي — HAKEEM AI ENGINE 2.0'
                : isSingleSpecialtyClinic
                ? `HAKEEM AI MEDICAL CENTER — ${availableSpecialties[0].nameEn}`
                : 'HAKEEM AI MEDICAL CENTER — Multi-Specialty Clinical Engine'}
            </h1>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              {isAr
                ? isSingleSpecialtyClinic
                  ? `مساحة ذكاء سريري معزولة ومخصصة لتخصص (${availableSpecialties[0].nameAr}) تشمل المساعد السريري المفسر، فحص التعارضات الدوائية، الكاتب الصوتي، ومركز التصوير الطبي تحت حوكمة الاعتماد البشري`
                  : 'محرك مركزي موحد لتوجيه النماذج، المساعدات السريرية المفسرة للتخصصات المفعلة بالعيادة، مركز التصوير الطبي، وحوكمة الاعتماد البشري'
                : isSingleSpecialtyClinic
                ? `Dedicated clinical AI workspace scoped strictly to ${availableSpecialties[0].nameEn} with explainable copilot, prescription safety, voice scribe, medical imaging, and physician governance`
                : 'Centralized medical AI gateway scoped to your enabled clinic specialties with explainable clinical copilots, medical imaging viewer, and human-in-the-loop governance'}
            </p>
          </div>

          <button
            type="button"
            onClick={() => void loadAiEngineOverview()}
            className="h-9 px-3.5 rounded-lg border border-slate-200 dark:border-slate-700 text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 inline-flex items-center gap-1.5 whitespace-nowrap"
          >
            <RefreshCw className="w-3.5 h-3.5" />
            <span>{isAr ? 'تحديث المؤشرات' : 'Refresh'}</span>
          </button>
        </div>

        {/* Summary KPIs Strip */}
        {overview && (
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-4 pt-4 border-t border-slate-200 dark:border-slate-800">
            <div>
              <div className="text-xs text-slate-500 dark:text-slate-400">
                {isAr ? 'النماذج المسجلة بالحوكمة' : 'Governed AI Models'}
              </div>
              <div className="text-xl font-bold font-mono tabular-nums text-[#173D5A] dark:text-white mt-0.5">
                {visibleModels.length}
              </div>
            </div>
            <div>
              <div className="text-xs text-slate-500 dark:text-slate-400">
                {isAr ? 'مقترحات بانتظار مراجعة الطبيب' : 'Pending Physician Review'}
              </div>
              <div className="text-xl font-bold font-mono tabular-nums text-[#E6A23C] mt-0.5">
                {overview.usageStats.pendingHumanReviews}
              </div>
            </div>
            <div>
              <div className="text-xs text-slate-500 dark:text-slate-400">
                {isAr ? 'توصيات معتمدة طبياً' : 'Doctor-Approved Outputs'}
              </div>
              <div className="text-xl font-bold font-mono tabular-nums text-[#22A06B] mt-0.5">
                {overview.usageStats.approvedByDoctors}
              </div>
            </div>
            <div>
              <div className="text-xs text-slate-500 dark:text-slate-400">
                {isDentistryEnabled
                  ? isAr
                    ? 'تصميمات ابتسامة محفوظة'
                    : 'Saved Smile Simulations'
                  : isAr
                  ? 'تحليلات سريرية مكتملة'
                  : 'Completed AI Analyses'}
              </div>
              <div className="text-xl font-bold font-mono tabular-nums text-[#173D5A] dark:text-[#4DB7BD] mt-0.5">
                {isDentistryEnabled
                  ? overview.usageStats.savedSmileSimulations
                  : overview.usageStats.completedRequests}
              </div>
            </div>
          </div>
        )}

        {/* Executive Morning Clinic Briefing Line (Clean Unboxed Metadata) */}
        {executiveBriefing && (
          <div className="pt-3 border-t border-slate-100 dark:border-slate-800 text-xs text-slate-600 dark:text-slate-300 flex flex-wrap items-center gap-x-2 gap-y-1">
            <strong className="text-[#173D5A] dark:text-white">
              {isAr ? 'الموجز التنفيذي اليومي للعيادة:' : 'Daily Clinic Executive Briefing:'}
            </strong>
            <span>
              {isAr ? 'التخصصات المفعلة:' : 'Active Specialties:'}{' '}
              <strong className="font-mono tabular-nums">
                {executiveBriefing.metrics.enabledSpecialtiesCount}
              </strong>
            </span>
            {executiveBriefing.metrics.todayAppointments !== null && (
              <>
                <span aria-hidden="true">·</span>
                <span>
                  {isAr ? 'مواعيد اليوم:' : "Today's Appointments:"}{' '}
                  <strong className="font-mono tabular-nums">
                    {executiveBriefing.metrics.todayAppointments}
                  </strong>
                </span>
              </>
            )}
            {executiveBriefing.metrics.unconfirmedBookings !== null && (
              <>
                <span aria-hidden="true">·</span>
                <span>
                  {isAr ? 'حجوزات بانتظار التأكيد:' : 'Unconfirmed Bookings:'}{' '}
                  <strong className="font-mono tabular-nums">
                    {executiveBriefing.metrics.unconfirmedBookings}
                  </strong>
                </span>
              </>
            )}
            {executiveBriefing.metrics.openInvoicesCount !== null && (
              <>
                <span aria-hidden="true">·</span>
                <span>
                  {isAr ? 'فواتير مفتوحة:' : 'Open Invoices:'}{' '}
                  <strong className="font-mono tabular-nums">
                    {executiveBriefing.metrics.openInvoicesCount}
                  </strong>
                </span>
              </>
            )}
            {executiveBriefing.metrics.lowStockMedicationsCount !== null && (
              <>
                <span aria-hidden="true">·</span>
                <span>
                  {isAr ? 'نواقص المخزون الدوائي:' : 'Low-Stock Alerts:'}{' '}
                  <strong className="font-mono tabular-nums">
                    {executiveBriefing.metrics.lowStockMedicationsCount}
                  </strong>
                </span>
              </>
            )}
          </div>
        )}

        {/* Sub-Workspace Navigation Tabs */}
        <div
          role="tablist"
          aria-label={isAr ? 'أقسام مركز الذكاء الطبي' : 'AI Medical Center Sections'}
          className="flex flex-wrap items-center gap-1.5 pt-2 border-t border-slate-100 dark:border-slate-800/80"
        >
          {tabs
            .filter((t) => t.visible)
            .map((tab) => {
              const Icon = tab.icon;
              const active = activeTab === tab.id;
              return (
                <button
                  key={tab.id}
                  type="button"
                  role="tab"
                  aria-selected={active}
                  onClick={() => setActiveTab(tab.id)}
                  className={`px-3.5 py-2.5 rounded-lg text-xs font-semibold inline-flex items-center gap-2 transition-colors whitespace-nowrap shrink-0 ${
                    active
                      ? 'bg-[#173D5A] text-white dark:bg-[#4DB7BD] dark:text-slate-950'
                      : 'text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800'
                  }`}
                >
                  <Icon className="w-3.5 h-3.5 shrink-0" />
                  <span>{isAr ? tab.labelAr : tab.labelEn}</span>
                </button>
              );
            })}
        </div>
      </div>

      {/* TAB 0: FLAGSHIP ALL-SPECIALTY AI CLINICAL STUDIO (SCAN READER + DIAGNOSIS + SMART RX) */}
      {activeTab === 'specialty_studio' && canReadEmr && (
        <SpecialtyClinicalAiStudio
          language={language}
          canWriteEmr={canWriteEmr}
          canUseAi={canUseAi}
          initialSpecialtyCode={initialSpecialtyCode}
          initialPatientId={initialPatientId}
          initialSubMode={initialSpecialtyStudioMode}
          enabledSpecialtyCodes={enabledSpecialtyCodes}
          onRequestPrint={onRequestPrint}
          onNotify={onNotify}
          onDataChanged={() => void loadAiEngineOverview()}
        />
      )}

      {/* TAB 1: 12-SPECIALTY EXPLAINABLE CLINICAL COPILOTS & PHYSICIAN REVIEW QUEUE */}
      {activeTab === 'specialty_copilot' && canReadEmr && (
        <div className="grid grid-cols-1 xl:grid-cols-12 gap-6 items-start">
          {/* Left: Specialty Copilot Execution Studio (5 cols) */}
          <section className="xl:col-span-5 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5 space-y-4">
            <div>
              <h2 className="text-base font-bold text-[#173D5A] dark:text-white">
                {isAr
                  ? isSingleSpecialtyClinic
                    ? `تشغيل المساعد السريري المفسر — ${availableSpecialties[0].nameAr}`
                    : `تشغيل المساعد السريري المفسر (${availableSpecialties.length} تخصصات مفعلة)`
                  : isSingleSpecialtyClinic
                  ? `Run Explainable ${availableSpecialties[0].nameEn} Copilot`
                  : 'Run Explainable Specialty Clinical Copilot'}
              </h2>
              <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                {isAr
                  ? 'يجرد المحرك بيانات الهوية الشخصية تلقائياً، ويرفق أساس التوصية والبيانات الناقصة ودرجة عدم اليقين'
                  : 'Strips direct patient PII and returns explainable basis, missing clinical info, and confidence band'}
              </p>
            </div>

            <form onSubmit={handleRunClinicalCopilot} className="space-y-3.5 text-xs">
              <div>
                <label htmlFor="copilot-specialty-select" className="block font-semibold mb-1">
                  {isAr ? 'التخصص الطبي المفعل بالعيادة' : 'Enabled Clinic Specialty'}
                </label>
                <select
                  id="copilot-specialty-select"
                  value={selectedSpecialty}
                  disabled={isSingleSpecialtyClinic}
                  onChange={(e) => handleSpecialtySelect(e.target.value as MedicalSpecialtyCode)}
                  className="w-full h-10 px-3 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100 disabled:opacity-90"
                >
                  {availableSpecialties.map((sp) => (
                    <option key={sp.code} value={sp.code}>
                      {isAr ? sp.nameAr : sp.nameEn}
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label htmlFor="copilot-patient-select" className="block font-semibold mb-1">
                  {isAr ? 'ملف المريض' : 'Patient Record'}
                </label>
                <select
                  id="copilot-patient-select"
                  value={selectedPatientId}
                  onChange={(e) => setSelectedPatientId(Number(e.target.value))}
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

              <div>
                <label htmlFor="copilot-question-input" className="block font-semibold mb-1">
                  {isAr ? 'السؤال السريري أو طلب التلخيص للطبيب' : 'Physician Clinical Query'}
                </label>
                <textarea
                  id="copilot-question-input"
                  rows={4}
                  value={clinicalQuestion}
                  onChange={(e) => setClinicalQuestion(e.target.value)}
                  className="w-full p-3 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100"
                />
              </div>

              <button
                type="submit"
                disabled={runningCopilot || !selectedPatientId || !clinicalQuestion.trim() || !canUseAi}
                className="w-full h-10 px-4 rounded-lg bg-[#173D5A] hover:bg-[#102B40] text-white font-semibold inline-flex items-center justify-center gap-2 disabled:opacity-50"
              >
                <Send className="w-3.5 h-3.5 text-[#4DB7BD]" />
                <span>
                  {runningCopilot
                    ? isAr
                      ? 'جاري التحليل عبر HAKEEM AI ENGINE...'
                      : 'Analyzing via HAKEEM AI ENGINE...'
                    : isAr
                    ? 'توليد مسودة توصية سريرية مفسرة'
                    : 'Generate Explainable Clinical Draft'}
                </span>
              </button>
            </form>
          </section>

          {/* Right: Explainable Recommendations & Human-in-the-Loop Review Queue (7 cols) */}
          <section className="xl:col-span-7 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5 space-y-4">
            <div className="flex items-center justify-between border-b border-slate-200 dark:border-slate-800 pb-3">
              <div>
                <h2 className="text-base font-bold text-[#173D5A] dark:text-white">
                  {isAr
                    ? 'سجل التوصيات السريرية المفسرة واعتماد الأطباء (Human Review)'
                    : 'Explainable Clinical Recommendations & Physician Review Queue'}
                </h2>
                <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                  {isAr
                    ? 'تمييز صارم بين مسودة الذكاء الأولية (AI Suggestion) والتقرير المعتمد أو المعدل بواسطة الطبيب'
                    : 'Clear separation between preliminary AI suggestions and doctor-approved clinical outputs'}
                </p>
              </div>
              <span className="text-xs font-mono tabular-nums text-slate-500">
                {overview?.recommendations.length ?? 0}
              </span>
            </div>

            {loadingOverview ? (
              <div className="py-10 text-center text-xs text-slate-500">
                {isAr ? 'جاري تحميل التوصيات السريرية...' : 'Loading recommendations...'}
              </div>
            ) : !overview || overview.recommendations.length === 0 ? (
              <div className="p-8 text-center text-xs text-slate-500 border border-dashed border-slate-200 dark:border-slate-800 rounded-lg">
                {isAr
                  ? 'لا توجد مسودات مسجلة بعد. شغّل المساعد السريري على اليمين لتوليد مسودة مفسرة.'
                  : 'No clinical copilot drafts yet.'}
              </div>
            ) : (
              <div className="divide-y divide-slate-200 dark:divide-slate-800 space-y-4">
                {overview.recommendations.map((rec) => {
                  const isPending =
                    rec.resultReviewStatus === 'AI_SUGGESTION_PENDING' ||
                    rec.reviewStatus === 'AI_SUGGESTION';
                  const isRejected =
                    rec.resultReviewStatus === 'DOCTOR_REJECTED' ||
                    rec.reviewStatus === 'DOCTOR_REJECTED';
                  const isEditingThis = editingResultId === rec.aiResultId;

                  return (
                    <div key={rec.id} className="pt-4 first:pt-0 space-y-3 text-xs">
                      <div className="flex flex-wrap items-start justify-between gap-2">
                        <div>
                          <div className="text-slate-500 dark:text-slate-400">
                            <span>{isAr ? rec.specialtyNameAr : rec.specialtyNameEn}</span>
                            <span className="mx-1.5">·</span>
                            <span className="font-semibold text-slate-700 dark:text-slate-200">
                              {rec.patientName} ({rec.patientMrn})
                            </span>
                            <span className="mx-1.5">·</span>
                            <span className="font-mono tabular-nums">
                              Confidence: {Math.round(Number(rec.confidenceScore ?? 0.78) * 100)}%
                            </span>
                          </div>
                          <h3 className="text-sm font-bold text-[#173D5A] dark:text-white mt-0.5">
                            {rec.title}
                          </h3>
                        </div>

                        <div className="font-semibold">
                          {isRejected ? (
                            <span className="text-[#DC5252]">
                              {isAr ? 'مرفوض من الطبيب' : 'Rejected by Doctor'}
                            </span>
                          ) : isPending ? (
                            <span className="text-[#E6A23C]">
                              {isAr ? 'مقترح AI أولي — بانتظار اعتماد الطبيب' : 'Preliminary AI Suggestion'}
                            </span>
                          ) : (
                            <span className="text-[#22A06B] inline-flex items-center gap-1">
                              <CheckCircle2 className="w-3.5 h-3.5" />
                              <span>
                                {rec.resultReviewStatus === 'DOCTOR_EDITED'
                                  ? isAr
                                    ? 'معدل ومعتمد من الطبيب'
                                    : 'Doctor Edited & Approved'
                                  : isAr
                                  ? 'معتمد من الطبيب المعالج'
                                  : 'Doctor Approved'}
                              </span>
                            </span>
                          )}
                        </div>
                      </div>

                      <p className="text-slate-800 dark:text-slate-200 leading-relaxed whitespace-pre-line">
                        {rec.recommendationText}
                      </p>

                      {/* Explainable AI Metadata Block */}
                      <div className="p-3 rounded-lg bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 space-y-1.5">
                        <div>
                          <strong className="text-slate-700 dark:text-slate-300">
                            {isAr ? 'أساس التوصية (Basis): ' : 'Basis of Recommendation: '}
                          </strong>
                          <span className="text-slate-600 dark:text-slate-400">
                            {rec.basisOfRecommendation}
                          </span>
                        </div>
                        {rec.missingInfoText && (
                          <div>
                            <strong className="text-slate-700 dark:text-slate-300">
                              {isAr ? 'معلومات سريرية ناقصة يجب استكمالها: ' : 'Missing Information: '}
                            </strong>
                            <span className="text-amber-800 dark:text-amber-300">
                              {rec.missingInfoText}
                            </span>
                          </div>
                        )}
                        {rec.uncertaintyNotes && (
                          <div>
                            <strong className="text-slate-700 dark:text-slate-300">
                              {isAr ? 'ملاحظات عدم اليقين: ' : 'Uncertainty Notes: '}
                            </strong>
                            <span className="text-slate-600 dark:text-slate-400">
                              {rec.uncertaintyNotes}
                            </span>
                          </div>
                        )}
                        {rec.evidence.length > 0 && (
                          <div className="pt-1 border-t border-slate-200 dark:border-slate-800">
                            <strong className="text-slate-700 dark:text-slate-300 block mb-1">
                              {isAr ? 'الأدلة الداعمة من ملف المريض:' : 'Supporting Patient Record Evidence:'}
                            </strong>
                            <div className="space-y-0.5 text-[11px] font-mono text-slate-600 dark:text-slate-400">
                              {rec.evidence.map((ev) => (
                                <div key={ev.id}>
                                  [{ev.sourceType}] {ev.sourceReference}: {ev.evidenceExcerpt}
                                </div>
                              ))}
                            </div>
                          </div>
                        )}
                      </div>

                      {/* Physician Human-in-the-Loop Edit Drawer */}
                      {isEditingThis && rec.aiResultId && (
                        <div className="p-3.5 rounded-lg bg-slate-50 dark:bg-slate-950 border border-[#4DB7BD] space-y-2.5">
                          <label className="block font-semibold text-slate-800 dark:text-slate-200">
                            {isAr ? 'تعديل صياغة الطبيب قبل الاعتماد النهائي:' : 'Physician Edited Recommendation:'}
                          </label>
                          <textarea
                            rows={3}
                            value={editedTextDraft}
                            onChange={(e) => setEditedTextDraft(e.target.value)}
                            className="w-full p-2.5 rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900"
                          />
                          <input
                            type="text"
                            value={reviewNotesDraft}
                            onChange={(e) => setReviewNotesDraft(e.target.value)}
                            placeholder={isAr ? 'ملاحظة الاعتماد الطبي...' : 'Clinical attestation note...'}
                            className="w-full h-9 px-2.5 rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900"
                          />
                          <div className="flex justify-end gap-2">
                            <button
                              type="button"
                              onClick={() => setEditingResultId(null)}
                              className="px-3 py-1.5 rounded border border-slate-300 dark:border-slate-700"
                            >
                              {isAr ? 'إلغاء' : 'Cancel'}
                            </button>
                            <button
                              type="button"
                              disabled={submittingReviewId === rec.aiResultId || !editedTextDraft.trim()}
                              onClick={() =>
                                void handlePhysicianDecision(rec.aiResultId!, 'EDITED_AND_APPROVED')
                              }
                              className="px-3.5 py-1.5 rounded bg-[#22A06B] text-white font-semibold"
                            >
                              {isAr ? 'حفظ التعديل واعتماد الطبيب' : 'Save Edit & Approve'}
                            </button>
                          </div>
                        </div>
                      )}

                      {/* Human Review Action Buttons */}
                      {isPending && canWriteEmr && rec.aiResultId && !isEditingThis && (
                        <div className="flex flex-wrap items-center justify-end gap-2">
                          <button
                            type="button"
                            disabled={submittingReviewId === rec.aiResultId}
                            onClick={() => void handlePhysicianDecision(rec.aiResultId!, 'REJECTED')}
                            className="px-3 py-1.5 rounded-lg border border-red-200 dark:border-red-900 text-[#DC5252] hover:bg-red-50 dark:hover:bg-red-950/30 font-semibold inline-flex items-center gap-1"
                          >
                            <XCircle className="w-3.5 h-3.5" />
                            <span>{isAr ? 'رفض المقترح' : 'Reject'}</span>
                          </button>

                          <button
                            type="button"
                            onClick={() => {
                              setEditingResultId(rec.aiResultId);
                              setEditedTextDraft(rec.recommendationText);
                            }}
                            className="px-3 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 text-slate-800 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 font-semibold inline-flex items-center gap-1"
                          >
                            <Edit3 className="w-3.5 h-3.5" />
                            <span>{isAr ? 'تعديل واعتماد' : 'Edit & Approve'}</span>
                          </button>

                          <button
                            type="button"
                            disabled={submittingReviewId === rec.aiResultId}
                            onClick={() => void handlePhysicianDecision(rec.aiResultId!, 'APPROVED')}
                            className="px-3.5 py-1.5 rounded-lg bg-[#22A06B] hover:bg-emerald-700 text-white font-semibold inline-flex items-center gap-1"
                          >
                            <FileCheck2 className="w-3.5 h-3.5" />
                            <span>{isAr ? 'اعتماد الطبيب' : 'Approve'}</span>
                          </button>
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            )}
          </section>
        </div>
      )}

      {/* TAB 1A-2: SPECIALTY QUANTITATIVE WORKBENCHES & RX SAFETY GUARDRAIL */}
      {activeTab === 'specialty_workbench' && canReadEmr && (
        <SpecialtyAiWorkbenchPanel
          language={language}
          canUseAi={canUseAi}
          initialPatientId={initialPatientId}
          initialSpecialtyCode={initialSpecialtyCode}
          enabledSpecialtyCodes={enabledSpecialtyCodes}
          onRequestPrint={(title, lines) => onRequestPrint(title, lines)}
          onNotify={onNotify}
          onDataChanged={() => void loadAiEngineOverview()}
        />
      )}

      {/* TAB 1B: HAKEEM VOICE CLINICAL SCRIBE */}
      {activeTab === 'voice_scribe' && canReadEmr && (
        <VoiceClinicalScribePanel
          language={language}
          canWriteEmr={canWriteEmr}
          canUseAi={canUseAi}
          initialSpecialtyCode={initialSpecialtyCode}
          initialPatientId={initialPatientId}
          enabledSpecialtyCodes={enabledSpecialtyCodes}
          onNotify={onNotify}
          onDataChanged={() => void loadAiEngineOverview()}
        />
      )}

      {/* TAB 2: HAKEEM DENTAL AI, 32-TOOTH FDI CHART, DENTAL X-RAY AI & ORTHODONTIC SIMULATION */}
      {activeTab === 'dental_smile' && canReadEmr && isDentistryEnabled && (
        <DentalSmileStudio
          language={language}
          canWriteEmr={canWriteEmr}
          canUseAi={canUseAi}
          initialPatientId={initialPatientId}
          initialSubMode={initialDentalSubMode}
          onOpenDentalCopilot={(patId) => {
            setSelectedSpecialty('DENTISTRY');
            setClinicalQuestion(SPECIALTY_COPILOT_PROMPTS.DENTISTRY ?? '');
            if (patId) {
              setSelectedPatientId(patId);
            }
            setActiveTab('specialty_copilot');
          }}
          onRequestPrint={onRequestPrint}
          onNotify={onNotify}
          onDataChanged={() => void loadAiEngineOverview()}
        />
      )}

      {/* TAB 3: MEDICAL IMAGING CENTER & ROI VIEWER */}
      {activeTab === 'imaging_center' && canReadEmr && (
        <MedicalImagingCenterView
          language={language}
          canWriteEmr={canWriteEmr}
          canUseAi={canUseAi}
          initialSpecialtyFilter={initialSpecialtyCode}
          initialPatientId={initialPatientId}
          enabledSpecialtyCodes={enabledSpecialtyCodes}
          onRequestPrint={onRequestPrint}
          onNotify={onNotify}
        />
      )}

      {/* TAB 3B: PATIENT HEALTH INTELLIGENCE LONGITUDINAL TIMELINE */}
      {activeTab === 'health_timeline' && canReadEmr && (
        <PatientHealthTimelinePanel
          language={language}
          initialPatientId={initialPatientId}
          onRequestPrint={(title, lines) => onRequestPrint(title, lines)}
          onNotify={onNotify}
        />
      )}

      {/* TAB 4: SPECIALIZED AI MODEL REGISTRY, VALIDATION GOVERNANCE & IMMUTABLE AUDIT TRAIL */}
      {activeTab === 'governance_audit' && (
        <div className="grid grid-cols-1 xl:grid-cols-12 gap-6 items-start">
          {/* Model Registry (7 cols) */}
          <section className="xl:col-span-7 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5 space-y-4">
            <div>
              <h2 className="text-base font-bold text-[#173D5A] dark:text-white">
                {isAr
                  ? 'سجل النماذج الطبية المتخصصة وحالة التحقق السريري'
                  : 'Specialized Medical AI Model Registry & Clinical Validation'}
              </h2>
              <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                {isAr
                  ? 'طبقة تجريد المزودين (Provider Abstraction Layer) مع عتبات الثقة والقيود المعروفة وحظر النماذج غير المتحقق منها'
                  : 'Provider abstraction registry showing intended use, supported modalities, confidence thresholds, and validation gates'}
              </p>
            </div>

            <div className="divide-y divide-slate-200 dark:divide-slate-800">
              {visibleModels.map((m) => {
                const ver = m.versions[0];
                const isBlocked = ver?.validationStatus === 'UNVALIDATED_BLOCKED';
                return (
                  <div key={m.id} className="py-4 first:pt-0 last:pb-0 space-y-1.5 text-xs">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="font-bold text-slate-900 dark:text-slate-100">
                        {m.name}
                      </div>
                      <span
                        className={`font-mono font-semibold ${
                          isBlocked ? 'text-[#E6A23C]' : 'text-[#22A06B]'
                        }`}
                      >
                        {ver?.validationStatus ?? 'UNVALIDATED'} · v{ver?.versionTag ?? '1.0'}
                      </span>
                    </div>

                    <div className="text-[11px] font-mono tabular-nums text-slate-500 dark:text-slate-400">
                      Provider: {m.provider} · Capability: {m.capabilityType} · Threshold:{' '}
                      {ver?.confidenceThreshold ?? '0.75'}
                      {m.specialtyCode ? ` · Specialty: ${m.specialtyCode}` : ' · All 12 Specialties'}
                    </div>

                    <p className="text-slate-700 dark:text-slate-300">
                      <strong>{isAr ? 'الاستخدام المقصود: ' : 'Intended Use: '}</strong>
                      {isAr ? m.intendedUseAr : m.intendedUseEn}
                    </p>

                    <p className="text-slate-500 dark:text-slate-400">
                      <strong>{isAr ? 'القيود السريرية: ' : 'Known Limitations: '}</strong>
                      {isAr ? m.knownLimitationsAr : m.knownLimitationsEn}
                    </p>

                    {m.supportedImageTypesJson.length > 0 && (
                      <div className="text-[11px] font-mono text-slate-500">
                        {isAr ? 'أنواع الصور المدعومة: ' : 'Supported Image Types: '}
                        {m.supportedImageTypesJson.join(' · ')}
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          </section>

          {/* Immutable AI Audit Trail (5 cols) */}
          <section className="xl:col-span-5 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5 space-y-4">
            <div className="flex items-center justify-between">
              <div>
                <h2 className="text-base font-bold text-[#173D5A] dark:text-white">
                  {isAr ? 'سجل التدقيق الطبي للذكاء الاصطناعي' : 'Immutable Medical AI Audit Trail'}
                </h2>
                <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                  {isAr
                    ? 'توثيق كل استدعاء، علامة مائية، قرار حوكمة، واعتماد بشري'
                    : 'Every AI request, governance gate block, watermark check, and doctor approval'}
                </p>
              </div>
              <span className="text-xs font-mono tabular-nums text-slate-500">
                {overview?.auditLogs.length ?? 0}
              </span>
            </div>

            <div className="divide-y divide-slate-200 dark:divide-slate-800 max-h-[580px] overflow-y-auto text-xs">
              {(overview?.auditLogs ?? []).map((log) => (
                <div key={log.id} className="py-3 first:pt-0 last:pb-0 space-y-1">
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-mono font-semibold text-[#173D5A] dark:text-[#4DB7BD]">
                      {log.action}
                    </span>
                    <span className="text-[11px] font-mono tabular-nums text-slate-400">
                      {new Date(log.createdAt).toLocaleString(isAr ? 'ar-EG' : 'en-US', {
                        month: 'short',
                        day: 'numeric',
                        hour: '2-digit',
                        minute: '2-digit',
                      })}
                    </span>
                  </div>
                  <div className="text-[11px] font-mono text-slate-600 dark:text-slate-300">
                    Safety: {log.safetyCheckStatus}
                    {log.specialtyCode ? ` · ${log.specialtyCode}` : ''}
                    {log.modelVersion ? ` · ${log.modelVersion}` : ''}
                  </div>
                </div>
              ))}
            </div>
          </section>
        </div>
      )}

      {/* TAB 5: EXISTING OPERATIONAL & FINANCIAL AI ASSISTANT (100% PRESERVED) */}
      {activeTab === 'operational_assistant' && (
        <AiAssistantView canReadEmr={canReadEmr} language={language} onNotify={onNotify} />
      )}
    </div>
  );
}
