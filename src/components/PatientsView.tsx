import React, { useEffect, useState } from 'react';
import {
  Activity,
  Archive,
  ArrowRight,
  FileText,
  FlaskConical,
  FolderOpen,
  MessageCircle,
  Mic,
  Plus,
  Printer,
  Search,
  Smile,
  Stethoscope,
  Upload,
  X,
} from 'lucide-react';
import { apiFetch } from '../lib/firebase';
import type { MedicalSpecialtyCode } from '../types/hakeem';
import {
  calculateBmi,
  classifyBmi,
  formatAllergySeverityAr,
  formatInvoiceStatusAr,
  formatLabStatusAr,
} from '../utils/clinicalLogic';
import {
  buildInvoiceWhatsAppMessage,
  buildPrescriptionWhatsAppMessage,
} from '../utils/bookingAndInstallmentsLogic';
import { formatMoney } from '../utils/exportHelpers';
import { WhatsAppShareModal, type WhatsAppSharePayload } from './WhatsAppShareModal';

interface PatientRow {
  id: number;
  mrn: string;
  fullName: string;
  gender: string;
  dateOfBirth: string;
  age: number;
  phone: string;
  email?: string | null;
  address?: string | null;
  nationalId?: string | null;
  bloodType?: string | null;
  chronicDiseases?: string | null;
  currentMedications?: string | null;
  notes?: string | null;
  isArchived: boolean;
  isDemo: boolean;
  createdAt: string;
}

interface DoctorOption {
  id: number;
  fullName: string;
}

interface PatientsViewProps {
  currency: string;
  clinicName?: string;
  canWritePatients: boolean;
  canWriteEmr: boolean;
  enabledSpecialtyCodes?: MedicalSpecialtyCode[];
  onOpenAiForPatient?: (
    tab:
      | 'specialty_studio'
      | 'health_timeline'
      | 'specialty_workbench'
      | 'dental_smile'
      | 'voice_scribe',
    patientId: number,
    dentalSubMode?: 'SMILE_STUDIO' | 'FDI_CHART_PLANNER',
  ) => void;
  onRequestPrint: (title: string, lines: string[]) => void;
  onNotify: (msg: string, type?: 'success' | 'error') => void;
}

