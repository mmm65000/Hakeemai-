import React, { useEffect, useMemo, useState } from 'react';
import {
  Activity,
  Baby,
  BarChart3,
  Bone,
  Bot,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  ClipboardCheck,
  Ear,
  Eye,
  FilePlus2,
  FileText,
  FlaskConical,
  HeartPulse,
  Layers,
  Mic,
  Microscope,
  Pill,
  Printer,
  RefreshCw,
  ScanLine,
  Search,
  Settings2,
  ShieldAlert,
  Smile,
  Sparkles,
  Stethoscope,
  Trash2,
  Users,
  X,
} from 'lucide-react';
import { apiFetch } from '../lib/firebase';
import type {
  AppLanguage,
  MedicalSpecialtyCode,
  SpecialtyCatalogItem,
  SpecialtyFormFieldSchema,
} from '../types/hakeem';
import {
  buildSpecialtyStructuredReportLines,
  FDI_PERMANENT_TEETH,
} from '../specialties/registry';
import { formatMoney } from '../utils/exportHelpers';

import type { AiMedicalCenterTab } from './AiMedicalCenterView';
import type { DentalSubMode } from './DentalSmileStudio';
import type {
  EnrichedMedicationSuggestion,
  SpecialtyStudioSubMode,
} from '../utils/specialtyAiClinicalSuiteLogic';

interface MultiSpecialtyWorkspaceViewProps {
  currency: string;
  language: AppLanguage;
  canReadEmr: boolean;
  canWriteEmr: boolean;
  canWriteSettings: boolean;
  enabledSpecialtyCodes?: MedicalSpecialtyCode[];
  onSpecialtiesUpdated?: (codes: MedicalSpecialtyCode[]) => void;
  onOpenAiCenter?: (
    tab: AiMedicalCenterTab,
    specialtyCode: MedicalSpecialtyCode,
    dentalSubMode?: DentalSubMode,
    specialtyStudioMode?: SpecialtyStudioSubMode,
  ) => void;
  onNavigateSection?: (section: 'patients' | 'reports' | 'ai' | 'appointments' | 'finance') => void;
  onRequestPrint: (title: string, lines: string[]) => void;
  onNotify: (msg: string, type?: 'success' | 'error') => void;
}

const SPECIALTY_AI_PRESENTATION: Record<
  MedicalSpecialtyCode,
  {
    shortAr: string;
    aiLabelEn: string;
    icon: React.ComponentType<{ className?: string }>;
    defaultAiTab: AiMedicalCenterTab;
  }
> = {
  DENTISTRY: {
    shortAr: 'طب الأسنان',
    aiLabelEn: 'Dental AI',
    icon: Smile,
    defaultAiTab: 'dental_smile',
  },
  INTERNAL_MEDICINE: {
    shortAr: 'الباطنة',
    aiLabelEn: 'Internal Medicine AI',
    icon: Stethoscope,
    defaultAiTab: 'specialty_studio',
  },
  DERMATOLOGY: {
    shortAr: 'الجلدية',
    aiLabelEn: 'Dermatology AI',
    icon: Microscope,
    defaultAiTab: 'specialty_studio',
  },
  OPHTHALMOLOGY: {
    shortAr: 'العيون',
    aiLabelEn: 'Ophthalmology AI',
    icon: Eye,
    defaultAiTab: 'specialty_studio',
  },
  CARDIOLOGY: {
    shortAr: 'القلب',
    aiLabelEn: 'Cardiology AI',
    icon: HeartPulse,
    defaultAiTab: 'specialty_studio',
  },
  PEDIATRICS: {
    shortAr: 'الأطفال',
    aiLabelEn: 'Pediatrics AI',
    icon: Baby,
    defaultAiTab: 'specialty_studio',
  },
  ORTHOPEDICS: {
    shortAr: 'العظام',
    aiLabelEn: 'Orthopedics AI',
    icon: Bone,
    defaultAiTab: 'specialty_studio',
  },
  OBGYN: {
    shortAr: 'النساء والتوليد',
    aiLabelEn: 'OB/GYN AI',
    icon: HeartPulse,
    defaultAiTab: 'specialty_studio',
  },
  RADIOLOGY: {
    shortAr: 'الأشعة',
    aiLabelEn: 'Radiology AI',
    icon: ScanLine,
    defaultAiTab: 'specialty_studio',
  },
  ENT: {
    shortAr: 'الأنف والأذن',
    aiLabelEn: 'ENT AI',
    icon: Ear,
    defaultAiTab: 'specialty_studio',
  },
  PHYSIOTHERAPY: {
    shortAr: 'العلاج الطبيعي',
    aiLabelEn: 'Physiotherapy AI',
    icon: Activity,
    defaultAiTab: 'specialty_studio',
  },
  COSMETIC_MEDICINE: {
    shortAr: 'التجميل والليزر',
    aiLabelEn: 'Aesthetic Medicine AI',
    icon: Sparkles,
    defaultAiTab: 'specialty_studio',
  },
};

type WorkspaceSubTab = 'overview' | 'exam_form' | 'templates' | 'records' | 'imaging_ai';

interface SpecialtyDashboardPayload {
  specialty: {
    id: number;
    code: MedicalSpecialtyCode;
    nameAr: string;
    nameEn: string;
    descriptionAr: string;
    descriptionEn: string;
    isEnabled: boolean;
    defaultConsultationFee: string;
    defaultDurationMin: number;
  };
  kpis: {
    totalExaminations: number;
    approvedExaminations: number;
    draftExaminations: number;
    uniquePatientsCount: number;
    assignedDoctorsCount: number;
    templatesCount: number;
    imagingStudiesCount: number;
  };
  doctors: Array<{
    id: number;
    fullName: string;
    qualification: string;
    experienceYears: number;
    consultationFee: string;
    isSpecialtyDedicated: boolean;
  }>;
  recentExaminations: Array<{
    id: number;
    patientId: number;
    patientName: string;
    patientMrn: string;
    doctorId: number;
    doctorName: string;
    encounterStatus: string;
    chiefComplaint: string;
    diagnosisText: string;
    reportSummaryAr: string | null;
    createdAt: string;
  }>;
  clinicalRestricted: boolean;
  modules: Array<{
    id: number;
    code: string;
    nameAr: string;
    nameEn: string;
    moduleType: string;
    phaseNumber: number;
    requiresValidatedModel: boolean;
    clinicalReadinessStatus: string;
  }>;
}

interface SpecialtyTemplateRow {
  id: number;
  tenantId: number | null;
  code: string;
  titleAr: string;
  titleEn: string;
  category: string;
  chiefComplaintTemplate: string;
  examinationTemplate: string;
  assessmentTemplate: string;
  planTemplate: string;
  structuredDefaultsJson: Record<string, unknown>;
  isSystemDefault: boolean;
}

interface SpecialtyExaminationRow {
  id: number;
  specialtyCode: MedicalSpecialtyCode;
  specialtyNameAr: string;
  specialtyNameEn: string;
  patientId: number;
  patientName: string;
  patientMrn: string;
  doctorId: number;
  doctorName: string;
  doctorQualification?: string;
  encounterStatus: string;
  chiefComplaint: string;
  clinicalExamination: string;
  clinicalAssessment: string | null;
  diagnosisCode: string | null;
  diagnosisText: string;
  treatmentPlan: string;
  clinicalNotes: string | null;
  structuredDataJson: Record<string, unknown>;
  reportSummaryAr: string | null;
  reportSummaryEn: string | null;
  approvedAt: string | null;
  createdAt: string;
}

interface AiGovernanceModelRow {
  id: number;
  code: string;
  name: string;
  provider: string;
  specialtyCode: string | null;
  capabilityType: string;
  intendedUseAr: string;
  intendedUseEn: string;
  knownLimitationsAr: string;
  knownLimitationsEn: string;
  versions: Array<{
    id: number;
    versionTag: string;
    providerModelId: string;
    validationStatus: string;
    isProductionEnabled: boolean;
  }>;
}

interface PatientSummaryOption {
  id: number;
  fullName: string;
  mrn: string;
}

interface DoctorSummaryOption {
  id: number;
  fullName: string;
  qualification: string;
}

const UPPER_RIGHT_TEETH = ['18', '17', '16', '15', '14', '13', '12', '11'];
const UPPER_LEFT_TEETH = ['21', '22', '23', '24', '25', '26', '27', '28'];
const LOWER_RIGHT_TEETH = ['48', '47', '46', '45', '44', '43', '42', '41'];
const LOWER_LEFT_TEETH = ['31', '32', '33', '34', '35', '36', '37', '38'];

