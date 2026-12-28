import React, { useEffect, useMemo, useState } from 'react';
import { Printer, RefreshCw } from 'lucide-react';
import { apiFetch } from '../lib/firebase';
import type { AppLanguage } from '../types/hakeem';
import type {
  DentalChartSummaryMetrics,
  HealthTimelineCategory,
  HealthTimelineEvent,
} from '../utils/dentalAndTimelineLogic';

interface PatientOption {
  id: number;
  fullName: string;
  mrn: string;
}

interface HealthIntelligencePayload {
  patient: {
    id: number;
    mrn: string;
    fullName: string;
    gender: string;
    age: number | null;
    bloodType: string | null;
  };
  allergies: Array<{ id: number; allergen: string; severity: string }>;
  chronicDiseases: Array<{ id: number; diseaseName: string; status: string }>;
  vitalTrends: Array<{
    id: number;
    bloodPressure: string | null;
    heartRate: number | null;
    oxygenSaturation: number | null;
    bmi: string | null;
    recordedAt: string;
  }>;
  dentalSummary: DentalChartSummaryMetrics;
  timeline: HealthTimelineEvent[];
  countsByCategory: Record<HealthTimelineCategory, number>;
}

interface PatientHealthTimelinePanelProps {
  language: AppLanguage;
  initialPatientId?: number;
  onRequestPrint: (title: string, lines: string[]) => void;
  onNotify: (msg: string, type?: 'success' | 'error') => void;
}

type TimelineFilterGroup =
  | 'ALL'
  | 'EXAMS_VISITS'
  | 'VITALS'
  | 'DENTAL_SMILE'
  | 'IMAGING_LABS'
  | 'RX_AI';

const CATEGORY_LABELS: Record<
  HealthTimelineCategory,
  { ar: string; en: string }
> = {
  VISIT_EMR: { ar: 'زيارة سريرية', en: 'Clinical Visit' },
  SPECIALTY_EXAM: { ar: 'فحص تخصصي', en: 'Specialty Exam' },
  VITAL_SIGNS: { ar: 'علامات حيوية', en: 'Vital Signs' },
  DENTAL_PLAN: { ar: 'خطة أسنان', en: 'Dental Plan' },
  IMAGING_STUDY: { ar: 'تصوير طبي', en: 'Medical Imaging' },
  SMILE_SIMULATION: { ar: 'محاكاة ابتسامة', en: 'Smile Simulation' },
  LAB_RAD_ORDER: { ar: 'مختبر / أشعة', en: 'Lab / Radiology' },
  PRESCRIPTION: { ar: 'وصفة دوائية', en: 'Prescription' },
  AI_RECOMMENDATION: { ar: 'توصية سريرية AI', en: 'AI Clinical Note' },
};

