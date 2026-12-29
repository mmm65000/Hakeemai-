import React, { useEffect, useState } from 'react';
import {
  Calendar,
  Check,
  CheckCircle2,
  Clock,
  Copy,
  ExternalLink,
  Link2,
  MessageCircle,
  Plus,
  RefreshCw,
  Ticket,
  X,
  XCircle,
} from 'lucide-react';
import { apiFetch } from '../lib/firebase';
import { formatMoney } from '../utils/exportHelpers';
import { buildQueueConfirmationWhatsAppMessage } from '../utils/bookingAndInstallmentsLogic';
import { WhatsAppShareModal, type WhatsAppSharePayload } from './WhatsAppShareModal';

interface AppointmentsViewProps {
  currency: string;
  canWrite: boolean;
  clinicSlug?: string;
  clinicName?: string;
  onOpenPublicPortal?: (slug: string) => void;
  onNotify: (msg: string, type?: 'success' | 'error') => void;
}

const STATUS_LABELS: Record<string, string> = {
  PENDING: 'قيد المراجعة',
  CONFIRMED: 'مؤكد',
  CHECKED_IN: 'حضر بالاستقبال',
  IN_PROGRESS: 'داخل الكشف',
  COMPLETED: 'مكتمل',
  CANCELLED: 'ملغى',
  NO_SHOW: 'لم يحضر',
  WAITLIST: 'قائمة انتظار',
};

const ONLINE_REQ_STATUS_LABELS: Record<string, string> = {
  PENDING_RECEPTION: 'بانتظار تأكيد الاستقبال',
  CONFIRMED: 'تم التأكيد وتثبيت الموعد',
  REJECTED: 'معتذر عنه',
  CANCELLED: 'ملغى',
};