export function MultiSpecialtyWorkspaceView({
  currency,
  language,
  canReadEmr,
  canWriteEmr,
  canWriteSettings,
  enabledSpecialtyCodes,
  onSpecialtiesUpdated,
  onOpenAiCenter,
  onNavigateSection,
  onRequestPrint,
  onNotify,
}: MultiSpecialtyWorkspaceViewProps) {
  const isAr = language === 'ar';

  const [catalog, setCatalog] = useState<SpecialtyCatalogItem[]>([]);
  const [aiModels, setAiModels] = useState<AiGovernanceModelRow[]>([]);
  const [selectedCode, setSelectedCode] = useState<MedicalSpecialtyCode>(
    enabledSpecialtyCodes?.[0] ?? 'DENTISTRY',
  );
  const [subTab, setSubTab] = useState<WorkspaceSubTab>('overview');
  const [showCoreHub, setShowCoreHub] = useState<boolean>(
    enabledSpecialtyCodes ? enabledSpecialtyCodes.length > 1 : false,
  );

  const [loadingCatalog, setLoadingCatalog] = useState(true);
  const [catalogError, setCatalogError] = useState<string | null>(null);

  const [dashboard, setDashboard] = useState<SpecialtyDashboardPayload | null>(null);
  const [templates, setTemplates] = useState<SpecialtyTemplateRow[]>([]);
  const [examinations, setExaminations] = useState<SpecialtyExaminationRow[]>([]);
  const [loadingSpecialty, setLoadingSpecialty] = useState(false);

  // Patient & Doctor Lookup for Clinical Forms
  const [patientsList, setPatientsList] = useState<PatientSummaryOption[]>([]);
  const [doctorsList, setDoctorsList] = useState<DoctorSummaryOption[]>([]);

  // Clinic Activation Modal State
  const [activationModalOpen, setActivationModalOpen] = useState(false);
  const [activationDraft, setActivationDraft] = useState<
    Record<string, { isEnabled: boolean; fee: string; duration: string }>
  >({});
  const [savingActivation, setSavingActivation] = useState(false);

  // Examination Form State
  const [patientId, setPatientId] = useState<string>('');
  const [doctorId, setDoctorId] = useState<string>('');
  const [appliedTemplateId, setAppliedTemplateId] = useState<number | null>(null);
  const [chiefComplaint, setChiefComplaint] = useState('');
  const [clinicalExamination, setClinicalExamination] = useState('');
  const [clinicalAssessment, setClinicalAssessment] = useState('');
  const [diagnosisCode, setDiagnosisCode] = useState('');
  const [diagnosisText, setDiagnosisText] = useState('');
  const [treatmentPlan, setTreatmentPlan] = useState('');
  const [clinicalNotes, setClinicalNotes] = useState('');
  const [structuredValues, setStructuredValues] = useState<Record<string, unknown>>({});
  const [submittingExam, setSubmittingExam] = useState(false);

  // Inline Exam-Form AI Diagnosis & Medication Assist State
  const [runningInlineAiAssist, setRunningInlineAiAssist] = useState(false);
  const [inlineAiAssistDraft, setInlineAiAssistDraft] = useState<{
    primaryDiagnosis: {
      diagnosisText: string;
      icd10Code: string;
      clinicalReasoning: string;
    };
    redFlags: string[];
    suggestedMedications: EnrichedMedicationSuggestion[];
    nonPharmacologicalPlan: string[];
    followUpSchedule: string;
  } | null>(null);

  // Custom Template Creation Form State
  const [showNewTemplateForm, setShowNewTemplateForm] = useState(false);
  const [tplTitleAr, setTplTitleAr] = useState('');
  const [tplTitleEn, setTplTitleEn] = useState('');
  const [tplComplaint, setTplComplaint] = useState('');
  const [tplExam, setTplExam] = useState('');
  const [tplAssessment, setTplAssessment] = useState('');
  const [tplPlan, setTplPlan] = useState('');
  const [savingTemplate, setSavingTemplate] = useState(false);

  // Records Search & Selected Record Inspection
  const [recordSearch, setRecordSearch] = useState('');
  const [recordStatusFilter, setRecordStatusFilter] = useState<'ALL' | 'DOCTOR_APPROVED' | 'DRAFT'>('ALL');
  const [selectedExam, setSelectedExam] = useState<SpecialtyExaminationRow | null>(null);

  const loadCatalogAndDirectory = async (preserveCode?: MedicalSpecialtyCode) => {
    setLoadingCatalog(true);
    setCatalogError(null);
    try {
      const [catRes, dirRes, patRes] = await Promise.all([
        apiFetch<{
          specialties: SpecialtyCatalogItem[];
          aiGovernanceModels: AiGovernanceModelRow[];
        }>('/api/specialties/catalog'),
        apiFetch<{ doctors: DoctorSummaryOption[] }>('/api/directory').catch(() => ({ doctors: [] })),
        apiFetch<{ patients: PatientSummaryOption[] }>('/api/patients').catch(() => ({ patients: [] })),
      ]);

      setCatalog(catRes.specialties);
      setAiModels(catRes.aiGovernanceModels ?? []);
      setDoctorsList(dirRes.doctors ?? []);
      setPatientsList(patRes.patients ?? []);

      if (patRes.patients?.length && !patientId) {
        setPatientId(String(patRes.patients[0].id));
      }
      if (dirRes.doctors?.length && !doctorId) {
        setDoctorId(String(dirRes.doctors[0].id));
      }

      const enabledList = catRes.specialties.filter((s) => s.clinicActivation.isEnabled);
      const nextEnabledCodes = enabledList.map((s) => s.code);
      onSpecialtiesUpdated?.(nextEnabledCodes);
      setShowCoreHub(enabledList.length > 1);

      const targetCode = preserveCode ?? selectedCode;
      const targetStillEnabled = enabledList.some((s) => s.code === targetCode);

      if (!targetStillEnabled && enabledList.length > 0) {
        setSelectedCode(enabledList[0].code);
      }
    } catch (err) {
      setCatalogError(err instanceof Error ? err.message : 'تعذر تحميل التخصصات الطبية.');
    } finally {
      setLoadingCatalog(false);
    }
  };

  useEffect(() => {
    void loadCatalogAndDirectory();
  }, []);

  const activeSpecialtyMeta = useMemo(
    () => catalog.find((c) => c.code === selectedCode) ?? null,
    [catalog, selectedCode],
  );

  const enabledSpecialties = useMemo(
    () => catalog.filter((c) => c.clinicActivation.isEnabled),
    [catalog],
  );

  const resetExamFormForSpecialty = (spec: SpecialtyCatalogItem | null) => {
    setAppliedTemplateId(null);
    setChiefComplaint('');
    setClinicalExamination('');
    setClinicalAssessment('');
    setDiagnosisCode('');
    setDiagnosisText('');
    setTreatmentPlan('');
    setClinicalNotes('');
    setInlineAiAssistDraft(null);
    const defaults: Record<string, unknown> = {};
    if (spec) {
      for (const field of spec.formSchema) {
        if (field.type === 'tooth_selector') defaults[field.key] = [];
        else if (field.type === 'boolean') defaults[field.key] = false;
        else if (field.type === 'select' && field.options?.[0]) defaults[field.key] = field.options[0].value;
      }
    }
    setStructuredValues(defaults);
  };

  const loadSpecialtyWorkspace = async (code: MedicalSpecialtyCode) => {
    setLoadingSpecialty(true);
    try {
      const dashPromise = apiFetch<SpecialtyDashboardPayload>(`/api/specialties/${code}/dashboard`);
      const tplPromise = apiFetch<{ templates: SpecialtyTemplateRow[] }>(
        `/api/specialties/${code}/templates`,
      ).catch(() => ({ templates: [] }));
      const examsPromise = canReadEmr
        ? apiFetch<{ examinations: SpecialtyExaminationRow[] }>(`/api/specialties/${code}/examinations`)
        : Promise.resolve({ examinations: [] });

      const [dashRes, tplRes, examsRes] = await Promise.all([dashPromise, tplPromise, examsPromise]);
      setDashboard(dashRes);
      setTemplates(tplRes.templates ?? []);
      setExaminations(examsRes.examinations ?? []);
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'تعذر تحميل بيانات التخصص.', 'error');
    } finally {
      setLoadingSpecialty(false);
    }
  };

  useEffect(() => {
    if (!loadingCatalog && selectedCode) {
      const meta = catalog.find((c) => c.code === selectedCode) ?? null;
      resetExamFormForSpecialty(meta);
      setSelectedExam(null);
      void loadSpecialtyWorkspace(selectedCode);
    }
  }, [selectedCode, loadingCatalog]);

  const openActivationManager = () => {
    const draft: Record<string, { isEnabled: boolean; fee: string; duration: string }> = {};
    for (const s of catalog) {
      draft[s.code] = {
        isEnabled: s.clinicActivation.isEnabled,
        fee: String(s.clinicActivation.defaultConsultationFee ?? s.defaultFee),
        duration: String(s.clinicActivation.defaultDurationMin ?? s.defaultDurationMin),
      };
    }
    setActivationDraft(draft);
    setActivationModalOpen(true);
  };

  const handleSaveActivation = async (e: React.FormEvent) => {
    e.preventDefault();
    setSavingActivation(true);
    try {
      const items = catalog.map((s) => {
        const entry = activationDraft[s.code];
        return {
          code: s.code,
          isEnabled: entry ? entry.isEnabled : s.clinicActivation.isEnabled,
          defaultConsultationFee: Number(entry?.fee ?? s.defaultFee) || 500,
          defaultDurationMin: Number(entry?.duration ?? s.defaultDurationMin) || 25,
        };
      });

      await apiFetch('/api/specialties/clinic-activation', {
        method: 'PUT',
        body: JSON.stringify({ items }),
      });

      setActivationModalOpen(false);
      onNotify(
        isAr
          ? 'تم تحديث التخصصات المفعلة في المؤسسة الطبية بنجاح.'
          : 'Clinic activated specialties updated.',
        'success',
      );
      await loadCatalogAndDirectory(selectedCode);
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'تعذر حفظ التفعيل.', 'error');
    } finally {
      setSavingActivation(false);
    }
  };

  const applyTemplateToForm = (tpl: SpecialtyTemplateRow) => {
    setAppliedTemplateId(tpl.id);
    setChiefComplaint(tpl.chiefComplaintTemplate);
    setClinicalExamination(tpl.examinationTemplate);
    setClinicalAssessment(tpl.assessmentTemplate);
    setDiagnosisText(tpl.assessmentTemplate);
    setTreatmentPlan(tpl.planTemplate);
    setStructuredValues((prev) => ({
      ...prev,
      ...(tpl.structuredDefaultsJson ?? {}),
    }));
    setSubTab('exam_form');
    onNotify(
      isAr ? `تم تحميل قالب: ${tpl.titleAr}` : `Applied template: ${tpl.titleEn}`,
      'success',
    );
  };

  const handleSubmitExamination = async (approveNow: boolean) => {
    if (!patientId || !doctorId) {
      onNotify(
        isAr ? 'يرجى اختيار المريض والطبيب الفاحص أولاً.' : 'Please select patient and examining doctor.',
        'error',
      );
      return;
    }
    if (
      chiefComplaint.trim().length < 3 ||
      clinicalExamination.trim().length < 3 ||
      diagnosisText.trim().length < 2 ||
      treatmentPlan.trim().length < 3
    ) {
      onNotify(
        isAr
          ? 'يرجى استكمال الشكوى الرئيسية، الفحص السريري، التشخيص، والخطة العلاجية.'
          : 'Please complete chief complaint, clinical examination, diagnosis, and treatment plan.',
        'error',
      );
      return;
    }

    setSubmittingExam(true);
    try {
      await apiFetch(`/api/specialties/${selectedCode}/examinations`, {
        method: 'POST',
        body: JSON.stringify({
          patientId: Number(patientId),
          doctorId: Number(doctorId),
          templateId: appliedTemplateId,
          chiefComplaint,
          clinicalExamination,
          clinicalAssessment,
          diagnosisCode,
          diagnosisText,
          treatmentPlan,
          clinicalNotes,
          structuredData: structuredValues,
          approveNow,
        }),
      });

      onNotify(
        approveNow
          ? isAr
            ? 'تم اعتماد التقرير التخصصي ومزامنته مع السجل الطبي الموحد للمريض.'
            : 'Specialty examination approved and synced to unified patient EMR.'
          : isAr
          ? 'تم حفظ مسودة الفحص التخصصي بنجاح.'
          : 'Specialty examination draft saved.',
        'success',
      );

      resetExamFormForSpecialty(activeSpecialtyMeta);
      await loadSpecialtyWorkspace(selectedCode);
      setSubTab('records');
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'تعذر حفظ الفحص التخصصي.', 'error');
    } finally {
      setSubmittingExam(false);
    }
  };

  const handleApproveDraftExam = async (examId: number) => {
    try {
      await apiFetch(`/api/specialties/examinations/${examId}/approve`, {
        method: 'POST',
        body: JSON.stringify({}),
      });
      onNotify(
        isAr
          ? 'تم توثيق اعتماد الطبيب ومزامنة التقرير بالسجل الطبي الإلكتروني.'
          : 'Physician approval recorded and synced to EMR.',
        'success',
      );
      await loadSpecialtyWorkspace(selectedCode);
      setSelectedExam(null);
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'تعذر اعتماد التقرير.', 'error');
    }
  };

  const handleCreateCustomTemplate = async (e: React.FormEvent) => {
    e.preventDefault();
    setSavingTemplate(true);
    try {
      await apiFetch(`/api/specialties/${selectedCode}/templates`, {
        method: 'POST',
        body: JSON.stringify({
          titleAr: tplTitleAr,
          titleEn: tplTitleEn || tplTitleAr,
          chiefComplaintTemplate: tplComplaint,
          examinationTemplate: tplExam,
          assessmentTemplate: tplAssessment,
          planTemplate: tplPlan,
        }),
      });
      setTplTitleAr('');
      setTplTitleEn('');
      setTplComplaint('');
      setTplExam('');
      setTplAssessment('');
      setTplPlan('');
      setShowNewTemplateForm(false);
      onNotify(isAr ? 'تم إنشاء قالب الفحص المخصص للعيادة.' : 'Custom clinic template created.');
      await loadSpecialtyWorkspace(selectedCode);
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'تعذر إنشاء القالب.', 'error');
    } finally {
      setSavingTemplate(false);
    }
  };

  const handleDeleteCustomTemplate = async (id: number) => {
    try {
      await apiFetch(`/api/specialties/templates/${id}`, { method: 'DELETE' });
      onNotify(isAr ? 'تم حذف القالب المخصص.' : 'Custom template deleted.');
      await loadSpecialtyWorkspace(selectedCode);
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'تعذر حذف القالب.', 'error');
    }
  };

  const handlePrintSpecialtyReport = (exam: SpecialtyExaminationRow) => {
    const structuredLines = buildSpecialtyStructuredReportLines(
      exam.specialtyCode,
      exam.structuredDataJson ?? {},
      language,
    );

    const lines = isAr
      ? [
          `التخصص الطبي: ${exam.specialtyNameAr} (${exam.specialtyNameEn})`,
          `المريض: ${exam.patientName} — رقم الملف: ${exam.patientMrn}`,
          `الطبيب المعالج: ${exam.doctorName}`,
          `حالة التوثيق السريري: ${
            exam.encounterStatus === 'DOCTOR_APPROVED'
              ? 'معتمد وموقع من الطبيب المعالج'
              : exam.encounterStatus === 'AMENDED'
              ? 'معدل سريرياً'
              : 'مسودة قيد المراجعة الطبية'
          }`,
          `تاريخ الفحص: ${new Date(exam.createdAt).toLocaleString('ar-EG')}`,
          '--------------------------------------------------',
          `الشكوى الرئيسية: ${exam.chiefComplaint}`,
          `الفحص السريري التخصصي: ${exam.clinicalExamination}`,
          ...(exam.clinicalAssessment ? [`التقييم الإكلينيكي: ${exam.clinicalAssessment}`] : []),
          `التشخيص الطبي: ${exam.diagnosisCode ? `[${exam.diagnosisCode}] ` : ''}${exam.diagnosisText}`,
          ...(structuredLines.length > 0
            ? ['--- القياسات والمؤشرات التخصصية ---', ...structuredLines]
            : []),
          '--------------------------------------------------',
          `الخطة العلاجية والتوصيات: ${exam.treatmentPlan}`,
          ...(exam.clinicalNotes ? [`ملاحظات إضافية: ${exam.clinicalNotes}`] : []),
        ]
      : [
          `Medical Specialty: ${exam.specialtyNameEn}`,
          `Patient: ${exam.patientName} — MRN: ${exam.patientMrn}`,
          `Attending Physician: ${exam.doctorName}`,
          `Clinical Status: ${exam.encounterStatus}`,
          `Encounter Date: ${new Date(exam.createdAt).toLocaleString('en-US')}`,
          '--------------------------------------------------',
          `Chief Complaint: ${exam.chiefComplaint}`,
          `Clinical Examination: ${exam.clinicalExamination}`,
          `Diagnosis: ${exam.diagnosisCode ? `[${exam.diagnosisCode}] ` : ''}${exam.diagnosisText}`,
          ...(structuredLines.length > 0
            ? ['--- Structured Specialty Measurements ---', ...structuredLines]
            : []),
          '--------------------------------------------------',
          `Treatment Plan: ${exam.treatmentPlan}`,
        ];

    onRequestPrint(
      isAr
        ? `تقرير طبي تخصصي — ${exam.specialtyNameAr}`
        : `Specialty Clinical Report — ${exam.specialtyNameEn}`,
      lines,
    );
  };

  const filteredExaminations = useMemo(() => {
    return examinations.filter((ex) => {
      if (recordStatusFilter !== 'ALL' && ex.encounterStatus !== recordStatusFilter) {
        return false;
      }
      if (recordSearch.trim()) {
        const q = recordSearch.trim().toLowerCase();
        return (
          ex.patientName.toLowerCase().includes(q) ||
          ex.patientMrn.toLowerCase().includes(q) ||
          ex.diagnosisText.toLowerCase().includes(q) ||
          ex.chiefComplaint.toLowerCase().includes(q)
        );
      }
      return true;
    });
  }, [examinations, recordStatusFilter, recordSearch]);

  const toggleTooth = (fieldKey: string, tooth: string) => {
    setStructuredValues((prev) => {
      const current = Array.isArray(prev[fieldKey]) ? (prev[fieldKey] as string[]) : [];
      const exists = current.includes(tooth);
      const next = exists ? current.filter((t) => t !== tooth) : [...current, tooth];
      return { ...prev, [fieldKey]: next };
    });
  };

  const renderDynamicField = (field: SpecialtyFormFieldSchema) => {
    const label = isAr ? field.labelAr : field.labelEn;
    const rawVal = structuredValues[field.key];

    if (field.type === 'tooth_selector') {
      const selectedTeeth = Array.isArray(rawVal) ? (rawVal as string[]) : [];
      const renderArchRow = (teeth: string[]) => (
        <div className="flex flex-wrap sm:flex-nowrap items-center gap-1">
          {teeth.map((tooth) => {
            const active = selectedTeeth.includes(tooth);
            return (
              <button
                key={tooth}
                type="button"
                aria-pressed={active}
                aria-label={`${isAr ? 'سن رقم' : 'Tooth'} ${tooth}`}
                onClick={() => toggleTooth(field.key, tooth)}
                className={`min-w-9 h-9 px-1.5 rounded-lg border text-xs font-mono tabular-nums font-semibold transition-colors ${
                  active
                    ? 'bg-[#173D5A] text-white border-[#173D5A] dark:bg-[#4DB7BD] dark:text-slate-950 dark:border-[#4DB7BD]'
                    : 'bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-300 border-slate-200 dark:border-slate-700 hover:border-[#4DB7BD]'
                }`}
              >
                {tooth}
              </button>
            );
          })}
        </div>
      );

      return (
        <div key={field.key} className="sm:col-span-2 space-y-2.5 pt-1">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <label className="text-xs font-semibold text-slate-800 dark:text-slate-200">
              {label} {field.required ? '*' : ''}
              <span className="ms-2 font-normal text-slate-500 dark:text-slate-400 font-mono tabular-nums">
                ({selectedTeeth.length} / {FDI_PERMANENT_TEETH.length})
              </span>
            </label>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() =>
                  setStructuredValues((prev) => ({
                    ...prev,
                    [field.key]: ['13', '12', '11', '21', '22', '23'],
                  }))
                }
                className="px-2.5 py-1 text-xs font-medium rounded-md border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 whitespace-nowrap"
              >
                {isAr ? 'القوس التجميلي العلوي (13–23)' : 'Upper Smile Zone (13–23)'}
              </button>
              {selectedTeeth.length > 0 && (
                <button
                  type="button"
                  onClick={() => setStructuredValues((prev) => ({ ...prev, [field.key]: [] }))}
                  className="px-2.5 py-1 text-xs font-medium rounded-md text-[#DC5252] hover:bg-red-50 dark:hover:bg-red-950/30 whitespace-nowrap"
                >
                  {isAr ? 'مسح التحديد' : 'Clear'}
                </button>
              )}
            </div>
          </div>

          <div
            className="p-3.5 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 space-y-3 overflow-x-auto"
            dir="ltr"
          >
            <div className="space-y-1">
              <div className="text-[11px] text-slate-500 dark:text-slate-400 flex justify-between">
                <span>Upper Right (Q1: 18–11)</span>
                <span>Upper Left (Q2: 21–28)</span>
              </div>
              <div className="flex items-center justify-between gap-3 min-w-[620px]">
                {renderArchRow(UPPER_RIGHT_TEETH)}
                <div className="h-7 w-px bg-slate-300 dark:bg-slate-700 shrink-0" />
                {renderArchRow(UPPER_LEFT_TEETH)}
              </div>
            </div>

            <div className="border-t border-slate-200 dark:border-slate-800 pt-2.5 space-y-1">
              <div className="flex items-center justify-between gap-3 min-w-[620px]">
                {renderArchRow(LOWER_RIGHT_TEETH)}
                <div className="h-7 w-px bg-slate-300 dark:bg-slate-700 shrink-0" />
                {renderArchRow(LOWER_LEFT_TEETH)}
              </div>
              <div className="text-[11px] text-slate-500 dark:text-slate-400 flex justify-between">
                <span>Lower Right (Q4: 48–41)</span>
                <span>Lower Left (Q3: 31–38)</span>
              </div>
            </div>
          </div>
        </div>
      );
    }

    if (field.type === 'pain_scale') {
      const currentNum = typeof rawVal === 'number' ? rawVal : Number(rawVal ?? 0);
      return (
        <div key={field.key} className="sm:col-span-2 space-y-1.5">
          <label className="block text-xs font-semibold text-slate-800 dark:text-slate-200">
            {label}: <span className="font-mono tabular-nums text-[#173D5A] dark:text-[#4DB7BD]">{currentNum}/10</span>
          </label>
          <div className="flex flex-wrap items-center gap-1.5" dir="ltr">
            {[0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10].map((score) => (
              <button
                key={score}
                type="button"
                onClick={() => setStructuredValues((prev) => ({ ...prev, [field.key]: score }))}
                className={`w-9 h-9 rounded-lg border text-xs font-mono tabular-nums font-semibold transition-colors ${
                  currentNum === score
                    ? 'bg-[#173D5A] text-white border-[#173D5A] dark:bg-[#4DB7BD] dark:text-slate-950'
                    : 'bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-300 border-slate-200 dark:border-slate-700 hover:border-[#4DB7BD]'
                }`}
              >
                {score}
              </button>
            ))}
          </div>
        </div>
      );
    }

    if (field.type === 'boolean') {
      const checked = Boolean(rawVal);
      return (
        <div key={field.key} className="flex items-center gap-2.5 pt-2">
          <input
            id={`spec-field-${field.key}`}
            type="checkbox"
            checked={checked}
            onChange={(e) =>
              setStructuredValues((prev) => ({ ...prev, [field.key]: e.target.checked }))
            }
            className="w-4 h-4 rounded border-slate-300 text-[#173D5A] focus:ring-[#4DB7BD]"
          />
          <label
            htmlFor={`spec-field-${field.key}`}
            className="text-xs font-medium text-slate-800 dark:text-slate-200 cursor-pointer"
          >
            {label} {field.required ? '*' : ''}
          </label>
        </div>
      );
    }

    if (field.type === 'select') {
      return (
        <div key={field.key} className="space-y-1.5">
          <label
            htmlFor={`spec-field-${field.key}`}
            className="block text-xs font-semibold text-slate-800 dark:text-slate-200"
          >
            {label} {field.required ? '*' : ''}
          </label>
          <select
            id={`spec-field-${field.key}`}
            value={typeof rawVal === 'string' ? rawVal : ''}
            onChange={(e) =>
              setStructuredValues((prev) => ({ ...prev, [field.key]: e.target.value }))
            }
            className="w-full h-10 px-3 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-xs text-slate-900 dark:text-slate-100"
          >
            <option value="">{isAr ? '— اختر —' : '— Select —'}</option>
            {(field.options ?? []).map((opt) => (
              <option key={opt.value} value={opt.value}>
                {isAr ? opt.labelAr : opt.labelEn}
              </option>
            ))}
          </select>
        </div>
      );
    }

    if (field.type === 'number') {
      return (
        <div key={field.key} className="space-y-1.5">
          <label
            htmlFor={`spec-field-${field.key}`}
            className="block text-xs font-semibold text-slate-800 dark:text-slate-200"
          >
            {label} {field.unit ? `(${field.unit})` : ''} {field.required ? '*' : ''}
          </label>
          <input
            id={`spec-field-${field.key}`}
            type="number"
            min={field.min}
            max={field.max}
            step={field.step ?? 'any'}
            value={rawVal !== undefined && rawVal !== null ? String(rawVal) : ''}
            onChange={(e) =>
              setStructuredValues((prev) => ({
                ...prev,
                [field.key]: e.target.value === '' ? '' : Number(e.target.value),
              }))
            }
            className="w-full h-10 px-3 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-xs font-mono tabular-nums text-slate-900 dark:text-slate-100"
          />
        </div>
      );
    }

    return (
      <div key={field.key} className="space-y-1.5">
        <label
          htmlFor={`spec-field-${field.key}`}
          className="block text-xs font-semibold text-slate-800 dark:text-slate-200"
        >
          {label} {field.unit ? `(${field.unit})` : ''} {field.required ? '*' : ''}
        </label>
        <input
          id={`spec-field-${field.key}`}
          type="text"
          placeholder={isAr ? field.placeholderAr : field.placeholderEn}
          value={typeof rawVal === 'string' ? rawVal : ''}
          onChange={(e) =>
            setStructuredValues((prev) => ({ ...prev, [field.key]: e.target.value }))
          }
          className="w-full h-10 px-3 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-xs text-slate-900 dark:text-slate-100"
        />
      </div>
    );
  };

  if (loadingCatalog) {
    return (
      <div className="space-y-6" aria-busy="true">
        <div className="h-14 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 animate-pulse" />
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
          {[1, 2, 3, 4].map((n) => (
            <div
              key={n}
              className="h-24 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 animate-pulse"
            />
          ))}
        </div>
        <div className="h-80 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 animate-pulse" />
      </div>
    );
  }

  if (catalogError) {
    return (
      <div className="p-6 rounded-xl bg-white dark:bg-slate-900 border border-red-200 dark:border-red-900 text-center space-y-3">
        <p className="text-sm text-[#DC5252] font-medium">{catalogError}</p>
        <button
          type="button"
          onClick={() => void loadCatalogAndDirectory()}
          className="px-4 py-2 text-xs font-semibold rounded-lg bg-[#173D5A] text-white"
        >
          {isAr ? 'إعادة المحاولة' : 'Retry'}
        </button>
      </div>
    );
  }

  return (
    <div className="space-y-6">
      {/* Workspace Header: Dedicated Single-Specialty Clinic vs Multi-Specialty Polyclinic */}
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div className="space-y-1">
          <h1 className="text-2xl font-bold text-[#173D5A] dark:text-white">
            {enabledSpecialties.length === 1 && activeSpecialtyMeta
              ? isAr
                ? `عيادة ${activeSpecialtyMeta.nameAr} — المساحة السريرية التخصصية`
                : `${activeSpecialtyMeta.nameEn} — Dedicated Clinical Workspace`
              : isAr
              ? 'منظومة التخصصات الطبية المتعددة — HAKEEM 2.0'
              : 'Multi-Specialty Clinical Workspace — HAKEEM 2.0'}
          </h1>
          <p className="text-xs text-slate-500 dark:text-slate-400">
            {enabledSpecialties.length === 1 && activeSpecialtyMeta
              ? isAr
                ? `مساحة عمل معزولة ومخصصة بالكامل لنماذج الفحص والقوالب السريرية وتقارير تخصص ${activeSpecialtyMeta.nameAr}`
                : `Isolated clinical workspace tailored exclusively to ${activeSpecialtyMeta.nameEn} examinations, templates, and reports`
              : isAr
              ? `${enabledSpecialties.length} تخصصات مفعلة حالياً من أصل ${catalog.length} تخصصاً طبياً قياسياً · نماذج فحص وقوالب وتقارير مستقلة لكل تخصص`
              : `${enabledSpecialties.length} of ${catalog.length} standardized medical specialties active in this center`}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          {enabledSpecialties.length > 1 && (
            <button
              type="button"
              onClick={() => setShowCoreHub((v) => !v)}
              aria-expanded={showCoreHub}
              className="px-3 py-2 text-xs font-semibold rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-[#173D5A] dark:text-[#4DB7BD] hover:bg-slate-50 dark:hover:bg-slate-800 inline-flex items-center gap-1.5 whitespace-nowrap"
            >
              {showCoreHub ? <ChevronUp className="w-3.5 h-3.5" /> : <ChevronDown className="w-3.5 h-3.5" />}
              <span>
                {isAr
                  ? `تخصصات المركز المفعلة (${enabledSpecialties.length})`
                  : `Center Specialties (${enabledSpecialties.length})`}
              </span>
            </button>
          )}

          <button
            type="button"
            onClick={() => void loadSpecialtyWorkspace(selectedCode)}
            className="px-3 py-2 text-xs font-medium rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 inline-flex items-center gap-1.5 whitespace-nowrap"
          >
            <RefreshCw className="w-3.5 h-3.5" />
            <span>{isAr ? 'تحديث' : 'Refresh'}</span>
          </button>

          {canWriteSettings && (
            <button
              type="button"
              onClick={openActivationManager}
              className="px-4 py-2 text-xs font-semibold rounded-lg bg-[#173D5A] hover:bg-[#102B40] text-white inline-flex items-center gap-2 whitespace-nowrap"
            >
              <Settings2 className="w-3.5 h-3.5 text-[#4DB7BD]" />
              <span>
                {enabledSpecialties.length === 1
                  ? isAr
                    ? 'إعدادات التخصص أو التوسع لمركز متعدد'
                    : 'Specialty Settings & Expansion'
                  : isAr
                  ? `إدارة تخصصات المركز (${enabledSpecialties.length}/12)`
                  : `Manage Center Specialties (${enabledSpecialties.length}/12)`}
              </span>
            </button>
          )}
        </div>
      </div>

      {/* HAKEEM AI PLATFORM (Multi-Specialty Center Hub) — Shown ONLY for Multi-Specialty Centers, scoped to enabled specialties */}
      {showCoreHub && enabledSpecialties.length > 1 && (
        <section
          data-testid="hakeem-core-platform-hub"
          className="rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-5 space-y-5"
        >
          {/* Focal Anchor: HAKEEM CORE (المحرك الأساسي المشترك) */}
          <div className="rounded-xl bg-[#173D5A] text-white p-5 flex flex-wrap items-center justify-between gap-4">
            <div className="space-y-1">
              <div className="text-xs font-mono text-[#4DB7BD]">
                HAKEEM AI PLATFORM · Multi-Specialty Modular Architecture
              </div>
              <h2 className="text-xl font-bold tracking-tight text-white">
                HAKEEM CORE — {isAr ? 'المحرك الأساسي المشترك' : 'Unified Clinical Core Engine'}
              </h2>
              <p className="text-xs text-slate-200 max-w-3xl leading-relaxed">
                {isAr
                  ? 'نواة موحدة لإدارة العيادات والمستأجرين (Multi-Tenant)، الصلاحيات والأمان (RBAC)، السجل الطبي الإلكتروني (EMR)، المواعيد والفوترة، مع وحدات ذكاء طبي تخصصية مستقلة لكل عيادة.'
                  : 'Unified multi-tenant core for RBAC security, EMR, scheduling, and billing, powering 12 plug-and-play Specialty AI clinical modules.'}
              </p>
            </div>
            <div className="text-xs font-mono tabular-nums text-slate-200">
              <span>
                {enabledSpecialties.length}/{catalog.length} {isAr ? 'تخصص مفعل' : 'Active'}
              </span>
              <span className="mx-2">·</span>
              <span>
                {aiModels.length} {isAr ? 'نموذج محكوم' : 'Governed Models'}
              </span>
            </div>
          </div>

          {/* Activated Specialty AI Modular Cards Grid (strictly scoped to enabled clinic specialties) */}
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-3.5">
            {enabledSpecialties.map((spec) => {
              const meta = SPECIALTY_AI_PRESENTATION[spec.code] ?? {
                shortAr: spec.nameAr,
                aiLabelEn: `${spec.code} AI`,
                icon: Stethoscope,
                defaultAiTab: 'specialty_copilot' as AiMedicalCenterTab,
              };
              const SpecIcon = meta.icon;
              const isEnabled = spec.clinicActivation.isEnabled;
              const isCurrent = spec.code === selectedCode;

              return (
                <div
                  key={spec.code}
                  className={`p-3.5 rounded-xl border transition-colors flex flex-col justify-between gap-3 ${
                    isCurrent
                      ? 'border-[#173D5A] dark:border-[#4DB7BD] bg-slate-50/90 dark:bg-slate-800/70'
                      : 'border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-950/60 hover:border-slate-300 dark:hover:border-slate-700'
                  }`}
                >
                  <div className="space-y-1.5">
                    <div className="flex items-start justify-between gap-2">
                      <div>
                        <h3 className="text-sm font-bold text-[#173D5A] dark:text-white">
                          {isAr ? meta.shortAr : spec.nameEn}
                        </h3>
                        <div className="text-xs font-medium text-slate-500 dark:text-slate-400 font-mono">
                          {meta.aiLabelEn}
                        </div>
                      </div>
                      <div className="w-8 h-8 rounded-lg bg-[#173D5A]/8 dark:bg-[#4DB7BD]/15 text-[#173D5A] dark:text-[#4DB7BD] flex items-center justify-center shrink-0">
                        <SpecIcon className="w-4 h-4" />
                      </div>
                    </div>

                    <div className="text-[11px] text-slate-500 dark:text-slate-400 font-mono tabular-nums">
                      <span
                        className={
                          isEnabled
                            ? 'text-[#22A06B] font-semibold'
                            : 'text-slate-400 dark:text-slate-500'
                        }
                      >
                        {isEnabled
                          ? isAr
                            ? 'مفعل'
                            : 'Active'
                          : isAr
                          ? 'غير مفعل'
                          : 'Inactive'}
                      </span>
                      <span className="mx-1.5">·</span>
                      <span>
                        {formatMoney(
                          Number(spec.clinicActivation.defaultConsultationFee),
                          currency,
                        )}
                      </span>
                    </div>
                  </div>

                  <div className="space-y-1.5 pt-2 border-t border-slate-100 dark:border-slate-800/80">
                    <div className="flex items-center gap-1.5">
                      {isEnabled ? (
                        <button
                          type="button"
                          onClick={() => {
                            setSelectedCode(spec.code);
                            setSubTab('overview');
                          }}
                          className={`flex-1 h-8 px-2.5 rounded-lg text-xs font-semibold transition-colors whitespace-nowrap ${
                            isCurrent
                              ? 'bg-[#173D5A] text-white dark:bg-[#4DB7BD] dark:text-slate-950'
                              : 'border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800'
                          }`}
                        >
                          {isAr ? 'فتح العيادة' : 'Workspace'}
                        </button>
                      ) : canWriteSettings ? (
                        <button
                          type="button"
                          onClick={openActivationManager}
                          className="flex-1 h-8 px-2.5 rounded-lg border border-dashed border-slate-300 dark:border-slate-700 text-xs font-medium text-slate-600 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800 whitespace-nowrap"
                        >
                          {isAr ? 'تفعيل بالعيادة' : 'Enable'}
                        </button>
                      ) : null}

                      {onOpenAiCenter && canReadEmr && (
                        <button
                          type="button"
                          aria-label={`${isAr ? 'وحدة AI' : 'Open AI'} — ${isAr ? spec.nameAr : spec.nameEn}`}
                          onClick={() =>
                            onOpenAiCenter(
                              meta.defaultAiTab,
                              spec.code,
                              spec.code === 'DENTISTRY' ? 'SMILE_STUDIO' : undefined,
                              spec.code !== 'DENTISTRY' ? 'DIAGNOSIS_RX' : undefined,
                            )
                          }
                          className="h-8 px-2.5 rounded-lg border border-[#4DB7BD]/60 text-xs font-semibold text-[#173D5A] dark:text-[#4DB7BD] hover:bg-[#4DB7BD]/10 transition-colors whitespace-nowrap"
                        >
                          {isAr ? 'وحدة AI' : 'Open AI'}
                        </button>
                      )}
                    </div>

                    {spec.code === 'DENTISTRY' && onOpenAiCenter && canReadEmr && (
                      <div className="grid grid-cols-3 gap-1">
                        <button
                          type="button"
                          onClick={() => onOpenAiCenter('dental_smile', 'DENTISTRY', 'DENTAL_XRAY_AI')}
                          className="h-7 px-1.5 rounded bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 text-[10px] font-semibold text-slate-700 dark:text-slate-200 whitespace-nowrap"
                        >
                          X-Ray AI
                        </button>
                        <button
                          type="button"
                          onClick={() => onOpenAiCenter('dental_smile', 'DENTISTRY', 'FDI_CHART_PLANNER')}
                          className="h-7 px-1.5 rounded bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 text-[10px] font-semibold text-slate-700 dark:text-slate-200 whitespace-nowrap"
                        >
                          FDI 32
                        </button>
                        <button
                          type="button"
                          onClick={() => onOpenAiCenter('dental_smile', 'DENTISTRY', 'ORTHO_SIMULATION')}
                          className="h-7 px-1.5 rounded bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 text-[10px] font-semibold text-slate-700 dark:text-slate-200 whitespace-nowrap"
                        >
                          Ortho AI
                        </button>
                      </div>
                    )}

                    {spec.code !== 'DENTISTRY' && onOpenAiCenter && canReadEmr && (
                      <div className="grid grid-cols-3 gap-1">
                        <button
                          type="button"
                          aria-label={`${isAr ? 'قراءة أشعة AI' : 'Scan AI'} — ${isAr ? spec.nameAr : spec.nameEn}`}
                          onClick={() =>
                            onOpenAiCenter('specialty_studio', spec.code, undefined, 'IMAGING_READER')
                          }
                          className="h-7 px-1.5 rounded bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 text-[10px] font-semibold text-slate-700 dark:text-slate-200 whitespace-nowrap"
                        >
                          {isAr ? 'أشعة AI' : 'Scan AI'}
                        </button>
                        <button
                          type="button"
                          aria-label={`${isAr ? 'تشخيص سريري AI' : 'Diagnosis AI'} — ${isAr ? spec.nameAr : spec.nameEn}`}
                          onClick={() =>
                            onOpenAiCenter('specialty_studio', spec.code, undefined, 'DIAGNOSIS_RX')
                          }
                          className="h-7 px-1.5 rounded bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 text-[10px] font-semibold text-slate-700 dark:text-slate-200 whitespace-nowrap"
                        >
                          {isAr ? 'تشخيص AI' : 'Diag AI'}
                        </button>
                        <button
                          type="button"
                          aria-label={`${isAr ? 'اقتراح أدوية وروشتة AI' : 'Smart Rx AI'} — ${isAr ? spec.nameAr : spec.nameEn}`}
                          onClick={() =>
                            onOpenAiCenter('specialty_studio', spec.code, undefined, 'DIAGNOSIS_RX')
                          }
                          className="h-7 px-1.5 rounded bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 text-[10px] font-semibold text-slate-700 dark:text-slate-200 whitespace-nowrap"
                        >
                          {isAr ? 'أدوية AI' : 'Smart Rx'}
                        </button>
                      </div>
                    )}
                  </div>
                </div>
              );
            })}
          </div>

          {/* Shared Core Engines Across All Specialties (المحركات المشتركة لجميع التخصصات) */}
          <div className="pt-4 border-t border-slate-200 dark:border-slate-800 flex flex-wrap items-center justify-between gap-3">
            <div className="text-xs font-bold text-[#173D5A] dark:text-white">
              {isAr
                ? 'المحركات المشتركة لجميع التخصصات (Shared Core Engines):'
                : 'Shared Core Engines Across All Specialties:'}
            </div>

            <div className="flex flex-wrap items-center gap-2">
              {onOpenAiCenter && canReadEmr && (
                <button
                  type="button"
                  onClick={() => onOpenAiCenter('specialty_copilot', selectedCode)}
                  className="h-8 px-3 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 hover:bg-slate-100 dark:hover:bg-slate-800 text-xs font-semibold text-slate-800 dark:text-slate-200 inline-flex items-center gap-1.5 whitespace-nowrap"
                >
                  <Bot className="w-3.5 h-3.5 text-[#4DB7BD]" />
                  <span>AI Medical Assistant</span>
                </button>
              )}
              {onOpenAiCenter && canReadEmr && (
                <button
                  type="button"
                  onClick={() => onOpenAiCenter('imaging_center', selectedCode)}
                  className="h-8 px-3 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 hover:bg-slate-100 dark:hover:bg-slate-800 text-xs font-semibold text-slate-800 dark:text-slate-200 inline-flex items-center gap-1.5 whitespace-nowrap"
                >
                  <ScanLine className="w-3.5 h-3.5 text-[#4DB7BD]" />
                  <span>Medical Image Analysis</span>
                </button>
              )}
              {onOpenAiCenter && canReadEmr && (
                <button
                  type="button"
                  onClick={() => onOpenAiCenter('specialty_workbench', selectedCode)}
                  className="h-8 px-3 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 hover:bg-slate-100 dark:hover:bg-slate-800 text-xs font-semibold text-slate-800 dark:text-slate-200 inline-flex items-center gap-1.5 whitespace-nowrap"
                >
                  <FlaskConical className="w-3.5 h-3.5 text-[#4DB7BD]" />
                  <span>Clinical Decision Support</span>
                </button>
              )}
              {onNavigateSection && (
                <button
                  type="button"
                  onClick={() => onNavigateSection('patients')}
                  className="h-8 px-3 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 hover:bg-slate-100 dark:hover:bg-slate-800 text-xs font-semibold text-slate-800 dark:text-slate-200 inline-flex items-center gap-1.5 whitespace-nowrap"
                >
                  <Users className="w-3.5 h-3.5 text-[#4DB7BD]" />
                  <span>Patient Records & EMR</span>
                </button>
              )}
              {onNavigateSection && (
                <button
                  type="button"
                  onClick={() => onNavigateSection('reports')}
                  className="h-8 px-3 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 hover:bg-slate-100 dark:hover:bg-slate-800 text-xs font-semibold text-slate-800 dark:text-slate-200 inline-flex items-center gap-1.5 whitespace-nowrap"
                >
                  <BarChart3 className="w-3.5 h-3.5 text-[#4DB7BD]" />
                  <span>Reports & Analytics</span>
                </button>
              )}
            </div>
          </div>
        </section>
      )}

      {/* Activated Specialties Switcher Bar (shown only when clinic has 2+ active specialties) */}
      {enabledSpecialties.length > 1 && (
        <div
          role="tablist"
          aria-label={isAr ? 'التخصصات الطبية المفعلة' : 'Active Medical Specialties'}
          className="flex items-center gap-1.5 overflow-x-auto pb-1 no-scrollbar border-b border-slate-200 dark:border-slate-800"
        >
          {enabledSpecialties.map((spec) => {
            const active = spec.code === selectedCode;
            return (
              <button
                key={spec.code}
                type="button"
                role="tab"
                aria-selected={active}
                onClick={() => setSelectedCode(spec.code)}
                className={`px-3.5 py-2.5 text-xs font-semibold rounded-t-lg border-b-2 transition-colors whitespace-nowrap shrink-0 ${
                  active
                    ? 'border-[#173D5A] dark:border-[#4DB7BD] text-[#173D5A] dark:text-[#4DB7BD] bg-white dark:bg-slate-900'
                    : 'border-transparent text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
                }`}
              >
                {isAr ? spec.nameAr : spec.nameEn}
              </button>
            );
          })}
        </div>
      )}

      {/* Active Specialty Context Banner & Segmented Sub-Navigation */}
      {activeSpecialtyMeta && (
        <div className="p-5 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 space-y-4">
          <div className="flex flex-wrap items-start justify-between gap-4">
            <div className="space-y-1 max-w-3xl">
              <div className="text-xs text-slate-500 dark:text-slate-400">
                <span>{activeSpecialtyMeta.code}</span>
                <span className="mx-1.5" aria-hidden="true">
                  ·
                </span>
                <span className="font-mono tabular-nums">
                  {formatMoney(
                    Number(activeSpecialtyMeta.clinicActivation.defaultConsultationFee),
                    currency,
                  )}
                </span>
                <span className="mx-1.5" aria-hidden="true">
                  ·
                </span>
                <span className="font-mono tabular-nums">
                  {activeSpecialtyMeta.clinicActivation.defaultDurationMin} {isAr ? 'دقيقة للكشف' : 'min slot'}
                </span>
              </div>
              <h2 className="text-lg font-bold text-[#173D5A] dark:text-white">
                {isAr ? activeSpecialtyMeta.nameAr : activeSpecialtyMeta.nameEn}
              </h2>
              <p className="text-xs text-slate-600 dark:text-slate-300 leading-relaxed">
                {isAr ? activeSpecialtyMeta.descriptionAr : activeSpecialtyMeta.descriptionEn}
              </p>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              {onOpenAiCenter && canReadEmr && activeSpecialtyMeta.code === 'DENTISTRY' && (
                <>
                  <button
                    type="button"
                    onClick={() => onOpenAiCenter('dental_smile', 'DENTISTRY', 'SMILE_STUDIO')}
                    className="px-3.5 py-2 text-xs font-semibold rounded-lg bg-[#173D5A] text-white hover:bg-[#102B40] transition-colors whitespace-nowrap"
                  >
                    {isAr ? 'استوديو AI Smile Design' : 'Open AI Smile Design'}
                  </button>
                  <button
                    type="button"
                    onClick={() => onOpenAiCenter('dental_smile', 'DENTISTRY', 'ORTHO_SIMULATION')}
                    className="px-3.5 py-2 text-xs font-semibold rounded-lg border border-slate-200 dark:border-slate-700 text-slate-800 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 transition-colors whitespace-nowrap"
                  >
                    {isAr ? 'محاكاة تقويم الأسنان AI' : 'AI Orthodontic Sim'}
                  </button>
                </>
              )}
              {onOpenAiCenter && canReadEmr && activeSpecialtyMeta.code !== 'DENTISTRY' && (
                <>
                  <button
                    type="button"
                    onClick={() =>
                      onOpenAiCenter(
                        'specialty_studio',
                        activeSpecialtyMeta.code,
                        undefined,
                        'DIAGNOSIS_RX',
                      )
                    }
                    className="px-3.5 py-2 text-xs font-semibold rounded-lg bg-[#173D5A] text-white hover:bg-[#102B40] transition-colors inline-flex items-center gap-1.5 whitespace-nowrap"
                  >
                    <Pill className="w-3.5 h-3.5 text-[#4DB7BD]" />
                    <span>
                      {isAr
                        ? 'التشخيص الذكي واقتراح الأدوية AI'
                        : 'AI Diagnosis & Smart Rx'}
                    </span>
                  </button>
                  <button
                    type="button"
                    onClick={() =>
                      onOpenAiCenter(
                        'specialty_studio',
                        activeSpecialtyMeta.code,
                        undefined,
                        'IMAGING_READER',
                      )
                    }
                    className="px-3.5 py-2 text-xs font-semibold rounded-lg border border-slate-200 dark:border-slate-700 text-slate-800 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 transition-colors inline-flex items-center gap-1.5 whitespace-nowrap"
                  >
                    <ScanLine className="w-3.5 h-3.5 text-[#4DB7BD]" />
                    <span>
                      {isAr ? 'قراءة وفحص الأشعة AI' : 'AI Medical Scan Reader'}
                    </span>
                  </button>
                  <button
                    type="button"
                    onClick={() =>
                      onOpenAiCenter(
                        'specialty_studio',
                        activeSpecialtyMeta.code,
                        undefined,
                        'CALCULATORS',
                      )
                    }
                    className="px-3.5 py-2 text-xs font-semibold rounded-lg border border-slate-200 dark:border-slate-700 text-slate-800 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 transition-colors inline-flex items-center gap-1.5 whitespace-nowrap"
                  >
                    <FlaskConical className="w-3.5 h-3.5 text-[#4DB7BD]" />
                    <span>{isAr ? 'الحاسبات التخصصية' : 'Specialty Calculators'}</span>
                  </button>
                </>
              )}
              {onOpenAiCenter && canReadEmr && (
                <button
                  type="button"
                  onClick={() => onOpenAiCenter('voice_scribe', activeSpecialtyMeta.code)}
                  className="px-3.5 py-2 text-xs font-semibold rounded-lg border border-slate-200 dark:border-slate-700 text-slate-800 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 transition-colors inline-flex items-center gap-1.5 whitespace-nowrap"
                >
                  <Mic className="w-3.5 h-3.5 text-[#4DB7BD]" />
                  <span>{isAr ? 'الإملاء الصوتي السريري' : 'Voice Scribe'}</span>
                </button>
              )}
              {onOpenAiCenter && canReadEmr && (
                <button
                  type="button"
                  onClick={() =>
                    onOpenAiCenter(
                      activeSpecialtyMeta.supportsImaging ? 'imaging_center' : 'specialty_copilot',
                      activeSpecialtyMeta.code,
                    )
                  }
                  className="px-3.5 py-2 text-xs font-semibold rounded-lg border border-slate-200 dark:border-slate-700 text-slate-800 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 transition-colors whitespace-nowrap"
                >
                  {activeSpecialtyMeta.supportsImaging
                    ? isAr
                      ? 'مركز الصور والأشعة'
                      : 'Medical Imaging'
                    : isAr
                    ? 'المساعد السريري AI'
                    : 'Clinical Copilot'}
                </button>
              )}
              {canWriteEmr && (
                <button
                  type="button"
                  onClick={() => setSubTab('exam_form')}
                  className="px-4 py-2 text-xs font-semibold rounded-lg bg-[#4DB7BD] text-[#0F293D] hover:bg-[#38989E] hover:text-white transition-colors inline-flex items-center gap-1.5 whitespace-nowrap"
                >
                  <FilePlus2 className="w-4 h-4" />
                  <span>{isAr ? 'بدء فحص سريري جديد' : 'New Specialty Exam'}</span>
                </button>
              )}
            </div>
          </div>

          {/* Segmented Sub-Views */}
          <div className="flex flex-wrap items-center gap-1 p-1 bg-slate-100 dark:bg-slate-950 rounded-lg w-fit max-w-full overflow-x-auto">
            {[
              {
                id: 'overview' as WorkspaceSubTab,
                label: isAr ? 'لوحة التخصص' : 'Specialty Dashboard',
                visible: true,
              },
              {
                id: 'exam_form' as WorkspaceSubTab,
                label: isAr ? 'نموذج الفحص التخصصي' : 'Examination Form',
                visible: canWriteEmr,
              },
              {
                id: 'templates' as WorkspaceSubTab,
                label: isAr
                  ? `قوالب الفحص (${templates.length})`
                  : `Templates (${templates.length})`,
                visible: true,
              },
              {
                id: 'records' as WorkspaceSubTab,
                label: isAr
                  ? `السجلات والتقارير (${examinations.length})`
                  : `Clinical Records (${examinations.length})`,
                visible: canReadEmr,
              },
              {
                id: 'imaging_ai' as WorkspaceSubTab,
                label: isAr ? 'الصور الطبية وحوكمة الذكاء' : 'Imaging & AI Governance',
                visible: true,
              },
            ]
              .filter((t) => t.visible)
              .map((tab) => (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => setSubTab(tab.id)}
                  className={`px-3.5 py-1.5 text-xs font-semibold rounded-md transition-colors whitespace-nowrap shrink-0 ${
                    subTab === tab.id
                      ? 'bg-white dark:bg-slate-800 text-[#173D5A] dark:text-white shadow-xs'
                      : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
                  }`}
                >
                  {tab.label}
                </button>
              ))}
          </div>
        </div>
      )}

      {/* SUB-VIEW 1: INDEPENDENT SPECIALTY DASHBOARD */}
      {subTab === 'overview' && (
        <div className="space-y-6">
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
            <div className="p-4 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800">
              <div className="flex items-center justify-between text-xs text-slate-500 dark:text-slate-400">
                <span>{isAr ? 'إجمالي الفحوصات التخصصية' : 'Total Specialty Exams'}</span>
                <ClipboardCheck className="w-4 h-4 text-[#4DB7BD]" />
              </div>
              <div className="mt-2 text-2xl font-bold font-mono tabular-nums text-[#173D5A] dark:text-white">
                {dashboard?.kpis.totalExaminations ?? 0}
              </div>
              <div className="mt-1 text-xs text-slate-500 dark:text-slate-400 font-mono tabular-nums">
                {isAr ? 'معتمد:' : 'Approved:'} {dashboard?.kpis.approvedExaminations ?? 0} ·{' '}
                {isAr ? 'مسودة:' : 'Draft:'} {dashboard?.kpis.draftExaminations ?? 0}
              </div>
            </div>

            <div className="p-4 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800">
              <div className="flex items-center justify-between text-xs text-slate-500 dark:text-slate-400">
                <span>{isAr ? 'مرضى التخصص' : 'Specialty Patients'}</span>
                <Users className="w-4 h-4 text-[#4DB7BD]" />
              </div>
              <div className="mt-2 text-2xl font-bold font-mono tabular-nums text-[#173D5A] dark:text-white">
                {dashboard?.kpis.uniquePatientsCount ?? 0}
              </div>
              <div className="mt-1 text-xs text-slate-500 dark:text-slate-400">
                {isAr ? 'ملفات مرضى مرتبطة بهذا التخصص' : 'Unique patient charts'}
              </div>
            </div>

            <div className="p-4 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800">
              <div className="flex items-center justify-between text-xs text-slate-500 dark:text-slate-400">
                <span>{isAr ? 'قوالب الفحص الجاهزة' : 'Clinical Templates'}</span>
                <FileText className="w-4 h-4 text-[#22A06B]" />
              </div>
              <div className="mt-2 text-2xl font-bold font-mono tabular-nums text-[#173D5A] dark:text-white">
                {dashboard?.kpis.templatesCount ?? templates.length}
              </div>
              <div className="mt-1 text-xs text-slate-500 dark:text-slate-400">
                {isAr ? 'قياسية ومخصصة للعيادة' : 'System & clinic custom'}
              </div>
            </div>

            <div className="p-4 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800">
              <div className="flex items-center justify-between text-xs text-slate-500 dark:text-slate-400">
                <span>{isAr ? 'الوحدات البرمجية للتخصص' : 'Modular Units'}</span>
                <Layers className="w-4 h-4 text-[#4DB7BD]" />
              </div>
              <div className="mt-2 text-2xl font-bold font-mono tabular-nums text-[#173D5A] dark:text-white">
                {dashboard?.modules.length ?? activeSpecialtyMeta?.modules.length ?? 0}
              </div>
              <div className="mt-1 text-xs text-slate-500 dark:text-slate-400">
                {isAr ? 'بنية Modular متوسعة' : 'Plug-and-play modules'}
              </div>
            </div>
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
            {/* Recent Specialty Encounters */}
            <section className="lg:col-span-8 p-5 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800">
              <div className="flex items-center justify-between mb-4">
                <h3 className="text-base font-bold text-[#173D5A] dark:text-white">
                  {isAr ? 'أحدث الفحوصات السريرية في هذا التخصص' : 'Recent Specialty Clinical Encounters'}
                </h3>
                {canReadEmr && examinations.length > 0 && (
                  <button
                    type="button"
                    onClick={() => setSubTab('records')}
                    className="text-xs font-semibold text-[#173D5A] dark:text-[#4DB7BD] hover:underline"
                  >
                    {isAr ? 'عرض جميع السجلات' : 'View All'}
                  </button>
                )}
              </div>

              {!canReadEmr ? (
                <div className="py-8 text-center text-xs text-slate-500 dark:text-slate-400">
                  {isAr
                    ? 'تفاصيل التشخيصات السريرية محمية بصلاحية السجل الطبي (emr:read) حفاظاً على سرية بيانات المرضى.'
                    : 'Clinical encounter diagnoses require EMR read permission.'}
                </div>
              ) : loadingSpecialty ? (
                <div className="py-8 text-center text-xs text-slate-500">
                  {isAr ? 'جاري تحميل السجلات...' : 'Loading encounters...'}
                </div>
              ) : (dashboard?.recentExaminations.length ?? 0) === 0 ? (
                <div className="py-8 text-center space-y-3">
                  <p className="text-xs text-slate-500 dark:text-slate-400">
                    {isAr
                      ? 'لا توجد فحوصات مسجلة بعد في هذا التخصص داخل عيادتك.'
                      : 'No clinical examinations recorded in this specialty yet.'}
                  </p>
                  {canWriteEmr && (
                    <button
                      type="button"
                      onClick={() => setSubTab('exam_form')}
                      className="px-4 py-2 text-xs font-semibold rounded-lg bg-[#173D5A] text-white"
                    >
                      {isAr ? 'تسجيل أول فحص تخصصي' : 'Record First Examination'}
                    </button>
                  )}
                </div>
              ) : (
                <div className="divide-y divide-slate-100 dark:divide-slate-800">
                  {dashboard?.recentExaminations.map((rec) => (
                    <div
                      key={rec.id}
                      className="py-3 flex flex-wrap items-start justify-between gap-3 text-xs"
                    >
                      <div className="space-y-1 min-w-0 flex-1">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="font-bold text-slate-900 dark:text-slate-100">
                            {rec.patientName}
                          </span>
                          <span className="text-slate-400" aria-hidden="true">
                            ·
                          </span>
                          <span className="font-mono tabular-nums text-slate-500">{rec.patientMrn}</span>
                          <span className="text-slate-400" aria-hidden="true">
                            ·
                          </span>
                          <span
                            className={`font-semibold ${
                              rec.encounterStatus === 'DOCTOR_APPROVED'
                                ? 'text-[#22A06B]'
                                : 'text-[#E6A23C]'
                            }`}
                          >
                            {rec.encounterStatus === 'DOCTOR_APPROVED'
                              ? isAr
                                ? 'معتمد طبياً'
                                : 'Doctor Approved'
                              : isAr
                              ? 'مسودة للمراجعة'
                              : 'Draft'}
                          </span>
                        </div>
                        <div className="text-slate-700 dark:text-slate-200 font-medium">
                          {rec.diagnosisText}
                        </div>
                        {rec.reportSummaryAr && (
                          <div className="text-slate-500 dark:text-slate-400 truncate max-w-2xl">
                            {rec.reportSummaryAr}
                          </div>
                        )}
                      </div>
                      <div className="text-end text-slate-500 dark:text-slate-400 shrink-0 space-y-0.5">
                        <div>{rec.doctorName}</div>
                        <div className="font-mono tabular-nums text-[11px]">
                          {new Date(rec.createdAt).toLocaleDateString(isAr ? 'ar-EG' : 'en-US')}
                        </div>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </section>

            {/* Specialty Doctors & Quick Templates */}
            <section className="lg:col-span-4 p-5 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 space-y-4">
              <div className="flex items-center justify-between">
                <h3 className="text-base font-bold text-[#173D5A] dark:text-white">
                  {isAr ? 'أطباء وقوالب التخصص' : 'Physicians & Quick Templates'}
                </h3>
                <Stethoscope className="w-4 h-4 text-[#4DB7BD]" />
              </div>

              <div className="divide-y divide-slate-100 dark:divide-slate-800">
                {(dashboard?.doctors ?? []).map((doc) => (
                  <div key={doc.id} className="py-2.5 text-xs space-y-0.5">
                    <div className="font-semibold text-slate-900 dark:text-slate-100">
                      {doc.fullName}
                    </div>
                    <div className="text-slate-500 dark:text-slate-400">
                      {doc.qualification} ·{' '}
                      <span className="font-mono tabular-nums">
                        {formatMoney(Number(doc.consultationFee), currency)}
                      </span>
                    </div>
                  </div>
                ))}
              </div>

              {canWriteEmr && templates.length > 0 && (
                <div className="pt-3 border-t border-slate-200 dark:border-slate-800 space-y-2">
                  <div className="text-xs font-semibold text-slate-700 dark:text-slate-300">
                    {isAr ? 'بدء فحص سريع باستخدام قالب:' : 'Quick Start from Template:'}
                  </div>
                  {templates.slice(0, 3).map((tpl) => (
                    <button
                      key={tpl.id}
                      type="button"
                      onClick={() => applyTemplateToForm(tpl)}
                      className="w-full text-start px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-800 hover:border-[#4DB7BD] text-xs font-medium text-slate-800 dark:text-slate-200 transition-colors flex items-center justify-between gap-2"
                    >
                      <span className="truncate">{isAr ? tpl.titleAr : tpl.titleEn}</span>
                      <span className="text-[#4DB7BD] shrink-0">{isAr ? 'تطبيق' : 'Apply'}</span>
                    </button>
                  ))}
                </div>
              )}
            </section>
          </div>
        </div>
      )}

      {/* SUB-VIEW 2: DYNAMIC SPECIALTY EXAMINATION FORM */}
      {subTab === 'exam_form' && canWriteEmr && activeSpecialtyMeta && (
        <div className="p-6 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 space-y-6">
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-200 dark:border-slate-800 pb-4">
            <div>
              <h3 className="text-base font-bold text-[#173D5A] dark:text-white">
                {isAr
                  ? `نموذج الفحص السريري التخصصي — ${activeSpecialtyMeta.nameAr}`
                  : `Structured Clinical Examination — ${activeSpecialtyMeta.nameEn}`}
              </h3>
              <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                {isAr
                  ? 'يتم التحقق من جميع الحقول التخصصية وحفظها بعزل كامل للعيادة مع إمكانية الاعتماد المباشر في السجل الطبي الموحد.'
                  : 'Validated against specialty clinical schema with strict multi-tenant EMR synchronization.'}
              </p>
            </div>

            {templates.length > 0 && (
              <div className="flex items-center gap-2">
                <label htmlFor="quick-tpl-select" className="text-xs font-medium text-slate-600 dark:text-slate-300">
                  {isAr ? 'تعبئة من قالب:' : 'Load Template:'}
                </label>
                <select
                  id="quick-tpl-select"
                  value={appliedTemplateId ?? ''}
                  onChange={(e) => {
                    const id = Number(e.target.value);
                    const found = templates.find((t) => t.id === id);
                    if (found) applyTemplateToForm(found);
                  }}
                  className="h-9 px-3 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-xs text-slate-900 dark:text-slate-100"
                >
                  <option value="">{isAr ? '— اختر قالب فحص جاهز —' : '— Choose template —'}</option>
                  {templates.map((t) => (
                    <option key={t.id} value={t.id}>
                      {isAr ? t.titleAr : t.titleEn}
                    </option>
                  ))}
                </select>
              </div>
            )}
          </div>

          {/* Patient & Doctor Selection */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div className="space-y-1.5">
              <label
                htmlFor="spec-exam-patient"
                className="block text-xs font-semibold text-slate-800 dark:text-slate-200"
              >
                {isAr ? 'المريض *' : 'Patient *'}
              </label>
              <select
                id="spec-exam-patient"
                value={patientId}
                onChange={(e) => setPatientId(e.target.value)}
                className="w-full h-10 px-3 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-xs text-slate-900 dark:text-slate-100"
              >
                <option value="">{isAr ? '— اختر المريض —' : '— Select Patient —'}</option>
                {patientsList.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.fullName} ({p.mrn})
                  </option>
                ))}
              </select>
            </div>

            <div className="space-y-1.5">
              <label
                htmlFor="spec-exam-doctor"
                className="block text-xs font-semibold text-slate-800 dark:text-slate-200"
              >
                {isAr ? 'الطبيب الفاحص *' : 'Examining Doctor *'}
              </label>
              <select
                id="spec-exam-doctor"
                value={doctorId}
                onChange={(e) => setDoctorId(e.target.value)}
                className="w-full h-10 px-3 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-xs text-slate-900 dark:text-slate-100"
              >
                <option value="">{isAr ? '— اختر الطبيب —' : '— Select Doctor —'}</option>
                {doctorsList.map((d) => (
                  <option key={d.id} value={d.id}>
                    {d.fullName} — {d.qualification}
                  </option>
                ))}
              </select>
            </div>
          </div>

          {/* Dynamic Specialty-Specific Structured Fields */}
          <div className="space-y-3 pt-2 border-t border-slate-100 dark:border-slate-800">
            <h4 className="text-xs font-bold text-[#173D5A] dark:text-[#4DB7BD]">
              {isAr
                ? `المؤشرات والقياسات التخصصية (${activeSpecialtyMeta.nameAr})`
                : `Specialty-Specific Clinical Measurements (${activeSpecialtyMeta.nameEn})`}
            </h4>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              {activeSpecialtyMeta.formSchema.map((field) => renderDynamicField(field))}
            </div>
          </div>

          {/* Standard Clinical Narrative Sections */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 pt-2 border-t border-slate-100 dark:border-slate-800">
            <div className="space-y-1.5">
              <label
                htmlFor="spec-chief-complaint"
                className="block text-xs font-semibold text-slate-800 dark:text-slate-200"
              >
                {isAr ? 'الشكوى الرئيسية للمريض *' : 'Chief Complaint *'}
              </label>
              <textarea
                id="spec-chief-complaint"
                rows={3}
                value={chiefComplaint}
                onChange={(e) => setChiefComplaint(e.target.value)}
                placeholder={isAr ? 'وصف الشكوى ومدة الأعراض...' : 'Patient complaint & duration...'}
                className="w-full p-3 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-xs text-slate-900 dark:text-slate-100"
              />
            </div>

            <div className="space-y-1.5">
              <label
                htmlFor="spec-clinical-exam"
                className="block text-xs font-semibold text-slate-800 dark:text-slate-200"
              >
                {isAr ? 'تفاصيل الفحص السريري التخصصي *' : 'Clinical Examination Findings *'}
              </label>
              <textarea
                id="spec-clinical-exam"
                rows={3}
                value={clinicalExamination}
                onChange={(e) => setClinicalExamination(e.target.value)}
                placeholder={isAr ? 'العلامات السريرية المرصودة...' : 'Objective clinical findings...'}
                className="w-full p-3 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-xs text-slate-900 dark:text-slate-100"
              />
            </div>

            {/* Inline AI Diagnosis & Smart Prescription Assistant inside Exam Form */}
            <div className="sm:col-span-2 p-4 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 space-y-3 text-xs">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div className="space-y-0.5">
                  <div className="font-bold text-[#173D5A] dark:text-white">
                    {isAr
                      ? 'مساعد التشخيص التفريقي واقتراح الأدوية بالذكاء الاصطناعي'
                      : 'Inline AI Differential Diagnosis & Medication Recommender'}
                  </div>
                  <p className="text-slate-500 dark:text-slate-400">
                    {isAr
                      ? 'يحلل الشكوى والقياسات التخصصية المدخلة أعلاه ويقترح كود ICD-10 والأدوية المفحوصة ضد حساسيات المريض'
                      : 'Analyzes complaint & entered measurements to suggest ICD-10 diagnosis and safety-screened medications'}
                  </p>
                </div>

                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    disabled={runningInlineAiAssist || !patientId}
                    onClick={async () => {
                      if (!patientId) {
                        onNotify('يرجى اختيار المريض أولاً.', 'error');
                        return;
                      }
                      const structuredLines = buildSpecialtyStructuredReportLines(
                        selectedCode,
                        structuredValues,
                        language,
                      );
                      const effectiveComplaint =
                        chiefComplaint.trim() ||
                        (isAr
                          ? `مراجعة سريرية في عيادة ${activeSpecialtyMeta.nameAr}`
                          : `Clinical consultation in ${activeSpecialtyMeta.nameEn}`);
                      const effectiveFindings =
                        clinicalExamination.trim() ||
                        structuredLines.join(' · ') ||
                        effectiveComplaint;

                      setRunningInlineAiAssist(true);
                      try {
                        const res = await apiFetch<{
                          clinicalPlan: {
                            primaryDiagnosis: {
                              diagnosisText: string;
                              icd10Code: string;
                              clinicalReasoning: string;
                            };
                            redFlags: string[];
                            suggestedMedications: EnrichedMedicationSuggestion[];
                            nonPharmacologicalPlan: string[];
                            followUpSchedule: string;
                          };
                        }>('/api/ai-engine/specialty-suite/diagnose-and-prescribe', {
                          method: 'POST',
                          body: JSON.stringify({
                            patientId: Number(patientId),
                            specialtyCode: selectedCode,
                            chiefComplaint: effectiveComplaint,
                            clinicalFindings: effectiveFindings,
                            measurementsSummary: structuredLines.join(' · ') || undefined,
                            language,
                          }),
                        });
                        setInlineAiAssistDraft(res.clinicalPlan);
                        onNotify(
                          isAr
                            ? 'تم توليد مقترح التشخيص والأدوية؛ راجعه واضغط "تطبيق في نموذج الفحص" لإدراجه.'
                            : 'Generated AI diagnosis and medication suggestions.',
                        );
                      } catch (err) {
                        onNotify(
                          err instanceof Error ? err.message : 'تعذر تشغيل مساعد التشخيص الذكي.',
                          'error',
                        );
                      } finally {
                        setRunningInlineAiAssist(false);
                      }
                    }}
                    className="h-9 px-3.5 rounded-lg bg-[#173D5A] hover:bg-[#102B40] text-white font-semibold inline-flex items-center gap-1.5 disabled:opacity-50 whitespace-nowrap"
                  >
                    <Bot className="w-3.5 h-3.5 text-[#4DB7BD]" />
                    <span>
                      {runningInlineAiAssist
                        ? isAr
                          ? 'جاري التحليل وفحص الأدوية...'
                          : 'Analyzing...'
                        : isAr
                        ? 'اقتراح التشخيص والأدوية AI'
                        : 'Suggest Diagnosis & Medications AI'}
                    </span>
                  </button>

                  {onOpenAiCenter && canReadEmr && (
                    <button
                      type="button"
                      onClick={() =>
                        onOpenAiCenter(
                          selectedCode === 'DENTISTRY' ? 'dental_smile' : 'specialty_studio',
                          selectedCode,
                          selectedCode === 'DENTISTRY' ? 'DENTAL_XRAY_AI' : undefined,
                          selectedCode !== 'DENTISTRY' ? 'IMAGING_READER' : undefined,
                        )
                      }
                      className="h-9 px-3 rounded-lg border border-slate-300 dark:border-slate-700 text-slate-800 dark:text-slate-200 hover:bg-white dark:hover:bg-slate-900 font-semibold inline-flex items-center gap-1.5 whitespace-nowrap"
                    >
                      <ScanLine className="w-3.5 h-3.5 text-[#4DB7BD]" />
                      <span>{isAr ? 'فتح قارئ الأشعة AI' : 'Open Scan Reader AI'}</span>
                    </button>
                  )}
                </div>
              </div>

              {inlineAiAssistDraft && (
                <div className="p-3.5 rounded-lg bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 space-y-2.5">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="font-bold text-[#173D5A] dark:text-[#4DB7BD]">
                      {inlineAiAssistDraft.primaryDiagnosis.diagnosisText} (
                      <span className="font-mono">
                        {inlineAiAssistDraft.primaryDiagnosis.icd10Code}
                      </span>
                      )
                    </div>
                    <button
                      type="button"
                      onClick={() => {
                        setDiagnosisCode(inlineAiAssistDraft.primaryDiagnosis.icd10Code);
                        setDiagnosisText(inlineAiAssistDraft.primaryDiagnosis.diagnosisText);
                        setClinicalAssessment(
                          inlineAiAssistDraft.primaryDiagnosis.clinicalReasoning,
                        );
                        const safeMeds = inlineAiAssistDraft.suggestedMedications.filter(
                          (m) => m.safetyStatus !== 'CRITICAL_BLOCKED',
                        );
                        const medsLines = safeMeds.map(
                          (m, i) =>
                            `${i + 1}) ${m.drugName} — ${m.dosage} · ${m.frequency} · ${m.duration} (${m.route})`,
                        );
                        const combinedPlan = [
                          ...medsLines,
                          ...inlineAiAssistDraft.nonPharmacologicalPlan,
                          inlineAiAssistDraft.followUpSchedule
                            ? `المتابعة: ${inlineAiAssistDraft.followUpSchedule}`
                            : '',
                        ]
                          .filter(Boolean)
                          .join('\n');
                        setTreatmentPlan(combinedPlan);
                        onNotify(
                          isAr
                            ? 'تم إدراج التشخيص وكود ICD-10 والأدوية الآمنة في نموذج الفحص لمراجعة الطبيب.'
                            : 'Populated diagnosis and safe medications into exam form.',
                        );
                      }}
                      className="h-8 px-3 rounded-lg bg-[#22A06B] hover:bg-emerald-700 text-white font-semibold whitespace-nowrap"
                    >
                      {isAr
                        ? 'تطبيق التشخيص والأدوية في نموذج الفحص'
                        : 'Apply Diagnosis & Medications to Form'}
                    </button>
                  </div>

                  <p className="text-slate-700 dark:text-slate-300">
                    {inlineAiAssistDraft.primaryDiagnosis.clinicalReasoning}
                  </p>

                  {inlineAiAssistDraft.suggestedMedications.length > 0 && (
                    <div className="space-y-1 pt-1 border-t border-slate-100 dark:border-slate-800">
                      <div className="font-semibold text-slate-800 dark:text-slate-200">
                        {isAr ? 'الأدوية المقترحة وفحص السلامة:' : 'Suggested Medications:'}
                      </div>
                      {inlineAiAssistDraft.suggestedMedications.map((m, idx) => (
                        <div
                          key={idx}
                          className="flex flex-wrap items-center justify-between gap-2 text-slate-700 dark:text-slate-300"
                        >
                          <span>
                            • <strong>{m.drugName}</strong> ({m.dosage} · {m.frequency} ·{' '}
                            {m.duration})
                          </span>
                          <span
                            className={
                              m.safetyStatus === 'CRITICAL_BLOCKED'
                                ? 'text-[#DC2626] font-bold'
                                : m.safetyStatus === 'CAUTION_REVIEW'
                                ? 'text-[#D97706] font-semibold'
                                : 'text-[#16A34A] font-semibold'
                            }
                          >
                            {m.safetyStatus === 'CRITICAL_BLOCKED'
                              ? isAr
                                ? 'ممنوع — تعارض حرج'
                                : 'Blocked'
                              : m.safetyStatus === 'CAUTION_REVIEW'
                              ? isAr
                                ? 'تنبيه للمراجعة'
                                : 'Caution'
                              : isAr
                              ? 'آمن للتوصيف'
                              : 'Safe'}
                          </span>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              )}
            </div>

            <div className="space-y-1.5">
              <label
                htmlFor="spec-diagnosis-text"
                className="block text-xs font-semibold text-slate-800 dark:text-slate-200"
              >
                {isAr ? 'التشخيص الطبي *' : 'Clinical Diagnosis *'}
              </label>
              <div className="flex gap-2">
                <input
                  id="spec-diagnosis-code"
                  type="text"
                  value={diagnosisCode}
                  onChange={(e) => setDiagnosisCode(e.target.value)}
                  placeholder="ICD-10"
                  aria-label="ICD-10 Code"
                  className="w-24 h-10 px-2.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-xs font-mono text-slate-900 dark:text-slate-100"
                />
                <input
                  id="spec-diagnosis-text"
                  type="text"
                  value={diagnosisText}
                  onChange={(e) => setDiagnosisText(e.target.value)}
                  placeholder={isAr ? 'التشخيص السريري الدقيق...' : 'Primary diagnosis...'}
                  className="flex-1 h-10 px-3 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-xs text-slate-900 dark:text-slate-100"
                />
              </div>
            </div>

            <div className="space-y-1.5">
              <label
                htmlFor="spec-assessment"
                className="block text-xs font-semibold text-slate-800 dark:text-slate-200"
              >
                {isAr ? 'التقييم الإكلينيكي والمتابعة' : 'Clinical Assessment & Follow-Up'}
              </label>
              <input
                id="spec-assessment"
                type="text"
                value={clinicalAssessment}
                onChange={(e) => setClinicalAssessment(e.target.value)}
                placeholder={isAr ? 'ملخص تقييم الحالة وموعد المراجعة...' : 'Assessment summary...'}
                className="w-full h-10 px-3 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-xs text-slate-900 dark:text-slate-100"
              />
            </div>

            <div className="space-y-1.5">
              <label
                htmlFor="spec-treatment-plan"
                className="block text-xs font-semibold text-slate-800 dark:text-slate-200"
              >
                {isAr ? 'الخطة العلاجية والإجراءات المقررة *' : 'Treatment Plan *'}
              </label>
              <textarea
                id="spec-treatment-plan"
                rows={3}
                value={treatmentPlan}
                onChange={(e) => setTreatmentPlan(e.target.value)}
                placeholder={isAr ? 'الإجراءات العلاجية، الجلسات، أو التوصيات...' : 'Planned interventions...'}
                className="w-full p-3 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-xs text-slate-900 dark:text-slate-100"
              />
            </div>

            <div className="space-y-1.5">
              <label
                htmlFor="spec-clinical-notes"
                className="block text-xs font-semibold text-slate-800 dark:text-slate-200"
              >
                {isAr ? 'ملاحظات سريرية إضافية (Clinical Notes)' : 'Additional Clinical Notes'}
              </label>
              <textarea
                id="spec-clinical-notes"
                rows={3}
                value={clinicalNotes}
                onChange={(e) => setClinicalNotes(e.target.value)}
                placeholder={isAr ? 'ملاحظات الطبيب أو إقرارات المريض...' : 'Physician notes...'}
                className="w-full p-3 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-xs text-slate-900 dark:text-slate-100"
              />
            </div>
          </div>

          <div className="flex flex-wrap items-center justify-end gap-3 pt-4 border-t border-slate-200 dark:border-slate-800">
            <button
              type="button"
              disabled={submittingExam}
              onClick={() => void handleSubmitExamination(false)}
              className="px-4 py-2.5 text-xs font-semibold rounded-lg border border-slate-300 dark:border-slate-700 text-slate-800 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 disabled:opacity-50 whitespace-nowrap"
            >
              {isAr ? 'حفظ كمسودة للمراجعة' : 'Save as Draft'}
            </button>
            <button
              type="button"
              disabled={submittingExam}
              onClick={() => void handleSubmitExamination(true)}
              className="px-5 py-2.5 text-xs font-semibold rounded-lg bg-[#173D5A] hover:bg-[#102B40] text-white inline-flex items-center gap-2 disabled:opacity-50 whitespace-nowrap"
            >
              <CheckCircle2 className="w-4 h-4 text-[#4DB7BD]" />
              <span>
                {isAr
                  ? 'اعتماد الطبيب وحفظ في السجل الطبي الموحد'
                  : 'Doctor Approve & Sync to Patient EMR'}
              </span>
            </button>
          </div>
        </div>
      )}

      {/* SUB-VIEW 3: EXAMINATION TEMPLATES */}
      {subTab === 'templates' && (
        <div className="p-6 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 space-y-5">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h3 className="text-base font-bold text-[#173D5A] dark:text-white">
                {isAr ? 'قوالب الفحص السريري التخصصية' : 'Specialty Examination Templates'}
              </h3>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                {isAr
                  ? 'قوالب قياسية جاهزة للتعبئة الفورية مع إمكانية إضافة قوالب مخصصة لبروتوكولات عيادتك.'
                  : 'Pre-configured clinical examination templates and custom clinic protocols.'}
              </p>
            </div>
            {(canWriteEmr || canWriteSettings) && (
              <button
                type="button"
                onClick={() => setShowNewTemplateForm((v) => !v)}
                className="px-4 py-2 text-xs font-semibold rounded-lg bg-[#173D5A] text-white whitespace-nowrap"
              >
                {showNewTemplateForm
                  ? isAr
                    ? 'إلغاء'
                    : 'Cancel'
                  : isAr
                  ? 'إضافة قالب مخصص للعيادة'
                  : 'Add Custom Clinic Template'}
              </button>
            )}
          </div>

          {showNewTemplateForm && (
            <form
              onSubmit={handleCreateCustomTemplate}
              className="p-4 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 space-y-3"
            >
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label htmlFor="tpl-title-ar" className="block text-xs font-semibold mb-1">
                    {isAr ? 'عنوان القالب بالعربية *' : 'Arabic Template Title *'}
                  </label>
                  <input
                    id="tpl-title-ar"
                    required
                    value={tplTitleAr}
                    onChange={(e) => setTplTitleAr(e.target.value)}
                    className="w-full h-9 px-3 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs"
                  />
                </div>
                <div>
                  <label htmlFor="tpl-title-en" className="block text-xs font-semibold mb-1">
                    {isAr ? 'عنوان القالب بالإنجليزية' : 'English Template Title'}
                  </label>
                  <input
                    id="tpl-title-en"
                    value={tplTitleEn}
                    onChange={(e) => setTplTitleEn(e.target.value)}
                    className="w-full h-9 px-3 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs"
                  />
                </div>
                <div>
                  <label htmlFor="tpl-complaint" className="block text-xs font-semibold mb-1">
                    {isAr ? 'نص الشكوى الافتراضي *' : 'Chief Complaint Template *'}
                  </label>
                  <textarea
                    id="tpl-complaint"
                    required
                    rows={2}
                    value={tplComplaint}
                    onChange={(e) => setTplComplaint(e.target.value)}
                    className="w-full p-2.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs"
                  />
                </div>
                <div>
                  <label htmlFor="tpl-exam" className="block text-xs font-semibold mb-1">
                    {isAr ? 'نص الفحص السريري *' : 'Examination Template *'}
                  </label>
                  <textarea
                    id="tpl-exam"
                    required
                    rows={2}
                    value={tplExam}
                    onChange={(e) => setTplExam(e.target.value)}
                    className="w-full p-2.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs"
                  />
                </div>
                <div>
                  <label htmlFor="tpl-assess" className="block text-xs font-semibold mb-1">
                    {isAr ? 'التقييم والتشخيص المبدئي *' : 'Assessment Template *'}
                  </label>
                  <input
                    id="tpl-assess"
                    required
                    value={tplAssessment}
                    onChange={(e) => setTplAssessment(e.target.value)}
                    className="w-full h-9 px-3 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs"
                  />
                </div>
                <div>
                  <label htmlFor="tpl-plan" className="block text-xs font-semibold mb-1">
                    {isAr ? 'الخطة العلاجية القياسية *' : 'Treatment Plan Template *'}
                  </label>
                  <input
                    id="tpl-plan"
                    required
                    value={tplPlan}
                    onChange={(e) => setTplPlan(e.target.value)}
                    className="w-full h-9 px-3 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs"
                  />
                </div>
              </div>
              <div className="flex justify-end">
                <button
                  type="submit"
                  disabled={savingTemplate}
                  className="px-4 py-2 text-xs font-semibold rounded-lg bg-[#22A06B] text-white disabled:opacity-50"
                >
                  {isAr ? 'حفظ القالب المخصص' : 'Save Template'}
                </button>
              </div>
            </form>
          )}

          <div className="divide-y divide-slate-200 dark:divide-slate-800">
            {templates.map((tpl) => (
              <div
                key={tpl.id}
                className="py-4 flex flex-wrap items-start justify-between gap-4 text-xs"
              >
                <div className="space-y-1.5 max-w-3xl">
                  <div className="flex items-center gap-2 text-slate-500 dark:text-slate-400">
                    <span>{tpl.category}</span>
                    <span aria-hidden="true">·</span>
                    <span>
                      {tpl.isSystemDefault
                        ? isAr
                          ? 'قالب سريري قياسي'
                          : 'Standard Clinical Template'
                        : isAr
                        ? 'قالب مخصص للعيادة'
                        : 'Clinic Custom Template'}
                    </span>
                  </div>
                  <h4 className="text-sm font-bold text-[#173D5A] dark:text-white">
                    {isAr ? tpl.titleAr : tpl.titleEn}
                  </h4>
                  <p className="text-slate-600 dark:text-slate-300">
                    <strong>{isAr ? 'الفحص:' : 'Exam:'}</strong> {tpl.examinationTemplate}
                  </p>
                  <p className="text-slate-600 dark:text-slate-300">
                    <strong>{isAr ? 'الخطة:' : 'Plan:'}</strong> {tpl.planTemplate}
                  </p>
                </div>

                <div className="flex items-center gap-2 shrink-0">
                  {canWriteEmr && (
                    <button
                      type="button"
                      onClick={() => applyTemplateToForm(tpl)}
                      className="px-3.5 py-2 text-xs font-semibold rounded-lg bg-[#173D5A] text-white hover:bg-[#102B40] whitespace-nowrap"
                    >
                      {isAr ? 'استخدام في فحص جديد' : 'Use in New Exam'}
                    </button>
                  )}
                  {!tpl.isSystemDefault && (canWriteEmr || canWriteSettings) && (
                    <button
                      type="button"
                      aria-label={isAr ? `حذف قالب ${tpl.titleAr}` : `Delete ${tpl.titleEn}`}
                      onClick={() => void handleDeleteCustomTemplate(tpl.id)}
                      className="p-2 rounded-lg border border-slate-200 dark:border-slate-700 text-[#DC5252] hover:bg-red-50 dark:hover:bg-red-950/30"
                    >
                      <Trash2 className="w-4 h-4" />
                    </button>
                  )}
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* SUB-VIEW 4: SPECIALTY PATIENT RECORDS & PRINTABLE REPORTS */}
      {subTab === 'records' && canReadEmr && (
        <div className="p-6 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 space-y-5">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="relative flex-1 min-w-[220px] max-w-md">
              <Search className="w-4 h-4 text-slate-400 absolute start-3 top-1/2 -translate-y-1/2" />
              <input
                type="search"
                aria-label={isAr ? 'بحث في السجلات التخصصية' : 'Search specialty records'}
                value={recordSearch}
                onChange={(e) => setRecordSearch(e.target.value)}
                placeholder={
                  isAr
                    ? 'بحث باسم المريض، رقم الملف MRN، أو التشخيص...'
                    : 'Search patient, MRN, or diagnosis...'
                }
                className="w-full h-10 ps-9 pe-3 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-xs text-slate-900 dark:text-slate-100"
              />
            </div>

            <div className="flex items-center gap-1 p-1 bg-slate-100 dark:bg-slate-950 rounded-lg">
              {[
                { id: 'ALL' as const, label: isAr ? 'الكل' : 'All' },
                { id: 'DOCTOR_APPROVED' as const, label: isAr ? 'معتمد طبياً' : 'Approved' },
                { id: 'DRAFT' as const, label: isAr ? 'مسودة' : 'Drafts' },
              ].map((st) => (
                <button
                  key={st.id}
                  type="button"
                  onClick={() => setRecordStatusFilter(st.id)}
                  className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap ${
                    recordStatusFilter === st.id
                      ? 'bg-white dark:bg-slate-800 text-slate-900 dark:text-white shadow-xs'
                      : 'text-slate-600 dark:text-slate-400'
                  }`}
                >
                  {st.label}
                </button>
              ))}
            </div>
          </div>

          {filteredExaminations.length === 0 ? (
            <div className="py-10 text-center space-y-3">
              <p className="text-xs text-slate-500 dark:text-slate-400">
                {isAr
                  ? 'لا توجد سجلات مطابقة في هذا التخصص حالياً.'
                  : 'No matching clinical records found in this specialty.'}
              </p>
              {canWriteEmr && (
                <button
                  type="button"
                  onClick={() => setSubTab('exam_form')}
                  className="px-4 py-2 text-xs font-semibold rounded-lg bg-[#173D5A] text-white"
                >
                  {isAr ? 'إنشاء فحص تخصصي جديد' : 'Create Specialty Examination'}
                </button>
              )}
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-xs text-start border-collapse">
                <thead>
                  <tr className="border-b border-slate-200 dark:border-slate-800 text-slate-500 dark:text-slate-400">
                    <th className="py-2.5 px-3 text-start font-semibold">{isAr ? 'المريض' : 'Patient'}</th>
                    <th className="py-2.5 px-3 text-start font-semibold">{isAr ? 'التشخيص والقياسات' : 'Diagnosis & Metrics'}</th>
                    <th className="py-2.5 px-3 text-start font-semibold">{isAr ? 'الطبيب' : 'Doctor'}</th>
                    <th className="py-2.5 px-3 text-start font-semibold">{isAr ? 'الحالة' : 'Status'}</th>
                    <th className="py-2.5 px-3 text-end font-semibold">{isAr ? 'التاريخ' : 'Date'}</th>
                    <th className="py-2.5 px-3 text-end font-semibold">{isAr ? 'الإجراءات' : 'Actions'}</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                  {filteredExaminations.map((ex) => (
                    <tr
                      key={ex.id}
                      className="hover:bg-slate-50/70 dark:hover:bg-slate-800/40 transition-colors"
                    >
                      <td className="py-3 px-3">
                        <div className="font-semibold text-slate-900 dark:text-slate-100">
                          {ex.patientName}
                        </div>
                        <div className="font-mono tabular-nums text-slate-500">{ex.patientMrn}</div>
                      </td>
                      <td className="py-3 px-3 max-w-md">
                        <div className="font-medium text-slate-800 dark:text-slate-200">
                          {ex.diagnosisCode ? `[${ex.diagnosisCode}] ` : ''}
                          {ex.diagnosisText}
                        </div>
                        {ex.reportSummaryAr && (
                          <div className="text-slate-500 dark:text-slate-400 truncate max-w-sm">
                            {isAr ? ex.reportSummaryAr : ex.reportSummaryEn || ex.reportSummaryAr}
                          </div>
                        )}
                      </td>
                      <td className="py-3 px-3 text-slate-700 dark:text-slate-300 whitespace-nowrap">
                        {ex.doctorName}
                      </td>
                      <td className="py-3 px-3 whitespace-nowrap">
                        <span
                          className={`font-semibold ${
                            ex.encounterStatus === 'DOCTOR_APPROVED'
                              ? 'text-[#22A06B]'
                              : 'text-[#E6A23C]'
                          }`}
                        >
                          {ex.encounterStatus === 'DOCTOR_APPROVED'
                            ? isAr
                              ? 'معتمد طبياً'
                              : 'Approved'
                            : isAr
                            ? 'مسودة'
                            : 'Draft'}
                        </span>
                      </td>
                      <td className="py-3 px-3 text-end font-mono tabular-nums text-slate-500 whitespace-nowrap">
                        {new Date(ex.createdAt).toLocaleDateString(isAr ? 'ar-EG' : 'en-US')}
                      </td>
                      <td className="py-3 px-3 text-end whitespace-nowrap">
                        <div className="inline-flex items-center gap-2">
                          <button
                            type="button"
                            onClick={() => setSelectedExam(ex)}
                            className="px-2.5 py-1.5 rounded-md border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 font-medium"
                          >
                            {isAr ? 'التفاصيل' : 'Details'}
                          </button>
                          {ex.encounterStatus === 'DRAFT' && canWriteEmr && (
                            <button
                              type="button"
                              onClick={() => void handleApproveDraftExam(ex.id)}
                              className="px-2.5 py-1.5 rounded-md bg-[#22A06B] text-white font-semibold"
                            >
                              {isAr ? 'اعتماد' : 'Approve'}
                            </button>
                          )}
                          <button
                            type="button"
                            aria-label={isAr ? `طباعة تقرير ${ex.patientName}` : `Print report for ${ex.patientName}`}
                            onClick={() => handlePrintSpecialtyReport(ex)}
                            className="p-1.5 rounded-md border border-slate-200 dark:border-slate-700 text-[#173D5A] dark:text-[#4DB7BD] hover:bg-slate-100 dark:hover:bg-slate-800"
                          >
                            <Printer className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}

          {/* Detailed Clinical Record Drawer / Section */}
          {selectedExam && (
            <div className="mt-4 p-5 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 space-y-4">
              <div className="flex items-start justify-between gap-3 border-b border-slate-200 dark:border-slate-800 pb-3">
                <div>
                  <div className="text-xs text-slate-500 dark:text-slate-400">
                    {selectedExam.patientName} · {selectedExam.patientMrn} · {selectedExam.doctorName}
                  </div>
                  <h4 className="text-sm font-bold text-[#173D5A] dark:text-white mt-0.5">
                    {selectedExam.diagnosisText}
                  </h4>
                </div>
                <button
                  type="button"
                  aria-label={isAr ? 'إغلاق التفاصيل' : 'Close details'}
                  onClick={() => setSelectedExam(null)}
                  className="p-1 rounded text-slate-500 hover:bg-slate-200 dark:hover:bg-slate-800"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 text-xs">
                <div>
                  <div className="font-semibold text-slate-700 dark:text-slate-300">
                    {isAr ? 'الشكوى الرئيسية' : 'Chief Complaint'}
                  </div>
                  <p className="text-slate-600 dark:text-slate-400 mt-1">{selectedExam.chiefComplaint}</p>
                </div>
                <div>
                  <div className="font-semibold text-slate-700 dark:text-slate-300">
                    {isAr ? 'الفحص السريري' : 'Clinical Examination'}
                  </div>
                  <p className="text-slate-600 dark:text-slate-400 mt-1">
                    {selectedExam.clinicalExamination}
                  </p>
                </div>
                <div className="sm:col-span-2">
                  <div className="font-semibold text-slate-700 dark:text-slate-300">
                    {isAr ? 'القياسات التخصصية المهيكلة' : 'Structured Specialty Measurements'}
                  </div>
                  <div className="mt-1.5 space-y-1 font-mono text-slate-700 dark:text-slate-200">
                    {buildSpecialtyStructuredReportLines(
                      selectedExam.specialtyCode,
                      selectedExam.structuredDataJson ?? {},
                      language,
                    ).map((line, i) => (
                      <div key={i}>{line}</div>
                    ))}
                  </div>
                </div>
                <div className="sm:col-span-2">
                  <div className="font-semibold text-slate-700 dark:text-slate-300">
                    {isAr ? 'الخطة العلاجية' : 'Treatment Plan'}
                  </div>
                  <p className="text-slate-600 dark:text-slate-400 mt-1">{selectedExam.treatmentPlan}</p>
                </div>
              </div>
            </div>
          )}
        </div>
      )}

      {/* SUB-VIEW 5: MEDICAL IMAGING READINESS & CLINICAL AI GOVERNANCE */}
      {subTab === 'imaging_ai' && activeSpecialtyMeta && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
          {/* Modular Feature Readiness for Selected Specialty */}
          <section className="lg:col-span-7 p-6 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 space-y-4">
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div>
                <h3 className="text-base font-bold text-[#173D5A] dark:text-white">
                  {isAr
                    ? `خريطة الوحدات التخصصية — ${activeSpecialtyMeta.nameAr}`
                    : `Specialty Module Architecture — ${activeSpecialtyMeta.nameEn}`}
                </h3>
                <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                  {isAr
                    ? 'حالة التشغيل الفعلي لوحدات المرحلة الأولى والوحدات المرتبطة بمحرك الذكاء الطبي والتصوير في المراحل التالية.'
                    : 'Operational status across Phase 1 modules and governed Phase 2–6 AI/Imaging capabilities.'}
                </p>
              </div>

              {onOpenAiCenter && canReadEmr && (
                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    onClick={() =>
                      onOpenAiCenter(
                        'specialty_studio',
                        activeSpecialtyMeta.code,
                        undefined,
                        'IMAGING_READER',
                      )
                    }
                    className="h-8 px-3 rounded-lg bg-[#173D5A] text-white text-xs font-semibold hover:bg-[#102B40] transition-colors inline-flex items-center gap-1.5 whitespace-nowrap"
                  >
                    <ScanLine className="w-3.5 h-3.5 text-[#4DB7BD]" />
                    <span>
                      {isAr ? 'استوديو قراءة الأشعة AI' : 'AI Scan Reader Studio'}
                    </span>
                  </button>
                  <button
                    type="button"
                    onClick={() =>
                      onOpenAiCenter(
                        'specialty_studio',
                        activeSpecialtyMeta.code,
                        undefined,
                        'DIAGNOSIS_RX',
                      )
                    }
                    className="h-8 px-3 rounded-lg bg-[#22A06B] text-white text-xs font-semibold hover:bg-emerald-700 transition-colors inline-flex items-center gap-1.5 whitespace-nowrap"
                  >
                    <Pill className="w-3.5 h-3.5" />
                    <span>
                      {isAr ? 'التشخيص واقتراح الأدوية AI' : 'AI Diagnosis & Rx'}
                    </span>
                  </button>
                  <button
                    type="button"
                    onClick={() =>
                      onOpenAiCenter(
                        'specialty_studio',
                        activeSpecialtyMeta.code,
                        undefined,
                        'CALCULATORS',
                      )
                    }
                    className="h-8 px-3 rounded-lg border border-slate-200 dark:border-slate-700 text-xs font-semibold text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 transition-colors inline-flex items-center gap-1.5 whitespace-nowrap"
                  >
                    <FlaskConical className="w-3.5 h-3.5 text-[#4DB7BD]" />
                    <span>
                      {isAr ? 'الحاسبات السريرية للتخصص' : 'Specialty Calculators'}
                    </span>
                  </button>
                </div>
              )}
            </div>

            <div className="divide-y divide-slate-100 dark:divide-slate-800">
              {(dashboard?.modules ?? activeSpecialtyMeta.modules).map((mod) => {
                const isLivePhase1 = mod.clinicalReadinessStatus === 'ACTIVE_PHASE_1';
                const isAssistiveReady = mod.clinicalReadinessStatus === 'ASSISTIVE_COPILOT_READY';
                return (
                  <div
                    key={mod.code}
                    className="py-3.5 flex flex-wrap items-center justify-between gap-3 text-xs"
                  >
                    <div className="space-y-0.5">
                      <div className="font-semibold text-slate-900 dark:text-slate-100">
                        {isAr ? mod.nameAr : mod.nameEn}
                      </div>
                      <div className="text-slate-500 dark:text-slate-400 font-mono tabular-nums">
                        Phase {mod.phaseNumber} · {mod.moduleType}
                      </div>
                    </div>
                    <div
                      className={`font-semibold ${
                        isLivePhase1
                          ? 'text-[#22A06B]'
                          : isAssistiveReady
                          ? 'text-[#173D5A] dark:text-[#4DB7BD]'
                          : 'text-[#E6A23C]'
                      }`}
                    >
                      {isLivePhase1
                        ? isAr
                          ? 'مفعل ويعمل بالكامل (Phase 1)'
                          : 'Active in Production (Phase 1)'
                        : isAssistiveReady
                        ? isAr
                          ? 'مساعد استرشادي بإشراف الطبيب'
                          : 'Assistive Copilot (Human Review)'
                        : isAr
                        ? 'بانتظار ربط وتحقق نموذج طبي متخصص'
                        : 'Pending Validated Specialist Model'}
                    </div>
                  </div>
                );
              })}
            </div>
          </section>

          {/* Clinical AI Safety & Model Governance Registry */}
          <section className="lg:col-span-5 p-6 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 space-y-4">
            <div className="flex items-start gap-2.5">
              <ShieldAlert className="w-5 h-5 text-[#E6A23C] shrink-0 mt-0.5" />
              <div>
                <h3 className="text-base font-bold text-[#173D5A] dark:text-white">
                  {isAr ? 'حوكمة السلامة الطبية للنماذج الذكية' : 'Clinical AI Safety Governance'}
                </h3>
                <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5 leading-relaxed">
                  {isAr
                    ? 'يطبق النظام سياسة عدم ادعاء التشخيص التلقائي: أي نموذج غير متحقق منه سريرياً يُمنع من إصدار قرارات تشخيصية، وتُحفظ مخرجات الذكاء كمقترحات أولية منفصلة عن التقرير المعتمد من الطبيب.'
                    : 'Strict clinical governance: unvalidated models cannot make diagnostic claims, and all AI outputs remain preliminary until physician sign-off.'}
                </p>
              </div>
            </div>

            <div className="divide-y divide-slate-100 dark:divide-slate-800">
              {aiModels.map((model) => {
                const ver = model.versions[0];
                return (
                  <div key={model.id} className="py-3 text-xs space-y-1">
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-bold text-slate-900 dark:text-slate-100">
                        {model.name}
                      </span>
                      <span
                        className={`font-mono font-semibold shrink-0 ${
                          ver?.isProductionEnabled ? 'text-[#22A06B]' : 'text-[#E6A23C]'
                        }`}
                      >
                        {ver?.validationStatus ?? 'UNVALIDATED'}
                      </span>
                    </div>
                    <p className="text-slate-600 dark:text-slate-300">
                      {isAr ? model.intendedUseAr : model.intendedUseEn}
                    </p>
                    <p className="text-slate-500 dark:text-slate-400">
                      {isAr ? model.knownLimitationsAr : model.knownLimitationsEn}
                    </p>
                  </div>
                );
              })}
            </div>
          </section>
        </div>
      )}

      {/* CLINIC MULTI-SPECIALTY ACTIVATION MODAL */}
      {activationModalOpen && canWriteSettings && (
        <div className="fixed inset-0 z-50 bg-slate-950/60 flex items-center justify-center p-4">
          <div
            role="dialog"
            aria-modal="true"
            aria-label={isAr ? 'إدارة وتفعيل التخصصات الطبية بالعيادة' : 'Manage Clinic Specialties'}
            className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl max-w-4xl w-full max-h-[88vh] flex flex-col shadow-xl"
          >
            <div className="px-6 py-4 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between">
              <div>
                <h3 className="text-base font-bold text-[#173D5A] dark:text-white">
                  {isAr
                    ? 'تفعيل وإعداد التخصصات الطبية للمؤسسة (12 تخصصاً قياسياً)'
                    : 'Activate & Configure Clinic Medical Specialties (12 Specialties)'}
                </h3>
                <p className="text-xs text-slate-500 dark:text-slate-400">
                  {isAr
                    ? 'يمكنك تفعيل تخصص واحد أو عدة تخصصات داخل نفس المركز الطبي وتحديد رسوم ومدة الكشف الافتراضية لكل تخصص.'
                    : 'Enable multiple specialties within the same medical center with custom default fees and slot durations.'}
                </p>
              </div>
              <button
                type="button"
                aria-label={isAr ? 'إغلاق' : 'Close'}
                onClick={() => setActivationModalOpen(false)}
                className="p-1.5 rounded-lg text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <form onSubmit={handleSaveActivation} className="flex-1 overflow-y-auto p-6 space-y-3">
              <div className="divide-y divide-slate-200 dark:divide-slate-800">
                {catalog.map((spec) => {
                  const row = activationDraft[spec.code] ?? {
                    isEnabled: spec.clinicActivation.isEnabled,
                    fee: spec.defaultFee,
                    duration: String(spec.defaultDurationMin),
                  };
                  return (
                    <div
                      key={spec.code}
                      className="py-3 flex flex-wrap items-center justify-between gap-4 text-xs"
                    >
                      <label className="flex items-start gap-3 cursor-pointer flex-1 min-w-[240px]">
                        <input
                          type="checkbox"
                          checked={row.isEnabled}
                          onChange={(e) =>
                            setActivationDraft((prev) => ({
                              ...prev,
                              [spec.code]: { ...row, isEnabled: e.target.checked },
                            }))
                          }
                          className="mt-0.5 w-4 h-4 rounded border-slate-300 text-[#173D5A]"
                        />
                        <div>
                          <div className="font-bold text-slate-900 dark:text-slate-100">
                            {isAr ? spec.nameAr : spec.nameEn}{' '}
                            <span className="font-normal text-slate-500">
                              ({isAr ? spec.nameEn : spec.code})
                            </span>
                          </div>
                          <div className="text-slate-500 dark:text-slate-400">
                            {isAr ? spec.descriptionAr : spec.descriptionEn}
                          </div>
                        </div>
                      </label>

                      <div className="flex items-center gap-3 shrink-0">
                        <div>
                          <span className="block text-[11px] text-slate-500 mb-0.5">
                            {isAr ? `رسوم الكشف (${currency})` : `Fee (${currency})`}
                          </span>
                          <input
                            type="number"
                            min={0}
                            aria-label={`${spec.nameEn} consultation fee`}
                            value={row.fee}
                            onChange={(e) =>
                              setActivationDraft((prev) => ({
                                ...prev,
                                [spec.code]: { ...row, fee: e.target.value },
                              }))
                            }
                            className="w-24 h-8 px-2 rounded border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 font-mono tabular-nums"
                          />
                        </div>
                        <div>
                          <span className="block text-[11px] text-slate-500 mb-0.5">
                            {isAr ? 'المدة (دقيقة)' : 'Duration (min)'}
                          </span>
                          <input
                            type="number"
                            min={5}
                            max={240}
                            aria-label={`${spec.nameEn} slot duration`}
                            value={row.duration}
                            onChange={(e) =>
                              setActivationDraft((prev) => ({
                                ...prev,
                                [spec.code]: { ...row, duration: e.target.value },
                              }))
                            }
                            className="w-20 h-8 px-2 rounded border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 font-mono tabular-nums"
                          />
                        </div>
                      </div>
                    </div>
                  );
                })}
              </div>

              <div className="pt-4 border-t border-slate-200 dark:border-slate-800 flex items-center justify-end gap-2.5">
                <button
                  type="button"
                  onClick={() => setActivationModalOpen(false)}
                  className="px-4 py-2 text-xs font-medium rounded-lg border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200"
                >
                  {isAr ? 'إلغاء' : 'Cancel'}
                </button>
                <button
                  type="submit"
                  disabled={savingActivation}
                  className="px-5 py-2 text-xs font-semibold rounded-lg bg-[#173D5A] text-white disabled:opacity-50"
                >
                  {savingActivation
                    ? isAr
                      ? 'جاري الحفظ...'
                      : 'Saving...'
                    : isAr
                    ? 'حفظ وتطبيق التخصصات'
                    : 'Save Clinic Specialties'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
