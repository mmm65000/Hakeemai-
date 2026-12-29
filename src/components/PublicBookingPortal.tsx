import React, { useEffect, useMemo, useState } from 'react';
import {
  ArrowLeft,
  ArrowRight,
  Calendar,
  Check,
  Clock,
  Copy,
  ExternalLink,
  MapPin,
  MessageCircle,
  Printer,
  Search,
  Stethoscope,
  Ticket,
} from 'lucide-react';
import { formatMoney } from '../utils/exportHelpers';
import {
  buildQueueConfirmationWhatsAppMessage,
  buildWhatsAppUrl,
} from '../utils/bookingAndInstallmentsLogic';

interface PublicBookingPortalProps {
  initialClinicSlug?: string;
  initialTrackingCode?: string;
  language: 'ar' | 'en';
  onBackToPortal: () => void;
}

interface PublicClinicSummary {
  slug: string;
  nameAr: string;
  nameEn: string;
  phone: string | null;
  address: string | null;
  currency: string;
  isDemo: boolean;
}

const BOOKING_STATUS_AR: Record<string, string> = {
  PENDING_RECEPTION: 'بانتظار تأكيد الاستقبال',
  CONFIRMED: 'حجز مؤكد من الاستقبال',
  CHECKED_IN: 'تم تسجيل الوصول بالعيادة',
  IN_PROGRESS: 'داخل غرفة الكشف الآن',
  COMPLETED: 'اكتملت الزيارة',
  REJECTED: 'معتذر عنه — يرجى اختيار موعد آخر',
  CANCELLED: 'موعد ملغى',
  WAITLIST: 'مدرج بقائمة الانتظار',
};