export function PatientHealthTimelinePanel({
  language,
  initialPatientId,
  onRequestPrint,
  onNotify,
}: PatientHealthTimelinePanelProps) {
  const isAr = language === 'ar';

  const [patients, setPatients] = useState<PatientOption[]>([]);
  const [selectedPatientId, setSelectedPatientId] = useState<number>(0);
  const [payload, setPayload] = useState<HealthIntelligencePayload | null>(null);
  const [loading, setLoading] = useState<boolean>(true);
  const [filterGroup, setFilterGroup] = useState<TimelineFilterGroup>('ALL');

  const loadPatientTimeline = async (patientId: number) => {
    if (!patientId) return;
    setLoading(true);
    try {
      const res = await apiFetch<HealthIntelligencePayload>(
        `/api/patients/${patientId}/health-intelligence`,
      );
      setPayload(res);
    } catch (err) {
      onNotify(
        err instanceof Error
          ? err.message
          : 'تعذر تحميل الخط الزمني الصحي الشامل للمريض.',
        'error',
      );
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    const init = async () => {
      setLoading(true);
      try {
        const patRes = await apiFetch<{ patients: PatientOption[] }>(
          '/api/patients?pageSize=60',
        );
        const list = patRes.patients ?? [];
        setPatients(list);
        const preferred =
          (initialPatientId ? list.find((p) => p.id === initialPatientId) : undefined) ??
          list.find((p) => p.fullName.includes('فاطمة')) ??
          list[0];
        if (preferred) {
          setSelectedPatientId(preferred.id);
          await loadPatientTimeline(preferred.id);
        } else {
          setLoading(false);
        }
      } catch (err) {
        onNotify(
          err instanceof Error ? err.message : 'تعذر تحميل قائمة المرضى.',
          'error',
        );
        setLoading(false);
      }
    };
    void init();
  }, []);

  const filteredEvents = useMemo(() => {
    const list = payload?.timeline ?? [];
    if (filterGroup === 'ALL') return list;
    if (filterGroup === 'EXAMS_VISITS') {
      return list.filter(
        (e) => e.category === 'SPECIALTY_EXAM' || e.category === 'VISIT_EMR',
      );
    }
    if (filterGroup === 'VITALS') {
      return list.filter((e) => e.category === 'VITAL_SIGNS');
    }
    if (filterGroup === 'DENTAL_SMILE') {
      return list.filter(
        (e) => e.category === 'DENTAL_PLAN' || e.category === 'SMILE_SIMULATION',
      );
    }
    if (filterGroup === 'IMAGING_LABS') {
      return list.filter(
        (e) => e.category === 'IMAGING_STUDY' || e.category === 'LAB_RAD_ORDER',
      );
    }
    return list.filter(
      (e) => e.category === 'PRESCRIPTION' || e.category === 'AI_RECOMMENDATION',
    );
  }, [payload, filterGroup]);

  const handlePrintTimeline = () => {
    if (!payload) return;
    onRequestPrint(
      isAr
        ? `الملخص الصحي الزمني الشامل — ${payload.patient.fullName}`
        : `Longitudinal Health Intelligence Report — ${payload.patient.fullName}`,
      [
        `المريض: ${payload.patient.fullName} · رقم الملف: ${payload.patient.mrn} · العمر: ${
          payload.patient.age ?? '—'
        } · الفصيلة: ${payload.patient.bloodType ?? '—'}`,
        `الحساسية المسجلة: ${
          payload.allergies.map((a) => `${a.allergen} (${a.severity})`).join('، ') ||
          'لا توجد حساسية مسجلة'
        }`,
        `الأمراض المزمنة: ${
          payload.chronicDiseases.map((c) => c.diseaseName).join('، ') ||
          'لا توجد أمراض مزمنة مسجلة'
        }`,
        `مؤشر صحة الأسنان (DMFT): ${payload.dentalSummary.dmftIndex} (أسنان سليمة: ${payload.dentalSummary.soundCount}/32)`,
        ...filteredEvents.slice(0, 25).map((ev) => {
          const dt = new Date(ev.occurredAt).toLocaleDateString(
            isAr ? 'ar-EG' : 'en-US',
          );
          return `[${dt}] ${isAr ? ev.titleAr : ev.titleEn} (${ev.subtitle}): ${ev.summary}`;
        }),
      ],
    );
  };

  return (
    <div className="space-y-6">
      {/* Top Patient Selector & Longitudinal Clinical Summary */}
      <section className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5 space-y-4">
        <div className="flex flex-wrap items-end justify-between gap-4">
          <div className="w-full sm:w-96">
            <label
              htmlFor="timeline-patient-select"
              className="block text-xs font-semibold text-slate-700 dark:text-slate-200 mb-1"
            >
              {isAr
                ? 'اختر المريض لعرض السجل الزمني المتكامل (Health Intelligence)'
                : 'Select Patient for Longitudinal Health Timeline'}
            </label>
            <select
              id="timeline-patient-select"
              value={selectedPatientId}
              onChange={(e) => {
                const next = Number(e.target.value);
                setSelectedPatientId(next);
                void loadPatientTimeline(next);
              }}
              className="w-full h-10 px-3 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-xs text-slate-900 dark:text-slate-100"
            >
              {patients.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.fullName} · {p.mrn}
                </option>
              ))}
            </select>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => void loadPatientTimeline(selectedPatientId)}
              className="h-9 px-3.5 rounded-lg border border-slate-200 dark:border-slate-700 text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 inline-flex items-center gap-1.5 whitespace-nowrap"
            >
              <RefreshCw className="w-3.5 h-3.5" />
              <span>{isAr ? 'تحديث السجل' : 'Refresh'}</span>
            </button>

            {payload && (
              <button
                type="button"
                onClick={handlePrintTimeline}
                className="h-9 px-3.5 rounded-lg bg-[#173D5A] hover:bg-[#102B40] text-white text-xs font-semibold inline-flex items-center gap-1.5 whitespace-nowrap"
              >
                <Printer className="w-3.5 h-3.5 text-[#4DB7BD]" />
                <span>{isAr ? 'طباعة التقرير الزمني' : 'Print Timeline'}</span>
              </button>
            )}
          </div>
        </div>

        {/* Patient Core Medical Indicators */}
        {payload && (
          <div className="grid grid-cols-2 sm:grid-cols-5 gap-4 pt-4 border-t border-slate-200 dark:border-slate-800 text-xs">
            <div>
              <div className="text-slate-500 dark:text-slate-400">
                {isAr ? 'العمر / فصيلة الدم' : 'Age / Blood Type'}
              </div>
              <div className="text-sm font-bold font-mono tabular-nums text-[#173D5A] dark:text-white mt-0.5">
                {payload.patient.age ?? '—'} {isAr ? 'سنة' : 'yrs'} ·{' '}
                {payload.patient.bloodType || '—'}
              </div>
            </div>

            <div>
              <div className="text-slate-500 dark:text-slate-400">
                {isAr ? 'تنبيهات الحساسية' : 'Recorded Allergies'}
              </div>
              <div className="text-sm font-bold text-[#DC5252] mt-0.5 truncate">
                {payload.allergies.length > 0
                  ? payload.allergies.map((a) => a.allergen).join('، ')
                  : isAr
                  ? 'لا يوجد'
                  : 'None'}
              </div>
            </div>

            <div>
              <div className="text-slate-500 dark:text-slate-400">
                {isAr ? 'الأمراض المزمنة' : 'Chronic Conditions'}
              </div>
              <div className="text-sm font-bold text-slate-800 dark:text-slate-100 mt-0.5 truncate">
                {payload.chronicDiseases.length > 0
                  ? payload.chronicDiseases.map((c) => c.diseaseName).join('، ')
                  : isAr
                  ? 'لا يوجد'
                  : 'None'}
              </div>
            </div>

            <div>
              <div className="text-slate-500 dark:text-slate-400">
                {isAr ? 'مؤشر الأسنان DMFT' : 'Dental DMFT'}
              </div>
              <div className="text-sm font-bold font-mono tabular-nums text-[#173D5A] dark:text-[#4DB7BD] mt-0.5">
                {payload.dentalSummary.dmftIndex} ({payload.dentalSummary.soundCount}/32)
              </div>
            </div>

            <div>
              <div className="text-slate-500 dark:text-slate-400">
                {isAr ? 'إجمالي الأحداث السريرية' : 'Total Clinical Events'}
              </div>
              <div className="text-sm font-bold font-mono tabular-nums text-[#22A06B] mt-0.5">
                {payload.timeline.length}
              </div>
            </div>
          </div>
        )}

        {/* Longitudinal Vital Signs Strip (When available) */}
        {payload && payload.vitalTrends.length > 0 && (
          <div className="pt-3 border-t border-slate-100 dark:border-slate-800 space-y-2 text-xs">
            <div className="font-semibold text-slate-700 dark:text-slate-300">
              {isAr
                ? 'اتجاه العلامات الحيوية عبر الزيارات (BP · HR · SpO2 · BMI)'
                : 'Longitudinal Vital Sign Trends'}
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2.5">
              {payload.vitalTrends.map((vt) => (
                <div
                  key={vt.id}
                  className="p-2.5 rounded-lg bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 font-mono tabular-nums text-[11px]"
                >
                  <div className="text-slate-400">
                    {new Date(vt.recordedAt).toLocaleDateString(
                      isAr ? 'ar-EG' : 'en-US',
                    )}
                  </div>
                  <div className="font-semibold text-slate-800 dark:text-slate-100 mt-0.5">
                    BP {vt.bloodPressure ?? '—'} · HR {vt.heartRate ?? '—'}
                  </div>
                  <div className="text-slate-500">
                    SpO2 {vt.oxygenSaturation ? `${vt.oxygenSaturation}%` : '—'} · BMI{' '}
                    {vt.bmi ?? '—'}
                  </div>
                </div>
              ))}
            </div>
          </div>
        )}
      </section>

      {/* Filter Bar + Chronological Timeline Feed */}
      <section className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-200 dark:border-slate-800 pb-3">
          <div className="flex flex-wrap items-center gap-1 p-1 bg-slate-100 dark:bg-slate-950 rounded-lg text-xs">
            {(
              [
                { id: 'ALL', ar: 'جميع الأحداث', en: 'All Events' },
                { id: 'EXAMS_VISITS', ar: 'الفحوصات التخصصية والزيارات', en: 'Exams & Visits' },
                { id: 'VITALS', ar: 'العلامات الحيوية', en: 'Vitals' },
                { id: 'DENTAL_SMILE', ar: 'خطط الأسنان والابتسامة', en: 'Dental & Smile' },
                { id: 'IMAGING_LABS', ar: 'التصوير والمختبر', en: 'Imaging & Labs' },
                { id: 'RX_AI', ar: 'الوصفات وتوصيات AI', en: 'Rx & AI Notes' },
              ] as const
            ).map((btn) => {
              const active = filterGroup === btn.id;
              return (
                <button
                  key={btn.id}
                  type="button"
                  onClick={() => setFilterGroup(btn.id)}
                  className={`px-3 py-1.5 rounded-md font-medium transition-colors whitespace-nowrap ${
                    active
                      ? 'bg-white dark:bg-slate-800 text-slate-900 dark:text-white shadow-sm'
                      : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
                  }`}
                >
                  {isAr ? btn.ar : btn.en}
                </button>
              );
            })}
          </div>

          <span className="text-xs font-mono tabular-nums text-slate-500">
            {filteredEvents.length} {isAr ? 'حدث' : 'events'}
          </span>
        </div>

        {loading ? (
          <div className="py-10 text-center text-xs text-slate-500">
            {isAr ? 'جاري تجميع السجل الصحي المتكامل للمريض...' : 'Aggregating patient health timeline...'}
          </div>
        ) : filteredEvents.length === 0 ? (
          <div className="p-8 text-center text-xs text-slate-500 border border-dashed border-slate-200 dark:border-slate-800 rounded-xl">
            {isAr
              ? 'لا توجد أحداث سريرية ضمن هذا التصنيف حالياً.'
              : 'No clinical events match the selected filter.'}
          </div>
        ) : (
          <div className="divide-y divide-slate-200 dark:divide-slate-800">
            {filteredEvents.map((ev) => {
              const catMeta = CATEGORY_LABELS[ev.category];
              return (
                <div key={ev.uid} className="py-4 first:pt-0 last:pb-0 space-y-1 text-xs">
                  <div className="flex flex-wrap items-center justify-between gap-2 text-slate-500 dark:text-slate-400">
                    <div>
                      <span className="font-semibold text-[#173D5A] dark:text-[#4DB7BD]">
                        {isAr ? catMeta.ar : catMeta.en}
                      </span>
                      <span className="mx-1.5">·</span>
                      <span>{ev.subtitle}</span>
                      {ev.statusTag && (
                        <>
                          <span className="mx-1.5">·</span>
                          <span className="font-mono">{ev.statusTag}</span>
                        </>
                      )}
                    </div>
                    <span className="font-mono tabular-nums text-[11px]">
                      {new Date(ev.occurredAt).toLocaleString(
                        isAr ? 'ar-EG' : 'en-US',
                        {
                          year: 'numeric',
                          month: 'short',
                          day: 'numeric',
                          hour: '2-digit',
                          minute: '2-digit',
                        },
                      )}
                    </span>
                  </div>

                  <h4 className="text-sm font-bold text-slate-900 dark:text-white">
                    {isAr ? ev.titleAr : ev.titleEn}
                  </h4>

                  <p className="text-slate-600 dark:text-slate-300 leading-relaxed">
                    {ev.summary}
                  </p>
                </div>
              );
            })}
          </div>
        )}
      </section>
    </div>
  );
}