export function AppointmentsView({
  currency,
  canWrite,
  clinicSlug,
  clinicName,
  onOpenPublicPortal,
  onNotify,
}: AppointmentsViewProps) {
  const [appointments, setAppointments] = useState<any[]>([]);
  const [onlineRequests, setOnlineRequests] = useState<any[]>([]);
  const [resolvedSlug, setResolvedSlug] = useState<string>(clinicSlug || '');
  const [resolvedClinicName, setResolvedClinicName] = useState<string>(
    clinicName || 'مركز حكيم الطبي',
  );
  const [patients, setPatients] = useState<any[]>([]);
  const [doctors, setDoctors] = useState<any[]>([]);
  const [services, setServices] = useState<any[]>([]);
  const [branches, setBranches] = useState<any[]>([]);

  const [viewMode, setViewMode] = useState<'day' | 'week' | 'all'>('all');
  const [selectedDate, setSelectedDate] = useState(new Date().toISOString().slice(0, 10));
  const [doctorFilter, setDoctorFilter] = useState<string>('');
  const [statusFilter, setStatusFilter] = useState<string>('');
  const [loading, setLoading] = useState(true);
  const [copiedLink, setCopiedLink] = useState(false);

  const [waPayload, setWaPayload] = useState<WhatsAppSharePayload | null>(null);
  const [processingReqId, setProcessingReqId] = useState<number | null>(null);

  const [showModal, setShowModal] = useState(false);
  const [modalError, setModalError] = useState<string | null>(null);
  const [form, setForm] = useState({
    patientId: 0,
    doctorId: 0,
    branchId: 0,
    serviceName: 'كشف طبي استشاري',
    servicePrice: 500,
    appointmentDate: new Date().toISOString().slice(0, 10),
    startTime: '14:00',
    durationMin: 20,
    reason: '',
    isWaitlist: false,
  });

  const loadData = async () => {
    setLoading(true);
    try {
      const queryParams = new URLSearchParams();
      if (viewMode === 'day' && selectedDate) queryParams.set('date', selectedDate);
      if (doctorFilter) queryParams.set('doctorId', doctorFilter);
      if (statusFilter) queryParams.set('status', statusFilter);

      const [apptRes, onlineRes, patRes, dirRes] = await Promise.all([
        apiFetch<{ appointments: any[] }>(`/api/appointments?${queryParams.toString()}`),
        apiFetch<{
          clinicSlug: string;
          clinicNameAr: string;
          requests: any[];
        }>('/api/appointments/online-requests').catch(() => ({
          clinicSlug: clinicSlug || '',
          clinicNameAr: clinicName || 'مركز حكيم الطبي',
          requests: [],
        })),
        apiFetch<{ patients: any[] }>('/api/patients?pageSize=50'),
        apiFetch<{ doctors: any[]; services: any[]; branches: any[] }>('/api/directory'),
      ]);

      let list = apptRes.appointments;
      if (viewMode === 'week') {
        const base = new Date(`${selectedDate}T00:00:00`);
        const end = new Date(base.getTime() + 7 * 86400000).toISOString().slice(0, 10);
        list = list.filter((a) => a.appointmentDate >= selectedDate && a.appointmentDate <= end);
      }

      setAppointments(list);
      setOnlineRequests(onlineRes.requests ?? []);
      if (onlineRes.clinicSlug) setResolvedSlug(onlineRes.clinicSlug);
      if (onlineRes.clinicNameAr) setResolvedClinicName(onlineRes.clinicNameAr);
      setPatients(patRes.patients);
      setDoctors(dirRes.doctors);
      setServices(dirRes.services);
      setBranches(dirRes.branches);
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'تعذر تحميل المواعيد.', 'error');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void loadData();
  }, [viewMode, selectedDate, doctorFilter, statusFilter]);

  const publicBookingUrl = resolvedSlug
    ? `${
        typeof window !== 'undefined' ? window.location.origin : 'https://drhakeemai.com'
      }/?book=${encodeURIComponent(resolvedSlug)}`
    : '';

  const canonicalDisplayUrl = resolvedSlug
    ? `https://drhakeemai.com/?book=${encodeURIComponent(resolvedSlug)}`
    : '';

  const handleCopyPublicLink = async () => {
    if (!publicBookingUrl) return;
    try {
      await navigator.clipboard.writeText(publicBookingUrl);
      setCopiedLink(true);
      onNotify('تم نسخ رابط الحجز العام للعيادة بنجاح.');
      window.setTimeout(() => setCopiedLink(false), 2500);
    } catch {
      onNotify('تعذر نسخ الرابط تلقائياً.', 'error');
    }
  };

  const openWhatsAppForBooking = (params: {
    patientName: string;
    patientPhone: string;
    doctorName: string;
    appointmentDate: string;
    startTime: string;
    queueCode?: string | null;
    trackingCode?: string | null;
  }) => {
    const origin =
      typeof window !== 'undefined' ? window.location.origin : 'https://drhakeemai.com';
    const trackingUrl =
      resolvedSlug && params.trackingCode
        ? `${origin}/?book=${encodeURIComponent(resolvedSlug)}&track=${encodeURIComponent(
            params.trackingCode,
          )}`
        : null;

    const msg = buildQueueConfirmationWhatsAppMessage({
      clinicName: resolvedClinicName,
      patientName: params.patientName,
      doctorName: params.doctorName,
      appointmentDate: params.appointmentDate,
      startTime: params.startTime,
      queueCode: params.queueCode,
      trackingCode: params.trackingCode,
      trackingUrl,
    });

    setWaPayload({
      title: `إرسال تأكيد الموعد والدور عبر واتساب`,
      recipientName: params.patientName,
      phone: params.patientPhone,
      message: msg,
      currency,
    });
  };

  const handleConfirmOnlineRequest = async (reqRow: any) => {
    setProcessingReqId(reqRow.id);
    try {
      await apiFetch(`/api/appointments/online-requests/${reqRow.id}/confirm`, {
        method: 'POST',
        body: JSON.stringify({}),
      });
      onNotify(
        `تم تأكيد الحجز الإلكتروني (${reqRow.queueCode}) وإدراجه في جدول المواعيد الرسمي.`,
      );
      await loadData();
      openWhatsAppForBooking({
        patientName: reqRow.patientFullName,
        patientPhone: reqRow.patientPhone,
        doctorName: reqRow.doctorName,
        appointmentDate: reqRow.appointmentDate,
        startTime: reqRow.startTime,
        queueCode: reqRow.queueCode,
        trackingCode: reqRow.trackingCode,
      });
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'تعذر تأكيد الحجز الإلكتروني.', 'error');
    } finally {
      setProcessingReqId(null);
    }
  };

  const handleRejectOnlineRequest = async (reqRow: any) => {
    setProcessingReqId(reqRow.id);
    try {
      await apiFetch(`/api/appointments/online-requests/${reqRow.id}/reject`, {
        method: 'POST',
        body: JSON.stringify({
          receptionNotes: 'يرجى التواصل مع الاستقبال لاختيار موعد بديل متاح.',
        }),
      });
      onNotify(`تم الاعتذار عن طلب الحجز (${reqRow.trackingCode}).`);
      await loadData();
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'تعذر رفض الطلب.', 'error');
    } finally {
      setProcessingReqId(null);
    }
  };

  const handleBookAppointment = async (e: React.FormEvent) => {
    e.preventDefault();
    setModalError(null);
    try {
      await apiFetch('/api/appointments', {
        method: 'POST',
        body: JSON.stringify({
          patientId: Number(form.patientId),
          doctorId: Number(form.doctorId),
          branchId: form.branchId ? Number(form.branchId) : null,
          serviceName: form.serviceName,
          servicePrice: Number(form.servicePrice),
          appointmentDate: form.appointmentDate,
          startTime: form.startTime,
          durationMin: Number(form.durationMin),
          reason: form.reason,
          isWaitlist: form.isWaitlist,
        }),
      });
      onNotify(
        form.isWaitlist ? 'تمت الإضافة إلى قائمة الانتظار.' : 'تم تأكيد حجز الموعد بنجاح.',
      );
      setShowModal(false);
      void loadData();
    } catch (err) {
      setModalError(err instanceof Error ? err.message : 'تعذر حجز الموعد.');
    }
  };

  const handleStatusChange = async (apptId: number, nextStatus: string) => {
    try {
      await apiFetch(`/api/appointments/${apptId}`, {
        method: 'PATCH',
        body: JSON.stringify({ status: nextStatus }),
      });
      onNotify(`تم تحديث حالة الموعد إلى: ${STATUS_LABELS[nextStatus] ?? nextStatus}`);
      void loadData();
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'تعذر تحديث الحالة.', 'error');
    }
  };

  const pendingOnlineCount = onlineRequests.filter(
    (r) => r.status === 'PENDING_RECEPTION',
  ).length;

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold text-[#173D5A] dark:text-white">
            جدولة المواعيد وبوابة الحجز الذكي
          </h1>
          <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
            منع الحجز المزدوج، رابط حجز أونلاين عام للمرضى برقم دور ذكي، وتأكيد الاستقبال عبر واتساب
          </p>
        </div>

        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => void loadData()}
            className="p-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900"
            aria-label="تحديث المواعيد"
          >
            <RefreshCw className="w-4 h-4" />
          </button>
          {canWrite && (
            <button
              type="button"
              onClick={() => {
                setModalError(null);
                setForm({
                  patientId: patients[0]?.id ?? 0,
                  doctorId: doctors[0]?.id ?? 0,
                  branchId: branches[0]?.id ?? 0,
                  serviceName: services[0]?.nameAr ?? 'كشف طبي',
                  servicePrice: Number(
                    services[0]?.price ?? doctors[0]?.consultationFee ?? 500,
                  ),
                  appointmentDate: selectedDate,
                  startTime: '14:30',
                  durationMin: Number(services[0]?.durationMin ?? 20),
                  reason: '',
                  isWaitlist: false,
                });
                setShowModal(true);
              }}
              className="px-4 py-2 text-xs font-semibold rounded-lg bg-[#173D5A] hover:bg-[#102B40] text-white inline-flex items-center gap-1.5"
            >
              <Plus className="w-4 h-4" />
              <span>حجز موعد جديد</span>
            </button>
          )}
        </div>
      </div>

      {/* Public Clinic Online Booking Link Card */}
      {resolvedSlug && (
        <div className="p-4 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 flex flex-wrap items-center justify-between gap-3 text-xs">
          <div className="flex items-start sm:items-center gap-3 min-w-0">
            <div className="w-9 h-9 rounded-xl bg-[#173D5A]/10 dark:bg-[#4DB7BD]/15 text-[#173D5A] dark:text-[#8CE6EC] flex items-center justify-center shrink-0">
              <Link2 className="w-4 h-4" />
            </div>
            <div className="min-w-0">
              <div className="font-bold text-slate-900 dark:text-white">
                رابط الحجز العام لمرضى العيادة (برقم دور ذكي وتأكيد الاستقبال)
              </div>
              <div className="font-mono text-slate-500 dark:text-slate-400 truncate mt-0.5">
                <span className="bidi-ltr">{canonicalDisplayUrl}</span>
              </div>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={() => void handleCopyPublicLink()}
              className="min-h-9 px-3.5 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 font-semibold text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 inline-flex items-center gap-1.5"
            >
              {copiedLink ? (
                <Check className="w-3.5 h-3.5 text-[#22A06B]" />
              ) : (
                <Copy className="w-3.5 h-3.5" />
              )}
              <span>{copiedLink ? 'تم نسخ الرابط' : 'نسخ رابط الحجز'}</span>
            </button>
            {onOpenPublicPortal ? (
              <button
                type="button"
                onClick={() => onOpenPublicPortal(resolvedSlug)}
                className="min-h-9 px-3.5 py-1.5 rounded-lg bg-[#173D5A] hover:bg-[#102B40] text-white font-semibold inline-flex items-center gap-1.5"
              >
                <Ticket className="w-3.5 h-3.5 text-[#8CE6EC]" />
                <span>معاينة بوابة حجز المرضى</span>
              </button>
            ) : (
              <a
                href={publicBookingUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="min-h-9 px-3.5 py-1.5 rounded-lg bg-[#173D5A] hover:bg-[#102B40] text-white font-semibold inline-flex items-center gap-1.5"
              >
                <Ticket className="w-3.5 h-3.5 text-[#8CE6EC]" />
                <span>فتح بوابة الحجز</span>
                <ExternalLink className="w-3 h-3 opacity-80" />
              </a>
            )}
          </div>
        </div>
      )}

      {/* Online Patient Booking Requests & Smart Queue Confirmation Panel */}
      {onlineRequests.length > 0 && (
        <div className="rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 overflow-hidden">
          <div className="px-4 py-3.5 border-b border-slate-200 dark:border-slate-800 flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <Ticket className="w-4 h-4 text-[#173D5A] dark:text-[#8CE6EC]" />
              <h2 className="text-sm font-bold text-[#173D5A] dark:text-white">
                طلبات الحجز الأونلاين وأرقام الدور الذكي
              </h2>
              <span className="text-xs text-slate-500 dark:text-slate-400 tabular-nums">
                · {pendingOnlineCount} طلب بانتظار تأكيد الاستقبال
              </span>
            </div>
          </div>

          <div className="divide-y divide-slate-100 dark:divide-slate-800 text-xs">
            {onlineRequests.slice(0, 8).map((reqRow) => (
              <div
                key={reqRow.id}
                className="p-4 flex flex-wrap items-center justify-between gap-3 hover:bg-slate-50/70 dark:hover:bg-slate-800/30"
              >
                <div className="flex items-start gap-3 min-w-0">
                  <div className="px-3 py-2 rounded-xl bg-[#173D5A] text-white text-center shrink-0 min-w-[68px]">
                    <div className="text-[10px] text-slate-300">الدور</div>
                    <div className="font-mono tabular-nums font-bold text-sm text-[#8CE6EC]">
                      {reqRow.queueCode}
                    </div>
                  </div>
                  <div className="space-y-1 min-w-0">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="font-bold text-sm text-slate-900 dark:text-white">
                        {reqRow.patientFullName}
                      </span>
                      <span aria-hidden="true" className="text-slate-400">
                        ·
                      </span>
                      <span className="font-mono tabular-nums text-slate-600 dark:text-slate-300 bidi-ltr">
                        {reqRow.patientPhone}
                      </span>
                      <span aria-hidden="true" className="text-slate-400">
                        ·
                      </span>
                      <span className="font-mono text-slate-500 bidi-ltr">
                        {reqRow.trackingCode}
                      </span>
                    </div>
                    <div className="text-slate-600 dark:text-slate-300">
                      {reqRow.doctorName} · {reqRow.serviceName} ·{' '}
                      <span className="font-mono tabular-nums bidi-ltr">
                        {reqRow.appointmentDate}
                      </span>{' '}
                      الساعة{' '}
                      <span className="font-mono tabular-nums bidi-ltr">
                        {reqRow.startTime}
                      </span>
                    </div>
                    <div
                      className={`font-semibold ${
                        reqRow.status === 'CONFIRMED'
                          ? 'text-[#22A06B]'
                          : reqRow.status === 'REJECTED'
                          ? 'text-[#DC5252]'
                          : 'text-[#E6A23C]'
                      }`}
                    >
                      {ONLINE_REQ_STATUS_LABELS[reqRow.status] ?? reqRow.status}
                    </div>
                  </div>
                </div>

                <div className="flex flex-wrap items-center gap-2 shrink-0">
                  {canWrite && reqRow.status === 'PENDING_RECEPTION' && (
                    <>
                      <button
                        type="button"
                        disabled={processingReqId === reqRow.id}
                        onClick={() => void handleConfirmOnlineRequest(reqRow)}
                        className="min-h-9 px-3.5 py-1.5 rounded-lg bg-[#22A06B] hover:bg-[#1B8457] text-white font-semibold inline-flex items-center gap-1.5 disabled:opacity-50"
                      >
                        <CheckCircle2 className="w-3.5 h-3.5" />
                        <span>تأكيد الحجز وتثبيت الموعد</span>
                      </button>
                      <button
                        type="button"
                        disabled={processingReqId === reqRow.id}
                        onClick={() => void handleRejectOnlineRequest(reqRow)}
                        className="min-h-9 px-3 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 text-[#DC5252] hover:bg-red-50 dark:hover:bg-red-950/30 font-semibold inline-flex items-center gap-1 disabled:opacity-50"
                      >
                        <XCircle className="w-3.5 h-3.5" />
                        <span>اعتذار</span>
                      </button>
                    </>
                  )}
                  <button
                    type="button"
                    onClick={() =>
                      openWhatsAppForBooking({
                        patientName: reqRow.patientFullName,
                        patientPhone: reqRow.patientPhone,
                        doctorName: reqRow.doctorName,
                        appointmentDate: reqRow.appointmentDate,
                        startTime: reqRow.startTime,
                        queueCode: reqRow.queueCode,
                        trackingCode: reqRow.trackingCode,
                      })
                    }
                    className="min-h-9 px-3 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 text-[#22A06B] hover:bg-emerald-50 dark:hover:bg-emerald-950/30 font-semibold inline-flex items-center gap-1.5"
                  >
                    <MessageCircle className="w-3.5 h-3.5" />
                    <span>واتساب</span>
                  </button>
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Calendar View Mode & Filters */}
      <div className="p-4 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 flex flex-wrap items-center justify-between gap-3 text-xs">
        <div className="flex items-center gap-1 p-1 bg-slate-100 dark:bg-slate-800 rounded-lg">
          {[
            { id: 'day', label: 'يومي' },
            { id: 'week', label: 'أسبوعي (7 أيام)' },
            { id: 'all', label: 'كل المواعيد والشهر' },
          ].map((m) => (
            <button
              key={m.id}
              type="button"
              onClick={() => setViewMode(m.id as any)}
              className={`px-3 py-1.5 rounded-md font-semibold transition-colors ${
                viewMode === m.id
                  ? 'bg-white dark:bg-slate-900 text-[#173D5A] dark:text-white shadow-xs'
                  : 'text-slate-600 dark:text-slate-300'
              }`}
            >
              {m.label}
            </button>
          ))}
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <input
            type="date"
            aria-label="تاريخ عرض الجدول"
            value={selectedDate}
            onChange={(e) => setSelectedDate(e.target.value)}
            className="rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-1.5 font-mono"
          />

          <select
            aria-label="تصفية حسب الطبيب"
            value={doctorFilter}
            onChange={(e) => setDoctorFilter(e.target.value)}
            className="rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-1.5"
          >
            <option value="">جميع الأطباء</option>
            {doctors.map((d) => (
              <option key={d.id} value={d.id}>
                {d.fullName}
              </option>
            ))}
          </select>

          <select
            aria-label="تصفية حسب حالة الموعد"
            value={statusFilter}
            onChange={(e) => setStatusFilter(e.target.value)}
            className="rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-1.5"
          >
            <option value="">جميع الحالات</option>
            {Object.entries(STATUS_LABELS).map(([code, label]) => (
              <option key={code} value={code}>
                {label}
              </option>
            ))}
          </select>
        </div>
      </div>

      {/* Appointments Mobile Cards & Desktop Table */}
      <div className="rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 overflow-hidden">
        {loading ? (
          <div className="p-8 text-center text-xs text-slate-500">جاري تحميل جدول المواعيد...</div>
        ) : appointments.length === 0 ? (
          <div className="p-10 text-center space-y-3">
            <p className="text-sm text-slate-500 dark:text-slate-400">
              لا توجد مواعيد مسجلة ضمن الفلتر الحالي.
            </p>
            <div className="flex flex-wrap items-center justify-center gap-2">
              {(viewMode !== 'all' || doctorFilter || statusFilter) && (
                <button
                  type="button"
                  onClick={() => {
                    setViewMode('all');
                    setDoctorFilter('');
                    setStatusFilter('');
                  }}
                  className="px-3.5 py-2 text-xs font-medium rounded-lg border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200"
                >
                  عرض جميع المواعيد
                </button>
              )}
              {canWrite && (
                <button
                  type="button"
                  onClick={() => setShowModal(true)}
                  className="px-4 py-2 text-xs font-semibold rounded-lg bg-[#173D5A] text-white"
                >
                  حجز موعد جديد
                </button>
              )}
            </div>
          </div>
        ) : (
          <>
            {/* Mobile Appointment Cards (< 768px) */}
            <div className="md:hidden divide-y divide-slate-100 dark:divide-slate-800">
              {appointments.map((appt) => (
                <div key={appt.id} className="p-4 space-y-2.5 text-xs">
                  <div className="flex items-start justify-between gap-2">
                    <div>
                      <div className="font-bold text-sm text-slate-900 dark:text-white">
                        {appt.patientName}
                      </div>
                      <div className="text-slate-500 dark:text-slate-400 mt-0.5">
                        <span className="bidi-ltr font-mono">{appt.patientMrn}</span> ·{' '}
                        <span className="bidi-ltr font-mono">{appt.patientPhone}</span>
                      </div>
                    </div>
                    <span
                      className={`font-semibold shrink-0 ${
                        appt.status === 'COMPLETED'
                          ? 'text-[#22A06B]'
                          : appt.status === 'CANCELLED' || appt.status === 'NO_SHOW'
                          ? 'text-[#DC5252]'
                          : appt.status === 'CHECKED_IN' || appt.status === 'IN_PROGRESS'
                          ? 'text-[#4DB7BD]'
                          : 'text-[#173D5A] dark:text-slate-200'
                      }`}
                    >
                      {appt.isWaitlist ? 'انتظار · ' : ''}
                      {STATUS_LABELS[appt.status] ?? appt.status}
                    </span>
                  </div>

                  <div className="flex flex-wrap items-center gap-2 text-slate-600 dark:text-slate-300">
                    <span className="inline-flex items-center gap-1 font-mono tabular-nums">
                      <Calendar className="w-3.5 h-3.5 text-[#4DB7BD]" />
                      <span className="bidi-ltr">{appt.appointmentDate}</span>
                    </span>
                    <span aria-hidden="true">·</span>
                    <span className="inline-flex items-center gap-1 font-mono tabular-nums">
                      <Clock className="w-3.5 h-3.5 text-[#4DB7BD]" />
                      <span className="bidi-ltr">{appt.startTime}</span> ({appt.durationMin} د)
                    </span>
                  </div>

                  <div className="flex items-center justify-between gap-2 text-slate-600 dark:text-slate-300">
                    <span className="truncate">
                      {appt.doctorName} · {appt.serviceName}
                    </span>
                    <span className="bidi-ltr font-mono tabular-nums font-semibold text-[#173D5A] dark:text-white shrink-0">
                      {formatMoney(appt.servicePrice, currency)}
                    </span>
                  </div>

                  <div className="pt-1 flex items-center gap-2">
                    {canWrite && (
                      <select
                        aria-label={`تغيير حالة موعد ${appt.patientName}`}
                        value={appt.status}
                        onChange={(e) => void handleStatusChange(appt.id, e.target.value)}
                        className="flex-1 min-h-10 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-xs"
                      >
                        {Object.entries(STATUS_LABELS).map(([code, label]) => (
                          <option key={code} value={code}>
                            تحديث الحالة: {label}
                          </option>
                        ))}
                      </select>
                    )}
                    <button
                      type="button"
                      onClick={() =>
                        openWhatsAppForBooking({
                          patientName: appt.patientName,
                          patientPhone: appt.patientPhone || '',
                          doctorName: appt.doctorName,
                          appointmentDate: appt.appointmentDate,
                          startTime: appt.startTime,
                        })
                      }
                      className="min-h-10 px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 text-[#22A06B] font-semibold inline-flex items-center gap-1"
                    >
                      <MessageCircle className="w-3.5 h-3.5" />
                      <span>واتساب</span>
                    </button>
                  </div>
                </div>
              ))}
            </div>

            {/* Desktop High-Density Table (>= 768px) */}
            <div className="hidden md:block overflow-x-auto">
              <table className="w-full text-xs text-start">
                <thead>
                  <tr className="border-b border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-800/40 text-slate-500">
                    <th className="py-3 px-4 text-start">التاريخ والوقت</th>
                    <th className="py-3 px-4 text-start">المريض</th>
                    <th className="py-3 px-4 text-start">الطبيب والفرع</th>
                    <th className="py-3 px-4 text-start">الخدمة والقيمة</th>
                    <th className="py-3 px-4 text-start">الحالة</th>
                    <th className="py-3 px-4 text-end">إجراءات وتواصل</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                  {appointments.map((appt) => (
                    <tr key={appt.id} className="hover:bg-slate-50/70 dark:hover:bg-slate-800/30">
                      <td className="py-3 px-4 font-mono tabular-nums">
                        <div className="font-semibold text-slate-900 dark:text-white inline-flex items-center gap-1.5">
                          <Calendar className="w-3.5 h-3.5 text-[#4DB7BD]" />
                          <span className="bidi-ltr">{appt.appointmentDate}</span>
                        </div>
                        <div className="text-slate-500 inline-flex items-center gap-1 ms-2">
                          <Clock className="w-3 h-3" />
                          <span className="bidi-ltr">{appt.startTime}</span> ({appt.durationMin} د)
                        </div>
                      </td>
                      <td className="py-3 px-4">
                        <div className="font-semibold text-slate-900 dark:text-white">
                          {appt.patientName}
                        </div>
                        <div className="font-mono text-slate-500">
                          <span className="bidi-ltr">{appt.patientMrn}</span> ·{' '}
                          <span className="bidi-ltr">{appt.patientPhone}</span>
                        </div>
                      </td>
                      <td className="py-3 px-4">
                        <div className="font-medium text-slate-800 dark:text-slate-200">
                          {appt.doctorName}
                        </div>
                        <div className="text-slate-500">
                          {appt.specialtyName || 'عام'}{' '}
                          {appt.branchName ? `· ${appt.branchName}` : ''}
                        </div>
                      </td>
                      <td className="py-3 px-4">
                        <div>{appt.serviceName}</div>
                        <div className="bidi-ltr font-mono tabular-nums text-slate-500">
                          {formatMoney(appt.servicePrice, currency)}
                        </div>
                      </td>
                      <td className="py-3 px-4 font-semibold">
                        <span
                          className={
                            appt.status === 'COMPLETED'
                              ? 'text-[#22A06B]'
                              : appt.status === 'CANCELLED' || appt.status === 'NO_SHOW'
                              ? 'text-[#DC5252]'
                              : appt.status === 'CHECKED_IN' || appt.status === 'IN_PROGRESS'
                              ? 'text-[#4DB7BD]'
                              : 'text-[#173D5A] dark:text-slate-200'
                          }
                        >
                          {appt.isWaitlist ? 'قائمة انتظار · ' : ''}
                          {STATUS_LABELS[appt.status] ?? appt.status}
                        </span>
                      </td>
                      <td className="py-3 px-4 text-end">
                        <div className="inline-flex items-center gap-1.5">
                          <button
                            type="button"
                            aria-label={`إرسال تذكير واتساب للمريض ${appt.patientName}`}
                            onClick={() =>
                              openWhatsAppForBooking({
                                patientName: appt.patientName,
                                patientPhone: appt.patientPhone || '',
                                doctorName: appt.doctorName,
                                appointmentDate: appt.appointmentDate,
                                startTime: appt.startTime,
                              })
                            }
                            className="px-2.5 py-1 rounded-lg border border-slate-200 dark:border-slate-700 text-[#22A06B] hover:bg-emerald-50 dark:hover:bg-emerald-950/30 font-semibold inline-flex items-center gap-1"
                          >
                            <MessageCircle className="w-3.5 h-3.5" />
                            <span>واتساب</span>
                          </button>
                          {canWrite && (
                            <select
                              aria-label={`تغيير حالة موعد ${appt.patientName}`}
                              value={appt.status}
                              onChange={(e) => void handleStatusChange(appt.id, e.target.value)}
                              className="rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-2.5 py-1 text-xs"
                            >
                              {Object.entries(STATUS_LABELS).map(([code, label]) => (
                                <option key={code} value={code}>
                                  {label}
                                </option>
                              ))}
                            </select>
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
      </div>

      {/* Book Appointment Modal */}
      {showModal && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="حجز موعد جديد"
          className="fixed inset-0 z-50 bg-slate-950/60 flex items-center justify-center p-4 overflow-y-auto"
        >
          <div className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 max-w-xl w-full p-6 space-y-4 max-h-[90vh] overflow-y-auto">
            <div className="flex items-center justify-between pb-3 border-b border-slate-200 dark:border-slate-800">
              <h2 className="text-lg font-bold text-[#173D5A] dark:text-white">
                حجز موعد طبي جديد
              </h2>
              <button
                type="button"
                aria-label="إغلاق نافذة حجز الموعد"
                onClick={() => setShowModal(false)}
                className="p-1.5 rounded-lg text-slate-500 dark:text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {modalError && (
              <div
                role="alert"
                className="p-3 rounded-xl bg-red-50 dark:bg-red-950/40 border border-red-200 dark:border-red-900 text-xs text-[#DC5252] font-medium"
              >
                {modalError}
              </div>
            )}

            <form onSubmit={handleBookAppointment} className="space-y-3.5 text-xs">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label htmlFor="appt-patient" className="block font-semibold mb-1">
                    المريض *
                  </label>
                  <select
                    id="appt-patient"
                    required
                    value={form.patientId}
                    onChange={(e) => setForm({ ...form, patientId: Number(e.target.value) })}
                    className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2"
                  >
                    {patients.map((p) => (
                      <option key={p.id} value={p.id}>
                        {p.fullName} ({p.mrn})
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label htmlFor="appt-doctor" className="block font-semibold mb-1">
                    الطبيب المعالج *
                  </label>
                  <select
                    id="appt-doctor"
                    required
                    value={form.doctorId}
                    onChange={(e) => setForm({ ...form, doctorId: Number(e.target.value) })}
                    className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2"
                  >
                    {doctors.map((d) => (
                      <option key={d.id} value={d.id}>
                        {d.fullName}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label htmlFor="appt-service" className="block font-semibold mb-1">
                    الخدمة الطبية
                  </label>
                  <select
                    id="appt-service"
                    value={form.serviceName}
                    onChange={(e) => {
                      const srv = services.find((s) => s.nameAr === e.target.value);
                      setForm({
                        ...form,
                        serviceName: e.target.value,
                        servicePrice: srv ? Number(srv.price) : form.servicePrice,
                        durationMin: srv ? Number(srv.durationMin) : form.durationMin,
                      });
                    }}
                    className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2"
                  >
                    {services.map((s) => (
                      <option key={s.id} value={s.nameAr}>
                        {s.nameAr} ({s.price} {currency})
                      </option>
                    ))}
                    <option value="كشف طبي عام">كشف طبي عام</option>
                  </select>
                </div>

                <div>
                  <label htmlFor="appt-branch" className="block font-semibold mb-1">
                    الفرع
                  </label>
                  <select
                    id="appt-branch"
                    value={form.branchId}
                    onChange={(e) => setForm({ ...form, branchId: Number(e.target.value) })}
                    className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2"
                  >
                    {branches.map((b) => (
                      <option key={b.id} value={b.id}>
                        {b.nameAr}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div>
                  <label htmlFor="appt-date" className="block font-semibold mb-1">
                    التاريخ *
                  </label>
                  <input
                    id="appt-date"
                    type="date"
                    required
                    value={form.appointmentDate}
                    onChange={(e) => setForm({ ...form, appointmentDate: e.target.value })}
                    className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 font-mono"
                  />
                </div>
                <div>
                  <label htmlFor="appt-time" className="block font-semibold mb-1">
                    وقت البدء *
                  </label>
                  <input
                    id="appt-time"
                    type="time"
                    required
                    value={form.startTime}
                    onChange={(e) => setForm({ ...form, startTime: e.target.value })}
                    className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 font-mono"
                  />
                </div>
                <div>
                  <label htmlFor="appt-dur" className="block font-semibold mb-1">
                    المدة (دقيقة)
                  </label>
                  <input
                    id="appt-dur"
                    type="number"
                    min={5}
                    max={180}
                    value={form.durationMin}
                    onChange={(e) => setForm({ ...form, durationMin: Number(e.target.value) })}
                    className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 font-mono"
                  />
                </div>
              </div>

              <div>
                <label htmlFor="appt-reason" className="block font-semibold mb-1">
                  سبب الزيارة / ملاحظات الاستقبال
                </label>
                <input
                  id="appt-reason"
                  type="text"
                  value={form.reason}
                  onChange={(e) => setForm({ ...form, reason: e.target.value })}
                  placeholder="مثال: استشارة متابعة تحاليل"
                  className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2"
                />
              </div>

              <label className="inline-flex items-center gap-2 cursor-pointer">
                <input
                  type="checkbox"
                  checked={form.isWaitlist}
                  onChange={(e) => setForm({ ...form, isWaitlist: e.target.checked })}
                  className="rounded"
                />
                <span>إدراج في قائمة الانتظار (يتجاوز فحص امتلاء الفترة الزمنية)</span>
              </label>

              <div className="flex justify-end gap-2 pt-3 border-t border-slate-200 dark:border-slate-800">
                <button
                  type="button"
                  onClick={() => setShowModal(false)}
                  className="px-4 py-2 rounded-lg border border-slate-300 dark:border-slate-700"
                >
                  إلغاء
                </button>
                <button
                  type="submit"
                  className="px-5 py-2 rounded-lg bg-[#173D5A] hover:bg-[#102B40] text-white font-semibold"
                >
                  تأكيد الحجز
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* WhatsApp Share Modal */}
      <WhatsAppShareModal payload={waPayload} onClose={() => setWaPayload(null)} />
    </div>
  );
}