export function PublicBookingPortal({
  initialClinicSlug,
  initialTrackingCode,
  language,
  onBackToPortal,
}: PublicBookingPortalProps) {
  const isAr = language === 'ar';
  const BackIcon = isAr ? ArrowRight : ArrowLeft;

  const [mode, setMode] = useState<'book' | 'track'>(
    initialTrackingCode ? 'track' : 'book',
  );

  // Clinics directory & active clinic detail
  const [clinics, setClinics] = useState<PublicClinicSummary[]>([]);
  const [selectedSlug, setSelectedSlug] = useState<string>(
    initialClinicSlug || 'hakeem-demo-center',
  );
  const [clinicDetail, setClinicDetail] = useState<any | null>(null);
  const [loadingClinic, setLoadingClinic] = useState(true);
  const [portalError, setPortalError] = useState<string | null>(null);

  // Booking form state
  const tomorrowIso = useMemo(
    () => new Date(Date.now() + 86400000).toISOString().slice(0, 10),
    [],
  );
  const [branchId, setBranchId] = useState<number>(0);
  const [doctorId, setDoctorId] = useState<number>(0);
  const [serviceName, setServiceName] = useState<string>('');
  const [appointmentDate, setAppointmentDate] = useState<string>(tomorrowIso);
  const [selectedSlot, setSelectedSlot] = useState<string>('');
  const [patientFullName, setPatientFullName] = useState<string>('');
  const [patientPhone, setPatientPhone] = useState<string>('');
  const [patientGender, setPatientGender] = useState<'male' | 'female'>('male');
  const [patientDob, setPatientDob] = useState<string>('1992-01-01');
  const [reason, setReason] = useState<string>('');

  // Live slot availability & queue depth
  const [availability, setAvailability] = useState<{
    isLeaveDay: boolean;
    slotDurationMin: number;
    availableSlots: string[];
    activeQueueDepth: number;
    nextQueueCode: string;
    estimatedWaitMinutes: number;
  } | null>(null);
  const [loadingSlots, setLoadingSlots] = useState(false);

  // Submission & issued Smart Queue Ticket
  const [submitting, setSubmitting] = useState(false);
  const [issuedTicket, setIssuedTicket] = useState<any | null>(null);
  const [copiedCode, setCopiedCode] = useState(false);

  // Tracking lookup state
  const [trackCodeInput, setTrackCodeInput] = useState(initialTrackingCode || '');
  const [trackPhoneInput, setTrackPhoneInput] = useState('');
  const [trackResult, setTrackResult] = useState<any | null>(null);
  const [trackLoading, setTrackLoading] = useState(false);
  const [trackError, setTrackError] = useState<string | null>(null);

  // 1. Load public clinics list
  useEffect(() => {
    let cancelled = false;
    const fetchClinics = async () => {
      try {
        const res = await fetch('/api/public/clinics');
        const data = await res.json();
        if (!cancelled && Array.isArray(data.clinics) && data.clinics.length > 0) {
          setClinics(data.clinics);
          if (initialClinicSlug) {
            setSelectedSlug(initialClinicSlug);
          } else if (!data.clinics.some((c: any) => c.slug === selectedSlug)) {
            setSelectedSlug(data.clinics[0].slug);
          }
        }
      } catch {
        // Handled by detail fetch error
      }
    };
    void fetchClinics();
    return () => {
      cancelled = true;
    };
  }, [initialClinicSlug]);

  // 2. Load selected clinic profile, doctors, branches, services
  useEffect(() => {
    if (!selectedSlug) return;
    let cancelled = false;
    const fetchClinicDetail = async () => {
      setLoadingClinic(true);
      setPortalError(null);
      try {
        const res = await fetch(`/api/public/clinics/${encodeURIComponent(selectedSlug)}`);
        const data = await res.json();
        if (!res.ok) {
          throw new Error(data.error || 'تعذر تحميل بيانات العيادة.');
        }
        if (cancelled) return;
        setClinicDetail(data);
        const firstBranch = data.branches?.[0]?.id ?? 0;
        const firstDoctor = data.doctors?.[0]?.id ?? 0;
        const firstService = data.services?.[0]?.nameAr ?? 'كشف طبي استشاري';
        setBranchId(firstBranch);
        setDoctorId(firstDoctor);
        setServiceName(firstService);
      } catch (err) {
        if (!cancelled) {
          setPortalError(err instanceof Error ? err.message : 'تعذر تحميل بوابة الحجز.');
        }
      } finally {
        if (!cancelled) setLoadingClinic(false);
      }
    };
    void fetchClinicDetail();
    return () => {
      cancelled = true;
    };
  }, [selectedSlug]);

  // 3. Load live slot availability & queue depth when doctor or date changes
  useEffect(() => {
    if (!selectedSlug || !doctorId || !appointmentDate) return;
    let cancelled = false;
    const fetchSlots = async () => {
      setLoadingSlots(true);
      try {
        const res = await fetch(
          `/api/public/clinics/${encodeURIComponent(
            selectedSlug,
          )}/availability?doctorId=${doctorId}&date=${encodeURIComponent(appointmentDate)}`,
        );
        const data = await res.json();
        if (!res.ok) throw new Error(data.error || 'تعذر حساب المواعيد المتاحة.');
        if (cancelled) return;
        setAvailability(data);
        setSelectedSlot((prev) =>
          data.availableSlots?.includes(prev) ? prev : data.availableSlots?.[0] ?? '',
        );
      } catch {
        if (!cancelled) setAvailability(null);
      } finally {
        if (!cancelled) setLoadingSlots(false);
      }
    };
    void fetchSlots();
    return () => {
      cancelled = true;
    };
  }, [selectedSlug, doctorId, appointmentDate]);

  const selectedDoctor = useMemo(
    () => (clinicDetail?.doctors ?? []).find((d: any) => d.id === doctorId) ?? null,
    [clinicDetail, doctorId],
  );

  const activeCurrency = clinicDetail?.clinic?.currency ?? 'EGP';

  const handleSubmitBooking = async (e: React.FormEvent) => {
    e.preventDefault();
    setPortalError(null);
    if (!selectedSlot) {
      setPortalError('يرجى اختيار وقت متاح للموعد من الفترات الظاهرة.');
      return;
    }
    setSubmitting(true);
    try {
      const res = await fetch(
        `/api/public/clinics/${encodeURIComponent(selectedSlug)}/book`,
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            doctorId,
            branchId: branchId || null,
            patientFullName,
            patientPhone,
            patientGender,
            patientDateOfBirth: patientDob,
            serviceName,
            appointmentDate,
            startTime: selectedSlot,
            reason,
          }),
        },
      );
      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.error || 'تعذر تسجيل طلب الحجز.');
      }
      setIssuedTicket(data.ticket);
      setTrackCodeInput(data.ticket.trackingCode);
      setTrackPhoneInput(patientPhone);
    } catch (err) {
      setPortalError(err instanceof Error ? err.message : 'تعذر إرسال طلب الحجز.');
    } finally {
      setSubmitting(false);
    }
  };

  const handleTrackLookup = async (e: React.FormEvent) => {
    e.preventDefault();
    setTrackError(null);
    setTrackResult(null);
    setTrackLoading(true);
    try {
      const res = await fetch(
        `/api/public/bookings/track/${encodeURIComponent(
          trackCodeInput.trim().toUpperCase(),
        )}?phone=${encodeURIComponent(trackPhoneInput.trim())}`,
      );
      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.error || 'لم يتم العثور على الحجز.');
      }
      setTrackResult(data.tracking);
    } catch (err) {
      setTrackError(err instanceof Error ? err.message : 'تعذر الاستعلام عن الحجز.');
    } finally {
      setTrackLoading(false);
    }
  };

  const copyTrackingCode = async (code: string) => {
    try {
      await navigator.clipboard.writeText(code);
      setCopiedCode(true);
      window.setTimeout(() => setCopiedCode(false), 2500);
    } catch {
      // Ignore
    }
  };

  const ticketSaveWhatsAppUrl = useMemo(() => {
    if (!issuedTicket) return '';
    const origin =
      typeof window !== 'undefined' ? window.location.origin : 'https://drhakeemai.com';
    const trackUrl = `${origin}/?book=${encodeURIComponent(
      issuedTicket.clinicSlug,
    )}&track=${encodeURIComponent(issuedTicket.trackingCode)}`;
    const msg = buildQueueConfirmationWhatsAppMessage({
      clinicName: issuedTicket.clinicNameAr,
      patientName: issuedTicket.patientFullName,
      doctorName: issuedTicket.doctorName,
      appointmentDate: issuedTicket.appointmentDate,
      startTime: issuedTicket.startTime,
      queueCode: issuedTicket.queueCode,
      trackingCode: issuedTicket.trackingCode,
      trackingUrl: trackUrl,
    });
    return buildWhatsAppUrl(patientPhone, msg, issuedTicket.currency || 'EGP');
  }, [issuedTicket, patientPhone]);

  return (
    <div className="min-h-screen bg-[#F4F7FA] dark:bg-[#0B1520] text-[#253746] dark:text-slate-100 flex flex-col">
      {/* Clean 3-Zone Public Booking Top Bar */}
      <header className="no-print sticky top-0 z-40 bg-white/95 dark:bg-slate-900/95 backdrop-blur-xs border-b border-slate-200 dark:border-slate-800">
        <div className="max-w-5xl mx-auto flex items-center justify-between gap-4 sm:gap-8 px-4 sm:px-6 py-3">
          <div className="flex items-center gap-2.5 min-w-0">
            <img
              src="/logo.png"
              alt={isAr ? 'شعار HAKEEM AI' : 'HAKEEM AI Logo'}
              referrerPolicy="no-referrer"
              className="w-8 h-8 rounded-lg object-contain shrink-0"
            />
            <span className="text-sm sm:text-lg font-bold text-[#173D5A] dark:text-white truncate">
              {isAr ? 'HAKEEM AI · حجز المرضى' : 'HAKEEM AI · Booking'}
            </span>
          </div>

          <nav
            aria-label={isAr ? 'أقسام بوابة المرضى' : 'Patient Portal Navigation'}
            className="hidden md:flex items-center gap-6 text-sm font-medium text-slate-600 dark:text-slate-300"
          >
            <button
              type="button"
              onClick={() => setMode('book')}
              className={`underline-offset-4 hover:underline transition-colors whitespace-nowrap shrink-0 ${
                mode === 'book'
                  ? 'text-[#173D5A] dark:text-white font-bold underline'
                  : 'hover:text-[#173D5A] dark:hover:text-white'
              }`}
            >
              {isAr ? 'حجز موعد جديد' : 'Book Appointment'}
            </button>
            <button
              type="button"
              onClick={() => setMode('track')}
              className={`underline-offset-4 hover:underline transition-colors whitespace-nowrap shrink-0 ${
                mode === 'track'
                  ? 'text-[#173D5A] dark:text-white font-bold underline'
                  : 'hover:text-[#173D5A] dark:hover:text-white'
              }`}
            >
              {isAr ? 'متابعة رقم الدور' : 'Track Queue Ticket'}
            </button>
          </nav>

          <button
            type="button"
            onClick={onBackToPortal}
            className="min-h-10 px-3 sm:px-3.5 py-2 rounded-lg border border-slate-200 dark:border-slate-700 text-xs font-semibold text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 inline-flex items-center gap-1.5 whitespace-nowrap shrink-0"
          >
            <BackIcon className="w-3.5 h-3.5 shrink-0" />
            <span>{isAr ? 'بوابة المنصة' : 'Clinic Portal'}</span>
          </button>
        </div>
      </header>

      <main className="flex-1 max-w-5xl w-full mx-auto px-4 sm:px-6 py-5 sm:py-8 space-y-5 sm:space-y-6">
        {/* Responsive Segmented Mode Switcher Toolbar */}
        <div className="no-print grid grid-cols-2 sm:inline-grid gap-1 p-1 bg-slate-200/70 dark:bg-slate-800 rounded-xl text-xs">
          <button
            type="button"
            onClick={() => setMode('book')}
            className={`min-h-10 px-4 py-2 rounded-lg font-semibold transition-colors whitespace-nowrap ${
              mode === 'book'
                ? 'bg-white dark:bg-slate-900 text-[#173D5A] dark:text-white shadow-xs'
                : 'text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white'
            }`}
          >
            {isAr ? 'حجز موعد جديد' : 'Book Appointment'}
          </button>
          <button
            type="button"
            onClick={() => setMode('track')}
            className={`min-h-10 px-4 py-2 rounded-lg font-semibold transition-colors whitespace-nowrap ${
              mode === 'track'
                ? 'bg-white dark:bg-slate-900 text-[#173D5A] dark:text-white shadow-xs'
                : 'text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white'
            }`}
          >
            {isAr ? 'متابعة رقم الدور' : 'Track Queue Ticket'}
          </button>
        </div>
        {mode === 'book' ? (
          <>
            {/* Clinic Header & Selector */}
            <div className="no-print bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 p-5 sm:p-6 space-y-4">
              <div className="flex flex-wrap items-start justify-between gap-4">
                <div className="space-y-1">
                  <div className="text-xs text-slate-500 dark:text-slate-400">
                    {isAr
                      ? 'حجز موعد إلكتروني مباشر مع إصدار رقم دور ذكي وتأكيد الاستقبال'
                      : 'Direct online clinic booking with Smart Daily Queue ticket'}
                  </div>
                  <h1 className="text-xl sm:text-2xl font-bold text-[#173D5A] dark:text-white">
                    {clinicDetail?.clinic
                      ? isAr
                        ? clinicDetail.clinic.nameAr
                        : clinicDetail.clinic.nameEn
                      : isAr
                      ? 'جاري تحميل بيانات العيادة...'
                      : 'Loading clinic...'}
                  </h1>
                  {clinicDetail?.clinic?.address && (
                    <div className="flex flex-wrap items-center gap-2 text-xs text-slate-600 dark:text-slate-300 pt-0.5">
                      <MapPin className="w-3.5 h-3.5 text-[#4DB7BD] shrink-0" />
                      <span>{clinicDetail.clinic.address}</span>
                      {clinicDetail.clinic.phone && (
                        <>
                          <span aria-hidden="true">·</span>
                          <span className="bidi-ltr font-mono tabular-nums">
                            {clinicDetail.clinic.phone}
                          </span>
                        </>
                      )}
                    </div>
                  )}
                </div>

                {clinics.length > 1 && (
                  <div className="w-full sm:w-auto">
                    <label
                      htmlFor="public-clinic-select"
                      className="block text-[11px] font-semibold text-slate-500 dark:text-slate-400 mb-1"
                    >
                      {isAr ? 'اختيار العيادة / المركز الطبي' : 'Select Medical Center'}
                    </label>
                    <select
                      id="public-clinic-select"
                      value={selectedSlug}
                      onChange={(e) => {
                        setIssuedTicket(null);
                        setSelectedSlug(e.target.value);
                      }}
                      className="w-full sm:w-64 min-h-10 rounded-lg border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 px-3 py-2 text-xs font-semibold"
                    >
                      {clinics.map((c) => (
                        <option key={c.slug} value={c.slug}>
                          {isAr ? c.nameAr : c.nameEn}
                        </option>
                      ))}
                    </select>
                  </div>
                )}
              </div>
            </div>

            {portalError && (
              <div
                role="alert"
                className="no-print p-4 rounded-xl bg-red-50 dark:bg-red-950/40 border border-red-200 dark:border-red-900 text-xs font-medium text-[#DC5252]"
              >
                {portalError}
              </div>
            )}

            {/* Issued Smart Queue Ticket Receipt */}
            {issuedTicket ? (
              <div className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 p-6 sm:p-8 space-y-6">
                <div className="flex flex-wrap items-start justify-between gap-4 pb-5 border-b border-slate-200 dark:border-slate-800">
                  <div className="space-y-1">
                    <div className="text-xs font-semibold text-[#22A06B]">
                      {isAr
                        ? 'تم استلام طلب الحجز وإصدار بطاقة الدور الذكي بنجاح'
                        : 'Booking Request Submitted & Smart Queue Ticket Issued'}
                    </div>
                    <h2 className="text-xl sm:text-2xl font-bold text-[#173D5A] dark:text-white">
                      {issuedTicket.clinicNameAr}
                    </h2>
                    <p className="text-xs text-slate-500 dark:text-slate-400">
                      {isAr
                        ? 'سيقوم موظف الاستقبال بمراجعة وتأكيد موعدك قريباً. احتفظ بكود المتابعة أدناه.'
                        : 'Clinic reception will confirm your slot shortly. Save your tracking code below.'}
                    </p>
                  </div>

                  <div className="p-4 rounded-2xl bg-[#173D5A] text-white text-center min-w-[150px]">
                    <div className="text-[11px] text-slate-300">
                      {isAr ? 'رقم الدور الذكي' : 'Smart Queue No.'}
                    </div>
                    <div className="text-3xl font-bold font-mono tabular-nums tracking-tight text-[#8CE6EC] mt-0.5">
                      {issuedTicket.queueCode}
                    </div>
                  </div>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4 text-xs">
                  <div className="p-3.5 rounded-xl bg-slate-50 dark:bg-slate-800/50 space-y-1">
                    <div className="text-slate-500 dark:text-slate-400">كود متابعة الحجز</div>
                    <div className="font-mono tabular-nums font-bold text-sm text-[#173D5A] dark:text-[#8CE6EC] flex items-center justify-between gap-2">
                      <span className="bidi-ltr">{issuedTicket.trackingCode}</span>
                      <button
                        type="button"
                        onClick={() => void copyTrackingCode(issuedTicket.trackingCode)}
                        className="no-print p-1 rounded hover:bg-slate-200 dark:hover:bg-slate-700"
                        aria-label="نسخ كود متابعة الحجز"
                      >
                        {copiedCode ? (
                          <Check className="w-3.5 h-3.5 text-[#22A06B]" />
                        ) : (
                          <Copy className="w-3.5 h-3.5" />
                        )}
                      </button>
                    </div>
                  </div>

                  <div className="p-3.5 rounded-xl bg-slate-50 dark:bg-slate-800/50 space-y-1">
                    <div className="text-slate-500 dark:text-slate-400">الطبيب والخدمة</div>
                    <div className="font-semibold text-slate-900 dark:text-white">
                      {issuedTicket.doctorName}
                    </div>
                    <div className="text-slate-500">{issuedTicket.serviceName}</div>
                  </div>

                  <div className="p-3.5 rounded-xl bg-slate-50 dark:bg-slate-800/50 space-y-1">
                    <div className="text-slate-500 dark:text-slate-400">التاريخ والوقت</div>
                    <div className="font-mono tabular-nums font-semibold text-slate-900 dark:text-white">
                      <span className="bidi-ltr">{issuedTicket.appointmentDate}</span> ·{' '}
                      <span className="bidi-ltr">{issuedTicket.startTime}</span>
                    </div>
                    <div className="font-mono tabular-nums text-slate-500">
                      {formatMoney(issuedTicket.estimatedFee, issuedTicket.currency)}
                    </div>
                  </div>

                  <div className="p-3.5 rounded-xl bg-slate-50 dark:bg-slate-800/50 space-y-1">
                    <div className="text-slate-500 dark:text-slate-400">تقدير الدور والانتظار</div>
                    <div className="font-semibold text-slate-900 dark:text-white tabular-nums">
                      قبلك في الدور: {issuedTicket.patientsAhead} مراجع
                    </div>
                    <div className="text-slate-500 tabular-nums">
                      الانتظار التقريبي: {issuedTicket.estimatedWaitMinutes} دقيقة
                    </div>
                  </div>
                </div>

                <div className="no-print flex flex-wrap items-center justify-between gap-3 pt-4 border-t border-slate-200 dark:border-slate-800">
                  <div className="flex flex-wrap items-center gap-2">
                    <button
                      type="button"
                      onClick={() => window.print()}
                      className="min-h-10 px-4 py-2 rounded-lg border border-slate-300 dark:border-slate-700 text-xs font-semibold inline-flex items-center gap-1.5"
                    >
                      <Printer className="w-3.5 h-3.5" />
                      <span>طباعة بطاقة الدور PDF</span>
                    </button>
                    {ticketSaveWhatsAppUrl && (
                      <a
                        href={ticketSaveWhatsAppUrl}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="min-h-10 px-4 py-2 rounded-lg bg-[#22A06B] hover:bg-[#1B8457] text-white text-xs font-semibold inline-flex items-center gap-1.5"
                      >
                        <MessageCircle className="w-3.5 h-3.5" />
                        <span>حفظ ومشاركة التذكرة عبر واتساب</span>
                        <ExternalLink className="w-3 h-3 opacity-80" />
                      </a>
                    )}
                  </div>

                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() => setMode('track')}
                      className="min-h-10 px-4 py-2 rounded-lg bg-[#173D5A] text-white text-xs font-semibold"
                    >
                      متابعة حالة التأكيد الآن
                    </button>
                    <button
                      type="button"
                      onClick={() => setIssuedTicket(null)}
                      className="min-h-10 px-3.5 py-2 rounded-lg text-xs font-medium text-slate-600 dark:text-slate-300 hover:underline"
                    >
                      حجز موعد آخر
                    </button>
                  </div>
                </div>
              </div>
            ) : loadingClinic ? (
              <div className="p-10 rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 text-center text-xs text-slate-500">
                جاري تجهيز جدول أطباء العيادة والمواعيد المتاحة...
              </div>
            ) : (
              /* Interactive 2-Column Booking Form + Live Slot Grid */
              <form
                onSubmit={handleSubmitBooking}
                className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start"
              >
                {/* Left 7 cols: Doctor, Date & Real-Time Slot Grid */}
                <div className="lg:col-span-7 bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 p-5 sm:p-6 space-y-5">
                  <h2 className="text-base font-bold text-[#173D5A] dark:text-white flex items-center gap-2">
                    <Stethoscope className="w-4 h-4 text-[#4DB7BD]" />
                    <span>1. اختيار الطبيب والفترة الزمنية المتاحة</span>
                  </h2>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5 text-xs">
                    {(clinicDetail?.branches ?? []).length > 0 && (
                      <div>
                        <label htmlFor="pub-branch" className="block font-semibold mb-1">
                          الفرع
                        </label>
                        <select
                          id="pub-branch"
                          value={branchId}
                          onChange={(e) => setBranchId(Number(e.target.value))}
                          className="w-full min-h-10 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2"
                        >
                          {(clinicDetail?.branches ?? []).map((b: any) => (
                            <option key={b.id} value={b.id}>
                              {b.nameAr}
                            </option>
                          ))}
                        </select>
                      </div>
                    )}

                    <div>
                      <label htmlFor="pub-doctor" className="block font-semibold mb-1">
                        الطبيب المعالج *
                      </label>
                      <select
                        id="pub-doctor"
                        required
                        value={doctorId}
                        onChange={(e) => setDoctorId(Number(e.target.value))}
                        className="w-full min-h-10 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2"
                      >
                        {(clinicDetail?.doctors ?? []).map((d: any) => (
                          <option key={d.id} value={d.id}>
                            {d.fullName} — {d.specialtyNameAr}
                          </option>
                        ))}
                      </select>
                    </div>

                    <div>
                      <label htmlFor="pub-service" className="block font-semibold mb-1">
                        نوع الكشف أو الخدمة
                      </label>
                      <select
                        id="pub-service"
                        value={serviceName}
                        onChange={(e) => setServiceName(e.target.value)}
                        className="w-full min-h-10 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2"
                      >
                        {(clinicDetail?.services ?? []).map((s: any) => (
                          <option key={s.id} value={s.nameAr}>
                            {s.nameAr} ({formatMoney(s.price, activeCurrency)})
                          </option>
                        ))}
                        <option value="كشف طبي استشاري">
                          كشف طبي استشاري (
                          {formatMoney(selectedDoctor?.consultationFee ?? 500, activeCurrency)})
                        </option>
                      </select>
                    </div>

                    <div>
                      <label htmlFor="pub-date" className="block font-semibold mb-1">
                        تاريخ الموعد المطلوب *
                      </label>
                      <input
                        id="pub-date"
                        type="date"
                        required
                        min={new Date().toISOString().slice(0, 10)}
                        value={appointmentDate}
                        onChange={(e) => setAppointmentDate(e.target.value)}
                        className="w-full min-h-10 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 font-mono tabular-nums"
                      />
                    </div>
                  </div>

                  {/* Smart Queue Live Preview Strip */}
                  {availability && !availability.isLeaveDay && (
                    <div className="p-3.5 rounded-xl bg-slate-50 dark:bg-slate-800/60 border border-slate-200/80 dark:border-slate-700/70 flex flex-wrap items-center justify-between gap-3 text-xs">
                      <div className="flex items-center gap-2">
                        <Ticket className="w-4 h-4 text-[#173D5A] dark:text-[#8CE6EC]" />
                        <span>
                          رقم الدور المتوقع عند الحجز:{' '}
                          <strong className="font-mono tabular-nums text-[#173D5A] dark:text-[#8CE6EC]">
                            {availability.nextQueueCode}
                          </strong>
                        </span>
                      </div>
                      <div className="text-slate-500 dark:text-slate-400 tabular-nums">
                        الحجوزات النشطة في هذا اليوم: {availability.activeQueueDepth} مراجع
                      </div>
                    </div>
                  )}

                  {/* Available Time Slots Grid */}
                  <div className="space-y-2.5">
                    <div className="flex items-center justify-between text-xs">
                      <span className="font-semibold text-slate-800 dark:text-slate-200">
                        الفترات الزمنية المتاحة للحجز الفوري
                      </span>
                      {selectedSlot && (
                        <span className="font-mono tabular-nums font-semibold text-[#173D5A] dark:text-[#8CE6EC]">
                          الوقت المختار: {selectedSlot}
                        </span>
                      )}
                    </div>

                    {loadingSlots ? (
                      <div className="p-6 text-center text-xs text-slate-500">
                        جاري فحص جدول الطبيب...
                      </div>
                    ) : availability?.isLeaveDay ? (
                      <div className="p-5 rounded-xl bg-amber-50 dark:bg-amber-950/30 border border-amber-200 dark:border-amber-900 text-xs text-amber-800 dark:text-amber-200">
                        هذا اليوم عطلة أسبوعية للطبيب المختار. يرجى اختيار تاريخ آخر لعرض الفترات المتاحة.
                      </div>
                    ) : (availability?.availableSlots ?? []).length === 0 ? (
                      <div className="p-5 rounded-xl bg-slate-50 dark:bg-slate-800/40 text-xs text-slate-500 text-center">
                        اكتملت جميع الفترات المتاحة في هذا اليوم. يرجى اختيار يوم آخر.
                      </div>
                    ) : (
                      <div className="grid grid-cols-3 sm:grid-cols-5 gap-2 max-h-56 overflow-y-auto p-1">
                        {availability!.availableSlots.map((slot) => {
                          const active = selectedSlot === slot;
                          return (
                            <button
                              key={slot}
                              type="button"
                              onClick={() => setSelectedSlot(slot)}
                              className={`min-h-10 px-2.5 py-2 rounded-lg text-xs font-mono tabular-nums font-semibold border transition-colors ${
                                active
                                  ? 'bg-[#173D5A] text-white border-[#173D5A]'
                                  : 'bg-white dark:bg-slate-950 text-slate-700 dark:text-slate-200 border-slate-200 dark:border-slate-800 hover:border-[#173D5A]'
                              }`}
                            >
                              {slot}
                            </button>
                          );
                        })}
                      </div>
                    )}
                  </div>
                </div>

                {/* Right 5 cols: Patient Details & Submit */}
                <div className="lg:col-span-5 bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 p-5 sm:p-6 space-y-4 text-xs">
                  <h2 className="text-base font-bold text-[#173D5A] dark:text-white">
                    2. بيانات المريض وإصدار رقم الدور
                  </h2>

                  <div>
                    <label htmlFor="pub-pat-name" className="block font-semibold mb-1">
                      الاسم الثلاثي للمريض *
                    </label>
                    <input
                      id="pub-pat-name"
                      type="text"
                      required
                      minLength={3}
                      value={patientFullName}
                      onChange={(e) => setPatientFullName(e.target.value)}
                      placeholder="مثال: أحمد محمد الشافعي"
                      className="w-full min-h-10 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2"
                    />
                  </div>

                  <div>
                    <label htmlFor="pub-pat-phone" className="block font-semibold mb-1">
                      رقم الموبايل / واتساب (لتأكيد الدور) *
                    </label>
                    <input
                      id="pub-pat-phone"
                      type="tel"
                      required
                      dir="ltr"
                      value={patientPhone}
                      onChange={(e) => setPatientPhone(e.target.value)}
                      placeholder="01012345678"
                      className="w-full min-h-10 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 font-mono tabular-nums text-left"
                    />
                  </div>

                  <div className="grid grid-cols-2 gap-3">
                    <div>
                      <label htmlFor="pub-pat-gender" className="block font-semibold mb-1">
                        النوع
                      </label>
                      <select
                        id="pub-pat-gender"
                        value={patientGender}
                        onChange={(e) =>
                          setPatientGender(e.target.value as 'male' | 'female')
                        }
                        className="w-full min-h-10 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2"
                      >
                        <option value="male">ذكر</option>
                        <option value="female">أنثى</option>
                      </select>
                    </div>
                    <div>
                      <label htmlFor="pub-pat-dob" className="block font-semibold mb-1">
                        تاريخ الميلاد
                      </label>
                      <input
                        id="pub-pat-dob"
                        type="date"
                        value={patientDob}
                        onChange={(e) => setPatientDob(e.target.value)}
                        className="w-full min-h-10 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-2.5 py-2 font-mono"
                      />
                    </div>
                  </div>

                  <div>
                    <label htmlFor="pub-pat-reason" className="block font-semibold mb-1">
                      سبب الزيارة أو الشكوى المختصرة (اختياري)
                    </label>
                    <textarea
                      id="pub-pat-reason"
                      rows={2}
                      value={reason}
                      onChange={(e) => setReason(e.target.value)}
                      placeholder="مثال: كشف أول / متابعة تقويم الأسنان..."
                      className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 p-2.5"
                    />
                  </div>

                  <button
                    type="submit"
                    disabled={submitting || !selectedSlot}
                    className="w-full min-h-11 px-5 py-2.5 rounded-xl bg-[#173D5A] hover:bg-[#102B40] text-white text-sm font-semibold transition-colors disabled:opacity-50"
                  >
                    {submitting
                      ? 'جاري تثبيت طلب الحجز وإصدار رقم الدور...'
                      : 'تأكيد طلب الحجز وإصدار رقم الدور الذكي'}
                  </button>
                </div>
              </form>
            )}
          </>
        ) : (
          /* Mode 2: Track Existing Booking & Live Smart Queue Status */
          <div className="max-w-2xl mx-auto bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 p-6 sm:p-8 space-y-5">
            <div className="space-y-1">
              <h1 className="text-xl font-bold text-[#173D5A] dark:text-white">
                متابعة حالة تأكيد الحجز ورقم الدور الذكي
              </h1>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                أدخل كود المتابعة (مثل HKM-DEMO-Q001) وآخر 4 أرقام أو رقم الهاتف الكامل المسجل بالحجز.
              </p>
            </div>

            <form onSubmit={handleTrackLookup} className="grid grid-cols-1 sm:grid-cols-12 gap-3 text-xs">
              <div className="sm:col-span-5">
                <label htmlFor="trk-code" className="block font-semibold mb-1">
                  كود متابعة الحجز *
                </label>
                <input
                  id="trk-code"
                  type="text"
                  required
                  dir="ltr"
                  value={trackCodeInput}
                  onChange={(e) => setTrackCodeInput(e.target.value)}
                  placeholder="HKM-DEMO-Q001"
                  className="w-full min-h-10 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 font-mono uppercase text-left"
                />
              </div>
              <div className="sm:col-span-4">
                <label htmlFor="trk-phone" className="block font-semibold mb-1">
                  رقم الهاتف (أو آخر 4 أرقام) *
                </label>
                <input
                  id="trk-phone"
                  type="tel"
                  required
                  dir="ltr"
                  value={trackPhoneInput}
                  onChange={(e) => setTrackPhoneInput(e.target.value)}
                  placeholder="0101"
                  className="w-full min-h-10 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 font-mono text-left"
                />
              </div>
              <div className="sm:col-span-3 flex items-end">
                <button
                  type="submit"
                  disabled={trackLoading}
                  className="w-full min-h-10 px-4 py-2 rounded-lg bg-[#173D5A] hover:bg-[#102B40] text-white font-semibold inline-flex items-center justify-center gap-1.5"
                >
                  <Search className="w-3.5 h-3.5" />
                  <span>{trackLoading ? 'بحث...' : 'استعلام'}</span>
                </button>
              </div>
            </form>

            {trackError && (
              <div
                role="alert"
                className="p-3.5 rounded-xl bg-red-50 dark:bg-red-950/40 border border-red-200 dark:border-red-900 text-xs text-[#DC5252] font-medium"
              >
                {trackError}
              </div>
            )}

            {trackResult && (
              <div className="p-5 rounded-2xl bg-slate-50 dark:bg-slate-800/50 border border-slate-200 dark:border-slate-800 space-y-4 text-xs">
                <div className="flex flex-wrap items-center justify-between gap-3 pb-3 border-b border-slate-200 dark:border-slate-700">
                  <div>
                    <div className="font-bold text-base text-[#173D5A] dark:text-white">
                      {trackResult.clinicNameAr}
                    </div>
                    <div className="text-slate-500 mt-0.5">
                      مراجع: {trackResult.patientFirstName} ({trackResult.maskedPhone}) · كود{' '}
                      <span className="font-mono">{trackResult.trackingCode}</span>
                    </div>
                  </div>
                  <div className="px-4 py-2 rounded-xl bg-[#173D5A] text-white text-center">
                    <div className="text-[10px] text-slate-300">رقم الدور</div>
                    <div className="text-xl font-bold font-mono tabular-nums text-[#8CE6EC]">
                      {trackResult.queueCode}
                    </div>
                  </div>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                  <div>
                    <div className="text-slate-500">حالة الحجز الحالية</div>
                    <div
                      className={`font-bold mt-0.5 ${
                        trackResult.status === 'CONFIRMED' || trackResult.status === 'COMPLETED'
                          ? 'text-[#22A06B]'
                          : trackResult.status === 'REJECTED' || trackResult.status === 'CANCELLED'
                          ? 'text-[#DC5252]'
                          : 'text-[#E6A23C]'
                      }`}
                    >
                      {BOOKING_STATUS_AR[trackResult.status] ?? trackResult.status}
                    </div>
                  </div>
                  <div>
                    <div className="text-slate-500">الطبيب والموعد</div>
                    <div className="font-semibold text-slate-900 dark:text-white mt-0.5">
                      {trackResult.doctorName}
                    </div>
                    <div className="font-mono tabular-nums text-slate-500">
                      <Calendar className="w-3 h-3 inline me-1" />
                      {trackResult.appointmentDate} · <Clock className="w-3 h-3 inline mx-0.5" />
                      {trackResult.startTime}
                    </div>
                  </div>
                  <div>
                    <div className="text-slate-500">الترتيب في قائمة اليوم</div>
                    <div className="font-semibold text-slate-900 dark:text-white tabular-nums mt-0.5">
                      قبلك في الدور: {trackResult.patientsAhead} مراجع
                    </div>
                    <div className="text-slate-500 tabular-nums">
                      الانتظار المقدر: {trackResult.estimatedWaitMinutes} دقيقة
                    </div>
                  </div>
                </div>

                {trackResult.receptionNotes && (
                  <div className="pt-2 border-t border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300">
                    <strong>ملاحظة الاستقبال:</strong> {trackResult.receptionNotes}
                  </div>
                )}
              </div>
            )}
          </div>
        )}
      </main>
    </div>
  );
}