export function PatientsView({
  currency,
  clinicName = 'مركز حكيم الطبي',
  canWritePatients,
  canWriteEmr,
  enabledSpecialtyCodes,
  onOpenAiForPatient,
  onRequestPrint,
  onNotify,
}: PatientsViewProps) {
  const isDentistryEnabled =
    !enabledSpecialtyCodes ||
    enabledSpecialtyCodes.length === 0 ||
    enabledSpecialtyCodes.includes('DENTISTRY');
  const [patients, setPatients] = useState<PatientRow[]>([]);
  const [doctors, setDoctors] = useState<DoctorOption[]>([]);
  const [search, setSearch] = useState('');
  const [showArchived, setShowArchived] = useState(false);
  const [page, setPage] = useState(1);
  const [totalPages, setTotalPages] = useState(1);
  const [totalCount, setTotalCount] = useState(0);
  const [loading, setLoading] = useState(true);

  // Add/Edit Patient Modal
  const [showAddModal, setShowAddModal] = useState(false);
  const [editingPatient, setEditingPatient] = useState<PatientRow | null>(null);
  const [form, setForm] = useState({
    fullName: '',
    gender: 'male',
    dateOfBirth: '1990-01-01',
    phone: '',
    email: '',
    address: '',
    nationalId: '',
    bloodType: 'O+',
    chronicDiseases: '',
    currentMedications: '',
    emergencyContactName: '',
    emergencyContactRelation: 'قريب',
    emergencyContactPhone: '',
    initialAllergy: '',
  });

  // Selected Patient Profile Drawer/View
  const [selectedPatientId, setSelectedPatientId] = useState<number | null>(null);
  const [profileData, setProfileData] = useState<Record<string, any> | null>(null);
  const [profileTab, setProfileTab] = useState<
    'overview' | 'emr' | 'prescriptions' | 'labs' | 'invoices' | 'attachments'
  >('overview');
  const [profileLoading, setProfileLoading] = useState(false);
  const [waPayload, setWaPayload] = useState<WhatsAppSharePayload | null>(null);

  // Inline New Clinical Visit (EMR) modal inside Patient Profile
  const [showVisitModal, setShowVisitModal] = useState(false);
  const [visitForm, setVisitForm] = useState({
    doctorId: 0,
    chiefComplaint: '',
    presentIllness: '',
    medicalHistory: '',
    clinicalExamination: '',
    diagnosisText: '',
    icdCode: '',
    treatmentPlan: '',
    medicalNotes: '',
    followUpNotes: '',
    bloodPressure: '120/80',
    heartRate: '76',
    temperature: '36.8',
    respiratoryRate: '16',
    oxygenSaturation: '98',
    weightKg: '75',
    heightCm: '172',
    rxMedicationName: '',
    rxDosage: 'قرص واحد',
    rxFrequency: 'مرتين يومياً',
    rxDuration: '7 أيام',
    labTestName: '',
  });

  const loadPatients = async () => {
    setLoading(true);
    try {
      const [patRes, dirRes] = await Promise.all([
        apiFetch<{
          patients: PatientRow[];
          pagination: { page: number; totalPages: number; total: number };
        }>(
          `/api/patients?q=${encodeURIComponent(search)}&archived=${showArchived}&page=${page}&pageSize=12`,
        ),
        apiFetch<{ doctors: DoctorOption[] }>('/api/directory'),
      ]);
      setPatients(patRes.patients);
      setTotalPages(patRes.pagination.totalPages);
      setTotalCount(patRes.pagination.total);
      setDoctors(dirRes.doctors);
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'تعذر تحميل المرضى.', 'error');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadPatients();
  }, [page, showArchived]);

  const handleSearchSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    setPage(1);
    loadPatients();
  };

  const openPatientProfile = async (patientId: number) => {
    setSelectedPatientId(patientId);
    setProfileLoading(true);
    try {
      const full = await apiFetch<Record<string, any>>(`/api/patients/${patientId}/full`);
      setProfileData(full);
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'تعذر فتح ملف المريض.', 'error');
    } finally {
      setProfileLoading(false);
    }
  };

  const handleSavePatient = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      if (editingPatient) {
        await apiFetch(`/api/patients/${editingPatient.id}`, {
          method: 'PUT',
          body: JSON.stringify(form),
        });
        onNotify('تم تحديث بيانات المريض بنجاح.');
      } else {
        await apiFetch('/api/patients', {
          method: 'POST',
          body: JSON.stringify(form),
        });
        onNotify('تم إنشاء الملف الطبي للمريض بنجاح.');
      }
      setShowAddModal(false);
      setEditingPatient(null);
      loadPatients();
      if (selectedPatientId) {
        openPatientProfile(selectedPatientId);
      }
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'تعذر حفظ بيانات المريض.', 'error');
    }
  };

  const handleArchiveToggle = async (pat: PatientRow) => {
    try {
      await apiFetch(`/api/patients/${pat.id}/archive`, {
        method: 'PATCH',
        body: JSON.stringify({ isArchived: !pat.isArchived }),
      });
      onNotify(pat.isArchived ? 'تم استعادة ملف المريض.' : 'تمت أرشفة ملف المريض.');
      loadPatients();
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'تعذر تنفيذ الأرشفة.', 'error');
    }
  };

  const handleSaveClinicalVisit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedPatientId) return;
    const docId = visitForm.doctorId || doctors[0]?.id;
    if (!docId) {
      onNotify('يرجى إضافة طبيب واحد على الأقل للعيادة قبل تسجيل الزيارة.', 'error');
      return;
    }

    try {
      await apiFetch('/api/emr/visits', {
        method: 'POST',
        body: JSON.stringify({
          patientId: selectedPatientId,
          doctorId: Number(docId),
          chiefComplaint: visitForm.chiefComplaint,
          presentIllness: visitForm.presentIllness,
          medicalHistory: visitForm.medicalHistory,
          clinicalExamination: visitForm.clinicalExamination,
          diagnosisText: visitForm.diagnosisText,
          icdCode: visitForm.icdCode,
          treatmentPlan: visitForm.treatmentPlan,
          medicalNotes: visitForm.medicalNotes,
          followUpNotes: visitForm.followUpNotes,
          vitals: {
            bloodPressure: visitForm.bloodPressure,
            heartRate: Number(visitForm.heartRate) || null,
            temperature: Number(visitForm.temperature) || null,
            respiratoryRate: Number(visitForm.respiratoryRate) || null,
            oxygenSaturation: Number(visitForm.oxygenSaturation) || null,
            weightKg: Number(visitForm.weightKg) || null,
            heightCm: Number(visitForm.heightCm) || null,
          },
          prescriptionItems: visitForm.rxMedicationName.trim()
            ? [
                {
                  medicationName: visitForm.rxMedicationName.trim(),
                  dosage: visitForm.rxDosage,
                  frequency: visitForm.rxFrequency,
                  duration: visitForm.rxDuration,
                  route: 'عن طريق الفم',
                  quantityToDispense: 1,
                },
              ]
            : [],
          labRequests: visitForm.labTestName.trim()
            ? [{ testName: visitForm.labTestName.trim(), category: 'تحاليل طبية', priority: 'NORMAL' }]
            : [],
        }),
      });
      onNotify('تم حفظ الزيارة الطبية والسجل الإلكتروني بنجاح.');
      setShowVisitModal(false);
      openPatientProfile(selectedPatientId);
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'تعذر تسجيل الزيارة الطبية.', 'error');
    }
  };

  const handleAttachmentUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file || !selectedPatientId) return;
    if (file.size > 1_500_000) {
      onNotify('الحد الأقصى لحجم المرفق المباشر 1.5 ميجابايت.', 'error');
      return;
    }

    const reader = new FileReader();
    reader.onload = async () => {
      try {
        await apiFetch(`/api/patients/${selectedPatientId}/attachments`, {
          method: 'POST',
          body: JSON.stringify({
            fileName: file.name,
            mimeType: file.type || 'application/octet-stream',
            fileSizeBytes: file.size,
            category: 'MEDICAL_DOCUMENT',
            contentDataUrl: typeof reader.result === 'string' ? reader.result : null,
          }),
        });
        onNotify('تم رفع المستند الطبي في ملف المريض.');
        openPatientProfile(selectedPatientId);
      } catch (err) {
        onNotify(err instanceof Error ? err.message : 'تعذر رفع المستند.', 'error');
      }
    };
    reader.readAsDataURL(file);
  };

  // =========================================================================
  // PATIENT PROFILE VIEW (MULTI-TAB)
  // =========================================================================
  if (selectedPatientId && profileData) {
    const pat: PatientRow = profileData.patient;
    const liveBmi = calculateBmi(visitForm.weightKg, visitForm.heightCm);
    const bmiStatus = classifyBmi(liveBmi);

    return (
      <div className="space-y-5">
        {/* Top Back & Action Bar */}
        <div className="flex flex-wrap items-center justify-between gap-3">
          <button
            type="button"
            onClick={() => {
              setSelectedPatientId(null);
              setProfileData(null);
            }}
            className="min-h-10 inline-flex items-center gap-2 text-xs font-semibold text-slate-600 dark:text-slate-300 hover:text-[#173D5A] dark:hover:text-white"
          >
            <ArrowRight className="w-4 h-4 ltr:rotate-180 transition-transform" />
            <span>العودة إلى سجل المرضى</span>
          </button>

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() =>
                onRequestPrint(`ملف المريض الطبي — ${pat.fullName}`, [
                  `رقم الملف الطبي: ${pat.mrn}`,
                  `الاسم الكامل: ${pat.fullName}`,
                  `الجنس: ${pat.gender === 'male' ? 'ذكر' : 'أنثى'} | العمر: ${pat.age} سنة (${pat.dateOfBirth})`,
                  `فصيلة الدم: ${pat.bloodType || 'غير محدد'} | الهاتف: ${pat.phone}`,
                  `الأمراض المزمنة: ${pat.chronicDiseases || 'لا يوجد'}`,
                  `الأدوية الحالية: ${pat.currentMedications || 'لا يوجد'}`,
                  `عدد الزيارات الطبية المسجلة: ${(profileData.visits ?? []).length}`,
                  `عدد الوصفات الطبية: ${(profileData.prescriptions ?? []).length}`,
                ])
              }
              className="px-3 py-2 text-xs font-medium rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-200 inline-flex items-center gap-1.5"
            >
              <Printer className="w-3.5 h-3.5" />
              <span>طباعة ملخص الملف</span>
            </button>

            {canWriteEmr && (
              <button
                type="button"
                onClick={() => {
                  setVisitForm((prev) => ({
                    ...prev,
                    doctorId: doctors[0]?.id ?? 0,
                    medicalHistory: pat.chronicDiseases ?? '',
                  }));
                  setShowVisitModal(true);
                }}
                className="px-4 py-2 text-xs font-semibold rounded-lg bg-[#173D5A] hover:bg-[#102B40] text-white inline-flex items-center gap-1.5"
              >
                <Stethoscope className="w-3.5 h-3.5" />
                <span>تسجيل زيارة طبية EMR</span>
              </button>
            )}
          </div>
        </div>

        {/* Patient Summary Header Card (Zero-Pill Clean Metadata) */}
        <div className="p-5 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800">
          <div className="flex flex-wrap items-start justify-between gap-4">
            <div>
              <h1 className="text-xl font-bold text-[#173D5A] dark:text-white">{pat.fullName}</h1>
              <div className="mt-1 flex flex-wrap items-center gap-2 text-xs text-slate-500 dark:text-slate-400">
                <span className="bidi-ltr font-mono tabular-nums font-semibold text-[#173D5A] dark:text-[#4DB7BD]">
                  {pat.mrn}
                </span>
                <span aria-hidden="true">·</span>
                <span>{pat.gender === 'male' ? 'ذكر' : 'أنثى'}</span>
                <span aria-hidden="true">·</span>
                <span className="tabular-nums">
                  {pat.age} سنة (<span className="bidi-ltr font-mono">{pat.dateOfBirth}</span>)
                </span>
                <span aria-hidden="true">·</span>
                <span className="bidi-ltr font-mono tabular-nums">{pat.phone}</span>
                {pat.bloodType && (
                  <>
                    <span aria-hidden="true">·</span>
                    <span className="font-semibold text-[#DC5252]">
                      فصيلة <span className="bidi-ltr font-mono">{pat.bloodType}</span>
                    </span>
                  </>
                )}
              </div>
            </div>

            {onOpenAiForPatient && (
              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={() => onOpenAiForPatient('specialty_studio', pat.id)}
                  className="h-9 px-3.5 rounded-lg bg-[#173D5A] text-white hover:bg-[#102B40] text-xs font-semibold inline-flex items-center gap-1.5 whitespace-nowrap"
                >
                  <Stethoscope className="w-3.5 h-3.5 text-[#4DB7BD] shrink-0" />
                  <span>تشخيص وأشعة وأدوية AI</span>
                </button>
                <button
                  type="button"
                  onClick={() => onOpenAiForPatient('health_timeline', pat.id)}
                  className="h-9 px-3 rounded-lg border border-slate-200 dark:border-slate-700 text-xs font-semibold text-[#173D5A] dark:text-[#4DB7BD] hover:bg-slate-50 dark:hover:bg-slate-800 inline-flex items-center gap-1.5 whitespace-nowrap"
                >
                  <Activity className="w-3.5 h-3.5 shrink-0" />
                  <span>الخط الزمني الذكي</span>
                </button>
                <button
                  type="button"
                  onClick={() => onOpenAiForPatient('specialty_workbench', pat.id)}
                  className="h-9 px-3 rounded-lg border border-slate-200 dark:border-slate-700 text-xs font-semibold text-[#173D5A] dark:text-[#4DB7BD] hover:bg-slate-50 dark:hover:bg-slate-800 inline-flex items-center gap-1.5 whitespace-nowrap"
                >
                  <FlaskConical className="w-3.5 h-3.5 shrink-0" />
                  <span>فحص التحاليل والتعارضات AI</span>
                </button>
                {isDentistryEnabled && (
                  <button
                    type="button"
                    onClick={() =>
                      onOpenAiForPatient('dental_smile', pat.id, 'FDI_CHART_PLANNER')
                    }
                    className="h-9 px-3 rounded-lg border border-slate-200 dark:border-slate-700 text-xs font-semibold text-[#173D5A] dark:text-[#4DB7BD] hover:bg-slate-50 dark:hover:bg-slate-800 inline-flex items-center gap-1.5 whitespace-nowrap"
                  >
                    <Smile className="w-3.5 h-3.5 shrink-0" />
                    <span>مخطط الأسنان FDI</span>
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => onOpenAiForPatient('voice_scribe', pat.id)}
                  className="h-9 px-3 rounded-lg border border-slate-200 dark:border-slate-700 text-xs font-semibold text-[#173D5A] dark:text-[#4DB7BD] hover:bg-slate-50 dark:hover:bg-slate-800 inline-flex items-center gap-1.5 whitespace-nowrap"
                >
                  <Mic className="w-3.5 h-3.5 shrink-0" />
                  <span>الإملاء الصوتي السريري</span>
                </button>
              </div>
            )}
          </div>

          {/* Profile Navigation Tabs */}
          <div className="mt-5 pt-3 border-t border-slate-100 dark:border-slate-800 flex items-center gap-1.5 overflow-x-auto no-scrollbar">
            {[
              { id: 'overview', label: 'البيانات والتاريخ المرضي' },
              { id: 'emr', label: `السجلات الطبية (${(profileData.visits ?? []).length})` },
              { id: 'prescriptions', label: `الوصفات الطبية (${(profileData.prescriptions ?? []).length})` },
              { id: 'labs', label: `التحاليل والأشعة (${(profileData.labOrders ?? []).length + (profileData.radiologyOrders ?? []).length})` },
              { id: 'invoices', label: `الفواتير (${(profileData.invoices ?? []).length})` },
              { id: 'attachments', label: `المستندات (${(profileData.attachments ?? []).length})` },
            ].map((t) => (
              <button
                key={t.id}
                type="button"
                onClick={() => setProfileTab(t.id as any)}
                className={`min-h-10 px-3.5 py-2 text-xs font-semibold rounded-lg transition-colors whitespace-nowrap shrink-0 ${
                  profileTab === t.id
                    ? 'bg-[#173D5A] text-white'
                    : 'text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800'
                }`}
              >
                {t.label}
              </button>
            ))}
          </div>
        </div>

        {/* Tab Contents */}
        {profileLoading ? (
          <div className="p-8 text-center text-xs text-slate-500">جاري تحميل بيانات الملف...</div>
        ) : (
          <>
            {profileTab === 'overview' && (
              <div className="grid grid-cols-1 lg:grid-cols-3 gap-5">
                <div className="p-5 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 space-y-3">
                  <h2 className="text-sm font-bold text-[#173D5A] dark:text-white">المعلومات السريرية الأساسية</h2>
                  <div className="text-xs space-y-2 text-slate-600 dark:text-slate-300">
                    <div>
                      <span className="font-semibold text-slate-800 dark:text-white">الأمراض المزمنة: </span>
                      {pat.chronicDiseases || 'لا توجد أمراض مزمنة مسجلة'}
                    </div>
                    <div>
                      <span className="font-semibold text-slate-800 dark:text-white">الأدوية الحالية: </span>
                      {pat.currentMedications || 'لا توجد أدوية مستمرة'}
                    </div>
                    <div>
                      <span className="font-semibold text-slate-800 dark:text-white">العنوان: </span>
                      {pat.address || 'غير مسجل'}
                    </div>
                  </div>
                </div>

                <div className="p-5 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 space-y-3">
                  <h2 className="text-sm font-bold text-[#173D5A] dark:text-white">الحساسية الدوائية والغذائية</h2>
                  {(profileData.allergies ?? []).length === 0 ? (
                    <p className="text-xs text-slate-500">لا توجد حساسية مسجلة لهذا المريض.</p>
                  ) : (
                    <div className="divide-y divide-slate-100 dark:divide-slate-800 text-xs">
                      {profileData.allergies.map((al: any) => (
                        <div key={al.id} className="py-2">
                          <div className="font-semibold text-[#DC5252]">
                            {al.allergen} · شدة ({formatAllergySeverityAr(al.severity)})
                          </div>
                          {al.reaction && <div className="text-slate-500 dark:text-slate-400 mt-0.5">{al.reaction}</div>}
                        </div>
                      ))}
                    </div>
                  )}
                </div>

                <div className="p-5 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 space-y-3">
                  <h2 className="text-sm font-bold text-[#173D5A] dark:text-white">جهات الاتصال للطوارئ</h2>
                  {(profileData.contacts ?? []).length === 0 ? (
                    <p className="text-xs text-slate-500">لم يتم تحديد جهة اتصال للطوارئ.</p>
                  ) : (
                    <div className="divide-y divide-slate-100 dark:divide-slate-800 text-xs">
                      {profileData.contacts.map((c: any) => (
                        <div key={c.id} className="py-2 flex items-center justify-between gap-2">
                          <span>
                            {c.contactName} ({c.relationship})
                          </span>
                          <span className="bidi-ltr font-mono tabular-nums">{c.phone}</span>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              </div>
            )}

            {profileTab === 'emr' && (
              <div className="space-y-4">
                {profileData.emrRestricted ? (
                  <div className="p-6 rounded-xl bg-amber-50 dark:bg-amber-950/30 border border-amber-200 dark:border-amber-900 text-xs text-amber-800 dark:text-amber-200">
                    تم حجب الملاحظات الطبية السرية وتفاصيل الفحص السريري تلقائياً وفق نظام الصلاحيات (RBAC) لدورك الوظيفي الحالي.
                  </div>
                ) : (profileData.visits ?? []).length === 0 ? (
                  <div className="p-8 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 text-center space-y-3">
                    <p className="text-sm text-slate-500">لا توجد زيارات سريرية مسجلة في الملف الطبي بعد.</p>
                    {canWriteEmr && (
                      <button
                        type="button"
                        onClick={() => setShowVisitModal(true)}
                        className="px-4 py-2 text-xs font-semibold rounded-lg bg-[#173D5A] text-white"
                      >
                        تسجيل أول زيارة طبية
                      </button>
                    )}
                  </div>
                ) : (
                  profileData.visits.map((v: any) => {
                    const rec = (profileData.records ?? []).find((r: any) => r.visitId === v.id);
                    const vit = (profileData.vitals ?? []).find((vt: any) => vt.visitId === v.id);
                    const diag = (profileData.diagnoses ?? []).find((d: any) => d.visitId === v.id);
                    return (
                      <div
                        key={v.id}
                        className="p-5 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 space-y-4"
                      >
                        <div className="flex flex-wrap items-center justify-between gap-2 pb-3 border-b border-slate-100 dark:border-slate-800">
                          <div>
                            <h3 className="text-sm font-bold text-[#173D5A] dark:text-white">
                              زيارة سريرية · {v.chiefComplaint}
                            </h3>
                            <p className="text-xs text-slate-500 mt-0.5">
                              الطبيب المعالج: {v.doctorName} · التاريخ:{' '}
                              <span className="font-mono tabular-nums">
                                {new Date(v.visitDate).toLocaleDateString('ar-EG')}
                              </span>
                            </p>
                          </div>
                          {diag && (
                            <div className="text-xs font-semibold text-[#173D5A] dark:text-[#4DB7BD]">
                              التشخيص: {diag.diagnosisText} {diag.icdCode ? `(${diag.icdCode})` : ''}
                            </div>
                          )}
                        </div>

                        {vit && (
                          <div className="grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-7 gap-3 p-3 rounded-lg bg-slate-50 dark:bg-slate-800/60 text-xs font-mono tabular-nums">
                            <div>
                              الضغط: <span className="bidi-ltr">{vit.bloodPressure || '-'}</span>
                            </div>
                            <div>
                              النبض: <span className="bidi-ltr">{vit.heartRate ? `${vit.heartRate} bpm` : '-'}</span>
                            </div>
                            <div>
                              الحرارة: <span className="bidi-ltr">{vit.temperature ? `${vit.temperature} °C` : '-'}</span>
                            </div>
                            <div>
                              الأكسجين: <span className="bidi-ltr">{vit.oxygenSaturation ? `${vit.oxygenSaturation}%` : '-'}</span>
                            </div>
                            <div>
                              الوزن: <span className="bidi-ltr">{vit.weightKg ? `${vit.weightKg} kg` : '-'}</span>
                            </div>
                            <div>
                              الطول: <span className="bidi-ltr">{vit.heightCm ? `${vit.heightCm} cm` : '-'}</span>
                            </div>
                            <div className="font-bold text-[#173D5A] dark:text-[#4DB7BD]">
                              BMI: <span className="bidi-ltr">{vit.bmi || '-'}</span>
                            </div>
                          </div>
                        )}

                        {rec && (
                          <div className="grid grid-cols-1 md:grid-cols-2 gap-4 text-xs text-slate-700 dark:text-slate-300">
                            <div>
                              <span className="font-bold block text-slate-900 dark:text-white mb-0.5">
                                الفحص السريري وتفاصيل الحالة:
                              </span>
                              {rec.clinicalExamination || rec.presentIllness || 'غير مسجل'}
                            </div>
                            <div>
                              <span className="font-bold block text-slate-900 dark:text-white mb-0.5">
                                الخطة العلاجية والمتابعة:
                              </span>
                              {rec.treatmentPlan || 'غير مسجل'}
                              {rec.followUpNotes ? ` — متابعة: ${rec.followUpNotes}` : ''}
                            </div>
                          </div>
                        )}
                      </div>
                    );
                  })
                )}
              </div>
            )}

            {profileTab === 'prescriptions' && (
              <div className="space-y-4">
                {(profileData.prescriptions ?? []).length === 0 ? (
                  <div className="p-8 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 text-center text-xs text-slate-500">
                    لا توجد وصفات طبية مسجلة لهذا المريض.
                  </div>
                ) : (
                  profileData.prescriptions.map((rx: any) => (
                    <div
                      key={rx.id}
                      className="p-5 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 space-y-3"
                    >
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div className="text-xs text-slate-500">
                          وصفة رقم <span className="font-mono tabular-nums">#{rx.id}</span> · {rx.doctorName} · الحالة:{' '}
                          <span className="font-semibold text-[#22A06B]">
                            {rx.status === 'DISPENSED' ? 'تم الصرف' : 'صادرة'}
                          </span>
                        </div>
                        <div className="flex flex-wrap items-center gap-2">
                          <button
                            type="button"
                            onClick={() =>
                              setWaPayload({
                                title: `إرسال الوصفة الطبية #${rx.id} عبر واتساب`,
                                recipientName: pat.fullName,
                                phone: pat.phone || '',
                                currency,
                                message: buildPrescriptionWhatsAppMessage({
                                  clinicName,
                                  patientName: pat.fullName,
                                  doctorName: rx.doctorName,
                                  prescriptionId: rx.id,
                                  items: rx.items || [],
                                  generalInstructions: rx.generalInstructions,
                                }),
                              })
                            }
                            className="px-3 py-1.5 text-xs font-semibold rounded-lg bg-[#22A06B] hover:bg-[#1B8457] text-white inline-flex items-center gap-1.5 whitespace-nowrap"
                          >
                            <MessageCircle className="w-3.5 h-3.5" />
                            <span>إرسال عبر واتساب</span>
                          </button>
                          <button
                            type="button"
                            onClick={() =>
                              onRequestPrint(`وصفة طبية — ${pat.fullName}`, [
                                `المريض: ${pat.fullName} (${pat.mrn})`,
                                `الطبيب المعالج: ${rx.doctorName}`,
                                ...rx.items.map(
                                  (it: any, idx: number) =>
                                    `${idx + 1}. ${it.medicationName} — ${it.dosage} — ${it.frequency} — لمدة ${it.duration}`,
                                ),
                                `تعليمات عامة: ${rx.generalInstructions || 'حسب إرشادات الطبيب'}`,
                              ])
                            }
                            className="px-3 py-1.5 text-xs font-medium rounded-lg border border-slate-200 dark:border-slate-700 inline-flex items-center gap-1 whitespace-nowrap"
                          >
                            <Printer className="w-3.5 h-3.5" />
                            <span>طباعة الوصفة</span>
                          </button>
                        </div>
                      </div>
                      <div className="divide-y divide-slate-100 dark:divide-slate-800 text-xs">
                        {rx.items.map((it: any) => (
                          <div key={it.id} className="py-2 flex flex-wrap justify-between gap-2">
                            <span className="font-semibold text-slate-800 dark:text-white">
                              {it.medicationName} {it.concentration ? `(${it.concentration})` : ''}
                            </span>
                            <span className="text-slate-600 dark:text-slate-300">
                              {it.dosage} · {it.frequency} · {it.duration} · {it.route}
                            </span>
                          </div>
                        ))}
                      </div>
                    </div>
                  ))
                )}
              </div>
            )}

            {profileTab === 'labs' && (
              <div className="space-y-4">
                <div className="p-5 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800">
                  <h3 className="text-sm font-bold text-[#173D5A] dark:text-white mb-3">طلبات التحاليل المخبرية</h3>
                  {(profileData.labOrders ?? []).length === 0 ? (
                    <p className="text-xs text-slate-500">لا توجد طلبات تحاليل مسجلة.</p>
                  ) : (
                    <div className="divide-y divide-slate-100 dark:divide-slate-800 text-xs">
                      {profileData.labOrders.map((l: any) => (
                        <div key={l.id} className="py-2.5 space-y-1">
                          <div className="flex justify-between gap-2 font-semibold">
                            <span>{l.testName}</span>
                            <span className="text-[#173D5A] dark:text-[#4DB7BD]">
                              الحالة: {formatLabStatusAr(l.status)}
                            </span>
                          </div>
                          {l.results?.map((r: any) => (
                            <div key={r.id} className="text-slate-600 dark:text-slate-300 font-mono">
                              النتيجة: {r.resultSummary} {r.isAbnormal ? '(تتطلب مراجعة الطبيب)' : ''}
                            </div>
                          ))}
                        </div>
                      ))}
                    </div>
                  )}
                </div>

                <div className="p-5 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800">
                  <h3 className="text-sm font-bold text-[#173D5A] dark:text-white mb-3">طلبات الأشعة التشخيصية</h3>
                  {(profileData.radiologyOrders ?? []).length === 0 ? (
                    <p className="text-xs text-slate-500">لا توجد طلبات أشعة مسجلة.</p>
                  ) : (
                    <div className="divide-y divide-slate-100 dark:divide-slate-800 text-xs">
                      {profileData.radiologyOrders.map((r: any) => (
                        <div key={r.id} className="py-2.5 space-y-1">
                          <div className="flex justify-between gap-2 font-semibold">
                            <span>
                              {r.modality} — {r.bodyRegion}
                            </span>
                            <span className="text-[#173D5A] dark:text-[#4DB7BD]">
                              الحالة: {formatLabStatusAr(r.status)}
                            </span>
                          </div>
                          {r.reportText && <p className="text-slate-600 dark:text-slate-300">{r.reportText}</p>}
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              </div>
            )}

            {profileTab === 'invoices' && (
              <div className="p-5 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800">
                {(profileData.invoices ?? []).length === 0 ? (
                  <p className="text-xs text-slate-500 text-center py-4">
                    لا توجد فواتير مالية مسجلة أو غير مصرح بعرضها.
                  </p>
                ) : (
                  <div className="overflow-x-auto">
                    <table className="w-full text-xs text-start">
                      <thead>
                        <tr className="border-b border-slate-200 dark:border-slate-800 text-slate-500">
                          <th className="py-2 text-start">رقم الفاتورة</th>
                          <th className="py-2 text-start">الإجمالي</th>
                          <th className="py-2 text-start">المدفوع</th>
                          <th className="py-2 text-start">المتبقي</th>
                          <th className="py-2 text-start">الحالة</th>
                          <th className="py-2 text-start">مشاركة</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100 dark:divide-slate-800 font-mono tabular-nums">
                        {profileData.invoices.map((inv: any) => (
                          <tr key={inv.id}>
                            <td className="py-2.5 font-semibold">
                              <span className="bidi-ltr">{inv.invoiceNumber}</span>
                            </td>
                            <td className="py-2.5">
                              <span className="bidi-ltr">{formatMoney(inv.totalAmount, currency)}</span>
                            </td>
                            <td className="py-2.5 text-[#22A06B]">
                              <span className="bidi-ltr">{formatMoney(inv.paidAmount, currency)}</span>
                            </td>
                            <td className="py-2.5 text-[#DC5252]">
                              <span className="bidi-ltr">{formatMoney(inv.remainingAmount, currency)}</span>
                            </td>
                            <td
                              className={`py-2.5 font-sans font-semibold ${
                                inv.status === 'PAID'
                                  ? 'text-[#22A06B]'
                                  : inv.status === 'PARTIAL'
                                  ? 'text-[#E6A23C]'
                                  : 'text-[#DC5252]'
                              }`}
                            >
                              {formatInvoiceStatusAr(inv.status)}
                            </td>
                            <td className="py-2.5 font-sans">
                              <button
                                type="button"
                                onClick={() =>
                                  setWaPayload({
                                    title: `إرسال ملخص الفاتورة ${inv.invoiceNumber}`,
                                    recipientName: pat.fullName,
                                    phone: pat.phone || '',
                                    currency,
                                    message: buildInvoiceWhatsAppMessage({
                                      clinicName,
                                      patientName: pat.fullName,
                                      invoiceNumber: inv.invoiceNumber,
                                      totalAmountFormatted: formatMoney(inv.totalAmount, currency),
                                      paidAmountFormatted: formatMoney(inv.paidAmount, currency),
                                      remainingAmountFormatted: formatMoney(inv.remainingAmount, currency),
                                      statusLabelAr: formatInvoiceStatusAr(inv.status),
                                    }),
                                  })
                                }
                                className="px-2.5 py-1 rounded-lg border border-slate-200 dark:border-slate-700 text-[#22A06B] hover:bg-slate-50 dark:hover:bg-slate-800 font-semibold inline-flex items-center gap-1 whitespace-nowrap"
                              >
                                <MessageCircle className="w-3.5 h-3.5" />
                                <span>واتساب</span>
                              </button>
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
              </div>
            )}

            {profileTab === 'attachments' && (
              <div className="p-5 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 space-y-4">
                <div className="flex items-center justify-between">
                  <h3 className="text-sm font-bold text-[#173D5A] dark:text-white">المستندات والتقارير المرفقة</h3>
                  {canWritePatients && (
                    <label className="px-3.5 py-2 text-xs font-semibold rounded-lg bg-[#173D5A] text-white cursor-pointer inline-flex items-center gap-1.5">
                      <Upload className="w-3.5 h-3.5" />
                      <span>رفع مستند طبي</span>
                      <input type="file" className="hidden" onChange={handleAttachmentUpload} />
                    </label>
                  )}
                </div>

                {(profileData.attachments ?? []).length === 0 ? (
                  <p className="text-xs text-slate-500 py-4 text-center">لم يتم رفع مرفقات طبية بعد.</p>
                ) : (
                  <div className="divide-y divide-slate-100 dark:divide-slate-800 text-xs">
                    {profileData.attachments.map((att: any) => (
                      <div key={att.id} className="py-2.5 flex items-center justify-between">
                        <span className="inline-flex items-center gap-2 font-medium">
                          <FileText className="w-4 h-4 text-[#4DB7BD]" />
                          {att.fileName}
                        </span>
                        <span className="font-mono text-slate-500">
                          {Math.round((att.fileSizeBytes || 0) / 1024)} KB
                        </span>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            )}
          </>
        )}

        {/* Modal: Record New EMR Clinical Visit */}
        {showVisitModal && (
          <div
            role="dialog"
            aria-modal="true"
            aria-label="تسجيل زيارة طبية إلكترونية EMR"
            className="fixed inset-0 z-50 bg-slate-950/60 flex items-center justify-center p-4 overflow-y-auto"
          >
            <div className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 max-w-3xl w-full p-6 space-y-4 max-h-[90vh] overflow-y-auto">
              <div className="flex items-center justify-between pb-3 border-b border-slate-200 dark:border-slate-800">
                <h2 className="text-lg font-bold text-[#173D5A] dark:text-white">
                  تسجيل زيارة سريرية وسجل طبي EMR — {pat.fullName}
                </h2>
                <button
                  type="button"
                  aria-label="إغلاق نافذة الزيارة"
                  onClick={() => setShowVisitModal(false)}
                  className="p-1.5 rounded-lg text-slate-500 dark:text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>

              <form onSubmit={handleSaveClinicalVisit} className="space-y-4 text-xs">
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <label htmlFor="emr-doctor" className="block font-semibold mb-1">
                      الطبيب المعالج
                    </label>
                    <select
                      id="emr-doctor"
                      value={visitForm.doctorId}
                      onChange={(e) => setVisitForm({ ...visitForm, doctorId: Number(e.target.value) })}
                      className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2"
                    >
                      {doctors.map((d) => (
                        <option key={d.id} value={d.id}>
                          {d.fullName}
                        </option>
                      ))}
                    </select>
                  </div>
                  <div>
                    <label htmlFor="emr-cc" className="block font-semibold mb-1">
                      الشكوى الرئيسية (Chief Complaint) *
                    </label>
                    <input
                      id="emr-cc"
                      type="text"
                      required
                      value={visitForm.chiefComplaint}
                      onChange={(e) => setVisitForm({ ...visitForm, chiefComplaint: e.target.value })}
                      placeholder="مثال: ألم بالصدر مع مجهود / ارتفاع حرارة"
                      className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2"
                    />
                  </div>
                </div>

                {/* Vital Signs Strip with Live BMI */}
                <div className="p-3.5 rounded-xl bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-800">
                  <div className="flex items-center justify-between mb-2">
                    <span className="font-bold text-[#173D5A] dark:text-white">العلامات الحيوية (Vital Signs)</span>
                    <span className="font-mono tabular-nums font-semibold text-[#4DB7BD]">
                      BMI المحسوب تلقائياً: {liveBmi ?? '-'} ({bmiStatus.labelAr})
                    </span>
                  </div>
                  <div className="grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-7 gap-2">
                    <div>
                      <label htmlFor="v-bp" className="block text-[11px] text-slate-500">الضغط BP</label>
                      <input
                        id="v-bp"
                        type="text"
                        value={visitForm.bloodPressure}
                        onChange={(e) => setVisitForm({ ...visitForm, bloodPressure: e.target.value })}
                        className="w-full rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-2 py-1 font-mono"
                      />
                    </div>
                    <div>
                      <label htmlFor="v-hr" className="block text-[11px] text-slate-500">النبض HR</label>
                      <input
                        id="v-hr"
                        type="number"
                        value={visitForm.heartRate}
                        onChange={(e) => setVisitForm({ ...visitForm, heartRate: e.target.value })}
                        className="w-full rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-2 py-1 font-mono"
                      />
                    </div>
                    <div>
                      <label htmlFor="v-temp" className="block text-[11px] text-slate-500">الحرارة °C</label>
                      <input
                        id="v-temp"
                        type="number"
                        step="0.1"
                        value={visitForm.temperature}
                        onChange={(e) => setVisitForm({ ...visitForm, temperature: e.target.value })}
                        className="w-full rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-2 py-1 font-mono"
                      />
                    </div>
                    <div>
                      <label htmlFor="v-rr" className="block text-[11px] text-slate-500">التنفس RR</label>
                      <input
                        id="v-rr"
                        type="number"
                        value={visitForm.respiratoryRate}
                        onChange={(e) => setVisitForm({ ...visitForm, respiratoryRate: e.target.value })}
                        className="w-full rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-2 py-1 font-mono"
                      />
                    </div>
                    <div>
                      <label htmlFor="v-spo2" className="block text-[11px] text-slate-500">SpO2 %</label>
                      <input
                        id="v-spo2"
                        type="number"
                        value={visitForm.oxygenSaturation}
                        onChange={(e) => setVisitForm({ ...visitForm, oxygenSaturation: e.target.value })}
                        className="w-full rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-2 py-1 font-mono"
                      />
                    </div>
                    <div>
                      <label htmlFor="v-wt" className="block text-[11px] text-slate-500">الوزن kg</label>
                      <input
                        id="v-wt"
                        type="number"
                        step="0.5"
                        value={visitForm.weightKg}
                        onChange={(e) => setVisitForm({ ...visitForm, weightKg: e.target.value })}
                        className="w-full rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-2 py-1 font-mono"
                      />
                    </div>
                    <div>
                      <label htmlFor="v-ht" className="block text-[11px] text-slate-500">الطول cm</label>
                      <input
                        id="v-ht"
                        type="number"
                        value={visitForm.heightCm}
                        onChange={(e) => setVisitForm({ ...visitForm, heightCm: e.target.value })}
                        className="w-full rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-2 py-1 font-mono"
                      />
                    </div>
                  </div>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <label htmlFor="emr-exam" className="block font-semibold mb-1">
                      الفحص السريري (Clinical Examination)
                    </label>
                    <textarea
                      id="emr-exam"
                      rows={2}
                      value={visitForm.clinicalExamination}
                      onChange={(e) => setVisitForm({ ...visitForm, clinicalExamination: e.target.value })}
                      className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2"
                    />
                  </div>
                  <div>
                    <label htmlFor="emr-diag" className="block font-semibold mb-1">
                      التشخيص الطبي (Diagnosis) *
                    </label>
                    <input
                      id="emr-diag"
                      type="text"
                      required
                      value={visitForm.diagnosisText}
                      onChange={(e) => setVisitForm({ ...visitForm, diagnosisText: e.target.value })}
                      placeholder="التشخيص السريري + كود ICD اختياري"
                      className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 mb-2"
                    />
                    <input
                      type="text"
                      aria-label="خطة العلاج"
                      value={visitForm.treatmentPlan}
                      onChange={(e) => setVisitForm({ ...visitForm, treatmentPlan: e.target.value })}
                      placeholder="الخطة العلاجية وتوصيات المتابعة"
                      className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2"
                    />
                  </div>
                </div>

                {/* Optional Quick Prescription & Lab Order */}
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-2 border-t border-slate-100 dark:border-slate-800">
                  <div className="space-y-2">
                    <span className="font-bold block text-[#173D5A] dark:text-white">إصدار وصفة دوائية مرافقة (اختياري)</span>
                    <input
                      type="text"
                      aria-label="اسم الدواء في الوصفة"
                      value={visitForm.rxMedicationName}
                      onChange={(e) => setVisitForm({ ...visitForm, rxMedicationName: e.target.value })}
                      placeholder="اسم الدواء والتركيز (مثال: Amoxicillin 500mg)"
                      className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-1.5"
                    />
                    <div className="grid grid-cols-3 gap-1.5">
                      <input
                        type="text"
                        aria-label="الجرعة"
                        value={visitForm.rxDosage}
                        onChange={(e) => setVisitForm({ ...visitForm, rxDosage: e.target.value })}
                        className="rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-2 py-1"
                      />
                      <input
                        type="text"
                        aria-label="التكرار"
                        value={visitForm.rxFrequency}
                        onChange={(e) => setVisitForm({ ...visitForm, rxFrequency: e.target.value })}
                        className="rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-2 py-1"
                      />
                      <input
                        type="text"
                        aria-label="المدة"
                        value={visitForm.rxDuration}
                        onChange={(e) => setVisitForm({ ...visitForm, rxDuration: e.target.value })}
                        className="rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-2 py-1"
                      />
                    </div>
                  </div>

                  <div className="space-y-2">
                    <span className="font-bold block text-[#173D5A] dark:text-white">طلب تحليل مخبري فوري (اختياري)</span>
                    <input
                      type="text"
                      aria-label="اسم التحليل المطلوب"
                      value={visitForm.labTestName}
                      onChange={(e) => setVisitForm({ ...visitForm, labTestName: e.target.value })}
                      placeholder="مثال: CBC صورة دم كاملة / HbA1c"
                      className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-1.5"
                    />
                  </div>
                </div>

                <div className="flex justify-end gap-2 pt-3 border-t border-slate-200 dark:border-slate-800">
                  <button
                    type="button"
                    onClick={() => setShowVisitModal(false)}
                    className="px-4 py-2 rounded-lg border border-slate-300 dark:border-slate-700"
                  >
                    إلغاء
                  </button>
                  <button
                    type="submit"
                    className="px-5 py-2 rounded-lg bg-[#173D5A] hover:bg-[#102B40] text-white font-semibold"
                  >
                    اعتماد وحفظ السجل الطبي
                  </button>
                </div>
              </form>
            </div>
          </div>
        )}

        <WhatsAppShareModal payload={waPayload} onClose={() => setWaPayload(null)} />
      </div>
    );
  }

  // =========================================================================
  // MAIN PATIENTS LIST VIEW
  // =========================================================================
  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold text-[#173D5A] dark:text-white">إدارة المرضى والملفات الطبية</h1>
          <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
            إجمالي الملفات المطابقة: <span className="font-mono tabular-nums font-semibold">{totalCount}</span>
          </p>
        </div>

        {canWritePatients && (
          <button
            type="button"
            onClick={() => {
              setEditingPatient(null);
              setForm({
                fullName: '',
                gender: 'male',
                dateOfBirth: '1990-01-01',
                phone: '',
                email: '',
                address: '',
                nationalId: '',
                bloodType: 'O+',
                chronicDiseases: '',
                currentMedications: '',
                emergencyContactName: '',
                emergencyContactRelation: 'قريب',
                emergencyContactPhone: '',
                initialAllergy: '',
              });
              setShowAddModal(true);
            }}
            className="px-4 py-2 text-xs font-semibold rounded-lg bg-[#173D5A] hover:bg-[#102B40] text-white inline-flex items-center gap-1.5 whitespace-nowrap"
          >
            <Plus className="w-4 h-4" />
            <span>إضافة مريض جديد</span>
          </button>
        )}
      </div>

      {/* Search & Archive Filter Bar */}
      <div className="p-4 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 flex flex-wrap items-center justify-between gap-3">
        <form onSubmit={handleSearchSubmit} className="flex-1 min-w-[240px] flex items-center gap-2">
          <div className="relative flex-1">
            <Search className="w-4 h-4 text-slate-400 absolute top-3 end-3 pointer-events-none" />
            <input
              type="search"
              aria-label="البحث بالاسم أو الهاتف أو رقم الملف الطبي"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="ابحث بالاسم أو الهاتف أو رقم الملف..."
              className="w-full min-h-10 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 ps-3 pe-9 py-2 text-xs text-slate-900 dark:text-white"
            />
          </div>
          <button
            type="submit"
            className="min-h-10 px-4 py-2 text-xs font-semibold rounded-lg bg-slate-900 dark:bg-slate-700 text-white whitespace-nowrap"
          >
            بحث
          </button>
        </form>

        <button
          type="button"
          onClick={() => {
            setShowArchived(!showArchived);
            setPage(1);
          }}
          className={`min-h-10 px-3 py-2 text-xs font-medium rounded-lg border transition-colors whitespace-nowrap ${
            showArchived
              ? 'border-[#173D5A] bg-[#173D5A] text-white'
              : 'border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800'
          }`}
        >
          {showArchived ? 'عرض النشطين فقط' : 'تضمين الملفات المؤرشفة'}
        </button>
      </div>

      {/* Patients Data Table & Mobile Card List */}
      <div className="rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 overflow-hidden">
        {loading ? (
          <div className="p-8 text-center text-xs text-slate-500">جاري تحميل سجلات المرضى...</div>
        ) : patients.length === 0 ? (
          <div className="p-10 text-center space-y-3">
            <p className="text-sm text-slate-500 dark:text-slate-400">لا توجد ملفات مرضى مطابقة للبحث الحالي.</p>
            {canWritePatients && (
              <button
                type="button"
                onClick={() => setShowAddModal(true)}
                className="px-4 py-2 text-xs font-semibold rounded-lg bg-[#173D5A] text-white"
              >
                إضافة مريض جديد
              </button>
            )}
          </div>
        ) : (
          <>
            {/* Mobile Stacked Clinical Cards (< 768px) */}
            <div className="md:hidden divide-y divide-slate-100 dark:divide-slate-800">
              {patients.map((pat) => (
                <div key={pat.id} className="p-4 space-y-2.5">
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <div className="font-bold text-sm text-slate-900 dark:text-white truncate">
                        {pat.fullName}
                      </div>
                      <div className="mt-0.5 flex flex-wrap items-center gap-1.5 text-xs text-slate-500 dark:text-slate-400">
                        <span className="bidi-ltr font-mono tabular-nums font-semibold text-[#173D5A] dark:text-[#4DB7BD]">
                          {pat.mrn}
                        </span>
                        <span aria-hidden="true">·</span>
                        <span>{pat.gender === 'male' ? 'ذكر' : 'أنثى'}</span>
                        <span aria-hidden="true">·</span>
                        <span className="tabular-nums">{pat.age} سنة</span>
                        {pat.bloodType && (
                          <>
                            <span aria-hidden="true">·</span>
                            <span className="bidi-ltr font-mono font-semibold text-[#DC5252]">
                              {pat.bloodType}
                            </span>
                          </>
                        )}
                      </div>
                    </div>
                    <span className="bidi-ltr font-mono tabular-nums text-xs text-slate-600 dark:text-slate-300 shrink-0">
                      {pat.phone}
                    </span>
                  </div>

                  <p className="text-xs text-slate-500 dark:text-slate-400 line-clamp-1">
                    {pat.chronicDiseases || 'لا توجد أمراض مزمنة مسجلة'}
                  </p>

                  <div className="flex items-center gap-2 pt-1">
                    <button
                      type="button"
                      onClick={() => openPatientProfile(pat.id)}
                      className="flex-1 min-h-10 px-3 py-2 rounded-lg bg-[#173D5A] hover:bg-[#102B40] text-white text-xs font-semibold inline-flex items-center justify-center gap-1.5"
                    >
                      <FolderOpen className="w-3.5 h-3.5" />
                      <span>فتح الملف الطبي</span>
                    </button>
                    {canWritePatients && (
                      <button
                        type="button"
                        aria-label={`أرشفة ${pat.fullName}`}
                        onClick={() => handleArchiveToggle(pat)}
                        className="min-w-10 min-h-10 p-2 rounded-lg border border-slate-200 dark:border-slate-700 text-slate-500 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800 inline-flex items-center justify-center"
                      >
                        <Archive className="w-4 h-4" />
                      </button>
                    )}
                  </div>
                </div>
              ))}
            </div>

            {/* Desktop High-Density Data Table (>= 768px) */}
            <div className="hidden md:block overflow-x-auto">
              <table className="w-full text-xs text-start">
                <thead>
                  <tr className="border-b border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-800/40 text-slate-500 dark:text-slate-400">
                    <th className="py-3 px-4 text-start">رقم الملف MRN</th>
                    <th className="py-3 px-4 text-start">اسم المريض</th>
                    <th className="py-3 px-4 text-start">الجنس والعمر</th>
                    <th className="py-3 px-4 text-start">الهاتف</th>
                    <th className="py-3 px-4 text-start">الفصيلة والتاريخ المرضي</th>
                    <th className="py-3 px-4 text-end">الإجراءات</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                  {patients.map((pat) => (
                    <tr
                      key={pat.id}
                      className="hover:bg-slate-50/80 dark:hover:bg-slate-800/40 transition-colors"
                    >
                      <td className="py-3 px-4 font-mono tabular-nums font-semibold text-[#173D5A] dark:text-[#4DB7BD]">
                        <span className="bidi-ltr">{pat.mrn}</span>
                      </td>
                      <td className="py-3 px-4 font-semibold text-slate-900 dark:text-white">
                        {pat.fullName}
                      </td>
                      <td className="py-3 px-4 text-slate-600 dark:text-slate-300 tabular-nums">
                        {pat.gender === 'male' ? 'ذكر' : 'أنثى'} · {pat.age} سنة
                      </td>
                      <td className="py-3 px-4 font-mono tabular-nums text-slate-700 dark:text-slate-300">
                        <span className="bidi-ltr">{pat.phone}</span>
                      </td>
                      <td className="py-3 px-4 text-slate-500 dark:text-slate-400 max-w-xs truncate">
                        {pat.bloodType ? (
                          <>
                            <span className="bidi-ltr font-mono font-semibold text-[#DC5252]">
                              {pat.bloodType}
                            </span>
                            {' · '}
                          </>
                        ) : null}
                        {pat.chronicDiseases || 'لا توجد أمراض مزمنة مسجلة'}
                      </td>
                      <td className="py-3 px-4 text-end">
                        <div className="inline-flex items-center gap-2">
                          <button
                            type="button"
                            onClick={() => openPatientProfile(pat.id)}
                            className="px-3 py-1.5 rounded-lg bg-[#173D5A] hover:bg-[#102B40] text-white font-semibold inline-flex items-center gap-1 whitespace-nowrap"
                          >
                            <FolderOpen className="w-3.5 h-3.5" />
                            <span>فتح الملف</span>
                          </button>
                          {canWritePatients && (
                            <button
                              type="button"
                              aria-label={`أرشفة ${pat.fullName}`}
                              onClick={() => handleArchiveToggle(pat)}
                              className="p-1.5 rounded-lg border border-slate-200 dark:border-slate-700 text-slate-500 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white"
                            >
                              <Archive className="w-3.5 h-3.5" />
                            </button>
                          )}
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </>
        )}

        {/* Pagination Footer */}
        {totalPages > 1 && (
          <div className="px-4 py-3 border-t border-slate-200 dark:border-slate-800 flex items-center justify-between text-xs">
            <span className="tabular-nums text-slate-500 dark:text-slate-400">
              صفحة {page} من {totalPages}
            </span>
            <div className="flex items-center gap-2">
              <button
                type="button"
                disabled={page <= 1}
                onClick={() => setPage((p) => Math.max(1, p - 1))}
                className="min-h-9 px-3 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 disabled:opacity-40"
              >
                السابق
              </button>
              <button
                type="button"
                disabled={page >= totalPages}
                onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
                className="min-h-9 px-3 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 disabled:opacity-40"
              >
                التالي
              </button>
            </div>
          </div>
        )}
      </div>

      {/* Add / Edit Patient Modal */}
      {showAddModal && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="إضافة مريض جديد"
          className="fixed inset-0 z-50 bg-slate-950/60 flex items-center justify-center p-4 overflow-y-auto"
        >
          <div className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 max-w-2xl w-full p-6 space-y-4 max-h-[90vh] overflow-y-auto">
            <div className="flex items-center justify-between pb-3 border-b border-slate-200 dark:border-slate-800">
              <h2 className="text-lg font-bold text-[#173D5A] dark:text-white">
                {editingPatient ? 'تعديل بيانات المريض' : 'فتح ملف طبي لمريض جديد'}
              </h2>
              <button
                type="button"
                aria-label="إغلاق نافذة المريض"
                onClick={() => setShowAddModal(false)}
                className="p-1.5 rounded-lg text-slate-500 dark:text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <form onSubmit={handleSavePatient} className="space-y-3.5 text-xs">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label htmlFor="pat-name" className="block font-semibold mb-1">
                    الاسم الكامل للمريض *
                  </label>
                  <input
                    id="pat-name"
                    type="text"
                    required
                    value={form.fullName}
                    onChange={(e) => setForm({ ...form, fullName: e.target.value })}
                    className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2"
                  />
                </div>
                <div>
                  <label htmlFor="pat-phone" className="block font-semibold mb-1">
                    رقم الهاتف *
                  </label>
                  <input
                    id="pat-phone"
                    type="tel"
                    required
                    value={form.phone}
                    onChange={(e) => setForm({ ...form, phone: e.target.value })}
                    className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div>
                  <label htmlFor="pat-gender" className="block font-semibold mb-1">
                    الجنس
                  </label>
                  <select
                    id="pat-gender"
                    value={form.gender}
                    onChange={(e) => setForm({ ...form, gender: e.target.value })}
                    className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2"
                  >
                    <option value="male">ذكر</option>
                    <option value="female">أنثى</option>
                  </select>
                </div>
                <div>
                  <label htmlFor="pat-dob" className="block font-semibold mb-1">
                    تاريخ الميلاد *
                  </label>
                  <input
                    id="pat-dob"
                    type="date"
                    required
                    value={form.dateOfBirth}
                    onChange={(e) => setForm({ ...form, dateOfBirth: e.target.value })}
                    className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2"
                  />
                </div>
                <div>
                  <label htmlFor="pat-blood" className="block font-semibold mb-1">
                    فصيلة الدم
                  </label>
                  <select
                    id="pat-blood"
                    value={form.bloodType}
                    onChange={(e) => setForm({ ...form, bloodType: e.target.value })}
                    className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2"
                  >
                    {['A+', 'A-', 'B+', 'B-', 'AB+', 'AB-', 'O+', 'O-'].map((b) => (
                      <option key={b} value={b}>
                        {b}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label htmlFor="pat-chronic" className="block font-semibold mb-1">
                    الأمراض المزمنة
                  </label>
                  <input
                    id="pat-chronic"
                    type="text"
                    value={form.chronicDiseases}
                    onChange={(e) => setForm({ ...form, chronicDiseases: e.target.value })}
                    placeholder="مثال: ضغط الدم، السكري"
                    className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2"
                  />
                </div>
                <div>
                  <label htmlFor="pat-allergy" className="block font-semibold mb-1">
                    الحساسية الدوائية إن وجدت
                  </label>
                  <input
                    id="pat-allergy"
                    type="text"
                    value={form.initialAllergy}
                    onChange={(e) => setForm({ ...form, initialAllergy: e.target.value })}
                    placeholder="مثال: البنسلين"
                    className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label htmlFor="pat-meds" className="block font-semibold mb-1">
                    الأدوية الحالية
                  </label>
                  <input
                    id="pat-meds"
                    type="text"
                    value={form.currentMedications}
                    onChange={(e) => setForm({ ...form, currentMedications: e.target.value })}
                    className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2"
                  />
                </div>
                <div>
                  <label htmlFor="pat-address" className="block font-semibold mb-1">
                    العنوان
                  </label>
                  <input
                    id="pat-address"
                    type="text"
                    value={form.address}
                    onChange={(e) => setForm({ ...form, address: e.target.value })}
                    className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-2 border-t border-slate-100 dark:border-slate-800">
                <div>
                  <label htmlFor="pat-em-name" className="block font-semibold mb-1">
                    اسم جهة اتصال الطوارئ
                  </label>
                  <input
                    id="pat-em-name"
                    type="text"
                    value={form.emergencyContactName}
                    onChange={(e) => setForm({ ...form, emergencyContactName: e.target.value })}
                    className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2"
                  />
                </div>
                <div>
                  <label htmlFor="pat-em-phone" className="block font-semibold mb-1">
                    هاتف الطوارئ
                  </label>
                  <input
                    id="pat-em-phone"
                    type="tel"
                    value={form.emergencyContactPhone}
                    onChange={(e) => setForm({ ...form, emergencyContactPhone: e.target.value })}
                    className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2"
                  />
                </div>
              </div>

              <div className="flex justify-end gap-2 pt-3 border-t border-slate-200 dark:border-slate-800">
                <button
                  type="button"
                  onClick={() => setShowAddModal(false)}
                  className="px-4 py-2 rounded-lg border border-slate-300 dark:border-slate-700"
                >
                  إلغاء
                </button>
                <button
                  type="submit"
                  className="px-5 py-2 rounded-lg bg-[#173D5A] hover:bg-[#102B40] text-white font-semibold"
                >
                  حفظ وإنشاء الملف الطبي
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
